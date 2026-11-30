import { performance } from 'node:perf_hooks';

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface StatelessRateLimiterOptions {
  /** Maximum accepted requests for one tenant during a fixed window. */
  limit?: number;
  windowMs?: number;
  /** Bounds process-memory state when callers present many distinct tenant IDs. */
  maxTenants?: number;
  now?: () => number;
}

interface WindowState { startedAt: number; count: number }

/**
 * Process-local, memory-only tenant rate limiter.
 *
 * This is a per-instance abuse-control layer, not a distributed quota service.
 * Deployments with multiple replicas must additionally enforce an edge/gateway
 * limit. No identity evidence or caller-controlled key is retained here.
 */
export class StatelessTenantRateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxTenants: number;
  private readonly now: () => number;
  private readonly windows = new Map<string, WindowState>();
  private operations = 0;

  constructor(options: StatelessRateLimiterOptions = {}) {
    this.limit = options.limit ?? 60;
    this.windowMs = options.windowMs ?? 60_000;
    this.maxTenants = options.maxTenants ?? 10_000;
    this.now = options.now ?? performance.now.bind(performance);
    if (!Number.isSafeInteger(this.limit) || this.limit < 1 || this.limit > 100_000 ||
        !Number.isSafeInteger(this.windowMs) || this.windowMs < 1_000 || this.windowMs > 3_600_000 ||
        !Number.isSafeInteger(this.maxTenants) || this.maxTenants < 1 || this.maxTenants > 100_000) {
      throw new Error('Tenant rate limiter configuration is invalid.');
    }
  }

  consume(tenantId: string): RateLimitDecision {
    if (typeof tenantId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(tenantId)) {
      throw new TypeError('A validated tenant identifier is required.');
    }
    const now = this.now();
    if (!Number.isFinite(now) || now < 0) throw new Error('Rate limiter clock is invalid.');

    this.operations += 1;
    if ((this.operations & 255) === 0) this.prune(now);

    const existing = this.windows.get(tenantId);
    if (existing && now - existing.startedAt < this.windowMs) {
      if (existing.count >= this.limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((existing.startedAt + this.windowMs - now) / 1000)),
        };
      }
      existing.count += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (!existing && this.windows.size >= this.maxTenants) this.prune(now);
    if (!existing && this.windows.size >= this.maxTenants) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(this.windowMs / 1000)) };
    }
    this.windows.set(tenantId, { startedAt: now, count: 1 });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private prune(now: number): void {
    for (const [tenantId, state] of this.windows) {
      if (now - state.startedAt >= this.windowMs) this.windows.delete(tenantId);
    }
  }
}
