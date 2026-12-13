import * as THREE from 'three';
import { G, scene, camera, player, refs, addFloat, relock } from './state';
import { lam, makeNPC, skyDome, setHandsUp, attachWeapon, type HeldWeapon } from '../world/factories';
import { spawnModel, makeAnimated, getMergedGeometry, type AnimHandle } from '../world/models';
import { keys } from './movement';
import { resetAmbient, addFogCloud } from '../world/ambient';
import { sfx } from '../core/audio';
import {
  mpIsHost, mpMyId, mpSendMsg, setMpMessageHook, getRemoteStates, getRemoteIds, mpConnected
} from './multiplayer';

// ============================================================
// КООП-РЕЖИМ «ГОН СВИНЕЙ»: 1-4 игрока гонят свиней через
// огромный мир. По пути — железная дорога, враги с оружием
// 90-х (кастеты, арматура, кирпичи, револьверы), точки лута,
// магазины и заправки (можно купить или ограбить), дома,
// которые можно обновить. Нужда: голод и патроны.
// Огня по своим нет. Хост ведёт симуляцию, гости шлют действия.
// ============================================================

// ------------------------------------------------------------
// Детерминированный RNG (мир одинаков у всех из seed)
// ------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------
// Константы мира
// ------------------------------------------------------------
const WORLD_LEN = 700;       // длина пути (z: 10 -> -690)
const HALF_X = 58;           // границы ходьбы
const RAIL_Z = -350;         // железная дорога
const FARM_Z = -680;         // ферма (финиш)
const CORRAL_R = 14;         // радиус загона

type WType = 'fist' | 'knuckle' | 'rebar' | 'brick' | 'revolver';
const W_NAME: Record<WType, string> = {
  fist: 'Кулак', knuckle: 'Кастет', rebar: 'Арматура', brick: 'Кирпич', revolver: 'Револьвер'
};
const W_DMG: Record<WType, number> = { fist: 8, knuckle: 15, rebar: 22, brick: 18, revolver: 35 };
const W_RANGE: Record<WType, number> = { fist: 2.0, knuckle: 2.0, rebar: 2.5, brick: 40, revolver: 45 };

interface Enemy {
  id: number; type: 'brawler' | 'heavy' | 'thrower' | 'gunner' | 'civ_f' | 'civ_h';
  g: THREE.Group; x: number; z: number; yaw: number; hp: number; maxHp: number;
  homeX: number; homeZ: number; aggro: boolean; cd: number; dead: boolean;
  atkT: number;   // фаза замаха ближника (сек от начала атаки)
  aim: number;    // 0..1 — насколько стрелок поднял оружие
  strike: number; // сек до удара в конце замаха (-1 — не атакует)
  strikeTo: number; // кому наносится удар
}
interface Pig {
  id: number; g: THREE.Group; x: number; z: number; yaw: number;
  hp: number; safe: boolean; dead: boolean; wt: number; wx: number; wz: number;
}
// лут как в Rust: ящик с предметами, состав детерминирован seed'ом мира
type LootItem = 'scrap' | 'cloth' | 'medkit' | 'food' | 'ammo' | 'money';
interface ItemStack { item: LootItem; n: number; }
interface LootPoint { id: number; g: THREE.Group; x: number; z: number; looted: boolean; contents: ItemStack[]; }
interface Shop {
  id: number; x: number; z: number; kind: 'shop' | 'gas'; robbed: boolean;
  cashier: THREE.Group; rx: number; rz: number; // касса: позиция для interactions
}
interface House { id: number; g: THREE.Group; x: number; z: number; renovated: boolean; }
interface Base { id: number; x: number; z: number; charges: number; light: THREE.PointLight; }

let built = false;
let isCoopHost = false;
let hostId = 0;
let worldSeed = 1;
let sunRef: THREE.DirectionalLight | null = null;
let wildAnims: AnimHandle[] = [];

// состояние команды (синхронизирует хост)
let money = 60;
let foodStock = 2;
let ammoStock = 6;
let hunger = 100;
let hp = 100;

// инвентарь игрока
let has: Record<WType, boolean> = { fist: true, knuckle: false, rebar: false, brick: false, revolver: false };
let curW: WType = 'fist';
let attackCd = 0;
// личные ресурсы (как в Rust): металл, ткань, аптечки
let inv = { scrap: 0, cloth: 0, medkit: 1 };
const ITEM_NAME: Record<LootItem, string> = {
  scrap: 'металл', cloth: 'ткань', medkit: 'аптечка', food: 'еда', ammo: 'патроны', money: 'деньги'
};
let openLoot: LootPoint | null = null;

let enemies: Enemy[] = [];
let pigs: Pig[] = [];
let loots: LootPoint[] = [];
let shops: Shop[] = [];
let houses: House[] = [];
let bases: Base[] = [];
let obstacles: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
let nextEid = 1;
let bricks: { m: THREE.Mesh; vx: number; vy: number; vz: number; from: 'me' | 'them'; t: number }[] = [];
let foodT = 0;
let hurtFlashT = 0;
let stepT = 0;

// ------------------------------------------------------------
// Отладка коопа: ?autotest в URL — все сетевые события в debug.log
// ------------------------------------------------------------
const ATLOG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('autotest');
function atlog(m: string): void {
  if (!ATLOG) return;
  console.log('AT ' + m);
  (window as unknown as { tropaLog?: (s: string) => void }).tropaLog?.('AT ' + m);
}

// ------------------------------------------------------------
// Вспомогалки
// ------------------------------------------------------------
function addO(minX: number, maxX: number, minZ: number, maxZ: number): void {
  obstacles.push({ minX, maxX, minZ, maxZ });
}

function walkable(x: number, z: number): boolean {
  if (x < -HALF_X || x > HALF_X) return false;
  if (z > 10 || z < FARM_Z - 30) return false;
  for (const o of obstacles) {
    if (x + 0.4 > o.minX && x - 0.4 < o.maxX && z + 0.4 > o.minZ && z - 0.4 < o.maxZ) return false;
  }
  return true;
}

function moveXZ(o: { x: number; z: number }, dx: number, dz: number): void {
  if (walkable(o.x + dx, o.z)) o.x += dx;
  if (walkable(o.x, o.z + dz)) o.z += dz;
}

function face(g: THREE.Object3D, dx: number, dz: number): void {
  g.rotation.y = Math.atan2(-dx, -dz);
}

// ------------------------------------------------------------
// Постройка мира
// ------------------------------------------------------------
function makeTree(rnd: () => number, x: number, z: number, simple = false): THREE.Group {
  // видимые деревья — настоящие glTF-модели; «simple» — силуэты для стен по краям
  if (!simple) {
    const r = rnd();
    const key = r < 0.1 ? 'deadTree' : r < 0.3 ? 'pine1' : r < 0.5 ? 'pine2'
      : ['tree1', 'tree2', 'tree3'][(rnd() * 3) | 0];
    const m = spawnModel(key, 3 + rnd() * 1.8);
    if (m) {
      m.position.set(x, 0, z);
      m.rotation.y = rnd() * Math.PI * 2;
      return m;
    }
  }
  const g = new THREE.Group();
  const h = 2.6 + rnd() * 2.4;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, h, 7), lam({ color: 0x5e4026 }));
  trunk.position.y = h / 2; trunk.castShadow = true;
  g.add(trunk);
  // крона из двух-трёх ярусов — не «ёлочка-конус»
  const greens = [0x3f7a3a, 0x4c8c44, 0x5a9a48, 0x6aa34f];
  let cy = h * 0.75, cr = 1.25 + rnd() * 0.7;
  const layers = 2 + (rnd() * 2 | 0);
  for (let i = 0; i < layers; i++) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(cr, 1.6 + rnd() * 0.6, 8),
      lam({ color: greens[(rnd() * greens.length) | 0] }));
    cone.position.y = cy;
    cone.castShadow = true;
    g.add(cone);
    cy += 1.1 + rnd() * 0.4;
    cr *= 0.72;
  }
  g.position.set(x, 0, z);
  g.rotation.y = rnd() * Math.PI * 2;
  return g;
}

// куст с ягодами и пни — мелкая растительность (glTF, фолбэк процедурный)
function makeBush(rnd: () => number, x: number, z: number): THREE.Group {
  const r = rnd();
  const key = r < 0.4 ? 'bushFlowers' : r < 0.65 ? 'bush' : r < 0.85 ? 'fern' : 'flowers';
  const m = spawnModel(key, 0.5 + rnd() * 0.45);
  if (m) {
    m.position.set(x, 0, z);
    m.rotation.y = rnd() * Math.PI * 2;
    return m;
  }
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + rnd() * 0.25, 1),
      lam({ color: [0x44723a, 0x527d3a, 0x3d6b35][(rnd() * 3) | 0] }));
    b.position.set((rnd() - 0.5) * 0.5, 0.25 + rnd() * 0.2, (rnd() - 0.5) * 0.5);
    b.castShadow = true;
    g.add(b);
  }
  if (rnd() < 0.4) {
    for (let i = 0; i < 4; i++) {
      const berry = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5), lam({ color: 0xc23b4e }));
      berry.position.set((rnd() - 0.5) * 0.7, 0.45 + rnd() * 0.2, (rnd() - 0.5) * 0.7);
      g.add(berry);
    }
  }
  g.position.set(x, 0, z);
  return g;
}

