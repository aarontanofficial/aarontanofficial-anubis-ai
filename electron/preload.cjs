'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('anubisDesktop', Object.freeze({
  isDesktop: true,
  platform: process.platform,
  retry: () => ipcRenderer.send('anubis:retry'),
  synthesizeSpeech: (text, voice = 'paul') => ipcRenderer.invoke('anubis:tts', { text, voice })
}));
