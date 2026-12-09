import { askName, byId, icon, node, pressed } from './dom.mjs';
import { createThumbnail, openPdf } from './pdf.mjs';

class Covers {
  constructor(root) {
    this.cache = new Map();
    this.pending = new Map();
    this.entries = new Map();
    this.observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        this.observer.unobserve(target);
        const book = this.entries.get(target);
        if (!book) continue;
        this.entries.delete(target);
        const cached = this.cache.get(book.id);
        if (cached) this.show(target, cached);
        else this.pending.set(target, book);
      }
      this.pump();
    }, { root, rootMargin: '110px' });
  }

  add(target, book) {
    const cached = this.cache.get(book.id);
    if (cached) this.show(target, cached);
    else {
      this.entries.set(target, book);
      this.observer.observe(target);
    }
  }

  reset() {
    this.pending.clear();
    this.entries.clear();
    this.observer.disconnect();
  }

  show(target, url) {
    if (!target.isConnected) return;
    const image = node('img');
    image.alt = '';
    image.src = url;
    target.replaceChildren(image);
  }

  async pump() {
    if (this.running) return;
    this.running = true;
    try {
      for (const [target, book] of this.pending) {
        this.pending.delete(target);
        if (!target.isConnected || byId('library-home').hidden) continue;
        let pdf;
        let thumb;
        try {
          pdf = await openPdf(book);
          thumb = createThumbnail(await pdf.getPage(1));
          await thumb.ready;
          const url = thumb.canvas.toDataURL('image/png');
          this.cache.set(book.id, url);
          if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value);
          this.show(target, url);
        } catch {
          // The file remains available through the usual action, which can explain the error.
        } finally {
          thumb?.cancel();
          await pdf?.loadingTask.destroy().catch(() => {});
        }
      }
    } finally {
      this.running = false;
    }
  }
}

export class LibraryView {
  constructor(api, actions) {
    this.api = api;
    this.actions = actions;
    this.workspace = { books: [], folders: [], studies: [] };
    this.route = 'documents';
    this.selected = new Set();
    this.list = byId('library-list');
    this.covers = new Covers(this.list);
    byId('library-route').addEventListener('click', () => this.navigate('documents'));
    byId('studies-route').addEventListener('click', () => this.navigate('studies'));
    byId('filter').addEventListener('input', () => this.render());
    byId('select-documents').addEventListener('click', () => this.toggleSelection());
    byId('create-study').addEventListener('click', () => { void this.createStudy(); });
    byId('create-folder').addEventListener('click', () => { void this.createFolder(); });
    byId('move-documents').addEventListener('change', (event) => { void this.moveDocuments(event.target.value); });
  }

  update(workspace) {
    this.workspace = workspace;
    this.render();
  }

  navigate(route) {
    this.route = route;
    this.selecting = false;
    this.selected.clear();
    byId('filter').value = '';
    this.list.scrollTop = 0;
    this.actions.library();
    this.render();
  }

  toggleSelection() {
    this.selecting = !this.selecting;
    this.selected.clear();
    this.render();
  }

  async createStudy() {
    const title = await askName('新建学习集');
    if (!title || !this.selected.size) return;
    try {
      const study = await this.api.createStudy(title, [...this.selected]);
      this.selected.clear();
      this.selecting = false;
      this.route = 'studies';
      await this.actions.study(study);
    } catch (error) {
      this.actions.notice(error.message);
    }
  }

  async createFolder() {
    const title = await askName('新建文件夹');
    if (!title) return;
    try {
      const folder = await this.api.createFolder(title);
      await this.actions.refresh();
      this.navigate(folder);
    } catch (error) {
      this.actions.notice(error.message);
    }
  }

  async moveDocuments(folder) {
    if (!folder || !this.selected.size) return;
    try {
      await this.api.fileDocuments([...this.selected], folder === 'unfile' ? null : folder);
      this.selected.clear();
      this.selecting = false;
      await this.actions.refresh();
    } catch (error) {
      this.actions.notice(error.message);
    } finally {
      byId('move-documents').value = '';
    }
  }

  button(label, iconName, handler) {
    const button = node('button', 'library-route');
    button.type = 'button';
    button.title = label;
    button.append(icon(iconName), node('span', 'file-name', label));
    button.addEventListener('click', handler);
    return button;
  }

