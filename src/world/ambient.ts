import * as THREE from 'three';
import { refs, player, G } from '../game/state';
import { lam, rnd, box, makeNPC } from './factories';
import { catSfx } from '../core/audio';

// ============================================================
// ЖИВОЕ ОКРУЖЕНИЕ: куры, птицы, бабочки, дым, мотыльки,
// светлячки, коты, толпа. Каждый объект — апдейтер в списке.
// ============================================================

export const CATS_GOAL = 10;

type Updater = (dt: number, t: number) => void;
let updaters: Updater[] = [];

export function resetAmbient(): void { updaters = []; cats.length = 0; }

interface Cat {
  g: THREE.Group;
  head: THREE.Mesh; tail: THREE.Mesh;
  fedLevel: number;
  baseScale: number;
  runTo: { x: number; z: number } | null;
  runT: number;
}
const cats: Cat[] = [];

/** Ближайший кот в радиусе r от игрока — можно кормить. */
export function isCatNear(r = 2.2): boolean {
  for (const c of cats) {
    if (Math.hypot(c.g.position.x - player.x, c.g.position.z - player.z) < r) return true;
  }
  return false;
}

/** Покормить ближайшего кота: мяу, рост, остальные сбегаются. Возвращает true если накормил. */
export function feedNearestCat(r = 2.2): boolean {
  let best: Cat | null = null, bd = r;
  for (const c of cats) {
    const d = Math.hypot(c.g.position.x - player.x, c.g.position.z - player.z);
    if (d < bd) { bd = d; best = c; }
  }
  if (!best) return false;
  catSfx.feed();
  if (best.fedLevel < 3) {
    best.fedLevel++;
    best.g.scale.setScalar(best.baseScale * (1 + best.fedLevel * 0.22));
  }
  // мяуканье сзывается: коты в радиусе 25 бегут к накормленному
  for (const c of cats) {
    if (c === best) continue;
    if (Math.hypot(c.g.position.x - best.g.position.x, c.g.position.z - best.g.position.z) < 25) {
      c.runTo = { x: best.g.position.x + rnd(-0.8, 0.8), z: best.g.position.z + rnd(-0.8, 0.8) };
      c.runT = 5;
    }
  }
  G.catsFed++;
  return true;
}

export function updateAmbient(dt: number): void {
  const t = performance.now() / 1000;
  for (const u of updaters) u(dt, t);
}

function add(o: THREE.Object3D): boolean {
  if (!refs.world) return false;
  refs.world.add(o);
  return true;
}

// ------------------------------------------------------------
// Курица / голубь (gray) — бродит, клюёт
// ------------------------------------------------------------
export function addChicken(x: number, z: number, gray = false, scale = 1): void {
  const g = new THREE.Group();
  const col = gray ? 0x8a9098 : [0xd8c8a8, 0xc05838, 0xe8dcc8][(Math.random() * 3) | 0];
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), lam({ color: col }));
  body.scale.set(1.15, 0.95, 0.9); body.position.y = 0.2; body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), lam({ color: col }));
  head.position.set(0.14, 0.36, 0);
  g.add(head);
  if (!gray) {
    const comb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 0.05), lam({ color: 0xd03030 }));
    comb.position.set(0.13, 0.46, 0);
    g.add(comb);
  }
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.07, 6), lam({ color: 0xe8a03c }));
  beak.rotation.z = -Math.PI / 2; beak.position.set(0.23, 0.35, 0);
  g.add(beak);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.15, 6), lam({ color: col }));
  tail.rotation.z = Math.PI / 2.4; tail.position.set(-0.19, 0.28, 0);
  g.add(tail);
  g.position.set(x, 0, z);
  g.rotation.y = Math.random() * Math.PI * 2;
  g.scale.setScalar(scale);
  if (!add(g)) return;

  let t = 0, waitT = rnd(0.4, 2.5);
  const hx = x, hz = z;
  let tx = x, tz = z;
  const peck = () => {
    const p = Math.max(0, Math.sin(t * 7));
    head.position.y = 0.36 - p * 0.16;
    beak.position.y = 0.35 - p * 0.16;
  };
  updaters.push((dt) => {
    t += dt;
    if (waitT > 0) {
      waitT -= dt;
      peck();
      return;
    }
    const dx = tx - g.position.x, dz = tz - g.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.08) {
      waitT = rnd(0.8, 3);
      tx = hx + rnd(-1.6, 1.6); tz = hz + rnd(-1.6, 1.6);
      return;
    }
    const targetYaw = Math.atan2(-dx, -dz);
    let dy = targetYaw - g.rotation.y;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    g.rotation.y += dy * Math.min(1, 6 * dt);
    g.position.x += (dx / d) * 0.55 * dt;
    g.position.z += (dz / d) * 0.55 * dt;
    g.position.y = Math.abs(Math.sin(t * 9)) * 0.03;
    head.position.y = 0.36; beak.position.y = 0.35;
  });
}

