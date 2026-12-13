import * as THREE from 'three';
import { TEX } from '../core/textures';
import { spawnModel, makeAnimated, hasModel } from './models';

export const lam = (opts: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(opts);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}

export interface NpcOpts {
  jacket?: number; pants?: number; skin?: number;
  dress?: boolean; dressColor?: number;
  fat?: boolean; hat?: 'cap' | 'beanie' | 'rich'; scarf?: boolean;
  chain?: boolean; goldchain?: boolean;
}

export function makeIzba(x: number, z: number, ry = 0, s = 1): THREE.Group {
  const g = new THREE.Group();
  g.add(box(5 * s, 3 * s, 4 * s, lam({ map: TEX.wood }), 0, 1.5 * s, 0));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.1 * s, 2 * s, 4), lam({ map: TEX.straw }));
  roof.position.y = 4 * s; roof.rotation.y = Math.PI / 4; roof.castShadow = true;
  g.add(roof);
  g.add(box(1.1, 1.1, 0.1, lam({ color: 0xffd97a, emissive: 0xffb040, emissiveIntensity: 0.6 }), 0, 1.6 * s, 2.02 * s, false));
  g.position.set(x, 0, z); g.rotation.y = ry;
  return g;
}

const TREE_KEYS = ['tree1', 'tree2', 'tree3', 'pine1', 'pine2'] as const;

export function makeTree(x: number, z: number, s = 1): THREE.Group {
  // настоящая low-poly модель (CC0 Quaternius), фолбэк — процедурная
  if (hasModel('tree1')) {
    const r = Math.random();
    const key = r < 0.12 ? 'deadTree' : TREE_KEYS[(Math.random() * TREE_KEYS.length) | 0];
    const g = spawnModel(key, (2.5 + Math.random() * 1.1) * s);
    if (g) {
      g.position.set(x, 0, z);
      g.rotation.y = Math.random() * Math.PI * 2;
      return g;
    }
  }
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * s, 0.24 * s, 1.6 * s, 6), lam({ color: 0x6e431e }));
  trunk.position.y = 0.8 * s; trunk.castShadow = true;
  g.add(trunk);
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85 * s, 0), lam({ color: i ? 0x3f7a3a : 0x4c8c44 }));
    f.position.set((Math.random() - 0.5) * 0.5 * s, (1.9 + i * 0.55) * s, (Math.random() - 0.5) * 0.5 * s);
    f.castShadow = true;
    g.add(f);
  }
  g.position.set(x, 0, z);
  return g;
}

export function makeFenceRun(x1: number, z1: number, x2: number, z2: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const n = Math.max(2, Math.round(len / 2));
  for (let i = 0; i <= n; i++)
    g.add(box(0.12, 1.1, 0.12, mat, x1 + dx * i / n, 0.55, z1 + dz * i / n));
  for (const ry of [0.45, 0.85]) {
    const r = box(len, 0.09, 0.06, mat, x1 + dx / 2, ry, z1 + dz / 2);
    r.rotation.y = -Math.atan2(dz, dx);
    g.add(r);
  }
  return g;
}

// Начало группы — земля под копытами
export function makePig(): THREE.Group {
  const g = new THREE.Group();
  const pink = lam({ color: 0xf2a7b3 });
  const dark = lam({ color: 0xd98a9a });
  for (const [lx, lz] of [[-0.16, -0.12], [0.16, -0.12], [-0.16, 0.12], [0.16, 0.12]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.16, 6), dark);
    leg.position.set(lx, 0.08, lz); leg.castShadow = true;
    g.add(leg);
  }
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), pink);
  body.scale.set(1.25, 0.85, 0.9); body.position.y = 0.34; body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 8), pink);
  head.position.set(0.3, 0.42, 0); head.castShadow = true;
  g.add(head);
  for (const ez of [-0.09, 0.09]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), lam({ color: 0x2a2018 }));
    eye.position.set(0.44, 0.49, ez);
    g.add(eye);
  }
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 8), lam({ color: 0xe2879a }));
  snout.rotation.z = Math.PI / 2; snout.position.set(0.5, 0.41, 0);
  g.add(snout);
  for (const dz of [-0.09, 0.09]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.12, 4), pink);
    ear.position.set(0.28, 0.6, dz);
    g.add(ear);
  }
  // хвостик-крючок
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 6, 10, Math.PI * 1.5), dark);
  tail.position.set(-0.38, 0.42, 0); tail.rotation.y = Math.PI / 2;
  g.add(tail);
  return g;
}

