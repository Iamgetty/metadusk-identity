/**
 * Refuse to run customer-owned identity persistence with a database owner or
 * privileged PostgreSQL role. The customer supplies the connection; DII does
 * not assume that a URL implies least privilege.
 */
export async function assertLeastPrivilegeRuntimeRole(pool) {
  const result = await pool.query(`
    SELECT
      current_user AS role_name,
      r.rolsuper AS is_superuser,
      r.rolbypassrls AS bypasses_rls,
      r.rolcreatedb AS can_create_database,
      r.rolcreaterole AS can_create_role,
      (r.oid = d.datdba) AS owns_database,
      EXISTS (
        SELECT 1 FROM pg_namespace n
        WHERE n.nspname = 'public' AND n.nspowner = r.oid
      ) AS owns_public_schema,
      COALESCE(has_schema_privilege(current_user, 'public', 'CREATE'), false) AS can_create_schema,
      EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relowner = r.oid
          AND c.relkind IN ('r', 'p', 'S', 'v', 'm', 'f')
      ) AS owns_public_objects,
      EXISTS (
        SELECT 1 FROM pg_roles p
        WHERE p.rolname = 'pg_read_all_data'
          AND pg_has_role(current_user, p.oid, 'MEMBER')
      ) AS has_pg_read_all_data,
      EXISTS (
        SELECT 1 FROM pg_roles p
        WHERE p.rolname = 'pg_write_all_data'
          AND pg_has_role(current_user, p.oid, 'MEMBER')
      ) AS has_pg_write_all_data
    FROM pg_roles r
    CROSS JOIN pg_database d
    WHERE r.rolname = current_user
      AND d.datname = current_database()
  `);
  const role = result.rows?.[0];
  if (!role) {
    throw Object.assign(
      new Error('Unable to verify the PostgreSQL runtime role.'),
      { code: 'DATABASE_RUNTIME_ROLE_UNVERIFIED' },
    );
  }

  const privileged = [
    role.is_superuser,
    role.bypasses_rls,
    role.can_create_database,
    role.can_create_role,
    role.owns_database,
    role.owns_public_schema,
    role.can_create_schema,
    role.owns_public_objects,
    role.has_pg_read_all_data,
    role.has_pg_write_all_data,
  ].some(Boolean);
  if (privileged) {
    throw Object.assign(
      new Error('Customer-owned identity persistence requires a non-owner, non-superuser PostgreSQL runtime role without RLS bypass or cluster-wide data privileges.'),
      { code: 'DATABASE_RUNTIME_ROLE_NOT_LEAST_PRIVILEGED' },
    );
  }
  return { roleName: role.role_name };
}
