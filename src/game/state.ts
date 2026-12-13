import * as THREE from 'three';

// ============================================================
// ТИПЫ
// ============================================================
/** Версия клиента — рассылается в мультиплеере для проверки совместимости. */
export const APP_VERSION = '1.7.0';

export type GameState = 'title' | 'village' | 'ride' | 'city' | 'market' | 'chase' | 'escape' | 'coop';
export type Overlay = null | 'dialog' | 'choice' | 'ending' | 'fail' | 'reward'
  | 'settings' | 'console' | 'cheatpass' | 'cheatmenu' | 'mp' | 'inv' | 'loot';
export type GfxQuality = 'low' | 'med' | 'high';

/** Читы (открываются через консоль: L → cheat → пароль). */
export const cheats = { noclip: false, speed: false, ghost: false, god: false };
export type ChoiceContext = 'ataman' | 'merchant';
export type ChoiceValue = 'pay' | 'give' | 'refuse';

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; }
export interface Hole { x: number; z: number; hit: boolean; }

export interface RideData { holes: Hole[]; startZ: number; hitCd: number; speed: number; gateShown: boolean; }

export interface Guard {
  m: THREE.Group; lantern: THREE.Mesh;
  z: number; homeZ: number; dir: number; homeDir: number;
  z0: number; z1: number; speed: number;
  alert: number; warned: boolean; bribed: boolean;
}

export interface Bandit { m: THREE.Group; home?: THREE.Vector3; down: boolean; downT: number; cd: number; }
export interface FlyPig { m: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; t: number; target: Bandit; }
export interface Fight {
  bandits: Bandit[]; hp: number; pigCd: number; punchCd: number;
  flyPig: FlyPig | null; winT: number; banditCd: number; banditSp: number;
}

export interface ThrownSack { m: THREE.Mesh | null; vel: THREE.Vector3; life: number; }
export interface Chase { bandits: Bandit[]; sacks: number; thrown: ThrownSack[]; cd: number; winT: number; won: boolean; }

export interface CityData {
  obstacles: Box[]; lamps: THREE.Group[];
  ataman?: THREE.Group; kanalya?: THREE.Group; fitil?: THREE.Group; merchant?: THREE.Group;
  guards?: Guard[]; metGang?: boolean; marketMet?: boolean;
  winMats?: THREE.MeshLambertMaterial[];
}

// ============================================================
// РЕНДЕРЕР / СЦЕНА / КАМЕРА
// ============================================================
export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
document.getElementById('wrap')!.appendChild(renderer.domElement);

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 500);
camera.rotation.order = 'YXZ';

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ============================================================
// ГЛОБАЛЬНОЕ СОСТОЯНИЕ
// ============================================================
function loadNgp(): boolean {
  try {
    const v = sessionStorage.getItem('svinopas_ngp') === '1';
    sessionStorage.removeItem('svinopas_ngp');
    return v;
  } catch { return false; }
}

export const G = {
  state: 'title' as GameState,
  overlay: null as Overlay,
  t: 0,
  pigs: 3,
  money: 0,
  playerChoice: null as ChoiceValue | null,
  sayings: 0,
  sayingsGot: {} as Record<string, boolean>,
  catsFed: 0,
  gameStartT: null as number | null,
  choiceContext: 'ataman' as ChoiceContext,
  hitStop: 0,
  punchT: 0,
  shakeT: 0,
  jumpBufT: -1e9,
  lastGroundT: -1e9,
  cartSquashT: 0,
  ngp: loadNgp(),
  failRetry: null as null | (() => void)
};

export const player = { x: 0, z: 0, yaw: 0, pitch: 0, y: 1.7, vy: 0 };
export const baseY = () => (G.state === 'ride' ? 1.95 : 1.7);

export const refs = {
  world: null as THREE.Group | null,
  sky: null as THREE.Mesh | null,
  stars: null as THREE.Points | null,
  cart: null as THREE.Group | null,
  mother: null as THREE.Group | null,
  ride: null as RideData | null,
  city: null as CityData | null,
  fight: null as Fight | null,
  chase: null as Chase | null,
  chaseHand: null as THREE.Mesh | null
};