export function makeNPC(opts: NpcOpts = {}): THREE.Group {
  const g = new THREE.Group();
  const jacket = lam({ color: opts.jacket ?? 0x414141 });
  const pants = lam({ color: opts.pants ?? 0x2b2b2b });
  const skin = lam({ color: opts.skin ?? 0xe0b48a });
  if (opts.dress) {
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.75, 8), lam({ color: opts.dressColor ?? 0x7a5a8a }));
    skirt.position.y = 0.38; skirt.castShadow = true;
    g.add(skirt);
  } else {
    g.add(box(0.15, 0.55, 0.18, pants, -0.11, 0.28, 0));
    g.add(box(0.15, 0.55, 0.18, pants, 0.11, 0.28, 0));
  }
  const fat = opts.fat ? 1.35 : 1;
  const torso = box(0.5 * fat, 0.58, 0.26 * fat, jacket, 0, 0.85, 0);
  g.add(torso);
  if (opts.fat) {
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), jacket);
    belly.position.set(0, 0.72, 0.08); belly.scale.set(1.2, 0.9, 1);
    g.add(belly);
  }
  // руки: шарниры в плечах, свисают вниз, на концах кисти.
  // userData.arms — для поз (поднятые руки при ограблении)
  const arms: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.32 * fat, 1.08, 0);
    const arm = box(0.13, 0.5, 0.15, jacket, 0, -0.25, 0);
    pivot.add(arm);
    const hand = box(0.11, 0.11, 0.12, skin, 0, -0.55, 0);
    pivot.add(hand);
    g.add(pivot);
    arms.push(pivot);
  }
  g.userData.arms = arms;
  // чиби-голова: крупная, с глазами — казуальный «мультяшный» силуэт
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), skin);
  head.position.y = 1.33; head.castShadow = true;
  g.add(head);
  for (const ex of [-0.075, 0.075]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), lam({ color: 0x2a2018 }));
    eye.position.set(ex, 1.37, -0.185);
    g.add(eye);
  }
  if (opts.hat === 'cap') {
    g.add(box(0.36, 0.08, 0.36, lam({ color: 0x222222 }), 0, 1.55, 0, false));
    g.add(box(0.3, 0.04, 0.16, lam({ color: 0x222222 }), 0, 1.52, 0.24, false));
  } else if (opts.hat === 'beanie') {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.21, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), lam({ color: 0x3a3a3a }));
    b.position.y = 1.44;
    g.add(b);
  } else if (opts.hat === 'rich') {
    const brim = box(0.56, 0.04, 0.56, lam({ color: 0x2e2438 }), 0, 1.55, 0, false);
    g.add(brim);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.3, 10), lam({ color: 0x2e2438 }));
    top.position.y = 1.7;
    g.add(top);
  } else if (opts.scarf) {
    const s = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.22, 8), lam({ color: 0xb03a5b }));
    s.position.y = 1.18;
    g.add(s);
  }
  if (opts.chain) {
    const c = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.8, roughness: 0.3 }));
    c.position.set(0.4, 0.55, 0.1);
    g.add(c);
  }
  if (opts.goldchain) {
    const c = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.03, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0xffd24a, metalness: 0.9, roughness: 0.25 }));
    c.position.set(0, 1.05, 0.16);
    g.add(c);
  }
  return g;
}

