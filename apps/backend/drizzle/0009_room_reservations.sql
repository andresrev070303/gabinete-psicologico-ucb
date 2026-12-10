-- Existing appointments remain intact; additional rules apply to this room-booking workflow.
ALTER TABLE agenda.room ADD COLUMN bookable boolean NOT NULL DEFAULT false;
ALTER TABLE agenda.appointment
  ADD COLUMN is_room_reservation boolean NOT NULL DEFAULT false,
  ADD COLUMN operational_note varchar(500),
  ADD COLUMN version_no integer NOT NULL DEFAULT 1 CHECK(version_no>0),
  ADD COLUMN request_fingerprint varchar(64);
ALTER TABLE agenda.appointment DROP CONSTRAINT appointment_appointment_kind_check;
ALTER TABLE agenda.appointment ADD CONSTRAINT appointment_appointment_kind_check CHECK(appointment_kind IN
  ('consultation','session','evaluation','interview','practice','workshop','institutional','other'));
ALTER TABLE agenda.appointment ADD CONSTRAINT reservation_booker_no_overlap EXCLUDE USING gist
  (booked_by_account_id WITH =, tstzrange(starts_at,ends_at,'[)') WITH &&)
  WHERE (is_room_reservation AND appointment_status IN ('scheduled','confirmed'));