// ------------------------------------------------------------
// Стая птиц в небе — кружит
// ------------------------------------------------------------
export function addBirds(cx: number, cz: number, y = 15, n = 5): void {
  const g = new THREE.Group();
  const mat = lam({ color: 0x2a2a30 });
  const birds: THREE.Mesh[] = [];
  for (let i = 0; i < n; i++) {
    const b = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 4), mat);
    b.rotation.x = Math.PI / 2;
    g.add(b);
    birds.push(b);
  }
  if (!add(g)) return;
  const phases = birds.map(() => rnd(0, Math.PI * 2));
  const radii = birds.map(() => rnd(2.5, 6));
  let a = 0;
  updaters.push((dt) => {
    a += dt * 0.25;
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      b.position.set(
        Math.cos(a + phases[i]) * radii[i],
        y + Math.sin(a * 2 + phases[i]) * 0.8 + i * 0.4,
        Math.sin(a + phases[i]) * radii[i] * 0.7
      );
      b.rotation.y = -(a + phases[i]) + Math.PI;
      b.scale.z = 0.6 + Math.abs(Math.sin((a + phases[i]) * 9)) * 0.7; // взмахи
    }
  });
}

// ------------------------------------------------------------
// Бабочка — порхает у земли
// ------------------------------------------------------------
export function addButterfly(x: number, z: number): void {
  const g = new THREE.Group();
  const col = [0xe8709a, 0xe8c84a, 0x7ab8e8, 0xe88a4a][(Math.random() * 4) | 0];
  const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
  const wl = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.09), mat);
  wl.position.x = -0.06;
  const wr = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.09), mat);
  wr.position.x = 0.06;
  g.add(wl, wr);
  if (!add(g)) return;
  let t = rnd(0, 10);
  const hx = x, hz = z;
  updaters.push((dt) => {
    t += dt;
    g.position.set(
      hx + Math.sin(t * 0.7) * 2.2,
      0.9 + Math.sin(t * 1.7) * 0.45,
      hz + Math.cos(t * 0.9) * 2.2
    );
    g.rotation.y = t * 1.2;
    const flap = Math.sin(t * 22) * 1.1;
    wl.rotation.y = flap; wr.rotation.y = -flap;
  });
}

// ------------------------------------------------------------
// Дым из трубы — клубы поднимаются и тают
// ------------------------------------------------------------
export function addSmoke(x: number, y: number, z: number): void {
  const g = new THREE.Group();
  const N = 5;
  const puffs: { m: THREE.Mesh; phase: number }[] = [];
  for (let i = 0; i < N; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 7, 6),
      new THREE.MeshBasicMaterial({ color: 0xd8d8e0, transparent: true, opacity: 0.5 }));
    g.add(m);
    puffs.push({ m, phase: i / N });
  }
  g.position.set(x, y, z);
  if (!add(g)) return;
  let t = 0;
  updaters.push((dt) => {
    t += dt * 0.28;
    for (const p of puffs) {
      const k = (t + p.phase) % 1;
      p.m.position.set(Math.sin((t + p.phase) * 9) * 0.25, k * 3.4, Math.cos((t + p.phase) * 7) * 0.2);
      p.m.scale.setScalar(0.6 + k * 1.6);
      (p.m.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - k);
    }
  });
}

