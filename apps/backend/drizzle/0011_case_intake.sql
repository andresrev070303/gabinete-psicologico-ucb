-- First vertical slice for the OE5 case workflow: person intake, case opening,
-- responsible assignment, and linking a later request to an already open case.
CREATE TABLE IF NOT EXISTS care.intake_origin (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  label varchar(120) NOT NULL,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS core.occupation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  label varchar(120) NOT NULL,
  active boolean NOT NULL DEFAULT true
);

ALTER TABLE care.intake_request
  ADD COLUMN IF NOT EXISTS origin_id uuid REFERENCES care.intake_origin(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS origin_detail varchar(200);

ALTER TABLE core.person_affiliation
  ADD COLUMN IF NOT EXISTS occupation_id uuid REFERENCES core.occupation(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS occupation_other varchar(140);

ALTER TABLE core.person_affiliation
  ADD CONSTRAINT affiliation_occupation_other_check
  CHECK ((occupation_other IS NULL) OR (length(btrim(occupation_other)) > 0));

ALTER TABLE care.case_file
  ADD CONSTRAINT case_file_id_person_uq UNIQUE (id,person_id);

ALTER TABLE care.intake_request
  ADD CONSTRAINT intake_request_id_person_uq UNIQUE (id,person_id);

CREATE TABLE IF NOT EXISTS care.case_intake_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES care.case_file(id) ON DELETE RESTRICT,
  intake_request_id uuid NOT NULL REFERENCES care.intake_request(id) ON DELETE RESTRICT,
  person_id uuid NOT NULL REFERENCES core.person(id) ON DELETE RESTRICT,
  linked_by_account_id uuid NOT NULL REFERENCES iam.account(id) ON DELETE RESTRICT,
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT case_intake_request_uq UNIQUE (case_id, intake_request_id),
  CONSTRAINT case_intake_request_id_uq UNIQUE (intake_request_id),
  CONSTRAINT case_intake_request_case_person_fk
    FOREIGN KEY (case_id,person_id) REFERENCES care.case_file(id,person_id) ON DELETE RESTRICT,
  CONSTRAINT case_intake_request_intake_person_fk
    FOREIGN KEY (intake_request_id,person_id) REFERENCES care.intake_request(id,person_id) ON DELETE RESTRICT
);

INSERT INTO care.case_intake_request(case_id,intake_request_id,person_id,linked_by_account_id,linked_at)
SELECT c.id,c.intake_request_id,c.person_id,c.created_by_account_id,c.opened_at
FROM care.case_file c
WHERE c.intake_request_id IS NOT NULL
ON CONFLICT (intake_request_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS case_intake_request_case_idx
  ON care.case_intake_request(case_id,linked_at DESC);

CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON care.intake_origin
  FOR EACH ROW EXECUTE FUNCTION audit.record_row_change();
CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON core.occupation
  FOR EACH ROW EXECUTE FUNCTION audit.record_row_change();
CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON care.case_intake_request
  FOR EACH ROW EXECUTE FUNCTION audit.record_row_change();

CREATE SEQUENCE IF NOT EXISTS care.case_number_seq AS bigint START WITH 1;
SELECT setval(
  'care.case_number_seq',
  COALESCE(MAX(substring(case_number FROM '([0-9]+)$')::bigint),1),
  COALESCE(MAX(substring(case_number FROM '([0-9]+)$')::bigint) IS NOT NULL,false)
)
FROM care.case_file
WHERE case_number ~ '[0-9]+$';

CREATE OR REPLACE FUNCTION care.install_case_intake_catalog() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM audit.set_system_context('install-case-intake',gen_random_uuid());

  INSERT INTO iam.permission(code,description) VALUES
    ('cases.intake.manage','Search people and register or link intake requests and cases.')
  ON CONFLICT(code) DO NOTHING;

  INSERT INTO iam.role_permission(role_id,permission_id)
  SELECT r.id,p.id
  FROM (VALUES ('director'),('assistant')) AS allowed(role_code)
  JOIN iam.role r ON r.code=allowed.role_code AND r.active
  JOIN iam.permission p ON p.code='cases.intake.manage' AND p.active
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
    ('ddd','DDC',true),
    ('academic_program','Carrera o dirección de carrera',true),
    ('teacher','Docente',true),
    ('spontaneous','Solicitud espontánea',true),
    ('other','Otro',true)
  ON CONFLICT(code) DO UPDATE SET label=EXCLUDED.label,active=true;

  INSERT INTO core.occupation(code,label,active) VALUES
    ('student','Estudiante',true),
    ('teacher','Docente',true),
    ('administrative','Administrativo/a',true),
    ('nursing','Enfermería',true),
    ('cashier','Cajero/a',true),
    ('other','Otro',true)
  ON CONFLICT(code) DO UPDATE SET label=EXCLUDED.label,active=true;
END $$;

REVOKE ALL ON FUNCTION care.install_case_intake_catalog() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM iam.role) THEN
    PERFORM care.install_case_intake_catalog();
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gabinete_app') THEN
    GRANT USAGE ON SCHEMA care,core,iam TO gabinete_app;
    GRANT SELECT ON core.person,core.person_affiliation,core.academic_program,
      core.institution,core.occupation,care.intake_origin,care.consultation_reason,
      care.service_type,care.case_state,care.allowed_state_transition,
      care.intake_request,care.case_file,care.case_assignment,
      care.case_state_history,care.case_intake_request,iam.account,iam.role,
      iam.account_role TO gabinete_app;
    GRANT INSERT,UPDATE ON core.person,core.person_affiliation TO gabinete_app;
    GRANT INSERT ON care.intake_request,care.case_file,care.case_assignment,
      care.case_intake_request,care.case_state_history TO gabinete_app;
    GRANT USAGE,SELECT ON SEQUENCE care.case_number_seq TO gabinete_app;
  END IF;
END $$;
