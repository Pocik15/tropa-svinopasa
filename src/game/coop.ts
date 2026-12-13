import * as THREE from 'three';
import { G, scene, camera, player, refs, addFloat } from './state';
import { lam, makeNPC, skyDome } from '../world/factories';
import { spawnModel, makeAnimated, type AnimHandle } from '../world/models';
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
}
interface Pig {
  id: number; g: THREE.Group; x: number; z: number; yaw: number;
  hp: number; safe: boolean; dead: boolean; wt: number; wx: number; wz: number;
}
interface LootPoint { id: number; g: THREE.Group; x: number; z: number; looted: boolean; }
interface Shop { id: number; x: number; z: number; kind: 'shop' | 'gas'; robbed: boolean; }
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

function makeShopMesh(kind: 'shop' | 'gas', x: number, z: number, sign: number): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'shop') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(9, 4.6, 6), lam({ color: 0xb8a888 }));
    body.position.y = 2.3; body.castShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.4, 6.6), lam({ color: 0x5a3a20 }));
    roof.position.y = 4.8;
    const board = new THREE.Mesh(new THREE.BoxGeometry(7, 1.1, 0.2), lam({ color: sign }));
    board.position.set(0, 4, 3.1);
    g.add(body, roof, board);
    addO(x - 4.6, x + 4.6, z - 3.1, z + 3.1);
  } else {
    // заправка: навес на столбах + киоск
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(12, 0.5, 8), lam({ color: 0xc23b2e }));
    canopy.position.y = 4.4;
    g.add(canopy);
    for (const px of [-5, 5]) for (const pz of [-3, 3]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.4, 6), lam({ color: 0x8a8a92 }));
      p.position.set(px, 2.2, pz);
      g.add(p);
    }
    const kiosk = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 4), lam({ color: 0xd8d0c0 }));
    kiosk.position.set(0, 1.5, 5.5); kiosk.castShadow = true;
    const board = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1, 0.2), lam({ color: 0xc23b2e }));
    board.position.set(0, 3.4, 7.5);
    g.add(kiosk, board);
    addO(x - 2.6, x + 2.6, z + 3.4, z + 7.6);
    // колонки
    for (const px of [-2.4, 2.4]) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.4, 0.5), lam({ color: 0xc23b2e }));
      pump.position.set(px, 0.7, 0);
      g.add(pump);
      addO(x + px - 0.5, x + px + 0.5, z - 0.5, z + 0.5);
    }
  }
  g.position.set(x, 0, z);
  return g;
}

