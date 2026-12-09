import { openPdf, selectedPassage } from './pdf.mjs';
import { ReadingView } from './reading-view.mjs';
import { ThumbnailStrip } from './thumbnails.mjs';
import { LibraryView } from './library-view.mjs';
import { StudyView } from './study-view.mjs';
import { CompareView } from './compare-view.mjs';
import { byId, icon, iconButton, node, pressed } from './dom.mjs';
import { colors } from './shared/colors.mjs';
import { projectRect } from './shared/geometry.mjs';

const api = window.foliora;
const paperScroll = byId('paper-scroll');
const selectionBar = byId('selection-bar');
const separator = byId('study-split');
const reader = byId('reader');
const readerPanel = reader.querySelector('.reader-panel');
const readerToolbar = byId('reader-toolbar');
const wideStudyToolbar = matchMedia('(min-width: 930px)');
const tabs = new Map();
let books = [];
let folders = [];
let studies = [];
let activeStudy;
let current;
let importing = false;
let libraryRequested = false;
let mode = 'continuous';
let librarySidebarOpen = true;
let readerSidebarOpen = false;
let rightOpen = true;
let studyRightOpen = false;
let focused = false;
let drawer = 'outline';
let thumbnails;
let selection;
let pointerDown = false;
let hand = false;
let paperDrag;
let noticeTimer;
let lastSplit = 'map-left';

function clearSelection() {
  window.getSelection()?.removeAllRanges();
  selection = undefined;
  selectionBar.hidden = true;
}

function notice(text) {
  const status = byId('notice');
  status.textContent = text;
  status.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { status.hidden = true; }, 3800);
}

function status(text) {
  const element = byId('reading-status');
  element.textContent = text;
  element.hidden = !text;
}

function rightVisible() {
  return !focused && (activeStudy ? studyRightOpen : rightOpen);
}

function refreshLayout() {
  const reading = Boolean(current);
  const leftOpen = reading ? readerSidebarOpen : librarySidebarOpen;
  const studying = reading && Boolean(activeStudy) && !focused;
  const layout = activeStudy?.split_layout;
  const showMap = studying && layout !== 'document-only';
  const showDocument = !studying || layout !== 'map-only';
  const split = showMap && showDocument;
  const vertical = layout === 'map-top' || layout === 'map-bottom';
  const documentWasHidden = readerPanel.hidden;
  if (!showDocument && !documentWasHidden) {
    current?.view?.park();
    comparison.reference?.view.park();
  }
  byId('workspace').classList.toggle('reading', reading);
  byId('left-panel').hidden = !leftOpen || focused;
  byId('right-panel').hidden = !rightVisible();
  reader.classList.toggle('study-open', split);
  byId('study-reader-tools').closest('header').classList.toggle('studying', studying);
  reader.dataset.layout = layout ?? '';
  readerPanel.hidden = !showDocument;
  byId('study-pane').hidden = !showMap;
  separator.hidden = !split;
  separator.setAttribute('aria-orientation', vertical ? 'horizontal' : 'vertical');
  byId('tabbar').hidden = !tabs.size || focused;
  const titleToolbar = studying && wideStudyToolbar.matches;
  const destination = titleToolbar ? byId('study-reader-tools') : readerPanel;
  if (readerToolbar.parentElement !== destination) {
    if (titleToolbar) destination.append(readerToolbar);
    else destination.insertBefore(readerToolbar, byId('compare-controls'));
  }
  readerToolbar.hidden = focused || !showDocument;
  byId('wordmark').hidden = reading;
  byId('reader-title').hidden = !reading;
  byId('reading-route').hidden = !reading || focused || studying;
  byId('study-routes').hidden = !studying;
  if (studying) byId('study-layout').value = layout;
  pressed('study-document', showDocument);
  pressed('study-map-route', showMap);
  byId('add-excerpt').hidden = !activeStudy || !showDocument || focused;
  byId('exit-focus').hidden = !focused;
  pressed('left-toggle', leftOpen && !focused);
  pressed('right-toggle', rightVisible());
  pressed('focus-mode', focused);
  if (showDocument && documentWasHidden) {
    current?.view?.resize();
    comparison.reference?.view.resize();
  }
  if (drawer === 'thumbnails') refreshDrawer();
}

