import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Library, rangeSize } from '../src/main/library.mjs';
import { fixturePdf } from './fixture.mjs';

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'foliora-unit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const original = join(directory, 'Original.PDF');
  const bytes = fixturePdf(3, rangeSize / 2);
  await writeFile(original, bytes);
  const storage = join(directory, 'storage');
  return { directory, original, bytes, storage, library: new Library(storage) };
}

test('reads staged ranges, commits an immutable copy and deduplicates a renamed import', async (t) => {
  const { directory, original, bytes, library, storage } = await setup(t);
  try {
    const book = await library.stage(original);
    assert.equal(library.list().length, 0);
    assert.deepEqual(Buffer.from(await library.read(book.id, 0, rangeSize)), bytes.subarray(0, rangeSize));
    assert.deepEqual(Buffer.from(await library.read(book.id, rangeSize, bytes.length)), bytes.subarray(rangeSize));
    assert.equal((await library.commit(book.id, 3)).title, 'Original');
    const renamed = join(directory, 'renamed.pdf');
    await writeFile(renamed, bytes);
    const existing = await library.stage(renamed);
    assert.equal(existing.id, book.id);
    assert.equal(library.list().length, 1);
    assert.deepEqual(await readFile(original), bytes);
    assert.deepEqual(await readFile(join(storage, 'documents', book.id + '.pdf')), bytes);
    assert.deepEqual(await readdir(join(storage, 'incoming')), []);
  } finally {
    library.close();
  }
});

test('recovers page position and validated highlights when opening the database again', async (t) => {
  const { original, library, storage } = await setup(t);
  const book = await library.stage(original);
  await library.commit(book.id, 3);
  const draft = { page: 2, color: 'blue', quote: ' Reading ', rects: [[1, 2, 60, 12]] };
  const saved = library.addHighlight(book.id, draft);
  library.rememberPage(book.id, 2, 0.625);
  assert.throws(() => library.addHighlight(book.id, { ...draft, color: 'constructor' }), /无效/);
  assert.throws(() => library.addHighlight(book.id, { ...draft, page: 4 }), /无效/);
  assert.throws(() => library.addHighlight(book.id, { ...draft, rects: [[0, 0, Infinity, 3]] }), /无效/);
  assert.throws(() => library.rememberPage(book.id, 0), /超出/);
  assert.throws(() => library.rememberPage(book.id, 2, Infinity), /位置/);
  library.close();
  const reopened = new Library(storage);
  try {
    assert.equal(reopened.list()[0].last_page, 2);
    assert.equal(reopened.list()[0].last_offset, 0.625);
    assert.deepEqual(reopened.highlights(book.id), [saved]);
    assert.equal(saved.quote, 'Reading');
    reopened.deleteHighlight(book.id, saved.id);
    assert.deepEqual(reopened.highlights(book.id), []);
  } finally {
    reopened.close();
  }
});

test('adds a zero offset to an existing v1 library while preserving its page and highlights', async (t) => {
  const { original, library, storage } = await setup(t);
  const book = await library.stage(original);
  await library.commit(book.id, 3);
  library.rememberPage(book.id, 3);
  const saved = library.addHighlight(book.id, { page: 3, color: 'green', quote: 'Reading', rects: [[1, 2, 60, 12]] });
  library.close();

  const old = new DatabaseSync(join(storage, 'library.sqlite'));
  old.exec(`
    DROP TABLE study_alignment;
    DROP TABLE study_comparisons;
    DROP TABLE study_relations;
    DROP TABLE study_nodes;
    DROP TABLE study_documents;
    DROP TABLE studies;
    DROP INDEX documents_by_folder;
    ALTER TABLE documents DROP COLUMN folder_id;
    DROP TABLE folders;
    ALTER TABLE documents DROP COLUMN last_offset;
    PRAGMA user_version = 1;
  `);
  old.close();
  const migrated = new Library(storage);
  try {
    assert.equal(migrated.get(book.id).last_page, 3);
    assert.equal(migrated.get(book.id).last_offset, 0);
    assert.deepEqual(migrated.highlights(book.id), [saved]);
  } finally {
    migrated.close();
  }
});

test('rejects invalid input and discards unconfirmed imports', async (t) => {
  const { directory, original, library, storage } = await setup(t);
  try {
    const invalid = join(directory, 'invalid.pdf');
    await writeFile(invalid, 'this is not a PDF');
    await assert.rejects(library.stage(invalid), /标头/);
    await assert.rejects(library.read('../outside', 0, 1), /标识/);
    const book = await library.stage(original);
    await assert.rejects(library.read(book.id, 0, rangeSize + 1), /范围/);
    await library.discard(book.id);
    assert.deepEqual(library.list(), []);
    assert.deepEqual(await readdir(join(storage, 'incoming')), []);
  } finally {
    library.close();
  }
});
