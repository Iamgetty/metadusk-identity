export const ROLE_PERMISSIONS = Object.freeze({
  owner: Object.freeze([
    'organisation:read', 'organisation:manage', 'members:manage',
    'applications:manage', 'service-identities:manage', 'authorization:decide',
    'identity:read', 'identity:manage',
    'security:read', 'security:manage',
    'sessions:read', 'sessions:revoke',
    'credentials:manage', 'audit:read',
  ]),
  admin: Object.freeze([
    'organisation:read', 'organisation:manage', 'members:manage',
    'applications:manage', 'service-identities:manage', 'authorization:decide',
    'identity:read',
    'security:read', 'security:manage',
    'sessions:read', 'sessions:revoke',
    'credentials:manage', 'audit:read',
  ]),
  developer: Object.freeze([
    'organisation:read', 'applications:manage', 'service-identities:manage',
    'authorization:decide', 'identity:read',
    'security:read',
  ]),
  member: Object.freeze([
    'organisation:read', 'identity:read',
    'security:read', 'sessions:read',
  ]),
});

export const ALL_PERMISSIONS = Object.freeze(
  [...new Set(Object.values(ROLE_PERMISSIONS).flat())].sort(),
);

export const isPermission = (permission) =>
  typeof permission === 'string' && ALL_PERMISSIONS.includes(permission);