// ============================================================
// UI
// ============================================================
function byId(id: string): HTMLElement { return document.getElementById(id)!; }

export const ui = {
  title: byId('title'),
  dlg: byId('dlg'), dlgWho: byId('dlgWho'), dlgText: byId('dlgText'),
  choice: byId('choice'), choiceTitle: byId('choiceTitle'),
  ending: byId('ending'), endTitle: byId('endTitle'), endText: byId('endText'), endStats: byId('endStats'),
  fail: byId('fail'), failTitle: byId('failTitle'), failText: byId('failText'),
  reward: byId('reward'),
  hud: byId('hud'), hint: byId('hint'), cross: byId('cross'),
  hurt: byId('hurt'), fade: byId('fade'), floats: byId('floats'),
  againBtn: byId('againBtn'), ngpBtn: byId('ngpBtn'), bestLine: byId('bestLine')
};

// ============================================================
// ХЕЛПЕРЫ
// ============================================================
export function clearWorld(): void {
  if (refs.world) scene.remove(refs.world);
  refs.world = new THREE.Group();
  scene.add(refs.world);
}

export function fadeTo(cb: () => void): void {
  ui.fade.style.opacity = '1';
  setTimeout(() => { cb(); setTimeout(() => { ui.fade.style.opacity = '0'; }, 120); }, 680);
}

export function addFloat(text: string, color = '#ff9aa8'): void {
  const s = document.createElement('span');
  s.textContent = text;
  s.style.color = color;
  s.style.left = (36 + Math.random() * 26) + '%';
  s.style.top = (32 + Math.random() * 16) + '%';
  ui.floats.appendChild(s);
  setTimeout(() => s.remove(), 1500);
}

export function hurtFlash(): void {
  ui.hurt.style.transition = 'none';
  ui.hurt.style.opacity = '0.9';
  requestAnimationFrame(() => {
    ui.hurt.style.transition = 'opacity 0.6s';
    ui.hurt.style.opacity = '0';
  });
}

export function hideHudBits(): void { ui.hint.classList.add('hidden'); }

// ============================================================
// НАСТРОЙКИ ГРАФИКИ
// ============================================================
export function applyGfx(q: GfxQuality): void {
  try { localStorage.setItem('svinopas_gfx', q); } catch { /* приватный режим */ }
  if (q === 'high') {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
  } else if (q === 'med') {
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = true;
  } else {
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = false;
  }
  scene.traverse(o => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    (Array.isArray(m) ? m : [m]).forEach(mm => { mm.needsUpdate = true; });
  });
}

function loadGfx(): GfxQuality {
  try {
    const v = localStorage.getItem('svinopas_gfx');
    if (v === 'low' || v === 'med' || v === 'high') return v;
  } catch { /* приватный режим */ }
  return 'high';
}
applyGfx(loadGfx());

// ============================================================
// ЗАХВАТ МЫШИ: возврат после диалогов, подсказка при потере
// ============================================================
let hadLock = false;

export function relock(): void {
  if (document.pointerLockElement === renderer.domElement) return;
  try {
    // unadjustedMovement — без системного ускорения мыши
    const el = renderer.domElement as HTMLCanvasElement & {
      requestPointerLock: (o?: { unadjustedMovement: boolean }) => Promise<void> | undefined;
    };
    let p: Promise<void> | undefined;
    try { p = el.requestPointerLock({ unadjustedMovement: true }); }
    catch { p = el.requestPointerLock(); }
    if (p && p.catch) p.catch(() => { /* без жеста пользователя не выйдет — покажем подсказку */ });
  } catch { /* старые браузеры */ }
}

document.addEventListener('pointerlockchange', () => {
  hadLock = document.pointerLockElement === renderer.domElement;
});

export const hasLock = () => hadLock && document.pointerLockElement === renderer.domElement;