CREATE INDEX reservation_page_idx ON agenda.appointment(starts_at,id) WHERE room_id IS NOT NULL;
CREATE TRIGGER prevent_hard_delete BEFORE DELETE ON agenda.appointment FOR EACH ROW EXECUTE FUNCTION audit.prevent_mutation();
--> statement-breakpoint
-- Lock narrowly through an audited function; the app must not acquire UPDATE privileges on clinical tables.
CREATE FUNCTION agenda.lock_booking_references(p_room_id uuid, p_case_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE ctx record; director boolean;
BEGIN
  SELECT * INTO STRICT ctx FROM audit.context_values();
  IF NOT EXISTS(SELECT 1 FROM iam.v_effective_permission WHERE account_id=ctx.actor_account_id AND permission_code='agenda.reserve_own') THEN RAISE EXCEPTION 'Reservation permission required' USING ERRCODE='23514'; END IF;
  PERFORM id FROM agenda.room WHERE id=p_room_id AND active AND bookable FOR SHARE;
  IF NOT FOUND THEN RETURN 'roomId'; END IF;
  IF p_case_id IS NULL THEN RETURN NULL; END IF;
  SELECT EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE ar.account_id=ctx.actor_account_id AND ar.revoked_at IS NULL AND r.active AND r.code='director') AND
    EXISTS(SELECT 1 FROM iam.v_effective_permission WHERE account_id=ctx.actor_account_id AND permission_code='agenda.manage_all') INTO director;
  PERFORM c.id FROM care.case_file c JOIN core.person patient ON patient.id=c.person_id JOIN care.case_state state ON state.id=c.current_state_id
    WHERE c.id=p_case_id AND c.closed_at IS NULL AND patient.active AND state.active AND NOT state.is_terminal
      AND (director OR EXISTS(SELECT 1 FROM care.case_assignment ca WHERE ca.case_id=c.id AND ca.account_id=ctx.actor_account_id AND ca.released_at IS NULL))
    FOR SHARE OF c,patient,state;
  IF NOT FOUND THEN RETURN 'caseId'; END IF;
  IF NOT director THEN
    PERFORM id FROM care.case_assignment WHERE case_id=p_case_id AND account_id=ctx.actor_account_id AND released_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RETURN 'caseId'; END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION agenda.lock_booking_references(uuid,uuid) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION agenda.guard_room_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE ctx record; director boolean; psychologist boolean;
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
  IF TG_OP='UPDATE' THEN
    IF NOT director AND OLD.booked_by_account_id IS DISTINCT FROM ctx.actor_account_id THEN RAISE EXCEPTION 'Reservation owner required' USING ERRCODE='23514'; END IF;
    IF OLD.starts_at<=clock_timestamp() OR OLD.appointment_status NOT IN ('scheduled','confirmed') THEN RAISE EXCEPTION 'Historical reservation is read only' USING ERRCODE='23514'; END IF;
    IF ROW(NEW.professional_account_id,NEW.request_fingerprint) IS DISTINCT FROM ROW(OLD.professional_account_id,OLD.request_fingerprint) THEN RAISE EXCEPTION 'Reservation identity is immutable' USING ERRCODE='23514'; END IF;
    NEW.version_no:=OLD.version_no+1;
  ELSE
    SELECT EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE ar.account_id=ctx.actor_account_id AND ar.revoked_at IS NULL AND r.active AND r.code='psychologist') INTO psychologist;
    IF NEW.professional_account_id IS DISTINCT FROM (CASE WHEN psychologist THEN ctx.actor_account_id ELSE NULL END) THEN RAISE EXCEPTION 'Invalid professional identity' USING ERRCODE='23514'; END IF;
    IF NEW.appointment_status<>'scheduled' OR NEW.request_fingerprint IS NULL THEN RAISE EXCEPTION 'Invalid creation state' USING ERRCODE='23514'; END IF;
    NEW.version_no:=1;
  END IF;
  IF NEW.appointment_status NOT IN ('scheduled','confirmed','cancelled') OR NEW.title IS NOT NULL THEN RAISE EXCEPTION 'Invalid room reservation fields' USING ERRCODE='23514'; END IF;
  IF NEW.appointment_status='cancelled' THEN RETURN NEW; END IF;
  IF NEW.starts_at<=clock_timestamp() OR NEW.ends_at<=NEW.starts_at OR NEW.ends_at-NEW.starts_at>interval '2 hours'
     OR (NEW.starts_at AT TIME ZONE 'America/La_Paz')::date<>(NEW.ends_at AT TIME ZONE 'America/La_Paz')::date
     OR extract(isodow FROM NEW.starts_at AT TIME ZONE 'America/La_Paz')=7 THEN
    RAISE EXCEPTION 'Invalid reservation schedule' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM agenda.room WHERE id=NEW.room_id AND active AND bookable) THEN RAISE EXCEPTION 'Room unavailable' USING ERRCODE='23514'; END IF;
  IF NEW.appointment_kind NOT IN ('consultation','evaluation','session','interview','practice','other') OR
     (NEW.appointment_kind IN ('consultation','evaluation','session'))<>(NEW.case_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid patient linkage' USING ERRCODE='23514';
  END IF;
  IF NEW.case_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM care.case_file c JOIN core.person p ON p.id=c.person_id JOIN care.case_state s ON s.id=c.current_state_id
    WHERE c.id=NEW.case_id AND c.closed_at IS NULL AND p.active AND s.active AND NOT s.is_terminal
      AND (director OR EXISTS(SELECT 1 FROM care.case_assignment ca WHERE ca.case_id=c.id AND ca.account_id=ctx.actor_account_id AND ca.released_at IS NULL))
  ) THEN RAISE EXCEPTION 'Case unavailable' USING ERRCODE='23514'; END IF;
  IF agenda.lock_booking_references(NEW.room_id,NEW.case_id) IS NOT NULL THEN RAISE EXCEPTION 'Booking reference unavailable' USING ERRCODE='23503'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER b10_room_reservation BEFORE INSERT OR UPDATE ON agenda.appointment FOR EACH ROW EXECUTE FUNCTION agenda.guard_room_reservation();
--> statement-breakpoint
-- Record operational metadata changes as well as room, time and cancellation changes.
CREATE OR REPLACE FUNCTION agenda.record_appointment_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF ROW(OLD.starts_at,OLD.ends_at,OLD.room_id,OLD.professional_account_id,OLD.appointment_status,OLD.appointment_kind,OLD.operational_note) IS DISTINCT FROM
     ROW(NEW.starts_at,NEW.ends_at,NEW.room_id,NEW.professional_account_id,NEW.appointment_status,NEW.appointment_kind,NEW.operational_note) THEN
    IF NEW.updated_by_account_id IS NULL THEN RAISE EXCEPTION 'Verified change author required'; END IF;
    INSERT INTO agenda.appointment_history(appointment_id,previous_starts_at,previous_ends_at,new_starts_at,new_ends_at,previous_room_id,new_room_id,previous_professional_account_id,new_professional_account_id,previous_status,new_status,reason,changed_by_account_id)
    VALUES(NEW.id,OLD.starts_at,OLD.ends_at,NEW.starts_at,NEW.ends_at,OLD.room_id,NEW.room_id,OLD.professional_account_id,NEW.professional_account_id,OLD.appointment_status,NEW.appointment_status,NEW.change_reason,NEW.updated_by_account_id);
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE FUNCTION agenda.record_patient_lookup(target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE ctx record;
BEGIN
  SELECT * INTO STRICT ctx FROM audit.context_values();
  IF NOT EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE ar.account_id=ctx.actor_account_id AND ar.revoked_at IS NULL AND r.active AND r.code='director')
     OR NOT EXISTS(SELECT 1 FROM iam.v_effective_permission WHERE account_id=ctx.actor_account_id AND permission_code='agenda.read_patient') THEN
    RAISE EXCEPTION 'Patient scheduling access denied' USING ERRCODE='23514';
  END IF;
  PERFORM audit.log_access('view_person','agenda_patient',target,true);
