import { randomUUID, randomBytes, createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import {
  createIdentityFixture,
  password,
  origin,
} from './helpers/identity-fixture.mjs';

let fixture, app, administrator, adminCookie, adminSession;
let nextDocument = 1000000;
function signIn(email = 'administrator@example.test', instance = app) {
  return request(instance.getHttpServer())
    .post('/auth/sign-in')
    .set('Origin', origin)
    .send({ email, password });
}
function cookie(response) {
  return response.headers['set-cookie'][0].split(';')[0];
}
function post(path, body, credential = adminCookie, instance = app) {
  const call = request(instance.getHttpServer())
    .post(path)
    .set('Origin', origin);
  if (credential) call.set('Cookie', credential);
  return call.send(body);
}
async function invite(address = `candidate-${randomUUID()}@example.test`) {
  return (
    await post('/accounts/director-invitations', {
      identityDocNumber: String(nextDocument++),
      givenNames: 'Test',
      familyNames: 'Candidate',
      email: address,
    }).expect(201)
  ).body;
}
async function activatedCandidate() {
  const invited = await invite();
  await post(
    '/auth/activations',
    { token: invited.activationToken, password },
    null,
  ).expect(204);
  return invited;
}
beforeAll(async () => {
  fixture = await createIdentityFixture();
  administrator = fixture.administrator;
  app = await fixture.createApp();
});
beforeEach(async () => {
  const signed = await signIn().expect(200);
  adminCookie = cookie(signed);
  adminSession = signed.body.session.id;
  await fixture.asActor(
    { accountId: administrator.accountId, sessionId: adminSession },
    (client) =>
      client.query(
        "UPDATE iam.account_role ar SET revoked_at=clock_timestamp() FROM iam.role r WHERE r.id=ar.role_id AND r.code='director' AND ar.revoked_at IS NULL",
      ),
  );
});
afterAll(async () => {
  await fixture?.close();
});

test('denies anonymous administration and validates protected fields after authenticating', async () => {
  await request(app.getHttpServer()).get('/accounts').expect(401);
  await post('/accounts/director-invitations', {
    givenNames: 'Test',
    familyNames: 'Candidate',
    email: 'extra@example.test',
    role: 'administrator',
  }).expect(400);
  await request(app.getHttpServer())
    .get('/accounts?pageSize=1000')
    .set('Cookie', adminCookie)
    .expect(400);
});
test('creates a pending candidate with no business role and shows a credential exactly once', async () => {
  const invited = await invite();
  expect(invited.account.status).toBe('invited');
  expect(invited.account.roles).toEqual([]);
  expect(invited.activationToken).toMatch(/^[A-Za-z0-9_-]{43}$/u);
  const saved = (
    await fixture.owner.query(
      'SELECT token_hash FROM iam.account_action_token WHERE account_id=$1',
      [invited.account.accountId],
    )
  ).rows[0];
  expect(saved.token_hash).toHaveLength(32);
  const listed = await request(app.getHttpServer())
    .get('/accounts?pageSize=100')
    .set('Cookie', adminCookie)
    .expect(200);
  expect(
    listed.body.items.some(
      (item) => item.accountId === invited.account.accountId,
    ),
  ).toBe(true);
  expect(JSON.stringify(listed.body)).not.toContain(invited.activationToken);
  expect(JSON.stringify(listed.body)).not.toMatch(
    /password|token_hash|roleHistory|personActive/u,
  );
  await signIn(invited.account.email).expect(401);
});
test('rolls back person creation if a normalized email is already reserved', async () => {
  const invited = await invite();
  const before = (await fixture.owner.query('SELECT count(*) FROM core.person'))
    .rows[0].count;
  await post('/accounts/director-invitations', {
    givenNames: 'Duplicate',
    identityDocNumber: String(nextDocument++),
    familyNames: 'Person',
    email: invited.account.email.toUpperCase(),
  }).expect(409);
  expect(
    (await fixture.owner.query('SELECT count(*) FROM core.person')).rows[0]
      .count,
  ).toBe(before);
});

test('requires CI and persists its normalized complement without changing the names', async () => {
  const input = {
    givenNames: 'Ana',
    familyNames: 'Pérez',
    email: `ci-${randomUUID()}@example.test`,
  };
  const missing = await post('/accounts/director-invitations', input).expect(
    400,
  );
  expect(missing.body.fieldErrors).toEqual({ identityDocNumber: 'required' });
  const created = await post('/accounts/director-invitations', {
    ...input,
    identityDocNumber: ' 00123456 ',
    identityDocComplement: ' 1a ',
    contactPhone: ' +591  70000000 ',
  }).expect(201);
  expect(created.body.account.identityDocNumber).toBe('00123456-1A');
  expect(created.body.account.contactPhone).toBe('+591 70000000');
  const saved = await fixture.owner.query(
    'SELECT p.identity_doc_type,p.identity_doc_number,p.contact_phone FROM core.person p JOIN iam.account a ON a.person_id=p.id WHERE a.id=$1',
    [created.body.account.accountId],
  );
  expect(saved.rows[0]).toEqual({
    identity_doc_type: 'ci',
    identity_doc_number: '00123456-1A',
    contact_phone: '+591 70000000',
  });
  const before = await fixture.owner.query('SELECT count(*) FROM core.person');
  const duplicate = await post('/accounts/director-invitations', {
    ...input,
    email: `ci-${randomUUID()}@example.test`,
    identityDocNumber: '00123456',
    identityDocComplement: '1a',
  }).expect(409);
  expect(duplicate.body.code).toBe('identity_document_conflict');
  expect(
    (await fixture.owner.query('SELECT count(*) FROM core.person')).rows,
  ).toEqual(before.rows);
});

test('serializes duplicate CI invitations without leaving partial accounts', async () => {
  const identityDocNumber = String(nextDocument++);
  const before = (await fixture.owner.query('SELECT count(*) FROM iam.account'))
    .rows[0].count;
  const outcomes = await Promise.all(
    [1, 2].map(() =>
      post('/accounts/director-invitations', {
        givenNames: 'Ana',
        familyNames: 'Pérez',
        identityDocNumber,
        email: `concurrent-${randomUUID()}@example.test`,
      }),
    ),
  );
  expect(
    outcomes
      .map((response) => response.status)
      .sort((left, right) => left - right),
  ).toEqual([201, 409]);
  expect(outcomes.find((response) => response.status === 409).body.code).toBe(
    'identity_document_conflict',
  );
  expect(
    Number(
      (await fixture.owner.query('SELECT count(*) FROM iam.account')).rows[0]
        .count,
    ),
  ).toBe(Number(before) + 1);
});

test('searches account names, email and CI before counting and paginating, treating special characters literally', async () => {
  const marker = `search-${randomUUID()}`;
  const created = [];
  for (const familyNames of ['Única', 'Compartida']) {
    const response = await post('/accounts/director-invitations', {
      givenNames: 'Lucía',
      familyNames,
      email: `${marker}-${created.length}@example.test`,
      identityDocNumber: String(nextDocument++),
      identityDocComplement: '1a',
    }).expect(201);
    created.push(response.body.account);
  }
  const find = (search, page = 1) =>
    request(app.getHttpServer())
      .get('/accounts')
      .query({ search, page, pageSize: 1 })
      .set('Cookie', adminCookie)
      .expect(200);
  const first = await find(marker);
  const second = await find(marker, 2);
  expect(first.body.total).toBe(2);
  expect(second.body.total).toBe(2);
  expect(first.body.items).toHaveLength(1);
  expect(second.body.items).toHaveLength(1);
  expect(first.body.items[0].familyNames).toBe('Compartida');
  expect(second.body.items[0].familyNames).toBe('Única');
  expect(first.body.items[0].accountId).not.toBe(
    second.body.items[0].accountId,
  );
  for (const search of [
    created[0].identityDocNumber.toLowerCase(),
    created[0].email.toUpperCase(),
    'lucía única',
    'LUCI\u0301A U\u0301NICA',
  ]) {
    const found = await find(search);
    expect(found.body.total, search).toBe(1);
    expect(found.body.items[0].accountId).toBe(created[0].accountId);
  }
  for (const search of ['%', '_', "' OR true--"])
    expect((await find(search)).body.total).toBe(0);
});
test('activates once without issuing a browser session and attributes password changes to a closed action session', async () => {
  const invited = await invite();
  const activated = await post(
    '/auth/activations',
    { token: invited.activationToken, password },
    null,
  ).expect(204);
  expect(activated.headers['set-cookie']).toBeUndefined();
  await post(
    '/auth/activations',
    { token: invited.activationToken, password },
    null,
  ).expect(400);
  const signed = await signIn(invited.account.email).expect(200);
  expect(signed.body.identity.roles).toEqual([]);
  const audit = (
    await fixture.owner.query(
      "SELECT ce.actor_account_id,s.session_kind,s.revoked_at FROM audit.change_event ce JOIN iam.auth_session s ON s.id=ce.auth_session_id WHERE ce.table_name='account' AND ce.row_id=$1 AND ce.operation='UPDATE' ORDER BY ce.occurred_at LIMIT 1",
      [invited.account.accountId],
    )
  ).rows[0];
  expect(audit.actor_account_id).toBe(invited.account.accountId);
  expect(audit.session_kind).toBe('account_activation');
  expect(audit.revoked_at).not.toBeNull();
  await request(app.getHttpServer())
    .get('/accounts')
    .set('Cookie', cookie(signed))
    .expect(403);
});
test('rejects malformed, expired and revoked action links and preserves the pending account', async () => {
  await post('/auth/activations', { token: 'invalid', password }, null).expect(
    400,
  );
  await post(
    '/auth/activations',
    { token: 'x'.repeat(43), password: 'short' },
    null,
  ).expect(400);
  const invited = await invite();
  await fixture.asActor(
    { accountId: administrator.accountId, sessionId: adminSession },
    (client) =>
      client.query(
        'UPDATE iam.account_action_token SET revoked_at=clock_timestamp() WHERE account_id=$1',
        [invited.account.accountId],
      ),
  );
  await post(
    '/auth/activations',
    { token: invited.activationToken, password },
    null,
  ).expect(400);
  expect(
    (
      await fixture.owner.query(
        'SELECT account_status FROM iam.account WHERE id=$1',
        [invited.account.accountId],
      )
    ).rows[0].account_status,
  ).toBe('invited');
});
test('consumes a link only once across two application instances', async () => {
  const invited = await invite();
  const second = await fixture.createApp();
  const outcomes = await Promise.all([
    post(
      '/auth/activations',
      { token: invited.activationToken, password },
      null,
    ),
    post(
      '/auth/activations',
      { token: invited.activationToken, password },
      null,
      second,
    ),
  ]);
  expect(outcomes.map((result) => result.status).sort((a, b) => a - b)).toEqual(
    [204, 400],
  );
});
test('requires explicit designation and revokes the candidate browser session when its role changes', async () => {
  const invited = await activatedCandidate();
  const signed = await signIn(invited.account.email).expect(200);
  await post(
    `/accounts/${invited.account.accountId}/director-assignment`,
    {},
  ).expect(204);
  await request(app.getHttpServer())
    .get('/auth/me')
    .set('Cookie', cookie(signed))
    .expect(401);
  const director = await signIn(invited.account.email).expect(200);
  expect(director.body.identity.roles).toEqual(['director']);
  expect(director.body.identity.permissions).toHaveLength(10);
  const scoped = await request(app.getHttpServer())
    .get('/accounts')
    .set('Cookie', cookie(director))
    .expect(200);
  expect(scoped.body.items).toEqual([]);
  await post(
    '/accounts/director-invitations',
    {
      givenNames: 'Forbidden',
      familyNames: 'Candidate',
      email: 'denied@example.test',
    },
    cookie(director),
  ).expect(403);
});
test('rejects an unactivated candidate, self-assignment and missing accounts', async () => {
  const pending = await invite();
  await post(
    `/accounts/${pending.account.accountId}/director-assignment`,
    {},
  ).expect(409);
  await post(
    `/accounts/${administrator.accountId}/director-assignment`,
    {},
  ).expect(409);
  await post(`/accounts/${randomUUID()}/director-assignment`, {}).expect(404);
  await post('/accounts/not-a-uuid/director-assignment', {}).expect(400);
});
test('serializes concurrent director designations and preserves the previous grant as revoked history', async () => {
  const first = await activatedCandidate();
  const second = await activatedCandidate();
  const outcomes = await Promise.all([
    post(`/accounts/${first.account.accountId}/director-assignment`, {}),
    post(`/accounts/${second.account.accountId}/director-assignment`, {}),
  ]);
  expect(outcomes.map((result) => result.status)).toEqual([204, 204]);
  const grants = await fixture.owner.query(
    "SELECT revoked_at FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE r.code='director' AND ar.account_id=ANY($1::uuid[])",
    [[first.account.accountId, second.account.accountId]],
  );
  expect(grants.rows.filter((row) => row.revoked_at === null)).toHaveLength(1);
  expect(grants.rows.filter((row) => row.revoked_at !== null)).toHaveLength(1);
});
test('requires fresh password authentication before sensitive account operations', async () => {
  const client = await fixture.owner.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'ALTER TABLE iam.auth_session DISABLE TRIGGER auth_session_identity_guard',
    );
    await client.query('SELECT audit.set_request_context($1,$2,$3)', [
      administrator.accountId,
      adminSession,
      randomUUID(),
    ]);
    await client.query(
      "UPDATE iam.auth_session SET created_at=clock_timestamp()-interval '11 minutes' WHERE id=$1",
      [adminSession],
    );
    await client.query(
      'ALTER TABLE iam.auth_session ENABLE TRIGGER auth_session_identity_guard',
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  const denied = await post('/accounts/director-invitations', {
    givenNames: 'Test',
    familyNames: 'Fresh',
    identityDocNumber: String(nextDocument++),
    email: 'fresh@example.test',
  }).expect(403);
  expect(denied.body.code).toBe('reauthentication_required');
});
test('returns only the predefined role catalog and rejects cross-site activation', async () => {
  const roles = await request(app.getHttpServer())
    .get('/roles')
    .set('Cookie', adminCookie)
    .expect(200);
  expect(roles.body).toHaveLength(5);
  const invited = await invite();
  await request(app.getHttpServer())
    .post('/auth/activations')
    .set('Origin', 'https://foreign.example')
    .set('Sec-Fetch-Site', 'cross-site')
    .send({ token: invited.activationToken, password })
    .expect(403);
});

test('rejects expired tokens without changing the pending account', async () => {
  const invited = await invite();
  const raw = randomBytes(32).toString('base64url');
  await fixture.asActor(
    { accountId: administrator.accountId, sessionId: adminSession },
    async (client) => {
      await client.query(
        'UPDATE iam.account_action_token SET revoked_at=clock_timestamp() WHERE account_id=$1',
        [invited.account.accountId],
      );
      await client.query(
        "INSERT INTO iam.account_action_token(account_id,purpose,token_hash,created_at,expires_at) VALUES($1,'director_activation',$2,clock_timestamp()-interval '2 days',clock_timestamp()-interval '1 day')",
        [invited.account.accountId, createHash('sha256').update(raw).digest()],
      );
    },
  );
  await post('/auth/activations', { token: raw, password }, null).expect(400);
});

test('rolls back password activation and its action session when mandatory audit work fails', async () => {
  const invited = await invite();
  await fixture.owner.query(
    "CREATE FUNCTION iam.reject_test_activation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Simulated activation failure'; END $$; CREATE TRIGGER reject_test_activation BEFORE UPDATE ON iam.account_action_token FOR EACH ROW WHEN(NEW.consumed_at IS NOT NULL) EXECUTE FUNCTION iam.reject_test_activation()",
  );
  try {
    const response = await post(
      '/auth/activations',
      { token: invited.activationToken, password },
      null,
    ).expect(503);
    expect(JSON.stringify(response.body)).not.toContain('Simulated');
    const row = (
      await fixture.owner.query(
        'SELECT account_status,password_hash FROM iam.account WHERE id=$1',
        [invited.account.accountId],
      )
    ).rows[0];
    expect(row).toEqual({ account_status: 'invited', password_hash: null });
    expect(
      (
        await fixture.owner.query(
          'SELECT count(*)::int AS count FROM iam.auth_session WHERE account_id=$1',
          [invited.account.accountId],
        )
      ).rows[0].count,
    ).toBe(0);
  } finally {
    await fixture.owner.query(
      'DROP TRIGGER reject_test_activation ON iam.account_action_token; DROP FUNCTION iam.reject_test_activation()',
    );
  }
  await post(
    '/auth/activations',
    { token: invited.activationToken, password },
    null,
  ).expect(204);
});

test('rolls back replacement if the new director grant cannot be saved', async () => {
  const first = await activatedCandidate();
  await post(
    `/accounts/${first.account.accountId}/director-assignment`,
    {},
  ).expect(204);
  const current = await signIn(first.account.email).expect(200);
  const replacement = await activatedCandidate();
  await fixture.owner.query(
    `CREATE FUNCTION iam.reject_test_director() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.account_id='${replacement.account.accountId}'::uuid THEN RAISE EXCEPTION 'Simulated director failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER reject_test_director BEFORE INSERT ON iam.account_role FOR EACH ROW EXECUTE FUNCTION iam.reject_test_director()`,
  );
  try {
    await post(
      `/accounts/${replacement.account.accountId}/director-assignment`,
      {},
    ).expect(503);
    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookie(current))
      .expect(200);
    expect(me.body.identity.roles).toEqual(['director']);
  } finally {
    await fixture.owner.query(
      'DROP TRIGGER reject_test_director ON iam.account_role; DROP FUNCTION iam.reject_test_director()',
    );
  }
});

