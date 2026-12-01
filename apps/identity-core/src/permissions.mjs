export const ROLE_PERMISSIONS=Object.freeze({
 owner:Object.freeze(['organisation:read','organisation:manage','members:manage','applications:manage','service-identities:manage','authorization:decide','identity:read','identity:manage']),
 admin:Object.freeze(['organisation:read','organisation:manage','members:manage','applications:manage','service-identities:manage','authorization:decide','identity:read']),
 developer:Object.freeze(['organisation:read','applications:manage','service-identities:manage','authorization:decide','identity:read']),
 member:Object.freeze(['organisation:read','identity:read'])
});
export const ALL_PERMISSIONS=Object.freeze([...new Set(Object.values(ROLE_PERMISSIONS).flat())].sort());
export const isPermission=p=>typeof p==='string'&&ALL_PERMISSIONS.includes(p);
