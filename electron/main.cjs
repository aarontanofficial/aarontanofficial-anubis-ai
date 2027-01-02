'use strict';
const { app, BrowserWindow, shell, session, ipcMain, globalShortcut, desktopCapturer } = require('electron');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const { spawn, execFile } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const COMPUTER_AGENT_RESOURCE = 'computer/ANUBIS-Agent.exe';
const PROTOCOL = 'anubis';
const DEFAULT_APP_URL = 'https://aarontanofficial.github.io/aarontanofficial-anubis-ai/';
const RELEASES_API = 'https://api.github.com/repos/aarontanofficial/aarontanofficial-anubis-ai/releases/latest';
const RELEASE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
let releaseCheckTimer = null;
let lastNotifiedRelease = null;
const REMOTE_PREVIEW_URL = 'https://rebbskllhdyuolbqpety.supabase.co/functions/v1/anubis-remote-preview';
const REMOTE_PREVIEW_API_KEY = 'sb_publishable_14J0kXlUa2jGjNgQpCu0CA_-6nFgORQ';
let previewDeviceToken = '';
let previewPublisherTimer = null;
let previewPublishBusy = false;
let previewLastFrameHash = '';
let floatingPreviewWindow = null;
async function remotePreviewRequest(action, extra = {}) {
  const response = await fetch(REMOTE_PREVIEW_URL, {
    method: 'POST',
    headers: { 'Content-Type':'application/json', 'apikey':REMOTE_PREVIEW_API_KEY, 'x-anubis-device-token':previewDeviceToken },
    body: JSON.stringify({ action, ...extra }),
    signal: AbortSignal.timeout(8000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Preview service returned HTTP ' + response.status);
  return payload;
}
function readPreviewDeviceToken() {
  if (previewDeviceToken) return previewDeviceToken;
  try {
    const configPath = path.join(app.getPath('appData'), 'ANUBIS', 'remote-device.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (/^[a-f0-9]{64}$/.test(config.device_token || '')) previewDeviceToken = config.device_token;
  } catch {}
  return previewDeviceToken;
}
async function publishDesktopPreviewFrame() {
  if (previewPublishBusy || (!readPreviewDeviceToken() && (!floatingPreviewWindow || floatingPreviewWindow.isDestroyed()))) return;
  previewPublishBusy = true;
  try {
    let remoteEnabled = false;
    if (previewDeviceToken) {
      try {
        const status = await remotePreviewRequest('status');
        remoteEnabled = status.preview_enabled === true;
        if (!remoteEnabled) previewLastFrameHash = '';
      } catch (error) {
        console.warn('[ANUBIS screen preview] Remote status unavailable:', error.message);
      }
    }
    const localWindow = floatingPreviewWindow && !floatingPreviewWindow.isDestroyed() ? floatingPreviewWindow : null;
    if (!remoteEnabled && !localWindow) return;
    const sources = await desktopCapturer.getSources({
      types: ['screen'], thumbnailSize: { width: 640, height: 360 }, fetchWindowIcons: false
    });
    const source = sources[0];
    if (!source || !source.thumbnail || source.thumbnail.isEmpty()) return;
    const jpeg = source.thumbnail.toJPEG(48);
    if (!jpeg.length || jpeg.length > 180000) return;
    const frame = jpeg.toString('base64');
    if (localWindow) localWindow.webContents.send('anubis:preview-frame', frame);
    if (remoteEnabled) {
      const frameHash = crypto.createHash('sha256').update(jpeg).digest('hex');
      if (frameHash !== previewLastFrameHash) {
        const result = await remotePreviewRequest('frame', { frame });
        if (result.uploaded) previewLastFrameHash = frameHash;
      }
    }
  } catch (error) {
    console.warn('[ANUBIS screen preview] Preview publisher unavailable:', error.message);
  } finally {
    previewPublishBusy = false;
  }
}
function startDesktopPreviewPublisher() {
  if (process.platform !== 'win32' || previewPublisherTimer) return;
  void publishDesktopPreviewFrame();
  previewPublisherTimer = setInterval(() => { void publishDesktopPreviewFrame(); }, 2500);
}
function openFloatingPreviewWindow() {
  if (process.platform !== 'win32') throw new Error('The floating preview is available on Windows only.');
  if (floatingPreviewWindow && !floatingPreviewWindow.isDestroyed()) {
    if (floatingPreviewWindow.isMinimized()) floatingPreviewWindow.restore();
    floatingPreviewWindow.show(); floatingPreviewWindow.focus();
    return { opened: true, existing: true };
  }
  floatingPreviewWindow = new BrowserWindow({
    width: 440, height: 300, minWidth: 300, minHeight: 210,
    frame: false, transparent: false, resizable: true, movable: true,
    alwaysOnTop: true, skipTaskbar: false, show: false,
    backgroundColor: '#08131b', title: 'ANUBIS Floating PC Preview',
    webPreferences: {
      preload: path.join(__dirname, 'remote-preview-preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    }
  });
  floatingPreviewWindow.setAlwaysOnTop(true, 'floating');
  floatingPreviewWindow.setContentProtection(true);
  floatingPreviewWindow.once('ready-to-show', () => floatingPreviewWindow && floatingPreviewWindow.show());
  floatingPreviewWindow.on('closed', () => { floatingPreviewWindow = null; });
  void floatingPreviewWindow.loadFile(path.join(__dirname, 'remote-preview.html'));
  void publishDesktopPreviewFrame();
  return { opened: true, existing: false };
}
async function checkForDesktopUpdate() {
  if (process.platform !== 'win32') return;
  try {
    const response = await fetch(RELEASES_API, { headers: { 'Accept':'application/vnd.github+json', 'User-Agent':'ANUBIS-Desktop-Updater' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('GitHub release check returned HTTP ' + response.status);
    const release = await response.json();
    if (!release || release.draft || release.prerelease || !release.tag_name) return;
    const latestBuild = Number(String(release.tag_name).match(/desktop-v0\\.2\\.(\\d+)/i)?.[1] || 0);
    const currentBuild = Number(String(app.getVersion()).split('.').pop() || 0);
    if (!latestBuild || latestBuild <= currentBuild || release.tag_name === lastNotifiedRelease) return;
    const portableAsset = Array.isArray(release.assets) ? release.assets.find(asset => /ANUBIS-Desktop-.*-Portable\\.exe$/i.test(asset.name)) : null;
    const downloadUrl = portableAsset?.browser_download_url || release.html_url;
    lastNotifiedRelease = release.tag_name;
    if (Notification.isSupported()) {
      const notification = new Notification({
        title: 'ANUBIS Desktop update available',
        body: 'Version ' + release.tag_name.replace(/^desktop-v/i, '') + ' is ready. Your current app will not be changed until you approve the update.',
        silent: false
      });
      notification.on('click', () => { void shell.openExternal(downloadUrl); });
      notification.show();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('anubis:update-available', {
        version: release.tag_name.replace(/^desktop-v/i, ''),
        name: release.name || 'ANUBIS Desktop update',
        notes: String(release.body || '').slice(0, 1800),
        downloadUrl,
        releaseUrl: release.html_url
      });
    }
  } catch (error) {
    console.warn('[ANUBIS updater] Update check failed:', error.message);
  }
}

const configuredUrl = process.env.ANUBIS_DEV_SERVER_URL || process.env.ANUBIS_APP_URL || DEFAULT_APP_URL;
const appUrl = new URL(configuredUrl);
appUrl.searchParams.set('desktop', '1');
const APP_URL = appUrl.toString();
const APP_ORIGIN = appUrl.origin;
let mainWindow = null;
let setupWindow = null;
let computerAgentProcess = null;
let pendingAuthTarget = null;
const websiteWindows = new Map();
let quitting = false;
let lastCpuSnapshot = null;
let lastNetworkSnapshot = null;
let networkTelemetryCache = { status: 'UNAVAILABLE', downloadBps: null, uploadBps: null };
let networkTelemetryCheckedAt = 0;
function readNetworkTelemetry() {
  if (process.platform !== 'win32') return Promise.resolve(networkTelemetryCache);
  if (Date.now() - networkTelemetryCheckedAt < 8000) return Promise.resolve(networkTelemetryCache);
  return new Promise(resolve => {
    const script = "$a=@(Get-NetAdapter -ErrorAction Stop | Select-Object Name,Status); $s=@(Get-NetAdapterStatistics -ErrorAction Stop | Select-Object Name,ReceivedBytes,SentBytes); [pscustomobject]@{adapters=$a;stats=$s} | ConvertTo-Json -Depth 4 -Compress";
    execFile('powershell.exe', ['-NoProfile','-NonInteractive','-Command',script], { windowsHide:true, timeout:4500, maxBuffer:256*1024 }, (error, stdout) => {
      networkTelemetryCheckedAt = Date.now();
      if (error || !stdout.trim()) { networkTelemetryCache = { status:'NOT AVAILABLE', downloadBps:null, uploadBps:null }; resolve(networkTelemetryCache); return; }
      try {
        const payload = JSON.parse(stdout.trim());
        const adapters = Array.isArray(payload.adapters) ? payload.adapters : payload.adapters ? [payload.adapters] : [];
        const stats = Array.isArray(payload.stats) ? payload.stats : payload.stats ? [payload.stats] : [];
        const active = adapters.filter(item => String(item.Status).toLowerCase() === 'up');
        const names = new Set(active.map(item => item.Name));
        const totals = stats.filter(item => names.has(item.Name)).reduce((sum,item) => ({ received:sum.received+Number(item.ReceivedBytes||0), sent:sum.sent+Number(item.SentBytes||0) }), {received:0,sent:0});
        const now = Date.now();
        let downloadBps = null, uploadBps = null;
        if (lastNetworkSnapshot) {
          const elapsed = Math.max(1, now-lastNetworkSnapshot.at)/1000;
          downloadBps = Math.max(0,(totals.received-lastNetworkSnapshot.received)/elapsed);
          uploadBps = Math.max(0,(totals.sent-lastNetworkSnapshot.sent)/elapsed);
        }
        lastNetworkSnapshot = { ...totals, at:now };
        networkTelemetryCache = { status:active.length?'CONNECTED':'DISCONNECTED', downloadBps, uploadBps };
      } catch { networkTelemetryCache = { status:'NOT AVAILABLE', downloadBps:null, uploadBps:null }; }
      resolve(networkTelemetryCache);
    });
  });
}
function readSystemTelemetry() {
  const cpus = os.cpus();
  const current = cpus.reduce((sum,cpu) => {
    const times = cpu.times;
    return { idle:sum.idle+times.idle, total:sum.total+times.user+times.nice+times.sys+times.idle+times.irq };
  }, {idle:0,total:0});
  let cpuPercent = null;
  if (lastCpuSnapshot) {
    const totalDelta = current.total-lastCpuSnapshot.total;
    const idleDelta = current.idle-lastCpuSnapshot.idle;
    if (totalDelta > 0) cpuPercent = Math.max(0,Math.min(100,Math.round((1-idleDelta/totalDelta)*100)));
  }
  lastCpuSnapshot = current;
  const totalMemory = os.totalmem();
  const freeMemory = os.freemem();
  return {
    cpuPercent, cpuClockMhz:cpus.length?Math.round(cpus.reduce((sum,cpu)=>sum+cpu.speed,0)/cpus.length):null,
    ramTotalBytes:totalMemory, ramUsedBytes:totalMemory-freeMemory,
    ramPercent:totalMemory?Math.round((totalMemory-freeMemory)/totalMemory*100):null,
    uptimeSeconds:Math.floor(os.uptime()), processorCount:cpus.length,
    platform:process.platform, sampledAt:new Date().toISOString()
  };
}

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
const LOCAL_TTS_HOST = '127.0.0.1';
const LOCAL_TTS_PORT = 8765;
const LOCAL_TTS_ORIGINS = new Set([
  APP_ORIGIN,
  'https://aarontanofficial.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173'
]);
let localTtsServer = null;
let pocketTtsProcess = null;
let pocketTtsManaged = false;
function pocketTtsReachable(timeout = 450) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port: 8000 });
    const finish = value => { socket.destroy(); resolve(value); };
    socket.setTimeout(timeout);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}
function locatePocketTts() {
  const explicit = process.env.POCKET_TTS_EXE;
  const bundledRuntime = process.resourcesPath ? path.join(process.resourcesPath, 'voice', 'pocket-tts.exe') : null;
  const roots = [explicit, bundledRuntime, path.join(app.getPath('documents'), 'ANUBIS-Voice'), path.join(os.homedir(), 'Documents', 'ANUBIS-Voice'), path.join(app.getPath('userData'), 'voice')];
  for (const candidate of roots) {
    if (!candidate || !fs.existsSync(candidate)) continue;
    if (fs.statSync(candidate).isFile()) return candidate;
    if (!fs.statSync(candidate).isDirectory()) continue;
    try {
      for (const dir of fs.readdirSync(candidate, { withFileTypes: true })) {
        if (!dir.isDirectory() || !dir.name.toLowerCase().startsWith('pocket-tts')) continue;
        const exe = path.join(candidate, dir.name, 'pocket-tts.exe');
        if (fs.existsSync(exe)) return exe;
      }
    } catch (error) { console.warn('[ANUBIS Pocket TTS] Folder scan failed:', error.message); }
  }
  return null;
}
let pocketTtsStartPromise = null;
async function waitForPocketTts(timeoutMs = 45000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await pocketTtsReachable(700)) return true;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  return pocketTtsReachable(700);
}
async function startPocketTts() {
  if (process.platform !== 'win32') return false;
  if (pocketTtsStartPromise) return pocketTtsStartPromise;
  pocketTtsStartPromise = (async () => {
    if (await pocketTtsReachable()) { console.info('[ANUBIS Pocket TTS] Existing server detected.'); return true; }
    const executable = locatePocketTts();
    if (!executable) {
      console.warn('[ANUBIS Pocket TTS] pocket-tts.exe not found. Set POCKET_TTS_EXE or place it under Documents/ANUBIS-Voice/pocket-tts-*/.');
      return false;
    }
    try {
      pocketTtsProcess = spawn(executable, ['serve', '--default-voice', 'paul'], { cwd: path.dirname(executable), windowsHide: true, detached: false, stdio: 'ignore' });
      pocketTtsManaged = true;
      pocketTtsProcess.once('error', error => { console.error('[ANUBIS Pocket TTS] Startup error:', error.message); pocketTtsProcess = null; pocketTtsManaged = false; });
      pocketTtsProcess.once('exit', (code, signal) => { console.info('[ANUBIS Pocket TTS] Stopped:', code, signal); pocketTtsProcess = null; pocketTtsManaged = false; });
      console.info('[ANUBIS Pocket TTS] Starting:', executable);
      const ready = await waitForPocketTts(45000);
      if (!ready) console.error('[ANUBIS Pocket TTS] Server did not become ready within 45 seconds.');
      return ready;
    } catch (error) {
      console.error('[ANUBIS Pocket TTS] Startup failed:', error.message);
      pocketTtsProcess = null; pocketTtsManaged = false;
      return false;
    }
  })();
  try { return await pocketTtsStartPromise; }
  finally { pocketTtsStartPromise = null; }
}
function stopManagedPocketTts() {
  if (pocketTtsManaged && pocketTtsProcess && !pocketTtsProcess.killed) { try { pocketTtsProcess.kill(); } catch (error) { console.warn('[ANUBIS Pocket TTS] Shutdown error:', error.message); } }
  pocketTtsProcess = null; pocketTtsManaged = false;
}
function startLocalTtsCompanion() {
  if (localTtsServer) return;
  localTtsServer = http.createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    const allowed = LOCAL_TTS_ORIGINS.has(origin);
    if (req.method === 'OPTIONS') {
      if (!allowed) { res.writeHead(403); res.end(); return; }
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
        'Vary': 'Origin'
      });
      res.end();
      return;
    }
    if (!allowed) { res.writeHead(403, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Origin not allowed.' })); return; }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    if (req.method === 'GET' && req.url === '/health') {
      const reachable = await pocketTtsReachable();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, service: 'anubis-local-tts', engine: 'Pocket TTS', engine_ready: reachable, managed_by_desktop: pocketTtsManaged, voices: ['paul', 'charles'] }));
      return;
    }
    if (req.method !== 'POST' || req.url !== '/tts') {
      res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Not found.' })); return;
    }
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 20000) { res.writeHead(413); res.end(); req.destroy(); }
    });
    req.on('end', async () => {
      let payload;
      try { payload = JSON.parse(raw || '{}'); }
      catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Invalid JSON.' })); return; }
      const text = typeof payload.text === 'string' ? payload.text.trim() : '';
      const voice = payload.voice === 'charles' ? 'charles' : 'paul';
      if (!text || text.length > 8000) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Speech text must contain 1–8,000 characters.' }));
        return;
      }
      try {
        const form = new FormData();
        form.append('text', text);
        form.append('voice_url', voice);
        const upstream = await fetch('http://127.0.0.1:8000/tts', { method: 'POST', body: form, signal: AbortSignal.timeout(120000) });
        if (!upstream.ok) {
          const detail = await upstream.text().catch(() => '');
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Pocket TTS returned HTTP ' + upstream.status + (detail ? ': ' + detail.slice(0, 240) : '.') }));
          return;
        }
        const audio = Buffer.from(await upstream.arrayBuffer());
        res.writeHead(200, { 'Content-Type': upstream.headers.get('content-type') || 'audio/wav', 'Content-Length': audio.length, 'Cache-Control': 'no-store', 'X-ANUBIS-Voice': voice });
        res.end(audio);
      } catch (error) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Pocket TTS is not running at 127.0.0.1:8000. Start pocket-tts.exe serve and retry.' }));
      }
    });
  });
  localTtsServer.on('error', error => console.error('[ANUBIS local TTS]', error.message));
  localTtsServer.listen(LOCAL_TTS_PORT, LOCAL_TTS_HOST);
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
  ipcMain.handle('anubis:open-floating-preview', (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Floating preview request rejected.');
    const senderUrl = event.senderFrame?.url || '';
    try { if (new URL(senderUrl).origin !== APP_ORIGIN) throw new Error(); }
    catch { throw new Error('Floating preview request origin was rejected.'); }
    return openFloatingPreviewWindow();
  });
  ipcMain.on('anubis:close-floating-preview', (event) => {
    if (floatingPreviewWindow && !floatingPreviewWindow.isDestroyed() && event.sender === floatingPreviewWindow.webContents) floatingPreviewWindow.close();
  });
  ipcMain.on('anubis:minimize-floating-preview', (event) => {
    if (floatingPreviewWindow && !floatingPreviewWindow.isDestroyed() && event.sender === floatingPreviewWindow.webContents) floatingPreviewWindow.minimize();
  });
  function websitePartitionFor(origin) {
    const digest = crypto.createHash('sha256').update(origin.toLowerCase()).digest('hex').slice(0, 24);
    return 'persist:anubis-website-' + digest;
  }
  function openWebsiteSession(rawUrl, parent = mainWindow) {
    let target;
    try { target = new URL(rawUrl); } catch { throw new Error('Enter a valid website URL.'); }
    if (target.protocol !== 'https:' || target.username || target.password) {
      throw new Error('Only HTTPS website addresses are allowed. Do not put login credentials in the URL.');
    }
    const partition = websitePartitionFor(target.origin);
    const child = new BrowserWindow({
      width: 1280, height: 850, minWidth: 760, minHeight: 560,
      parent: parent && !parent.isDestroyed() ? parent : undefined,
      title: 'ANUBIS Website Session · ' + target.hostname,
      backgroundColor: '#f4f6f8', autoHideMenuBar: true,
      webPreferences: {
        partition, nodeIntegration: false, contextIsolation: true,
        sandbox: true, spellcheck: true
      }
    });
    child.setMenuBarVisibility(false);
    const siteState = { window: child, consoleErrors: [], failedLoads: [] };
    websiteWindows.set(target.origin, siteState);
    child.webContents.on('console-message', (_event, details) => {
      if (details.level >= 2 && siteState.consoleErrors.length < 30) {
        const message = String(details.message || '').replace(/(?:token|password|secret|authorization)=?[^&\\s]*/ig, '$1=[redacted]').slice(0, 300);
        siteState.consoleErrors.push({ level: details.level, message });
      }
    });
    child.webContents.on('did-fail-load', (_event, code, description, failedUrl, isMainFrame) => {
      if (isMainFrame && siteState.failedLoads.length < 20) {
        let safeUrl = '';
        try { const u = new URL(failedUrl); safeUrl = u.origin + u.pathname; } catch {}
        siteState.failedLoads.push({ code, description: String(description || '').slice(0, 180), url: safeUrl });
      }
    });
    child.on('closed', () => { if (websiteWindows.get(target.origin) === siteState) websiteWindows.delete(target.origin); });
    child.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const popup = new URL(url);
        if (popup.protocol === 'https:' && !popup.username && !popup.password) {
          setImmediate(() => openWebsiteSession(popup.toString(), child));
        }
      } catch {}
      return { action: 'deny' };
    });
    child.webContents.on('will-navigate', (event, url) => {
      try {
        const next = new URL(url);
        if (next.protocol !== 'https:' || next.username || next.password) event.preventDefault();
      } catch { event.preventDefault(); }
    });
    child.webContents.on('will-attach-webview', event => event.preventDefault());
    child.once('ready-to-show', () => child.show());
    void child.loadURL(target.toString());
    return { opened: true, hostname: target.hostname, session: 'persistent-device-profile' };
  }
  ipcMain.handle('anubis:open-website-session', async (event, rawUrl) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Website session request rejected.');
    const senderUrl = event.senderFrame?.url || '';
    try { if (new URL(senderUrl).origin !== APP_ORIGIN) throw new Error(); }
    catch { throw new Error('Website session request origin was rejected.'); }
    if (typeof rawUrl !== 'string' || rawUrl.length > 2048) throw new Error('Website address is invalid.');
    return openWebsiteSession(rawUrl);
  });

  ipcMain.handle('anubis:inspect-website-session', async (event, rawUrl) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Website inspection request rejected.');
    const senderUrl = event.senderFrame?.url || '';
    try { if (new URL(senderUrl).origin !== APP_ORIGIN) throw new Error(); }
    catch { throw new Error('Website inspection request origin was rejected.'); }
    if (typeof rawUrl !== 'string' || rawUrl.length > 2048) throw new Error('Website address is invalid.');
    let target;
    try { target = new URL(rawUrl); } catch { throw new Error('Enter a valid HTTPS website address first.'); }
    if (target.protocol !== 'https:' || target.username || target.password) throw new Error('Only HTTPS website addresses can be inspected.');
    const state = websiteWindows.get(target.origin);
    if (!state || state.window.isDestroyed() || state.window.webContents.isDestroyed()) {
      throw new Error('No active ANUBIS session exists for this website. Open it and sign in first.');
    }
    const page = state.window;
    if (page.isMinimized()) page.restore();
    page.show();
    page.focus();
    const snapshot = await page.webContents.executeJavaScript(`(() => {
      const clean = value => String(value || '').replace(/[\\u0000-\\u001f\\u007f]/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 240);
      const title = clean(document.title);
      const headings = Array.from(document.querySelectorAll('h1,h2,h3')).slice(0, 30).map(el => clean(el.innerText)).filter(Boolean);
      const links = Array.from(document.querySelectorAll('a[href]')).slice(0, 80).map(el => {
        let url = ''; try { const u = new URL(el.href); url = u.origin + u.pathname; } catch {}
        return { text: clean(el.innerText || el.getAttribute('aria-label')), url };
      }).filter(x => x.url);
      const forms = Array.from(document.forms).slice(0, 20).map((form, index) => ({
        index, method: String(form.method || 'get').toUpperCase(),
        action: (() => { try { const u = new URL(form.action || location.href); return u.origin + u.pathname; } catch { return ''; } })(),
        fields: Array.from(form.elements).filter(el => el && el.tagName && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)).slice(0, 40).map(el => ({
          name: clean(el.name || el.id || el.getAttribute('aria-label') || el.getAttribute('placeholder')),
          type: clean(el.type || el.tagName.toLowerCase()), required: !!el.required,
          valueCaptured: false
        }))
      }));
      const bodyText = clean(document.body ? document.body.innerText : '');
      return { title, url: location.origin + location.pathname, readyState: document.readyState,
        headings, links, forms, visibleTextPreview: bodyText.slice(0, 1200),
        counts: { links: document.querySelectorAll('a[href]').length, forms: document.forms.length, buttons: document.querySelectorAll('button,[role="button"]').length, images: document.images.length } };
    })()`, true);
    return { ok: true, hostname: target.hostname, inspectedAt: new Date().toISOString(), page: snapshot,
      diagnostics: { consoleErrors: state.consoleErrors.slice(-20), failedLoads: state.failedLoads.slice(-20) },
      safety: { passwordValuesRead: false, formValuesRead: false, formsSubmitted: false, dataSentToCloud: false } };
  });
  ipcMain.handle('anubis:system-telemetry', async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('System telemetry request rejected.');
    const senderUrl = event.senderFrame?.url || '';
    try { if (new URL(senderUrl).origin !== APP_ORIGIN) throw new Error(); }
    catch { throw new Error('System telemetry request origin was rejected.'); }
    const [system, network] = await Promise.all([Promise.resolve(readSystemTelemetry()), readNetworkTelemetry()]);
    const elapsed = Math.max(1, (Date.now() - (networkTelemetryCheckedAt || Date.now())) / 1000);
    return { ...system, networkStatus:network.status, networkDownloadBps:network.downloadBps, networkUploadBps:network.uploadBps,
      securityStatus:'NOT VERIFIED', securityDetail:'Windows security status has not been queried by ANUBIS.' };
  });
  ipcMain.handle('anubis:computer-status', async (event) => {
    if (!setupWindow || event.sender !== setupWindow.webContents) throw new Error('Computer setup request rejected.');
    const configPath = path.join(app.getPath('appData'), 'ANUBIS', 'remote-device.json');
    const paired = fs.existsSync(configPath);
    return { paired, running: !!computerAgentProcess && !computerAgentProcess.killed, agentAvailable: fs.existsSync(path.join(process.resourcesPath || '', COMPUTER_AGENT_RESOURCE)) || fs.existsSync(path.join(__dirname, '..', 'desktop-runtime', 'ANUBIS-Agent.exe')) };
  });
  ipcMain.handle('anubis:pair-computer', async (event, rawCode) => {
    if (!setupWindow || event.sender !== setupWindow.webContents) throw new Error('Computer setup request rejected.');
    if (process.platform !== 'win32') throw new Error('The computer bridge is available on Windows only.');
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';
    if (!/^[A-Z0-9-]{4,24}$/i.test(code)) throw new Error('Enter the one-time pairing code shown in ANUBIS Settings.');
    if (computerAgentProcess && !computerAgentProcess.killed) throw new Error('The ANUBIS computer bridge is already running.');
    const bundled = path.join(process.resourcesPath || '', COMPUTER_AGENT_RESOURCE);
    const development = path.join(__dirname, '..', 'desktop-runtime', 'ANUBIS-Agent.exe');
    const executable = fs.existsSync(bundled) ? bundled : development;
    if (!fs.existsSync(executable)) throw new Error('The ANUBIS computer bridge is missing from this Desktop build. Rebuild the portable app.');
    return await new Promise((resolve, reject) => {
      let settled = false;
      let errorText = '';
      const child = spawn(executable, ['--pair', code], { cwd: path.dirname(executable), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      computerAgentProcess = child;
      const finish = (error) => { if (settled) return; settled = true; clearTimeout(timer); if (error) { computerAgentProcess = null; try { child.kill(); } catch {} reject(error); } else resolve({ paired: true, running: true }); };
      const timer = setTimeout(() => finish(new Error(errorText || 'Pairing timed out. Generate a fresh one-time code and try again.')), 30000);
      child.once('error', error => finish(new Error('Could not start the ANUBIS computer bridge: ' + error.message)));
      child.once('exit', (code, signal) => { if (!settled) finish(new Error(errorText || 'The computer bridge exited before pairing completed (' + (code ?? signal ?? 'unknown') + ').')); else if (computerAgentProcess === child) computerAgentProcess = null; });
      child.stdout.on('data', chunk => {
        const output = String(chunk);
        if (output.includes('ANUBIS paired this Windows PC successfully.')) finish(null);
      });
      child.stderr.on('data', chunk => { errorText = (errorText + String(chunk)).slice(-1200); });
    });
  });
  ipcMain.on('anubis:close-computer-setup', (event) => { if (setupWindow && event.sender === setupWindow.webContents) setupWindow.close(); });
  ipcMain.on('anubis:wake-window', () => {
    if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show(); mainWindow.focus();
    if (mainWindow.isVisible()) mainWindow.webContents.send('anubis:window-restored');
  });
  ipcMain.handle('anubis:tts', async (event, payload = {}) => {
    const senderUrl = event.senderFrame?.url || '';
    try {
      if (new URL(senderUrl).origin !== APP_ORIGIN) throw new Error('ANUBIS voice request origin was rejected.');
    } catch { throw new Error('ANUBIS voice request origin was rejected.'); }
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    const voice = payload.voice === 'charles' ? 'charles' : 'paul';
    if (!text) throw new Error('Speech text is empty.');
    if (text.length > 8000) throw new Error('Local speech is limited to 8,000 characters per request.');
    const ready = await startPocketTts();
    if (!ready) {
      throw new Error('Local Pocket TTS could not start. Check that pocket-tts.exe is in Documents\\ANUBIS-Voice\\pocket-tts-*\\ or set POCKET_TTS_EXE. ANUBIS has stayed in text-only mode; no paid or device-native fallback was used.');
    }
    const form = new FormData();
    form.append('text', text);
    form.append('voice_url', voice);
    let response;
    try {
      response = await fetch('http://127.0.0.1:8000/tts', { method: 'POST', body: form, signal: AbortSignal.timeout(120000) });
    } catch {
      throw new Error('Pocket TTS stopped after startup. ANUBIS has stayed in text-only mode; no paid or device-native fallback was used.');
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error('Pocket TTS returned HTTP ' + response.status + (detail ? ': ' + detail.slice(0, 240) : '.'));
    }
    const audio = Buffer.from(await response.arrayBuffer());
    return { audioBase64: audio.toString('base64'), mimeType: response.headers.get('content-type') || 'audio/wav', voice };
  });
  function openComputerSetup() {
    if (setupWindow && !setupWindow.isDestroyed()) { setupWindow.focus(); return; }
    setupWindow = new BrowserWindow({ width: 590, height: 690, minWidth: 520, minHeight: 620, parent: mainWindow, modal: true, resizable: true, show: false, title: 'Connect this computer · ANUBIS', backgroundColor: '#f4f6f8', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true } });
    setupWindow.setMenuBarVisibility(false);
    setupWindow.once('ready-to-show', () => setupWindow && setupWindow.show());
    setupWindow.on('closed', () => { setupWindow = null; });
    void setupWindow.loadFile(path.join(__dirname, 'computer-setup.html'));
  }
  function computerBridgeListening(timeout = 350) {
    return new Promise(resolve => {
      const socket = net.createConnection({ host: '127.0.0.1', port: 17840 });
      const finish = value => { socket.destroy(); resolve(value); };
      socket.setTimeout(timeout);
      socket.once('connect', () => finish(true));
      socket.once('timeout', () => finish(false));
      socket.once('error', () => finish(false));
    });
  }
  async function startComputerAgent() {
    if (process.platform !== 'win32' || (computerAgentProcess && !computerAgentProcess.killed)) return;
    // Reuse an already-running standalone agent instead of creating a duplicate poller.
    if (await computerBridgeListening()) { console.info('[ANUBIS Computer Bridge] Existing local bridge detected.'); return; }
    const bundled = path.join(process.resourcesPath || '', COMPUTER_AGENT_RESOURCE);
    const development = path.join(__dirname, '..', 'desktop-runtime', 'ANUBIS-Agent.exe');
    const executable = fs.existsSync(bundled) ? bundled : development;
    const configPath = path.join(app.getPath('appData'), 'ANUBIS', 'remote-device.json');
    if (!fs.existsSync(configPath) || !fs.existsSync(executable)) return;
    try {
      computerAgentProcess = spawn(executable, [], { cwd: path.dirname(executable), windowsHide: true, detached: false, stdio: 'ignore' });
      computerAgentProcess.once('error', error => { console.error('[ANUBIS Computer Bridge] Startup failed:', error.message); computerAgentProcess = null; });
      computerAgentProcess.once('exit', () => { computerAgentProcess = null; });
      console.info('[ANUBIS Computer Bridge] Started for this Windows user.');
    } catch (error) { console.error('[ANUBIS Computer Bridge] Startup failed:', error.message); computerAgentProcess = null; }
  }
  function createWindow() {
    mainWindow = new BrowserWindow({
      width: 1540, height: 960, minWidth: 1160, minHeight: 720, show: false,
      title: 'ANUBIS Desktop', backgroundColor: '#070d17', autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: true, backgroundThrottling: false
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
    mainWindow.once('ready-to-show', () => { mainWindow.maximize(); mainWindow.show(); const configPath = path.join(app.getPath('appData'), 'ANUBIS', 'remote-device.json'); if (fs.existsSync(configPath)) startComputerAgent(); else openComputerSetup(); });
    mainWindow.on('closed', () => { mainWindow = null; });
    const target = pendingAuthTarget || APP_URL;
    pendingAuthTarget = null;
    void mainWindow.loadURL(target);
  }
  app.whenReady().then(() => {
    startLocalTtsCompanion();
    startDesktopPreviewPublisher();
    // Check once at launch, then every 15 minutes while ANUBIS is running.
    setTimeout(() => { void checkForDesktopUpdate(); }, 12000);
    releaseCheckTimer = setInterval(() => { void checkForDesktopUpdate(); }, RELEASE_CHECK_INTERVAL_MS);

    void startPocketTts();
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      let requesterOrigin = '';
      try { requesterOrigin = new URL(details.requestingUrl || webContents.getURL()).origin; }
      catch { callback(false); return; }
      if (requesterOrigin !== APP_ORIGIN) { callback(false); return; }
      const mediaTypes = Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
      if (permission === 'media' && mediaTypes.length === 1 && mediaTypes[0] === 'audio') { callback(true); return; }
      if (permission === 'media' && mediaTypes.length === 1 && mediaTypes[0] === 'video') { callback(true); return; }
      if (permission === 'notifications') { callback(true); return; }
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
      if (requestingOrigin !== APP_ORIGIN) return false;
      if (permission === 'notifications') return true;
      return permission === 'media' && ['audio','video'].includes(details?.mediaType);
    });
    createWindow();
    const voiceShortcutRegistered = globalShortcut.register('CommandOrControl+Shift+Space', () => {
      if (!mainWindow || mainWindow.isDestroyed()) createWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show(); mainWindow.focus();
        mainWindow.webContents.send('anubis:voice-shortcut');
      }
    });
    if (!voiceShortcutRegistered) console.warn('[ANUBIS] Voice shortcut Ctrl+Shift+Space could not be registered.');
  });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('before-quit', () => { if (releaseCheckTimer) clearInterval(releaseCheckTimer); if (previewPublisherTimer) clearInterval(previewPublisherTimer); previewDeviceToken = ''; globalShortcut.unregisterAll(); quitting = true; if (localTtsServer) localTtsServer.close(); stopManagedPocketTts(); if (computerAgentProcess && !computerAgentProcess.killed) { try { computerAgentProcess.kill(); } catch {} computerAgentProcess = null; } });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin' || quitting) app.quit(); });
}
