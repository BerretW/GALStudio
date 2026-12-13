import assert from 'node:assert/strict';
import { test } from 'vitest';
import { passwordMeetsPolicy, readPasswordPolicy } from '../password-policy.mjs';

test('default policy preserves the existing minimum without requiring character types', () => {
  const policy = readPasswordPolicy({});
  assert.equal(passwordMeetsPolicy('abcdefghijk', policy), false);
  assert.equal(passwordMeetsPolicy('abcdefghijkl', policy), true);
  assert.equal(passwordMeetsPolicy('a'.repeat(1025), policy), false);
});

test('enforces minimum length, type count and individually required types', () => {
  const policy = readPasswordPolicy({
    PASSWORD_MIN_LENGTH: '4',
    PASSWORD_MIN_TYPES: '3',
    PASSWORD_REQUIRED_TYPES: 'uppercase,symbol',
  });
  assert.equal(passwordMeetsPolicy('Ab1', policy), false);
  assert.equal(passwordMeetsPolicy('Ab12', policy), false);
  assert.equal(passwordMeetsPolicy('ab1!', policy), false);
  assert.equal(passwordMeetsPolicy('Ab1!', policy), true);
  assert.equal(passwordMeetsPolicy('Áá١!', policy), true);
  assert.equal(passwordMeetsPolicy('😀😀', { ...policy, minLength: 3 }), false);
});

test('rejects invalid policy configuration on startup', () => {
  for (const env of [
    { PASSWORD_MIN_LENGTH: '0' },
    { PASSWORD_MIN_TYPES: '5' },
    { PASSWORD_MIN_TYPES: '1.5' },
    { PASSWORD_REQUIRED_TYPES: 'lowercase,unknown' },
    { PASSWORD_REQUIRED_TYPES: 'digit,digit' },
  ]) {
    assert.throws(() => readPasswordPolicy(env));
  }
});
