-- Align case permissions (read, create/intake for director & psychologist, edit for director),
-- fix runtime grants (audit.log_access and case editing updates), and enforce agenda case + professional overlaps.

ALTER TABLE agenda.appointment ADD CONSTRAINT reservation_case_no_overlap EXCLUDE USING gist
  (case_id WITH =, tstzrange(starts_at,ends_at,'[)') WITH &&)
  WHERE (case_id IS NOT NULL AND appointment_status IN ('scheduled','confirmed'));
--> statement-breakpoint

CREATE OR REPLACE FUNCTION agenda.guard_room_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE ctx record;
        director boolean;
        psychologist boolean;
        case_responsible_id uuid;
        expected_professional_id uuid;
        conflict_found boolean;
BEGIN
  IF TG_OP='UPDATE' AND NEW.is_room_reservation IS DISTINCT FROM OLD.is_room_reservation THEN
    RAISE EXCEPTION 'Reservation workflow identity is immutable' USING ERRCODE='23514';
  END IF;
  IF NOT NEW.is_room_reservation THEN RETURN NEW; END IF;
  SELECT * INTO STRICT ctx FROM audit.context_values();
  SELECT EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE ar.account_id=ctx.actor_account_id AND ar.revoked_at IS NULL AND r.active AND r.code='director')
    AND EXISTS(SELECT 1 FROM iam.v_effective_permission WHERE account_id=ctx.actor_account_id AND permission_code='agenda.manage_all') INTO director;
  IF NOT EXISTS(SELECT 1 FROM iam.v_effective_permission WHERE account_id=ctx.actor_account_id AND permission_code='agenda.reserve_own') THEN
    RAISE EXCEPTION 'Reservation permission required' USING ERRCODE='23514';
  END IF;
  SELECT EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE ar.account_id=ctx.actor_account_id AND ar.revoked_at IS NULL AND r.active AND r.code='psychologist') INTO psychologist;

  IF NEW.case_id IS NOT NULL THEN
    SELECT ca.account_id INTO case_responsible_id
    FROM care.case_assignment ca
    WHERE ca.case_id=NEW.case_id AND ca.assignment_kind='responsible' AND ca.released_at IS NULL
    LIMIT 1;
    expected_professional_id := COALESCE(case_responsible_id, CASE WHEN psychologist THEN ctx.actor_account_id ELSE NULL END);
  ELSE
    expected_professional_id := CASE WHEN psychologist THEN ctx.actor_account_id ELSE NULL END;
  END IF;

  IF TG_OP='UPDATE' THEN
    IF NOT director AND OLD.booked_by_account_id IS DISTINCT FROM ctx.actor_account_id THEN
      RAISE EXCEPTION 'Reservation owner required' USING ERRCODE='23514';
    END IF;
    IF OLD.starts_at<=clock_timestamp() OR OLD.appointment_status NOT IN ('scheduled','confirmed') THEN
      RAISE EXCEPTION 'Historical reservation is read only' USING ERRCODE='23514';
    END IF;
    IF ROW(NEW.professional_account_id,NEW.request_fingerprint) IS DISTINCT FROM ROW(OLD.professional_account_id,OLD.request_fingerprint) THEN
      RAISE EXCEPTION 'Reservation identity is immutable' USING ERRCODE='23514';
    END IF;
    NEW.version_no:=OLD.version_no+1;
  ELSE
    IF NEW.professional_account_id IS DISTINCT FROM expected_professional_id THEN
      RAISE EXCEPTION 'Invalid professional identity' USING ERRCODE='23514';
    END IF;
    IF NEW.appointment_status<>'scheduled' OR NEW.request_fingerprint IS NULL THEN
      RAISE EXCEPTION 'Invalid creation state' USING ERRCODE='23514';
    END IF;
    NEW.version_no:=1;
  END IF;

  IF NEW.appointment_status NOT IN ('scheduled','confirmed','cancelled') OR NEW.title IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid room reservation fields' USING ERRCODE='23514';
  END IF;
  IF NEW.appointment_status='cancelled' THEN RETURN NEW; END IF;
  IF NEW.starts_at<=clock_timestamp() OR NEW.ends_at<=NEW.starts_at OR NEW.ends_at-NEW.starts_at>interval '2 hours'
     OR (NEW.starts_at AT TIME ZONE 'America/La_Paz')::date<>(NEW.ends_at AT TIME ZONE 'America/La_Paz')::date
     OR extract(isodow FROM NEW.starts_at AT TIME ZONE 'America/La_Paz')=7 THEN
    RAISE EXCEPTION 'Invalid reservation schedule' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM agenda.room WHERE id=NEW.room_id AND active AND bookable) THEN
    RAISE EXCEPTION 'Room unavailable' USING ERRCODE='23514';
  END IF;
  IF NEW.appointment_kind NOT IN ('consultation','evaluation','session','interview','practice','other') OR
     (NEW.appointment_kind IN ('consultation','evaluation','session'))<>(NEW.case_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid patient linkage' USING ERRCODE='23514';
  END IF;
  IF NEW.case_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM care.case_file c JOIN core.person p ON p.id=c.person_id JOIN care.case_state s ON s.id=c.current_state_id
    WHERE c.id=NEW.case_id AND c.closed_at IS NULL AND p.active AND s.active AND NOT s.is_terminal
      AND (director OR EXISTS(SELECT 1 FROM care.case_assignment ca WHERE ca.case_id=c.id AND ca.account_id=ctx.actor_account_id AND ca.released_at IS NULL))
  ) THEN
    RAISE EXCEPTION 'Case unavailable' USING ERRCODE='23514';
  END IF;
  IF agenda.lock_booking_references(NEW.room_id,NEW.case_id) IS NOT NULL THEN
    RAISE EXCEPTION 'Booking reference unavailable' USING ERRCODE='23503';
  END IF;

  -- Serialize cross-column overlap checks per involved person so a member cannot hold two rooms at once
  -- whether booked personally (booked_by_account_id) or assigned via a clinical case (professional_account_id).
  PERFORM pg_advisory_xact_lock(hashtextextended('agenda_person:' || NEW.booked_by_account_id::text,0));
  IF NEW.professional_account_id IS NOT NULL AND NEW.professional_account_id IS DISTINCT FROM NEW.booked_by_account_id THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('agenda_person:' || NEW.professional_account_id::text,0));
  END IF;

  IF NEW.professional_account_id IS NOT NULL THEN
    SELECT EXISTS(
      SELECT 1 FROM agenda.appointment existing
      WHERE existing.id<>NEW.id
        AND existing.appointment_status IN ('scheduled','confirmed')
        AND tstzrange(existing.starts_at,existing.ends_at,'[)') && tstzrange(NEW.starts_at,NEW.ends_at,'[)')
        AND existing.booked_by_account_id=NEW.professional_account_id
    ) INTO conflict_found;
    IF conflict_found THEN
      RAISE EXCEPTION 'Assigned responsible already has a reservation in this schedule' USING ERRCODE='23P01';
    END IF;
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM agenda.appointment existing
    WHERE existing.id<>NEW.id
      AND existing.appointment_status IN ('scheduled','confirmed')
      AND (NEW.case_id IS NULL OR existing.case_id IS DISTINCT FROM NEW.case_id)
      AND tstzrange(existing.starts_at,existing.ends_at,'[)') && tstzrange(NEW.starts_at,NEW.ends_at,'[)')
      AND existing.professional_account_id=NEW.booked_by_account_id
  ) INTO conflict_found;
  IF conflict_found THEN
    RAISE EXCEPTION 'User already has a reservation in this schedule' USING ERRCODE='23P01';
  END IF;

  RETURN NEW;
