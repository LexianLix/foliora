import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session } from 'electron';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Library } from './library.mjs';

const origin = 'foliora://workspace';
const home = origin + '/index.html';
const distribution = fileURLToPath(new URL('../../dist/', import.meta.url));
protocol.registerSchemesAsPrivileged([{
  scheme: 'foliora',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true },
}]);

if (process.env.FOLIORA_DATA_DIR) app.setPath('userData', resolve(process.env.FOLIORA_DATA_DIR));
let window;
let library;
let importInProgress = false;
let closeAfterSave;

async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== 'workspace' || request.method !== 'GET') return new Response(null, { status: 403 });
  try {
    const pathname = decodeURIComponent(url.pathname);
    const file = resolve(distribution, '.' + pathname);
    if (!file.startsWith(distribution.endsWith(sep) ? distribution : distribution + sep) ||
        pathname.includes('\\') || pathname.includes(':') || !(await stat(file)).isFile()) {
      return new Response(null, { status: 404 });
    }
    const response = await net.fetch(pathToFileURL(file).href);
    const media = { '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
    const headers = new Headers(response.headers);
    if (media[extname(file)]) headers.set('Content-Type', media[extname(file)]);
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function fromWorkspace(event) {
  return event.sender === window?.webContents && event.senderFrame?.url === home &&
    event.senderFrame === event.sender.mainFrame;
}

function registerChannels() {
  function handle(name, callback) {
    ipcMain.handle('foliora:' + name, async (event, ...args) => {
      if (!fromWorkspace(event)) throw new Error('IPC 来源无效。');
      try {
        return { value: await callback(...args) };
      } catch (error) {
        const message = ['ENOENT', 'EACCES', 'EPERM', 'ENOSPC'].includes(error.code)
          ? ({ ENOENT: '找不到 PDF 文件或资料库副本。', EACCES: '阅屿无法读取该文件。', EPERM: '阅屿无法访问该文件。', ENOSPC: '磁盘空间不足。' })[error.code]
          : error.message;
        return { error: message };
      }
    });
  }

  async function stage(path) {
    if (importInProgress || library.pending.size) throw new Error('文件正在导入，请稍后再试。');
    importInProgress = true;
    try {
      return await library.stage(path);
    } finally {
      importInProgress = false;
    }
  }

  handle('list', () => library.list());
  handle('open', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: '导入 PDF',
      properties: ['openFile'],
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    });
    return result.canceled ? null : stage(result.filePaths[0]);
  });
  handle('drop', (path) => stage(path));
  handle('commit', (id, pages) => library.commit(id, pages));
  handle('discard', (id) => library.discard(id));
  handle('read', (id, begin, end) => library.read(id, begin, end));
  handle('progress', (id, page, offset) => library.rememberPage(id, page, offset));
  handle('highlights', (id) => library.highlights(id));
  handle('add-highlight', (id, input) => library.addHighlight(id, input));
  handle('delete-highlight', (id, highlight) => library.deleteHighlight(id, highlight));
  const studies = library.studies;
  handle('list-studies', () => studies.list());
  handle('open-study', (id) => studies.get(id));
  handle('create-study', (title, documents) => studies.create(title, documents));
  handle('study-add-document', (id, document) => studies.addDocument(id, document));
  handle('study-active-document', (id, document) => studies.activateDocument(id, document));
  handle('study-split', (id, ratio) => studies.setSplit(id, ratio));
  handle('study-layout', (id, layout) => studies.setLayout(id, layout));
  handle('study-compare', (id, primary, reference, linked) => studies.setComparison(id, primary, reference, linked));
  handle('study-alignment', (id, primary, reference, pages, remove) => studies.changeAlignment(id, primary, reference, pages, remove));
  handle('study-add-node', (id, content) => studies.addNode(id, content));
  handle('study-rename-node', (id, node, title) => studies.renameNode(id, node, title));
  handle('study-move-node', (id, node, parent) => studies.moveNode(id, node, parent));
  handle('study-relate', (id, relation) => studies.relate(id, relation));
  handle('study-unlink', (id, relation) => studies.unlink(id, relation));
  handle('list-folders', () => studies.folders());
  handle('create-folder', (title) => studies.addFolder(title));
  handle('file-documents', (documents, folder) => studies.fileDocuments(documents, folder));
  ipcMain.on('foliora:close-ready', (event) => {
    if (fromWorkspace(event)) closeAfterSave?.();
  });
}

function createWindow() {
  window = new BrowserWindow({
    title: 'Foliora · 阅屿',
    width: 1360, height: 910, minWidth: 760, minHeight: 540,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'win32'
      ? { color: '#f8f9fb', symbolColor: '#363c47', height: 37 }
      : false,
    show: false,
    backgroundColor: '#f8f9fb',
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  const readerWindow = window;
  let canClose = false;
  let closeTimer;
  window.on('close', (event) => {
    if (canClose || readerWindow.webContents.getURL() !== home) return;
    event.preventDefault();
    if (closeAfterSave) return;
    closeAfterSave = () => {
      clearTimeout(closeTimer);
      closeAfterSave = undefined;
      canClose = true;
      if (!readerWindow.isDestroyed()) readerWindow.close();
    };
    closeTimer = setTimeout(closeAfterSave, 750);
    readerWindow.webContents.send('foliora:flush-progress');
  });
  window.on('closed', () => {
    clearTimeout(closeTimer);
    closeAfterSave = undefined;
    window = undefined;
  });
  void window.loadURL(home);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(async () => {
    library = new Library(app.getPath('userData'));
    await library.clearInterruptedImports();
    protocol.handle('foliora', serve);
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    Menu.setApplicationMenu(null);
    registerChannels();
    createWindow();
  }).catch((error) => {
    dialog.showErrorBox('阅屿无法启动', error.message);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => library?.close());
}
