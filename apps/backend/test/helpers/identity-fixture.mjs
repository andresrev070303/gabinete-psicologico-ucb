import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client, Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Test } from '@nestjs/testing';
import { PasswordHasher } from '@nestjs/authentication';
import { AppModule } from '../../src/app.module.js';
import { DatabaseService } from '../../src/infrastructure/database/database.service.js';
import { databaseSchema } from '../../src/infrastructure/database/database.schema.js';
import { BootstrapAdministrator } from '../../src/modules/identity/application/bootstrap-administrator.js';
import { PostgresIdentityBootstrapStore } from '../../src/modules/identity/infrastructure/postgres-identity-bootstrap.store.js';
import { configureApplication } from '../../src/configure-application.js';

export const password = 'A long testing passphrase.1';
export const origin = 'http://localhost:5173';
export async function createIdentityFixture({
  practicum = false,
  institutional = false,
  agenda = false,
  cases = false,
} = {}) {
  const url = new URL(
    process.env.TEST_DATABASE_URL ?? 'http://missing-test-database',
  );
  if (
    url.protocol !== 'postgresql:' ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.pathname !== '/postgres'
  )
    throw new Error('Use private local PostgreSQL for integration tests.');
  const control = new Client({ connectionString: url.toString() });
  const databaseName = `director_test_${randomUUID().replaceAll('-', '')}`;
  const role = `director_runtime_${randomUUID().replaceAll('-', '')}`;
  const rolePassword = randomBytes(32).toString('hex');
  const passwords = new PasswordHasher({ logN: 10 });
  let owner,
    runtime,
    databaseCreated = false,
    roleCreated = false;
  const apps = [];
  async function close() {
    for (const app of apps) await app.close();
    await runtime?.end();
    await owner?.end();
    try {
      if (databaseCreated)
        await control.query(`DROP DATABASE "${databaseName}"`);
      if (roleCreated) await control.query(`DROP ROLE "${role}"`);
    } finally {
      await control.end();
    }
  }
  try {
    await control.connect();
    await control.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;
    url.pathname = `/${databaseName}`;
    owner = new Pool({ connectionString: url.toString(), max: 4 });
    await migrate(drizzle(owner), {
      migrationsFolder: fileURLToPath(
        new URL('../../drizzle/', import.meta.url),
      ),
    });
    const administrator = await new BootstrapAdministrator(
      new PostgresIdentityBootstrapStore(drizzle(owner)),
      passwords,
    ).execute({
      givenNames: 'Test',
      familyNames: 'Admin',
      email: 'administrator@example.test',
      password,
    });
    if (practicum)
      await owner.query('SELECT practicum.install_access_catalog()');
    if (institutional)
      await owner.query('SELECT projects.install_access_catalog()');
    if (agenda) await owner.query('SELECT agenda.install_booking_catalog()');
    if (cases) {
      await owner.query('SELECT care.install_case_intake_catalog()');
      const client = await owner.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          "SELECT audit.set_system_context('fixture-case-intake',gen_random_uuid())",
        );
        await client.query(`
          INSERT INTO iam.role_permission(role_id,permission_id)
          SELECT r.id,p.id
          FROM iam.role r
          JOIN iam.permission p ON p.code='cases.intake.manage' AND p.active
          WHERE r.code='psychologist' AND r.active
            AND NOT EXISTS (
              SELECT 1 FROM iam.role_permission rp
              WHERE rp.role_id=r.id AND rp.permission_id=p.id AND rp.revoked_at IS NULL
            )`);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
    await control.query(
      `CREATE ROLE "${role}" LOGIN PASSWORD '${rolePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
    );
    roleCreated = true;
    await owner.query(`GRANT USAGE ON SCHEMA core,iam,audit TO "${role}"; GRANT SELECT ON ALL TABLES IN SCHEMA core,iam,audit TO "${role}";
      GRANT INSERT,UPDATE ON core.person,iam.account,iam.account_role,iam.auth_session,iam.account_action_token TO "${role}";
      GRANT EXECUTE ON FUNCTION audit.set_request_context(uuid,uuid,uuid),audit.record_auth_event(uuid,text,bytea,uuid,uuid),audit.record_identity_event(text,uuid,text) TO "${role}"`);
    if (practicum)
      await owner.query(`GRANT USAGE ON SCHEMA practicum,reporting TO "${role}";
      GRANT SELECT ON ALL TABLES IN SCHEMA practicum TO "${role}";
      GRANT INSERT ON practicum.academic_term,practicum.placement,practicum.work_task,practicum.activity_log TO "${role}";
      GRANT UPDATE ON practicum.placement,practicum.work_task,practicum.activity_log TO "${role}"`);
    if (institutional)
      await owner.query(`GRANT USAGE ON SCHEMA projects TO "${role}";
        GRANT SELECT ON ALL TABLES IN SCHEMA projects TO "${role}";
        GRANT INSERT,UPDATE ON core.institution,projects.activity,projects.agreement,projects.project,projects.institutional_team,iam.user_notification TO "${role}"`);
    url.username = role;
    if (agenda)
      await owner.query(`GRANT USAGE ON SCHEMA agenda,care TO "${role}";
        GRANT SELECT ON agenda.room,agenda.appointment,agenda.appointment_history,care.case_file,care.case_assignment,care.case_state TO "${role}";
        GRANT INSERT,UPDATE ON agenda.appointment TO "${role}";
        GRANT EXECUTE ON FUNCTION agenda.record_patient_lookup(uuid),agenda.lock_booking_references(uuid,uuid) TO "${role}"`);
    if (cases)
      await owner.query(`GRANT USAGE ON SCHEMA care,core,iam TO "${role}";
        GRANT SELECT ON core.person,core.person_affiliation,core.academic_program,
          core.institution,core.occupation,care.intake_origin,care.consultation_reason,
          care.service_type,care.case_state,care.allowed_state_transition,
          care.intake_request,care.case_file,care.case_assignment,
          care.case_state_history,care.case_intake_request,iam.account,iam.role,
          iam.account_role TO "${role}";
        GRANT INSERT,UPDATE ON core.person,core.person_affiliation TO "${role}";
        GRANT INSERT ON care.intake_request,care.case_file,care.case_assignment,
          care.case_intake_request,care.case_state_history TO "${role}";
        GRANT USAGE,SELECT ON SEQUENCE care.case_number_seq TO "${role}";
        GRANT EXECUTE ON FUNCTION audit.log_access(text,text,uuid,boolean) TO "${role}"`);
    url.password = rolePassword;
    runtime = new Pool({ connectionString: url.toString(), max: 5 });
    async function createApp() {
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DatabaseService)
        .useValue({
          db: drizzle(runtime, { schema: databaseSchema }),
          checkConnection: async () => {},
        })
        .overrideProvider(PasswordHasher)
        .useValue(passwords)
        .compile();
      const app = module.createNestApplication();
      configureApplication(app, [origin]);
      await app.init();
      apps.push(app);
      return app;
    }
    async function asActor(actor, work) {
      const client = await owner.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT audit.set_request_context($1,$2,$3)', [
          actor.accountId,
          actor.sessionId,
          randomUUID(),
        ]);
        const result = await work(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
    return {
      owner,
      runtime,
      administrator,
      passwords,
      createApp,
      asActor,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
