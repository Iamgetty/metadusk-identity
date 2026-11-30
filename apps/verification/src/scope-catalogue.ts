/** Operation scopes implemented by the active Metadusk Identity HTTP API. */
export const SUPPORTED_OPERATION_SCOPES = Object.freeze([
  'verification:create',
] as const);

export type SupportedOperationScope = typeof SUPPORTED_OPERATION_SCOPES[number];

export function isSupportedOperationScope(scope: string): scope is SupportedOperationScope {
  return (SUPPORTED_OPERATION_SCOPES as readonly string[]).includes(scope);
}
