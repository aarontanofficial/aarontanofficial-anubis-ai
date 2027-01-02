'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('anubisPreview', Object.freeze({
  onFrame: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, frame) => callback(frame);
    ipcRenderer.on('anubis:preview-frame', listener);
    return () => ipcRenderer.removeListener('anubis:preview-frame', listener);
  },
  minimize: () => ipcRenderer.send('anubis:minimize-floating-preview'),
  close: () => ipcRenderer.send('anubis:close-floating-preview')
}));
