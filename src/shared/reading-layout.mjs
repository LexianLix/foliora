export const paperInset = 16;
export const paperGap = 16;
export const pageRailClearance = 60;

export function pageScale(size, fitWidth, zoom) {
  return zoom ?? Math.min(1.75, Math.max(0.05, fitWidth / size.width));
}

const fraction = (value) => Math.max(0, Math.min(1, value));

export class ReadingLayout {
  constructor(count, defaultSize, clientWidth, zoom = null) {
    this.count = count;
    this.defaultSize = defaultSize;
    this.measured = new Map();
    this.offsets = new Float64Array(count + 2);
    this.resize(clientWidth, zoom);
  }

  resize(clientWidth, zoom) {
    this.clientWidth = clientWidth;
    this.zoom = zoom;
    this.rebuild();
  }

  size(page) {
    const size = this.measured.get(page) ?? this.defaultSize;
    const scale = pageScale(size, this.clientWidth - 2 * paperInset, this.zoom);
    return { width: size.width * scale, height: size.height * scale, scale };
  }

  measure(page, size) {
    const previous = this.measured.get(page) ?? this.defaultSize;
    if (previous.width === size.width && previous.height === size.height) return false;
    this.measured.set(page, size);
    this.rebuild();
    return true;
  }

  rebuild() {
    let top = paperInset;
    let width = this.clientWidth;
    for (let page = 1; page <= this.count; page++) {
      const size = this.size(page);
      this.offsets[page] = top;
      top += size.height + paperGap;
      width = Math.max(width, size.width + 2 * paperInset);
    }
    this.offsets[this.count + 1] = top;
    this.contentWidth = Math.ceil(width);
  }

  top(page) {
    return this.offsets[page];
  }

  pageAt(y) {
    let low = 1;
    let high = this.count;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.top(middle) - paperGap / 2 <= y) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  position(scrollTop, singlePage) {
    const y = scrollTop + paperInset;
    const page = singlePage ?? this.pageAt(y);
    const top = singlePage ? paperInset : this.top(page);
    return { page, offset: fraction((y - top) / this.size(page).height) };
  }

  scrollTopFor({ page, offset }, singlePage) {
    const top = singlePage ? paperInset : this.top(page);
    return top + this.size(page).height * fraction(offset) - paperInset;
  }

  window(scrollTop, height) {
    const start = this.pageAt(scrollTop + paperInset);
    const end = this.pageAt(scrollTop + Math.max(0, height - pageRailClearance));
    const first = Math.max(1, start - 1);
    const last = Math.min(this.count, end + 1);
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
  }

  extent(clientHeight, singlePage) {
    const last = singlePage ?? this.count;
    const top = singlePage ? paperInset : this.top(last);
    return Math.ceil(top + Math.max(this.size(last).height + pageRailClearance, clientHeight - paperInset));
  }
}
