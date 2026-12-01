import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const directory=join(dirname(fileURLToPath(import.meta.url)),'..','migrations');
export async function migrate(pool) {
  const files=(await readdir(directory)).filter(name=>/^\\d+_[a-z0-9_-]+\\.sql$/.test(name)).sort();
  const applied=[];
  for(const file of files) {
    const version=file.slice(0,-4),sql=await readFile(join(directory,file),'utf8');
    const checksum=createHash('sha256').update(sql).digest('hex');
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)',[724193081]);
      await client.query('CREATE TABLE IF NOT EXISTS identity_schema_migrations (version text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
      const existing=await client.query('SELECT checksum FROM identity_schema_migrations WHERE version=$1',[version]);
      if(existing.rows[0]) {
        if(existing.rows[0].checksum!==checksum)throw new Error('Applied identity migration checksum does not match '+version+'.');
        await client.query('COMMIT');
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO identity_schema_migrations(version,checksum) VALUES($1,$2)',[version,checksum]);
      await client.query('COMMIT');
      applied.push(version);
    } catch(error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  return {applied:applied.length>0,versionsApplied:applied,version:files.at(-1)?.slice(0,-4)??null};
}
