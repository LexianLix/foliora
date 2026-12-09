import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync } from 'node:fs';
import { open, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { validAnchor } from './pdf-anchor.mjs';
import { migrateStudies, migrateComparisons, Studies } from './studies.mjs';

export const rangeSize = 256 * 1024;
const bookKey = /^[a-f0-9]{64}$/;

export class Library {
  constructor(directory) {
    this.files = join(directory, 'documents');
    this.incoming = join(directory, 'incoming');
    mkdirSync(this.files, { recursive: true });
    mkdirSync(this.incoming, { recursive: true });
    this.pending = new Map();
    this.db = new DatabaseSync(join(directory, 'library.sqlite'));
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2500;');
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get();
    if (version > 4) {
      this.db.close();
      throw new Error('此资料库由更新版本的阅屿创建。');
    }
    if (version === 0) {
      this.db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE documents (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, size INTEGER NOT NULL CHECK(size > 0),
          page_count INTEGER NOT NULL CHECK(page_count > 0), last_page INTEGER NOT NULL DEFAULT 1,
          imported_at TEXT NOT NULL, opened_at TEXT NOT NULL
        ) STRICT;
        CREATE TABLE highlights (
          id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          page INTEGER NOT NULL CHECK(page > 0), color TEXT NOT NULL, quote TEXT NOT NULL,
          rects TEXT NOT NULL CHECK(json_valid(rects)), created_at TEXT NOT NULL
        ) STRICT;
        CREATE INDEX highlights_by_document ON highlights(document_id, page, created_at);
        PRAGMA user_version = 1;
        COMMIT;
      `);
    }
    if (version < 2) {
      this.db.exec(`
        BEGIN IMMEDIATE;
        ALTER TABLE documents ADD COLUMN last_offset REAL NOT NULL DEFAULT 0
          CHECK(last_offset BETWEEN 0 AND 1);
        PRAGMA user_version = 2;
        COMMIT;
      `);
    }
    if (version < 3) migrateStudies(this.db);
    if (version < 4) migrateComparisons(this.db);
    this.studies = new Studies(this.db);
  }

  async clearInterruptedImports() {
    for (const entry of await readdir(this.incoming, { withFileTypes: true })) {
      if (entry.isFile() && /^[a-f0-9-]{36}\.pdf$/.test(entry.name)) {
        await rm(join(this.incoming, entry.name), { force: true });
      }
    }
  }

  list() {
    return this.db.prepare('SELECT * FROM documents ORDER BY opened_at DESC, rowid DESC').all();
  }

  get(id) {
    if (typeof id !== 'string' || !bookKey.test(id)) throw new Error('文档标识无效。');
    return this.db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
  }

  async stage(path) {
    if (extname(path).toLowerCase() !== '.pdf' || !(await stat(path)).isFile()) {
      throw new Error('请选择一个 PDF 文件。');
    }
    const temporary = join(this.incoming, randomUUID() + '.pdf');
    const hash = createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform(chunk, _encoding, next) {
        hash.update(chunk);
        size += chunk.byteLength;
        next(null, chunk);
      },
    });

    try {
      await pipeline(createReadStream(path), meter, createWriteStream(temporary, { flags: 'wx' }));
      const header = await open(temporary, 'r');
      try {
        const bytes = Buffer.alloc(1024);
        const { bytesRead } = await header.read(bytes);
        if (!bytes.subarray(0, bytesRead).includes('%PDF-')) throw new Error('文件没有有效的 PDF 标头。');
      } finally {
        await header.close();
      }
      const id = hash.digest('hex');
      const saved = this.get(id);
      if (saved || this.pending.has(id)) {
        await rm(temporary);
        return saved || this.pending.get(id).book;
      }
      const title = basename(path).slice(0, -4).trim() || basename(path);
      const book = { id, title, size, last_page: 1, last_offset: 0 };
      this.pending.set(id, { book, path: temporary });
      return book;
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async commit(id, pageCount) {
    const saved = this.get(id);
    if (saved) return saved;
    const pending = this.pending.get(id);
    if (!pending || !Number.isSafeInteger(pageCount) || pageCount < 1) {
      throw new Error('无法登记此 PDF。');
    }

    // Publish the immutable copy first so committed rows never point at a partial file.
    const path = join(this.files, id + '.pdf');
    await rename(pending.path, path);
    pending.path = path;
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO documents (id, title, size, page_count, imported_at, opened_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, pending.book.title, pending.book.size, pageCount, now, now);
    this.pending.delete(id);
    return this.get(id);
  }

  async discard(id) {
    const pending = this.pending.get(id);
    if (!pending) return;
    await rm(pending.path, { force: true });
    this.pending.delete(id);
  }

  async read(id, begin, end) {
    const saved = this.get(id);
    const pending = this.pending.get(id);
    const book = saved ?? pending?.book;
    if (!book || !Number.isSafeInteger(begin) || !Number.isSafeInteger(end) ||
        begin < 0 || begin >= end || end > book.size || end - begin > rangeSize) {
      throw new Error('PDF 读取范围无效。');
    }
    const handle = await open(saved ? join(this.files, id + '.pdf') : pending.path, 'r');
    try {
      const data = new Uint8Array(end - begin);
      let position = 0;
      while (position < data.length) {
        const { bytesRead } = await handle.read(data, position, data.length - position, begin + position);
        if (!bytesRead) throw new Error('资料库中的 PDF 副本不完整。');
        position += bytesRead;
      }
      return data;
    } finally {
      await handle.close();
    }
  }

  rememberPage(id, page, offset = 0) {
    const document = this.get(id);
    if (!document || !Number.isSafeInteger(page) || page < 1 || page > document.page_count) {
      throw new Error('页码超出文档范围。');
    }
    if (!Number.isFinite(offset) || offset < 0 || offset > 1) {
      throw new Error('页内位置无效。');
    }
    this.db.prepare('UPDATE documents SET last_page = ?, last_offset = ?, opened_at = ? WHERE id = ?')
      .run(page, offset, new Date().toISOString(), id);
  }

  highlights(id) {
    this.get(id);
    return this.db.prepare(`
      SELECT id, page, color, quote, rects, created_at FROM highlights
      WHERE document_id = ? ORDER BY page, created_at, rowid
    `).all(id).map((row) => ({ ...row, rects: JSON.parse(row.rects) }));
  }

  addHighlight(id, draft) {
    const book = this.get(id);
    if (!validAnchor(book, draft)) throw new Error('高亮批注数据无效。');
    const { page, color, quote, rects } = draft;
    const saved = { id: randomUUID(), page, color, quote: quote.trim(), rects, created_at: new Date().toISOString() };
    this.db.prepare(`
      INSERT INTO highlights (id, document_id, page, color, quote, rects, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(saved.id, id, page, color, saved.quote, JSON.stringify(rects), saved.created_at);
    return saved;
  }

  deleteHighlight(id, highlightId) {
    this.get(id);
    if (typeof highlightId !== 'string') throw new Error('批注标识无效。');
    this.db.prepare('DELETE FROM highlights WHERE document_id = ? AND id = ?').run(id, highlightId);
  }

  close() {
    this.db.close();
  }
}
