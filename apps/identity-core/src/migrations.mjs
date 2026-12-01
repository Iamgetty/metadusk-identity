import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const directory=dirname(fileURLToPath(import.meta.url));
const migrationPath=join(directory,'..','migrations','0001_identity_authority.sql');
const version='0001_identity_authority';
export async function migrate(pool){const sql=await readFile(migrationPath,'utf8'),checksum=createHash('sha256').update(sql).digest('hex'),client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock($1)',[724193081]);await client.query('CREATE TABLE IF NOT EXISTS identity_schema_migrations (version text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');const existing=await client.query('SELECT checksum FROM identity_schema_migrations WHERE version=$1',[version]);if(existing.rows[0]){if(existing.rows[0].checksum!==checksum)throw new Error('Applied identity migration checksum does not match the source file.');await client.query('COMMIT');return{applied:false,version}}await client.query(sql);await client.query('INSERT INTO identity_schema_migrations(version,checksum) VALUES($1,$2)',[version,checksum]);await client.query('COMMIT');return{applied:true,version}}catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}}
