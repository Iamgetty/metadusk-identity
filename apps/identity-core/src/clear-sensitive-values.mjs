/** Best-effort clearing of mutable synthetic credential/fixture objects. */
export function clearSensitiveValues(value) {
  const seen = new WeakSet();
  let visited = 0;
  const clear = (current, depth) => {
    if (!current || typeof current !== 'object' || depth > 32 || visited >= 10_000 || seen.has(current)) return;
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
      if (Array.isArray(current)) {
        for (let index = 0; index < current.length && visited < 10_000; index += 1) {
          if (typeof current[index] === 'string') current[index] = '';
          else clear(current[index], depth + 1);
        }
        current.length = 0;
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
      // Frozen/proxied objects cannot be reliably scrubbed.
    }
  };
  clear(value, 0);
}
