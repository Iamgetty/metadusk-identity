import { randomUUID } from 'node:crypto';
import { customerIdentityId } from './customer-identity-provider.mjs';
import { createCustomerMetadataRegistries, validateCustomerMetadataStore, CUSTOMER_METADATA_STORE_CONTRACT_VERSION, CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION } from './customer-metadata-store.mjs';

const METHODS = Object.freeze({
  applications: ['create', 'list', 'find', 'authenticate', 'rotate', 'revoke'],
  organisations: ['create', 'find', 'listForIdentity', 'membership', 'members', 'addMember', 'updateRole', 'removeMember'],
  serviceIdentities: ['create', 'find', 'authenticate', 'rotate', 'revoke'],
  federation: ['create', 'list', 'find', 'findByAudience', 'revoke'],
});

/**
 * Runs CRUD, secret rotation, revocation and tenant-isolation checks against
 * dedicated synthetic metadata fixtures. The test creates and revokes
 * applications, service identities and federation resources, and leaves a
 * synthetic organisation in the isolated test tenant for auditability.
 */
export async function runCustomerMetadataRegistryConformance({
  provider,
  tenantId,
  testIdentityId,
  allowTestWrites = false,
  requireHealthCheck = true,
}) {
  const runId = randomUUID();
  const checks = [];
  let registries;
  let appId, appSecret, serviceId, serviceSecret, organisationId, resourceId, memberId;
  const record = (id, passed, detail) => {
    checks.push(Object.freeze({ id, passed: passed === true, detail }));
    return passed === true;
  };
  const report = () => Object.freeze({
    runId,
    contractVersion: CUSTOMER_METADATA_STORE_CONTRACT_VERSION,
    passed: checks.length > 0 && checks.every(check => check.passed),
    checks: Object.freeze([...checks]),
  });

  if (allowTestWrites !== true) {
    record('isolated-test-write-authorization', false, 'Explicit authorization for a reserved synthetic tenant is required.');
    return report();
  }
  if (typeof tenantId !== 'string' || !tenantId.startsWith('mdi-conformance-') ||
      typeof testIdentityId !== 'string' || !testIdentityId.startsWith('mdi_ext_')) {
    record('synthetic-fixtures', false, 'A reserved conformance tenant and synthetic identity are required.');
    return report();
  }
  try {
    validateCustomerMetadataStore(provider);
    registries = createCustomerMetadataRegistries({ provider, tenantId });
    record('provider-contract', true, 'All required metadata registry methods and contract versions are present.');
  } catch {
    record('provider-contract', false, 'Customer metadata provider contract validation failed.');
    return report();
  }

  if (typeof provider.healthCheck === 'function') {
    try {
      record('provider-health', (await provider.healthCheck({ tenantId })) === true,
        'Customer metadata provider health check must return exactly true.');
    } catch {
      record('provider-health', false, 'Customer metadata provider health check failed.');
    }
  } else {
    record('provider-health', !requireHealthCheck,
      requireHealthCheck ? 'A provider health check is required but not implemented.' : 'Optional provider health check is not implemented.');
  }

  const otherIdentityId = customerIdentityId(tenantId, 'conformance-member-' + runId);
  const audience = 'https://resource-' + runId + '.conformance.example.test/';
  const redirectUris = ['https://client.conformance.example.test/callback'];
  const appRegistry = registries.applicationRegistry;
  const orgRegistry = registries.organisationRegistry;
  const serviceRegistry = registries.serviceIdentityRegistry;
  const federationRegistry = registries.federationRegistry;

  try {
    const created = await appRegistry.create({
      ownerIdentityId: testIdentityId,
      name: 'MDI conformance ' + runId.slice(0, 8),
      type: 'confidential',
      redirectUris,
      scopes: ['openid'],
    });
    appId = created.application.clientId;
    appSecret = created.clientSecret;
    const found = await appRegistry.find(appId);
    const listed = await appRegistry.list(testIdentityId);
    const authenticated = await appRegistry.authenticate(appId, appSecret);
    record('application-create-read-list-authenticate', Boolean(found) && listed.some(item => item.clientId === appId) &&
      authenticated?.clientId === appId && !Object.hasOwn(found, 'secretHash'),
    'A confidential application is created, readable, owner-listed and authenticates without exposing its secret hash.');

    const rotated = await appRegistry.rotate(appId, testIdentityId);
    const oldSecretRejected = await appRegistry.authenticate(appId, appSecret) === null;
    const newSecretAccepted = await appRegistry.authenticate(appId, rotated.clientSecret);
    appSecret = rotated.clientSecret;
    record('application-secret-rotation', Boolean(rotated) && oldSecretRejected &&
      newSecretAccepted?.clientId === appId,
    'Application secret rotation invalidates the previous secret and accepts only the new secret.');

    const wrongOwnerRevoke = await appRegistry.revoke(appId, otherIdentityId);
    record('application-owner-binding', wrongOwnerRevoke === false,
      'A different identity cannot revoke the test application.');
  } catch {
    record('application-registry-conformance', false, 'Application create/read/list/authenticate/rotation checks failed.');
  }

  try {
    const org = await orgRegistry.create({ name: 'MDI conformance org ' + runId.slice(0, 8), ownerIdentityId: testIdentityId });
    organisationId = org.id;
    const found = await orgRegistry.find(organisationId);
    const listed = await orgRegistry.listForIdentity(testIdentityId);
    const ownerMembership = await orgRegistry.membership(organisationId, testIdentityId);
    const members = await orgRegistry.members(organisationId);
    const added = await orgRegistry.addMember(organisationId, otherIdentityId, 'member');
    memberId = added.identityId;
    const changed = await orgRegistry.updateRole(organisationId, memberId, 'admin');
    const removed = await orgRegistry.removeMember(organisationId, memberId);
    const ownerProtected = await orgRegistry.removeMember(organisationId, testIdentityId).then(() => false).catch(error => error?.code === 'OWNER_ROLE_PROTECTED');
    record('organisation-membership-lifecycle', Boolean(found) && listed.some(item => item.id === organisationId) &&
      ownerMembership?.role === 'owner' && members.some(item => item.identityId === testIdentityId) &&
      changed?.role === 'admin' && removed === true && ownerProtected,
    'Organisation creation, owner membership, member add/role-change/removal and owner protection work.');
  } catch {
    record('organisation-registry-conformance', false, 'Organisation CRUD and membership lifecycle checks failed.');
  }

  try {
    if (!organisationId) throw new Error('No test organisation');
    const created = await serviceRegistry.create({
      organisationId,
      name: 'MDI conformance service ' + runId.slice(0, 8),
      scopes: ['identity:read'],
    });
    serviceId = created.serviceIdentity.id;
    serviceSecret = created.clientSecret;
    const found = await serviceRegistry.find(serviceId);
    const authenticated = await serviceRegistry.authenticate(serviceId, serviceSecret);
    const rotated = await serviceRegistry.rotate(serviceId, organisationId);
    const oldSecretRejected = await serviceRegistry.authenticate(serviceId, serviceSecret) === null;
    const newSecretAccepted = await serviceRegistry.authenticate(serviceId, rotated.clientSecret);
    serviceSecret = rotated.clientSecret;
    const wrongOrgRevoke = await serviceRegistry.revoke(serviceId, 'mdi_org_' + '0'.repeat(32));
    const revoked = await serviceRegistry.revoke(serviceId, organisationId);
    const revokedAuth = await serviceRegistry.authenticate(serviceId, serviceSecret);
    record('service-identity-lifecycle', Boolean(found) && authenticated?.id === serviceId &&
      oldSecretRejected && newSecretAccepted?.id === serviceId && wrongOrgRevoke === false &&
      revoked === true && revokedAuth === null && !Object.hasOwn(found, 'secretHash'),
    'Service identity create/find/authenticate/rotate/revoke is organisation-bound and secrets are not exposed.');
  } catch {
    record('service-identity-conformance', false, 'Service identity lifecycle checks failed.');
  }

  try {
    if (!appId) throw new Error('No test application');
    const created = await federationRegistry.create({
      ownerIdentityId: testIdentityId,
      name: 'MDI conformance resource ' + runId.slice(0, 8),
      audience,
      clientIds: [appId],
      scopes: ['identity:read'],
    });
    resourceId = created.id;
    const found = await federationRegistry.find(resourceId);
    const listed = await federationRegistry.list(testIdentityId);
    const byAudience = await federationRegistry.findByAudience(audience);
    const duplicateRejected = await federationRegistry.create({
      ownerIdentityId: testIdentityId,
      name: 'MDI duplicate audience ' + runId.slice(0, 8),
      audience,
      clientIds: [appId],
      scopes: ['identity:read'],
    }).then(() => false).catch(error => error?.code === 'RESOURCE_AUDIENCE_EXISTS');
    const wrongOwnerRevoke = await federationRegistry.revoke(resourceId, otherIdentityId);
    const revoked = await federationRegistry.revoke(resourceId, testIdentityId);
    const afterRevoke = await federationRegistry.find(resourceId);
    record('federation-resource-lifecycle', Boolean(found) && listed.some(item => item.id === resourceId) &&
      byAudience?.id === resourceId && duplicateRejected && wrongOwnerRevoke === false &&
      revoked === true && afterRevoke?.status === 'revoked',
    'Federation resource create/list/find/audience uniqueness and owner-bound revocation work.');
  } catch {
    record('federation-registry-conformance', false, 'Federation resource lifecycle checks failed.');
  }

  try {
    const foreignTenant = tenantId === 'mdi-conformance-foreign' ? 'mdi-conformance-foreign-2' : 'mdi-conformance-foreign';
    const foreign = createCustomerMetadataRegistries({ provider, tenantId: foreignTenant });
    const [foreignApp, foreignOrg, foreignService, foreignResource] = await Promise.all([
      appId ? foreign.applicationRegistry.find(appId) : null,
      organisationId ? foreign.organisationRegistry.find(organisationId) : null,
      serviceId ? foreign.serviceIdentityRegistry.find(serviceId) : null,
      resourceId ? foreign.federationRegistry.find(resourceId) : null,
    ]);
    record('metadata-tenant-isolation', foreignApp === null && foreignOrg === null &&
      foreignService === null && foreignResource === null,
    'Applications, organisations, service identities and federation resources are isolated by tenant context.');
  } catch {
    record('metadata-tenant-isolation', false, 'Cross-tenant metadata isolation could not be verified.');
  } finally {
    try {
      if (resourceId) await federationRegistry.revoke(resourceId, testIdentityId);
      if (serviceId && organisationId) await serviceRegistry.revoke(serviceId, organisationId);
      if (appId) await appRegistry.revoke(appId, testIdentityId);
      if (organisationId && memberId) await orgRegistry.removeMember(organisationId, memberId);
      record('metadata-test-cleanup', true, 'Synthetic application, service identity and federation resource were revoked.');
    } catch {
      record('metadata-test-cleanup', false, 'Synthetic metadata cleanup failed; operator review is required.');
    }
  }

  return report();
}
