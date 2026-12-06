import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const directory = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export async function migrate(pool) {
  const files = (await readdir(directory))
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
    .sort();
  const localVersions = new Set(files.map((file) => file.slice(0, -4)));
  const applied = [];

  for (const file of files) {
    const version = file.slice(0, -4);
    const sql = await readFile(join(directory, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [724193081]);
      await client.query(
        'CREATE TABLE IF NOT EXISTS identity_schema_migrations (version text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())',
      );

      // Refuse to continue if the database records a migration whose source
      // file has disappeared or been renamed. Silently accepting this state
      // makes a clean-looking deploy conceal schema drift.
      const recorded = await client.query(
        'SELECT version, checksum FROM identity_schema_migrations ORDER BY version',
      );
      for (const row of recorded.rows) {
        if (!localVersions.has(row.version)) {
          throw new Error(
            'Database contains an unknown identity migration ' + row.version +
            '; restore the migration file or reconcile the database explicitly.',
          );
        }
      }

      const existing = recorded.rows.find((row) => row.version === version);
      if (existing) {
        if (existing.checksum !== checksum) {
          throw new Error('Applied identity migration checksum does not match ' + version + '.');
        }
        await client.query('COMMIT');
        continue;
      }

      await client.query(sql);
      await client.query(
        'INSERT INTO identity_schema_migrations(version,checksum) VALUES($1,$2)',
        [version, checksum],
      );
      await client.query('COMMIT');
      applied.push(version);
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve the original migration failure; the connection is released below.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    applied: applied.length > 0,
    versionsApplied: applied,
    version: files.at(-1)?.slice(0, -4) ?? null,
  };
}


/**
 * Verify that a production database already has every repository migration.
 * This function is read-only: it never creates the migration table or applies SQL.
 */
export async function verifyMigrations(pool) {
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('A PostgreSQL pool is required.');
  const files = (await readdir(directory))
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
    .sort();
  const expected = new Map();
  for (const file of files) {
    const version = file.slice(0, -4);
    const sql = await readFile(join(directory, file), 'utf8');
    expected.set(version, createHash('sha256').update(sql).digest('hex'));
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const relation = await client.query("SELECT to_regclass('public.identity_schema_migrations') AS name");
    if (!relation.rows?.[0]?.name) {
      throw new Error('Production database migration history is missing; apply reviewed migrations before starting DII.');
    }
    const recorded = await client.query(
      'SELECT version, checksum FROM identity_schema_migrations ORDER BY version',
    );
    const applied = new Map();
    for (const row of recorded.rows ?? []) {
      if (!expected.has(row.version)) {
        throw new Error('Database contains an unknown identity migration ' + row.version + '.');
      }
      if (applied.has(row.version)) throw new Error('Database contains a duplicate identity migration ' + row.version + '.');
      if (row.checksum !== expected.get(row.version)) {
        throw new Error('Applied identity migration checksum does not match ' + row.version + '.');
      }
      applied.set(row.version, row.checksum);
    }
    const missing = [...expected.keys()].filter(version => !applied.has(version));
    if (missing.length) {
      throw new Error('Production database is missing reviewed identity migrations: ' + missing.join(', ') + '.');
    }
    await client.query('COMMIT');
    return Object.freeze({
      verified: true,
      migrationCount: expected.size,
      version: [...expected.keys()].at(-1) ?? null,
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); }
    catch { /* Preserve the original verification failure. */ }
    throw error;
  } finally {
    client.release();
  }
}
