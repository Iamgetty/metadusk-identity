/** Operation scopes implemented by the active Metadusk Identity HTTP API. */
export const SUPPORTED_OPERATION_SCOPES = Object.freeze([
  'verification:create',
  'verification:age',
  'verification:address',
  'verification:phone',
  'verification:email',
  'verification:aml',
  'verification:sanctions',
  'verification:pep',
  'verification:fraud',
  'verification:transaction-monitoring',
  'verification:travel-rule',
] as const);

export type SupportedOperationScope = typeof SUPPORTED_OPERATION_SCOPES[number];

export function isSupportedOperationScope(scope: string): scope is SupportedOperationScope {
  return (SUPPORTED_OPERATION_SCOPES as readonly string[]).includes(scope);
}


const PRODUCT_SCOPES: Readonly<Record<string, SupportedOperationScope>> = Object.freeze({
  'age-verification': 'verification:age',
  'address-verification': 'verification:address',
  'phone-verification': 'verification:phone',
  'email-verification': 'verification:email',
  aml: 'verification:aml',
  sanctions: 'verification:sanctions',
  pep: 'verification:pep',
  fraud: 'verification:fraud',
  'transaction-monitoring': 'verification:transaction-monitoring',
  'travel-rule': 'verification:travel-rule',
});

/** Resolve the least-privilege scope required by a product request. */
export function requiredScopeForProduct(productId: string): SupportedOperationScope {
  return PRODUCT_SCOPES[productId] ?? 'verification:create';
}
