import { GlobalWorkerOptions, getDocument, TextLayer } from './pdfjs/pdf.mjs';

GlobalWorkerOptions.workerSrc = './pdfjs/pdf.worker.mjs';
try {
  const start = performance.now();
  const pdf = await getDocument({
    url: './probe.pdf',
    standardFontDataUrl: new URL('./pdfjs/standard_fonts/', import.meta.url).href,
    isEvalSupported: false,
  }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const canvas = document.querySelector('canvas');
  const text = document.querySelector('.textLayer');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await Promise.all([
    page.render({ canvas, viewport }).promise,
    new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport }).render(),
  ]);
  const span = [...text.querySelectorAll('span')].find((item) => item.textContent.startsWith('An exact quotation'));
  const range = document.createRange();
  range.selectNodeContents(span);
  window.getSelection().addRange(range);
  const selected = window.getSelection().toString();
  const box = range.getBoundingClientRect();
  const container = text.getBoundingClientRect();
  const point = viewport.convertToPdfPoint(box.left - container.left, box.top - container.top);
  const firstPageMs = Math.round(performance.now() - start);
  const lastStart = performance.now();
  const last = await pdf.getPage(pdf.numPages);
  const content = await last.getTextContent();
  const lastTextMs = Math.round(performance.now() - lastStart);
  const ok = pdf.numPages === 500 && canvas.width > 0 && box.width > 100 &&
    selected.includes('return to the evidence') && point.every(Number.isFinite) &&
    content.items.some((item) => item.str === 'Archive page 500');
  window.chrome.webview.postMessage({ ok, pages: pdf.numPages, firstPageMs, lastTextMs, selectionWidth: box.width, point });
  await pdf.destroy();
} catch (error) {
  window.chrome.webview.postMessage({ ok: false, error: error.message });
}