END $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION care.install_case_intake_catalog() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM audit.set_system_context('install-case-intake',gen_random_uuid());

  INSERT INTO iam.permission(code,description) VALUES
    ('cases.read','Read scoped cases and workflow history.'),
    ('cases.intake.manage','Search people and register or link intake requests and cases.'),
    ('cases.manage','Edit case intake details and reassign responsible staff.')
  ON CONFLICT(code) DO NOTHING;

  INSERT INTO iam.role_permission(role_id,permission_id)
  SELECT r.id,p.id
  FROM (VALUES ('director'),('psychologist'),('assistant')) AS allowed(role_code)
  JOIN iam.role r ON r.code=allowed.role_code AND r.active
  JOIN iam.permission p ON p.code='cases.read' AND p.active
  WHERE NOT EXISTS (
    SELECT 1 FROM iam.role_permission rp
    WHERE rp.role_id=r.id AND rp.permission_id=p.id AND rp.revoked_at IS NULL
  );

  INSERT INTO iam.role_permission(role_id,permission_id)
  SELECT r.id,p.id
  FROM (VALUES ('director'),('psychologist')) AS allowed(role_code)
  JOIN iam.role r ON r.code=allowed.role_code AND r.active
  JOIN iam.permission p ON p.code='cases.intake.manage' AND p.active
  WHERE NOT EXISTS (
    SELECT 1 FROM iam.role_permission rp
    WHERE rp.role_id=r.id AND rp.permission_id=p.id AND rp.revoked_at IS NULL
  );

  INSERT INTO iam.role_permission(role_id,permission_id)
  SELECT r.id,p.id
  FROM (VALUES ('director')) AS allowed(role_code)
  JOIN iam.role r ON r.code=allowed.role_code AND r.active
  JOIN iam.permission p ON p.code='cases.manage' AND p.active
  WHERE NOT EXISTS (
    SELECT 1 FROM iam.role_permission rp
    WHERE rp.role_id=r.id AND rp.permission_id=p.id AND rp.revoked_at IS NULL
  );

  INSERT INTO care.case_state(code,label,is_terminal,sort_order,active) VALUES
    ('waiting','En espera',false,1,true),
    ('assigned','Asignado',false,2,true),
    ('evaluation','En evaluación',false,3,true),
    ('follow_up','En seguimiento',false,4,true),
    ('concluded','Concluido',true,5,true),
    ('referred','Derivado',true,6,true),
    ('interrupted','Interrumpido',true,7,true)
  ON CONFLICT(code) DO UPDATE SET
    label=EXCLUDED.label,is_terminal=EXCLUDED.is_terminal,
    sort_order=EXCLUDED.sort_order,active=true;

  INSERT INTO care.allowed_state_transition(from_state_id,to_state_id,active,description)
  SELECT source.id,target.id,true,transition.description
  FROM (VALUES
    ('waiting','assigned','Responsable asignado'),
    ('waiting','interrupted','Desistimiento declarado antes de la atención'),
    ('assigned','evaluation','Primera sesión declarada como evaluación'),
    ('assigned','follow_up','Primera sesión declarada como seguimiento'),
    ('assigned','referred','Derivación antes de la primera sesión'),
    ('assigned','interrupted','Interrupción antes de la primera sesión'),
    ('evaluation','follow_up','Continuidad del caso'),
    ('evaluation','concluded','Alta profesional'),
    ('evaluation','referred','Derivación profesional'),
    ('evaluation','interrupted','Interrupción con motivo'),
    ('follow_up','evaluation','Cambio de fase autorizado'),
    ('follow_up','concluded','Alta profesional'),
    ('follow_up','referred','Derivación profesional'),
    ('follow_up','interrupted','Interrupción con motivo')
  ) AS transition(from_code,to_code,description)
  JOIN care.case_state source ON source.code=transition.from_code
  JOIN care.case_state target ON target.code=transition.to_code
  ON CONFLICT(from_state_id,to_state_id) DO UPDATE SET active=true,description=EXCLUDED.description;

  INSERT INTO care.service_type(code,name,active)
  VALUES('psychological_care','Atención psicológica',true)
  ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,active=true;

  INSERT INTO care.intake_origin(code,label,active) VALUES
    ('student_wellbeing','Bienestar Estudiantil',true),
    ('faculty_teaching','Dirección de Desarrollo Docente',true),
    ('degree_office','Dirección de Carrera',true),
    ('self_request','Solicitud personal',true),
    ('other','Otro',true)
  ON CONFLICT(code) DO UPDATE SET label=EXCLUDED.label,active=true;

  INSERT INTO core.occupation(code,label,active) VALUES
    ('student','Estudiante',true),
    ('teacher','Docente',true),
    ('administrative','Administrativo/a',true),
    ('nursing','Enfermero/a',true),
    ('cashier','Cajero/a',true),
    ('architect','Arquitecto/a',true),
    ('engineer','Ingeniero/a',true),
    ('doctor','Médico/a',true),
    ('lawyer','Abogado/a',true),
    ('accountant','Contador/a',true),
    ('psychologist','Psicólogo/a',true),
    ('secretary','Secretario/a',true),
    ('technician','Técnico/a',true),
    ('independent','Trabajador/a independiente',true),
    ('retired','Jubilado/a',true),
    ('other','Otro',true)
  ON CONFLICT(code) DO UPDATE SET label=EXCLUDED.label,active=true;
END $$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION care.install_case_intake_catalog() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM iam.role) THEN
    PERFORM care.install_case_intake_catalog();
  END IF;
END $$;
--> statement-breakpoint

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gabinete_app') THEN
    GRANT UPDATE ON core.person,core.person_affiliation,care.intake_request,care.case_file,care.case_assignment TO gabinete_app;
    GRANT EXECUTE ON FUNCTION audit.log_access(text,text,uuid,boolean) TO gabinete_app;
  END IF;
END $$;
