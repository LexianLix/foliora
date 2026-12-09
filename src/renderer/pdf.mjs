import { GlobalWorkerOptions, getDocument, PDFDataRangeTransport, TextLayer } from './pdfjs/pdf.mjs';
import { captureRect } from './shared/geometry.mjs';

const chunkSize = 256 * 1024;
const assets = new URL('./pdfjs/', import.meta.url);
GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', assets).href;

class LibraryTransport extends PDFDataRangeTransport {
  constructor(book, bytes, onError) {
    super(book.size, bytes, book.size === bytes.length);
    this.id = book.id;
    this.onError = onError;
    this.stopped = false;
  }

  async requestDataRange(begin, end) {
    try {
      const bytes = new Uint8Array(end - begin);
      for (let offset = begin; offset < end && !this.stopped; offset += chunkSize) {
        const chunk = await window.foliora.read(this.id, offset, Math.min(end, offset + chunkSize));
        bytes.set(chunk, offset - begin);
      }
      if (!this.stopped) this.onDataRange(begin, bytes);
    } catch (error) {
      if (!this.stopped) this.onError(error);
    }
  }

  abort() {
    this.stopped = true;
  }
}

export async function openPdf(book) {
  const bytes = await window.foliora.read(book.id, 0, Math.min(book.size, chunkSize));
  let rangeError;
  const range = new LibraryTransport(book, bytes, (error) => {
    rangeError = error;
    void task.destroy();
  });
  const task = getDocument({
    range,
    rangeChunkSize: chunkSize,
    disableAutoFetch: true,
    disableStream: true,
    isEvalSupported: false,
    enableXfa: false,
    cMapPacked: true,
    cMapUrl: new URL('cmaps/', assets).href,
    standardFontDataUrl: new URL('standard_fonts/', assets).href,
    wasmUrl: new URL('wasm/', assets).href,
    iccUrl: new URL('iccs/', assets).href,
  });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    throw rangeError ?? error;
  }
}

function paintCanvas(page, viewport, pixelBudget) {
  const canvas = document.createElement('canvas');
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2, 16384 / viewport.width,
    16384 / viewport.height, Math.sqrt(pixelBudget / (viewport.width * viewport.height)));
  canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
  canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
  canvas.setAttribute('aria-hidden', 'true');
  const paint = page.render({
    canvas, viewport,
    transform: [canvas.width / viewport.width, 0, 0, canvas.height / viewport.height, 0, 0],
  });
  return { canvas, paint };
}

function releaseCanvas(canvas, paint, ready) {
  paint.cancel();
  const release = () => { canvas.width = canvas.height = 0; };
  void ready.then(release, release);
}

export function createPaper(page, scale) {
  const viewport = page.getViewport({ scale });
  const paper = document.createElement('div');
  paper.className = 'pdf-page';
  paper.style.width = viewport.width + 'px';
  paper.style.height = viewport.height + 'px';
  paper.style.setProperty('--total-scale-factor', String(scale * page.userUnit));
  paper.style.setProperty('--scale-round-x', '1px');
  paper.style.setProperty('--scale-round-y', '1px');

  // Each visible or prefetched page has its own bounded raster.
  const { canvas, paint } = paintCanvas(page, viewport, 10e6);

  const marks = document.createElement('div');
  marks.className = 'mark-layer';
  marks.setAttribute('aria-hidden', 'true');
  const text = document.createElement('div');
  text.className = 'textLayer';
  paper.append(canvas, marks, text);
  const textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport });
  const ready = Promise.all([paint.promise, textLayer.render()]);
  return {
    paper, text, marks, viewport, ready,
    cancel() {
      textLayer.cancel();
      releaseCanvas(canvas, paint, ready);
    },
  };
}

export function createThumbnail(page) {
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(104 / width, 107 / height) });
  const { canvas, paint } = paintCanvas(page, viewport, 50000);
  canvas.style.width = viewport.width + 'px';
  canvas.style.height = viewport.height + 'px';
  return { canvas, ready: paint.promise, cancel: () => releaseCanvas(canvas, paint, paint.promise) };
}

export function selectedPassage(rendering, selection) {
  if (!rendering || !selection?.rangeCount || selection.isCollapsed) return null;
  const { paper, text, viewport } = rendering;
  const range = selection.getRangeAt(0);
  if (!text.contains(range.startContainer) || !text.contains(range.endContainer)) return null;
  const quote = selection.toString().trim();
  if (!quote) return null;
  const bounds = paper.getBoundingClientRect();
  const rects = [];
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const local = document.createRange();
    local.setStart(node, node === range.startContainer ? range.startOffset : 0);
    local.setEnd(node, node === range.endContainer ? range.endOffset : node.length);
    for (const rect of local.getClientRects()) {
      const anchor = captureRect(viewport, bounds, rect);
      if (anchor) rects.push(anchor);
    }
  }
  return rects.length ? { quote, rects, box: range.getBoundingClientRect() } : null;
}
