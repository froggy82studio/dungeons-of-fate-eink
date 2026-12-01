import test from 'node:test';
import assert from 'node:assert/strict';
import { cn, incrementCount, resetCount } from './counter';

test('incrementCount adds default step of 1', () => {
  assert.equal(incrementCount(0), 1);
  assert.equal(incrementCount(4), 5);
});

test('incrementCount supports custom step values', () => {
  assert.equal(incrementCount(2, 3), 5);
  assert.equal(incrementCount(5, -2), 3);
});

test('resetCount returns zero', () => {
  assert.equal(resetCount(), 0);
});

test('cn joins truthy class names and omits falsy entries', () => {
  assert.equal(cn('px-4', false, undefined, null, 'py-2'), 'px-4 py-2');
  assert.equal(cn('', false, null), '');
});
