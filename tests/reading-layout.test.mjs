import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReadingLayout, paperInset } from '../src/shared/reading-layout.mjs';

const a4 = { width: 600, height: 800 };

test('keeps a page-relative position when earlier estimates and fit width change', () => {
  const layout = new ReadingLayout(500, a4, 632);
  const location = { page: 80, offset: 0.35 };
  const initialTop = layout.scrollTopFor(location);
  assert.equal(layout.position(initialTop).page, 80);

  assert.equal(layout.measure(3, { width: 800, height: 600 }), true);
  assert.equal(layout.measure(4, a4), false);
  layout.resize(832, null);
  const resizedTop = layout.scrollTopFor(location);
  assert.notEqual(resizedTop, initialTop);
  const recovered = layout.position(resizedTop);
  assert.equal(recovered.page, location.page);
  assert.ok(Math.abs(recovered.offset - location.offset) < 1e-10);
});

test('bounds the page window and leaves room to visit the top of a short final page', () => {
  const layout = new ReadingLayout(500, a4, 700, 0.2);
  const y = layout.scrollTopFor({ page: 500, offset: 0 });
  assert.equal(layout.extent(900) - y >= 900, true);
  assert.deepEqual(layout.window(y, 900), [499, 500]);
  assert.deepEqual(layout.window(0, 900), [1, 2, 3, 4, 5, 6]);
  layout.resize(700, 0.05);
  assert.ok(layout.window(0, 900).length > 12);
  layout.resize(700, 0.2);
  assert.equal(layout.position(0, 500).offset, 0);
  assert.equal(layout.scrollTopFor({ page: 500, offset: 0.5 }, 500), 80);
  assert.equal(layout.position(0).page, 1);
  assert.equal(layout.pageAt(layout.top(2) - paperInset), 1);
});
