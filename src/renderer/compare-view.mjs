import { byId, iconButton, node, pressed } from './dom.mjs';
import { openPdf } from './pdf.mjs';
import { ReadingView } from './reading-view.mjs';
import { matchingPosition } from './shared/comparison.mjs';

export class CompareView {
  constructor(api, actions) {
    this.api = api;
    this.actions = actions;
    this.column = byId('reference-column');
    this.scroller = byId('reference-scroll');
    this.field = byId('reference-page');
    this.progress = byId('reference-progress');
    this.controls = byId('compare-controls');
    this.documents = byId('compare-document');
    this.points = byId('compare-points');

    byId('compare-toggle').addEventListener('click', () => {
      void this.edit(async () => {
        if (this.reference) {
          const reference = this.reference;
          await this.api.studyCompare(this.study.id, this.primary.id, null, false);
          if (this.reference === reference) {
            this.actions.clearSelection();
            await this.releaseReference();
          }
        } else {
          await this.open(this.candidates[0]);
        }
      });
    });
    this.documents.addEventListener('change', () => {
      void this.edit(() => this.open(this.candidates.find(({ id }) => id === this.documents.value)));
    });
    byId('compare-link').addEventListener('click', () => { void this.edit(() => this.toggleLink()); });
    byId('compare-point').addEventListener('click', () => {
      void this.edit(async () => {
        await this.changePoint(this.currentPages());
        this.actions.notice('已保存对齐点');
      });
    });
    byId('compare-points-toggle').addEventListener('click', () => this.showPoints(this.points.hidden));
    this.controls.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.points.hidden) {
        event.stopPropagation();
        this.showPoints(false);
        byId('compare-points-toggle').focus();
      }
    });
    document.addEventListener('pointerdown', (event) => {
      if (!this.controls.contains(event.target)) this.showPoints(false);
    });
    this.progress.addEventListener('change', () => { void this.navigate(Number(this.progress.value)); });
    this.field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        void this.navigate(Number(this.field.value));
        this.scroller.focus();
      }
    });
    this.field.addEventListener('blur', () => {
      if (this.reference) this.field.value = this.reference.page;
    });
    this.scroller.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key) ||
          !this.reference || this.reference.view.layout.contentWidth > this.scroller.clientWidth) return;
      event.preventDefault();
      event.stopPropagation();
      void this.navigate(this.reference.page + (event.key === 'ArrowLeft' ? -1 : 1));
    });
  }

  setContext(study, primary) {
    if (this.primary !== primary || this.study?.id !== study?.id) this.busy = undefined;
    this.study = study;
    this.primary = primary;
    this.candidates = study?.documents.filter(({ id }) => id !== primary?.id) ?? [];
    this.documents.replaceChildren(...this.candidates.map((book) => new Option(book.title, book.id)));
    this.reflect();
  }

  async restore() {
    const comparison = this.study?.comparison;
    if (!comparison || comparison.primary_id !== this.primary?.id) return;
    const reference = this.candidates.find(({ id }) => id === comparison.reference_id);
    if (reference) await this.edit(() => this.open(reference, comparison));
  }

  async edit(operation) {
    if (this.busy || !this.study || !this.primary) return;
    const operationId = Symbol();
    this.busy = operationId;
    this.reflect();
    try {
      await operation();
    } catch (error) {
      if (this.busy === operationId) this.actions.notice(error.message);
    } finally {
      if (this.busy === operationId) {
        this.busy = undefined;
        this.reflect();
      }
    }
  }

  async open(book, restored) {
    if (!book || book.id === this.reference?.id) return;
    this.showPoints(false);
    const study = this.study;
    const primary = this.primary;
    const live = () => this.study?.id === study.id && this.primary === primary;
    const retained = this.actions.retained(book);
    const pdf = await openPdf(book);
    let mounted = false;
    try {
      const page = Math.min(Math.max(retained.last_page, 1), pdf.numPages);
      const [first, entry, highlights] = await Promise.all([
        pdf.getPage(1), pdf.getPage(page), this.api.highlights(book.id),
      ]);
      if (!live()) return;
      const settings = restored ?? await this.api.studyCompare(study.id, primary.id, book.id, false);
      if (!live()) return;
      await this.releaseReference();
      if (!live()) return;
      const reference = { id: book.id, tab: retained, pdf, highlights, page, navigation: 0 };
      this.reference = reference;
      this.settings = settings;
      this.column.hidden = false;
      this.controls.hidden = false;
      this.field.value = page;
      this.progress.max = pdf.numPages;
      this.progress.value = page;
      byId('reference-total').textContent = '/ ' + pdf.numPages;
      this.column.setAttribute('aria-label', '对照文档阅读 · ' + book.title);
      reference.view = new ReadingView(this.scroller, pdf, first, {
        position: (location, scrolled) => this.positionChanged(reference, location, scrolled),
        status: (value) => {
          const status = byId('reference-status');
          status.hidden = !value;
          status.textContent = value;
        },
        paintMarks: (number, output) => this.actions.paintMarks(reference, number, output),
      });
      mounted = true;
      reference.view.move({ page, offset: retained.last_offset ?? 0 }, entry);
      this.primary.view.resize();
      this.renderPoints();
    } finally {
      if (!mounted) await pdf.loadingTask.destroy();
    }
  }

  async releaseReference() {
    const closing = this.reference;
    this.reference = undefined;
    this.settings = undefined;
    const saving = closing?.view && this.actions.flush(closing);
    closing?.view?.dispose();
    this.controls.hidden = true;
    this.column.hidden = true;
    this.showPoints(false);
    this.reflect();
    if (closing) await Promise.all([saving, closing.pdf.loadingTask.destroy()]);
  }

  reflect() {
    const toggle = byId('compare-toggle');
    toggle.hidden = !this.candidates?.length;
    toggle.disabled = Boolean(this.busy);
    pressed('compare-toggle', Boolean(this.reference));
    pressed('compare-link', this.settings?.linked ?? false);
    this.documents.value = this.reference?.id ?? '';
    const disabled = Boolean(this.busy || !this.reference);
    this.documents.disabled = Boolean(this.busy || this.candidates?.length < 2);
    for (const id of ['compare-link', 'compare-point', 'compare-points-toggle']) byId(id).disabled = disabled;
  }

  positionChanged(book, location, scrolled) {
    if (book !== this.reference) return;
    if (document.activeElement !== this.field) this.field.value = location.page;
    this.progress.value = location.page;
    book.page = location.page;
    this.actions.saveSoon(book, location);
    if (scrolled) this.syncFrom(book, location);
  }

  syncFrom(book, location) {
    if (!this.settings?.linked || !this.reference || !this.primary) return;
    const primary = book === this.primary;
    if (!primary && book !== this.reference) return;
    const target = primary ? this.reference : this.primary;
    const position = matchingPosition(location, primary ? 'primary' : 'reference',
      this.settings.anchors, target.pdf.numPages);
    target.navigation++;
    target.view.move(position);
  }

  async navigate(page, { mark, offset = 0, synchronize = true } = {}) {
    const book = this.reference;
    if (!book || !Number.isSafeInteger(page) || page < 1 || page > book.pdf.numPages) {
      if (book) this.field.value = book.page;
      return;
    }
    const request = ++book.navigation;
    try {
      const pdfPage = await book.pdf.getPage(page);
      if (book !== this.reference || request !== book.navigation) return;
      this.actions.clearSelection();
      book.located = mark?.id;
      book.view.move({ page, offset }, pdfPage, mark?.rects[0]);
      book.view.paintMarks();
      if (synchronize) this.syncFrom(book, book.view.position());
      await this.actions.flush(book);
    } catch (error) {
      if (book === this.reference) this.actions.notice('无法跳转。' + error.message);
    }
  }

  currentPages() {
    return { primary: this.primary.view.position().page, reference: this.reference.view.position().page };
  }

  async toggleLink() {
    const reference = this.reference;
    const linked = !this.settings.linked;
    if (linked && !this.settings.anchors.length) await this.changePoint(this.currentPages());
    if (reference !== this.reference) return;
    const settings = await this.api.studyCompare(this.study.id, this.primary.id, reference.id, linked);
    if (reference !== this.reference) return;
    this.settings = settings;
    if (linked) this.syncFrom(this.primary, this.primary.view.position());
  }

  async changePoint(point, remove = false) {
    const reference = this.reference;
    const settings = await this.api.studyAlignment(this.study.id, this.primary.id, reference.id, point, remove);
    if (reference !== this.reference) return;
    this.settings = settings;
    this.renderPoints();
    const button = this.points.querySelector('.point-location') ?? byId('compare-points-toggle');
    if (remove) button.focus();
  }

  showPoints(visible) {
    this.points.hidden = !visible;
    byId('compare-points-toggle').setAttribute('aria-expanded', String(visible));
  }

  renderPoints() {
    const { anchors } = this.settings;
    byId('compare-point-count').textContent = anchors.length;
    this.points.replaceChildren();
    if (!anchors.length) this.points.append(node('p', '', '翻到两份文档的对应页，再点「对齐当前页」。'));
    for (const point of anchors) {
      const row = node('div', 'compare-point-row');
      const title = '第 ' + point.primary + ' 页 ↔ 第 ' + point.reference + ' 页';
      const jump = node('button', 'point-location', title);
      jump.type = 'button';
      jump.addEventListener('click', () => {
        void this.edit(async () => {
          await this.actions.primaryPage(point.primary, { synchronize: false });
          await this.navigate(point.reference, { synchronize: false });
          this.showPoints(false);
          byId('compare-points-toggle').focus();
        });
      });
      const remove = iconButton('x', '移除对齐点 ' + title, () => { void this.edit(() => this.changePoint(point, true)); });
      row.append(jump, remove);
      this.points.append(row);
    }
  }
}
