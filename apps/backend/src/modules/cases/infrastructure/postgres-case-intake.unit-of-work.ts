import { sql } from 'drizzle-orm';
import type { AppTransaction } from '../../../infrastructure/database/database.types.js';
import type {
  CaseIntakeOptions,
  CaseIntakeUnitOfWork,
  CaseSummary,
  CaseStateEvent,
  CaseWorkflowView,
  CreateCaseInput,
  IntakeDraft,
  OpenCase,
  PersonDraft,
  PersonSearchResult,
  ProfessionalOption,
  UpdateCaseInput,
} from '../application/case-intake.contracts.js';
import type { CaseActorIdentity } from '../domain/case-intake.rules.js';
import {
  CaseIntakeError,
  canEditCases,
  normalizeConsultationReason,
  normalizeOptionalText,
} from '../domain/case-intake.rules.js';
import {
  CI_DOCUMENT_TYPE,
  normalizeIdentityDocumentComplement,
  normalizeIdentityDocumentNumber,
  normalizeIdentityEmail,
  normalizeIdentityName,
} from '../../identity/domain/identity-input.js';

type PersonRow = Readonly<{
  id: string;
  givenNames: string;
  familyNames: string;
  identityDocNumber: string | null;
}>;

type CleanDraft = Readonly<{
  givenNames: string;
  familyNames: string;
  identityDocNumber: string;
  reason: string;
  originDetail: string | null;
  occupationOther: string | null;
}>;

const affiliationLabels = [
  { code: 'student', label: 'Estudiante' },
  { code: 'teacher', label: 'Docente' },
  { code: 'staff', label: 'Administrativo/a' },
  { code: 'alumni', label: 'Egresado/a' },
  { code: 'older_adult', label: 'Adulto mayor' },
  { code: 'external', label: 'Persona externa' },
  { code: 'intern', label: 'Pasante' },
  { code: 'other', label: 'Otro' },
] as const;
const sexLabels = [
  { code: 'female', label: 'Mujer' },
  { code: 'male', label: 'Hombre' },
  { code: 'not_disclosed', label: 'Prefiere no indicar' },
] as const;
const channelLabels = [
  { code: 'institutional_email', label: 'Correo institucional' },
  { code: 'online_form', label: 'Formulario web' },
  { code: 'qr_form', label: 'Formulario QR' },
  { code: 'in_person', label: 'Presencial' },
  { code: 'phone', label: 'Teléfono' },
  { code: 'other', label: 'Otro / no especificado' },
] as const;

function ciNumber(person: PersonDraft): string {
  const number = normalizeIdentityDocumentNumber(person.identityDocNumber);
  const complement = normalizeIdentityDocumentComplement(person.identityDocComplement);
  const complete = `${number}${complement ? `-${complement}` : ''}`;
  if (complete.length > 60)
    throw new CaseIntakeError('invalid_input', { identityDocComplement: 'too_long' });
  return complete;
}

function optionalEmail(value: string | null): string | null {
  if (value == null || !value.trim()) return null;
  return normalizeIdentityEmail(value);
}

function optionalPhone(value: string | null): string | null {
  const phone = normalizeOptionalText(value);
  if (!phone) return null;
  if (phone.length > 50 || !/^\+?[0-9 ().-]+$/u.test(phone) || !/[0-9]/u.test(phone))
    throw new CaseIntakeError('invalid_input', { contactPhone: 'invalid' });
  return phone;
}

function openCaseRows(value: unknown): readonly OpenCase[] {
  if (!Array.isArray(value)) return [];
  return value as OpenCase[];
}

export class PostgresCaseIntakeUnitOfWork implements CaseIntakeUnitOfWork {
  private readonly actorAccountId: string;
  private readonly isDirector: boolean;

  constructor(
    private readonly tx: AppTransaction,
    private readonly identity: CaseActorIdentity,
  ) {
    this.actorAccountId = identity.accountId;
    this.isDirector = identity.roles.includes('director');
  }

