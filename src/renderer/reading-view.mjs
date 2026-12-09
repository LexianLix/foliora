import { createPaper } from './pdf.mjs';
import { ReadingLayout, paperInset, pageRailClearance } from './shared/reading-layout.mjs';
import { projectRect } from './shared/geometry.mjs';

const parallelRenders = 2;

export class ReadingView {
  constructor(scroller, pdf, initialPage, callbacks, singlePage = null) {
    this.scroller = scroller;
    this.pdf = pdf;
    this.callbacks = callbacks;
    this.stage = document.createElement('div');
    this.stage.className = 'page-stage';
    this.slots = new Map();
    this.running = 0;
    this.zoom = null;
    this.singlePage = singlePage;
    this.disposed = false;
    this.frame = 0;
    this.layout = new ReadingLayout(pdf.numPages, initialPage.getViewport({ scale: 1 }), scroller.clientWidth);
    scroller.replaceChildren(this.stage);
    scroller.scrollLeft = 0;
    this.onScroll = () => {
      if (!this.frame) this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        const moved = this.scroller.scrollTop !== this.placedTop;
        this.update(moved);
      });
    };
    scroller.addEventListener('scroll', this.onScroll, { passive: true });
    this.resizeObserver = new ResizeObserver(() => {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => this.resize(), 70);
    });
    this.resizeObserver.observe(scroller);
  }

  position() {
    return this.parked ?? this.layout.position(this.scroller.scrollTop, this.singlePage);
  }

  park() {
    this.parked = this.position();
  }

  scale() {
    return this.layout.size(this.position().page).scale;
  }

  move(location, measurePage, rect) {
    if (this.disposed) return;
    if (measurePage) this.layout.measure(location.page, measurePage.getViewport({ scale: 1 }));
    if (!this.scroller.clientHeight || !this.scroller.clientWidth) {
      this.parked = location;
      return;
    }
    if (this.parked) this.resize();
    if (this.singlePage) this.singlePage = location.page;
    const size = this.layout.size(location.page);
    let markBounds;
    if (rect && measurePage) {
      markBounds = projectRect(measurePage.getViewport({ scale: size.scale }), rect);
      const centerY = (markBounds[1] + markBounds[3]) / 2;
      const visualCenter = Math.max(paperInset, (this.scroller.clientHeight - pageRailClearance) * 0.43);
      location = { ...location, offset: (centerY - visualCenter + paperInset) / size.height };
    }
    this.place(location);
    if (markBounds) {
      const markX = (this.stage.clientWidth - size.width) / 2 + (markBounds[0] + markBounds[2]) / 2;
      const { clientWidth, scrollLeft } = this.scroller;
      if (markX < scrollLeft + paperInset || markX > scrollLeft + clientWidth - paperInset) {
        this.scroller.scrollLeft = markX - clientWidth / 2;
      }
    }
    this.update();
  }

  setMode(mode) {
    const location = this.position();
    this.singlePage = mode === 'single' ? location.page : null;
    if (this.parked) return;
    this.place(location);
    this.update();
  }

  setZoom(zoom) {
    if (zoom === this.zoom) return;
    this.zoom = zoom;
    this.resize(true);
  }

  resize(zoomChanged = false) {
    const { clientWidth, clientHeight } = this.scroller;
    if (this.disposed || !clientWidth || !clientHeight) return;
    const widthChanged = clientWidth !== this.layout.clientWidth;
    if (!this.parked && !zoomChanged && !widthChanged && clientHeight === this.height) return;

    const location = this.position();
    const center = this.stage.clientWidth
      ? (this.scroller.scrollLeft + this.layout.clientWidth / 2) / this.stage.clientWidth : 0.5;
    this.parked = undefined;
    if (zoomChanged || widthChanged) this.layout.resize(clientWidth, this.zoom);
    if (this.singlePage) this.singlePage = location.page;
    this.place(location);
    this.scroller.scrollLeft = this.stage.clientWidth * center - clientWidth / 2;
    this.update();
  }

  place(location) {
    this.height = this.scroller.clientHeight;
    const contentWidth = this.singlePage
      ? Math.max(this.layout.clientWidth, this.layout.size(this.singlePage).width + 2 * paperInset)
      : this.layout.contentWidth;
    this.stage.style.width = contentWidth <= this.layout.clientWidth ? '100%' : Math.ceil(contentWidth) + 'px';
    this.stage.style.height = this.layout.extent(this.height, this.singlePage) + 'px';
    this.scroller.scrollTop = this.layout.scrollTopFor(location, this.singlePage);
    this.placedTop = this.scroller.scrollTop;
  }

  update(scrolled = false) {
    if (this.disposed || this.parked || !this.scroller.clientHeight || !this.scroller.clientWidth) return;
    const location = this.position();
    const pages = this.singlePage ? [this.singlePage]
      : this.layout.window(this.scroller.scrollTop, this.scroller.clientHeight);
    this.activePage = location.page;
    const needed = new Set(pages);
    for (const [page, slot] of this.slots) {
      if (!needed.has(page) || (slot.output && slot.scale !== this.layout.size(page).scale)) this.remove(page);
    }
    for (const page of pages) {
      if (!this.slots.has(page)) {
        const element = document.createElement('div');
        element.className = 'page-slot';
        element.dataset.page = page;
        const next = [...this.stage.children].find((child) => Number(child.dataset.page) > page);
        this.stage.insertBefore(element, next ?? null);
        this.slots.set(page, { page, element });
      }
      this.positionSlot(this.slots.get(page));
    }
    this.placedTop = this.scroller.scrollTop;
    this.callbacks.position(location, scrolled);
    this.reportStatus();
    this.pump();
  }

  positionSlot({ element, page }) {
    const { width, height } = this.layout.size(page);
    element.style.top = (this.singlePage ? paperInset : this.layout.top(page)) + 'px';
    element.style.width = width + 'px';
    element.style.height = height + 'px';
  }

  remove(page) {
    const slot = this.slots.get(page);
    this.slots.delete(page);
    slot.element.remove();
    slot.output?.cancel();
    if (slot.output) slot.pdfPage.cleanup();
  }

  reportStatus() {
    const current = this.slots.get(this.activePage);
    this.callbacks.status(current?.error ? '无法显示此页。' + current.error : '');
  }

  pump() {
    while (this.running < parallelRenders) {
      const pending = [...this.slots.values()]
        .filter((slot) => !slot.started)
        .sort((a, b) => Math.abs(a.page - this.activePage) - Math.abs(b.page - this.activePage))[0];
      if (!pending) return;
      pending.started = true;
      this.running++;
      void this.render(pending);
    }
  }

  async render(slot) {
    const live = () => this.slots.get(slot.page) === slot;
    try {
      const pdfPage = await this.pdf.getPage(slot.page);
      if (!live()) return;
      const location = this.position();
      if (this.layout.measure(slot.page, pdfPage.getViewport({ scale: 1 }))) {
        this.place(location);
        this.update();
        if (!live()) return;
      }

      slot.pdfPage = pdfPage;
      slot.scale = this.layout.size(slot.page).scale;
      const output = createPaper(pdfPage, slot.scale);
      slot.output = output;
      this.callbacks.paintMarks(slot.page, output);
      slot.element.append(output.paper);
      await output.ready;
      if (!live()) return;
      slot.element.dataset.ready = 'true';
      this.reportStatus();
    } catch (error) {
      if (!live()) return;
      slot.error = error.message;
      this.reportStatus();
    } finally {
      this.running--;
      this.pump();
    }
  }

  paintMarks(page) {
    for (const [number, slot] of this.slots) {
      if (slot.output && (page === undefined || page === number)) this.callbacks.paintMarks(number, slot.output);
    }
  }

  selectedPage(selection) {
    const element = selection?.anchorNode;
    const slot = element?.parentElement?.closest('.page-slot');
    const current = this.slots.get(Number(slot?.dataset.page));
    return slot && current?.element === slot && slot.dataset.ready === 'true' ? current : undefined;
  }

  dispose() {
    this.disposed = true;
    this.resizeObserver.disconnect();
    clearTimeout(this.resizeTimer);
    cancelAnimationFrame(this.frame);
    this.scroller.removeEventListener('scroll', this.onScroll);
    for (const page of this.slots.keys()) this.remove(page);
    this.stage.remove();
  }
}
