import * as THREE from 'three';
import { G, scene, player, type Overlay, APP_VERSION } from './state';
import { makeNPC } from '../world/factories';

// ============================================================
// МУЛЬТИПЛЕЕР через Radmin VPN (как в Minecraft):
// хост поднимает сервер (кнопка "Создать сервер"), друзья
// вводят его IP из сети Radmin и подключаются. Все видят
// друг друга в общей деревне; аватары синхронизируются 10 раз/с.
// ============================================================

const MP_PORT = 25565;

interface ElectronBridge {
  startServer: (port: number) => Promise<{ ok: boolean; port?: number; ips?: { addr: string; radmin: boolean }[]; error?: string }>;
  stopServer: () => Promise<{ ok: boolean }>;
}
declare global {
  interface Window { tropaMP?: ElectronBridge }
}

interface Remote {
  id: number;
  name: string;
  group: THREE.Group;
  tx: number; tz: number; tyaw: number;
  scene: string;
}

const remotes = new Map<number, Remote>();
let ws: WebSocket | null = null;
let myId = 0;
let isHostFlag = false;
let sendT = 0;
let onStart: (() => void) | null = null;
let msgHook: ((m: Record<string, unknown>) => void) | null = null;

// лог сетевых событий для автотеста коопа (?autotest в URL)
const ATLOG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('autotest');
function mplog(m: string): void {
  if (!ATLOG) return;
  console.log('MP ' + m);
  (window as unknown as { tropaLog?: (s: string) => void }).tropaLog?.('MP ' + m);
}

export const mpConnected = (): boolean => ws !== null && ws.readyState === WebSocket.OPEN;
export const mpIsHost = (): boolean => isHostFlag && mpConnected();
export const mpMyId = (): number => myId;

/** Сообщение всем другим игрокам (релей на сервере). */
export function mpSendMsg(obj: Record<string, unknown>): void { send(obj); }

/** Подписка на нестандартные сообщения (кооп-режим). */
export function setMpMessageHook(cb: ((m: Record<string, unknown>) => void) | null): void {
  msgHook = cb;
}

/** Позиции других игроков (для ИИ на хосте). */
export function getRemoteStates(): { id: number; x: number; z: number; scene: string }[] {
  const out: { id: number; x: number; z: number; scene: string }[] = [];
  for (const r of remotes.values()) out.push({ id: r.id, x: r.tx, z: r.tz, scene: r.scene });
  return out;
}

/** id подключённых игроков (без себя). */
export function getRemoteIds(): number[] {
  return [...remotes.keys()];
}

/** main.ts передаёт колбэк старта игры после подключения. */
export function initMultiplayer(startCb: () => void): void {
  onStart = startCb;
}

// ------------------------------------------------------------
// Аватар игрока: NPC + табличка с ником над головой
// ------------------------------------------------------------
const JACKETS = [0x5a4a6a, 0x4a5a3a, 0x6a4a3a, 0x3a4a5a, 0x7a5a4a, 0x8a4a4a];

function nameTag(name: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(12,10,8,0.65)';
  g.fillRect(0, 0, 256, 64);
  g.font = 'bold 30px sans-serif';
  g.fillStyle = '#ffd97a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 128, 34);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false
  }));
  sp.scale.set(1.7, 0.42, 1);
  sp.position.y = 2.1;
  return sp;
}

function makeAvatar(name: string): THREE.Group {
  const npc = makeNPC({
    jacket: JACKETS[(Math.random() * JACKETS.length) | 0],
    pants: 0x2b2b2b,
    hat: Math.random() < 0.4 ? 'cap' : undefined
  });
  npc.add(nameTag(name));
  return npc;
}

function addRemote(id: number, name: string): void {
  if (remotes.has(id)) return;
  const group = makeAvatar(name);
  group.visible = false;
  scene.add(group); // не в refs.world — переживает пересборку уровней
  remotes.set(id, { id, name, group, tx: 0, tz: 0, tyaw: 0, scene: 'village' });
}