// ------------------------------------------------------------
// Заходимые магазины и заправки: стены с дверным проёмом,
// внутри — пол, прилавок, касса и кассир. Двери — со стороны дороги.
// ------------------------------------------------------------
function makeShopMesh(kind: 'shop' | 'gas', x: number, z: number, sign: number):
  { g: THREE.Group; cashier: THREE.Group; rx: number; rz: number } {
  const g = new THREE.Group();
  const doorSide = x < 0 ? 1 : -1; // 1 — дверь на восточной стене (здание левее дороги)
  const cashier = makeNPC({ jacket: 0x2e5a8a, pants: 0x22262e, hat: 'cap' });
  let rx = x, rz = z;

  if (kind === 'shop') {
    const W = 9, D = 6, H = 4.2, T = 0.4, DW = 1.8; // DW — ширина проёма
    const wallMat = lam({ color: 0xb8a888 });
    const seg = (w: number, d: number, px: number, pz: number): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wallMat);
      m.position.set(px, H / 2, pz);
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
      addO(x + px - w / 2, x + px + w / 2, z + pz - d / 2, z + pz + d / 2);
    };
    // пол
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.4, D - 0.4), lam({ color: 0x6a5a44 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.02; floor.receiveShadow = true;
    g.add(floor);
    // задняя (от дороги) и поперечные стены
    seg(T, D, -doorSide * (W / 2 - T / 2), 0);
    seg(W, T, 0, -D / 2 + T / 2);
    seg(W, T, 0, D / 2 - T / 2);
    // стена со стороны дороги с проёмом (проём — без коллизии)
    const sideW = (D - DW) / 2;
    seg(T, sideW, doorSide * (W / 2 - T / 2), -(DW / 2 + sideW / 2));
    seg(T, sideW, doorSide * (W / 2 - T / 2), DW / 2 + sideW / 2);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(T, H - 2.2, DW), wallMat);
    lintel.position.set(doorSide * (W / 2 - T / 2), 2.2 + (H - 2.2) / 2, 0);
    g.add(lintel);
    // крыша и вывеска над дверью
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.4, D + 0.6), lam({ color: 0x5a3a20 }));
    roof.position.y = H + 0.2; roof.castShadow = true;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.1, 7), lam({ color: sign }));
    board.position.set(doorSide * (W / 2 + 0.12), 3.5, 0);
    g.add(roof, board);
    // прилавок у задней стены + касса на нём
    const cX = -doorSide * (W / 2 - 1.0);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(1, 0.95, 3.6), lam({ color: 0x5a4028 }));
    counter.position.set(cX, 0.48, 0); counter.castShadow = true;
    const reg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.6), lam({ color: 0x2a2a2e }));
    reg.position.set(cX, 1.13, -0.9);
    const btn = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.3), lam({ color: 0x8a8a92 }));
    btn.position.set(cX, 1.34, -0.9);
    g.add(counter, reg, btn);
    addO(x + cX - 0.5, x + cX + 0.5, z - 1.8, z + 1.8);
    rx = x + cX; rz = z - 0.9;
    // кассир за прилавком, лицом к двери
    cashier.position.set(-doorSide * (W / 2 - 0.5), 0, -0.9);
    cashier.rotation.y = -doorSide * Math.PI / 2;
    g.add(cashier);
    // тёплый свет внутри — крыша отбрасывает тень
    const lamp = new THREE.PointLight(0xffe0b0, 5, 13, 1.6);
    lamp.position.set(0, 3.4, 0);
    g.add(lamp);
  } else {
    // заправка: навес на столбах + заходимый киоск с кассой
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(12, 0.5, 8), lam({ color: 0xc23b2e }));
    canopy.position.y = 4.4; canopy.castShadow = true;
    g.add(canopy);
    for (const px of [-5, 5]) for (const pz of [-3, 3]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.4, 6), lam({ color: 0x8a8a92 }));
      p.position.set(px, 2.2, pz);
      g.add(p);
      addO(x + px - 0.3, x + px + 0.3, z + pz - 0.3, z + pz + 0.3);
    }
    // колонки
    for (const px of [-2.4, 2.4]) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.4, 0.5), lam({ color: 0xc23b2e }));
      pump.position.set(px, 0.7, 0);
      g.add(pump);
      addO(x + px - 0.5, x + px + 0.5, z - 0.5, z + 0.5);
    }
    // киоск 5×4, дверь со стороны дороги
    const KW = 5, KD = 4, KH = 3, kz = 5.5, T = 0.3, DW = 1.6;
    const wallMat = lam({ color: 0xd8d0c0 });
    const seg = (w: number, d: number, px: number, pz: number): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, KH, d), wallMat);
      m.position.set(px, KH / 2, pz);
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
      addO(x + px - w / 2, x + px + w / 2, z + kz + pz - d / 2, z + kz + pz + d / 2);
    };
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(KW - 0.3, KD - 0.3), lam({ color: 0x6a5a44 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.02, kz); floor.receiveShadow = true;
    g.add(floor);
    seg(KW, T, 0, -KD / 2 + T / 2);
    seg(T, KD, -doorSide * (KW / 2 - T / 2), 0);
    const sideW = (KD - DW) / 2;
    seg(T, sideW, doorSide * (KW / 2 - T / 2), -(DW / 2 + sideW / 2));
    seg(T, sideW, doorSide * (KW / 2 - T / 2), DW / 2 + sideW / 2);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(T, KH - 2.1, DW), wallMat);
    lintel.position.set(doorSide * (KW / 2 - T / 2), 2.1 + (KH - 2.1) / 2, 0);
    // крыша киоска и вывеска
    const kroof = new THREE.Mesh(new THREE.BoxGeometry(KW + 0.4, 0.3, KD + 0.4), lam({ color: 0x8a2a20 }));
    kroof.position.set(0, KH + 0.15, kz);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, 4.4), lam({ color: 0xc23b2e }));
    board.position.set(doorSide * (KW / 2 + 0.12), 3.4, kz);
    g.add(lintel, kroof, board);
    // прилавок + касса + кассир
    const cX = -doorSide * (KW / 2 - 0.7);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.95, 2.6), lam({ color: 0x5a4028 }));
    counter.position.set(cX, 0.48, kz); counter.castShadow = true;
    const reg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.6), lam({ color: 0x2a2a2e }));
    reg.position.set(cX, 1.13, kz - 0.7);
    const btn = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.3), lam({ color: 0x8a8a92 }));
    btn.position.set(cX, 1.34, kz - 0.7);
    g.add(counter, reg, btn);
    addO(x + cX - 0.45, x + cX + 0.45, z + kz - 1.3, z + kz + 1.3);
    rx = x + cX; rz = z + kz - 0.7;
    cashier.position.set(-doorSide * (KW / 2 - 0.35), 0, kz - 0.7);
    cashier.rotation.y = -doorSide * Math.PI / 2;
    g.add(cashier);
    const lamp = new THREE.PointLight(0xffe0b0, 4, 10, 1.6);
    lamp.position.set(0, 2.6, kz);
    g.add(lamp);
  }
  g.position.set(x, 0, z);
  return { g, cashier, rx, rz };
}

// Заходимый дом: дверной проём со стороны дороги, внутри — мебель
function makeHouse(x: number, z: number, renovated: boolean): THREE.Group {
  const g = new THREE.Group();
  const doorSide = x < 0 ? 1 : -1;
  const wallC = renovated ? 0xd8c8a0 : 0x7a6a58;
  const roofC = renovated ? 0x8a4a2a : 0x4a4038;
  const W = 7, D = 5.4, H = 3.2, T = 0.35, DW = 1.6;
  const wallMat = lam({ color: wallC });
  const seg = (w: number, d: number, px: number, pz: number): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wallMat);
    m.position.set(px, H / 2, pz);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
    addO(x + px - w / 2, x + px + w / 2, z + pz - d / 2, z + pz + d / 2);
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.4, D - 0.4), lam({ color: 0x6a5a44 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.02; floor.receiveShadow = true;
  g.add(floor);
  seg(T, D, -doorSide * (W / 2 - T / 2), 0);
  seg(W, T, 0, -D / 2 + T / 2);
  seg(W, T, 0, D / 2 - T / 2);
  const sideW = (D - DW) / 2;
  seg(T, sideW, doorSide * (W / 2 - T / 2), -(DW / 2 + sideW / 2));
  seg(T, sideW, doorSide * (W / 2 - T / 2), DW / 2 + sideW / 2);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(T, H - 2.1, DW), wallMat);
  lintel.position.set(doorSide * (W / 2 - T / 2), 2.1 + (H - 2.1) / 2, 0);
  g.add(lintel);
  // двускатная крыша (визуал)
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.8, 1.8, 4), lam({ color: roofC }));
  roof.position.y = H + 0.9; roof.rotation.y = Math.PI / 4;
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.9, 0.9), lam({ color: renovated ? 0x6a3a1a : 0x2a221a }));
  door.position.set(doorSide * (W / 2 + 0.04), 0.95, DW / 2 + 0.55);
  door.rotation.y = Math.PI / 2; // открытая настежь
  g.add(roof, door);
  // окна на фасаде
  for (const wz of [-1.6]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 1),
      lam({ color: renovated ? 0xffe9a8 : 0x14100c, emissive: renovated ? 0x665522 : 0x000000 }));
    win.position.set(doorSide * (W / 2 + 0.02), 1.9, wz);
    g.add(win);
  }
  // мебель: стол, печь, кровать
  const table = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.8, 0.9), lam({ color: 0x5a4028 }));
  table.position.set(-doorSide * (W / 2 - 1.1), 0.4, -D / 2 + 1.0); table.castShadow = true;
  const stove = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.9), lam({ color: 0x6a6a6a }));
  stove.position.set(-doorSide * (W / 2 - 0.8), 0.55, D / 2 - 0.8); stove.castShadow = true;
  const bed = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.45, 0.95), lam({ color: 0x8a3a3a }));
  bed.position.set(doorSide * (W / 2 - 1.2), 0.23, -D / 2 + 0.85); bed.castShadow = true;
  g.add(table, stove, bed);
  addO(x - doorSide * (W / 2 - 1.1) - 0.65, x - doorSide * (W / 2 - 1.1) + 0.65, z - D / 2 + 0.55, z - D / 2 + 1.45);
  addO(x - doorSide * (W / 2 - 0.8) - 0.45, x - doorSide * (W / 2 - 0.8) + 0.45, z + D / 2 - 1.25, z + D / 2 - 0.35);
  g.userData.bodyMat = wallMat;
  g.userData.roofMat = roof.material as THREE.Material;
  // свет внутри
  const lamp = new THREE.PointLight(0xffd9a0, renovated ? 4 : 2, 9, 1.8);
  lamp.position.set(0, 2.6, 0);
  g.add(lamp);
  g.position.set(x, 0, z);
  return g;
}

// Ящик с лутом в духе Rust: деревянный, с металлическими полосами
function makeLootCrate(color: number, band: number): { g: THREE.Group; lid: THREE.Mesh } {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.6, 0.75), lam({ color }));
  base.position.y = 0.3; base.castShadow = true;
  g.add(base);
  for (const by of [0.12, 0.48]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.09, 0.09, 0.79), lam({ color: band }));
    b.position.y = by;
    g.add(b);
  }
  const vb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.62, 0.79), lam({ color: band }));
  vb.position.set(0, 0.3, 0);
  g.add(vb);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.1, 0.82), lam({ color }));
  lid.position.set(0, 0.65, 0);
  lid.castShadow = true;
  g.add(lid);
  return { g, lid };
}

// Состав ящика детерминирован seed'ом мира — одинаков у всех игроков
function genLoot(seed: number, id: number): ItemStack[] {
  const r = mulberry32((seed ^ Math.imul(id + 1, 2654435761)) >>> 0);
  const stacks: ItemStack[] = [];
  const n = 2 + ((r() * 3) | 0); // 2-4 предмета
  const table: { item: LootItem; w: number; min: number; max: number }[] = [
    { item: 'scrap', w: 24, min: 4, max: 14 },
    { item: 'cloth', w: 20, min: 2, max: 8 },
    { item: 'food', w: 16, min: 1, max: 2 },
    { item: 'ammo', w: 18, min: 3, max: 9 },
    { item: 'money', w: 14, min: 10, max: 45 },
    { item: 'medkit', w: 8, min: 1, max: 1 }
  ];
  const total = table.reduce((s, t) => s + t.w, 0);
  for (let i = 0; i < n; i++) {
    let roll = r() * total;
    for (const t of table) {
      roll -= t.w;
      if (roll <= 0) {
        stacks.push({ item: t.item, n: t.min + ((r() * (t.max - t.min + 1)) | 0) });
        break;
      }
    }
  }
  return stacks;
}