function setImporting(value) {
  importing = value;
  document.querySelectorAll('.import-trigger').forEach((button) => { button.disabled = value; });
  if (!value && libraryRequested) {
    libraryRequested = false;
    if (current) void showLibrary();
  }
}

function renderLibrary() {
  libraryView.update({ books, folders, studies, document: current?.id, study: activeStudy?.id });
}

async function reloadLibrary() {
  [books, folders, studies] = await Promise.all([api.list(), api.listFolders(), api.listStudies()]);
  renderLibrary();
}

function applyStudy(study) {
  if (study?.id !== activeStudy?.id) lastSplit = 'map-left';
  activeStudy = study;
  if (study) {
    setSplit(study.split_ratio);
    if (!study.split_layout.endsWith('-only')) lastSplit = study.split_layout;
  }
  comparison.setContext(study, current);
  studyView.setStudy(study);
  current?.view?.paintMarks();
  comparison.reference?.view.paintMarks();
}

async function openStudy(id) {
  if (importing) return;
  try {
    const study = typeof id === 'string' ? await api.openStudy(id) : id;
    const book = study.documents.find(({ id: document }) => document === study.active_document_id) ?? study.documents[0];
    if (!book) throw new Error('此学习集没有可阅读的文档。');
    await activate(book, undefined, study);
  } catch (error) {
    notice(error.message);
  }
}

async function jumpToExcerpt(excerpt) {
  const study = activeStudy;
  const book = study?.documents.find(({ id }) => id === excerpt.document_id);
  if (!book) return;
  if (study.split_layout === 'map-only') changeLayout(lastSplit);
  if (book.id === comparison.reference?.id) {
    await comparison.navigate(excerpt.page, { mark: excerpt });
    return;
  }
  if (book.id !== current?.id && !await activate(book, undefined, study)) return;
  if (activeStudy?.id === study.id && current?.id === book.id) await goTo(excerpt.page, { mark: excerpt });
}

function renderTabs() {
  const strip = byId('tabs');
  strip.replaceChildren();
  for (const book of activeStudy?.documents ?? tabs.values()) {
    const tab = node('div', 'tab');
    const label = node('button', 'tab-name');
    label.title = book.title;
    if (book.id === current?.id) {
      tab.classList.add('active');
      label.setAttribute('aria-current', 'page');
    }
    label.append(icon('file-text'), node('span', '', book.title));
    label.addEventListener('click', () => { void activate(book); });
    tab.append(label);
    if (!activeStudy) tab.append(iconButton('x', '关闭 ' + book.title, () => { void closeTab(book.id); }));
    strip.append(tab);
  }
  refreshLayout();
}

async function releaseReader() {
  const closing = current;
  const saving = closing?.view && flushPosition(closing);
  thumbnails?.dispose();
  thumbnails = undefined;
  closing?.view?.dispose();
  clearSelection();
  current = undefined;
  comparison.setContext(undefined, undefined);
  await Promise.all([comparison.releaseReference(), saving, closing?.pdf.loadingTask.destroy()]);
}

async function showLibrary() {
  if (importing) {
    libraryRequested = true;
    return;
  }
  setImporting(true);
  try {
    await releaseReader();
    applyStudy(undefined);
    focused = false;
    byId('library-home').hidden = false;
    byId('reader').hidden = true;
    renderTabs();
    await reloadLibrary();
  } catch (error) {
    notice(error.message);
  } finally {
    setImporting(false);
  }
}

async function closeTab(id) {
  if (importing) return;
  if (activeStudy) { await showLibrary(); return; }
  tabs.delete(id);
  if (current?.id === id) {
    const next = [...tabs.values()].at(-1);
    if (next) await activate(next);
    else await showLibrary();
  } else {
    renderTabs();
  }
}

