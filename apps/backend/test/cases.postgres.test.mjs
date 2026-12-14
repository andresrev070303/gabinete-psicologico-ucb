import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  createIdentityFixture,
  origin,
  password,
} from './helpers/identity-fixture.mjs';

let fixture;
let app;
let admin;
let director;
let psychologistA;
let psychologistB;
let assistant;
let degreeStudent;
let options;

const cookie = (response) => response.headers['set-cookie'][0].split(';')[0];

function call(method, path, body, actor = director) {
  const result = request(app.getHttpServer())
    [method](path)
    .set('Origin', origin);
  if (actor) result.set('Cookie', actor.cookie);
  return body === undefined ? result : result.send(body);
}

async function signIn(email) {
  const response = await call(
    'post',
    '/auth/sign-in',
    { email, password },
    null,
  ).expect(200);
  return {
    id: response.body.identity.accountId,
    sessionId: response.body.session.id,
    cookie: cookie(response),
  };
}

let docSequence = 9100000;
async function createOperationalMember(role, givenNames = 'Operativo') {
  const email = `${role}-${randomUUID()}@example.test`;
  const invitation = (
    await call(
      'post',
      '/accounts/operational-invitations',
      {
        givenNames,
        familyNames: 'Prueba',
        identityDocNumber: String(docSequence++),
        email,
        roleCodes: [role],
      },
      director,
    ).expect(201)
  ).body;
  await call(
    'post',
    '/auth/activations',
    { token: invitation.activationToken, password },
    null,
  ).expect(204);
  return signIn(email);
}

function casePayload(overrides = {}) {
  const studentOcc = options.occupations.find((o) => o.code === 'student');
  const originItem = options.origins.find((o) => o.code === 'student_wellbeing') ?? options.origins[0];
  const programItem = options.programs[0];
  return {
    person: {
      id: null,
      givenNames: 'Paciente',
      familyNames: 'Ejemplo',
      identityDocNumber: String(docSequence++),
      identityDocComplement: '',
      birthDate: '2001-03-10',
      sexRecorded: 'female',
      affiliationKind: 'student',
      academicProgramId: programItem?.id ?? null,
      occupationId: studentOcc?.id ?? null,
      occupationOther: null,
      contactEmail: null,
      contactPhone: null,
      ...overrides.person,
    },
    intake: {
      originId: originItem.id,
      originDetail: null,
      sourceChannel: 'institutional_email',
      consultationReason: 'Dificultades de adaptación académica.',
      ...overrides.intake,
    },
    responsibleAccountId:
      'responsibleAccountId' in overrides ? overrides.responsibleAccountId : null,
    existingCaseId: 'existingCaseId' in overrides ? overrides.existingCaseId : null,
    confirmNewCase: overrides.confirmNewCase ?? false,
  };
}

beforeAll(async () => {
  fixture = await createIdentityFixture({ cases: true });
  app = await fixture.createApp();
  admin = await signIn('administrator@example.test');

  const candidateEmail = `director-${randomUUID()}@example.test`;
  const dirInvite = (
    await call(
      'post',
      '/accounts/director-invitations',
      {
        givenNames: 'Dirección',
        familyNames: 'Gabinete',
        identityDocNumber: String(docSequence++),
        email: candidateEmail,
      },
      admin,
    ).expect(201)
  ).body;
  await call(
    'post',
    '/auth/activations',
    { token: dirInvite.activationToken, password },
    null,
  ).expect(204);
  await call(
    'post',
    `/accounts/${dirInvite.account.accountId}/director-assignment`,
    {},
    admin,
  ).expect(204);
  director = await signIn(candidateEmail);

  psychologistA = await createOperationalMember('psychologist', 'Psicóloga');
  psychologistB = await createOperationalMember('psychologist', 'Otro');
  assistant = await createOperationalMember('assistant', 'Auxiliar');
  degreeStudent = await createOperationalMember('degree_student', 'Tesista');
  options = (await call('get', '/cases/intake/options', undefined, director).expect(200)).body;
});

afterAll(async () => {
  await fixture?.close();
});