function buildCoopWorld(seed: number): void {
  const rnd = mulberry32(seed);
  const world = new THREE.Group();
  refs.world = world;
  scene.add(world);

  // земля и дорога
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF_X * 2 + 60, WORLD_LEN + 80), lam({ color: 0x7d8a4f }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, 10 - (WORLD_LEN + 80) / 2 + 40);
  ground.receiveShadow = true;
  world.add(ground);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(9, WORLD_LEN), lam({ color: 0x6a6460 }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.02, 10 - WORLD_LEN / 2);
  world.add(road);
  // разметка
  for (let z = 0; z > -WORLD_LEN; z -= 8) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 3), lam({ color: 0xd8d0b8 }));
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, 0.03, -z + 5);
    world.add(dash);
  }

  // железная дорога
  const railY = 0.25;  for (const rx of [-1.9, 1.9]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, WORLD_LEN + 40), lam({ color: 0x6a6a70 }));
    rail.position.set(rx, railY, 10 - (WORLD_LEN + 40) / 2);
    world.add(rail);
  }
  // шпалы одним InstancedMesh — иначе сотни мешей
  const tieCount = Math.floor((WORLD_LEN + 30) / 1.4);
  const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(4.6, 0.12, 0.35), lam({ color: 0x5a4630 }), tieCount);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < tieCount; i++) {
    m4.setPosition(0, 0.12, 8 - i * 1.4);
    ties.setMatrixAt(i, m4);
  }
  world.add(ties);
  // товарный поезд (декорация)
  for (let i = 0; i < 7; i++) {
    const car = new THREE.Mesh(new THREE.BoxGeometry(3, 3.2, 11), lam({ color: [0x7a3a2a, 0x3a5a3a, 0x5a5a6a][i % 3] }));
    car.position.set(0, 1.85, RAIL_Z + 7 - i * 11.6);
    car.castShadow = true;
    world.add(car);
  }
  // коллизия поезда точно по вагонам (x ±1.7, z от носа до хвоста), а не стеной перед ним
  addO(-1.7, 1.7, RAIL_Z - 68.5, RAIL_Z + 13);
  // переезд
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 0.3), lam({ color: 0xd8d0b8 }));
  cross.position.set(6, 0.8, RAIL_Z + 3);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.12), lam({ color: 0xc23b2e }));
  stripe.position.set(6, 1.9, RAIL_Z + 3);
  world.add(cross, stripe);

  // ферма-финиш
  const barn = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 7), lam({ color: 0x8a3a2a }));
  barn.position.set(-14, 2.5, FARM_Z - 6); barn.castShadow = true;
  const barnRoof = new THREE.Mesh(new THREE.ConeGeometry(6.4, 2.4, 4), lam({ color: 0x4a2a1a }));
  barnRoof.position.set(-14, 6.2, FARM_Z - 6); barnRoof.rotation.y = Math.PI / 4;
  world.add(barn, barnRoof);
  addO(-19, -9, FARM_Z - 9.6, FARM_Z - 2.4);
  // загон
  const fenceMat = lam({ color: 0x8a6a40 });
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
    if (Math.abs(Math.sin(a)) < 0.35 && Math.cos(a) > 0) continue; // проём с дороги
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.2, 0.16), fenceMat);
    post.position.set(Math.cos(a) * CORRAL_R, 0.6, FARM_Z + Math.sin(a) * CORRAL_R);
    world.add(post);
  }

  // здания: магазины, заправки, дома
  shops = [];
  houses = [];
  const shopDefs: { x: number; z: number; kind: 'shop' | 'gas' }[] = [
    { x: -11, z: -120, kind: 'shop' }, { x: 12, z: -260, kind: 'gas' },
    { x: -12, z: -430, kind: 'gas' }, { x: 11, z: -540, kind: 'shop' }
  ];
  shopDefs.forEach((d, i) => {
    const parts = makeShopMesh(d.kind, d.x, d.z, [0x2e6a3a, 0xc23b2e, 0xc23b2e, 0x2e5a8a][i]);
    world.add(parts.g);
    shops.push({ id: i, x: d.x, z: d.z, kind: d.kind, robbed: false, cashier: parts.cashier, rx: parts.rx, rz: parts.rz });
  });
  const houseDefs: { x: number; z: number }[] = [
    { x: 12, z: -70 }, { x: -13, z: -170 }, { x: 13, z: -330 },
    { x: -12, z: -480 }, { x: 12, z: -620 }
  ];
  houseDefs.forEach((d, i) => {
    const g = makeHouse(d.x, d.z, false);
    world.add(g);
    houses.push({ id: i, g, x: d.x, z: d.z, renovated: false });
  });

  // зоны без травы/кустов/камней — футпринты зданий с запасом, чтобы не лезли внутрь
  const noNature: { x1: number; x2: number; z1: number; z2: number }[] = [];
  const addNo = (cx: number, cz: number, hw: number, hd: number) =>
    noNature.push({ x1: cx - hw, x2: cx + hw, z1: cz - hd, z2: cz + hd });
  for (const d of shopDefs) {
    if (d.kind === 'shop') addNo(d.x, d.z, 5.7, 4.2);
    else addNo(d.x, d.z + 5.5, 3.7, 3.2); // павильон заправки
  }
  for (const d of houseDefs) addNo(d.x, d.z, 4.7, 3.9);
  addNo(-26, RAIL_Z - 26, 14.2, 10.2); // завод
  addNo(-14, FARM_Z - 6, 6.2, 4.7); // амбар
  const natureBlocked = (x: number, z: number) =>
    noNature.some(r => x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2);

  // ---- БОЛЬШОЙ ЗАВОД у железной дороги: лут, трупы, враги ----
  const fx = -26, fz = RAIL_Z - 26; // корпус левее дороги у переезда
  const fw = 26, fd = 18, fh = 7;
  const wallMat = lam({ color: 0x8a7a68 });
  const makeWall = (w: number, h: number, d: number, px: number, pz: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    m.position.set(fx + px, h / 2, fz + pz);
    m.castShadow = true; m.receiveShadow = true;
    world.add(m);
    addO(fx + px - w / 2, fx + px + w / 2, fz + pz - d / 2, fz + pz + d / 2);
  };
  // задняя и боковые стены; передняя — с широкими воротами
  makeWall(fw, fh, 0.6, 0, -fd / 2);
  makeWall(0.6, fh, fd, -fw / 2, 0);
  makeWall(0.6, fh, fd, fw / 2, 0);
  makeWall(fw * 0.28, fh, 0.6, -fw * 0.36, fd / 2);
  makeWall(fw * 0.28, fh, 0.6, fw * 0.36, fd / 2);
  // крыша с дырой-атриумом
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(fw, 0.4, fd * 0.42), lam({ color: 0x5a4c40 }));
  roofL.position.set(fx, fh, fz - fd * 0.29);
  const roofR = new THREE.Mesh(new THREE.BoxGeometry(fw, 0.4, fd * 0.42), lam({ color: 0x5a4c40 }));
  roofR.position.set(fx, fh, fz + fd * 0.29);
  world.add(roofL, roofR);
  // пол
  const factoryFloor = new THREE.Mesh(new THREE.PlaneGeometry(fw - 1, fd - 1), lam({ color: 0x55504a }));
  factoryFloor.rotation.x = -Math.PI / 2;
  factoryFloor.position.set(fx, 0.03, fz);
  factoryFloor.receiveShadow = true;
  world.add(factoryFloor);
  // трубы и колонны
  for (const px of [-8, 0, 8]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, fh, 8), lam({ color: 0x6a6058 }));
    col.position.set(fx + px, fh / 2, fz);
    col.castShadow = true;
    world.add(col);
    addO(fx + px - 0.7, fx + px + 0.7, fz - 0.7, fz + 0.7);
  }
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.2, 12, 10), lam({ color: 0x7a4a3a }));
  chimney.position.set(fx - fw / 2 + 2, 6, fz - fd / 2 + 2);
  chimney.castShadow = true;
  world.add(chimney);
  // трупы — те, кто не дошёл
  for (let i = 0; i < 5; i++) {
    const corpse = makeNPC({ jacket: 0x4a3a3a, pants: 0x2a2222 });
    corpse.position.set(fx + (rnd() - 0.5) * (fw - 8), 0.25, fz + (rnd() - 0.5) * (fd - 6));
    corpse.rotation.z = Math.PI / 2;
    corpse.rotation.y = rnd() * Math.PI * 2;
    const blood = new THREE.Mesh(new THREE.CircleGeometry(0.8 + rnd() * 0.5, 10), lam({ color: 0x5a1414 }));
    blood.rotation.x = -Math.PI / 2;
    blood.position.set(corpse.position.x, 0.04, corpse.position.z);
    world.add(corpse, blood);
  }
  // враги внутри
  for (let i = 0; i < 3; i++) {
    spawnEnemy(['brawler', 'gunner', 'heavy'][i] as Enemy['type'],
      fx + (rnd() - 0.5) * 14, fz + (rnd() - 0.5) * 10, rnd);
  }

  // ---- БАЗЫ ОТДЫХА: костёр, лавки и ящик с алкашкой ----
  bases = [];
  const baseZ = [-150, -350, -560];
  baseZ.forEach((bz, i) => {
    const bx = 6 + i * 2;
    const g = new THREE.Group();
    const fire = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.9, 6), lam({ color: 0xe07a2a, emissive: 0xa03a10 }));
    fire.position.y = 0.35;
    const logs = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 7), lam({ color: 0x4a3420 }));
    logs.rotation.x = Math.PI / 2; logs.position.y = 0.1;
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.9), lam({ color: 0x6a5a3a }));
    crate.position.set(1.2, 0.4, 0); crate.castShadow = true;
    for (let b = 0; b < 3; b++) {
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.34, 6), lam({ color: 0x4a7a52, emissive: 0x1a3020 }));
      bottle.position.set(1.2 + (b - 1) * 0.22, 0.88, 0);
      g.add(bottle);
    }
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.4), lam({ color: 0x5a4028 }));
    bench.position.set(-1, 0.45, 0.9);
    const light = new THREE.PointLight(0xff9a4a, 6, 9);
    light.position.set(0, 1, 0);
    g.add(fire, logs, crate, bench, light);
    g.position.set(bx, 0, bz);
    world.add(g);
    bases.push({ id: i, x: bx, z: bz, charges: 5, light });
  });

  // декор: деревья (со стволами-коллизиями), кусты, столбы, билборды, машины.
  // У железной дороги (рельсы x ±1.9, шпалы до x ±2.3) и на дороге (|x|<4.5)
  // растительности нет — рельсы должны быть чистыми.
  for (let i = 0; i < 160; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = side * (9 + rnd() * 44);
    const z = 5 - rnd() * (WORLD_LEN - 30);
    world.add(makeTree(rnd, x, z));
    addO(x - 0.4, x + 0.4, z - 0.4, z + 0.4);
  }
  for (let i = 0; i < 120; i++) {
    const x = (rnd() - 0.5) * (HALF_X * 2 - 8);
    const z = 5 - rnd() * (WORLD_LEN - 30);
    if (Math.abs(x) < 6 || natureBlocked(x, z)) continue; // не на рельсах, дороге и в зданиях
    world.add(makeBush(rnd, x, z));
  }
  // валуны и грибы у дороги; камни — с коллизией, сквозь них не пройти
  for (let i = 0; i < 26; i++) {
    const isRock = rnd() < 0.6;
    const s = isRock ? 0.5 + rnd() * 0.8 : 0.22 + rnd() * 0.16;
    const side = rnd() < 0.5 ? -1 : 1;
    const x = side * (7 + rnd() * 33);
    const z = 5 - rnd() * (WORLD_LEN - 30);
    if (natureBlocked(x, z)) continue; // не в зданиях
    const m = spawnModel(isRock ? 'rock' : 'mushroom', s);
    if (!m) break;
    m.position.set(x, 0, z);
    m.rotation.y = rnd() * Math.PI * 2;
    world.add(m);
    if (isRock) {
      const r = 0.55 * s + 0.15;
      addO(x - r, x + r, z - r, z + r);
    }
  }
  // живность: коровы, олени, лисы (модели Quaternius, idle-анимации)
  wildAnims = [];
  const wildDef: [string, number, number, number, string][] = [
    ['cow', 1.55, 14, 18, 'Eating'],
    ['cow', 1.5, -12, -95, 'Idle'],
    ['deer', 1.75, 16, -190, 'Idle'],
    ['deer', 1.8, -14, -330, 'Idle'],
    ['fox', 0.62, 9, -260, 'Idle'],
    ['fox', 0.6, -9, -480, 'Idle']
  ];
  for (const [key, h, wx, wz, clip] of wildDef) {
    const a = makeAnimated(key, h);
    if (!a) continue;
    a.group.position.set(wx + (rnd() - 0.5) * 4, 0, wz);
    a.group.rotation.y = rnd() * Math.PI * 2;
    if (a.has(clip)) a.play(clip, 0.5);
    world.add(a.group);
    wildAnims.push(a);
  }
  // живая трава: инстансы CC0-модели Grass_Common_Tall (пак Quaternius).
  // На рельсах (|x|<2.5), шпалах и дороге (|x|<4.5) травы нет — чисто |x|<5.5
  const grassCount = 3600;
  const tuft = getMergedGeometry('grassTuft');
  const grassGeo = tuft ? tuft.geo : new THREE.PlaneGeometry(0.55, 0.4);
  const grassMat = new THREE.MeshLambertMaterial({
    map: tuft ? tuft.map : null, color: 0xffffff,
    side: THREE.DoubleSide, alphaTest: tuft ? 0.45 : 0
  });
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
  const gColor = new THREE.Color();
  const gM4 = new THREE.Matrix4();
  const gEuler = new THREE.Euler();
  const gQuat = new THREE.Quaternion();
  const gPos = new THREE.Vector3();
  const gScale = new THREE.Vector3();
  const baseH = tuft ? tuft.h : 0.4;
  for (let i = 0; i < grassCount; i++) {
    let gx = 0, gz = 0;
    do {
      gx = (rnd() - 0.5) * (HALF_X * 2 - 4);
      gz = 8 - rnd() * (WORLD_LEN - 20);
    } while (Math.abs(gx) < 5.5 || natureBlocked(gx, gz));
    const target = tuft ? (0.25 + rnd() * 0.35) : (0.28 + rnd() * 0.32); // итоговая высота, м
    const s = target / baseH;
    const sy = s * (0.8 + rnd() * 0.6);
    gPos.set(gx, 0, gz);
    gEuler.set(0, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.25);
    gQuat.setFromEuler(gEuler);
    gScale.set(s, sy, s);
    gM4.compose(gPos, gQuat, gScale);
    grass.setMatrixAt(i, gM4);
    gColor.setHSL(0.22 + rnd() * 0.06, 0.35 + rnd() * 0.2, 0.62 + rnd() * 0.25);
    grass.setColorAt(i, gColor);
  }
  grass.frustumCulled = false; // инстансы на 700 м — не даём целиком выпасть из кадра
  world.add(grass);
  for (let z = -20; z > -WORLD_LEN; z -= 26) {
    for (const px of [-7.5, 7.5]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 7, 6), lam({ color: 0x4a3a28 }));
      pole.position.set(px, 3.5, z);
      const crossbar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.1), lam({ color: 0x4a3a28 }));
      crossbar.position.set(px, 6.6, z);
      world.add(pole, crossbar);
    }
  }
  for (let i = 0; i < 8; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = side * 8, z = -40 - rnd() * (WORLD_LEN - 120);
    const wreck = new THREE.Group();
    const bodyCol = [0x8a4a3a, 0x4a5a6a, 0x6a6a5a, 0x7a5a2a][(rnd() * 4) | 0];
    const body = new THREE.Mesh(new THREE.BoxGeometry(2, 0.75, 4.4), lam({ color: bodyCol }));
    body.position.y = 0.72; body.castShadow = true;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.65, 2.1), lam({ color: bodyCol }));
    cab.position.set(0, 1.35, -0.3); cab.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 2.0), lam({ color: 0x1a222a }));
    glass.position.set(0, 1.42, -0.3);
    // колёса
    for (const wx of [-1, 1]) for (const wz of [-1.5, 1.5]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.26, 10), lam({ color: 0x1c1c1e }));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx * 0.95, 0.36, wz);
      wreck.add(wheel);
    }
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.2), lam({ color: 0x9a9aa0 }));
    bumper.position.set(0, 0.45, 2.25);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 1.4), lam({ color: 0x6a4a3a }));
    hood.position.set(0, 1.02, 1.3); // ржавый капот
    wreck.add(body, cab, glass, bumper, hood);
    wreck.position.set(x, 0, z);
    wreck.rotation.y = rnd() * Math.PI;
    world.add(wreck);
    addO(x - 2.4, x + 2.4, z - 2.4, z + 2.4);
  }
  // билборды 90-х
  for (let i = 0; i < 4; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -90 - i * 160;
    const bb = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 0.3), lam({ color: [0xd8b858, 0x7ab8e8, 0xe8709a, 0x9ad89a][i] }));
    board.position.y = 5;
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4, 0.3), lam({ color: 0x4a3a28 }));
    leg1.position.set(-2.5, 2, 0);
    const leg2 = leg1.clone(); leg2.position.x = 2.5;
    bb.add(board, leg1, leg2);
    bb.position.set(side * 10, 0, z);
    bb.rotation.y = side * -Math.PI / 2;
    world.add(bb);
  }

  // туман (тот же сайлен-хилловский) + небо и свет
  scene.fog = new THREE.FogExp2(0xcfc8bc, 0.0075);
  refs.sky = skyDome('#8fb4cc', '#d8ccb8', '#cfc8bc');
  world.add(refs.sky);
  world.add(new THREE.HemisphereLight(0xcfe0e8, 0x7a8a4a, 0.95));
  const sun = new THREE.DirectionalLight(0xffe8c0, 2.0);
  sun.position.set(-25, 45, 15);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -50; sun.shadow.camera.right = 50;
  sun.shadow.camera.top = 50; sun.shadow.camera.bottom = -50;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 160;
  world.add(sun);
  world.add(sun.target);
  sunRef = sun;

  // маскировка лысых краёв карты: стены деревьев + клубы тумана
  for (let z = 6; z > FARM_Z - 20; z -= 7) {
    world.add(makeTree(rnd, -HALF_X - 2 - rnd() * 6, z + (rnd() - 0.5) * 5, true));
    world.add(makeTree(rnd, HALF_X + 2 + rnd() * 6, z + (rnd() - 0.5) * 5, true));
  }
  for (let z = 0; z > FARM_Z - 20; z -= 45) {
    addFogCloud(-HALF_X - 4, z, 12, 55, 0xcfc8bc, 0.5, 70, 8, 5);
    addFogCloud(HALF_X + 4, z, 12, 55, 0xcfc8bc, 0.5, 70, 8, 5);
  }
  for (const sx of [-HALF_X, 0, HALF_X]) {
    addFogCloud(sx, 8, 60, 12, 0xcfc8bc, 0.55, 70, 8, 5);
    addFogCloud(sx, FARM_Z - 25, 60, 12, 0xcfc8bc, 0.55, 70, 8, 5);
  }

  // точки лута: ящики в стиле Rust вдоль дороги
  loots = [];
  for (let i = 0; i < 16; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = side * (5 + rnd() * 12);
    const z = -30 - rnd() * (WORLD_LEN - 80);
    const c = makeLootCrate(0x8a6a42, 0x3a3a3e);
    c.g.position.set(x, 0, z);
    c.g.rotation.y = rnd() * Math.PI * 2;
    c.g.userData.lid = c.lid;
    world.add(c.g);
    loots.push({ id: i, g: c.g, x, z, looted: false, contents: genLoot(seed, i) });
  }
  // жирный лут внутри завода: военные ящики
  for (let i = 0; i < 6; i++) {
    const x = fx + (rnd() - 0.5) * (fw - 10);
    const z = fz + (rnd() - 0.5) * (fd - 8);
    const c = makeLootCrate(0x5a6a4a, 0x2a2e2a);
    c.g.position.set(x, 0, z);
    c.g.rotation.y = rnd() * Math.PI * 2;
    c.g.userData.lid = c.lid;
    world.add(c.g);
    loots.push({ id: 16 + i, g: c.g, x, z, looted: false, contents: genLoot(seed, 16 + i) });
  }

  // свиньи
  pigs = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), lam({ color: 0xe8a0a8 }));
    body.scale.set(1.35, 0.9, 0.95); body.position.y = 0.5; body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), lam({ color: 0xe8a0a8 }));
    head.position.set(0.6, 0.55, 0);
    const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 6), lam({ color: 0xd87a8a }));
    snout.rotation.z = Math.PI / 2; snout.position.set(0.85, 0.5, 0);
    const tail = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.03, 5, 8), lam({ color: 0xe8a0a8 }));
    tail.position.set(-0.6, 0.6, 0);
    g.add(body, head, snout, tail);
    const x = (rnd() - 0.5) * 6, z = -6 - rnd() * 6;
    g.position.set(x, 0, z);
    world.add(g);
    pigs.push({ id: i, g, x, z, yaw: 0, hp: 40, safe: false, dead: false, wt: rnd() * 3, wx: x, wz: z });
  }

  // враги: банды у дороги + одиночки; мирные и враждебные прохожие
  enemies = [];
  nextEid = 1;
  const campZ = [-100, -250, -420, -580];
  for (const cz of campZ) {
    const n = 2 + (rnd() * 2 | 0);
    for (let i = 0; i < n; i++) {
      const types: Enemy['type'][] = ['brawler', 'heavy', 'thrower', 'gunner'];
      const type = types[(rnd() * 4) | 0];
      const x = (rnd() - 0.5) * 20, z = cz + (rnd() - 0.5) * 24;
      spawnEnemy(type, x, z, rnd);
    }
  }
  for (let i = 0; i < 5; i++) {
    const type: Enemy['type'] = rnd() < 0.5 ? 'brawler' : 'gunner';
    spawnEnemy(type, (rnd() - 0.5) * 44, 20 - rnd() * (WORLD_LEN - 60), rnd);
  }
  // прохожие: большинство мирные, враждебные реже
  for (let i = 0; i < 8; i++) {
    const type: Enemy['type'] = rnd() < 0.35 ? 'civ_h' : 'civ_f';
    spawnEnemy(type, (rnd() - 0.5) * 30, 10 - rnd() * (WORLD_LEN - 40), rnd);
  }

  built = true;
}