// ------------------------------------------------------------
// Мельница — крутит крылья
// ------------------------------------------------------------
export function addWindmill(x: number, z: number, s = 1.6): void {
  const g = new THREE.Group();
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.9 * s, 1.3 * s, 4 * s, 8), lam({ color: 0xcbb694 }));
  tower.position.y = 2 * s; tower.castShadow = true;
  g.add(tower);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.35 * s, 1.2 * s, 8), lam({ color: 0x6e4a28 }));
  roof.position.y = 4.6 * s;
  g.add(roof);
  const blades = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const wing = box(0.35 * s, 2.6 * s, 0.06, lam({ color: 0xe8dcc0 }), 0, 1.3 * s, 0);
    const pivot = new THREE.Group();
    pivot.add(wing);
    pivot.rotation.z = i * Math.PI / 2;
    blades.add(pivot);
  }
  blades.position.set(0, 4.2 * s, 1.15 * s);
  g.add(blades);
  g.position.set(x, 0, z);
  g.rotation.y = Math.atan2(-x, -z) + Math.PI; // крыльями к дороге
  if (!add(g)) return;
  updaters.push((dt) => { blades.rotation.z += dt * 0.9; });
}

// ------------------------------------------------------------
// Колодец / стог / пугало / бочка / ящик — статичные декорации
// ------------------------------------------------------------
export function addWell(x: number, z: number): void {
  const g = new THREE.Group();
  const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.8, 10), lam({ color: 0x8a8a92 }));
  stone.position.y = 0.4; stone.castShadow = true;
  g.add(stone);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.65, 10), lam({ color: 0x2a4a6a }));
  water.rotation.x = -Math.PI / 2; water.position.y = 0.82;
  g.add(water);
  for (const px of [-0.8, 0.8]) g.add(box(0.12, 1.9, 0.12, lam({ color: 0x6e4a28 }), px, 1.3, 0));
  g.add(box(2.1, 0.1, 1.1, lam({ color: 0x8a5a30 }), 0, 2.3, 0));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.6, 4), lam({ color: 0x5a3a1a }));
  roof.position.y = 2.65; roof.rotation.y = Math.PI / 4;
  g.add(roof);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), lam({ color: 0x4a3018 }));
  bar.rotation.z = Math.PI / 2; bar.position.y = 1.85;
  g.add(bar);
  g.position.set(x, 0, z);
  add(g);
}

export function addHaystack(x: number, z: number, s = 1): void {
  const g = new THREE.Group();
  const h = new THREE.Mesh(new THREE.ConeGeometry(1.1 * s, 1.5 * s, 8), lam({ color: 0xd8b858 }));
  h.position.y = 0.75 * s; h.castShadow = true;
  g.add(h);
  g.position.set(x, 0, z);
  add(g);
}

export function addScarecrow(x: number, z: number): void {
  const g = new THREE.Group();
  g.add(box(0.12, 1.8, 0.12, lam({ color: 0x6e4a28 }), 0, 0.9, 0));
  g.add(box(1.1, 0.1, 0.1, lam({ color: 0x6e4a28 }), 0, 1.45, 0));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), lam({ color: 0xd8b858 }));
  head.position.y = 1.75; head.castShadow = true;
  g.add(head);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.3, 6), lam({ color: 0x8a6a30 }));
  hat.position.y = 2;
  g.add(hat);
  const shirt = box(0.5, 0.5, 0.2, lam({ color: 0x9a4a4a }), 0, 1.2, 0);
  g.add(shirt);
  g.position.set(x, 0, z);
  add(g);
  updaters.push((_dt, t) => { g.rotation.z = Math.sin(t * 1.1) * 0.04; });
}

export function addBarrel(x: number, z: number): void {
  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.75, 10), lam({ color: 0x6e4a28 }));
  b.position.y = 0.38; b.castShadow = true;
  g.add(b);
  for (const by of [0.15, 0.6]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.025, 6, 12), lam({ color: 0x3a3a3a }));
    band.rotation.x = Math.PI / 2; band.position.y = by;
    g.add(band);
  }
  g.position.set(x, 0, z);
  g.rotation.y = Math.random() * Math.PI;
  add(g);
}

export function addCrate(x: number, z: number, s = 1): void {
  const m = box(0.6 * s, 0.6 * s, 0.6 * s, lam({ color: 0xa8845a }), x, 0.3 * s, z);
  m.rotation.y = rnd(-0.4, 0.4);
  add(m);
}