  async options(): Promise<CaseIntakeOptions> {
    const origins = await this.tx.execute<{ id: string; code: string; label: string }>(sql`
      SELECT id,code,label FROM care.intake_origin WHERE active
      ORDER BY (code='other'),label COLLATE pg_catalog."es-x-icu",id`);
    const occupations = await this.tx.execute<{ id: string; code: string; label: string }>(sql`
      SELECT id,code,label FROM core.occupation WHERE active
      ORDER BY (code='other'),label COLLATE pg_catalog."es-x-icu",id`);
    const programs = await this.tx.execute<{ id: string; name: string; institutionId: string }>(sql`
      SELECT program.id,program.name,program.institution_id AS "institutionId"
      FROM core.academic_program program JOIN core.institution institution ON institution.id=program.institution_id
      WHERE program.active AND institution.active
        AND (institution.external_code='UCB-COCHABAMBA' OR
          (institution.kind='ucb_unit' AND lower(institution.name) LIKE '%cochabamba%'))
      ORDER BY program.name COLLATE pg_catalog."es-x-icu",program.id`);
    const professionals = await this.tx.execute<ProfessionalOption>(sql`
      SELECT account.id,
        concat_ws(' ',person.given_names,person.family_names) AS name,
        CASE WHEN bool_or(role.code='psychologist') THEN 'psychologist' ELSE 'assistant' END AS role,
        CASE WHEN bool_or(role.code='psychologist') THEN 'Psicólogo' ELSE 'Auxiliar / pasante' END AS "roleLabel"
      FROM iam.account account JOIN core.person person ON person.id=account.person_id
      JOIN iam.account_role assignment ON assignment.account_id=account.id AND assignment.revoked_at IS NULL
      JOIN iam.role role ON role.id=assignment.role_id AND role.code IN ('psychologist','assistant') AND role.active
      WHERE account.account_status='active' AND person.active
        AND (${this.isDirector} OR role.code='assistant' OR account.id=${this.actorAccountId}::uuid)
      GROUP BY account.id,person.given_names,person.family_names
      ORDER BY (CASE WHEN bool_or(role.code='psychologist') THEN 0 ELSE 1 END),
        lower(concat_ws(' ',person.given_names,person.family_names)) COLLATE pg_catalog."es-x-icu",
        account.id`);
    return {
      affiliationKinds: affiliationLabels,
      sexValues: sexLabels,
      sourceChannels: channelLabels,
      origins: origins.rows,
      occupations: occupations.rows,
      programs: programs.rows,
      professionals: professionals.rows,
    };
  }

  async searchPeople(search: string): Promise<readonly PersonSearchResult[]> {
    const needle = search.normalize('NFC').trim().replace(/[\p{Zs}]+/gu, ' ');
    if (needle.length < 2) return [];
    const rows = await this.tx.execute<PersonSearchResult>(sql`
      SELECT person.id,person.given_names AS "givenNames",person.family_names AS "familyNames",
        person.identity_doc_number AS "identityDocNumber",person.birth_date::text AS "birthDate",
        person.sex_recorded AS "sexRecorded",person.contact_email AS "contactEmail",person.contact_phone AS "contactPhone",
        affiliation.affiliation_kind AS "affiliationKind",affiliation.academic_program_id AS "academicProgramId",
        program.name AS "academicProgramName",affiliation.occupation_id AS "occupationId",
        occupation.code AS "occupationCode",occupation.label AS "occupationLabel",affiliation.occupation_other AS "occupationOther",
        COALESCE(open_cases.items,'[]'::jsonb) AS "openCases"
      FROM core.person person
      LEFT JOIN LATERAL (
        SELECT item.* FROM core.person_affiliation item
        WHERE item.person_id=person.id AND item.ended_on IS NULL
        ORDER BY item.started_on DESC NULLS LAST,item.created_at DESC,item.id LIMIT 1
      ) affiliation ON true
      LEFT JOIN core.academic_program program ON program.id=affiliation.academic_program_id
      LEFT JOIN core.occupation occupation ON occupation.id=affiliation.occupation_id
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('id',open_case.id,'code',open_case.case_number,
          'state',open_case.state,'stateLabel',open_case.state_label,'responsibleName',open_case.responsible_name)
          ORDER BY open_case.opened_at DESC) AS items
        FROM (
          SELECT c.id,c.case_number,c.opened_at,state.code AS state,state.label AS state_label,
            responsible.name AS responsible_name
          FROM care.case_file c JOIN care.case_state state ON state.id=c.current_state_id
          LEFT JOIN LATERAL (
            SELECT concat_ws(' ',professional.given_names,professional.family_names) AS name
            FROM care.case_assignment assigned JOIN iam.account account ON account.id=assigned.account_id
            JOIN core.person professional ON professional.id=account.person_id
            WHERE assigned.case_id=c.id AND assigned.assignment_kind='responsible' AND assigned.released_at IS NULL
            LIMIT 1
          ) responsible ON true
          WHERE c.person_id=person.id AND c.closed_at IS NULL AND NOT state.is_terminal
            AND (${this.isDirector} OR ${this.caseScopeSql()})
          ORDER BY c.opened_at DESC LIMIT 10
        ) open_case
      ) open_cases ON true
      WHERE person.active AND person.identity_doc_number IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM iam.account staff WHERE staff.person_id=person.id)
        AND (${this.isDirector} OR ${this.personScopeSql()})
        AND (
          strpos(lower(person.identity_doc_number),lower(${needle}))>0 OR
          strpos(lower(concat_ws(' ',person.given_names,person.family_names)),lower(${needle}))>0
        )
      ORDER BY lower(concat_ws(' ',person.family_names,person.given_names)) COLLATE pg_catalog."es-x-icu",person.id
      LIMIT 20`);
    for (const row of rows.rows)
      await this.tx.execute(sql`SELECT audit.log_access('view_person','case_intake_search',${row.id}::uuid,true)`);
    return rows.rows.map((row) => ({ ...row, openCases: openCaseRows(row.openCases) }));
  }

