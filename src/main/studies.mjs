import { randomUUID } from 'node:crypto';
import { relationKinds } from '../shared/relations.mjs';
import { studyLayouts } from '../shared/comparison.mjs';
import { validAnchor } from './pdf-anchor.mjs';

export function migrateStudies(db) {
  db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE folders (
      id TEXT PRIMARY KEY, title TEXT NOT NULL COLLATE NOCASE UNIQUE
    ) STRICT;
    ALTER TABLE documents ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
    CREATE INDEX documents_by_folder ON documents(folder_id);

    CREATE TABLE studies (
      id TEXT PRIMARY KEY, title TEXT NOT NULL,
      active_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
      split_ratio REAL NOT NULL DEFAULT 0.5 CHECK(split_ratio BETWEEN 0.28 AND 0.72),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE study_documents (
      study_id TEXT NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      PRIMARY KEY (study_id, document_id)
    ) STRICT;
    CREATE TABLE study_nodes (
      id TEXT PRIMARY KEY, study_id TEXT NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
      parent_id TEXT REFERENCES study_nodes(id), title TEXT NOT NULL,
      document_id TEXT REFERENCES documents(id),
      page INTEGER, quote TEXT, rects TEXT, color TEXT,
      CHECK((document_id IS NULL AND page IS NULL AND quote IS NULL AND rects IS NULL AND color IS NULL)
         OR (document_id IS NOT NULL AND page > 0 AND quote IS NOT NULL AND json_valid(rects) AND color IS NOT NULL))
    ) STRICT;
    CREATE INDEX study_nodes_by_study ON study_nodes(study_id);
    CREATE TABLE study_relations (
      id TEXT PRIMARY KEY, study_id TEXT NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
      evidence_id TEXT NOT NULL REFERENCES study_nodes(id) ON DELETE CASCADE,
      claim_id TEXT NOT NULL REFERENCES study_nodes(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('supports', 'rebuts', 'supplements')),
      CHECK(evidence_id != claim_id),
      UNIQUE(study_id, evidence_id, claim_id)
    ) STRICT;
    CREATE INDEX study_relations_by_claim ON study_relations(study_id, claim_id, kind);
    PRAGMA user_version = 3;
    COMMIT;
  `);
}

export function migrateComparisons(db) {
  db.exec(`
    BEGIN IMMEDIATE;
    ALTER TABLE studies ADD COLUMN split_layout TEXT NOT NULL DEFAULT 'map-left'
      CHECK(split_layout IN ('map-left', 'map-right', 'map-top', 'map-bottom', 'map-only', 'document-only'));
    CREATE TABLE study_comparisons (
      study_id TEXT PRIMARY KEY,
      primary_id TEXT NOT NULL, reference_id TEXT NOT NULL, linked INTEGER NOT NULL CHECK(linked IN (0, 1)),
      CHECK(primary_id != reference_id),
      FOREIGN KEY(study_id, primary_id) REFERENCES study_documents(study_id, document_id) ON DELETE CASCADE,
      FOREIGN KEY(study_id, reference_id) REFERENCES study_documents(study_id, document_id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE study_alignment (
      study_id TEXT NOT NULL, primary_id TEXT NOT NULL, reference_id TEXT NOT NULL,
      primary_page INTEGER NOT NULL CHECK(primary_page > 0),
      reference_page INTEGER NOT NULL CHECK(reference_page > 0),
      CHECK(primary_id != reference_id),
      PRIMARY KEY(study_id, primary_id, reference_id, primary_page),
      UNIQUE(study_id, primary_id, reference_id, reference_page),
      FOREIGN KEY(study_id, primary_id) REFERENCES study_documents(study_id, document_id) ON DELETE CASCADE,
      FOREIGN KEY(study_id, reference_id) REFERENCES study_documents(study_id, document_id) ON DELETE CASCADE
    ) STRICT;
    PRAGMA user_version = 4;
    COMMIT;
  `);
}

function titleText(title) {
  if (typeof title !== 'string' || !title.trim() || title.length > 160) {
    throw new Error('请输入 1 至 160 个字符的名称。');
  }
  return title.trim();
}

function documentIds(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || ids.some((id) => typeof id !== 'string')) {
    throw new Error('请选择有效文档。');
  }
  return [...new Set(ids)];
}

export class Studies {
  constructor(db) {
    this.db = db;
  }

  transaction(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  touch(id) {
    this.db.prepare('UPDATE studies SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  }

  list() {
    return this.db.prepare(`
      SELECT studies.*, (SELECT count(*) FROM study_documents WHERE study_id = studies.id) AS document_count
      FROM studies ORDER BY updated_at DESC, rowid DESC
    `).all();
  }

  requireStudy(id) {
    const study = this.db.prepare('SELECT * FROM studies WHERE id = ?').get(id);
    if (!study) throw new Error('找不到学习集。');
    return study;
  }

  get(id) {
    const study = this.requireStudy(id);
    return {
      ...study,
      documents: this.db.prepare(`
        SELECT documents.* FROM study_documents JOIN documents ON documents.id = study_documents.document_id
        WHERE study_documents.study_id = ? ORDER BY study_documents.rowid
      `).all(id),
      nodes: this.db.prepare('SELECT * FROM study_nodes WHERE study_id = ? ORDER BY rowid').all(id)
        .map((item) => ({ ...item, rects: item.rects && JSON.parse(item.rects) })),
      relations: this.db.prepare('SELECT * FROM study_relations WHERE study_id = ? ORDER BY rowid').all(id),
      comparison: this.comparison(id),
    };
  }

  create(title, ids) {
    const name = titleText(title);
    const documents = documentIds(ids);
    const id = randomUUID();
    const now = new Date().toISOString();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO studies (id, title, active_document_id, created_at, updated_at, split_ratio)
        VALUES (?, ?, ?, ?, ?, 0.54)
      `).run(id, name, documents[0], now, now);
      const link = this.db.prepare('INSERT INTO study_documents VALUES (?, ?)');
      for (const document of documents) link.run(id, document);
      return this.get(id);
    });
  }

  addDocument(id, document) {
    this.requireStudy(id);
    this.db.prepare('INSERT INTO study_documents VALUES (?, ?) ON CONFLICT DO NOTHING').run(id, document);
    this.touch(id);
    return this.get(id);
  }

  readDocument(id, document) {
    if (!this.db.prepare('SELECT 1 FROM study_documents WHERE study_id = ? AND document_id = ?').get(id, document)) {
      throw new Error('文档未加入此学习集。');
    }
    return this.db.prepare('SELECT * FROM documents WHERE id = ?').get(document);
  }

  activateDocument(id, document) {
    this.readDocument(id, document);
    this.db.prepare('UPDATE studies SET active_document_id = ?, updated_at = ? WHERE id = ?')
      .run(document, new Date().toISOString(), id);
  }

  setSplit(id, ratio) {
    if (!Number.isFinite(ratio) || ratio < 0.28 || ratio > 0.72) throw new Error('分屏比例无效。');
    this.db.prepare('UPDATE studies SET split_ratio = ? WHERE id = ?').run(ratio, id);
  }

  setLayout(id, layout) {
    if (!studyLayouts.includes(layout)) throw new Error('分屏布局无效。');
    this.db.prepare('UPDATE studies SET split_layout = ? WHERE id = ?').run(layout, id);
  }

  comparison(id) {
    const pair = this.db.prepare('SELECT * FROM study_comparisons WHERE study_id = ?').get(id);
    if (!pair) return null;
    const reversed = pair.primary_id > pair.reference_id;
    const [first, second] = [pair.primary_id, pair.reference_id].sort();
    const anchors = this.db.prepare(`
      SELECT primary_page, reference_page FROM study_alignment
      WHERE study_id = ? AND primary_id = ? AND reference_id = ? ORDER BY primary_page
    `).all(id, first, second).map(({ primary_page, reference_page }) => reversed
      ? { primary: reference_page, reference: primary_page }
      : { primary: primary_page, reference: reference_page });
    return { ...pair, linked: Boolean(pair.linked), anchors };
  }

  setComparison(id, primary, reference, linked) {
    this.readDocument(id, primary);
    if (reference === null) {
      this.db.prepare('DELETE FROM study_comparisons WHERE study_id = ? AND primary_id = ?').run(id, primary);
      return null;
    }
    if (primary === reference || typeof linked !== 'boolean') throw new Error('请选择另一份有效的对照文档。');
    this.readDocument(id, reference);
    this.db.prepare(`
      INSERT INTO study_comparisons VALUES (?, ?, ?, ?)
      ON CONFLICT(study_id) DO UPDATE SET primary_id = excluded.primary_id,
        reference_id = excluded.reference_id, linked = excluded.linked
    `).run(id, primary, reference, Number(linked));
    return this.comparison(id);
  }

  changeAlignment(id, primary, reference, pages, remove) {
    return this.transaction(() => {
      const pair = this.comparison(id);
      if (pair?.primary_id !== primary || pair.reference_id !== reference) throw new Error('对照文档已切换。');
      const a = this.readDocument(id, primary);
      const b = this.readDocument(id, reference);
      const first = pages?.primary;
      const second = pages?.reference;
      if (!Number.isSafeInteger(first) || first < 1 || first > a.page_count ||
          !Number.isSafeInteger(second) || second < 1 || second > b.page_count || typeof remove !== 'boolean') {
        throw new Error('对齐页码超出了文档范围。');
      }
      const values = primary < reference
        ? [id, primary, reference, first, second] : [id, reference, primary, second, first];
      if (remove) {
        this.db.prepare(`
          DELETE FROM study_alignment WHERE study_id = ? AND primary_id = ? AND reference_id = ?
            AND primary_page = ? AND reference_page = ?
        `).run(...values);
      } else if (!pair.anchors.some((point) => point.primary === first && point.reference === second)) {
        if (pair.anchors.length >= 500) throw new Error('一组对照最多保存 500 个对齐点。');
        if (pair.anchors.some((point) =>
          Math.sign(point.primary - first) * Math.sign(point.reference - second) !== 1)) {
          throw new Error('两侧对齐页码必须依照同一顺序排列，每页只能设一个对齐点。');
        }
        this.db.prepare('INSERT INTO study_alignment VALUES (?, ?, ?, ?, ?)').run(...values);
      }
      return this.comparison(id);
    });
  }

  requireNode(study, node) {
    const result = this.db.prepare('SELECT * FROM study_nodes WHERE study_id = ? AND id = ?').get(study, node);
    if (!result) throw new Error('找不到此学习集中的节点。');
    return result;
  }

  addNode(study, { title, parent = null, source = null } = {}) {
    this.requireStudy(study);
    if (parent !== null) this.requireNode(study, parent);
    const name = titleText(title);
    if (source && !validAnchor(this.readDocument(study, source.document_id), source)) {
      throw new Error('摘录位置无效。');
    }
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO study_nodes (id, study_id, parent_id, title, document_id, page, quote, rects, color)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, study, parent, name, source?.document_id ?? null, source?.page ?? null,
      source?.quote.trim() ?? null, source ? JSON.stringify(source.rects) : null, source?.color ?? null);
    this.touch(study);
    return id;
  }

  renameNode(study, node, title) {
    this.requireNode(study, node);
    this.db.prepare('UPDATE study_nodes SET title = ? WHERE id = ?').run(titleText(title), node);
    this.touch(study);
  }

  moveNode(study, node, parent) {
    this.requireNode(study, node);
    if (parent !== null) {
      this.requireNode(study, parent);
      const cycle = this.db.prepare(`
        WITH RECURSIVE ancestors(id, parent_id) AS (
          SELECT id, parent_id FROM study_nodes WHERE study_id = ? AND id = ?
          UNION ALL
          SELECT study_nodes.id, study_nodes.parent_id FROM study_nodes
          JOIN ancestors ON study_nodes.id = ancestors.parent_id WHERE study_id = ?
        )
        SELECT 1 FROM ancestors WHERE id = ?
      `).get(study, parent, study, node);
      if (cycle) throw new Error('不能把节点移动到自身或其下级。');
    }
    this.db.prepare('UPDATE study_nodes SET parent_id = ? WHERE id = ?').run(parent, node);
    this.touch(study);
  }

  relate(study, { evidence, claim, kind } = {}) {
    const excerpt = this.requireNode(study, evidence);
    const topic = this.requireNode(study, claim);
    if (!excerpt.document_id || topic.document_id || !Object.hasOwn(relationKinds, kind)) {
      throw new Error('请选择一个摘录、一个观点及有效的关系类型。');
    }
    this.db.prepare(`
      INSERT INTO study_relations (id, study_id, evidence_id, claim_id, kind) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(study_id, evidence_id, claim_id) DO UPDATE SET kind = excluded.kind
    `).run(randomUUID(), study, evidence, claim, kind);
    this.touch(study);
  }

  unlink(study, id) {
    this.requireStudy(study);
    this.db.prepare('DELETE FROM study_relations WHERE study_id = ? AND id = ?').run(study, id);
    this.touch(study);
  }

  folders() {
    return this.db.prepare(`
      SELECT folders.*, (SELECT count(*) FROM documents WHERE folder_id = folders.id) AS document_count
      FROM folders ORDER BY title COLLATE NOCASE
    `).all();
  }

  addFolder(title) {
    const id = randomUUID();
    const name = titleText(title);
    if (this.db.prepare('SELECT 1 FROM folders WHERE title = ?').get(name)) throw new Error('此文件夹已存在。');
    this.db.prepare('INSERT INTO folders VALUES (?, ?)').run(id, name);
    return id;
  }

  fileDocuments(ids, folder) {
    const documents = documentIds(ids);
    if (folder !== null && !this.db.prepare('SELECT 1 FROM folders WHERE id = ?').get(folder)) {
      throw new Error('找不到目标文件夹。');
    }
    this.transaction(() => {
      const update = this.db.prepare('UPDATE documents SET folder_id = ? WHERE id = ?');
      for (const document of documents) {
        if (!update.run(folder, document).changes) throw new Error('找不到选中的文档。');
      }
    });
  }
}