/** Поза «сдался»: руки вверх (V-образно). Работает на NPC из makeNPC. */
export function setHandsUp(g: THREE.Object3D, up: boolean): void {
  const arms = g.userData.arms as THREE.Group[] | undefined;
  if (!arms || arms.length < 2) return;
  arms[0].rotation.z = up ? -2.85 : 0;
  arms[1].rotation.z = up ? 2.85 : 0;
}

export type HeldWeapon = 'knuckle' | 'rebar' | 'brick' | 'revolver';

/** Оружие в правой кисти NPC: крепится к пивоту руки, чтобы двигалось при замахе.
 *  Ориентировано вдоль руки (-Y): опущена — ствол вниз, поднята для прицеливания — вперёд. */
export function attachWeapon(g: THREE.Group, w: HeldWeapon): void {
  const old = g.userData.heldWeapon as THREE.Object3D | undefined;
  if (old) { old.parent?.remove(old); }
  const held = new THREE.Group();
  const arms = g.userData.arms as THREE.Group[] | undefined;
  const parent = arms && arms.length > 1 ? arms[1] : g;
  held.position.set(0, -0.52, 0.02); // у кисти
  if (w === 'knuckle') {
    held.add(box(0.13, 0.13, 0.14, lam({ color: 0xb8b8c0 }), 0, -0.05, -0.02, false));
  } else if (w === 'rebar') {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.05, 5), lam({ color: 0x8a6a5a }));
    rod.position.set(0, -0.5, -0.05); // прут вдоль руки, как копьё
    rod.castShadow = true;
    held.add(rod);
  } else if (w === 'brick') {
    held.add(box(0.16, 0.09, 0.26, lam({ color: 0xb05038 }), 0, -0.06, -0.1, false));
  } else {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.3, 6), lam({ color: 0x2a2a2e }));
    barrel.position.set(0, -0.18, -0.03);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 8), lam({ color: 0x3a3a40 }));
    drum.position.set(0, -0.06, -0.03);
    const grip = box(0.045, 0.13, 0.06, lam({ color: 0x4a3428 }), 0, -0.02, 0.04, false);
    grip.rotation.x = 0.25;
    barrel.castShadow = true;
    held.add(barrel, drum, grip);
  }
  parent.add(held);
  g.userData.heldWeapon = held;
}

export function makeHorse(): THREE.Group {
  const g = new THREE.Group();
  const brown = lam({ color: 0x8a5a30 });
  const dark = lam({ color: 0x4a2f18 });
  g.add(box(0.62, 0.72, 1.7, brown, 0, 1.25, 0));
  const neck = box(0.3, 0.7, 0.34, brown, 0, 1.85, -0.75);
  neck.rotation.x = 0.5;
  g.add(neck);
  g.add(box(0.26, 0.34, 0.6, brown, 0, 2.15, -1.15));
  g.add(box(0.1, 0.5, 0.5, dark, 0, 1.95, -0.62, false));
  const tail = box(0.12, 0.6, 0.14, dark, 0, 1.05, 0.95, false);
  tail.rotation.x = 0.3;
  g.add(tail);
  const legs: THREE.Mesh[] = [];
  for (const [lx, lz] of [[-0.2, -0.6], [0.2, -0.6], [-0.2, 0.6], [0.2, 0.6]]) {
    const leg = box(0.14, 0.9, 0.16, dark, lx, 0.45, lz);
    legs.push(leg);
    g.add(leg);
  }
  g.userData.legs = legs;
  return g;
}