  renderSidebar() {
    const { books, folders, studies, document, study } = this.workspace;
    const atHome = !document;
    byId('total').textContent = books.length;
    for (const [id, active] of [['library-route', atHome && this.route === 'documents'], ['studies-route', (atHome && this.route === 'studies') || study]]) {
      if (active) byId(id).setAttribute('aria-current', 'page');
      else byId(id).removeAttribute('aria-current');
    }
    const recent = byId('recent-docs');
    recent.replaceChildren();
    for (const item of studies.slice(0, 4)) {
      const button = this.button(item.title, 'book-open', () => { void this.actions.openStudy(item.id); });
      if (study === item.id) button.setAttribute('aria-current', 'page');
      recent.append(button);
    }
    for (const book of books.slice(0, 6)) {
      const button = this.button(book.title, 'file-text', () => { void this.actions.document(book); });
      if (!study && document === book.id) button.setAttribute('aria-current', 'page');
      recent.append(button);
    }
    if (!recent.childElementCount) recent.append(node('p', 'subdued', '暂无文档'));

    const routes = byId('folder-routes');
    routes.replaceChildren();
    for (const folder of folders) {
      const button = this.button(folder.title, 'folder-open', () => this.navigate(folder.id));
      button.append(node('small', 'route-count', folder.document_count));
      if (atHome && this.route === folder.id) button.setAttribute('aria-current', 'page');
      routes.append(button);
    }
  }

  updateActions() {
    const actionBar = byId('library-actions');
    actionBar.hidden = !this.selecting;
    byId('selection-count').textContent = '已选 ' + this.selected.size + ' 份';
    byId('create-study').disabled = !this.selected.size;
    byId('move-documents').disabled = !this.selected.size;
  }

  gallery(title) {
    const section = node('section', 'library-section');
    section.append(node('h2', 'gallery-title', title));
    const grid = node('div', 'library-list');
    section.append(grid);
    this.list.append(section);
    return grid;
  }

  card(title, type, detail, graphic) {
    const button = node('button', 'library-card');
    button.type = 'button';
    const cover = node('span', 'cover');
    cover.append(icon(graphic));
    const metadata = node('span', 'cover-meta');
    if (type) metadata.append(node('span', 'file-type', type));
    const size = node('span', 'cover-count', detail);
    metadata.append(size);
    button.append(metadata, cover, node('span', 'file-name', title));
    return { button, cover };
  }

  render() {
    const { books, folders, studies } = this.workspace;
    const folder = folders.find(({ id }) => id === this.route);
    const browseStudies = this.route === 'studies';
    const scoped = folder ? books.filter(({ folder_id }) => folder_id === folder.id) : books;
    const query = byId('filter').value.trim().toLocaleLowerCase();
    const matches = ({ title }) => title.toLocaleLowerCase().includes(query);
    this.renderSidebar();
    byId('library-title').textContent = browseStudies ? '学习集' : '文档';
    byId('library-scope').textContent = folder?.title ?? '全部';
    byId('select-documents').hidden = browseStudies || !scoped.length;
    byId('select-documents').textContent = this.selecting ? '取消选择' : '选择';
    pressed('select-documents', this.selecting);
    byId('filter-label').hidden = !books.length && !studies.length;
    const choices = byId('move-documents');
    choices.replaceChildren(new Option('移动到…', ''), new Option('未分类', 'unfile'));
    for (const item of folders) choices.append(new Option(item.title, item.id));
    this.updateActions();
    this.covers.reset();
    this.list.replaceChildren();
    this.list.hidden = false;
    const empty = !browseStudies && !folder && !books.length && !folders.length;
    byId('empty-library').hidden = !empty;
    if (empty) { this.list.hidden = true; return; }

    if (browseStudies) {
      const visible = studies.filter(matches);
      const grid = this.gallery('学习集 · ' + visible.length);
      for (const item of visible) {
        const { button } = this.card(item.title, '', item.document_count, 'book-open');
        button.addEventListener('click', () => { void this.actions.openStudy(item.id); });
        grid.append(button);
      }
      if (!visible.length) grid.append(node('p', 'gallery-empty', '在文档库选择 PDF 后可新建学习集。'));
      return;
    }

    if (!folder && !query && !this.selecting && folders.length) {
      const grid = this.gallery('文件夹 · ' + folders.length);
      for (const item of folders) {
        const { button } = this.card(item.title, '', item.document_count, 'folder-open');
        button.addEventListener('click', () => this.navigate(item.id));
        grid.append(button);
      }
    }
    const visible = scoped.filter(matches);
    const grid = this.gallery((folder?.title ?? '全部') + ' · ' + visible.length + ' 个文档');
    for (const book of visible) {
      const { button, cover } = this.card(book.title, 'PDF', book.page_count, 'file-text');
      button.setAttribute('aria-label', this.selecting ? '选择 ' + book.title : book.title + ' · PDF');
      if (this.selecting) button.setAttribute('aria-pressed', String(this.selected.has(book.id)));
      button.addEventListener('click', () => {
        if (!this.selecting) { void this.actions.document(book); return; }
        if (this.selected.has(book.id)) this.selected.delete(book.id);
        else this.selected.add(book.id);
        button.setAttribute('aria-pressed', String(this.selected.has(book.id)));
        this.updateActions();
      });
      grid.append(button);
      this.covers.add(cover, book);
    }
    if (!visible.length) grid.append(node('p', 'gallery-empty', query ? '没有匹配的文档。' : '这个文件夹还没有文档。'));
  }
}
