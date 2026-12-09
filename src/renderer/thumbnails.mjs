import { createThumbnail } from './pdf.mjs';

const rowHeight = 140;

export class ThumbnailStrip {
  constructor(scroller, pdf, currentPage, jump) {
    this.scroller = scroller;
    this.pdf = pdf;
    this.jump = jump;
    this.rows = new Map();
    this.stage = document.createElement('div');
    this.stage.className = 'thumbnail-stage';
    this.stage.style.height = rowHeight * pdf.numPages + 'px';
    scroller.replaceChildren(this.stage);
    this.onScroll = () => this.update();
    scroller.addEventListener('scroll', this.onScroll, { passive: true });
    this.resizeObserver = new ResizeObserver(this.onScroll);
    this.resizeObserver.observe(scroller);
    this.highlight(currentPage);
  }

  highlight(page) {
    this.currentPage = page;
    const top = (page - 1) * rowHeight;
    const { scrollTop, clientHeight } = this.scroller;
    if (top < scrollTop || top + rowHeight > scrollTop + clientHeight) {
      this.scroller.scrollTop = top - (clientHeight - rowHeight) / 2;
    }
    this.update();
  }

  update() {
    if (!this.scroller.clientHeight) return;
    const start = Math.max(1, Math.floor(this.scroller.scrollTop / rowHeight));
    const end = Math.min(this.pdf.numPages, Math.ceil((this.scroller.scrollTop + this.scroller.clientHeight) / rowHeight) + 1);
    for (const [page, row] of this.rows) {
      if (page < start || page > end) {
        row.output?.cancel();
        row.button.remove();
        this.rows.delete(page);
      }
    }
    for (let page = start; page <= end; page++) {
      if (!this.rows.has(page)) this.add(page);
      const button = this.rows.get(page).button;
      if (page === this.currentPage) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    this.pump();
  }

  add(page) {
    const button = document.createElement('button');
    button.className = 'thumbnail-row';
    button.dataset.page = page;
    button.type = 'button';
    button.style.top = (page - 1) * rowHeight + 'px';
    button.setAttribute('aria-label', '跳至第 ' + page + ' 页');
    const preview = document.createElement('span');
    preview.className = 'thumbnail-preview';
    const label = document.createElement('span');
    label.textContent = page;
    button.append(preview, label);
    button.addEventListener('click', () => this.jump(page));
    const after = [...this.stage.children].find((child) => Number(child.dataset.page) > page);
    this.stage.insertBefore(button, after ?? null);
    this.rows.set(page, { page, button, preview });
  }

  pump() {
    if (this.loading) return;
    const row = [...this.rows.values()]
      .filter((entry) => !entry.started)
      .sort((a, b) => Math.abs(a.page - this.currentPage) - Math.abs(b.page - this.currentPage))[0];
    if (!row) return;
    row.started = true;
    this.loading = true;
    void this.render(row);
  }

  async render(row) {
    const live = () => this.rows.get(row.page) === row;
    let page;
    try {
      page = await this.pdf.getPage(row.page);
      if (!live()) return;
      row.output = createThumbnail(page);
      row.preview.append(row.output.canvas);
      await row.output.ready;
      if (live()) row.button.dataset.ready = 'true';
    } catch {
      if (live()) row.preview.textContent = '预览不可用';
    } finally {
      page?.cleanup();
      this.loading = false;
      this.pump();
    }
  }

  dispose() {
    this.resizeObserver.disconnect();
    this.scroller.removeEventListener('scroll', this.onScroll);
    for (const row of this.rows.values()) row.output?.cancel();
    this.rows.clear();
    this.stage.remove();
  }
}