test('CP-C02 & CP-C03: opens waiting/assigned cases, allows psychologist->self/assistant only, and blocks assistant intake', async () => {
  // Assistants cannot create cases, search intake people, or read intake options.
  await call('post', '/cases', casePayload(), assistant).expect(403);
  await call('post', '/cases/intake/people/search', { search: 'Lucía' }, assistant).expect(403);
  await call('get', '/cases/intake/options', undefined, assistant).expect(403);

  // Psychologist options include self and active assistants, excluding other psychologists.
  const psychOptions = (await call('get', '/cases/intake/options', undefined, psychologistA).expect(200)).body;
  expect(psychOptions.professionals.some((p) => p.id === psychologistA.id)).toBe(true);
  expect(psychOptions.professionals.some((p) => p.id === assistant.id)).toBe(true);
  expect(psychOptions.professionals.some((p) => p.id === psychologistB.id)).toBe(false);

  // Director opens a waiting case without responsible.
  const waiting = (
    await call('post', '/cases', casePayload(), director).expect(201)
  ).body;
  expect(waiting.state).toBe('waiting');
  expect(waiting.stateLabel).toBe('En espera');
  expect(waiting.responsibleName).toBe(null);
  expect(waiting.stateHistory).toHaveLength(1);
  expect(waiting.stateHistory[0].toState).toBe('waiting');

  // Psychologist opens a case assigned to themselves and another assigned to an assistant,
  // but is rejected when attempting to assign to another psychologist.
  await call(
    'post',
    '/cases',
    casePayload({ responsibleAccountId: psychologistB.id }),
    psychologistA,
  ).expect(409);

  const psychSelfCase = (
    await call(
      'post',
      '/cases',
      casePayload({
        person: { givenNames: 'Lucía', familyNames: 'Mendoza' },
        responsibleAccountId: psychologistA.id,
      }),
      psychologistA,
    ).expect(201)
  ).body;
  expect(psychSelfCase.state).toBe('assigned');
  expect(psychSelfCase.responsibleAccountId).toBe(psychologistA.id);

  const psychToAssistant = (
    await call(
      'post',
      '/cases',
      casePayload({
        person: { givenNames: 'Mateo', familyNames: 'Quiroga' },
        responsibleAccountId: assistant.id,
      }),
      psychologistA,
    ).expect(201)
  ).body;
  expect(psychToAssistant.state).toBe('assigned');
  expect(psychToAssistant.responsibleAccountId).toBe(assistant.id);

  // Duplicate CI is rejected cleanly with 409 and does not create partial intake/case rows.
  const duplicateCi = psychSelfCase.person.identityDocNumber;
  const beforeCases = Number(
    (await fixture.owner.query('SELECT count(*) FROM care.case_file')).rows[0].count,
  );
  const conflict = await call(
    'post',
    '/cases',
    casePayload({ person: { identityDocNumber: duplicateCi } }),
    director,
  ).expect(409);
  expect(conflict.body.code).toBe('identity_document_conflict');
  const afterCases = Number(
    (await fixture.owner.query('SELECT count(*) FROM care.case_file')).rows[0].count,
  );
  expect(afterCases).toBe(beforeCases);
});