// ------------------------------------------------------------
// Светлячки (ночь) — плавают и мерцают
// ------------------------------------------------------------
export function addFireflies(cx: number, cz: number, w = 24, d = 30, n = 36): void {
  const base = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    base[i * 3] = cx + rnd(-w / 2, w / 2);
    base[i * 3 + 1] = rnd(0.4, 2.4);
    base[i * 3 + 2] = cz + rnd(-d / 2, d / 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
  const mat = new THREE.PointsMaterial({ color: 0xd8e86a, size: 0.09, transparent: true, opacity: 0.85 });
  const pts = new THREE.Points(geo, mat);
  if (!add(pts)) return;
  updaters.push((dt, t) => {
    const arr = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < n; i++) {
      arr.setY(i, base[i * 3 + 1] + Math.sin(t * 0.9 + i * 1.7) * 0.35);
    }
    arr.needsUpdate = true;
    mat.opacity = 0.55 + Math.sin(t * 2.3) * 0.3;
  });
}

// ------------------------------------------------------------
// Мотыльки у фонаря — вьются вокруг света
// ------------------------------------------------------------
export function addMoths(lx: number, lz: number): void {
  const n = 6;
  const base = new Float32Array(n * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xe8d8a0, size: 0.06, transparent: true, opacity: 0.9 }));
  if (!add(pts)) return;
  const seeds = Array.from({ length: n }, () => ({ a: rnd(0, 6.28), sp: rnd(1.5, 3), r: rnd(0.15, 0.45), ph: rnd(0, 6.28) }));
  updaters.push((dt, t) => {
    const arr = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < n; i++) {
      const s = seeds[i];
      s.a += s.sp * dt;
      arr.setXYZ(i,
        lx + Math.cos(s.a) * s.r,
        3.45 + Math.sin(t * 3 + s.ph) * 0.12,
        lz + Math.sin(s.a) * s.r);
    }
    arr.needsUpdate = true;
  });
}

// ------------------------------------------------------------
// Кот — сидит, шевелит хвостом; покормленный — растёт,
// мяукает и зовёт остальных
// ------------------------------------------------------------
export function addCat(x: number, z: number): void {
  const g = new THREE.Group();
  const col = [0x2a2a2a, 0x6a5244, 0x8a8a90, 0xd8d0c0][(Math.random() * 4) | 0];
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), lam({ color: col }));
  body.scale.set(1.3, 0.85, 0.9); body.position.y = 0.2; body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), lam({ color: col }));
  head.position.set(0.22, 0.32, 0);
  g.add(head);
  for (const ez of [-0.05, 0.05]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.08, 4), lam({ color: col }));
    ear.position.set(0.2, 0.44, ez);
    g.add(ear);
  }
  for (const ex of [-0.04, 0.04]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), lam({ color: 0xd8e86a }));
    eye.position.set(0.32, 0.34, ex);
    g.add(eye);
  }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.45, 6), lam({ color: col }));
  tail.position.set(-0.26, 0.32, 0);
  g.add(tail);
  g.position.set(x, 0, z);
  g.rotation.y = Math.random() * Math.PI * 2;
  if (!add(g)) return;
  const cat: Cat = { g, head, tail, fedLevel: 0, baseScale: 1, runTo: null, runT: 0 };
  cats.push(cat);
  updaters.push((dt, t) => {
    tail.rotation.x = Math.sin(t * 1.8) * 0.5;
    tail.rotation.z = 0.4 + Math.cos(t * 1.3) * 0.2;
    head.rotation.y = Math.sin(t * 0.4) * 0.3;
    if (cat.runTo && cat.runT > 0) {
      cat.runT -= dt;
      const dx = cat.runTo.x - g.position.x, dz = cat.runTo.z - g.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.6) {
        const targetYaw = Math.atan2(-dx, -dz);
        let dy = targetYaw - g.rotation.y;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        g.rotation.y += dy * Math.min(1, 8 * dt);
        g.position.x += (dx / d) * 2.1 * dt;
        g.position.z += (dz / d) * 2.1 * dt;
        g.position.y = Math.abs(Math.sin(t * 12)) * 0.08; // бежит вприпрыжку
        head.rotation.y = 0;
      } else {
        cat.runT = Math.min(cat.runT, 0.4); // добежал — чуть погуляет и уйдёт
        g.position.y = 0;
        if (cat.runT <= 0) { cat.runTo = null; }
      }
      if (Math.random() < dt * 0.5) catSfx.meow();
    } else {
      g.position.y = 0;
    }
  });
}

