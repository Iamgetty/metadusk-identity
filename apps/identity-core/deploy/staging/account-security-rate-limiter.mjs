import { createPostgresAccountSecurityRateLimiter } from '/app/src/postgres-account-security-rate-limiter.mjs';

export function createAccountSecurityRateLimiter({ pool } = {}) {
  return createPostgresAccountSecurityRateLimiter({ pool });
}
