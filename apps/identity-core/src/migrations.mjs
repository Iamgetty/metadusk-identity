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
 * Verify a customer-owned schema without creating tables or applying SQL.
 * Customer operators apply the versioned migration bundle through their own
 * change-control process before this runtime is started.
 */
export async function verifyMigrations(pool) {
  const files = (await readdir(directory))
    .filter((name) => /^\\d+_[a-z0-9_-]+\\.sql$/.test(name))
    .sort();
  const localVersions = new Set(files.map((file) => file.slice(0, -4)));
  const { rows } = await pool.query(
    'SELECT version, checksum FROM identity_schema_migrations ORDER BY version',
  );
  const recorded = new Map(rows.map((row) => [row.version, row.checksum]));

  for (const version of recorded.keys()) {
    if (!localVersions.has(version)) {
      throw new Error(
        'Customer-owned database contains an unknown identity migration ' + version +
        '; reconcile the schema with the migration bundle before startup.',
      );
    }
  }

  const missing = [];
  for (const file of files) {
    const version = file.slice(0, -4);
    const sql = await readFile(join(directory, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (!recorded.has(version)) {
      missing.push(version);
      continue;
    }
    if (recorded.get(version) !== checksum) {
      throw new Error('Customer-owned database migration checksum does not match ' + version + '.');
    }
  }

  if (missing.length) {
    throw new Error(
      'Customer-owned database is missing required identity migrations: ' + missing.join(', ') + '.',
    );
  }

  return {
    verified: true,
    version: files.at(-1)?.slice(0, -4) ?? null,
    versionsVerified: files.map((file) => file.slice(0, -4)),
  };
}

