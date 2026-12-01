import { randomUUID } from 'node:crypto';

export function createIdentityId() {
  return `mdi_${randomUUID().replaceAll('-', '')}`;
}

export function isIdentityId(value) {
  return typeof value === 'string' && /^mdi_[a-f0-9]{32}$/.test(value);
}
