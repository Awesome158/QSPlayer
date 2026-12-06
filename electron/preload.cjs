const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('qspHost', {
  pathFor: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch { return ''; } },
  register: (sid, root) => ipcRenderer.invoke('qsp:register', sid, root),
});
