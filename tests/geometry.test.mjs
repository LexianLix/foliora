import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureRect, projectRect } from '../src/shared/geometry.mjs';

test('captures a clipped rectangle in PDF space and restores it after zoom and rotation', () => {
  const page = { left: 50, top: 100, right: 250, bottom: 350 };
  const selection = { left: 42, top: 150, right: 249, bottom: 170 };
  const viewport = { convertToPdfPoint: (x, y) => [x / 2, 125 - y / 2] };
  const rect = captureRect(viewport, page, selection);
  assert.deepEqual(rect, [0, 90, 99.5, 100]);
  const rotated = { convertToViewportPoint: (x, y) => [3 * y, 3 * x] };
  assert.deepEqual(projectRect(rotated, rect), [270, 0, 300, 298.5]);
  assert.equal(captureRect(viewport, page, { left: 1, top: 1, right: 2, bottom: 2 }), null);
});