export function makeCart(): THREE.Group {
  const g = new THREE.Group();
  const wood = lam({ map: TEX.wood });
  const plank = lam({ map: TEX.wood, color: 0xd8b078 });
  const dark = lam({ color: 0x5a3a1a });
  const iron = lam({ color: 0x3a3a40 });
  const FLOOR = 0.72; // верх настила

  // настил из отдельных досок со щелями
  for (let i = 0; i < 6; i++)
    g.add(box(1.7, 0.07, 0.34, plank, 0, FLOOR - 0.035, -0.97 + i * 0.41));

  // рама под настилом
  g.add(box(1.82, 0.16, 2.5, dark, 0, FLOOR - 0.15, 0.15));

  // борта: по две доски с каждой стороны + угловые столбики
  for (const sx of [-0.88, 0.88]) {
    g.add(box(0.07, 0.34, 2.5, plank, sx, FLOOR + 0.17, 0.15));
    g.add(box(0.07, 0.26, 2.5, plank, sx, FLOOR + 0.47, 0.15));
  }
  // задний борт выше, передний откидной ниже
  g.add(box(1.6, 0.5, 0.07, plank, 0, FLOOR + 0.28, 1.43));
  g.add(box(1.6, 0.34, 0.07, plank, 0, FLOOR + 0.2, -1.1));
  for (const [px, pz] of [[-0.88, -1.1], [0.88, -1.1], [-0.88, 1.43], [0.88, 1.43]])
    g.add(box(0.12, 0.75, 0.12, dark, px, FLOOR + 0.37, pz));

  // скамья возницы на передке
  g.add(box(1.3, 0.09, 0.42, plank, 0, FLOOR + 0.55, -0.72));
  for (const bx of [-0.52, 0.52])
    g.add(box(0.09, 0.44, 0.34, dark, bx, FLOOR + 0.3, -0.72));

  // оси
  g.add(box(2.0, 0.09, 0.09, dark, 0, 0.55, -0.75));
  g.add(box(2.0, 0.09, 0.09, dark, 0, 0.55, 0.85));

  // колёса: обод, 8 спиц, ступица
  const wheels: THREE.Group[] = [];
  for (const [wx, wz] of [[-0.95, -0.75], [0.95, -0.75], [-0.95, 0.85], [0.95, 0.85]]) {
    const w = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.05, 6, 18), iron);
    rim.rotation.y = Math.PI / 2; rim.castShadow = true;
    w.add(rim);
    for (let i = 0; i < 8; i++) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.96, 5), dark);
      sp.rotation.x = (i / 8) * Math.PI * 2;
      w.add(sp);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 8), lam({ color: 0x7a5a30 }));
    hub.rotation.z = Math.PI / 2;
    w.add(hub);
    w.position.set(wx, 0.55, wz);
    wheels.push(w);
    g.add(w);
  }

  // оглобли к лошади + ярмо поперёк хомута
  for (const sx of [-0.5, 0.5]) {
    const shaft = box(0.08, 0.08, 1.6, wood, sx, 0.85, -1.9);
    shaft.rotation.x = 0.12;
    g.add(shaft);
  }
  g.add(box(1.2, 0.09, 0.09, dark, 0, 1.5, -2.3));

  // фонарь на угловом столбике
  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.14),
    lam({ color: 0xffd97a, emissive: 0xffb040, emissiveIntensity: 0.7 }));
  lantern.position.set(0.88, FLOOR + 0.95, 1.43);
  g.add(lantern);

  // груз: стог сена, мешки, бочка
  const hay = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), lam({ map: TEX.straw }));
  hay.scale.set(1.2, 0.6, 0.9); hay.position.set(-0.35, FLOOR + 0.2, -0.4);
  hay.castShadow = true;
  g.add(hay);
  const sack1 = makeSackMesh(); sack1.position.set(0.45, FLOOR + 0.18, 0.6);
  const sack2 = makeSackMesh(); sack2.position.set(0.2, FLOOR + 0.18, 0.95);
  g.add(sack1, sack2);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 10), wood);
  barrel.position.set(-0.55, FLOOR + 0.21, 0.95); barrel.castShadow = true;
  g.add(barrel);

  const horseAnim = makeAnimated('horse', 1.9);
  if (horseAnim) {
    const horse = horseAnim.group;
    horse.position.set(0, 0, -2.6);
    horse.rotation.y = Math.PI; // модель смотрит вперёд от телеги
    g.add(horse);
    g.userData.horse = horse;
    g.userData.horseAnim = horseAnim;
  } else {
    const horse = makeHorse();
    horse.position.set(0, 0, -2.6);
    g.add(horse);
    g.userData.horse = horse;
  }
  const pigs: THREE.Group[] = [];
  for (const [px, pz] of [[-0.15, 0.2], [0.45, 0.15], [0.1, 0.6]]) {
    const p = makePig();
    p.position.set(px, FLOOR, pz);
    p.rotation.y = Math.random() * 6;
    g.add(p);
    pigs.push(p);
  }
  g.userData.wheels = wheels;
  g.userData.pigs = pigs;
  return g;
}