  async list(): Promise<readonly CaseSummary[]> {
    const rows = await this.tx.execute<CaseSummary>(sql`
      SELECT c.id,c.case_number AS "caseNumber",state.code AS state,state.label AS "stateLabel",
        c.opened_at::text AS "openedAt",concat_ws(' ',patient.given_names,patient.family_names) AS "personName",
        patient.identity_doc_number AS "identityDocNumber",responsible.name AS "responsibleName",
        creator.name AS "createdByName"
      FROM care.case_file c
      JOIN core.person patient ON patient.id=c.person_id
      JOIN care.case_state state ON state.id=c.current_state_id
      JOIN LATERAL (
        SELECT concat_ws(' ',person.given_names,person.family_names) AS name
        FROM iam.account account JOIN core.person person ON person.id=account.person_id
        WHERE account.id=c.created_by_account_id
      ) creator ON true
      LEFT JOIN LATERAL (
        SELECT concat_ws(' ',person.given_names,person.family_names) AS name
        FROM care.case_assignment assignment JOIN iam.account account ON account.id=assignment.account_id
        JOIN core.person person ON person.id=account.person_id
        WHERE assignment.case_id=c.id AND assignment.assignment_kind='responsible' AND assignment.released_at IS NULL
        LIMIT 1
      ) responsible ON true
      WHERE ${this.isDirector} OR ${this.caseScopeSql()}
      ORDER BY c.opened_at DESC,c.id DESC`);
    for (const row of rows.rows)
      await this.tx.execute(sql`SELECT audit.log_access('view_case','care_case_list',${row.id}::uuid,true)`);
    return rows.rows;
  }

