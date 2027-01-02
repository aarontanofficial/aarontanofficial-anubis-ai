'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('anubisDesktop', Object.freeze({
  isDesktop: true,
  platform: process.platform,
  retry: () => ipcRenderer.send('anubis:retry'),
  wakeWindow: () => ipcRenderer.send('anubis:wake-window'),
  synthesizeSpeech: (text, voice = 'paul') => ipcRenderer.invoke('anubis:tts', { text, voice }),
  openWebsiteSession: (url) => ipcRenderer.invoke('anubis:open-website-session', url),
  inspectWebsiteSession: (url) => ipcRenderer.invoke('anubis:inspect-website-session', url),
  getSystemTelemetry: () => ipcRenderer.invoke('anubis:system-telemetry'),
  onVoiceShortcut: (callback) => { const listener = () => callback(); ipcRenderer.on('anubis:voice-shortcut', listener); return () => ipcRenderer.removeListener('anubis:voice-shortcut', listener); },
  getComputerStatus: () => ipcRenderer.invoke('anubis:computer-status'),
  pairComputer: (code) => ipcRenderer.invoke('anubis:pair-computer', code),
  closeComputerSetup: () => ipcRenderer.send('anubis:close-computer-setup'),
  openFloatingPreview: () => ipcRenderer.invoke('anubis:open-floating-preview')
}));