function makeHouse(x: number, z: number, renovated: boolean): THREE.Group {
  const g = new THREE.Group();
  const wall = renovated ? 0xd8c8a0 : 0x7a6a58;
  const roofC = renovated ? 0x8a4a2a : 0x4a4038;
  const body = new THREE.Mesh(new THREE.BoxGeometry(7, 3.4, 5.4), lam({ color: wall }));
  body.position.y = 1.7; body.castShadow = true;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.8, 1.8, 4), lam({ color: roofC }));
  roof.position.y = 4.3; roof.rotation.y = Math.PI / 4;
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.9, 0.1), lam({ color: renovated ? 0x6a3a1a : 0x2a221a }));
  door.position.set(0, 0.95, 2.75);
  g.add(body, roof, door);
  // окна: у обновлённого — тёплый свет
  for (const wx of [-2.2, 2.2]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.1),
      lam({ color: renovated ? 0xffe9a8 : 0x14100c, emissive: renovated ? 0x665522 : 0x000000 }));
    win.position.set(wx, 1.9, 2.76);
    g.add(win);
  }
  g.position.set(x, 0, z);
  addO(x - 3.6, x + 3.6, z - 2.8, z + 2.8);
  return g;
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
    const g = makeShopMesh(d.kind, d.x, d.z, [0x2e6a3a, 0xc23b2e, 0xc23b2e, 0x2e5a8a][i]);
    world.add(g);
    shops.push({ id: i, x: d.x, z: d.z, kind: d.kind, robbed: false });
  });
  const houseDefs: { x: number; z: number }[] = [
    { x: 12, z: -70 }, { x: -13, z: -170 }, { x: 13, z: -330 },
    { x: -12, z: -480 }, { x: 12, z: -620 }
  ];
  houseDefs.forEach((d, i) => {
    const g = makeHouse(d.x, d.z, false);
    world.add(g);
    houses.push({ id: i, g, x: d.x, z: d.z, renovated: false });
    // заходимые дома: проём в коллизии + внутренность
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4.8), lam({ color: 0x6a5a44 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(d.x, 0.02, d.z);
    const table = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 0.9), lam({ color: 0x5a4028 }));
    table.position.set(d.x - 1.8, 0.4, d.z - 1.2);
    table.castShadow = true;
    world.add(floor, table);
  });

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

  // декор: деревья, кусты, столбы, билборды, брошенные машины
  for (let i = 0; i < 160; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = side * (9 + rnd() * 44);
    const z = 5 - rnd() * (WORLD_LEN - 30);
    world.add(makeTree(rnd, x, z));
  }
  for (let i = 0; i < 120; i++) {
    const x = (rnd() - 0.5) * (HALF_X * 2 - 8);
    const z = 5 - rnd() * (WORLD_LEN - 30);
    world.add(makeBush(rnd, x, z));
  }
  // валуны и грибы у дороги
  for (let i = 0; i < 26; i++) {
    const isRock = rnd() < 0.6;
    const m = spawnModel(isRock ? 'rock' : 'mushroom', isRock ? 0.5 + rnd() * 0.8 : 0.22 + rnd() * 0.16);
    if (!m) break;
    const side = rnd() < 0.5 ? -1 : 1;
    m.position.set(side * (6 + rnd() * 34), 0, 5 - rnd() * (WORLD_LEN - 30));
    m.rotation.y = rnd() * Math.PI * 2;
    world.add(m);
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
  // живая трава одним InstancedMesh
  const grassCount = 4200;
  const grassGeo = new THREE.PlaneGeometry(0.55, 0.4);
  const grassMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
  const gColor = new THREE.Color();
  const gM4 = new THREE.Matrix4();
  const gEuler = new THREE.Euler();
  const gQuat = new THREE.Quaternion();
  const gPos = new THREE.Vector3();
  const gScale = new THREE.Vector3();
  for (let i = 0; i < grassCount; i++) {
    const gx = (rnd() - 0.5) * (HALF_X * 2 - 4);
    const gz = 8 - rnd() * (WORLD_LEN - 20);
    gPos.set(gx, 0.16, gz);
    gEuler.set(0, rnd() * Math.PI, (rnd() - 0.5) * 0.3);
    gQuat.setFromEuler(gEuler);
    const s = 0.7 + rnd() * 0.9;
    gScale.set(s, s * (0.8 + rnd() * 0.6), s);
    gM4.compose(gPos, gQuat, gScale);
    grass.setMatrixAt(i, gM4);
    gColor.setHSL(0.24 + rnd() * 0.06, 0.45 + rnd() * 0.2, 0.3 + rnd() * 0.12);
    grass.setColorAt(i, gColor);
  }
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

  // точки лута: ящики и бочки вдоль дороги
  loots = [];
  for (let i = 0; i < 16; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = side * (5 + rnd() * 12);
    const z = -30 - rnd() * (WORLD_LEN - 80);
    const g = new THREE.Group();
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), lam({ color: 0x9a7a4a }));
    crate.position.y = 0.35; crate.castShadow = true;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), lam({ color: 0x7a5a34 }));
    lid.position.y = 0.75;
    g.add(crate, lid);
    g.position.set(x, 0, z);
    world.add(g);
    loots.push({ id: i, g, x, z, looted: false });
  }
  // жирный лут внутри завода
  for (let i = 0; i < 6; i++) {
    const x = fx + (rnd() - 0.5) * (fw - 10);
    const z = fz + (rnd() - 0.5) * (fd - 8);
    const g = new THREE.Group();
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), lam({ color: 0x6a8a5a }));
    crate.position.y = 0.35; crate.castShadow = true;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), lam({ color: 0x4a6a3a }));
    lid.position.y = 0.75;
    g.add(crate, lid);
    g.position.set(x, 0, z);
    world.add(g);
    loots.push({ id: 16 + i, g, x, z, looted: false });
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
  // оружие в руке — примитив
  const colors: Record<Enemy['type'], number> = {
    brawler: 0xb8b8c0, heavy: 0x8a6a5a, thrower: 0xb05038, gunner: 0x2a2a2e,
    civ_f: 0x000000, civ_h: 0x8a6a5a
  };
  if (type !== 'civ_f') {
    const sizes: Record<Enemy['type'], [number, number, number]> = {
      brawler: [0.12, 0.06, 0.14], heavy: [0.05, 0.05, 1.1], thrower: [0.16, 0.1, 0.24], gunner: [0.06, 0.08, 0.3],
      civ_f: [0, 0, 0], civ_h: [0.05, 0.05, 0.9]
    };
    const s = sizes[type];
    const w = new THREE.Mesh(new THREE.BoxGeometry(...s), lam({ color: colors[type] }));
    w.position.set(0.3, 0.9, 0.15);
    g.add(w);
  }
  const hp = { brawler: 30, heavy: 55, thrower: 30, gunner: 40, civ_f: 20, civ_h: 25 }[type];
  enemies.push({ id: nextEid++, type, g, x, z, yaw: 0, hp, maxHp: hp, homeX: x, homeZ: z, aggro: false, cd: 0, dead: false });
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
  const ids = getRemoteIds();
  const all = selfReady && ids.every(id => readySet.has(id));
  const st = 'Готовы: ' + (readySet.size + (selfReady ? 1 : 0)) + ' из ' + (ids.length + 1);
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
  has = { fist: true, knuckle: false, rebar: false, brick: false, revolver: false };
  curW = 'fist';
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
  if (t === 'ccoop') {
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
      } else if (e.cd <= 0 && d <= mr + 1.2) {
        e.cd = e.type === 'gunner' ? 2.4 : e.type === 'thrower' ? 2.8 : 1.1;
        if (e.type === 'gunner') {
          enemyShoot(e, target);
        } else if (e.type === 'thrower') {
          enemyBrick(e, target);
        } else {
          hurtPlayerLocal(target.id, 6 + (Math.random() * 6 | 0));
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
      m: money, f: foodStock, a: ammoStock,
      e: enemies.map(e => [e.id, +e.x.toFixed(1), +e.z.toFixed(1), +e.yaw.toFixed(2), e.hp, e.dead ? 1 : 0]),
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
  sfx.thud();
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
    money += e.type === 'civ_f' ? 0 : 10 + (Math.random() * 20 | 0);
    mpSendMsg({ t: 'cevent', k: 'kill', eid, money });
  }
}