  async create(input: CreateCaseInput): Promise<CaseWorkflowView> {
    const clean = this.normalizeDraft(input.person, input.intake);
    const personId = input.person.id
      ? await this.updatePerson(input.person.id, input.person, clean, this.isDirector)
      : await this.insertPerson(input.person, clean);

    const openCases = await this.openCasesForPerson(personId, true);
    if (input.existingCaseId) {
      if (input.responsibleAccountId)
        throw new CaseIntakeError('invalid_input', { responsibleAccountId: 'not_applicable' });
      const selected = openCases.find((item) => item.id === input.existingCaseId);
      if (!selected) throw new CaseIntakeError('case_not_linkable');
      const intakeRequestId = await this.insertIntake(personId, input.intake, clean);
      await this.tx.execute(sql`
        INSERT INTO care.case_intake_request(case_id,intake_request_id,person_id,linked_by_account_id)
        VALUES(${selected.id}::uuid,${intakeRequestId}::uuid,${personId}::uuid,${this.actorAccountId}::uuid)`);
      const detail = await this.readDetail(selected.id, true);
      return { ...detail, linkedRequest: true };
    }

    if (!this.isDirector && await this.hasOpenCaseOutsideScope(personId))
      throw new CaseIntakeError('case_outside_scope');

    if (openCases.length && !input.confirmNewCase)
      throw new CaseIntakeError('open_case_exists', undefined, openCases);

    if (input.responsibleAccountId)
      await this.assertResponsible(input.responsibleAccountId);

    const intakeRequestId = await this.insertIntake(personId, input.intake, clean);
    const stateCode = input.responsibleAccountId ? 'assigned' : 'waiting';
    const initial = await this.tx.execute<{ id: string; caseNumber: string }>(sql`
      SELECT gen_random_uuid() AS id,code AS "caseNumber" FROM (
        SELECT 'CAS-' || to_char(clock_timestamp() AT TIME ZONE 'America/La_Paz','YYYY') || '-' ||
          lpad(nextval('care.case_number_seq')::text,6,'0') AS code
        FROM care.case_state WHERE code=${stateCode} AND active
      ) generated`);
    const caseSeed = initial.rows[0];
    if (!caseSeed) throw new CaseIntakeError('unavailable');
    const service = await this.tx.execute<{ id: string }>(sql`
      SELECT id FROM care.service_type WHERE code='psychological_care' AND active`);
    const serviceId = service.rows[0]?.id;
    if (!serviceId) throw new CaseIntakeError('unavailable');

    const created = await this.tx.execute<{ id: string }>(sql`
      INSERT INTO care.case_file(id,case_number,person_id,intake_request_id,service_type_id,
        current_state_id,created_by_account_id,updated_by_account_id)
      SELECT ${caseSeed.id}::uuid,${caseSeed.caseNumber},${personId}::uuid,${intakeRequestId}::uuid,
        ${serviceId}::uuid,state.id,${this.actorAccountId}::uuid,${this.actorAccountId}::uuid
      FROM care.case_state state WHERE state.code=${stateCode} AND state.active
      RETURNING id`);
    const caseId = created.rows[0]?.id;
    if (!caseId) throw new CaseIntakeError('unavailable');
    await this.tx.execute(sql`
      INSERT INTO care.case_intake_request(case_id,intake_request_id,person_id,linked_by_account_id)
      VALUES(${caseId}::uuid,${intakeRequestId}::uuid,${personId}::uuid,${this.actorAccountId}::uuid)`);
    if (input.responsibleAccountId)
      await this.tx.execute(sql`
        INSERT INTO care.case_assignment(case_id,account_id,assignment_kind,assigned_by_account_id)
        VALUES(${caseId}::uuid,${input.responsibleAccountId}::uuid,'responsible',${this.actorAccountId}::uuid)`);
    return this.readDetail(caseId, false);
  }

  async update(caseId: string, input: UpdateCaseInput): Promise<CaseWorkflowView> {
    if (!canEditCases(this.identity)) throw new CaseIntakeError('forbidden');
    const existing = (
      await this.tx.execute<{
        id: string;
        personId: string;
        intakeRequestId: string | null;
        version: number;
        closedAt: string | null;
        state: string;
        isTerminal: boolean;
      }>(sql`
        SELECT c.id,c.person_id AS "personId",c.intake_request_id AS "intakeRequestId",
          c.version_no AS version,c.closed_at::text AS "closedAt",
          state.code AS state,state.is_terminal AS "isTerminal"
        FROM care.case_file c
        JOIN care.case_state state ON state.id=c.current_state_id
        WHERE c.id=${caseId}::uuid FOR UPDATE OF c`)
    ).rows[0];
    if (!existing) throw new CaseIntakeError('not_found');
    if (existing.version !== input.version) throw new CaseIntakeError('version_conflict');

    const clean = this.normalizeDraft(input.person, input.intake);
    await this.updatePerson(existing.personId, input.person, clean, true);
    if (existing.intakeRequestId)
      await this.updateIntake(existing.intakeRequestId, input.intake, clean);

    const currentAssignment = (
      await this.tx.execute<{ id: string; accountId: string }>(sql`
        SELECT id,account_id AS "accountId" FROM care.case_assignment
        WHERE case_id=${caseId}::uuid AND assignment_kind='responsible' AND released_at IS NULL
        LIMIT 1 FOR UPDATE`)
    ).rows[0];
    const currentResponsibleId = currentAssignment?.accountId ?? null;
    const nextResponsibleId = input.responsibleAccountId ?? null;
    let transitionedToAssigned = false;

    if (nextResponsibleId !== currentResponsibleId) {
      if (existing.isTerminal || existing.closedAt)
        throw new CaseIntakeError('invalid_input', { responsibleAccountId: 'case_closed' });
      if (!nextResponsibleId && existing.state !== 'waiting')
        throw new CaseIntakeError('invalid_input', { responsibleAccountId: 'required' });
      if (nextResponsibleId)
        await this.assertResponsible(nextResponsibleId);
      if (currentAssignment)
        await this.tx.execute(sql`
          UPDATE care.case_assignment SET released_at=clock_timestamp()
          WHERE id=${currentAssignment.id}::uuid`);
      if (nextResponsibleId)
        await this.tx.execute(sql`
          INSERT INTO care.case_assignment(case_id,account_id,assignment_kind,assigned_by_account_id)
          VALUES(${caseId}::uuid,${nextResponsibleId}::uuid,'responsible',${this.actorAccountId}::uuid)`);
      if (existing.state === 'waiting' && nextResponsibleId) {
        await this.tx.execute(sql`
          UPDATE care.case_file
          SET current_state_id=(SELECT id FROM care.case_state WHERE code='assigned' AND active),
            state_change_reason='Asignación de responsable',
            updated_by_account_id=${this.actorAccountId}::uuid
          WHERE id=${caseId}::uuid`);
        transitionedToAssigned = true;
      }
    }

    if (!transitionedToAssigned) {
      await this.tx.execute(sql`
        UPDATE care.case_file SET updated_by_account_id=${this.actorAccountId}::uuid
        WHERE id=${caseId}::uuid`);
    }
    return this.readDetail(caseId, false);
  }