test('the database rejects a second live director grant even outside the designation endpoint', async () => {
  const first = await activatedCandidate();
  await post(
    `/accounts/${first.account.accountId}/director-assignment`,
    {},
  ).expect(204);
  const second = await activatedCandidate();
  await expect(
    fixture.asActor(
      { accountId: administrator.accountId, sessionId: adminSession },
      (client) =>
        client.query(
          "INSERT INTO iam.account_role(account_id,role_id) SELECT $1,id FROM iam.role WHERE code='director'",
          [second.account.accountId],
        ),
    ),
  ).rejects.toMatchObject({
    code: '23505',
    constraint: 'single_active_director',
  });
});

test('the director can still see operational accounts whose last role was revoked and cannot see protected accounts', async () => {
  const invited = await activatedCandidate();
  await post(
    `/accounts/${invited.account.accountId}/director-assignment`,
    {},
  ).expect(204);
  const operationalId = await fixture.asActor(
    { accountId: administrator.accountId, sessionId: adminSession },
    async (client) => {
      const person = (
        await client.query(
          "INSERT INTO core.person(given_names,family_names) VALUES('Operational','Account') RETURNING id",
        )
      ).rows[0].id;
      const id = (
        await client.query(
          "INSERT INTO iam.account(person_id,email,password_hash,account_status) VALUES($1,$2,$3,'active') RETURNING id",
          [
            person,
            `operational-${randomUUID()}@example.test`,
            await fixture.passwords.hash(password),
          ],
        )
      ).rows[0].id;
      await client.query(
        "INSERT INTO iam.account_role(account_id,role_id) SELECT $1,id FROM iam.role WHERE code='psychologist'",
        [id],
      );
      await client.query(
        'UPDATE iam.account_role SET revoked_at=clock_timestamp() WHERE account_id=$1',
        [id],
      );
      return id;
    },
  );
  const director = await signIn(invited.account.email).expect(200);
  const result = await request(app.getHttpServer())
    .get('/accounts')
    .set('Cookie', cookie(director))
    .expect(200);
  expect(result.body.items.map((item) => item.accountId)).toEqual([
    operationalId,
  ]);
  expect(result.body.items[0].canAssignDirector).toBe(false);
});