function hostAction(m: Record<string, unknown>): void {
  const k = m.k as string;
  if (k === 'eat') {
    if (foodStock > 0) {
      foodStock--;
      hunger = Math.min(100, hunger + 45);
      mpSendMsg({ t: 'cevent', k: 'stock', f: foodStock });
      mpSendMsg({ t: 'cevent', k: 'eat' });
    }
  } else if (k === 'shot') {
    if (ammoStock > 0) {
      ammoStock--;
      mpSendMsg({ t: 'cevent', k: 'shot', a: ammoStock });
    }
  } else if (k === 'buyfood') {
    if (money >= 15) { money -= 15; foodStock++; mpSendMsg({ t: 'cevent', k: 'stock', m: money, f: foodStock }); }
  } else if (k === 'buyammo') {
    if (money >= 25) { money -= 25; ammoStock += 6; mpSendMsg({ t: 'cevent', k: 'stock', m: money, a: ammoStock }); }
  } else if (k === 'loot') {
    hostLoot(m.lid as number, m.from as number);
  } else if (k === 'rob') {
    const s = shops.find(s => s.id === m.sid);
    if (s && !s.robbed) {
      s.robbed = true;
      const take = 40 + (Math.random() * 40 | 0);
      money += take; foodStock += 2; ammoStock += 6;
      // ограбление злит окрестных мирных и зовёт охрану
      for (const e of enemies) if (e.type === 'civ_f' && Math.hypot(e.x - s.x, e.z - s.z) < 25) e.type = 'civ_h';
      for (let i = 0; i < 2; i++) {
        const rx = s.x + (Math.random() - 0.5) * 8, rz = s.z + 6 + Math.random() * 6;
        spawnEnemy(Math.random() < 0.5 ? 'brawler' : 'gunner', rx, rz, Math.random);
        const e = enemies[enemies.length - 1];
        e.aggro = true;
      }
      mpSendMsg({ t: 'cevent', k: 'rob', sid: s.id, m: money, f: foodStock, a: ammoStock, took: take });
    }
  } else if (k === 'drink') {
    const b = bases.find(x => x.id === m.bid);
    if (b) {
      b.charges = m.left as number;
      mpSendMsg({ t: 'cevent', k: 'drink', bid: b.id, left: b.charges });
    }
  } else if (k === 'house') {
    const h = houses.find(h => h.id === m.hid);
    if (h && !h.renovated && money >= 100) {
      money -= 100;
      h.renovated = true;
      renovateHouse(h);
      mpSendMsg({ t: 'cevent', k: 'house', hid: h.id, m: money });
    }
  }
}

