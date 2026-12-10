import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
// Deliberately does not load .env or the production migration connection.
const args = process.argv.slice(2);
const option = (name) => args[args.indexOf(name) + 1];
const directorId = option('--director'),
  assigneeId = option('--assignee');
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
let pool;
try {
  if (
    !args.includes('--confirm-development') ||
    !uuid.test(directorId ?? '') ||
    !uuid.test(assigneeId ?? '')
  )
    throw Error(
      'Use --confirm-development --director UUID --assignee UUID on an isolated development branch.',
    );
  const connectionString = process.env.AGENDA_DEMO_DATABASE_URL;
  if (!connectionString)
    throw Error(
      'Set AGENDA_DEMO_DATABASE_URL explicitly to the development owner connection.',
    );
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw Error('A PostgreSQL development connection is required.');
  pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 10_000,
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const session = (
      await client.query(
        `SELECT s.id FROM iam.account a JOIN core.person p ON p.id=a.person_id JOIN iam.auth_session s ON s.account_id=a.id
      WHERE a.id=$1 AND a.account_status='active' AND p.active AND s.revoked_at IS NULL AND s.session_kind='interactive' AND s.expires_at>clock_timestamp()
        AND s.created_at>clock_timestamp()-interval '8 hours' AND coalesce(s.last_seen_at,s.created_at)>clock_timestamp()-interval '30 minutes'
        AND EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE ar.account_id=a.id AND ar.revoked_at IS NULL AND r.active AND r.code='director')
      ORDER BY s.created_at DESC LIMIT 1`,
        [directorId],
      )
    ).rows[0];
    if (!session)
      throw Error(
        'Sign in as the selected active Director on the development branch before running this seed.',
      );
    const assignee = (
      await client.query(
        `SELECT a.id,EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE ar.account_id=a.id AND ar.revoked_at IS NULL AND r.active AND r.code='psychologist') AS psychologist
      FROM iam.account a JOIN core.person p ON p.id=a.person_id WHERE a.id=$1 AND a.account_status='active' AND p.active AND EXISTS(SELECT 1 FROM iam.account_role ar JOIN iam.role r ON r.id=ar.role_id WHERE ar.account_id=a.id AND ar.revoked_at IS NULL AND r.active AND r.code IN ('psychologist','assistant'))`,
        [assigneeId],
      )
    ).rows[0];
    if (!assignee)
      throw Error(
        'Choose an existing active psychologist or assistant/intern development account.',
      );
    await client.query('SELECT audit.set_request_context($1,$2,$3)', [
      directorId,
      session.id,
      randomUUID(),
    ]);
    const serviceId = (
      await client.query(
        "INSERT INTO care.service_type(code,name) VALUES('demo_agenda_only','DEMO — pruebas de agenda') ON CONFLICT(code) DO UPDATE SET code=EXCLUDED.code RETURNING id",
      )
    ).rows[0].id;
    const stateId = (
      await client.query(
        "INSERT INTO care.case_state(code,label) VALUES('demo_agenda_open','DEMO — abierto') ON CONFLICT(code) DO UPDATE SET code=EXCLUDED.code RETURNING id",
      )
    ).rows[0].id;
    for (let index = 1; index <= 4; index++) {
      const personId = `a6e00000-0000-4000-8000-${String(index).padStart(12, '0')}`;
      const caseId = `a6e10000-0000-4000-8000-${String(index).padStart(12, '0')}`;
      const code = `DEMO-AGENDA-${String(index).padStart(3, '0')}`;
      const existing = (
        await client.query(
          'SELECT given_names,family_names FROM core.person WHERE id=$1',
          [personId],
        )
      ).rows[0];
      if (
        existing &&
        (existing.given_names !== `Paciente ficticio ${index}` ||
          existing.family_names !== 'Prueba de agenda')
      )
        throw Error(
          'A demo identifier is already used by other data. No changes were committed.',
        );
      await client.query(
        "INSERT INTO core.person(id,given_names,family_names) VALUES($1,$2,'Prueba de agenda') ON CONFLICT(id) DO NOTHING",
        [personId, `Paciente ficticio ${index}`],
      );
      const previous = (
        await client.query(
          'SELECT case_number,person_id FROM care.case_file WHERE id=$1',
          [caseId],
        )
      ).rows[0];
      if (
        previous &&
        (previous.case_number !== code || previous.person_id !== personId)
      )
        throw Error('A demo case identifier is already used by other data.');
      await client.query(
        'INSERT INTO care.case_file(id,case_number,person_id,service_type_id,current_state_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING',
        [caseId, code, personId, serviceId, stateId],
      );
      await client.query(
        `INSERT INTO care.case_assignment(case_id,account_id,assignment_kind) SELECT $1,$2,$3 WHERE NOT EXISTS(SELECT 1 FROM care.case_assignment WHERE case_id=$1 AND account_id=$2 AND released_at IS NULL)`,
        [caseId, assigneeId, assignee.psychologist ? 'responsible' : 'support'],
      );
    }
    await client.query('COMMIT');
    console.log(
      'Four fictitious cases are available to the selected development account. No patient login accounts or clinical notes were created.',
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
} catch (error) {
  console.error(
    error instanceof Error && !('code' in error) && !('cause' in error)
      ? error.message
      : 'Demo seed failed. No credentials or patient details were logged.',
  );
  process.exitCode = 1;
} finally {
  await pool?.end();
}
