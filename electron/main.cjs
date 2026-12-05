'use strict';
const { app, BrowserWindow, shell, session, ipcMain } = require('electron');
const path = require('node:path');
const PROTOCOL = 'anubis';
const DEFAULT_APP_URL = 'https://aarontanofficial.github.io/aarontanofficial-anubis-ai/';
const configuredUrl = process.env.ANUBIS_DEV_SERVER_URL || process.env.ANUBIS_APP_URL || DEFAULT_APP_URL;
const appUrl = new URL(configuredUrl);
appUrl.searchParams.set('desktop', '1');
const APP_URL = appUrl.toString();
const APP_ORIGIN = appUrl.origin;
let mainWindow = null;
let pendingAuthTarget = null;
let quitting = false;
app.setName('ANUBIS Desktop');
if (process.platform === 'win32') app.setAppUserModelId('com.anubis.ai.desktop');
if (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_FILE) {
  // electron-builder's portable launcher runs the app from a temporary extracted folder.
  // Register the stable user-facing portable EXE so email magic links can relaunch it.
  app.setAsDefaultProtocolClient(PROTOCOL, process.env.PORTABLE_EXECUTABLE_FILE, []);
} else if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}
function authTargetFromDeepLink(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== PROTOCOL + ':' || parsed.hostname !== 'auth' || parsed.pathname !== '/callback') return null;
    const incoming = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const safe = new URLSearchParams();
    for (const key of ['access_token', 'refresh_token', 'token_type', 'expires_in', 'expires_at', 'type', 'error', 'error_description']) {
      const value = incoming.get(key);
      if (value) safe.set(key, value);
    }
    if (!safe.has('access_token') && !safe.has('error')) return null;
    const destination = new URL(APP_URL);
    destination.hash = safe.toString();
    return destination.toString();
  } catch { return null; }
}
function handleDeepLink(rawUrl) {
  const target = authTargetFromDeepLink(rawUrl);
  if (!target) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.loadURL(target);
  } else pendingAuthTarget = target;
}
const startupLink = process.argv.find((value) => typeof value === 'string' && value.startsWith(PROTOCOL + '://'));
if (startupLink) pendingAuthTarget = authTargetFromDeepLink(startupLink);
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const deepLink = commandLine.find((value) => typeof value === 'string' && value.startsWith(PROTOCOL + '://'));
    if (deepLink) handleDeepLink(deepLink);
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  app.on('open-url', (event, url) => { event.preventDefault(); handleDeepLink(url); });
  ipcMain.on('anubis:retry', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(APP_URL); });
  ipcMain.handle('anubis:tts', async (event, payload = {}) => {
    const senderUrl = event.senderFrame?.url || '';
    try {
      if (new URL(senderUrl).origin !== APP_ORIGIN) throw new Error('ANUBIS voice request origin was rejected.');
    } catch { throw new Error('ANUBIS voice request origin was rejected.'); }
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    const voice = payload.voice === 'charles' ? 'charles' : 'paul';
    if (!text) throw new Error('Speech text is empty.');
    if (text.length > 8000) throw new Error('Local speech is limited to 8,000 characters per request.');
    const form = new FormData();
    form.append('text', text);
    form.append('voice_url', voice);
    let response;
    try {
      response = await fetch('http://127.0.0.1:8000/tts', { method: 'POST', body: form, signal: AbortSignal.timeout(120000) });
    } catch {
      throw new Error('Pocket TTS is not running. Start pocket-tts.exe serve --default-voice paul and try again.');
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error('Pocket TTS returned HTTP ' + response.status + (detail ? ': ' + detail.slice(0, 240) : '.'));
    }
    const audio = Buffer.from(await response.arrayBuffer());
    return { audioBase64: audio.toString('base64'), mimeType: response.headers.get('content-type') || 'audio/wav', voice };
  });
  function createWindow() {
    mainWindow = new BrowserWindow({
      width: 1540, height: 960, minWidth: 1160, minHeight: 720, show: false,
      title: 'ANUBIS Desktop', backgroundColor: '#070d17', autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: true
      }
    });
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'https:' || parsed.protocol === 'mailto:') void shell.openExternal(url);
      } catch {}
      return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
      try {
        const parsed = new URL(targetUrl);
        if (parsed.origin === APP_ORIGIN) return;
        event.preventDefault();
        if (parsed.protocol === 'https:' || parsed.protocol === 'mailto:') void shell.openExternal(targetUrl);
      } catch { event.preventDefault(); }
    });
    mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
    mainWindow.webContents.on('did-fail-load', (_event, errorCode, _description, _validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      mainWindow?.loadFile(path.join(__dirname, 'offline.html'));
    });
    mainWindow.once('ready-to-show', () => { mainWindow.maximize(); mainWindow.show(); });
    mainWindow.on('closed', () => { mainWindow = null; });
    const target = pendingAuthTarget || APP_URL;
    pendingAuthTarget = null;
    void mainWindow.loadURL(target);
  }
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      let requesterOrigin = '';
      try { requesterOrigin = new URL(details.requestingUrl || webContents.getURL()).origin; }
      catch { callback(false); return; }
      if (requesterOrigin !== APP_ORIGIN) { callback(false); return; }
      const mediaTypes = Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
      if (permission === 'media' && mediaTypes.includes('audio') && !mediaTypes.includes('video')) { callback(true); return; }
      if (permission === 'notifications') { callback(true); return; }
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
      if (requestingOrigin !== APP_ORIGIN) return false;
      if (permission === 'notifications') return true;
      return permission === 'media' && details?.mediaType === 'audio';
    });
    createWindow();
  });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin' || quitting) app.quit(); });
}