function spawnEnemy(type: Enemy['type'], x: number, z: number, rnd: () => number): void {
  const g = makeNPC({
    jacket: type === 'civ_f' || type === 'civ_h' ? 0x6a5a4a : [0x3a3a44, 0x4a2a2a, 0x2a3a2a][(rnd() * 3) | 0],
    pants: 0x22201e,
    hat: type === 'heavy' || type === 'gunner' ? 'beanie' : undefined,
    scarf: rnd() < 0.4
  });
  g.position.set(x, 0, z);
  refs.world!.add(g);
  // оружие в правой кисти (модель с руками и кистями)
  const held: Record<Enemy['type'], HeldWeapon | null> = {
    brawler: 'knuckle', heavy: 'rebar', thrower: 'brick', gunner: 'revolver',
    civ_f: null, civ_h: 'rebar'
  };
  const w = held[type];
  if (w) attachWeapon(g, w);
  const hp = { brawler: 30, heavy: 55, thrower: 30, gunner: 40, civ_f: 20, civ_h: 25 }[type];
  enemies.push({ id: nextEid++, type, g, x, z, yaw: 0, hp, maxHp: hp, homeX: x, homeZ: z, aggro: false, cd: 0, dead: false, atkT: 0, aim: 0, strike: -1, strikeTo: -1 });
}

// ------------------------------------------------------------
// Оружие игрока (модель в руках)
// ------------------------------------------------------------
let handGroup: THREE.Group | null = null;

function makeHandModel(w: WType): THREE.Group {
  const g = new THREE.Group();
  if (w === 'fist' || w === 'knuckle') {
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.16), lam({ color: w === 'fist' ? 0xe0b48a : 0xb8b8c0 }));
    g.add(fist);
  } else if (w === 'rebar') {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.9, 5), lam({ color: 0x8a6a5a }));
    rod.rotation.x = Math.PI / 2.6;
    rod.position.set(0, 0.05, -0.25);
    g.add(rod);
  } else if (w === 'brick') {
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.26), lam({ color: 0xb05038 }));
    br.position.set(0, 0.02, -0.2);
    g.add(br);
  } else {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.3, 6), lam({ color: 0x2a2a2e }));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.2);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.06), lam({ color: 0x4a3428 }));
    grip.position.set(0, -0.07, -0.06);
    g.add(barrel, grip);
  }
  return g;
}