async function activate(book, source, study = activeStudy) {
  if (importing) return false;
  if (book && current?.id === book.id && activeStudy?.id === study?.id) return true;
  setImporting(true);
  let opened;
  let staged;
  try {
    if (source) {
      notice('正在导入 PDF…');
      book = await source();
      clearTimeout(noticeTimer);
      byId('notice').hidden = true;
      if (!book) return false;
      if (!book.page_count) staged = book.id;
      if (current?.id === book.id) return true;
    }
    opened = await openPdf(book);
    const retained = tabs.get(book.id) ?? books.find(({ id }) => id === book.id) ?? book;
    const sameFile = current?.id === book.id ? current.view?.position()
      : comparison.reference?.id === book.id ? comparison.reference.view.position() : undefined;
    const page = Math.max(1, Math.min(sameFile?.page ?? retained.last_page, opened.numPages));
    const [firstPage, entryPage] = await Promise.all([opened.getPage(1), opened.getPage(page)]);
    book = await api.commit(book.id, opened.numPages);
    const highlights = await api.highlights(book.id);
    if (study) {
      if (!study.documents.some(({ id }) => id === book.id)) study = await api.studyAddDocument(study.id, book.id);
      await api.studyActiveDocument(study.id, book.id);
      study = { ...study, active_document_id: book.id };
    }
    await releaseReader();
    const tab = { ...book, history: retained.history ?? { back: [], forward: [] } };
    const active = {
      id: book.id, page, tab, pdf: opened, highlights, located: null, navigation: 0,
    };
    current = active;
    applyStudy(study);
    opened = undefined;
    tabs.set(book.id, tab);
    byId('library-home').hidden = true;
    byId('reader').hidden = false;
    byId('reader-title').textContent = study?.title ?? book.title;
    byId('reader-title').title = study?.title ?? book.title;
    byId('page-total').textContent = '/ ' + book.page_count;
    byId('progress').max = book.page_count;
    renderTabs();
    active.view = new ReadingView(paperScroll, active.pdf, firstPage, {
      position: (location, scrolled) => readingPositionChanged(active, location, scrolled),
      status,
      paintMarks: (number, output) => drawHighlights(active, number, output),
    }, mode === 'single' ? page : null);
    active.view.move({ page, offset: sameFile?.offset ?? retained.last_offset ?? 0 }, entryPage);
    refreshHistory();
    await flushPosition(active, true);
    await reloadLibrary();
    refreshDrawer();
    await comparison.restore();
    return true;
  } catch (error) {
    if (opened) await opened.loadingTask.destroy().catch(() => {});
    if (staged) await api.discard(staged).catch(() => {});
    const message = error.name === 'PasswordException'
      ? '此 PDF 有密码保护。请先使用其他阅读器解锁并另存。'
      : '无法打开 PDF。' + error.message;
    notice(message);
    return false;
  } finally {
    setImporting(false);
  }
}

function drawHighlights(book, page, { marks, viewport }) {
  marks.replaceChildren();
  const excerpts = activeStudy?.nodes.filter(({ document_id }) => document_id === book.id) ?? [];
  for (const item of [...book.highlights, ...excerpts]) {
    if (item.page !== page) continue;
    for (const rect of item.rects) {
      const [left, top, right, bottom] = projectRect(viewport, rect);
      const marker = node('div', 'mark');
      marker.dataset.highlight = item.id;
      if (item.id === book.located) marker.classList.add('located');
      Object.assign(marker.style, {
        left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px',
        backgroundColor: colors[item.color].ink,
      });
      marks.append(marker);
    }
  }
}

function readingPositionChanged(book, location, scrolled) {
  if (current !== book) return;
  const { page } = location;
  if (page !== book.reportedPage) {
    if (!book.reportedPage || document.activeElement !== byId('page-number')) byId('page-number').value = page;
    byId('progress').value = page;
    thumbnails?.highlight(page);
    book.reportedPage = page;
  }
  book.page = page;
  if (book.view) {
    const zoom = book.view.zoom === null ? '适宽' : Math.round(book.view.scale() * 100) + '%';
    if (byId('zoom-fit').textContent !== zoom) byId('zoom-fit').textContent = zoom;
  }
  saveSoon(book, location);
  if (scrolled) comparison.syncFrom(book, location);
}

function saveSoon(book, { page, offset }) {
  if (page !== book.saved?.page || Math.abs(offset - book.saved?.offset) > 0.0001) {
    book.saveTimer ??= setTimeout(() => { void flushPosition(book); }, 160);
  }
}

