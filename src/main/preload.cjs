const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function invoke(name, ...args) {
  const reply = await ipcRenderer.invoke('foliora:' + name, ...args);
  if (reply.error) throw new Error(reply.error);
  return reply.value;
}

contextBridge.exposeInMainWorld('foliora', {
  list: () => invoke('list'),
  open: () => invoke('open'),
  drop: (file) => {
    const path = webUtils.getPathForFile(file);
    if (!path) throw new Error('请从文件资源管理器拖入本地 PDF。');
    return invoke('drop', path);
  },
  commit: (id, pages) => invoke('commit', id, pages),
  discard: (id) => invoke('discard', id),
  read: (id, begin, end) => invoke('read', id, begin, end),
  progress: (id, page, offset) => invoke('progress', id, page, offset),
  flushOnClose: (flush) => {
    ipcRenderer.on('foliora:flush-progress', async () => {
      try {
        await flush();
      } finally {
        ipcRenderer.send('foliora:close-ready');
      }
    });
  },
  highlights: (id) => invoke('highlights', id),
  addHighlight: (id, value) => invoke('add-highlight', id, value),
  deleteHighlight: (id, highlight) => invoke('delete-highlight', id, highlight),
  listStudies: () => invoke('list-studies'),
  openStudy: (id) => invoke('open-study', id),
  createStudy: (title, documents) => invoke('create-study', title, documents),
  studyAddDocument: (id, document) => invoke('study-add-document', id, document),
  studyActiveDocument: (id, document) => invoke('study-active-document', id, document),
  studySplit: (id, ratio) => invoke('study-split', id, ratio),
  studyLayout: (id, layout) => invoke('study-layout', id, layout),
  studyCompare: (id, primary, reference, linked) => invoke('study-compare', id, primary, reference, linked),
  studyAlignment: (id, primary, reference, pages, remove) => invoke('study-alignment', id, primary, reference, pages, remove),
  studyAddNode: (id, content) => invoke('study-add-node', id, content),
  studyRenameNode: (id, node, title) => invoke('study-rename-node', id, node, title),
  studyMoveNode: (id, node, parent) => invoke('study-move-node', id, node, parent),
  studyRelate: (id, relation) => invoke('study-relate', id, relation),
  studyUnlink: (id, relation) => invoke('study-unlink', id, relation),
  listFolders: () => invoke('list-folders'),
  createFolder: (title) => invoke('create-folder', title),
  fileDocuments: (documents, folder) => invoke('file-documents', documents, folder),
});
