export class OperationAbortedError extends Error {
  constructor() {
    super('The operation was cancelled by the caller.');
    this.name = 'OperationAbortedError';
  }
}

export class OperationTimeoutError extends Error {
  constructor() {
    super('The operation exceeded its permitted execution time.');
    this.name = 'OperationTimeoutError';
  }
}

/**
 * Bound an asynchronous operation and abort its cooperative work on expiry.
 * If an implementation ignores cancellation and resolves late, onLateResult
 * is invoked so adapter-owned output can still be scrubbed.
 */
export async function runWithTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  onLateResult?: (value: T) => void,
  parentSignal?: AbortSignal,
): Promise<T> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new RangeError('timeoutMs must be an integer from 1 to 120000.');
  }
  if (parentSignal?.aborted) throw new OperationAbortedError();
  const controller = new AbortController();
  let timedOut = false;
  let aborted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const operationPromise = Promise.resolve()
    .then(() => operation(controller.signal))
    .then((value) => {
      if (timedOut || aborted) {
        try { onLateResult?.(value); } catch { /* best effort */ }
      }
      return value;
    });
  let rejectAbort: (error: Error) => void = () => undefined;
  const abortPromise = new Promise<T>((_resolve, reject) => { rejectAbort = reject; });
  const onParentAbort = () => {
    if (aborted) return;
    aborted = true;
    controller.abort();
    rejectAbort(new OperationAbortedError());
  };
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  if (parentSignal?.aborted) onParentAbort();
  const timeoutPromise = new Promise<T>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new OperationTimeoutError());
    }, timeoutMs);
  });
  try {
    return await Promise.race([operationPromise, timeoutPromise, abortPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}
