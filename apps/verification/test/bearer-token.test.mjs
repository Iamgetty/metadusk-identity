import test from 'node:test';
import assert from 'node:assert/strict';
import { readBearerToken, BearerTokenError } from '../dist/bearer-token.js';

const token = 'signed-token-value-that-is-long-enough-1234567890';
function request(rawHeaders, authorization = `Bearer ${token}`) {
  return { headers: { authorization }, rawHeaders };
}

test('accepts exactly one Bearer credential from the Authorization header', () => {
  assert.equal(readBearerToken(request(['Authorization', `Bearer ${token}`])), token);
});

test('rejects missing, duplicate, malformed, short and oversized credentials', () => {
  assert.throws(() => readBearerToken(request([])), BearerTokenError);
  assert.throws(() => readBearerToken(request(['Authorization', `Bearer ${token}`, 'authorization', `Bearer ${token}`])), BearerTokenError);
  assert.throws(() => readBearerToken(request(['Authorization', 'Basic abc'], 'Basic abc')), BearerTokenError);
  assert.throws(() => readBearerToken(request(['Authorization', 'Bearer short'], 'Bearer short')), BearerTokenError);
  const huge = 'x'.repeat(16_501);
  assert.throws(() => readBearerToken(request(['Authorization', `Bearer ${huge}`], `Bearer ${huge}`)), BearerTokenError);
});
