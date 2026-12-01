import { createPostgresPool } from '../src/postgres-persistence.mjs';
import { migrate } from '../src/migrations.mjs';

const pool=await createPostgresPool();
try {
  const result=await migrate(pool);
  process.stdout.write(JSON.stringify({service:'metadusk-identity',...result})+'\n');
} finally {
  await pool.end();
}