test('CP-C01 & CP-C06: enforces creator + assignment case visibility (including assistants), excludes out-of-scope/staff people, and audits access', async () => {
  const directorAssignedToA = (
    await call(
      'post',
      '/cases',
      casePayload({
        person: { givenNames: 'Caso', familyNames: 'Asignado' },
        responsibleAccountId: psychologistA.id,
      }),
      director,
    ).expect(201)
  ).body;

  const directorAssignedToAssistant = (
    await call(
      'post',
      '/cases',
      casePayload({
        person: { givenNames: 'Caso', familyNames: 'Auxiliar' },
        responsibleAccountId: assistant.id,
      }),
      director,
    ).expect(201)
  ).body;

  const onlyB = (
    await call(
      'post',
      '/cases',
      casePayload({
        person: { givenNames: 'Privado', familyNames: 'Segundo' },
        responsibleAccountId: psychologistB.id,
      }),
      psychologistB,
    ).expect(201)
  ).body;

  // Director sees all cases.
  const directorList = (await call('get', '/cases', undefined, director).expect(200)).body;
  expect(directorList.some((c) => c.id === directorAssignedToA.id)).toBe(true);
  expect(directorList.some((c) => c.id === directorAssignedToAssistant.id)).toBe(true);
  expect(directorList.some((c) => c.id === onlyB.id)).toBe(true);

  // Assistant sees only assigned cases and can open their workflow.
  const assistantList = (await call('get', '/cases', undefined, assistant).expect(200)).body;
  expect(assistantList.some((c) => c.id === directorAssignedToAssistant.id)).toBe(true);
  expect(assistantList.some((c) => c.id === onlyB.id)).toBe(false);
  await call('get', `/cases/${directorAssignedToAssistant.id}/workflow`, undefined, assistant).expect(200);
  await call('get', `/cases/${onlyB.id}/workflow`, undefined, assistant).expect(404);

  // Psychologist A sees cases created by director when assigned via care.case_assignment,
  // and does NOT see Psychologist B's unrelated cases.
  const listA = (await call('get', '/cases', undefined, psychologistA).expect(200)).body;
  expect(listA.some((c) => c.id === directorAssignedToA.id)).toBe(true);
  expect(listA.some((c) => c.id === onlyB.id)).toBe(false);

  // Psychologist A can open the assigned case detail and access is audited.
  const detailA = (
    await call('get', `/cases/${directorAssignedToA.id}/workflow`, undefined, psychologistA).expect(200)
  ).body;
  expect(detailA.id).toBe(directorAssignedToA.id);
  const auditRows = await fixture.owner.query(
    `SELECT action, target_kind FROM audit.access_event
     WHERE actor_account_id=$1 AND target_id IN ($2,$3)`,
    [psychologistA.id, directorAssignedToA.id, directorAssignedToA.person.id],
  );
  expect(auditRows.rows.some((r) => r.action === 'view_case' && r.target_kind === 'care_case_workflow')).toBe(true);
  expect(auditRows.rows.some((r) => r.action === 'view_person' && r.target_kind === 'care_case_person')).toBe(true);

  // Psychologist A cannot read or overwrite Psychologist B's patient or staff accounts.
  await call('get', `/cases/${onlyB.id}/workflow`, undefined, psychologistA).expect(404);
  const searchB = (
    await call('post', '/cases/intake/people/search', { search: 'Privado' }, psychologistA).expect(200)
  ).body;
  expect(searchB).toEqual([]);
  const searchStaff = (
    await call('post', '/cases/intake/people/search', { search: 'Gabinete' }, psychologistA).expect(200)
  ).body;
  expect(searchStaff).toEqual([]);

  await call(
    'post',
    '/cases',
    casePayload({
      person: {
        id: onlyB.person.id,
        givenNames: 'Sobrescrito',
        familyNames: 'Ilegal',
        identityDocNumber: onlyB.person.identityDocNumber,
      },
    }),
    psychologistA,
  ).expect(404);

  const directorRow = await fixture.owner.query(
    'SELECT person_id FROM iam.account WHERE id=$1',
    [director.id],
  );
  const directorPersonId = directorRow.rows[0].person_id;

  await call(
    'post',
    '/cases',
    casePayload({
      person: {
        id: directorPersonId,
        givenNames: 'Director',
        familyNames: 'Alterado',
        identityDocNumber: '9100001',
      },
    }),
    psychologistA,
  ).expect(404);

  // Unauthorized roles receive 403.
  await call('get', '/cases', undefined, admin).expect(403);
  await call('get', '/cases', undefined, degreeStudent).expect(403);
});

