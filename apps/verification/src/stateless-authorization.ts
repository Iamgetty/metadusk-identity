import type { ValidatedOidcIdentity } from './oidc-token-validation.js';
import { isSupportedOperationScope } from './scope-catalogue.js';

export interface StatelessTenantAuthorization {
  tenantId: string;
  productId: string;
  scopes: readonly string[];
  issuer: string;
  subject: string;
  expiresAt: number;
}

export class StatelessAuthorizationError extends Error {
  constructor() {
    super('The supplied credentials are not authorized for this product.');
    this.name = 'StatelessAuthorizationError';
  }
}

/**
 * Derive tenant/product permissions exclusively from claims inside a
 * cryptographically validated, short-lived issuer token. No caller headers,
 * query parameters, database lookups, key registry or persistence are used.
 *
 * Required signed claims: tenant_id, products[], scopes[].
 * Token issuer/audience/signature/expiry are checked by OidcTokenValidator.
 */
export function authorizeStatelessVerification(
  identity: ValidatedOidcIdentity,
  productId: string,
  requiredScope = 'verification:create',
  nowSeconds = Math.floor(Date.now() / 1000),
): StatelessTenantAuthorization {
  if (!identity || typeof identity.issuer !== 'string' || !identity.issuer ||
      typeof identity.subject !== 'string' || !identity.subject ||
      !Number.isSafeInteger(identity.expiresAt) || !Number.isSafeInteger(nowSeconds) ||
      identity.expiresAt <= nowSeconds ||
      typeof identity.tenantId !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(identity.tenantId) ||
      !Array.isArray(identity.productIds) ||
      !identity.productIds.includes(productId) ||
      !Array.isArray(identity.scopes) ||
      !isSupportedOperationScope(requiredScope) ||
      !identity.scopes.includes(requiredScope)) {
    throw new StatelessAuthorizationError();
  }
  return {
    tenantId: identity.tenantId,
    productId,
    scopes: [...identity.scopes],
    issuer: identity.issuer,
    subject: identity.subject,
    expiresAt: identity.expiresAt,
  };
}