// ------------------------------------------------------------
// Плывущая дымка над землёй — большие полупрозрачные полотна
// ------------------------------------------------------------
export function addMist(cx: number, cz: number, w: number, d: number, color = 0xdde8f0, opacity = 0.13, n = 3): void {
  const mats: THREE.MeshBasicMaterial[] = [];
  const planes: { m: THREE.Mesh; baseX: number; baseZ: number; sp: number; ph: number }[] = [];
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: opacity * rnd(0.7, 1.15), depthWrite: false
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w * rnd(0.8, 1.3), d * rnd(0.8, 1.3)), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rnd(0, 6.28);
    m.position.set(cx + rnd(-w / 3, w / 3), 0.5 + i * 0.35, cz + rnd(-d / 3, d / 3));
    if (!add(m)) return;
    mats.push(mat);
    planes.push({ m, baseX: m.position.x, baseZ: m.position.z, sp: rnd(0.08, 0.25), ph: rnd(0, 6.28) });
  }
  updaters.push((dt, t) => {
    for (const p of planes) {
      p.m.position.x = p.baseX + Math.sin(t * p.sp + p.ph) * w * 0.25;
      p.m.position.z = p.baseZ + Math.cos(t * p.sp * 0.7 + p.ph) * d * 0.15;
    }
  });
}

// ------------------------------------------------------------
// Кусты и цветы
// ------------------------------------------------------------
export function addBush(x: number, z: number, s = 1): void {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rnd(0.25, 0.4) * s, 0),
      lam({ color: [0x3f7a3a, 0x4c8c44, 0x5a9a48][(Math.random() * 3) | 0] }));
    b.position.set(rnd(-0.2, 0.2) * s, rnd(0.15, 0.3) * s, rnd(-0.2, 0.2) * s);
    b.castShadow = true;
    g.add(b);
  }
  g.position.set(x, 0, z);
  add(g);
}

export function addFlowerPatch(x: number, z: number): void {
  const g = new THREE.Group();
  const n = 4 + (Math.random() * 4) | 0;
  for (let i = 0; i < n; i++) {
    const fx = rnd(-0.6, 0.6), fz = rnd(-0.6, 0.6);
    const stem = box(0.03, 0.22, 0.03, lam({ color: 0x4a8a3a }), fx, 0.11, fz, false);
    g.add(stem);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5),
      lam({ color: [0xe8709a, 0xe8c84a, 0xffffff, 0x9a7ae8][(Math.random() * 4) | 0] }));
    head.position.set(fx, 0.26, fz);
    g.add(head);
  }
  g.position.set(x, 0, z);
  add(g);
}

// ------------------------------------------------------------
// Прохожий — бродит по площади
// ------------------------------------------------------------
export function addPedestrian(x: number, z: number, w: number, d: number): void {
  const jackets = [0x5a4a6a, 0x4a5a3a, 0x6a4a3a, 0x3a4a5a, 0x7a5a4a];
  const npc = makeNPC({
    jacket: jackets[(Math.random() * jackets.length) | 0],
    pants: 0x2b2b2b,
    dress: Math.random() < 0.4,
    dressColor: [0x7a5a8a, 0x8a6a4a, 0x4a6a5a][(Math.random() * 3) | 0],
    hat: Math.random() < 0.3 ? 'cap' : undefined,
    scarf: Math.random() < 0.3
  });
  npc.position.set(x, 0, z);
  if (!add(npc)) return;
  let t = 0, waitT = rnd(0.5, 2);
  let tx = x, tz = z;
  updaters.push((dt) => {
    t += dt;
    if (waitT > 0) { waitT -= dt; return; }
    const dx = tx - npc.position.x, dz = tz - npc.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.15) {
      waitT = rnd(1, 4);
      tx = x + rnd(-w / 2, w / 2); tz = z + rnd(-d / 2, d / 2);
      return;
    }
    const targetYaw = Math.atan2(-dx, -dz);
    let dy = targetYaw - npc.rotation.y;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    npc.rotation.y += dy * Math.min(1, 5 * dt);
    npc.position.x += (dx / d) * 0.7 * dt;
    npc.position.z += (dz / d) * 0.7 * dt;
    npc.position.y = Math.abs(Math.sin(t * 7)) * 0.045;
  });
}