test('Director edits existing case with optimistic locking, transitions waiting -> assigned, and blocks operational edits', async () => {
  const created = (
    await call(
      'post',
      '/cases',
      casePayload({ person: { givenNames: 'Sofía', familyNames: 'Morales' } }),
      director,
    ).expect(201)
  ).body;
  expect(created.state).toBe('waiting');
  expect(created.version).toBe(1);

  const updateBody = {
    version: created.version,
    person: {
      id: created.person.id,
      givenNames: 'Sofía Valeria',
      familyNames: 'Morales Díaz',
      identityDocNumber: created.person.identityDocNumber,
      identityDocComplement: '',
      birthDate: '2001-03-10',
      sexRecorded: 'female',
      affiliationKind: 'student',
      academicProgramId: created.person.academicProgramId,
      occupationId: created.person.occupationId,
      occupationOther: null,
      contactEmail: 'sofia@ucb.edu.bo',
      contactPhone: '+591 70001122',
    },
    intake: {
      originId: created.intake.originId,
      originDetail: created.intake.originDetail,
      sourceChannel: 'in_person',
      consultationReason: 'Motivo actualizado por Dirección tras entrevista inicial.',
    },
    responsibleAccountId: assistant.id,
  };

  // Non-directors cannot edit cases.
  await call('patch', `/cases/${created.id}`, updateBody, psychologistA).expect(403);
  await call('patch', `/cases/${created.id}`, updateBody, assistant).expect(403);

  // Director assigns assistant (transitions waiting -> assigned) and updates person + intake.
  const edited = (
    await call('patch', `/cases/${created.id}`, updateBody, director).expect(200)
  ).body;
  expect(edited.state).toBe('assigned');
  expect(edited.responsibleAccountId).toBe(assistant.id);
  expect(edited.person.givenNames).toBe('Sofía Valeria');
  expect(edited.intake.consultationReason).toBe('Motivo actualizado por Dirección tras entrevista inicial.');
  expect(edited.stateHistory.map((e) => [e.fromState, e.toState])).toEqual([
    [null, 'waiting'],
    ['waiting', 'assigned'],
  ]);
  expect(edited.version).toBeGreaterThan(1);

  // Stale version fails with 409 version_conflict.
  await call('patch', `/cases/${created.id}`, updateBody, director)
    .expect(409)
    .then((res) => expect(res.body.code).toBe('version_conflict'));
});

test('CP-C04 & CP-C05: links follow-up intake requests cleanly and enforces composite person foreign keys in PostgreSQL', async () => {
  const first = (
    await call(
      'post',
      '/cases',
      casePayload({
        person: { givenNames: 'Elena', familyNames: 'Vargas' },
        responsibleAccountId: psychologistA.id,
      }),
      director,
    ).expect(201)
  ).body;

  // Opening another case for the same person without confirmNewCase triggers 409 open_case_exists.
  const openConflict = await call(
    'post',
    '/cases',
    casePayload({
      person: {
        id: first.person.id,
        givenNames: first.person.givenNames,
        familyNames: first.person.familyNames,
        identityDocNumber: first.person.identityDocNumber,
      },
    }),
    psychologistA,
  ).expect(409);
  expect(openConflict.body.code).toBe('open_case_exists');

  // Linking to the existing open case preserves state/responsible and records care.case_intake_request.
  const linked = (
    await call(
      'post',
      '/cases',
      casePayload({
        person: {
          id: first.person.id,
          givenNames: first.person.givenNames,
          familyNames: first.person.familyNames,
          identityDocNumber: first.person.identityDocNumber,
        },
        intake: { consultationReason: 'Nueva solicitud vinculada al caso abierto.' },
        existingCaseId: first.id,
      }),
      psychologistA,
    ).expect(201)
  ).body;
  expect(linked.linkedRequest).toBe(true);
  expect(linked.id).toBe(first.id);
  expect(linked.state).toBe('assigned');
  const linkedCount = Number(
    (
      await fixture.owner.query(
        'SELECT count(*) FROM care.case_intake_request WHERE case_id=$1',
        [first.id],
      )
    ).rows[0].count,
  );
  expect(linkedCount).toBe(2);

  // CP-C05: PostgreSQL composite FKs reject linking a case of Person A with an intake request of Person B.
  const otherCase = (
    await call(
      'post',
      '/cases',
      casePayload({ person: { givenNames: 'Marco', familyNames: 'Rojas' } }),
      director,
    ).expect(201)
  ).body;
  const originId = options.origins[0].id;
  await expect(
    fixture.asActor({ accountId: director.id, sessionId: director.sessionId }, async (client) => {
      const intake = await client.query(
        `INSERT INTO care.intake_request(person_id,origin_id,source_channel,request_summary,request_status,received_by_account_id)
         VALUES($1,$2,'in_person','Cruce inválido','received',$3) RETURNING id`,
        [otherCase.person.id, originId, director.id],
      );
      await client.query(
        `INSERT INTO care.case_intake_request(case_id,intake_request_id,person_id,linked_by_account_id)
         VALUES($1,$2,$3,$4)`,
        [first.id, intake.rows[0].id, first.person.id, director.id],
      );
    }),
  ).rejects.toThrow();
});
