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
