import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Library } from '../src/main/library.mjs';
import { fixturePdf } from './fixture.mjs';

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'foliora-studies-'));
  const profile = join(directory, 'profile');
  const library = new Library(profile);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const books = [];
  for (const [title, pages] of [['Evidence A', 3], ['Evidence B', 4]]) {
    const path = join(directory, title + '.pdf');
    await writeFile(path, fixturePdf(pages));
    const pending = await library.stage(path);
    books.push(await library.commit(pending.id, pages));
  }
  return { library, profile, books };
}

const anchor = { page: 2, quote: 'Observed evidence', rects: [[12, 20, 80, 41]], color: 'yellow' };

test('migrates an existing study and persists valid alignment across reopen and swapped documents', async (t) => {
  const { library, profile, books } = await setup(t);
  const [primary, reference] = books.map(({ id }) => id);
  const { id } = library.studies.create('Reading comparison', [primary, reference]);
  library.studies.setSplit(id, 0.61);
  library.studies.addNode(id, { title: 'Existing study node' });
  library.close();

  const previous = new DatabaseSync(join(profile, 'library.sqlite'));
  previous.exec(`
    DROP TABLE study_alignment;
    DROP TABLE study_comparisons;
    ALTER TABLE studies DROP COLUMN split_layout;
    PRAGMA user_version = 3;
  `);
  previous.close();
  const migrated = new Library(profile);
  try {
    const { studies } = migrated;
    const study = studies.get(id);
    assert.equal(study.split_ratio, 0.61);
    assert.equal(study.split_layout, 'map-left');
    assert.equal(study.nodes[0].title, 'Existing study node');
    assert.equal(study.comparison, null);
    studies.setLayout(id, 'map-top');
    assert.throws(() => studies.setLayout(id, 'unknown'), /布局/);
    assert.throws(() => studies.setComparison(id, primary, primary, true), /对照文档/);
    assert.throws(() => studies.setComparison(id, primary, 'other', true), /未加入/);
    studies.setComparison(id, primary, reference, true);
    studies.changeAlignment(id, primary, reference, { primary: 1, reference: 2 }, false);
    studies.changeAlignment(id, primary, reference, { primary: 3, reference: 4 }, false);
    assert.throws(() => studies.changeAlignment(id, primary, reference, { primary: 2, reference: 1 }, false), /顺序/);
    assert.throws(() => studies.changeAlignment(id, primary, reference, { primary: 2, reference: 5 }, false), /范围/);
  } finally {
    migrated.close();
  }
  const reopened = new Library(profile);
  try {
    const { studies } = reopened;
    assert.equal(studies.get(id).split_layout, 'map-top');
    const comparison = studies.get(id).comparison;
    assert.equal(comparison.linked, true);
    assert.deepEqual(comparison.anchors, [{ primary: 1, reference: 2 }, { primary: 3, reference: 4 }]);
    studies.setComparison(id, primary, null, false);
    assert.equal(studies.get(id).comparison, null);
    const swapped = studies.setComparison(id, reference, primary, false);
    assert.deepEqual(swapped.anchors, [{ primary: 2, reference: 1 }, { primary: 4, reference: 3 }]);
    const remaining = studies.changeAlignment(id, reference, primary, { primary: 2, reference: 1 }, true);
    assert.deepEqual(remaining.anchors, [{ primary: 4, reference: 3 }]);
    assert.deepEqual(reopened.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    reopened.close();
  }
});

test('restores typed evidence from two source PDFs without changing document highlights', async (t) => {
  const { library, profile, books } = await setup(t);
  const store = library.studies;
  let study;
  let topic;
  let supports;
  let rebuts;
  try {
    study = store.create('Two sources', books.map(({ id }) => id));
    topic = store.addNode(study.id, { title: 'Working claim' });
    supports = store.addNode(study.id, {
      title: 'Supports', parent: topic, source: { ...anchor, document_id: books[0].id },
    });
    rebuts = store.addNode(study.id, {
      title: 'Boundary', parent: topic, source: { ...anchor, document_id: books[1].id, page: 3 },
    });
    store.relate(study.id, { evidence: supports, claim: topic, kind: 'supports' });
    store.relate(study.id, { evidence: rebuts, claim: topic, kind: 'rebuts' });
    store.renameNode(study.id, topic, 'Revised claim');
    store.setSplit(study.id, 0.58);
    store.activateDocument(study.id, books[1].id);
    assert.deepEqual(library.highlights(books[0].id), []);
  } finally {
    library.close();
  }

  const reopened = new Library(profile);
  try {
    const saved = reopened.studies.get(study.id);
    assert.deepEqual(saved.relations.map(({ evidence_id, claim_id, kind }) => [evidence_id, claim_id, kind]),
      [[supports, topic, 'supports'], [rebuts, topic, 'rebuts']]);
    assert.deepEqual(saved.nodes.find(({ id }) => id === rebuts).rects, anchor.rects);
    assert.equal(saved.nodes.find(({ id }) => id === topic).title, 'Revised claim');
    assert.equal(saved.active_document_id, books[1].id);
    assert.equal(saved.split_ratio, 0.58);
    reopened.studies.relate(study.id, { evidence: supports, claim: topic, kind: 'supplements' });
    const changed = reopened.studies.get(study.id).relations;
    assert.equal(changed.length, 2);
    assert.equal(changed[0].kind, 'supplements');
    reopened.studies.unlink(study.id, changed[0].id);
    assert.equal(reopened.studies.get(study.id).relations.length, 1);
  } finally {
    reopened.close();
  }
});

test('rejects cross-study sources, type confusion and cycles, and files documents atomically', async (t) => {
  const { library, books } = await setup(t);
  try {
    const store = library.studies;
    const left = store.create('Left', [books[0].id]);
    const right = store.create('Right', [books[1].id]);
    const claim = store.addNode(left.id, { title: 'Claim' });
    const child = store.addNode(left.id, { title: 'Child', parent: claim });
    const other = store.addNode(right.id, { title: 'Unrelated' });
    const excerpt = store.addNode(left.id, { title: 'Evidence', source: { ...anchor, document_id: books[0].id } });
    assert.throws(() => store.addNode(left.id, { title: 'Bad source', source: { ...anchor, document_id: books[1].id } }), /未加入/);
    assert.throws(() => store.relate(left.id, { evidence: excerpt, claim: other, kind: 'supports' }), /找不到/);
    assert.throws(() => store.relate(left.id, { evidence: claim, claim: child, kind: 'supports' }), /请选择/);
    assert.throws(() => store.relate(left.id, { evidence: excerpt, claim, kind: 'unknown' }), /请选择/);
    assert.throws(() => store.moveNode(left.id, claim, child), /自身或其下级/);
    store.moveNode(left.id, child, null);
    assert.equal(store.get(left.id).nodes.find(({ id }) => id === child).parent_id, null);
    const folder = store.addFolder('Papers');
    assert.throws(() => store.fileDocuments([books[0].id, 'missing'], folder), /找不到/);
    assert.equal(library.get(books[0].id).folder_id, null);
    store.fileDocuments(books.map(({ id }) => id), folder);
    assert.equal(store.folders()[0].document_count, 2);
    store.fileDocuments([books[0].id], null);
    assert.equal(store.folders()[0].document_count, 1);
  } finally {
    library.close();
  }
});