  async detail(caseId: string): Promise<CaseWorkflowView> {
    return this.readDetail(caseId, false);
  }

  private normalizeDraft(person: PersonDraft, intake: IntakeDraft): CleanDraft {
    const givenNames = normalizeIdentityName(person.givenNames, 'givenNames');
    const familyNames = normalizeIdentityName(person.familyNames, 'familyNames');
    const identityDocNumber = ciNumber(person);
    const reason = normalizeConsultationReason(intake.consultationReason);
    if (!reason || reason.length > 800)
      throw new CaseIntakeError('invalid_input', { consultationReason: !reason ? 'required' : 'too_long' });
    const originDetail = normalizeOptionalText(intake.originDetail);
    const occupationOther = normalizeOptionalText(person.occupationOther);
    if (occupationOther && occupationOther.length > 140)
      throw new CaseIntakeError('invalid_input', { occupationOther: 'too_long' });
    return { givenNames, familyNames, identityDocNumber, reason, originDetail, occupationOther };
  }

  private async insertPerson(person: PersonDraft, clean: CleanDraft): Promise<string> {
    const result = await this.tx.execute<{ id: string }>(sql`
      INSERT INTO core.person(given_names,family_names,birth_date,sex_recorded,identity_doc_type,
        identity_doc_number,contact_email,contact_phone,created_by_account_id)
      VALUES(${clean.givenNames},${clean.familyNames},${person.birthDate}::date,
        ${person.sexRecorded},${CI_DOCUMENT_TYPE},${clean.identityDocNumber},
        ${optionalEmail(person.contactEmail)},${optionalPhone(person.contactPhone)},${this.actorAccountId}::uuid)
      RETURNING id`);
    const id = result.rows[0]?.id;
    if (!id) throw new CaseIntakeError('unavailable');
    await this.saveAffiliation(id, person);
    return id;
  }

  private async updatePerson(
    personId: string,
    person: PersonDraft,
    clean: CleanDraft,
    mayViewAll: boolean,
  ): Promise<string> {
    const current = await this.tx.execute<PersonRow>(sql`
      SELECT person.id,person.given_names AS "givenNames",person.family_names AS "familyNames",
        person.identity_doc_number AS "identityDocNumber"
      FROM core.person person
      WHERE person.id=${personId}::uuid AND person.active
        AND NOT EXISTS (SELECT 1 FROM iam.account staff WHERE staff.person_id=person.id)
        AND (${mayViewAll} OR ${this.personScopeSql()})
      FOR UPDATE`);
    const existing = current.rows[0];
    if (!existing) throw new CaseIntakeError('not_found');
    if (existing.identityDocNumber !== clean.identityDocNumber)
      throw new CaseIntakeError('invalid_input', { identityDocNumber: 'immutable' });
    await this.tx.execute(sql`
      UPDATE core.person SET given_names=${clean.givenNames},family_names=${clean.familyNames},
        birth_date=${person.birthDate}::date,sex_recorded=${person.sexRecorded},
        contact_email=${optionalEmail(person.contactEmail)},contact_phone=${optionalPhone(person.contactPhone)},
        updated_by_account_id=${this.actorAccountId}::uuid
      WHERE id=${personId}::uuid`);
    await this.saveAffiliation(personId, person);
    return personId;
  }

