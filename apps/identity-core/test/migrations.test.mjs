import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, verifyMigrations } from '../src/migrations.mjs';

const migrationDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const migrationFiles = (await readdir(migrationDirectory))
  .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
  .sort();

function fakePool(initialRows = [], tableExists = true) {
  const rows = initialRows.map((row) => ({ ...row }));
  const events = [];
  return {
    rows,
    events,
    async query(sql) {
      const normalized = sql.trim().toUpperCase();
      events.push(normalized.split(/\s+/).slice(0, 3).join(' '));
      if (normalized.startsWith("SELECT TO_REGCLASS")) {
        return { rows: [{ name: tableExists ? 'identity_schema_migrations' : null }] };
      }
      if (normalized.startsWith('SELECT VERSION, CHECKSUM')) {
        return { rows: rows.map((row) => ({ ...row })) };
      }
      throw new Error('Unexpected read-only migration verification query.');
    },
    async connect() {
      return {
        async query(sql, params = []) {
          const normalized = sql.trim().toUpperCase();
          events.push(normalized);
          if (normalized.startsWith('SELECT TO_REGCLASS')) {
            return { rows: [{ name: tableExists ? 'identity_schema_migrations' : null }] };
          }
          if (normalized.startsWith('SELECT VERSION, CHECKSUM')) {
            return { rows: rows.map((row) => ({ ...row })) };
          }
          if (normalized.startsWith('INSERT INTO IDENTITY_SCHEMA_MIGRATIONS')) {
            rows.push({ version: params[0], checksum: params[1] });
          }
          return { rows: [] };
        },
        release() {
          events.push('RELEASE');
        },
      };
    },
  };
}

test('migration runner rejects database migrations whose source files are missing', async () => {
  const pool = fakePool([{ version: '9999_removed_migration', checksum: 'a'.repeat(64) }]);
  await assert.rejects(
    migrate(pool),
    /unknown identity migration 9999_removed_migration/,
  );
  assert.equal(pool.events.includes('ROLLBACK'), true);
  assert.equal(pool.rows.length, 1);
});

test('migration runner rejects modified SQL for an already-applied migration', async () => {
  const first = migrationFiles[0].slice(0, -4);
  const pool = fakePool([{ version: first, checksum: '0'.repeat(64) }]);
  await assert.rejects(migrate(pool), /checksum does not match/);
  assert.equal(pool.rows[0].checksum, '0'.repeat(64));
});

test('migration runner applies each unapplied migration once and records its checksum', async () => {
  const pool = fakePool();
  const result = await migrate(pool);
  assert.equal(result.applied, true);
  assert.deepEqual(result.versionsApplied, migrationFiles.map((file) => file.slice(0, -4)));
  assert.equal(pool.rows.length, migrationFiles.length);
  for (let index = 0; index < migrationFiles.length; index += 1) {
    const sql = await readFile(join(migrationDirectory, migrationFiles[index]), 'utf8');
    assert.equal(
      pool.rows[index].checksum,
      createHash('sha256').update(sql).digest('hex'),
    );
  }
  const second = await migrate(pool);
  assert.equal(second.applied, false);
  assert.deepEqual(second.versionsApplied, []);
  assert.equal(pool.rows.length, migrationFiles.length);
});


async function expectedMigrationRows() {
  const result = [];
  for (const file of migrationFiles) {
    const sql = await readFile(join(migrationDirectory, file), 'utf8');
    result.push({
      version: file.slice(0, -4),
      checksum: createHash('sha256').update(sql).digest('hex'),
    });
  }
  return result;
}

test('production migration verification is read-only and accepts an exact current schema', async () => {
  const pool = fakePool(await expectedMigrationRows());
  const result = await verifyMigrations(pool);
  assert.equal(result.verified, true);
  assert.equal(result.migrationCount, migrationFiles.length);
  assert.equal(result.version, migrationFiles.at(-1).slice(0, -4));
  assert.equal(pool.events.some(event => event.startsWith('INSERT')), false);
  assert.equal(pool.events.some(event => event.includes('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')), true);
});

test('production migration verification rejects a missing migration history table', async () => {
  const pool = fakePool([], false);
  await assert.rejects(verifyMigrations(pool), /migration history is missing/);
  assert.equal(pool.events.some(event => event.includes('READ ONLY')), true);
  assert.equal(pool.events.includes('ROLLBACK'), true);
});

test('production migration verification rejects pending migrations', async () => {
  const rows = await expectedMigrationRows();
  const pool = fakePool(rows.slice(0, -1));
  await assert.rejects(verifyMigrations(pool), /missing reviewed identity migrations/);
});

test('production migration verification rejects unknown and checksum-drifted migrations', async () => {
  const expected = await expectedMigrationRows();
  const unknown = fakePool([...expected, { version: '9999_unknown', checksum: 'a'.repeat(64) }]);
  await assert.rejects(verifyMigrations(unknown), /unknown identity migration 9999_unknown/);
  const drifted = fakePool(expected.map((row, index) => index === 0
    ? { ...row, checksum: '0'.repeat(64) }
    : row));
  await assert.rejects(verifyMigrations(drifted), /checksum does not match/);
});