function updateHandModel(): void {
  if (handGroup) camera.remove(handGroup);
  handGroup = makeHandModel(curW);
  handGroup.position.set(0.28, -0.24, -0.5);
  camera.add(handGroup);
}

// ------------------------------------------------------------
// Вход в кооп: лобби с готовностью игроков
// ------------------------------------------------------------
const readySet = new Set<number>();
let selfReady = false;
let cpollTimer: ReturnType<typeof setInterval> | null = null;

function stopCpoll(): void {
  if (cpollTimer !== null) { clearInterval(cpollTimer); cpollTimer = null; }
}

export function startCoopHost(): void {
  if (!mpIsHost()) return;
  readySet.clear();
  selfReady = false;
  document.getElementById('mpStatus')!.textContent =
    'Лобби: все должны нажать «ГОТОВ» (Esc — отмена)';
  mpSendMsg({ t: 'cpoll' });
  // хост — тоже игрок: у него та же кнопка «ГОТОВ»
  document.getElementById('coopReady')?.classList.remove('hidden');
  // переспрашиваем каждые 2с, чтобы подхватить подключившихся позже
  stopCpoll();
  cpollTimer = setInterval(() => {
    if (built) { stopCpoll(); return; }
    mpSendMsg({ t: 'cpoll' });
  }, 2000);
}

function checkAllReady(): void {
  if (built) return; // кооп уже идёт — повторные «готовы» игнорируем
  const ids = getRemoteIds();
  const all = selfReady && ids.every(id => readySet.has(id));
  const st = 'Готовы: ' + (readySet.size + (selfReady ? 1 : 0)) + ' из ' + (ids.length + 1);
  atlog('checkAllReady: self=' + selfReady + ' readySet=[' + [...readySet] + '] ids=[' + ids + '] -> ' + st);
  document.getElementById('mpStatus')!.textContent = st;
  const status = document.getElementById('coopReadyStatus');
  if (status) status.textContent = st;
  if (all) {
    stopCpoll();
    document.getElementById('coopReady')?.classList.add('hidden');
    worldSeed = (Math.random() * 1e9) | 0;
    mpSendMsg({ t: 'ccoop', seed: worldSeed });
    beginCoop(true, worldSeed);
  }
}

function beginCoop(host: boolean, seed: number): void {
  if (built) return;
  atlog('beginCoop host=' + host + ' seed=' + seed);
  stopCpoll();
  isCoopHost = host;
  hostId = 0;
  worldSeed = seed;
  ended = false;
  attackCd = 0; foodT = 0; hurtFlashT = 0;
  cutT = CUT_DUR;
  document.getElementById('title')!.classList.add('hidden');
  document.getElementById('coopCut')!.classList.remove('hidden');
  // закрыть всё, что могло остаться от сюжетки (диалоги и т.п.)
  for (const id of ['dlg', 'choice', 'fail', 'ending', 'mp']) {
    document.getElementById(id)?.classList.add('hidden');
  }
  G.overlay = null;
  G.state = 'coop';
  money = 60; foodStock = 2; ammoStock = 6; hunger = 100; hp = 100;
  inv = { scrap: 0, cloth: 0, medkit: 1 };
  openLoot = null;
  has = { fist: true, knuckle: false, rebar: false, brick: false, revolver: false };
  curW = 'fist';
  byIdEl('invPanel').classList.add('hidden');
  byIdEl('lootPanel').classList.add('hidden');
  // убираем мир сюжетной деревни
  resetAmbient();
  if (refs.world) scene.remove(refs.world);
  buildCoopWorld(seed);
  scene.add(camera); // чтобы модель оружия в руках рендерилась
  player.x = 0; player.z = 0; player.y = 1.7; player.vy = 0; player.yaw = 0; player.pitch = 0;
  updateHandModel();
  document.getElementById('coopHud')!.classList.remove('hidden');
}

// ------------------------------------------------------------
// Катсцена: идём по полю, свиньи разбегаются, видим ж/д
// ------------------------------------------------------------
const CUT_DUR = 11;
let cutT = 0;

function cutsceneUpdate(dt: number): void {
  cutT -= dt;
  const k = 1 - Math.max(0, cutT) / CUT_DUR; // 0..1
  // свиньи разбегаются по полю
  for (const p of pigs) {
    if (p.dead) continue;
    const a = p.id * 1.1 + k * 2.2;
    p.x = 22 + Math.cos(a) * (3 + k * 9);
    p.z = 30 + Math.sin(a) * (3 + k * 12) - k * 6;
    p.g.position.set(p.x, Math.abs(Math.sin(G.t * 0.012 + p.id)) * 0.09, p.z);
    p.g.rotation.y = a + Math.PI / 2;
  }
  let cx: number, cy: number, cz: number, lx: number, ly: number, lz: number;
  if (k < 0.55) {
    // идём по полю за разбегающимися свиньями
    const t = k / 0.55;
    cx = 30 - t * 10; cy = 1.8; cz = 44 - t * 16;
    lx = 22; ly = 0.8; lz = 30 - t * 8;
  } else if (k < 0.85) {
    // поворот: впереди встаёт железная дорога
    const t = (k - 0.55) / 0.3;
    cx = 20 - t * 16; cy = 2.0; cz = 28 - t * 22;
    lx = 0; ly = 1; lz = 5 - t * 340;
  } else {
    // затемнение и спавн
    const t = (k - 0.85) / 0.15;
    document.getElementById('coopCutFade')!.style.opacity = String(t);
    cx = 4; cy = 1.7; cz = 6 - t * 5;
    lx = 0; ly = 1.4; lz = -4;
  }
  camera.position.set(cx, cy, cz);
  camera.lookAt(lx, ly, lz);
  if (cutT <= 0) endCutscene();
}

function endCutscene(): void {
  if (cutT <= 0 && document.getElementById('coopCut')!.classList.contains('hidden')) return;
  cutT = 0;
  document.getElementById('coopCut')!.classList.add('hidden');
  document.getElementById('coopCutFade')!.style.opacity = '0';
  camera.rotation.order = 'YXZ';
  player.x = 0; player.z = 0; player.y = 1.7; player.vy = 0; player.yaw = Math.PI; player.pitch = 0;
  // свиньи собираются у дороги
  if (isCoopHost) {
    pigs.forEach((p, i) => {
      p.x = -2.5 + i; p.z = -4 - (i % 3) * 2;
      p.g.position.set(p.x, 0, p.z);
    });
  }
  addFloat('Гони свиней вдоль дороги к ферме!', '#ffd97a');
}

export function coopSkipCut(): void {
  if (cutT > 0) { cutT = 0.01; endCutscene(); }
}
export function coopCutsceneActive(): boolean { return cutT > 0; }

// ------------------------------------------------------------
// Сетевые события коопа
// ------------------------------------------------------------
export function coopNetHook(m: Record<string, unknown>): void {
  const t = m.t as string;
  atlog('msg ' + t + ' from=' + m.from + (m.seed !== undefined ? ' seed=' + m.seed : ''));
  if (t === 'join') {
    // поздний вход: кооп уже идёт — сразу высылаем новому игроку seed мира
    if (built && isCoopHost) {
      atlog('late join: sending ccoop seed=' + worldSeed);
      mpSendMsg({ t: 'ccoop', seed: worldSeed });
    }
  } else if (t === 'ccoop') {
    if (built) return;
    hostId = m.from as number;
    document.getElementById('coopReady')?.classList.add('hidden');
    beginCoop(false, m.seed as number);
  } else if (t === 'cpoll') {
    // хост собирает готовность — показываем вопрос (кто уже готов, того не дёргаем)
    if (built) return;
    if (selfReady) { mpSendMsg({ t: 'cready' }); return; } // повторяем до старта: раннее «готово» могло прийти до лобби хоста
    document.getElementById('coopReady')?.classList.remove('hidden');
  } else if (t === 'cready') {
    // в лобби beginCoop ещё не звали (isCoopHost=false) — роль хоста берём из mp-слоя
    if (mpIsHost()) { readySet.add(m.from as number); checkAllReady(); }
  } else if (t === 'cs') {
    if (isCoopHost || !built) return;
    applyHostState(m);
  } else if (t === 'chit') {
    if (isCoopHost) applyHit(m.eid as number, m.dmg as number, m.from as number);
  } else if (t === 'caction') {
    if (isCoopHost) hostAction(m);
  } else if (t === 'cevent') {
    applyEvent(m);
  }
}

// ------------------------------------------------------------
// Позы врагов: стрелки целуются из оружия, ближники замахиваются
// (общая визуальная часть — работает и у гостей)
// ------------------------------------------------------------
function nearestPlayerDist(e: Enemy): number {
  let nd = Math.hypot(player.x - e.x, player.z - e.z);
  if (isCoopHost) {
    for (const r of getRemoteStates()) {
      if (r.scene !== 'coop') continue;
      const d = Math.hypot(r.x - e.x, r.z - e.z);
      if (d < nd) nd = d;
    }
  }
  return nd;
}

function enemyPose(e: Enemy, dt: number): void {
  const arms = e.g.userData.arms as THREE.Group[] | undefined;
  if (!arms || arms.length < 2) return;
  const ra = arms[1], la = arms[0];
  const ranged = e.type === 'gunner' || e.type === 'thrower';
  const near = nearestPlayerDist(e);
  if (ranged) {
    // прицеливание: обе руки поднимаются, ствол смотрит на цель
    const want = e.aggro && !e.dead && near < 30 ? 1 : 0;
    e.aim += (want - e.aim) * Math.min(1, 6 * dt);
    ra.rotation.x = -1.5 * e.aim;
    la.rotation.x = -1.1 * e.aim;
    la.rotation.z = 0.35 * e.aim;
  } else {
    if (e.aggro && !e.dead && near < 3) {
      e.atkT += dt;
      const cycle = e.type === 'heavy' ? 1.25 : 1.1;
      const ph = (e.atkT % cycle) / cycle;
      // замах назад -> резкий удар вперёд -> возврат
      let rot: number;
      if (ph < 0.4) rot = 1.0 * (ph / 0.4);
      else if (ph < 0.55) rot = 1.0 - ((ph - 0.4) / 0.15) * 2.6;
      else rot = -1.6 * (1 - (ph - 0.55) / 0.45);
      ra.rotation.x = rot;
      ra.rotation.z = 0;
    } else {
      e.atkT = 0;
      ra.rotation.x += (0 - ra.rotation.x) * Math.min(1, 8 * dt);
      ra.rotation.z += (0 - ra.rotation.z) * Math.min(1, 8 * dt);
    }
  }
}

// ------------------------------------------------------------
// Хост: симуляция
// ------------------------------------------------------------
let csT = 0;
let ended = false;