  private async saveAffiliation(personId: string, person: PersonDraft): Promise<void> {
    const programId = person.academicProgramId;
    let institutionId: string | null = null;
    if (programId) {
      const program = await this.tx.execute<{ institutionId: string }>(sql`
        SELECT program.institution_id AS "institutionId" FROM core.academic_program program
        JOIN core.institution institution ON institution.id=program.institution_id
        WHERE program.id=${programId}::uuid AND program.active AND institution.active`);
      institutionId = program.rows[0]?.institutionId ?? null;
      if (!institutionId)
        throw new CaseIntakeError('invalid_input', { academicProgramId: 'invalid' });
    }
    if (person.occupationId) {
      const occupation = await this.tx.execute<{ code: string }>(sql`
        SELECT code FROM core.occupation WHERE id=${person.occupationId}::uuid AND active`);
      const code = occupation.rows[0]?.code;
      if (!code) throw new CaseIntakeError('invalid_input', { occupationId: 'invalid' });
      if (code === 'other' && !normalizeOptionalText(person.occupationOther))
        throw new CaseIntakeError('invalid_input', { occupationOther: 'required' });
      if (code !== 'other' && normalizeOptionalText(person.occupationOther))
        throw new CaseIntakeError('invalid_input', { occupationOther: 'not_applicable' });
      if (code !== 'student' && person.academicProgramId)
        throw new CaseIntakeError('invalid_input', { academicProgramId: 'not_applicable' });
    } else if (normalizeOptionalText(person.occupationOther)) {
      throw new CaseIntakeError('invalid_input', { occupationOther: 'not_applicable' });
    }

    const current = await this.tx.execute<{
      id: string;
      institutionId: string | null;
      academicProgramId: string | null;
      affiliationKind: string;
      occupationId: string | null;
      occupationOther: string | null;
      startedOn: string | null;
    }>(sql`
      SELECT id,institution_id AS "institutionId",academic_program_id AS "academicProgramId",
        affiliation_kind AS "affiliationKind",occupation_id AS "occupationId",
        occupation_other AS "occupationOther",started_on::text AS "startedOn"
      FROM core.person_affiliation WHERE person_id=${personId}::uuid AND ended_on IS NULL
      ORDER BY started_on DESC NULLS LAST,created_at DESC,id LIMIT 1 FOR UPDATE`);
    const old = current.rows[0];
    const occupationOther = normalizeOptionalText(person.occupationOther);
    const same = old && old.institutionId === institutionId &&
      old.academicProgramId === programId && old.affiliationKind === person.affiliationKind &&
      old.occupationId === person.occupationId && old.occupationOther === occupationOther;
    if (same) return;
    const effectiveDate = sql`(clock_timestamp() AT TIME ZONE 'America/La_Paz')::date`;
    if (old) {
      await this.tx.execute(sql`
        UPDATE core.person_affiliation SET ended_on=GREATEST(COALESCE(started_on,${effectiveDate}),${effectiveDate})
        WHERE id=${old.id}::uuid`);
    }
    await this.tx.execute(sql`
      INSERT INTO core.person_affiliation(person_id,institution_id,academic_program_id,affiliation_kind,
        occupation_id,occupation_other,started_on)
      VALUES(${personId}::uuid,${institutionId}::uuid,${programId}::uuid,${person.affiliationKind},
        ${person.occupationId}::uuid,${occupationOther},${effectiveDate})`);
  }

  private async validateIntakeOrigin(originId: string, originDetail: string | null): Promise<void> {
    const origin = await this.tx.execute<{ code: string }>(sql`
      SELECT code FROM care.intake_origin WHERE id=${originId}::uuid AND active`);
    const originCode = origin.rows[0]?.code;
    if (!originCode) throw new CaseIntakeError('invalid_input', { originId: 'invalid' });
    if (originCode === 'other' && !originDetail)
      throw new CaseIntakeError('invalid_input', { originDetail: 'required' });
    if (originCode !== 'other' && originDetail)
      throw new CaseIntakeError('invalid_input', { originDetail: 'not_applicable' });
  }

