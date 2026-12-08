import test from 'node:test';
import assert from 'node:assert/strict';
import { assertLeastPrivilegeRuntimeRole } from '../src/postgres-runtime-role.mjs';

function poolWith(role) {
  return {
    async query(sql) {
      assert.match(sql, /current_user/);
      return { rows: role ? [role] : [] };
    },
  };
}

const safeRole = {
  role_name: 'dii_runtime_login',
  is_superuser: false,
  bypasses_rls: false,
  can_create_database: false,
  can_create_role: false,
  owns_database: false,
  owns_public_schema: false,
  can_create_schema: false,
  owns_public_objects: false,
  has_pg_read_all_data: false,
  has_pg_write_all_data: false,
};

test('accepts a non-owner runtime role without elevated PostgreSQL privileges', async () => {
  const result = await assertLeastPrivilegeRuntimeRole(poolWith(safeRole));
  assert.deepEqual(result, { roleName: 'dii_runtime_login' });
});

test('fails closed when the current database role cannot be verified', async () => {
  await assert.rejects(
    assertLeastPrivilegeRuntimeRole(poolWith(null)),
    error => error.code === 'DATABASE_RUNTIME_ROLE_UNVERIFIED',
  );
});

for (const field of [
  'is_superuser',
  'bypasses_rls',
  'can_create_database',
  'can_create_role',
  'owns_database',
  'owns_public_schema',
  'can_create_schema',
  'owns_public_objects',
  'has_pg_read_all_data',
  'has_pg_write_all_data',
]) {
  test(`rejects runtime roles with ${field}`, async () => {
    await assert.rejects(
      assertLeastPrivilegeRuntimeRole(poolWith({ ...safeRole, [field]: true })),
      error => error.code === 'DATABASE_RUNTIME_ROLE_NOT_LEAST_PRIVILEGED',
    );
  });
}