function coopUpdateHost(dt: number): void {
  if (cutT > 0) return; // катсцена: симуляция стоит
  // игроки для ИИ
  const playersList = [{ id: 0, x: player.x, z: player.z }, ...getRemoteStates().filter(r => r.scene === 'coop')];

  for (const e of enemies) {
    if (e.dead) continue;
    e.cd -= dt;
    // найти цель
    let target: { id: number; x: number; z: number } | null = null;
    let td = 1e9;
    for (const c of playersList) {
      const d = Math.hypot(c.x - e.x, c.z - e.z);
      const hostile = e.type !== 'civ_f';
      const range = e.type === 'civ_h' ? 8 : (e.type === 'civ_f' ? 0 : 15);
      if (!hostile) continue;
      if (d < range && d < td) { td = d; target = c; }
    }
    // враждебный прохожий агрится только вблизи
    if (e.type === 'civ_h' && !e.aggro && td < 6) e.aggro = true;
    if (e.type !== 'civ_h' && td < 15) e.aggro = true;
    if (e.type === 'civ_f') {
      // мирный просто гуляет
      civWander(e, dt);
      continue;
    }
    if (e.aggro && target) {
      const dx = target.x - e.x, dz = target.z - e.z;
      const d = Math.hypot(dx, dz) || 1;
      face(e.g, dx, dz);
      const meleeRanges: Record<string, number> = { brawler: 1.7, heavy: 2.0, thrower: 12, gunner: 26, civ_h: 1.6 };
      const mr = meleeRanges[e.type] ?? 1.8;
      const stop = e.type === 'thrower' || e.type === 'gunner' ? 6 : mr + 0.9; // не лезут в камеру
      if (d > stop) {
        const sp = e.type === 'heavy' ? 1.9 : 2.3;
        moveXZ(e, (dx / d) * sp * dt, (dz / d) * sp * dt);
        e.g.position.set(e.x, Math.abs(Math.sin(G.t * 0.009)) * 0.05, e.z);
      } else if (e.cd <= 0 && d <= mr + 1.2 && e.strike < 0) {
        // начало атаки: замах, удар через 0.4-0.55 с — можно отпрыгнуть
        e.cd = e.type === 'gunner' ? 2.4 : e.type === 'thrower' ? 2.8 : 1.1;
        e.atkT = 0;
        e.strike = e.type === 'gunner' ? 0.4 : e.type === 'thrower' ? 0.55 : 0.5;
        e.strikeTo = target.id;
      }
      // удар в конце замаха
      if (e.strike >= 0) {
        e.strike -= dt;
        if (e.strike < 0) {
          e.strike = -1;
          const t = playersList.find(c => c.id === e.strikeTo);
          if (t && Math.hypot(t.x - e.x, t.z - e.z) <= mr + 2.2) {
            if (e.type === 'gunner') enemyShoot(e, t);
            else if (e.type === 'thrower') enemyBrick(e, t);
            else hurtPlayerLocal(t.id, 6 + (Math.random() * 6 | 0));
          }
        }
      }
    } else {
      // возврат домой / лёгкое блуждание
      const dx = e.homeX - e.x, dz = e.homeZ - e.z;
      const d = Math.hypot(dx, dz);
      if (d > 1) {
        face(e.g, dx, dz);
        moveXZ(e, (dx / d) * 0.8 * dt, (dz / d) * 0.8 * dt);
        e.g.position.set(e.x, 0, e.z);
      }
    }
  }

  // свиньи
  updatePigsHost(dt, playersList);

  // победа/поражение
  const alive = pigs.filter(p => !p.dead);
  if (!ended && alive.length > 0 && alive.every(p => p.safe)) {
    ended = true;
    mpSendMsg({ t: 'cevent', k: 'win' });
    applyEvent({ k: 'win' });
  } else if (!ended && alive.length === 0) {
    ended = true;
    mpSendMsg({ t: 'cevent', k: 'lose' });
    applyEvent({ k: 'lose' });
  }

  // рассылка состояния 10 Гц
  csT -= dt;
  if (csT <= 0) {
    csT = 0.1;
    mpSendMsg({
      t: 'cs',
      e: enemies.map(e => [e.id, +e.x.toFixed(1), +e.z.toFixed(1), +e.yaw.toFixed(2), e.hp, e.dead ? 1 : 0, e.aggro ? 1 : 0]),
      p: pigs.map(p => [p.id, +p.x.toFixed(1), +p.z.toFixed(1), p.hp, p.safe ? 1 : 0, p.dead ? 1 : 0]),
      l: loots.filter(l => l.looted).map(l => l.id),
      s: shops.filter(s => s.robbed).map(s => s.id),
      h: houses.filter(h => h.renovated).map(h => h.id)
    });
  }
}

function civWander(e: Enemy, dt: number): void {
  e.cd -= dt;
  if (e.cd <= 0) {
    e.cd = 2 + Math.random() * 3;
    e.yaw = Math.random() * Math.PI * 2;
  }
  const dx = -Math.sin(e.yaw), dz = -Math.cos(e.yaw);
  moveXZ(e, dx * 0.6 * dt, dz * 0.6 * dt);
  e.g.position.set(e.x, Math.abs(Math.sin(G.t * 0.007)) * 0.04, e.z);
  e.g.rotation.y = e.yaw;
}

function updatePigsHost(dt: number, playersList: { id: number; x: number; z: number }[]): void {
  for (const p of pigs) {
    if (p.dead || p.safe) { p.g.position.set(p.x, 0, p.z); continue; }
    // ближайший игрок-пастух
    let pd = 1e9, px = 0, pz = 0;
    for (const c of playersList) {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < pd) { pd = d; px = c.x; pz = c.z; }
    }
    // враг рядом — свинья паникует
    let ex = 0, ez = 0, ed = 1e9;
    for (const e of enemies) {
      if (e.dead || e.type === 'civ_f') continue;
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < ed) { ed = d; ex = e.x; ez = e.z; }
    }
    let sp = 1.5;
    if (hunger < 30) sp = 1.0;
    if (ed < 7) { sp = 3.4; px = p.x + (p.x - ex) * 2; pz = p.z + (p.z - ez) * 2; }
    else if (pd > 16) { sp = 0; } // ждёт пастуха
    if (sp > 0) {
      const dx = px - p.x, dz = pz - p.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 1.4) {
        const nx = (dx / d) * sp * dt, nz = (dz / d) * sp * dt;
        if (walkable(p.x + nx, p.z + nz)) p.x += nx;
        if (walkable(p.x, p.z + nz)) p.z += nz;
        p.yaw = Math.atan2(-dx, -dz);
        p.g.rotation.y = p.yaw;
        p.g.position.set(p.x, Math.abs(Math.sin(G.t * 0.012 + p.id)) * 0.06, p.z);
      } else p.g.position.set(p.x, 0, p.z);
    } else p.g.position.set(p.x, 0, p.z);
    // враги бьют свиней
    if (ed < 2 && ed < 1e9) {
      for (const e of enemies) {
        if (e.dead || e.type === 'civ_f') continue;
        if (Math.hypot(e.x - p.x, e.z - p.z) < 2 && e.cd <= 0) {
          e.cd = 1.2;
          p.hp -= 8;
          mpSendMsg({ t: 'cevent', k: 'pig', id: p.id, hp: p.hp });
          if (p.hp <= 0) {
            p.dead = true;
            p.g.visible = false;
            mpSendMsg({ t: 'cevent', k: 'pigdead', id: p.id });
          }
        }
      }
    }
    // загон
    if (Math.hypot(p.x - 0, p.z - FARM_Z) < CORRAL_R * 0.7) {
      p.safe = true;
      p.g.position.set(p.x, 0, p.z);
      mpSendMsg({ t: 'cevent', k: 'pigsafe', id: p.id });
    }
  }
}

function enemyShoot(e: Enemy, target: { id: number; x: number; z: number }): void {
  // трассер
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(e.x, 1.3, e.z),
    new THREE.Vector3(target.x, 1.4, target.z)
  ]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffd080, transparent: true, opacity: 0.9 }));
  refs.world!.add(line);
  setTimeout(() => { refs.world?.remove(line); }, 90);
  sfx.shot();
  if (Math.random() < 0.65) hurtPlayerLocal(target.id, 9);
}

function enemyBrick(e: Enemy, target: { id: number; x: number; z: number }): void {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.26), lam({ color: 0xb05038 }));
  m.position.set(e.x, 1.3, e.z);
  refs.world!.add(m);
  const dx = target.x - e.x, dz = target.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  bricks.push({ m, vx: (dx / d) * 9, vy: 4, vz: (dz / d) * 9, from: 'them', t: 2 });
}

function hurtPlayerLocal(pid: number, dmg: number): void {
  // урон доставляется только своей цели
  mpSendMsg({ t: 'cevent', k: 'phurt', pid, dmg });
  applyEvent({ k: 'phurt', pid, dmg });
}

// ------------------------------------------------------------
// Хост: применение действий гостей
// ------------------------------------------------------------
function applyHit(eid: number, dmg: number, from: number): void {
  const e = enemies.find(x => x.id === eid);
  if (!e || e.dead) return;
  e.hp -= dmg;
  if (e.hp <= 0) {
    e.dead = true;
    e.g.visible = false;
    mpSendMsg({ t: 'cevent', k: 'kill', eid, who: from, bounty: e.type === 'civ_f' ? 0 : 10 + (Math.random() * 20 | 0) });
  }
}

function hostAction(m: Record<string, unknown>): void {
  const k = m.k as string;
  const from = (m.from as number) ?? mpMyId();
  // eat/shot/buyfood/buyammo тут больше нет — еда, патроны и деньги у каждого свои,
  // актор применяет их у себя локально (см. coopEat/coopBuyFood/coopBuyAmmo/coopAttack)
  if (k === 'loot') {
    hostLoot(m.lid as number);
  } else if (k === 'rob') {
    const s = shops.find(s => s.id === m.sid);
    if (s && !s.robbed) {
      s.robbed = true;
      setHandsUpFor(s);
      // ограбление злит окрестных мирных и зовёт охрану
      for (const e of enemies) if (e.type === 'civ_f' && Math.hypot(e.x - s.x, e.z - s.z) < 25) e.type = 'civ_h';
      for (let i = 0; i < 2; i++) {
        const rx = s.x + (Math.random() - 0.5) * 8, rz = s.z + 6 + Math.random() * 6;
        spawnEnemy(Math.random() < 0.5 ? 'brawler' : 'gunner', rx, rz, Math.random);
        const e = enemies[enemies.length - 1];
        e.aggro = true;
      }
      mpSendMsg({ t: 'cevent', k: 'rob', sid: s.id, who: from });
    }
  } else if (k === 'drink') {
    const b = bases.find(x => x.id === m.bid);
    if (b) {
      b.charges = m.left as number;
      mpSendMsg({ t: 'cevent', k: 'drink', bid: b.id, left: b.charges });
    }
  } else if (k === 'house') {
    const h = houses.find(h => h.id === m.hid);
    if (h && !h.renovated) {
      h.renovated = true;
      renovateHouse(h);
      mpSendMsg({ t: 'cevent', k: 'house', hid: h.id, who: from });
    }
  }
}

function renovateHouse(h: House): void {
  const bm = h.g.userData.bodyMat as THREE.MeshLambertMaterial | undefined;
  const rm = h.g.userData.roofMat as THREE.MeshLambertMaterial | undefined;
  if (bm) bm.color.setHex(0xd8c8a0);
  if (rm) rm.color.setHex(0x8a4a2a);
}

// ------------------------------------------------------------
// Гость: применение состояния хоста и событий
// ------------------------------------------------------------
function applyHostState(m: Record<string, unknown>): void {
  // деньги/еда/патроны личные — хост их не рассылает
  const es = m.e as number[][];
  for (const [id, x, z, yaw, hp, dead, ag] of es) {
    const e = enemies.find(x => x.id === id);
    if (!e) continue;
    e.x = x; e.z = z; e.yaw = yaw; e.hp = hp; e.aggro = ag === 1;
    if (dead === 1 && !e.dead) { e.dead = true; e.g.visible = false; }
    if (!e.dead) { e.g.position.set(e.x, 0, e.z); e.g.rotation.y = e.yaw; }
  }
  const ps = m.p as number[][];
  for (const [id, x, z, hp, safe, dead] of ps) {
    const p = pigs.find(x => x.id === id);
    if (!p) continue;
    p.hp = hp; p.safe = safe === 1;
    if (dead === 1 && !p.dead) { p.dead = true; p.g.visible = false; }
    if (!p.dead) p.g.position.set(x, Math.abs(Math.sin(G.t * 0.012 + p.id)) * 0.06, z);
  }
  for (const id of (m.l as number[]) || []) markLooted(id);
  for (const id of (m.s as number[]) || []) { const s = shops.find(x => x.id === id); if (s) s.robbed = true; }
  for (const id of (m.h as number[]) || []) { const h = houses.find(x => x.id === id); if (h && !h.renovated) { h.renovated = true; renovateHouse(h); } }
}

