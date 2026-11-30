export interface TenantConcurrencyLimiterOptions {
  /** Maximum verification executions active in this process. */
  maxConcurrent?: number;
  /** Maximum active executions for one authenticated tenant. */
  maxConcurrentPerTenant?: number;
}

export class StatelessTenantConcurrencyLimiter {
  private readonly maxConcurrent: number;
  private readonly maxConcurrentPerTenant: number;
  private readonly activeByTenant = new Map<string, number>();
  private active = 0;

  constructor(options: TenantConcurrencyLimiterOptions = {}) {
    this.maxConcurrent = options.maxConcurrent ?? 32;
    this.maxConcurrentPerTenant = options.maxConcurrentPerTenant ?? Math.min(2, this.maxConcurrent);
    if (!Number.isSafeInteger(this.maxConcurrent) || this.maxConcurrent < 1 || this.maxConcurrent > 10_000 ||
        !Number.isSafeInteger(this.maxConcurrentPerTenant) || this.maxConcurrentPerTenant < 1 ||
        this.maxConcurrentPerTenant > this.maxConcurrent) {
      throw new Error('Tenant concurrency limiter configuration is invalid.');
    }
  }

  /**
   * Reserve one in-flight slot for a cryptographically authenticated tenant.
   * Returns an idempotent release callback, or undefined when either ceiling
   * has been reached. State contains only active counts and is never persisted.
   */
  acquire(tenantId: string): (() => void) | undefined {
    if (typeof tenantId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(tenantId)) {
      throw new TypeError('A validated tenant identifier is required.');
    }
    const tenantActive = this.activeByTenant.get(tenantId) ?? 0;
    if (this.active >= this.maxConcurrent || tenantActive >= this.maxConcurrentPerTenant) return undefined;

    this.active += 1;
    this.activeByTenant.set(tenantId, tenantActive + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      const remaining = (this.activeByTenant.get(tenantId) ?? 1) - 1;
      if (remaining <= 0) this.activeByTenant.delete(tenantId);
      else this.activeByTenant.set(tenantId, remaining);
    };
  }
}