export function makeLamp(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.4, 6), lam({ color: 0x2e2a24 }));
  pole.position.y = 1.7;
  g.add(pole);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd070 }));
  lamp.position.y = 3.45;
  g.add(lamp);
  const L = new THREE.PointLight(0xffc060, 24, 20, 1.8);
  L.position.y = 3.4;
  g.add(L);
  g.userData.light = L;
  g.position.set(x, 0, z);
  return g;
}

export function makeCloud(x: number, y: number, z: number, s: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
  for (const [ox, oy, oz, r] of [[0, 0, 0, 3], [4, 1, 0, 2.4], [-4, 0.5, 1, 2.2], [1, 1.5, -1, 2]]) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat);
    m.position.set(ox * s, oy * s, oz * s);
    m.scale.y = 0.55;
    g.add(m);
  }
  g.position.set(x, y, z);
  return g;
}

export function makeStall(x: number, z: number, ry = 0): THREE.Group {
  const g = new THREE.Group();
  const wood = lam({ map: TEX.wood });
  g.add(box(2.4, 0.12, 1.3, wood, 0, 0.85, 0));
  for (const [px, pz] of [[-1.1, -0.55], [1.1, -0.55], [-1.1, 0.55], [1.1, 0.55]])
    g.add(box(0.1, 2.3, 0.1, wood, px, 1.15, pz));
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.06, 1.7), lam({ map: TEX.canopy }));
  canopy.position.set(0, 2.35, 0);
  canopy.rotation.x = 0.18;
  canopy.castShadow = true;
  g.add(canopy);
  for (let i = 0; i < 5; i++) {
    const goods = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6),
      lam({ color: [0xd9583b, 0xe8a83c, 0x7fae4a, 0xc97fae, 0xe8d24a][(Math.random() * 5) | 0] }));
    goods.position.set((Math.random() - 0.5) * 1.8, 1.0, (Math.random() - 0.5) * 0.8);
    g.add(goods);
  }
  g.position.set(x, 0, z); g.rotation.y = ry;
  return g;
}

export function makeSackMesh(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 7), lam({ color: 0xb59a6a }));
  m.scale.set(1, 1.25, 1);
  m.castShadow = true;
  return m;
}

export function skyDome(top: string, mid: string, horizon?: string): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 256;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 256);
  const hz = horizon || mid;
  // горизонт (экватор сферы ~50%) уходит в цвет тумана — без резкой границы
  gr.addColorStop(0, top); gr.addColorStop(0.42, mid); gr.addColorStop(0.5, hz); gr.addColorStop(1, hz);
  g.fillStyle = gr; g.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.SphereGeometry(320, 16, 12),
    new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false }));
}

export function makeStars(): THREE.Points {  const pts: number[] = [];
  for (let i = 0; i < 240; i++) {
    const a = Math.random() * Math.PI * 2, e = 0.12 + Math.random() * 1.3, r = 300;
    pts.push(r * Math.cos(e) * Math.cos(a), r * Math.sin(e), r * Math.cos(e) * Math.sin(a));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({
    color: 0xfff4d8, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9
  }));
}
