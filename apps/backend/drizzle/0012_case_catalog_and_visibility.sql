-- Extend case intake catalogues and let psychologists access only their own cases.
SELECT audit.set_system_context('migration-case-catalog-and-visibility',gen_random_uuid());
--> statement-breakpoint

CREATE SEQUENCE IF NOT EXISTS care.case_number_seq AS bigint START WITH 1;
--> statement-breakpoint

DO $$
DECLARE max_case_number bigint;
        current_sequence_value bigint;
        current_sequence_called boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='care.case_file'::regclass AND conname='case_file_id_person_uq'
  ) THEN
    EXECUTE 'ALTER TABLE care.case_file ADD CONSTRAINT case_file_id_person_uq UNIQUE (id,person_id)';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='care.intake_request'::regclass AND conname='intake_request_id_person_uq'
  ) THEN
    EXECUTE 'ALTER TABLE care.intake_request ADD CONSTRAINT intake_request_id_person_uq UNIQUE (id,person_id)';
  END IF;

  SELECT COALESCE(MAX(substring(case_number FROM '([0-9]+)$')::bigint),0)
  INTO max_case_number
  FROM care.case_file WHERE case_number ~ '[0-9]+$';

  SELECT last_value,is_called INTO current_sequence_value,current_sequence_called
  FROM care.case_number_seq;
  IF max_case_number>current_sequence_value OR
     (max_case_number=current_sequence_value AND max_case_number>0 AND NOT current_sequence_called) THEN
    PERFORM setval('care.case_number_seq',GREATEST(max_case_number,1),max_case_number>0);
  END IF;
END $$;
--> statement-breakpoint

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
--> statement-breakpoint

DO $$
DECLARE target_institution uuid;
BEGIN
  SELECT id INTO target_institution
  FROM core.institution
  WHERE external_code='UCB-COCHABAMBA'
     OR (kind='ucb_unit' AND lower(name) LIKE '%universidad católica boliviana%' AND lower(name) LIKE '%cochabamba%')
  ORDER BY (external_code='UCB-COCHABAMBA') DESC NULLS LAST,created_at,id
  LIMIT 1;

  IF target_institution IS NULL THEN
    INSERT INTO core.institution(name,kind,external_code)
    VALUES('Universidad Católica Boliviana San Pablo - Sede Cochabamba','ucb_unit','UCB-COCHABAMBA')
    RETURNING id INTO target_institution;
  END IF;

  INSERT INTO core.academic_program(institution_id,name,active)
  SELECT target_institution,program.name,true
  FROM (VALUES
    ('Administración de Empresas'),
    ('Antropología'),
    ('Arquitectura'),
    ('Comunicación Social'),
    ('Contaduría Pública (Auditoría)'),
    ('Derecho'),
    ('Diseño Digital Multimedia'),
    ('Filosofía y Letras'),
    ('Ingeniería Ambiental'),
    ('Ingeniería Civil'),
    ('Ingeniería Comercial'),
    ('Ingeniería de Sistemas'),
    ('Ingeniería Empresarial'),
    ('Ingeniería en Comercio y Finanzas Internacionales'),
    ('Ingeniería Financiera'),
    ('Ingeniería Industrial'),
    ('Ingeniería Mecatrónica'),
    ('Ingeniería Química'),
    ('Kinesiología y Fisioterapia'),
    ('Medicina'),
    ('Odontología'),
    ('Psicología'),
    ('Teología'),
    ('Teología Pastoral'),
    ('Comunicación Multimedia')
  ) AS program(name)
  ON CONFLICT(institution_id,name) DO UPDATE SET active=true;
END $$;
--> statement-breakpoint

INSERT INTO iam.role_permission(role_id,permission_id)
SELECT role.id,permission.id
FROM iam.role role
JOIN iam.permission permission ON permission.code='cases.intake.manage' AND permission.active
WHERE role.code='psychologist' AND role.active
  AND NOT EXISTS (
    SELECT 1 FROM iam.role_permission grant_row
    WHERE grant_row.role_id=role.id AND grant_row.permission_id=permission.id
      AND grant_row.revoked_at IS NULL
  );
--> statement-breakpoint

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gabinete_app') THEN
    GRANT SELECT ON core.institution,core.academic_program,core.occupation TO gabinete_app;
  END IF;
END $$;
