/**
 * Best-effort clearing of request-owned strings and binary buffers.
 * JavaScript strings are immutable and managed runtimes may retain copies;
 * this only overwrites writable references and mutable byte buffers. The 10,000-node
 * traversal budget also counts Map/Set entries, including primitive entries.
 */
export function clearSensitiveMemory(value: unknown): void {
  const seen = new WeakSet<object>();
  let visited = 0;
  const clear = (current: unknown, depth: number): void => {
    if (!current || typeof current !== 'object' || depth > 32 || visited >= 10_000) return;
    if (seen.has(current)) return;
    seen.add(current);
    visited += 1;
    try {
      if (ArrayBuffer.isView(current)) {
        new Uint8Array(current.buffer, current.byteOffset, current.byteLength).fill(0);
        return;
      }
      if (current instanceof ArrayBuffer) {
        new Uint8Array(current).fill(0);
        return;
      }
      if (current instanceof Map) {
        for (const [key, item] of current) {
          if (visited >= 10_000) break;
          visited += 1;
          clear(key, depth + 1);
          clear(item, depth + 1);
        }
        current.clear();
        return;
      }
      if (current instanceof Set) {
        for (const item of current) {
          if (visited >= 10_000) break;
          visited += 1;
          clear(item, depth + 1);
        }
        current.clear();
        return;
      }
      for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(current))) {
        if (!('value' in descriptor)) continue;
        if (typeof descriptor.value === 'string') {
          if (descriptor.writable) Reflect.set(current, key, '');
        } else {
          clear(descriptor.value, depth + 1);
        }
      }
    } catch {
      // Frozen, proxied or caller-owned values may not be mutable.
    }
  };
  clear(value, 0);
}