  private async insertIntake(personId: string, intake: IntakeDraft, clean: CleanDraft): Promise<string> {
    await this.validateIntakeOrigin(intake.originId, clean.originDetail);
    const created = await this.tx.execute<{ id: string }>(sql`
      INSERT INTO care.intake_request(person_id,origin_id,origin_detail,source_channel,request_summary,
        request_status,received_by_account_id)
      VALUES(${personId}::uuid,${intake.originId}::uuid,${clean.originDetail},${intake.sourceChannel},
        ${clean.reason},'received',${this.actorAccountId}::uuid) RETURNING id`);
    const id = created.rows[0]?.id;
    if (!id) throw new CaseIntakeError('unavailable');
    return id;
  }

  private async updateIntake(intakeId: string, intake: IntakeDraft, clean: CleanDraft): Promise<void> {
    await this.validateIntakeOrigin(intake.originId, clean.originDetail);
    await this.tx.execute(sql`
      UPDATE care.intake_request
      SET origin_id=${intake.originId}::uuid,origin_detail=${clean.originDetail},
        source_channel=${intake.sourceChannel},request_summary=${clean.reason}
      WHERE id=${intakeId}::uuid`);
  }

  private async assertResponsible(accountId: string): Promise<void> {
    const eligible = await this.tx.execute<{ id: string }>(sql`
      SELECT account.id FROM iam.account account
      JOIN iam.account_role assignment ON assignment.account_id=account.id AND assignment.revoked_at IS NULL
      JOIN iam.role role ON role.id=assignment.role_id AND role.code IN ('psychologist','assistant') AND role.active
      JOIN core.person person ON person.id=account.person_id AND person.active
      WHERE account.id=${accountId}::uuid AND account.account_status='active'
        AND (${this.isDirector} OR role.code='assistant' OR account.id=${this.actorAccountId}::uuid)
      LIMIT 1`);
    if (!eligible.rows[0])
      throw new CaseIntakeError('invalid_responsible', { responsibleAccountId: 'invalid' });
  }

  private async openCasesForPerson(personId: string, lock: boolean): Promise<readonly OpenCase[]> {
    if (lock)
      await this.tx.execute(sql`SELECT id FROM core.person WHERE id=${personId}::uuid FOR UPDATE`);
    const rows = await this.tx.execute<OpenCase>(sql`
      SELECT c.id,c.case_number AS code,state.code AS state,state.label AS "stateLabel",
        responsible.name AS "responsibleName"
      FROM care.case_file c JOIN care.case_state state ON state.id=c.current_state_id
      LEFT JOIN LATERAL (
        SELECT concat_ws(' ',person.given_names,person.family_names) AS name
        FROM care.case_assignment assignment JOIN iam.account account ON account.id=assignment.account_id
        JOIN core.person person ON person.id=account.person_id
        WHERE assignment.case_id=c.id AND assignment.assignment_kind='responsible' AND assignment.released_at IS NULL
        LIMIT 1
      ) responsible ON true
      WHERE c.person_id=${personId}::uuid AND c.closed_at IS NULL AND NOT state.is_terminal
        AND (${this.isDirector} OR ${this.caseScopeSql()})
      ORDER BY c.opened_at DESC LIMIT 10`);
    return rows.rows;
  }

  private async hasOpenCaseOutsideScope(personId: string): Promise<boolean> {
    const result = await this.tx.execute<{ exists: boolean }>(sql`
      SELECT EXISTS(
        SELECT 1 FROM care.case_file c JOIN care.case_state state ON state.id=c.current_state_id
        WHERE c.person_id=${personId}::uuid AND c.closed_at IS NULL AND NOT state.is_terminal
          AND NOT (${this.caseScopeSql()})
      ) AS exists`);
    return result.rows[0]?.exists ?? false;
  }