function renovateHouse(h: House): void {
  const body = h.g.children[0] as THREE.Mesh;
  (body.material as THREE.MeshLambertMaterial).color.setHex(0xd8c8a0);
  const roof = h.g.children[1] as THREE.Mesh;
  (roof.material as THREE.MeshLambertMaterial).color.setHex(0x8a4a2a);
}

// ------------------------------------------------------------
// Гость: применение состояния хоста и событий
// ------------------------------------------------------------
function applyHostState(m: Record<string, unknown>): void {
  money = m.m as number; foodStock = m.f as number; ammoStock = m.a as number;
  const es = m.e as number[][];
  for (const [id, x, z, yaw, hp, dead] of es) {
    const e = enemies.find(x => x.id === id);
    if (!e) continue;
    e.x = x; e.z = z; e.yaw = yaw; e.hp = hp;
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
    (l.g.children[0] as THREE.Mesh).position.y = 0.15;
    (l.g.children[1] as THREE.Mesh).visible = false;
    (l.g.children[0] as THREE.Mesh).scale.y = 0.4;
  }
}

function applyEvent(m: Record<string, unknown>): void {
  const k = m.k as string;
  if (k === 'stock') {
    if (m.m !== undefined) money = m.m as number;
    if (m.f !== undefined) foodStock = m.f as number;
    if (m.a !== undefined) ammoStock = m.a as number;
  } else if (k === 'eat') {
    hunger = Math.min(100, hunger + 45);
  } else if (k === 'shot') {
    if (m.a !== undefined) ammoStock = m.a as number;
  } else if (k === 'rob') {
    const s = shops.find(x => x.id === m.sid);
    if (s) s.robbed = true;
    money = m.m as number; foodStock = m.f as number; ammoStock = m.a as number;
    addFloat('Ограблено! +' + m.took + 'р', '#ff9a6a');
  } else if (k === 'drink') {
    const b = bases.find(x => x.id === m.bid);
    if (b && b.charges > 0) {
      b.charges = m.left as number;
      hp = Math.min(100, hp + 35);
      hunger = Math.min(100, hunger + 10);
      addFloat('Алкашка в деле! +35 сил', '#ffb04a');
      sfx.select();
    }
  } else if (k === 'house') {
    money = m.m as number;
    addFloat('Дом обновлён! Здесь можно отогреться', '#9ad89a');
  } else if (k === 'give') {
    if (m.who === mpMyId()) {
      const w = m.w as WType;
      has[w] = true;
      addFloat('Найдено оружие: ' + W_NAME[w] + ' (клавиша ' + (['fist', 'knuckle', 'rebar', 'brick', 'revolver'].indexOf(w) + 1) + ')', '#ffd97a');
    }
  } else if (k === 'loot') {
    markLooted(m.lid as number);
    addFloat(m.msg as string, '#ffd97a');
  } else if (k === 'kill') {
    money = m.money as number;
    addFloat('Враг повержен!', '#ffd97a');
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
      sfx.thud();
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
    if (isCoopHost) {
      ammoStock--;
      mpSendMsg({ t: 'cevent', k: 'shot', a: ammoStock });
    } else {
      mpSendMsg({ t: 'caction', k: 'shot' });
    }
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
    sfx.thud();
    if (best) {
      const dmg = W_DMG.revolver;
      if (isCoopHost) applyHit(best.id, dmg, 0);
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
    if (isCoopHost) applyHit(e.id, W_DMG[w], 0);
    else mpSendMsg({ t: 'chit', eid: e.id, dmg: W_DMG[w] });
  }
  sfx.thud();
  if (hitAny) addFloat('Удар!', '#ffd97a');
}

function tryLoot(l: LootPoint): void {
  if (l.looted) return;
  markLooted(l.id);
  if (isCoopHost) hostLoot(l.id, mpMyId());
  else mpSendMsg({ t: 'caction', k: 'loot', lid: l.id });
}

function hostLoot(lid: number, from: number): void {
  const l = loots.find(x => x.id === lid);
  if (!l || l.looted) return;
  l.looted = true;
  const roll = Math.random();
  if (roll < 0.3) {
    ammoStock += 4;
    mpSendMsg({ t: 'cevent', k: 'loot', lid, msg: 'Лут: +4 патрона', a: ammoStock });
    applyEvent({ k: 'loot', lid, msg: 'Лут: +4 патрона', a: ammoStock });
  } else if (roll < 0.55) {
    foodStock += 1;
    mpSendMsg({ t: 'cevent', k: 'loot', lid, msg: 'Лут: +еда', f: foodStock });
    applyEvent({ k: 'loot', lid, msg: 'Лут: +еда', f: foodStock });
  } else if (roll < 0.8) {
    const got = 10 + (Math.random() * 25 | 0);
    money += got;
    mpSendMsg({ t: 'cevent', k: 'loot', lid, msg: 'Лут: +' + got + 'р', m: money });
    applyEvent({ k: 'loot', lid, msg: 'Лут: +' + got + 'р', m: money });
  } else {
    const w: WType = (['knuckle', 'rebar', 'brick', 'revolver'] as WType[])[(Math.random() * 4) | 0];
    mpSendMsg({ t: 'cevent', k: 'give', who: from, w });
    applyEvent({ k: 'give', who: from, w });
  }
}

// покупка/грабеж вызываются из main.ts по клавишам
export function coopBuyFood(): void {
  const s = nearShop(); if (!s) return;
  if (isCoopHost) hostAction({ k: 'buyfood' });
  else mpSendMsg({ t: 'caction', k: 'buyfood' });
  sfx.select();
}
export function coopBuyAmmo(): void {
  const s = nearShop(); if (!s) return;
  if (isCoopHost) hostAction({ k: 'buyammo' });
  else mpSendMsg({ t: 'caction', k: 'buyammo' });
  sfx.select();
}
export function coopRob(): void {
  const s = nearShop(); if (!s || s.robbed) return;
  if (isCoopHost) hostAction({ k: 'rob', sid: s.id });
  else mpSendMsg({ t: 'caction', k: 'rob', sid: s.id });
}
export function coopEat(): void {
  if (isCoopHost) hostAction({ k: 'eat' });
  else mpSendMsg({ t: 'caction', k: 'eat' });
}
export function coopRenovate(): void {
  let near: House | null = null; let nd = 6;
  for (const h of houses) {
    if (h.renovated) continue;
    const d = Math.hypot(h.x - player.x, h.z - player.z);
    if (d < nd) { nd = d; near = h; }
  }
  if (!near) return;
  if (isCoopHost) hostAction({ k: 'house', hid: near.id });
  else mpSendMsg({ t: 'caction', k: 'house', hid: near.id });
}

function nearShop(): Shop | null {
  let near: Shop | null = null; let nd = 7;
  for (const s of shops) {
    const d = Math.hypot(s.x - player.x, s.z - player.z);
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
            if (isCoopHost) applyHit(e.id, W_DMG.brick, 0);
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
  const l = loots.find(l => !l.looted && Math.hypot(l.x - player.x, l.z - player.z) < 2.2);
  const b = bases.find(b => Math.hypot(b.x - player.x, b.z - player.z) < 3);
  const s = shops.find(s => Math.hypot(s.x - player.x, s.z - player.z) < 7);
  const h = houses.find(h => !h.renovated && Math.hypot(h.x - player.x, h.z - player.z) < 7);
  if (l) hint = 'E — обыскать ящик';
  else if (b) hint = 'E — алкашка, глотнуть (+35 сил). Осталось: ' + b.charges;
  else if (s) hint = s.robbed ? 'Здесь уже обчистили' :
    'E — купить еду (15р) · R — патроны (25р) · T — ГРАБИТЬ';
  else if (h) hint = 'E — обновить дом (100р): лечение рядом';
  byId('coopHint').textContent = hint;
}

// ------------------------------------------------------------
// Ввод
// ------------------------------------------------------------
export function coopInteract(): void {
  const l = loots.find(l => !l.looted && Math.hypot(l.x - player.x, l.z - player.z) < 2.2);
  if (l) { tryLoot(l); return; }
  const b = bases.find(b => Math.hypot(b.x - player.x, b.z - player.z) < 3);
  if (b) { coopDrink(); return; }
  const s = shops.find(s => !s.robbed && Math.hypot(s.x - player.x, s.z - player.z) < 7);
  if (s) { coopBuyFood(); return; }
  const h = houses.find(h => !h.renovated && Math.hypot(h.x - player.x, h.z - player.z) < 7);
  if (h) { coopRenovate(); return; }
}

// алкашка: у костра восполняем силы (заряды у базы общие)
export function coopDrink(): void {
  const b = bases.find(b => Math.hypot(b.x - player.x, b.z - player.z) < 3);
  if (!b) return;
  if (b.charges <= 0) { addFloat('Алкашка кончилась...', '#cfc4b0'); return; }
  if (isCoopHost) hostDrink(b.id);
  else mpSendMsg({ t: 'caction', k: 'drink', bid: b.id });
}

function hostDrink(bid: number): void {
  const b = bases.find(x => x.id === bid);
  if (!b || b.charges <= 0) return;
  b.charges--;
  mpSendMsg({ t: 'cevent', k: 'drink', bid, left: b.charges });
  applyEvent({ k: 'drink', bid, left: b.charges });
}

// ------------------------------------------------------------
// Финал
// ------------------------------------------------------------
function showCoopEnd(win: boolean): void {
  const el = document.getElementById('coopEnd')!;
  el.classList.remove('hidden');
  document.getElementById('coopEndTitle')!.textContent = win ? 'ГОН УДАЛСЯ!' : 'СВИНЬИ ПОТЕРЯНЫ';
  document.getElementById('coopEndText')!.textContent = win
    ? 'Стадо в загоне. Команда заработала ' + money + 'р. Настоящие свинопасы 90-х!'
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