function flushPosition(book, force = false) {
  clearTimeout(book.saveTimer);
  book.saveTimer = undefined;
  const { page, offset: fraction } = book.view.position();
  const offset = Math.round(fraction * 10000) / 10000;
  if (!force && book.saved?.page === page && book.saved.offset === offset) return book.saving;
  const saved = { page, offset };
  book.saved = saved;
  const fields = { last_page: page, last_offset: offset };
  Object.assign(book.tab, fields);
  const entry = books.find(({ id }) => id === book.id);
  if (entry) Object.assign(entry, fields);
  book.saving = api.progress(book.id, page, offset).catch((error) => {
    if (book.saved === saved) book.saved = undefined;
    notice('无法保存阅读位置。' + error.message);
  });
  return book.saving;
}

function refreshHistory() {
  byId('prev').disabled = !current?.tab.history.back.length;
  byId('next').disabled = !current?.tab.history.forward.length;
}

async function goTo(page, { mark, offset = 0, direction, synchronize = true } = {}) {
  if (!current?.view || !Number.isSafeInteger(page) || page < 1 || page > current.tab.page_count) {
    if (current) byId('page-number').value = current.page;
    return;
  }
  const book = current;
  const navigation = ++book.navigation;
  const origin = book.view.position();
  try {
    const pdfPage = await book.pdf.getPage(page);
    if (current !== book || book.navigation !== navigation) return;
    clearSelection();
    book.located = mark?.id ?? null;
    book.view.move({ page, offset }, pdfPage, mark?.rects[0]);
    const destination = book.view.position();
    const { back, forward } = book.tab.history;
    if (direction === 'back') {
      back.pop();
      forward.push(origin);
    } else if (direction === 'forward') {
      forward.pop();
      back.push(origin);
    } else if (origin.page !== destination.page || Math.abs(origin.offset - destination.offset) > 0.01) {
      back.push(origin);
      if (back.length > 100) back.shift();
      forward.length = 0;
    }
    book.view.paintMarks();
    refreshHistory();
    if (synchronize) comparison.syncFrom(book, destination);
    await flushPosition(book);
    if (current === book && drawer === 'highlights') {
      for (const row of byId('drawer-content').querySelectorAll('.highlight-row')) {
        row.classList.toggle('selected', row.dataset.highlight === book.located);
      }
    }
  } catch (error) {
    if (current === book) notice('无法跳转。' + error.message);
  }
}

function travel(direction) {
  const destination = current?.tab.history[direction].at(-1);
  if (destination) void goTo(destination.page, { offset: destination.offset, direction });
}

function selectDrawer(mode) {
  drawer = mode;
  pressed('show-outline', drawer === 'outline');
  pressed('show-thumbnails', drawer === 'thumbnails');
  pressed('show-highlights', drawer === 'highlights');
  refreshDrawer();
}

function refreshDrawer() {
  if (!current) return;
  const center = byId('drawer-content');
  const book = current;
  byId('annotation-count').textContent = book.highlights.length ? '(' + book.highlights.length + ')' : '';
  if (drawer === 'thumbnails' && rightVisible() && book.view) {
    thumbnails ??= new ThumbnailStrip(center, book.pdf, book.page, (page) => { void goTo(page); });
    return;
  }
  thumbnails?.dispose();
  thumbnails = undefined;
  center.replaceChildren();
  center.scrollTop = 0;
  if (drawer === 'thumbnails') return;
  if (drawer === 'outline') {
    if (!book.outline) {
      center.append(node('p', '', '正在读取目录…'));
      if (!book.outlineTask) {
        book.outlineTask = book.pdf.getOutline().catch(() => null).then((outline) => {
          book.outline = outline ?? [];
          if (book === current && drawer === 'outline') refreshDrawer();
        });
      }
    } else if (book.outline.length) {
      appendOutline(center, book, book.outline);
    } else {
      center.append(node('p', '', '此 PDF 没有内置目录。'));
    }
    return;
  }

  if (!book.highlights.length) center.append(node('p', '', '划选正文后选取颜色，批注会显示在这里。'));
  for (const item of book.highlights) {
    const row = node('div', 'highlight-row' + (item.id === book.located ? ' selected' : ''));
    row.dataset.highlight = item.id;
    const jump = node('button', 'jump');
    const dot = node('span', 'swatch');
    dot.style.backgroundColor = colors[item.color].swatch;
    const quote = node('span', 'quote', item.quote);
    const meta = node('span', null);
    meta.append(quote, node('small', 'reference', '第 ' + item.page + ' 页'));
    jump.title = item.quote;
    jump.append(dot, meta);
    jump.addEventListener('click', () => { void goTo(item.page, { mark: item }); });
    row.append(jump, iconButton('trash-2', '删除高亮', () => { void deleteHighlight(item.id); }));
    row.lastElementChild.classList.add('delete');
    center.append(row);
  }
}