END $$;
REVOKE ALL ON FUNCTION agenda.record_patient_lookup(uuid) FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION agenda.install_booking_catalog() RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE room_name text; room_kind text; aliases text[]; matches uuid[];
BEGIN
  PERFORM audit.set_system_context('install-room-bookings',gen_random_uuid());
  INSERT INTO iam.permission(code,description) VALUES
    ('agenda.read','Read shared room occupancy.'),('agenda.reserve_own','Create and manage own future room reservations.'),
    ('agenda.manage_all','Coordinate future room reservations.'),('agenda.read_patient','Read patient names for scheduling.') ON CONFLICT(code) DO NOTHING;
  INSERT INTO iam.role_permission(role_id,permission_id)
    SELECT r.id,p.id FROM (VALUES ('director','agenda.read'),('director','agenda.reserve_own'),('director','agenda.manage_all'),('director','agenda.read_patient'),
      ('psychologist','agenda.read'),('psychologist','agenda.reserve_own'),('assistant','agenda.read'),('assistant','agenda.reserve_own')) AS grants(role_code,permission_code)
    JOIN iam.role r ON r.code=grants.role_code JOIN iam.permission p ON p.code=grants.permission_code
    WHERE NOT EXISTS(SELECT 1 FROM iam.role_permission rp WHERE rp.role_id=r.id AND rp.permission_id=p.id);
  FOR room_name,room_kind,aliases IN SELECT * FROM (VALUES
    ('Sala 1','consultation',ARRAY['sala 1','sala uno','sala1']),
    ('Sala 2','consultation',ARRAY['sala 2','sala dos','sala2']),
    ('Cámara Gesell','gesell',ARRAY['cámara gesell','camara gesell','cámara de gesell','camara de gesell']),
    ('Laboratorio de neuropsicología (NeuroLab)','laboratory',ARRAY['laboratorio de neuropsicología (neurolab)','neurolab','laboratorio de neuropsicología','laboratorio de neuropsicologia'])
  ) AS rooms(name,kind,known_names) LOOP
    SELECT array_agg(id) INTO matches FROM agenda.room WHERE lower(btrim(name))=ANY(aliases);
    IF COALESCE(cardinality(matches),0)>1 THEN RAISE EXCEPTION 'Ambiguous room catalogue; reconcile duplicates before migration'; END IF;
    IF COALESCE(cardinality(matches),0)=1 THEN
      UPDATE agenda.room SET bookable=true WHERE id=matches[1] AND NOT bookable;
    ELSE
      INSERT INTO agenda.room(name,kind,bookable) VALUES(room_name,room_kind,true);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION agenda.install_booking_catalog() FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM iam.role) THEN PERFORM agenda.install_booking_catalog(); END IF; END $$;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gabinete_app') THEN
    GRANT USAGE ON SCHEMA agenda,care TO gabinete_app;
    GRANT SELECT ON agenda.room,agenda.appointment,agenda.appointment_history,care.case_file,care.case_assignment,care.case_state TO gabinete_app;
    GRANT INSERT,UPDATE ON agenda.appointment TO gabinete_app;
    GRANT EXECUTE ON FUNCTION agenda.record_patient_lookup(uuid) TO gabinete_app;
    GRANT EXECUTE ON FUNCTION agenda.lock_booking_references(uuid,uuid) TO gabinete_app;
  END IF;
END $$;