function markLooted(id: number): void {
  const l = loots.find(x => x.id === id);
  if (l && !l.looted) {
    l.looted = true;
    const lid = l.g.userData.lid as THREE.Mesh | undefined;
    if (lid) { lid.rotation.x = -1.9; lid.position.set(0, 0.6, -0.45); }
  }
}

function setHandsUpFor(s: Shop): void {
  if (s.cashier) setHandsUp(s.cashier, true);
}

function addItem(item: LootItem, n: number): void {
  if (item === 'food') foodStock += n;
  else if (item === 'ammo') ammoStock += n;
  else if (item === 'money') money += n;
  else if (item === 'scrap') inv.scrap += n;
  else if (item === 'cloth') inv.cloth += n;
  else if (item === 'medkit') inv.medkit += n;
}

function applyEvent(m: Record<string, unknown>): void {
  const k = m.k as string;
  const mine = m.who !== undefined && m.who === mpMyId();
  if (k === 'rob') {
    const s = shops.find(x => x.id === m.sid);
    if (s) { s.robbed = true; setHandsUpFor(s); }
    // деньги/еда/патроны актор уже получил локально — остальным только эффекты
    if (!mine) {
      addFloat('Касса ограблена!', '#ff9a6a');
      sfx.alarm();
      sfx.coin();
    }
  } else if (k === 'drink') {
    const b = bases.find(x => x.id === m.bid);
    if (b) b.charges = m.left as number;
    // прибавка сил — только тому, кто пил (см. coopDrink)
  } else if (k === 'house') {
    if (!mine) addFloat('Дом обновлён! Здесь можно отогреться', '#9ad89a');
  } else if (k === 'give') {
    if (mine) {
      const w = m.w as WType;
      has[w] = true;
      addFloat('Найдено оружие: ' + W_NAME[w] + ' (клавиша ' + (['fist', 'knuckle', 'rebar', 'brick', 'revolver'].indexOf(w) + 1) + ')', '#ffd97a');
      if (G.overlay === 'inv') renderInvPanel();
    }
  } else if (k === 'giveitem') {
    if (mine) {
      const item = m.item as LootItem;
      addItem(item, m.n as number);
      addFloat('+' + m.n + ' ' + ITEM_NAME[item], '#ffd97a');
      sfx.select();
      if (G.overlay === 'inv') renderInvPanel();
    }
  } else if (k === 'loot') {
    markLooted(m.lid as number);
    if (!mine) addFloat('Ящик открыт', '#cfc4b0');
  } else if (k === 'kill') {
    addFloat('Враг повержен!', '#ffd97a');
    if (mine) {
      const b = (m.bounty as number) || 0;
      if (b > 0) { money += b; addFloat('+' + b + 'р', '#ffd97a'); }
    }
  } else if (k === 'pig') {
    const p = pigs.find(x => x.id === m.id);
    if (p) p.hp = m.hp as number;
  } else if (k === 'pigdead') {
    const p = pigs.find(x => x.id === m.id);
    if (p) { p.dead = true; p.g.visible = false; }
    addFloat('Свинья потеряна!', '#ff8a8a');
  } else if (k === 'pigsafe') {
    const p = pigs.find(x => x.id === m.id);
    if (p) p.safe = true;
    addFloat('Свинья в загоне!', '#9ad89a');
  } else if (k === 'phurt') {
    const pid = m.pid as number;
    if (pid === mpMyId() || (isCoopHost && pid === 0)) {
      hp = Math.max(0, hp - (m.dmg as number));
      hurtFlashT = 0.4;
      sfx.grunt();
    }
  } else if (k === 'win' || k === 'lose') {
    if (!ended) { ended = true; showCoopEnd(k === 'win'); }
  }
}

// ------------------------------------------------------------
// Действия игрока
// ------------------------------------------------------------
export function coopAttack(): void {
  if (attackCd > 0) return;
  const w = curW;
  attackCd = w === 'revolver' ? 0.7 : w === 'brick' ? 1.0 : 0.5;

  // замах модельки
  if (handGroup) {
    handGroup.rotation.x = -0.9;
    setTimeout(() => { if (handGroup) handGroup.rotation.x = 0; }, 160);
  }

  if (w === 'revolver') {
    if (ammoStock <= 0) { addFloat('Нет патронов!', '#ff8a8a'); return; }
    ammoStock--; // патроны личные
    // выстрел: ближайший враг по прицелу
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(player.pitch, player.yaw, 0));
    let best: Enemy | null = null; let bd = 45;
    for (const e of enemies) {
      if (e.dead) continue;
      const to = new THREE.Vector3(e.x - player.x, 1.2 - 1.7, e.z - player.z);
      const d = to.length();
      if (d > bd) continue;
      to.normalize();
      if (to.dot(dir) > 0.92) { bd = d; best = e; }
    }
    sfx.shot();
    if (best) {
      const dmg = W_DMG.revolver;
      if (isCoopHost) applyHit(best.id, dmg, mpMyId());
      else mpSendMsg({ t: 'chit', eid: best.id, dmg });
    }
    return;
  }

  if (w === 'brick') {
    // бросок кирпича
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(player.pitch, player.yaw, 0));
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.26), lam({ color: 0xb05038 }));
    m.position.set(player.x, 1.5, player.z);
    refs.world!.add(m);
    bricks.push({ m, vx: dir.x * 12, vy: 3.2 + player.pitch * 4, vz: dir.z * 12, from: 'me', t: 2.5 });
    sfx.whoosh();
    return;
  }

  // ближний бой: все враги в конусе — урон (огня по своим нет)
  const dir = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  let hitAny = false;
  for (const e of enemies) {
    if (e.dead) continue;
    const to = new THREE.Vector3(e.x - player.x, 0, e.z - player.z);
    const d = to.length();
    if (d > W_RANGE[w]) continue;
    to.normalize();
    if (to.dot(dir) < 0.4) continue;
    hitAny = true;
    if (isCoopHost) applyHit(e.id, W_DMG[w], mpMyId());
    else mpSendMsg({ t: 'chit', eid: e.id, dmg: W_DMG[w] });
  }
  if (hitAny) { sfx.punch(); addFloat('Удар!', '#ffd97a'); }
  else sfx.whoosh();
}

function hostLoot(lid: number): void {
  const l = loots.find(x => x.id === lid);
  if (!l || l.looted) return;
  l.looted = true;
  // содержимое применяет открыватель у себя локально (openerGains),
  // сюда приходит только мировое состояние: ящик открыт
  mpSendMsg({ t: 'cevent', k: 'loot', lid, who: mpMyId() });
  applyEvent({ k: 'loot', lid, who: mpMyId() });
}

// добыча из ящика — вся открывателю: деньги, еда, патроны и личные ресурсы
function openerGains(lid: number): void {
  const l = loots.find(x => x.id === lid);
  if (!l) return;
  const parts: string[] = [];
  for (const s of l.contents) {
    addItem(s.item, s.n);
    parts.push('+' + s.n + ' ' + ITEM_NAME[s.item]);
  }
  // редкий бонус: в ящике попадается оружие
  if (Math.random() < 0.25) {
    const w: WType = (['knuckle', 'rebar', 'brick', 'revolver'] as WType[])[(Math.random() * 4) | 0];
    has[w] = true;
    parts.push(W_NAME[w] + '!');
  }
  addFloat('Ящик: ' + (parts.join(', ') || 'пусто'), '#ffd97a');
  sfx.select();
  if (G.overlay === 'inv') renderInvPanel();
}

// покупка/грабеж вызываются из main.ts по клавишам — только у кассы, внутри.
// деньги, еда и патроны у каждого свои — всё применяется локально
export function coopBuyFood(): void {
  const s = nearRegister(); if (!s) return;
  if (money < 15) { addFloat('Мало денег — еда 15р', '#ff8a8a'); return; }
  money -= 15; foodStock++;
  addFloat('Купил еду (-15р)', '#ffd97a');
  sfx.coin();
}
export function coopBuyAmmo(): void {
  const s = nearRegister(); if (!s) return;
  if (money < 25) { addFloat('Мало денег — патроны 25р', '#ff8a8a'); return; }
  money -= 25; ammoStock += 6;
  addFloat('Купил патроны +6 (-25р)', '#ffd97a');
  sfx.coin();
}
export function coopRob(): void {
  const s = nearRegister(); if (!s || s.robbed) return;
  const take = 40 + (Math.random() * 40 | 0);
  money += take; foodStock += 2; ammoStock += 6;
  addFloat('Ограблено! +' + take + 'р', '#ff9a6a');
  sfx.alarm();
  sfx.coin();
  if (isCoopHost) hostAction({ k: 'rob', sid: s.id });
  else mpSendMsg({ t: 'caction', k: 'rob', sid: s.id });
}
export function coopEat(): void {
  if (foodStock <= 0) { addFloat('Еды нет — купи у кассы (E) или в луте', '#cfc4b0'); return; }
  foodStock--;
  hunger = Math.min(100, hunger + 45);
  sfx.crunch();
}
export function coopRenovate(): void {
  let near: House | null = null; let nd = 6;
  for (const h of houses) {
    if (h.renovated) continue;
    const d = Math.hypot(h.x - player.x, h.z - player.z);
    if (d < nd) { nd = d; near = h; }
  }
  if (!near) return;
  if (money < 100) { addFloat('Нужно 100р на ремонт', '#ff8a8a'); return; }
  money -= 100;
  addFloat('Дом отремонтирован (-100р)', '#9ad89a');
  if (isCoopHost) hostAction({ k: 'house', hid: near.id });
  else mpSendMsg({ t: 'caction', k: 'house', hid: near.id });
}

// касса внутри магазина/киоска — покупки и ограбление только за прилавком
function nearRegister(): Shop | null {
  let near: Shop | null = null; let nd = 2.4;
  for (const s of shops) {
    const d = Math.hypot(s.rx - player.x, s.rz - player.z);
    if (d < nd) { nd = d; near = s; }
  }
  return near;
}

export function coopSwitchWeapon(i: number): void {
  const order: WType[] = ['fist', 'knuckle', 'rebar', 'brick', 'revolver'];
  const w = order[i];
  if (w && has[w]) { curW = w; updateHandModel(); addFloat(W_NAME[w], '#cfc4b0'); }
}

