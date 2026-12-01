import { createPostgresPool, PostgresMaintenanceService } from '../src/postgres-persistence.mjs';

if (process.env.NODE_ENV === 'production' ||
    process.env.IDENTITY_PERSISTENCE !== 'postgres' ||
    process.env.IDENTITY_ALLOW_EXPIRED_STATE_PRUNE !== 'true') {
  process.stderr.write('Expired-state maintenance requires explicit authorization for the optional non-production PostgreSQL adapter.\n');
  process.exitCode = 1;
} else {
  const batchSize = process.env.IDENTITY_MAINTENANCE_BATCH_SIZE === undefined
    ? 500
    : Number(process.env.IDENTITY_MAINTENANCE_BATCH_SIZE);
  let pool;
  try {
    pool = await createPostgresPool();
    const maintenance = new PostgresMaintenanceService(pool);
    const deleted = await maintenance.pruneExpiredState({ batchSize });
    process.stdout.write(JSON.stringify({ service: 'metadusk-identity-core', operation: 'prune-expired-state', deleted }) + '\n');
  } catch {
    process.stderr.write('Expired-state maintenance failed. Check the database and maintenance configuration.\n');
    process.exitCode = 1;
  } finally {
    if (pool) await pool.end();
  }
}
