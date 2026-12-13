// Главный процесс Electron: окно игры без браузера + сервер мультиплеера.
const { app, BrowserWindow, ipcMain, protocol } = require('electron');
const path = require('path');
const os = require('os');

// app:// — чтобы GLTFLoader мог fetch-ить модели из собранного приложения
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 800,
    minHeight: 500,
    title: 'Тропа свинопаса 3D',
    backgroundColor: '#0c0a08',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, preload: path.join(__dirname, 'preload.cjs') }
  });
  // отладочный флаг из аргументов прокидывается в страницу (?blob)
  const q = new URLSearchParams();
  if (process.argv.includes('--blob')) q.set('blob', '1');
  if (process.argv.includes('--autotest-host')) q.set('autotest', 'host');
  if (process.argv.includes('--autotest-guest')) q.set('autotest', 'guest');
  const qs = q.toString();
  win.loadURL('app://game/index.html' + (qs ? '?' + qs : ''));
}

// ============================================================
// МУЛЬТИПЛЕЕР: WebSocket-сервер (как LAN-сервер Minecraft).
// Хост запускает сервер, друзья подключаются по IP из Radmin VPN.
// ============================================================
let mpServer = null;

function localIPs() {
  const res = [];
  for (const name of Object.keys(os.networkInterfaces())) {
    for (const ni of os.networkInterfaces()[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) {
        res.push({ addr: ni.address, radmin: /radmin/i.test(name) });
      }
    }
  }
  // Radmin-адреса (26.x.x.x) — первыми
  res.sort((a, b) => (b.radmin ? 1 : 0) - (a.radmin ? 1 : 0));
  return res;
}

function mpBroadcast(wss, msg, exceptWs) {
  const raw = JSON.stringify(msg);
  for (const ws of wss.clients) {
    if (ws !== exceptWs && ws.readyState === 1) ws.send(raw);
  }
}

function mpSend(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function startServer(port) {
  return new Promise((resolve) => {
    if (mpServer) { resolve({ ok: false, error: 'Сервер уже запущен' }); return; }
    let WebSocketServer;
    try { WebSocketServer = require('ws').WebSocketServer; }
    catch { resolve({ ok: false, error: 'Не найден модуль ws' }); return; }

    const wss = new WebSocketServer({ port }, () => {
      resolve({ ok: true, port, ips: localIPs() });
    });
    const clients = new Map(); // ws -> { id, name, state }
    let nextId = 1;

    wss.on('connection', (ws) => {
      const id = nextId++;
      clients.set(ws, { id, name: 'Игрок ' + id, state: null });
      ws.on('message', (raw) => {
        let m;
        try { m = JSON.parse(raw.toString()); } catch { return; }
        const me = clients.get(ws);
        if (!me) return;
        if (m.t === 'join') {
          me.name = String(m.name || me.name).slice(0, 12);
          me.ver = String(m.ver || '?');
          const players = [];
          for (const c of clients.values()) {
            if (c !== me && c.state) players.push({ id: c.id, name: c.name, ver: c.ver || '?', ...c.state });
          }
          mpSend(ws, { t: 'welcome', id: me.id, players });
          mpBroadcast(wss, { t: 'join', id: me.id, name: me.name, ver: me.ver }, ws);
        } else if (m.t === 's') {
          me.state = {
            x: +m.x || 0, z: +m.z || 0, yaw: +m.yaw || 0,
            scene: String(m.scene || 'village')
          };
          mpBroadcast(wss, {
            t: 's', id: me.id, x: me.state.x, z: me.state.z,
            yaw: me.state.yaw, scene: me.state.scene
          }, ws);
        } else {
          // кооп-режим и прочие сообщения — просто релей всем остальным
          m.from = me.id;
          mpBroadcast(wss, m, ws);
        }
      });
      ws.on('close', () => {
        const c = clients.get(ws);
        clients.delete(ws);
        if (c) mpBroadcast(wss, { t: 'leave', id: c.id });
      });
      ws.on('error', () => {});
    });

    wss.on('error', (err) => {
      if (mpServer === wss) mpServer = null;
      try { wss.close(); } catch { /* уже закрыт */ }
      resolve({ ok: false, error: String(err.message || err) });
    });

    mpServer = wss;
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (!mpServer) { resolve({ ok: true }); return; }
    const wss = mpServer;
    mpServer = null;
    try {
      wss.close(() => resolve({ ok: true }));
      for (const ws of wss.clients) ws.terminate();
    } catch { resolve({ ok: true }); }
  });
}

ipcMain.handle('mp:start', (_e, port) => startServer(+port || 25565));
ipcMain.handle('mp:stop', () => stopServer());
ipcMain.on('dbg:log', (_e, msg) => {
  // userData доступен на запись и в упакованном приложении (asar — read-only)
  try { require('fs').appendFileSync(path.join(app.getPath('userData'), 'debug.log'), msg + '\n'); } catch { /* ignore */
  }
});

app.whenReady().then(() => {
  const fs = require('fs');
  const distRoot = path.join(__dirname, 'dist');
  const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon',
    '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
    '.woff': 'font/woff', '.woff2': 'font/woff2'
  };
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(distRoot, rel));
    if (!file.startsWith(distRoot)) return new Response('forbidden', { status: 403 });
    try {
      const data = fs.readFileSync(file); // fs в Electron читает и из asar
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());
