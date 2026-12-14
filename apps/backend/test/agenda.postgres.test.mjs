import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import request from 'supertest';
import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import { GoogleHolidaySource } from '../src/modules/agenda/infrastructure/google-holiday-source.js';
import { CalendarificHolidaySource } from '../src/modules/agenda/infrastructure/calendarific-holiday-source.js';
import {
  createIdentityFixture,
  origin,
  password,
} from './helpers/identity-fixture.mjs';
let fixture,
  app,
  admin,
  director,
  psychologist,
  assistant,
  outsider,
  rooms,
  cases;
const cookie = (response) => response.headers['set-cookie'][0].split(';')[0];
function call(method, path, body, actor = psychologist) {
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
let documentNumber = 8000000;
async function member(role) {
  const email = `${role}-${randomUUID()}@example.test`;
  const invitation = (
    await call(
      'post',
      '/accounts/operational-invitations',
      {
        givenNames: 'Agenda',
        familyNames: 'Participante',
        identityDocNumber: String(documentNumber++),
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
function draft(overrides = {}) {
  return {
    id: randomUUID(),
    roomId: rooms[0].id,
    kind: 'practice',
    date: '2099-01-05',
    startTime: '09:00',
    endTime: '10:00',
    caseId: null,
    note: null,
    ...overrides,
  };
}
const create = async (input = draft(), actor = psychologist) =>
  (await call('post', '/agenda/reservations', input, actor).expect(201)).body;
const bodyChange = (input, version = 1) => {
  const { id: _, ...rest } = input;
  return { ...rest, version };
};
beforeAll(async () => {
  fixture = await createIdentityFixture({ agenda: true });
  app = await fixture.createApp();
  admin = await signIn('administrator@example.test');
  const email = 'agenda-director@example.test';
  const invitation = (
    await call(
      'post',
      '/accounts/director-invitations',
      {
        givenNames: 'Carla',
        familyNames: 'Agenda',
        email,
        identityDocNumber: String(documentNumber++),
      },
      admin,
    ).expect(201)
  ).body;
  await call(
    'post',
    '/auth/activations',
    { token: invitation.activationToken, password },
    null,
  ).expect(204);
  await call(
    'post',
    `/accounts/${invitation.account.accountId}/director-assignment`,
    {},
    admin,
  ).expect(204);
  director = await signIn(email);
  psychologist = await member('psychologist');
  assistant = await member('assistant');
  outsider = await member('degree_student');
  rooms = (await call('get', '/agenda/rooms').expect(200)).body;
  cases = await fixture.asActor(
    { accountId: director.id, sessionId: director.sessionId },
    async (tx) => {
      const service = (
        await tx.query(
          "INSERT INTO care.service_type(code,name) VALUES('agenda_demo','Scheduling demo') RETURNING id",
        )
      ).rows[0].id;
      const state = (
        await tx.query(
          "INSERT INTO care.case_state(code,label) VALUES('agenda_demo_open','Open') RETURNING id",
        )
      ).rows[0].id;
      const result = [];
      for (let index = 0; index < 4; index++) {
        const person = (
          await tx.query(
            "INSERT INTO core.person(given_names,family_names) VALUES($1,'Fictitious Patient') RETURNING id",
            [`Demo ${index + 1}`],
          )
        ).rows[0].id;
        const record = (
          await tx.query(
            'INSERT INTO care.case_file(case_number,person_id,service_type_id,current_state_id) VALUES($1,$2,$3,$4) RETURNING id',
            [`AGENDA-DEMO-${index + 1}`, person, service, state],
          )
        ).rows[0];
        if (index < 2)
          await tx.query(
            "INSERT INTO care.case_assignment(case_id,account_id,assignment_kind) VALUES($1,$2,'responsible')",
            [record.id, index === 0 ? psychologist.id : assistant.id],
          );
        result.push(record.id);
      }
      return result;
    },
  );
});
afterAll(async () => {
  await fixture?.close();
});

test('restricts agenda to explicit roles, installs four rooms and keeps office unavailable', async () => {
  expect(rooms.map((room) => room.name).sort()).toEqual(
    [
      'Sala 1',
      'Sala 2',
      'Cámara Gesell',
      'Laboratorio de neuropsicología (NeuroLab)',
    ].sort(),
  );
  await call('get', '/agenda/rooms', undefined, null).expect(401);
  await call('get', '/agenda/rooms', undefined, admin).expect(403);
  await call('get', '/agenda/rooms', undefined, outsider).expect(403);
});
test('locks authorized references without granting clinical writes to the runtime role', async () => {
  const client = await fixture.runtime.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT audit.set_request_context($1,$2,$3)', [
      psychologist.id,
      psychologist.sessionId,
      randomUUID(),
    ]);
    const result = (
      await client.query(
        'SELECT agenda.lock_booking_references($1,$2) AS field',
        [rooms[0].id, cases[0]],
      )
    ).rows[0];
    expect(result.field).toBe(null);
    expect(
      (
        await client.query(
          "SELECT has_table_privilege(current_user,'care.case_file','UPDATE') AS allowed",
        )
      ).rows[0].allowed,
    ).toBe(false);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
test('exposes informational holidays only to agenda readers and rejects unbounded or forged source queries', async () => {
  const departments = vi
    .spyOn(app.get(CalendarificHolidaySource), 'load')
    .mockResolvedValue({
      items: [
        {
          id: 'remote',
          date: '2026-09-15',
          name: 'Aniversario de Cochabamba',
          scope: 'departmental',
          department: 'Cochabamba',
        },
      ],
      status: 'available',
      updatedAt: '2026-09-01T12:00:00Z',
    });
  const source = vi
    .spyOn(app.get(GoogleHolidaySource), 'load')
    .mockResolvedValue({
      items: [
        {
          id: 'national',
          date: '2026-08-06',
          name: 'Día de la Independencia',
          scope: 'national',
          department: null,
        },
      ],
      status: 'available',
      updatedAt: '2026-12-09T12:00:00Z',
    });
  try {
    const path = '/agenda/holidays?from=2026-09-01&to=2026-09-30';
    await call('get', path, undefined, null).expect(401);
    await call('get', path, undefined, admin).expect(403);
    await call('get', path, undefined, outsider).expect(403);
    expect(source).not.toHaveBeenCalled();
    expect(departments).not.toHaveBeenCalled();
    for (const actor of [director, psychologist, assistant]) {
      const result = (await call('get', path, undefined, actor).expect(200))
        .body;
      expect(
        result.items.find((item) => item.department === 'Cochabamba'),
      ).toMatchObject({
        date: '2026-09-15',
        name: 'Aniversario de Cochabamba',
        scope: 'departmental',
      });
      expect(result.nationalStatus).toBe('available');
      expect(result.departmentalStatus).toBe('fallback');
      expect(result.items.some((item) => item.date === '2026-09-14')).toBe(
        false,
      );
      expect(result.departmentalUpdatedAt).toBe('2026-09-01T12:00:00Z');
    }
    await call('get', '/agenda/holidays?from=2026-01-01&to=2026-12-31').expect(
      400,
    );
    await call('get', path + '&url=https://example.test').expect(400);
    await call('get', path + '&api_key=client-key').expect(400);
  } finally {
    source.mockRestore();
    departments.mockRestore();
  }
});
test('searches assigned patient names, hides other cases and audits private lookup', async () => {
  const own = (await call('post', '/agenda/cases/search', {}).expect(200)).body;
  expect(own).toEqual([
    {
      id: cases[0],
      code: 'AGENDA-DEMO-1',
      patientName: 'Demo 1 Fictitious Patient',
    },
  ]);
  const named = (
    await call('post', '/agenda/cases/search', { search: 'Fictitious' }).expect(
      200,
    )
  ).body;
  expect(named).toEqual(own);
  expect(
    (
      await call('post', '/agenda/cases/search', { search: 'Demo 2' }).expect(
        200,
      )
    ).body,
  ).toEqual([]);
  const assigned = (
    await call(
      'post',
      '/agenda/cases/search',
      { search: 'Demo 2' },
      assistant,
    ).expect(200)
  ).body;
  expect(assigned).toEqual([
    {
      id: cases[1],
      code: 'AGENDA-DEMO-2',
      patientName: 'Demo 2 Fictitious Patient',
    },
  ]);
  await call('post', '/agenda/cases/search', {}, admin).expect(403);
  await call('post', '/agenda/cases/search', {}, outsider).expect(403);
  const all = (
    await call('post', '/agenda/cases/search', {}, director).expect(200)
  ).body;
  expect(all).toHaveLength(4);
  expect(all[0].patientName).toContain('Fictitious');
  const logs = (
    await fixture.owner.query(
      "SELECT * FROM audit.access_event WHERE target_kind='agenda_patient'",
    )
  ).rows;
  expect(logs.some((event) => event.actor_account_id === director.id)).toBe(
    true,
  );
  expect(logs.some((event) => event.actor_account_id === psychologist.id)).toBe(
    true,
  );
  expect(logs.some((event) => event.actor_account_id === assistant.id)).toBe(
    true,
  );
  expect(JSON.stringify(logs)).not.toContain('Fictitious');
});
test('returns field errors and rejects forged authors, bad categories, Sunday and invalid duration', async () => {
  const response = await call(
    'post',
    '/agenda/reservations',
    draft({
      roomId: '',
      date: '2099-02-30',
      startTime: '25:00',
      endTime: '09:60',
    }),
  ).expect(400);
  expect(response.body.fieldErrors).toMatchObject({
    roomId: 'required',
    date: 'invalid_date',
    startTime: 'invalid_time',
    endTime: 'invalid_time',
  });
  await call(
    'post',
    '/agenda/reservations',
    draft({ bookedByAccountId: director.id }),
  ).expect(400);
  await call(
    'post',
    '/agenda/reservations',
    draft({ kind: 'evaluation' }),
  ).expect(400);
  await call(
    'post',
    '/agenda/reservations',
    draft({ kind: 'consultation', caseId: cases[1] }),
  ).expect(409);
  await call(
    'post',
    '/agenda/reservations',
    draft({ date: '2099-01-04' }),
  ).expect(400);
  await call(
    'post',
    '/agenda/reservations',
    draft({ endTime: '12:00' }),
  ).expect(400);
  await call(
    'post',
    '/agenda/reservations',
    draft({ endTime: '08:00' }),
  ).expect(400);
  await call(
    'post',
    '/agenda/reservations',
    draft({ date: '2000-01-03' }),
  ).expect(400);
  await call(
    'post',
    '/agenda/reservations',
    draft({ note: 'a\u0000b' }),
  ).expect(400);
  await call(
    'get',
    '/agenda/reservations?from=2099-01-01&to=2099-12-31',
  ).expect(400);
  await call('post', '/agenda/cases/search', { accountId: director.id }).expect(
    400,
  );
});
test('creates a clinical booking and projects shared, owner and Director details separately', async () => {
  const input = draft({
    kind: 'session',
    caseId: cases[0],
    note: 'Preparar material 2 — evaluación.',
  });
  const owner = await create(input);
  expect(owner.privateDetails.caseCode).toBe('AGENDA-DEMO-1');
  expect(owner.privateDetails.patientName).toBe('Demo 1 Fictitious Patient');
  const shared = (
    await call(
      'get',
      '/agenda/reservations?from=2099-01-05&to=2099-01-11',
      undefined,
      assistant,
    ).expect(200)
  ).body;
  expect(shared.items.some((item) => item.id === input.id)).toBe(true);
  expect(JSON.stringify(shared)).not.toMatch(
    /caseId|caseCode|patientName|Preparar|Fictitious|session/u,
  );
  const other = (
    await call(
      'get',
      `/agenda/reservations/${input.id}`,
      undefined,
      assistant,
    ).expect(200)
  ).body;
  expect(other.canEdit).toBe(false);
  expect(other).not.toHaveProperty('privateDetails');
  expect(other).not.toHaveProperty('history');
  const coordination = (
    await call(
      'get',
      `/agenda/reservations/${input.id}`,
      undefined,
      director,
    ).expect(200)
  ).body;
  expect(coordination.privateDetails.patientName).toContain('Fictitious');
  expect(coordination.canEdit).toBe(true);
  await call(
    'patch',
    `/agenda/reservations/${input.id}`,
    bodyChange(input),
    assistant,
  ).expect(403);
  await call(
    'post',
    `/agenda/reservations/${input.id}/cancel`,
    { version: 1 },
    assistant,
  ).expect(403);
});
test('replays creation safely, preserves case link, conditional versions and original attribution', async () => {
  const input = draft({
    startTime: '11:00',
    endTime: '12:00',
    kind: 'consultation',
    caseId: cases[0],
  });
  await create(input);
  await create(input);
  expect(
    (
      await fixture.owner.query(
        'SELECT count(*) FROM agenda.appointment WHERE id=$1',
        [input.id],
      )
    ).rows[0].count,
  ).toBe('1');
  await call('post', '/agenda/reservations', {
    ...input,
    note: 'Different',
  }).expect(409);
  const changed = (
    await call(
      'patch',
      `/agenda/reservations/${input.id}`,
      bodyChange({ ...input, roomId: rooms[1].id, note: 'Adjusted room' }),
      director,
    ).expect(200)
  ).body;
  expect(changed.reservation.version).toBe(2);
  expect(changed.reservation.bookedByAccountId).toBe(psychologist.id);
  expect(changed.history).toHaveLength(1);
  await call(
    'patch',
    `/agenda/reservations/${input.id}`,
    bodyChange(input),
  ).expect(409);
  await call(
    'patch',
    `/agenda/reservations/${input.id}`,
    bodyChange({ ...input, caseId: cases[1] }, 2),
    director,
  ).expect(409);
  await call(
    'post',
    `/agenda/reservations/${input.id}/cancel`,
    { version: 2 },
    director,
  ).expect(200);
  const cancelled = (
    await call(
      'post',
      `/agenda/reservations/${input.id}/cancel`,
      { version: 2 },
      director,
    ).expect(200)
  ).body;
  expect(cancelled.reservation.status).toBe('cancelled');
  expect(cancelled.history).toHaveLength(2);
  await create(
    draft({ startTime: '11:00', endTime: '12:00', roomId: rooms[1].id }),
    assistant,
  );
});
test('arbitrates simultaneous room requests, booker overlaps in other rooms, adjacent intervals and failed edits atomically', async () => {
  const first = draft({ date: '2099-01-06' }),
    second = draft({ date: '2099-01-06' });
  const results = await Promise.all([
    call('post', '/agenda/reservations', first, psychologist),
    call('post', '/agenda/reservations', second, assistant),
  ]);
  expect(results.map((item) => item.status).sort()).toEqual([201, 409]);
  expect(results.find((item) => item.status === 409).body.code).toBe(
    'room_conflict',
  );
  const winner = results[0].status === 201 ? psychologist : assistant;
  await call(
    'post',
    '/agenda/reservations',
    draft({ date: '2099-01-06', roomId: rooms[1].id }),
    winner,
  ).expect(409);
  const adjacent = draft({
    date: '2099-01-06',
    startTime: '10:00',
    endTime: '11:00',
  });
  await create(adjacent, winner);
  await call(
    'patch',
    `/agenda/reservations/${adjacent.id}`,
    bodyChange({ ...adjacent, startTime: '09:30', endTime: '10:30' }),
    winner,
  ).expect(409);
  const retained = (
    await call(
      'get',
      `/agenda/reservations/${adjacent.id}`,
      undefined,
      winner,
    ).expect(200)
  ).body;
  expect(retained.reservation.version).toBe(1);
  expect(retained.history).toEqual([]);
  expect(retained.reservation.startsAt).toContain('14:00:00');
});
test('prevents simultaneous assistant reservations across different rooms without pretending it is a psychologist', async () => {
  const base = draft({ date: '2099-01-07' });
  const results = await Promise.all([
    call('post', '/agenda/reservations', base, assistant),
    call(
      'post',
      '/agenda/reservations',
      { ...base, id: randomUUID(), roomId: rooms[1].id },
      assistant,
    ),
  ]);
  expect(results.map((item) => item.status).sort()).toEqual([201, 409]);
  expect(results.find((item) => item.status === 409).body.code).toBe(
    'person_conflict',
  );
  const records = (
    await fixture.owner.query(
      'SELECT professional_account_id FROM agenda.appointment WHERE booked_by_account_id=$1',
      [assistant.id],
    )
  ).rows;
  expect(records.every((item) => item.professional_account_id === null)).toBe(
    true,
  );
});

test('prevents double-booking the same case across rooms and enforces assigned responsible availability across actors', async () => {
  // Director reserves Sala 1 for unassigned case[2]; attempting a concurrent reservation
  // for the same case[2] in Sala 2 (with no shared professional) triggers case_conflict.
  await create(
    draft({
      date: '2099-01-08',
      startTime: '08:00',
      endTime: '09:00',
      roomId: rooms[0].id,
      kind: 'consultation',
      caseId: cases[2],
    }),
    director,
  );
  await expect(
    fixture.asActor({ accountId: psychologist.id, sessionId: psychologist.sessionId }, (tx) =>
      tx.query(
        `INSERT INTO agenda.appointment(id,room_id,case_id,appointment_kind,starts_at,ends_at,booked_by_account_id,professional_account_id,is_room_reservation,request_fingerprint)
         VALUES($1,$2,$3,'evaluation','2099-01-08T08:00:00-04:00','2099-01-08T09:00:00-04:00',$4,NULL,false,$5)`,
        [randomUUID(), rooms[1].id, cases[2], psychologist.id, randomUUID()],
      ),
    ),
  ).rejects.toMatchObject({ code: '23P01', constraint: 'reservation_case_no_overlap' });

  // Director reserves Sala 1 for case[0] (assigned to psychologist); psychologist cannot book
  // the same case in Sala 2 nor book Sala 2 for a practice at the same time.
  await create(
    draft({
      date: '2099-01-08',
      startTime: '09:00',
      endTime: '10:00',
      roomId: rooms[0].id,
      kind: 'consultation',
      caseId: cases[0],
    }),
    director,
  );
  await call(
    'post',
    '/agenda/reservations',
    draft({
      date: '2099-01-08',
      startTime: '09:00',
      endTime: '10:00',
      roomId: rooms[1].id,
      kind: 'session',
      caseId: cases[0],
    }),
    psychologist,
  )
    .expect(409)
    .then((res) => expect(['case_conflict', 'person_conflict']).toContain(res.body.code));

  await call(
    'post',
    '/agenda/reservations',
    draft({
      date: '2099-01-08',
      startTime: '09:00',
      endTime: '10:00',
      roomId: rooms[1].id,
      kind: 'practice',
      caseId: null,
    }),
    psychologist,
  )
    .expect(409)
    .then((res) => expect(res.body.code).toBe('person_conflict'));

  // Symmetrically, if assistant personally reserves Sala 1 (practice), Director cannot reserve
  // Sala 2 at the same time for case[1] (assigned to assistant).
  await create(
    draft({
      date: '2099-01-09',
      startTime: '10:00',
      endTime: '11:00',
      roomId: rooms[0].id,
      kind: 'practice',
      caseId: null,
    }),
    assistant,
  );
  await call(
    'post',
    '/agenda/reservations',
    draft({
      date: '2099-01-09',
      startTime: '10:00',
      endTime: '11:00',
      roomId: rooms[1].id,
      kind: 'consultation',
      caseId: cases[1],
    }),
    director,
  )
    .expect(409)
    .then((res) => expect(res.body.code).toBe('person_conflict'));
});
test('removes patient visibility after assignment ends without exposing names through shared details', async () => {
  const input = draft({
    date: '2099-01-15',
    kind: 'session',
    caseId: cases[0],
  });
  const own = await create(input);
  expect(own.privateDetails.patientName).toBe('Demo 1 Fictitious Patient');
  const client = await fixture.runtime.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT audit.set_request_context($1,$2,$3)', [
      assistant.id,
      assistant.sessionId,
      randomUUID(),
    ]);
    await expect(
      client.query('SELECT agenda.record_patient_lookup($1)', [input.id]),
    ).rejects.toMatchObject({ code: '23514' });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  await fixture.asActor(
    { accountId: director.id, sessionId: director.sessionId },
    (tx) =>
      tx.query(
        'UPDATE care.case_assignment SET released_at=clock_timestamp() WHERE case_id=$1 AND account_id=$2 AND released_at IS NULL',
        [cases[0], psychologist.id],
      ),
  );
  expect(
    (
      await call('post', '/agenda/cases/search', { search: 'Demo 1' }).expect(
        200,
      )
    ).body,
  ).toEqual([]);
  const released = (
    await call('get', `/agenda/reservations/${input.id}`).expect(200)
  ).body;
  expect(released.privateDetails).toMatchObject({
    caseId: null,
    caseCode: null,
    patientName: null,
  });
  expect(
    (
      await call(
        'get',
        `/agenda/reservations/${input.id}`,
        undefined,
        director,
      ).expect(200)
    ).body.privateDetails.patientName,
  ).toBe('Demo 1 Fictitious Patient');
});

test('retains legacy history and blocks hard deletion, inactive rooms and revoked sessions', async () => {
  const legacy = await fixture.asActor(
    { accountId: director.id, sessionId: director.sessionId },
    async (tx) =>
      (
        await tx.query(
          "INSERT INTO agenda.appointment(room_id,appointment_kind,starts_at,ends_at) VALUES($1,'institutional','2020-01-01T09:00Z','2020-01-01T10:00Z') RETURNING id",
          [rooms[0].id],
        )
      ).rows[0].id,
  );
  const details = (
    await call(
      'get',
      `/agenda/reservations/${legacy}`,
      undefined,
      director,
    ).expect(200)
  ).body;
  expect(details.canEdit).toBe(false);
  expect(details.reservation.managed).toBe(false);
  await call(
    'post',
    `/agenda/reservations/${legacy}/cancel`,
    { version: 1 },
    director,
  ).expect(409);
  await expect(
    fixture.owner.query('DELETE FROM agenda.appointment WHERE id=$1', [legacy]),
  ).rejects.toThrow();
  await fixture.asActor(
    { accountId: director.id, sessionId: director.sessionId },
    (tx) =>
      tx.query('UPDATE agenda.room SET active=false WHERE id=$1', [
        rooms[3].id,
      ]),
  );
  await call(
    'post',
    '/agenda/reservations',
    draft({ roomId: rooms[3].id }),
  ).expect(409);
  await fixture.asActor(
    { accountId: director.id, sessionId: director.sessionId },
    (tx) =>
      tx.query(
        'UPDATE iam.auth_session SET revoked_at=clock_timestamp() WHERE id=$1',
        [assistant.sessionId],
      ),
  );
  await call('get', '/agenda/rooms', undefined, assistant).expect(401);
});

test('seeds four fictitious cases repeatably through verified audit context without patient accounts', async () => {
  const run = promisify(execFile);
  const previousAccounts = (
    await fixture.owner.query('SELECT count(*) FROM iam.account')
  ).rows[0].count;
  for (let attempt = 0; attempt < 2; attempt++) {
    await run(
      process.execPath,
      [
        'scripts/seed-agenda-demo.mjs',
        '--confirm-development',
        '--director',
        director.id,
        '--assignee',
        psychologist.id,
      ],
      {
        env: {
          ...process.env,
          AGENDA_DEMO_DATABASE_URL: fixture.owner.options.connectionString,
        },
      },
    );
  }
  const counts = (
    await fixture.owner.query(
      "SELECT (SELECT count(*) FROM care.case_file WHERE case_number LIKE 'DEMO-AGENDA-%') AS cases,(SELECT count(*) FROM iam.account) AS accounts",
    )
  ).rows[0];
  expect(counts).toEqual({ cases: '4', accounts: previousAccounts });
});
