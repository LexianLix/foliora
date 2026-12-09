import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchingPosition } from '../src/shared/comparison.mjs';

test('links both directions with a fixed offset, then interpolates between ordered page pairs', () => {
  const first = { primary: 2, reference: 4 };
  const second = { primary: 6, reference: 12 };
  assert.deepEqual(matchingPosition({ page: 4, offset: 0.5 }, 'primary', [first], 18), { page: 6, offset: 0.5 });
  assert.deepEqual(matchingPosition({ page: 4, offset: 0.25 }, 'primary', [first, second], 18), { page: 8, offset: 0.5 });
  assert.deepEqual(matchingPosition({ page: 8, offset: 0.5 }, 'reference', [first, second], 12), { page: 4, offset: 0.25 });
  assert.deepEqual(matchingPosition({ page: 7, offset: 0.5 }, 'primary', [first, second], 18), { page: 13, offset: 0.5 });
  assert.deepEqual(matchingPosition({ page: 1, offset: 0 }, 'reference', [first, second], 12), { page: 1, offset: 0 });
  assert.equal(matchingPosition({ page: 12, offset: 0 }, 'primary', [first, second], 18).page, 18);
});