function appendOutline(center, book, items, depth = 0) {
  if (depth > 30) return;
  for (const item of items) {
    const button = node('button', 'outline-row', item.title);
    button.style.paddingLeft = 8 + Math.min(depth, 10) * 11 + 'px';
    button.disabled = !item.dest;
    button.addEventListener('click', async () => {
      try {
        const destination = typeof item.dest === 'string' ? await book.pdf.getDestination(item.dest) : item.dest;
        if (!destination || current !== book) return;
        const [ref] = destination;
        const index = typeof ref === 'number' ? ref : await book.pdf.getPageIndex(ref);
        if (current === book) await goTo(index + 1);
      } catch {
        notice('无法定位此目录条目。');
      }
    });
    center.append(button);
    appendOutline(center, book, item.items ?? [], depth + 1);
  }
}

async function deleteHighlight(id) {
  const book = current;
  try {
    await api.deleteHighlight(book.id, id);
    book.highlights = book.highlights.filter((item) => item.id !== id);
    if (book === current) {
      book.view.paintMarks();
      refreshDrawer();
    }
    notice('已删除高亮');
  } catch (error) {
    notice('删除失败。' + error.message);
  }
}

function updateSelection() {
  if (pointerDown) return;
  const browserSelection = window.getSelection();
  let book = current;
  let slot = book?.view?.selectedPage(browserSelection);
  if (!slot) {
    book = comparison.reference;
    slot = book?.view?.selectedPage(browserSelection);
  }
  const passage = slot && selectedPassage(slot.output, browserSelection);
  const viewport = book?.view?.scroller.getBoundingClientRect();
  if (passage && (!viewport.height || passage.box.bottom < viewport.top || passage.box.top > viewport.bottom)) {
    selectionBar.hidden = true;
    selection = undefined;
    return;
  }
  selectionBar.hidden = !passage;
  if (!passage) {
    selection = undefined;
    return;
  }
  selection = { ...passage, book, page: slot.page };
  const { box } = passage;
  selectionBar.toggleAttribute('data-compact', viewport.width < 280);
  const { width, height } = selectionBar.getBoundingClientRect();
  const anchor = (box.left + box.right) / 2;
  const fitsPane = width + 12 <= viewport.width;
  const minLeft = fitsPane ? viewport.left + 6 : 8;
  const maxLeft = fitsPane ? viewport.right - width - 6 : innerWidth - width - 8;
  const left = Math.max(minLeft, Math.min(maxLeft, anchor - width / 2));
  const above = box.top - viewport.top >= height + 10;
  const top = above ? box.top - height - 7 : Math.min(viewport.bottom - height - 6, box.bottom + 7);
  selectionBar.dataset.placement = above ? 'above' : 'below';
  selectionBar.style.setProperty('--selection-anchor', Math.max(12, Math.min(width - 12, anchor - left)) + 'px');
  selectionBar.style.left = left + 'px';
  selectionBar.style.top = Math.max(viewport.top + 5, top) + 'px';
}

async function saveHighlight(color) {
  if (!selection) return;
  const { book, page, quote, rects } = selection;
  selectionBar.hidden = true;
  selection = undefined;
  try {
    const result = await api.addHighlight(book.id, { page, color, quote, rects });
    book.highlights.push(result);
    book.highlights.sort((a, b) => a.page - b.page || a.created_at.localeCompare(b.created_at));
    if (book === current || book === comparison.reference) {
      clearSelection();
      book.view.paintMarks(page);
      if (book === current) selectDrawer('highlights');
    }
    notice('高亮已保存');
  } catch (error) {
    notice('保存失败。' + error.message);
    updateSelection();
  }
}

function zoom(factor) {
  const view = current?.view;
  if (!view) return;
  clearSelection();
  view.setZoom(factor === undefined ? null : Math.max(0.05, Math.min(3.5, view.scale() * factor)));
}

function toggleFocus() {
  focused = !focused;
  refreshLayout();
  (focused ? byId('exit-focus') : byId('focus-mode')).focus({ preventScroll: true });
}