// ------------------------------------------------------------
// Обновление в кадре (все игроки)
// ------------------------------------------------------------
export function coopUpdate(dt: number): void {
  if (!built) return;

  // idle-анимации живности
  for (const a of wildAnims) a.update(dt);

  // катсцена: управление отключено
  if (cutT > 0) {
    cutsceneUpdate(dt);
    if (isCoopHost) {
      // свет-тени следуют за камерой
      if (sunRef) {
        sunRef.position.set(camera.position.x - 25, 45, camera.position.z + 15);
        sunRef.target.position.set(camera.position.x, 0, camera.position.z);
      }
    }
    return;
  }

  // движение игрока (своё): WASD + прыжок, границы мира
  const grounded = player.y <= 1.7 + 0.01 && player.vy <= 0;
  if (!grounded) {
    player.vy -= 12 * dt;
    player.y += player.vy * dt;
    if (player.y <= 1.7) { player.y = 1.7; player.vy = 0; }
  }
  const weak = hunger < 25 ? 0.75 : 1;
  const sp = 3.6 * weak * dt;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const rx = -fz, rz = fx;
  let mx = 0, mz = 0;
  if (keys.KeyW) { mx += fx * sp; mz += fz * sp; }
  if (keys.KeyS) { mx -= fx * sp; mz -= fz * sp; }
  if (keys.KeyA) { mx -= rx * sp; mz -= rz * sp; }
  if (keys.KeyD) { mx += rx * sp; mz += rz * sp; }
  const tryMove = (nx: number, nz: number) => { if (walkable(nx, nz)) { player.x = nx; player.z = nz; } };
  if (mx) tryMove(player.x + mx, player.z);
  if (mz) tryMove(player.x, player.z + mz);

  // шаги
  if ((mx || mz) && grounded) {
    stepT -= dt;
    if (stepT <= 0) { sfx.step(); stepT = 0.42; }
  } else if (stepT > 0.1) {
    stepT = 0.12;
  }

  // камера
  camera.position.set(player.x, player.y + Math.sin(G.t * 0.013) * 0.035, player.z);
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;

  attackCd -= dt;

  // тени: солнце следует за игроком
  if (sunRef) {
    sunRef.position.set(player.x - 25, 45, player.z + 15);
    sunRef.target.position.set(player.x, 0, player.z);
  }

  // кирпичи в полёте
  for (let i = bricks.length - 1; i >= 0; i--) {
    const b = bricks[i];
    b.t -= dt;
    b.vy -= 11 * dt;
    b.m.position.x += b.vx * dt;
    b.m.position.y += b.vy * dt;
    b.m.position.z += b.vz * dt;
    b.m.rotation.x += dt * 9;
    const landed = b.m.position.y <= 0.08;
    if (landed || b.t <= 0) {
      if (b.from === 'me') {
        // урон врагам рядом с местом падения
        for (const e of enemies) {
          if (e.dead) continue;
          if (Math.hypot(e.x - b.m.position.x, e.z - b.m.position.z) < 1.6) {
            if (isCoopHost) applyHit(e.id, W_DMG.brick, mpMyId());
            else mpSendMsg({ t: 'chit', eid: e.id, dmg: W_DMG.brick });
          }
        }
      }
      refs.world!.remove(b.m);
      bricks.splice(i, 1);
    }
  }

  // голод
  foodT -= dt;
  if (foodT <= 0) {
    foodT = 4;
    hunger = Math.max(0, hunger - 1.2);
    if (hunger <= 0) {
      hp = Math.max(1, hp - 3);
      hurtFlashT = 0.3;
    } else if (hunger > 60 && hp < 100) hp = Math.min(100, hp + 2);
  }
  if (hurtFlashT > 0) hurtFlashT -= dt;

  // позы врагов: прицеливание стрелков, замахи ближников — на всех клиентах
  for (const e of enemies) {
    if (!e.dead) enemyPose(e, dt);
  }

  // симуляция / приём состояния
  if (isCoopHost) coopUpdateHost(dt);

  // мигание урона
  const hurtEl = document.getElementById('coopHurt')!;
  hurtEl.style.opacity = hurtFlashT > 0 ? '0.35' : '0';

  updateCoopHud();
}

function updateCoopHud(): void {
  const byId = (id: string) => document.getElementById(id)!;
  (byId('coopHunger') as HTMLElement).style.width = hunger + '%';
  (byId('coopHp') as HTMLElement).style.width = hp + '%';
  byId('coopMoney').textContent = money + 'р';
  byId('coopFood').textContent = 'Еда: ' + foodStock;
  byId('coopAmmo').textContent = 'Патроны: ' + ammoStock;
  byId('coopWeapon').textContent = W_NAME[curW];
  const alive = pigs.filter(p => !p.dead);
  const safe = alive.filter(p => p.safe).length;
  byId('coopPigs').textContent = 'Свиньи: ' + safe + '/' + pigs.length + ' в загоне';
  // подсказка взаимодействия
  let hint = '';
  const l = loots.find(l => !l.looted && Math.hypot(l.x - player.x, l.z - player.z) < 2.4);
  const b = bases.find(b => Math.hypot(b.x - player.x, b.z - player.z) < 3);
  const reg = nearRegister();
  const h = houses.find(h => !h.renovated && Math.hypot(h.x - player.x, h.z - player.z) < 7);
  if (l) hint = 'E — открыть ящик';
  else if (b) hint = 'E — алкашка, глотнуть (+35 сил). Осталось: ' + b.charges;
  else if (reg) hint = reg.robbed ? 'Касса пуста — здесь уже обчистили' :
    'E — купить еду (15р) · R — патроны (25р) · T — ГРАБИТЬ КАССУ';
  else if (h) hint = 'E — обновить дом (100р): лечение рядом';
  byId('coopHint').textContent = hint;
}

// ------------------------------------------------------------
// Ввод
// ------------------------------------------------------------
export function coopInteract(): void {
  const l = loots.find(l => !l.looted && Math.hypot(l.x - player.x, l.z - player.z) < 2.4);
  if (l) { coopTryOpenLoot(); return; }
  const b = bases.find(b => Math.hypot(b.x - player.x, b.z - player.z) < 3);
  if (b) { coopDrink(); return; }
  const s = nearRegister();
  if (s && !s.robbed) { coopBuyFood(); return; }
  const h = houses.find(h => !h.renovated && Math.hypot(h.x - player.x, h.z - player.z) < 7);
  if (h) { coopRenovate(); return; }
}

// алкашка: у костра восполняем силы (заряды у базы общие, прибавка сил — личная)
export function coopDrink(): void {
  const b = bases.find(b => Math.hypot(b.x - player.x, b.z - player.z) < 3);
  if (!b) return;
  if (b.charges <= 0) { addFloat('Алкашка кончилась...', '#cfc4b0'); return; }
  if (isCoopHost) hostDrink(b.id);
  else mpSendMsg({ t: 'caction', k: 'drink', bid: b.id });
  hp = Math.min(100, hp + 35);
  hunger = Math.min(100, hunger + 10);
  addFloat('Алкашка в деле! +35 сил', '#ffb04a');
  sfx.select();
}

function hostDrink(bid: number): void {
  const b = bases.find(x => x.id === bid);
  if (!b || b.charges <= 0) return;
  b.charges--;
  mpSendMsg({ t: 'cevent', k: 'drink', bid, left: b.charges });
  applyEvent({ k: 'drink', bid, left: b.charges });
}

// ------------------------------------------------------------
// Инвентарь (Tab) и окно лута ящика (E) — в духе Rust
// ------------------------------------------------------------
function byIdEl(id: string): HTMLElement { return document.getElementById(id)!; }

export function coopToggleInv(): void {
  if (G.overlay === 'inv') { closeInvPanel(); return; }
  if (G.overlay !== null) return;
  G.overlay = 'inv';
  renderInvPanel();
  byIdEl('invPanel').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  sfx.select();
}

export function closeInvPanel(): void {
  if (G.overlay !== 'inv') return;
  byIdEl('invPanel').classList.add('hidden');
  G.overlay = null;
  relock();
}

function renderInvPanel(): void {
  const grid = byIdEl('invGrid');
  const slots: { label: string; n: number | string; dim?: boolean; active?: boolean }[] = [];
  const order: WType[] = ['fist', 'knuckle', 'rebar', 'brick', 'revolver'];
  order.forEach((w, i) => slots.push({
    label: (i + 1) + ' · ' + W_NAME[w], n: has[w] ? 'в руках' : 'нет', dim: !has[w], active: curW === w
  }));
  slots.push({ label: 'Еда (Q)', n: foodStock, dim: foodStock <= 0 });
  slots.push({ label: 'Патроны', n: ammoStock, dim: ammoStock <= 0 });
  slots.push({ label: 'Металл', n: inv.scrap, dim: inv.scrap <= 0 });
  slots.push({ label: 'Ткань', n: inv.cloth, dim: inv.cloth <= 0 });
  slots.push({ label: 'Аптечка (H)', n: inv.medkit, dim: inv.medkit <= 0 });
  grid.innerHTML = '';
  for (const s of slots) {
    const d = document.createElement('div');
    d.className = 'slot' + (s.dim ? ' dim' : '') + (s.active ? ' active' : '');
    const b = document.createElement('b');
    b.textContent = s.label;
    const i = document.createElement('i');
    i.textContent = String(s.n);
    d.append(b, i);
    grid.appendChild(d);
  }
}

export function coopUseMedkit(): void {
  if (inv.medkit <= 0) { addFloat('Аптечек нет', '#cfc4b0'); return; }
  if (hp >= 100) { addFloat('Силы полны', '#cfc4b0'); return; }
  inv.medkit--;
  hp = Math.min(100, hp + 50);
  addFloat('Аптечка: +50 сил', '#9ad89a');
  sfx.gulp();
  if (G.overlay === 'inv') renderInvPanel();
}

export function coopTryOpenLoot(): void {
  const l = loots.find(x => !x.looted && Math.hypot(x.x - player.x, x.z - player.z) < 2.4);
  if (!l) return;
  openLoot = l;
  renderLootPanel();
  G.overlay = 'loot';
  byIdEl('lootPanel').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  sfx.creakOpen();
}

export function closeLootPanel(): void {
  if (G.overlay !== 'loot') return;
  openLoot = null;
  byIdEl('lootPanel').classList.add('hidden');
  G.overlay = null;
  relock();
}

function renderLootPanel(): void {
  const list = byIdEl('lootList');
  list.innerHTML = '';
  if (!openLoot) return;
  for (const s of openLoot.contents) {
    const d = document.createElement('div');
    d.className = 'lootRow';
    const sp = document.createElement('span');
    sp.textContent = ITEM_NAME[s.item];
    const b = document.createElement('b');
    b.textContent = '×' + s.n;
    d.append(sp, b);
    list.appendChild(d);
  }
}

export function coopTakeLoot(): void {
  const l = openLoot;
  closeLootPanel();
  if (!l || l.looted) return;
  markLooted(l.id);
  openerGains(l.id); // всё содержимое — открывателю
  if (isCoopHost) hostLoot(l.id);
  else mpSendMsg({ t: 'caction', k: 'loot', lid: l.id });
}

byIdEl('lootTake').addEventListener('click', () => coopTakeLoot());
byIdEl('lootClose').addEventListener('click', () => closeLootPanel());
byIdEl('invClose').addEventListener('click', () => closeInvPanel());

// ------------------------------------------------------------
// Финал
// ------------------------------------------------------------
function showCoopEnd(win: boolean): void {
  const el = document.getElementById('coopEnd')!;
  el.classList.remove('hidden');
  document.getElementById('coopEndTitle')!.textContent = win ? 'ГОН УДАЛСЯ!' : 'СВИНЬИ ПОТЕРЯНЫ';
  document.getElementById('coopEndText')!.textContent = win
    ? 'Стадо в загоне. Ты заработал ' + money + 'р. Настоящий свинопас 90-х!'
    : 'Все свиньи разбежались или сгинули по дороге. Попробуйте снова — вместе!';
  if (document.pointerLockElement) document.exitPointerLock();
}

export function coopIsRunning(): boolean { return built; }

/** Игрок (хост или гость) нажал «ГОТОВ» в лобби коопа. */
export function coopGuestReady(): void {
  selfReady = true;
  const btn = document.getElementById('coopReadyBtn') as HTMLButtonElement | null;
  if (btn) { btn.textContent = 'ЖДЁМ ОСТАЛЬНЫХ...'; btn.disabled = true; }
  if (mpIsHost()) checkAllReady();
  else {
    document.getElementById('coopReady')?.classList.add('hidden');
    mpSendMsg({ t: 'cready' });
  }
}

export function coopJump(): void {
  if (player.y <= 1.71 && player.vy <= 0) player.vy = 4.4;
}

export function coopRestartAll(): void {
  // перезагрузка приложения — самый надёжный «заново» для коопа
  location.reload();
}

// хук сетевых сообщений подключается один раз при загрузке модуля
setMpMessageHook(coopNetHook);

/** Отладка: сольный вход в кооп без сервера (?blob в URL). */
export function coopDebugSolo(): void {
  if (built) return;
  beginCoop(true, 777);
}