function removeRemote(id: number): void {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.group);
  remotes.delete(id);
}

// ------------------------------------------------------------
// Протокол
// ------------------------------------------------------------
function handleMessage(m: Record<string, unknown>): void {
  const t = m.t as string;
  if (t === 'welcome') {
    mplog('welcome id=' + m.id + ' players=' + JSON.stringify(m.players || []));
    myId = m.id as number;
    for (const p of (m.players as { id: number; name: string; x: number; z: number; yaw: number; scene: string; ver?: string }[]) || []) {
      const r = addRemoteGet(p.id, p.name);
      if (r) { r.tx = p.x; r.tz = p.z; r.tyaw = p.yaw; r.scene = p.scene; }
      warnVersion(p.name, p.ver);
    }
    refreshPlayerList();
  } else if (t === 'join') {
    mplog('join id=' + m.id + ' name=' + m.name + ' ver=' + m.ver);
    addRemote(m.id as number, String(m.name || 'Игрок'));
    warnVersion(String(m.name || 'Игрок'), m.ver as string | undefined);
    refreshPlayerList();
  } else if (t === 'leave') {
    mplog('leave id=' + m.id);
    removeRemote(m.id as number);
    refreshPlayerList();
  } else if (t === 's') {
    const r = remotes.get(m.id as number);
    if (r) {
      r.tx = +(m.x as number) || 0; r.tz = +(m.z as number) || 0; r.tyaw = +(m.yaw as number) || 0;
      r.scene = String(m.scene || 'village');
    }
  }
  if (msgHook && t !== 'welcome') msgHook(m);
}

/** Чужая версия не совпадает — предупреждаем: старый exe ломает кооп. */
function warnVersion(name: string, ver: string | undefined): void {
  if (!ver || ver === APP_VERSION) return;
  setStatus('ВНИМАНИЕ: у ' + name + ' версия v' + ver + ', у тебя v' + APP_VERSION +
    ' — обновите игру, иначе кооп не заработает!');
}

function addRemoteGet(id: number, name: string): Remote | null {
  addRemote(id, name);
  return remotes.get(id) || null;
}

function send(obj: Record<string, unknown>): void {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

// ------------------------------------------------------------
// Подключение
// ------------------------------------------------------------
function connect(url: string, name: string, host = false): void {
  mpDisconnect();
  isHostFlag = host;
  try { ws = new WebSocket(url); } catch { setStatus('Не удалось подключиться'); return; }
  setStatus('Подключение...');
  ws.onopen = () => {
    mplog('open');
    send({ t: 'join', name, ver: APP_VERSION });
    setStatus('Подключено!');
    if (onStart) onStart(); // прячем меню, начинаем игру
  };
  ws.onerror = () => setStatus('Ошибка: сервер недоступен. Проверь IP и что хост запустил сервер.');
  ws.onclose = () => {
    mplog('close');
    if (ws && ws.readyState === WebSocket.CLOSED && remotes.size > 0) setStatus('Соединение потеряно');
    for (const id of [...remotes.keys()]) removeRemote(id);
    refreshPlayerList();
  };
  ws.onmessage = (ev) => {
    try { handleMessage(JSON.parse(ev.data as string)); } catch { /* мусор — игнор */ }
  };
}

/** Хост: поднимаем сервер в главном процессе Electron и подключаемся сами. */
export async function mpHost(name: string): Promise<void> {
  if (!window.tropaMP) {
    setStatus('Сервер можно создать только в приложении (exe). В браузере — только подключение.');
    return;
  }
  setStatus('Запускаю сервер...');
  const r = await window.tropaMP.startServer(MP_PORT);
  if (!r.ok) { setStatus('Не удалось запустить сервер: ' + (r.error || '?')); return; }
  isHostFlag = true;
  const radmin = (r.ips || []).find(i => i.radmin);
  const first = (r.ips || [])[0];
  const ip = radmin ? radmin.addr : first ? first.addr : '127.0.0.1';
  setStatus('Сервер запущен! Дай друзьям этот IP: ' + ip + ':' + r.port);
  connect('ws://127.0.0.1:' + r.port, name, true);
}

/** Гость: подключаемся к хосту по IP из Radmin VPN. */
export function mpJoin(ipPort: string, name: string): void {
  let ip = ipPort.trim();
  let port = MP_PORT;
  if (ip.includes(':')) { const [a, p] = ip.split(':'); ip = a; port = +p || MP_PORT; }
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) { setStatus('Введи IP хоста, например 26.14.2.7'); return; }
  connect(`ws://${ip}:${port}`, name);
}