function setSplit(ratio) {
  activeStudy.split_ratio = ratio;
  byId('reader').style.setProperty('--study-share', ratio * 100 + '%');
  separator.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
}

function changeLayout(layout) {
  if (!activeStudy || activeStudy.split_layout === layout) return;
  clearSelection();
  activeStudy.split_layout = layout;
  if (!layout.endsWith('-only')) lastSplit = layout;
  refreshLayout();
  void api.studyLayout(activeStudy.id, layout).catch((error) => notice(error.message));
}

function moveSplit(ratio) {
  setSplit(Math.max(0.28, Math.min(0.72, Math.round(ratio * 1000) / 1000)));
}

function saveSplit() {
  if (activeStudy) void api.studySplit(activeStudy.id, activeStudy.split_ratio).catch((error) => notice(error.message));
}

function setPaperTool(grab) {
  hand = grab;
  clearSelection();
  pressed('tool-hand', grab);
  pressed('tool-text', !grab);
  paperScroll.classList.toggle('hand-tool', grab);
  comparison.scroller.classList.toggle('hand-tool', grab);
}

const libraryView = new LibraryView(api, {
  notice,
  library: () => { if (current) void showLibrary(); },
  document: (book) => activate(book, undefined, null),
  openStudy,
  study: openStudy,
  refresh: reloadLibrary,
});
const studyView = new StudyView(api, {
  notice,
  apply: applyStudy,
  jump: (excerpt) => { void jumpToExcerpt(excerpt); },
});
const comparison = new CompareView(api, {
  notice, clearSelection, flush: flushPosition, saveSoon, paintMarks: drawHighlights, primaryPage: goTo,
  retained: (book) => tabs.get(book.id) ?? books.find(({ id }) => id === book.id) ?? { ...book },
});

for (const element of document.querySelectorAll('[data-icon]')) element.append(icon(element.dataset.icon));
for (const [key, color] of Object.entries(colors)) {
  const button = node('button');
  button.type = 'button';
  button.title = color.label + '高亮';
  button.setAttribute('aria-label', button.title);
  const swatch = node('span', 'swatch');
  swatch.style.backgroundColor = color.swatch;
  button.append(swatch);
  button.addEventListener('click', () => { void saveHighlight(key); });
  byId('color-buttons').append(button);
}