  private async readDetail(caseId: string, linkedRequest: boolean): Promise<CaseWorkflowView> {
    const result = await this.tx.execute<Omit<CaseWorkflowView, 'stateHistory' | 'linkedRequest'>>(sql`
      SELECT c.id,c.case_number AS "caseNumber",c.version_no AS version,state.code AS state,state.label AS "stateLabel",
        c.opened_at::text AS "openedAt",responsible.account_id AS "responsibleAccountId",
        responsible.name AS "responsibleName",creator.name AS "createdByName",
        jsonb_build_object('id',person.id,'givenNames',person.given_names,'familyNames',person.family_names,
          'identityDocNumber',person.identity_doc_number,'birthDate',person.birth_date::text,
          'sexRecorded',person.sex_recorded,'contactEmail',person.contact_email,'contactPhone',person.contact_phone,
          'affiliationKind',affiliation.affiliation_kind,'academicProgramId',affiliation.academic_program_id,
          'academicProgramName',program.name,'occupationId',affiliation.occupation_id,
          'occupationLabel',occupation.label,'occupationOther',affiliation.occupation_other) AS person,
        CASE WHEN intake.id IS NOT NULL THEN jsonb_build_object(
          'originId',intake.origin_id,'originDetail',intake.origin_detail,
          'sourceChannel',intake.source_channel,'consultationReason',intake.request_summary
        ) ELSE NULL END AS intake
      FROM care.case_file c JOIN core.person person ON person.id=c.person_id
      JOIN care.case_state state ON state.id=c.current_state_id
      LEFT JOIN care.intake_request intake ON intake.id=c.intake_request_id
      LEFT JOIN LATERAL (
        SELECT item.* FROM core.person_affiliation item
        WHERE item.person_id=person.id AND item.ended_on IS NULL
        ORDER BY item.started_on DESC NULLS LAST,item.created_at DESC,item.id LIMIT 1
      ) affiliation ON true
      LEFT JOIN core.academic_program program ON program.id=affiliation.academic_program_id
      LEFT JOIN core.occupation occupation ON occupation.id=affiliation.occupation_id
      LEFT JOIN LATERAL (
        SELECT assignment.account_id,concat_ws(' ',professional.given_names,professional.family_names) AS name
        FROM care.case_assignment assignment JOIN iam.account account ON account.id=assignment.account_id
        JOIN core.person professional ON professional.id=account.person_id
        WHERE assignment.case_id=c.id AND assignment.assignment_kind='responsible' AND assignment.released_at IS NULL
        LIMIT 1
      ) responsible ON true
      JOIN LATERAL (
        SELECT concat_ws(' ',person.given_names,person.family_names) AS name
        FROM iam.account account JOIN core.person person ON person.id=account.person_id
        WHERE account.id=c.created_by_account_id
      ) creator ON true
      WHERE c.id=${caseId}::uuid
        AND (${this.isDirector} OR ${this.caseScopeSql()}) LIMIT 1`);
    const detail = result.rows[0];
    if (!detail) throw new CaseIntakeError('not_found');
    const history = await this.tx.execute<CaseStateEvent>(sql`
      SELECT event.id,event.changed_at::text AS "changedAt",previous.code AS "fromState",
        next.code AS "toState",next.label AS "toStateLabel",event.reason
      FROM care.case_state_history event
      LEFT JOIN care.case_state previous ON previous.id=event.from_state_id
      JOIN care.case_state next ON next.id=event.to_state_id
      WHERE event.case_id=${caseId}::uuid ORDER BY event.event_no`);
    await this.tx.execute(sql`SELECT audit.log_access('view_case','care_case_workflow',${caseId}::uuid,true)`);
    await this.tx.execute(sql`SELECT audit.log_access('view_person','care_case_person',${detail.person.id}::uuid,true)`);
    return { ...detail, stateHistory: history.rows, linkedRequest };
  }

  private caseScopeSql() {
    return sql`(c.created_by_account_id=${this.actorAccountId}::uuid OR EXISTS(
      SELECT 1 FROM care.case_assignment scope_assignment
      WHERE scope_assignment.case_id=c.id
        AND scope_assignment.account_id=${this.actorAccountId}::uuid
        AND scope_assignment.released_at IS NULL
    ))`;
  }

  private personScopeSql() {
    return sql`(person.created_by_account_id=${this.actorAccountId}::uuid OR EXISTS(
      SELECT 1 FROM care.case_file c WHERE c.person_id=person.id AND ${this.caseScopeSql()}
    ) OR EXISTS(
      SELECT 1 FROM care.intake_request intake
      WHERE intake.person_id=person.id AND intake.received_by_account_id=${this.actorAccountId}::uuid
    ))`;
  }
}