export function mpDisconnect(): void {
  if (ws) {
    const old = ws;
    ws = null;
    try { old.close(); } catch { /* уже закрыт */ }
  }
  for (const id of [...remotes.keys()]) removeRemote(id);
  refreshPlayerList();
}

// ------------------------------------------------------------
// Панель мультиплеера
// ------------------------------------------------------------
function byId(id: string): HTMLElement { return document.getElementById(id)!; }

function setStatus(text: string): void { byId('mpStatus').textContent = text; }

function refreshPlayerList(): void {
  const ul = byId('mpPlayers') as HTMLUListElement;
  ul.innerHTML = '';
  for (const r of remotes.values()) {
    const li = document.createElement('li');
    li.textContent = r.name;
    ul.appendChild(li);
  }
}

export function openMpPanel(): void {
  byId('mp').classList.remove('hidden');
  G.overlay = 'mp' as Overlay;
  const saved = localStorage.getItem('svinopas_name');
  (byId('mpName') as HTMLInputElement).value = saved || 'Свинопас';
}

export function closeMpPanel(): void {
  byId('mp').classList.add('hidden');
  if (G.overlay === 'mp') G.overlay = null;
}

export function wireMpPanel(): void {
  byId('mpHost').addEventListener('click', () => {
    const name = (byId('mpName') as HTMLInputElement).value.trim() || 'Свинопас';
    localStorage.setItem('svinopas_name', name);
    void mpHost(name);
  });
  byId('mpJoin').addEventListener('click', () => {
    const name = (byId('mpName') as HTMLInputElement).value.trim() || 'Свинопас';
    localStorage.setItem('svinopas_name', name);
    const ip = (byId('mpIp') as HTMLInputElement).value;
    if (!ip.trim()) { setStatus('Введи IP хоста из Radmin VPN'); return; }
    mpJoin(ip, name);
  });
  byId('mpBack').addEventListener('click', () => closeMpPanel());
}

// ------------------------------------------------------------
// Апдейт в главном цикле: шлём своё состояние, тянем чужие аватары
// ------------------------------------------------------------
export function updateMultiplayer(dt: number): void {
  if (!mpConnected()) return;

  // своё состояние — 10 раз в секунду
  sendT -= dt;
  if (sendT <= 0) {
    sendT = 0.1;
    send({ t: 's', x: +player.x.toFixed(2), z: +player.z.toFixed(2), yaw: +player.yaw.toFixed(2), scene: G.state });
  }

  // чужие аватары: плавно едем к цели, видны только в той же сцене
  for (const r of remotes.values()) {
    const visible = r.scene === G.state;
    r.group.visible = visible;
    if (!visible) continue;
    const g = r.group;
    const dx = r.tx - g.position.x, dz = r.tz - g.position.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.02) {
      const k = Math.min(1, 10 * dt);
      g.position.x += dx * k;
      g.position.z += dz * k;
      let dy = r.tyaw - g.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      g.rotation.y += dy * k;
      // шагает, пока движется
      g.position.y = Math.abs(Math.sin(performance.now() * 0.008)) * 0.045;
    } else {
      g.position.y = 0;
    }
  }
}