document.querySelectorAll('.import-trigger').forEach((button) => {
  button.addEventListener('click', () => { void activate(undefined, () => api.open()); });
});
byId('home').addEventListener('click', () => { void showLibrary(); });
byId('tool-hand').addEventListener('click', () => setPaperTool(true));
byId('tool-text').addEventListener('click', () => setPaperTool(false));
byId('left-toggle').addEventListener('click', () => {
  if (focused) focused = false;
  else if (current) readerSidebarOpen = !readerSidebarOpen;
  else librarySidebarOpen = !librarySidebarOpen;
  refreshLayout();
});
byId('right-toggle').addEventListener('click', () => {
  if (activeStudy) studyRightOpen = !studyRightOpen;
  else rightOpen = !rightOpen;
  refreshLayout();
});
byId('focus-mode').addEventListener('click', toggleFocus);
byId('exit-focus').addEventListener('click', toggleFocus);
wideStudyToolbar.addEventListener('change', refreshLayout);
byId('study-layout').addEventListener('change', (event) => changeLayout(event.target.value));
byId('study-document').addEventListener('click', () => {
  const layout = activeStudy.split_layout;
  if (layout !== 'document-only') changeLayout(layout === 'map-only' ? lastSplit : 'map-only');
});
byId('study-map-route').addEventListener('click', () => {
  const layout = activeStudy.split_layout;
  if (layout !== 'map-only') changeLayout(layout === 'document-only' ? lastSplit : 'document-only');
});
byId('show-highlights').addEventListener('click', () => selectDrawer('highlights'));
byId('show-outline').addEventListener('click', () => selectDrawer('outline'));
byId('show-thumbnails').addEventListener('click', () => selectDrawer('thumbnails'));
byId('reading-mode').addEventListener('change', (event) => {
  mode = event.target.value;
  clearSelection();
  current?.view?.setMode(mode);
});
byId('zoom-in').addEventListener('click', () => zoom(1.16));
byId('zoom-out').addEventListener('click', () => zoom(1 / 1.16));
byId('zoom-fit').addEventListener('click', () => zoom());
byId('prev').addEventListener('click', () => travel('back'));
byId('next').addEventListener('click', () => travel('forward'));
byId('progress').addEventListener('change', (event) => { void goTo(Number(event.target.value)); });
byId('page-number').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    void goTo(Number(event.target.value));
    paperScroll.focus();
  }
});
byId('page-number').addEventListener('blur', (event) => {
  if (current) event.target.value = current.page;
});
byId('add-excerpt').addEventListener('click', () => {
  if (!selection || !activeStudy) return;
  const { book, page, quote, rects } = selection;
  clearSelection();
  void studyView.addExcerpt({ document_id: book.id, page, quote, rects, color: 'yellow' });
});
separator.addEventListener('pointerdown', (event) => {
  if (event.button === 0 && activeStudy) separator.setPointerCapture(event.pointerId);
});
separator.addEventListener('pointermove', (event) => {
  if (!activeStudy || !separator.hasPointerCapture(event.pointerId)) return;
  const box = reader.getBoundingClientRect();
  const vertical = separator.getAttribute('aria-orientation') === 'horizontal';
  const fraction = vertical ? (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width;
  moveSplit(['map-right', 'map-bottom'].includes(activeStudy.split_layout) ? 1 - fraction : fraction);
});
separator.addEventListener('lostpointercapture', saveSplit);
separator.addEventListener('keydown', (event) => {
  const keys = separator.getAttribute('aria-orientation') === 'horizontal' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
  if (!activeStudy || !keys.includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  const increment = ['map-right', 'map-bottom'].includes(activeStudy.split_layout) ? -0.02 : 0.02;
  moveSplit(activeStudy.split_ratio + (event.key === keys[0] ? -increment : increment));
  saveSplit();
});
selectionBar.addEventListener('pointerdown', (event) => event.preventDefault());
for (const scroller of [paperScroll, comparison.scroller]) {
  scroller.addEventListener('pointerdown', (event) => {
    pointerDown = true;
    selectionBar.hidden = true;
    if (!hand || event.button !== 0) return;
    event.preventDefault();
    paperDrag = { x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
    scroller.setPointerCapture(event.pointerId);
    scroller.classList.add('dragging-paper');
  });
  scroller.addEventListener('pointermove', (event) => {
    if (!paperDrag || !scroller.hasPointerCapture(event.pointerId)) return;
    scroller.scrollTop = paperDrag.top + paperDrag.y - event.clientY;
    scroller.scrollLeft = paperDrag.left + paperDrag.x - event.clientX;
  });
  scroller.addEventListener('lostpointercapture', () => {
    paperDrag = undefined;
    scroller.classList.remove('dragging-paper');
  });
  scroller.addEventListener('scroll', updateSelection, { passive: true });
}
document.addEventListener('pointerup', () => { pointerDown = false; requestAnimationFrame(updateSelection); });
document.addEventListener('pointercancel', () => { pointerDown = false; });
document.addEventListener('selectionchange', updateSelection);
document.addEventListener('keydown', (event) => {
  if (byId('title-dialog').open) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
    event.preventDefault();
    void activate(undefined, () => api.open());
  } else if (event.key === 'Escape') {
    if (!selectionBar.hidden) clearSelection();
    else if (focused) toggleFocus();
  } else if (current && event.ctrlKey && event.key.toLowerCase() === 'w') {
    event.preventDefault();
    void closeTab(current.id);
  } else if (current && event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    travel(event.key === 'ArrowLeft' ? 'back' : 'forward');
  } else if (current && !readerPanel.hidden && !event.altKey && !event.ctrlKey && !event.metaKey &&
      !event.target.closest('input, button, select, #map-viewport, #reference-scroll')) {
    if (event.key === 'ArrowLeft') void goTo(current.page - 1);
    if (event.key === 'ArrowRight') void goTo(current.page + 1);
  }
});
document.addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  document.body.classList.add('dragging');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dragging');
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dragging');
  const [file] = event.dataTransfer.files;
  if (file) void activate(undefined, () => api.drop(file));
});
api.flushOnClose(() => Promise.all([
  current?.view && flushPosition(current),
  comparison.reference?.view && flushPosition(comparison.reference),
]));
reloadLibrary().catch((error) => notice(error.message));
