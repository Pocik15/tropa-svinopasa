import * as THREE from 'three';
import { G, refs, scene, player, clearWorld } from './state';
import {
  box, lam, rnd, makeIzba, makeTree, makeFenceRun, makeNPC, makeCart,
  makeLamp, makeCloud, makeStall, makeSackMesh, skyDome, makeStars, makePig
} from '../world/factories';
import { TEX } from '../core/textures';
import { sfx } from '../core/audio';
import { placeSaying } from './sayings';
import type { Guard, Box } from './state';
import {
  resetAmbient, addChicken, addBirds, addButterfly, addSmoke, addWindmill,
  addWell, addHaystack, addScarecrow, addBarrel, addCrate,
  addFireflies, addMoths, addCat, addPedestrian, addBush, addFlowerPatch, addFogCloud
} from '../world/ambient';

// ============================================================
// Туманная стена на краю карты: стопка мягких клубов —
// плотная в центре, тающая по краям, без жёстких границ
// ============================================================
function fogWall(w: number, h: number, x: number, y: number, z: number, color: number, ry = 0): void {
  const layers: [number, number, number, number][] = [
    [w * 1.35, h * 1.25, -4, 0.5],
    [w * 1.0, h * 1.0, 0, 0.75],
    [w * 0.65, h * 0.7, 4, 0.95]
  ];
  for (const [sw, sh, oz, op] of layers) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh),
      new THREE.MeshBasicMaterial({
        map: TEX.fogSheet, color, transparent: true, opacity: op,
        fog: false, depthWrite: false
      }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.translateZ(oz);
    refs.world!.add(m);
  }
}

// ============================================================
// Табличка с текстом (canvas-текстура)
// ============================================================
function makeTextSign(text: string, w: number, h: number, x: number, y: number, z: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5a2430'; g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#e8c84a'; g.lineWidth = 6; g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#ffe89a'; g.font = 'bold 34px serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: t }));
  m.position.set(x, y, z);
  return m;
}

// ============================================================
// ДЕРЕВНЯ
// ============================================================
export function buildVillage(): void {
  clearWorld();
  resetAmbient();
  scene.fog = new THREE.FogExp2(0xcfe8f0, 0.042);
  refs.sky = skyDome('#5aa8d0', '#cfe8f0'); refs.world!.add(refs.sky);
  refs.world!.add(new THREE.HemisphereLight(0xbfdfff, 0x5a7a44, 0.9));
  const sun = new THREE.DirectionalLight(0xfff2d0, 2.2);
  sun.position.set(18, 26, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -30; sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
  refs.world!.add(sun); refs.world!.add(sun.target);

  const grass = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), lam({ map: TEX.grass }));
  grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true;
  refs.world!.add(grass);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(6, 40), lam({ map: TEX.dirt }));
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0.01, -14);
  refs.world!.add(road);

  refs.world!.add(makeIzba(-8, 2, 0.3));
  refs.world!.add(makeIzba(9, -4, -0.4, 0.85));
  refs.world!.add(makeTree(-13, -6, 1.3));
  refs.world!.add(makeTree(14, 4, 1.1));
  refs.world!.add(makeTree(-4, -16, 1.2));
  const fm = lam({ map: TEX.wood });
  refs.world!.add(makeFenceRun(-20, -22, 20, -22, fm));
  refs.world!.add(makeFenceRun(-20, 16, 20, 16, fm));
  refs.world!.add(makeFenceRun(-20, -22, -20, 16, fm));
  refs.world!.add(makeFenceRun(20, -22, 20, 16, fm));

  const mother = makeNPC({ dress: true, scarf: true, jacket: 0x7a5a8a, dressColor: 0x7a5a8a });
  mother.position.set(3.2, 0, 1.5);
  mother.rotation.y = -2.2;
  refs.world!.add(mother);
  refs.mother = mother;

  for (let i = 0; i < 6; i++)
    refs.world!.add(makeCloud(rnd(-120, 120), rnd(45, 70), rnd(-120, 40), rnd(0.8, 1.6)));

  refs.cart = makeCart();
  refs.cart.position.set(0, 0, 6);
  refs.world!.add(refs.cart);
  player.yaw = -0.6; player.pitch = 0; player.vy = 0; player.y = 1.95;

  // живое окружение деревни
  addChicken(-7, 5);
  addChicken(-6, 6.5);
  addChicken(7.5, 3, false, 0.9);
  addButterfly(-5, -8);
  addButterfly(6, -6);
  addButterfly(12, -2);
  addBirds(0, -20, 17, 5);
  addSmoke(-9.5, 4.2, 1.5);   // труба избы
  addSmoke(7.5, 3.6, -4.5);   // труба второй избы
  addWell(-4, -9);
  addHaystack(13, -10, 1);
  addHaystack(15, -7.5, 0.7);
  addCat(5, -3);
  addCat(-6, 3.5);
  for (const [bx, bz] of [[-11, 6], [11.5, -6], [-2, -14], [16, 2], [-16, -2]] as const) addBush(bx, bz);
  for (const [fx, fz] of [[-3, -5], [4, -8], [8, 0], [-12, -8], [2, 3], [-8, 8]] as const) addFlowerPatch(fx, fz);

  // туман: плотная пелена за всеми краями деревни
  fogWall(70, 40, 0, 12, -26, 0xcfe8f0);
  fogWall(70, 40, 0, 12, 20, 0xcfe8f0, Math.PI);
  fogWall(70, 40, -24, 12, -3, 0xcfe8f0, Math.PI / 2);
  fogWall(70, 40, 24, 12, -3, 0xcfe8f0, -Math.PI / 2);
  addFogCloud(0, -6, 34, 26, 0xdcecf0, 0.4, 150, 6, 3);
  addFogCloud(-9, 3, 16, 14, 0xdcecf0, 0.3, 70, 5, 2.4);
  sfx.neigh();
}

// ============================================================
// ДОРОГА (поездка)
// ============================================================
export function buildRide(): void {
  clearWorld();
  resetAmbient();
  scene.fog = new THREE.FogExp2(0xd8ecd8, 0.04);
  refs.sky = skyDome('#5aa8d0', '#d8ecd8'); refs.world!.add(refs.sky);
  refs.world!.add(new THREE.HemisphereLight(0xcfe8ff, 0x6a9c49, 0.95));
  const sun = new THREE.DirectionalLight(0xfff2d0, 2.0);
  sun.position.set(14, 30, 6);
  refs.world!.add(sun);

  const grass = new THREE.Mesh(new THREE.PlaneGeometry(400, 500), lam({ map: TEX.grass }));
  grass.rotation.x = -Math.PI / 2; grass.position.z = -150;
  refs.world!.add(grass);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 320), lam({ map: TEX.dirt }));
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0.01, -140);
  refs.world!.add(road);

  const fm = lam({ map: TEX.wood });
  refs.world!.add(makeFenceRun(-5, 14, -5, -300, fm));
  refs.world!.add(makeFenceRun(5, 14, 5, -300, fm));
  for (let z = 10; z > -300; z -= rnd(9, 18)) {
    refs.world!.add(makeTree(rnd(-24, -8), z, rnd(0.9, 1.5)));
    refs.world!.add(makeTree(rnd(8, 24), z - 5, rnd(0.9, 1.5)));
  }
  for (let i = 0; i < 7; i++)
    refs.world!.add(makeCloud(rnd(-150, 150), rnd(45, 75), rnd(-260, 30), rnd(0.8, 1.7)));

  const potholeMat = lam({ color: 0x3a2c1a });
  const holes: { x: number; z: number; hit: boolean }[] = [];
  for (let z = -14; z > -290; z -= G.ngp ? rnd(5, 9) : rnd(7, 13)) {
    const x = rnd(-2.8, 2.8);
    const m = new THREE.Mesh(new THREE.CircleGeometry(rnd(0.55, 0.95), 10), potholeMat);
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z);
    refs.world!.add(m);
    holes.push({ x, z, hit: false });
  }
  refs.ride = { holes, startZ: 6, hitCd: 0, speed: 1.2, gateShown: false };

  refs.cart = makeCart();
  refs.cart.position.set(0, 0, 6);
  refs.world!.add(refs.cart);
  placeSaying('ride', 3.0, -150);
  G.pigs = 3;
  player.pitch = 0; player.vy = 0; player.y = 1.95;

  // живая дорога: мельница, стога, пугала, птицы, бабочки
  addWindmill(-14, -60);
  addWindmill(15, -180, 1.4);
  addHaystack(-11, -30, 0.9);
  addHaystack(-13, -95, 1.1);
  addHaystack(12, -140, 1);
  addHaystack(-12, -230, 0.8);
  addScarecrow(10, -45);
  addScarecrow(-11, -160);
  addScarecrow(11, -250);
  addBirds(-6, -80, 18, 5);
  addBirds(8, -200, 16, 4);
  addButterfly(2, -25);
  addButterfly(-3, -110);
  addButterfly(4, -190);
  addChicken(9, -70);
  addChicken(11, -71.5);
  addChicken(-10, -205, false, 0.9);
  for (const [bx, bz] of [[-9, -20], [10, -55], [-10, -120], [9, -175], [-9, -225]] as const) addBush(bx, bz, 1.2);
  for (const [fx, fz] of [[3, -18], [-4, -48], [3, -90], [-3, -140], [4, -210], [-4, -260]] as const) addFlowerPatch(fx, fz);
  addButterfly(-2, -60);
  addButterfly(3, -230);

  // туман: перед воротами города — стена молока, позади старта тоже
  fogWall(140, 60, 0, 18, -306, 0xd8ecd8);
  fogWall(120, 50, 0, 16, 26, 0xd8ecd8, Math.PI);
  fogWall(90, 40, -34, 14, -140, 0xd8ecd8, Math.PI / 2);
  fogWall(90, 40, 34, 14, -140, 0xd8ecd8, -Math.PI / 2);
  for (const mz of [10, -60, -130, -200, -270]) addFogCloud(0, mz, 30, 26, 0xdfeee0, 0.38, 110, 6, 3);
  addFogCloud(0, -296, 50, 20, 0xdfeee0, 0.45, 100, 7, 4);
}

// ============================================================
// НОЧНОЙ ГОРОД (общая улица для города/рынка/побега)
// ============================================================
export function buildStreetScene(kind: 'city' | 'escape'): void {
  clearWorld();
  resetAmbient();
  scene.fog = new THREE.FogExp2(0x4a4270, 0.055);
  refs.sky = skyDome('#2a2750', '#a87e8e'); refs.world!.add(refs.sky);
  refs.stars = makeStars(); refs.world!.add(refs.stars);
  refs.world!.add(new THREE.HemisphereLight(0x9a90c8, 0x3a3244, 0.72));
  const moonLight = new THREE.DirectionalLight(0xafa0d8, 0.95);
  moonLight.position.set(-12, 22, -8);
  refs.world!.add(moonLight);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 200), lam({ map: TEX.cobble }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, -80);
  ground.receiveShadow = true;
  refs.world!.add(ground);

  const obstacles: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  const winMats: THREE.MeshLambertMaterial[] = [];
  let z = 6, vi = 0;
  while (z > -110) {
    const d = rnd(8, 12), h = rnd(7, 14), w = rnd(7, 9);
    for (const s of [1, -1]) {
      const tex = TEX.cityWalls[(vi + (s > 0 ? 0 : 2)) % 4];
      const mat = lam({ map: tex.map, emissive: 0xffffff, emissiveMap: tex.em, emissiveIntensity: 0.85 });
      winMats.push(mat);
      const cx = s * (8.5 + w / 2), cz = z - d / 2;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      b.position.set(cx, h / 2, cz);
      refs.world!.add(b);
      refs.world!.add(box(w + 0.6, 0.5, d + 0.6, lam({ color: 0x2e2838 }), cx, h + 0.2, cz, false));
      obstacles.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 });
    }
    z -= d + rnd(2.5, 4.5); // широкие ниши между домами — можно прятаться
    vi++;
  }
  refs.world!.add(box(30, 9, 2, lam({ color: 0x3a3040 }), 0, 4.5, -118, false));
  refs.world!.add(box(4.4, 6.4, 2.3, lam({ color: 0x241d2c }), 0, 3.2, -118, false));

  if (kind === 'city') {
    // вывеска висит на стене ближайшего дома (внутренняя грань правого ряда — x=8.5)
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.1), new THREE.MeshBasicMaterial({ map: TEX.sign }));
    sign.position.set(8.46, 4.2, -34);
    sign.rotation.y = -Math.PI / 2;
    refs.world!.add(sign);
    // кронштейны, на которых держится вывеска
    refs.world!.add(box(1.2, 0.08, 0.08, lam({ color: 0x2e2838 }), 7.86, 4.6, -33.6));
    refs.world!.add(box(1.2, 0.08, 0.08, lam({ color: 0x2e2838 }), 7.86, 3.8, -34.4));
  }
  const lamps: THREE.Group[] = [];
  for (const lz of [0, -18, -36, -54, -72, -90]) {
    for (const lx of [-7.2, 7.2]) {
      const l = makeLamp(lx, lz);
      refs.world!.add(l);
      lamps.push(l);
      addMoths(lx, lz);
    }
  }
  refs.city = { obstacles, lamps, winMats };

  // луна на небе
  const moon = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xf0e8d8, fog: false }));
  moon.position.set(-70, 90, -160);
  refs.world!.add(moon);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xcfc8e8, fog: false, transparent: true, opacity: 0.25 }));
  halo.position.copy(moon.position);
  refs.world!.add(halo);

  // ночная жизнь
  addSmoke(12, 11, -22);
  addSmoke(-12, 13, -66);
  addFireflies(0, -60, 14, 80, 30);
  if (kind === 'city') {
    addCat(-2.6, -8);
    addCat(2.8, -44);
    addCat(-3.2, -70);
    addBarrel(-3.2, -12);
    addBarrel(3.3, -30);
    addBarrel(-6.4, -52);
    addCrate(-3.0, -13.1, 0.9);
    addCrate(3.2, -68);
    addCrate(6.6, -40, 0.9);
  } else {
    addCat(2.7, -20);
    addFireflies(0, -50, 10, 70, 40);
  }

  // туман: плотная пелена у обоих концов улицы
  fogWall(36, 24, 0, 9, -117, 0x4a4270);
  fogWall(36, 24, 0, 9, 10, 0x4a4270, Math.PI);
  for (const mz of [0, -25, -50, -75, -100]) addFogCloud(0, mz, 20, 22, 0x5e5680, 0.4, 90, 5.5, 2.8);
}

// ============================================================
// ГОРОД: группировка у перекрёстка
// ============================================================
export function buildCity(): void {
  buildStreetScene('city');
  const ataman = makeNPC({ chain: true, jacket: 0x3a3a3a });
  ataman.position.set(0, 0, -26);
  ataman.rotation.y = Math.PI;
  refs.world!.add(ataman);
  const kanalya = makeNPC({ hat: 'cap', jacket: 0x4a4a52 });
  kanalya.position.set(-1.7, 0, -25.2);
  kanalya.rotation.y = Math.PI + 0.4;
  refs.world!.add(kanalya);
  const fitil = makeNPC({ hat: 'beanie', jacket: 0x35404a });
  fitil.position.set(1.7, 0, -25.4);
  fitil.rotation.y = Math.PI - 0.4;
  refs.world!.add(fitil);
  refs.city!.ataman = ataman; refs.city!.kanalya = kanalya; refs.city!.fitil = fitil;
  placeSaying('city', 2.2, -50);

  refs.cart = makeCart();
  refs.cart.position.set(2.6, 0, 2);
  refs.cart.rotation.y = 0.35;
  refs.world!.add(refs.cart);
  G.pigs = 3;

  player.x = 0; player.z = 6; player.yaw = 0; player.pitch = 0; player.vy = 0; player.y = 1.7;
  refs.fight = null;
}

// ============================================================
// РЫНОК: отдельная ночная площадь — торговые ряды, колодец,
// шатёр купца, толпа зевак и голуби
// ============================================================
export function buildMarket(): void {
  clearWorld();
  resetAmbient();
  scene.fog = new THREE.FogExp2(0x503a50, 0.05);
  refs.sky = skyDome('#2a2344', '#b07878'); refs.world!.add(refs.sky);
  refs.stars = makeStars(); refs.world!.add(refs.stars);
  refs.world!.add(new THREE.HemisphereLight(0xc098b0, 0x4a3644, 0.8));
  const moonLight = new THREE.DirectionalLight(0xd8a8a0, 0.85);
  moonLight.position.set(-14, 24, -10);
  refs.world!.add(moonLight);

  // площадь — длинная, до задворок на севере
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(48, 92), lam({ map: TEX.cobble }));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0, -37);
  plaza.receiveShadow = true;
  refs.world!.add(plaza);

  const obstacles: Box[] = [];
  const wallMat = lam({ map: TEX.cityWalls[0].map, emissive: 0xffffff, emissiveMap: TEX.cityWalls[0].em, emissiveIntensity: 0.7 });
  const wallMat2 = lam({ map: TEX.cityWalls[1].map, emissive: 0xffffff, emissiveMap: TEX.cityWalls[1].em, emissiveIntensity: 0.7 });
  // периметр площади: дома вдоль стен, проход — вход с юга
  for (let x = -21; x <= 21; x += 7.2) {
    if (Math.abs(x) < 5) continue; // вход на площадь
    for (const [z, mat, h] of [[9, wallMat, 8] as const, [-73, wallMat2, 10] as const]) {
      const w = 6.6;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 6), mat);
      b.position.set(x, h / 2, z);
      refs.world!.add(b);
      refs.world!.add(box(w + 0.5, 0.5, 6.5, lam({ color: 0x2e2838 }), x, h + 0.2, z, false));
      obstacles.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - 3, maxZ: z + 3 });
    }
  }
  for (const sx of [-1, 1]) {
    let wi = 0;
    for (const z of [-8, -20, -32, -44, -56, -68]) {
      const h = rnd(8, 12), d = 9;
      const tex = TEX.cityWalls[wi++ % 4];
      const mat = lam({ map: tex.map, emissive: 0xffffff, emissiveMap: tex.em, emissiveIntensity: 0.7 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(7, h, d), mat);
      b.position.set(sx * 23.5, h / 2, z);
      refs.world!.add(b);
      obstacles.push({ minX: sx * 23.5 - 3.5, maxX: sx * 23.5 + 3.5, minZ: z - d / 2, maxZ: z + d / 2 });
    }
  }
  // задняя стена с воротами
  refs.world!.add(box(30, 9, 2, lam({ color: 0x3a3040 }), 0, 4.5, -78, false));
  refs.world!.add(box(4.4, 6.4, 2.3, lam({ color: 0x241d2c }), 0, 3.2, -78, false));
  // входная арка
  refs.world!.add(box(1.6, 7.5, 1.6, lam({ color: 0x4a3a44 }), -5.2, 3.75, 7, false));
  refs.world!.add(box(1.6, 7.5, 1.6, lam({ color: 0x4a3a44 }), 5.2, 3.75, 7, false));
  refs.world!.add(box(12, 1.4, 1.8, lam({ color: 0x4a3a44 }), 0, 7.6, 7, false));

  // торговые ряды: два ряда лавок лицом к центру
  for (const z of [-10, -17, -24, -31]) {
    for (const s of [-1, 1]) {
      const st = makeStall(s * 5.8, z, s > 0 ? -Math.PI / 2 : Math.PI / 2);
      refs.world!.add(st);
      obstacles.push({ minX: s * 5.8 - 1.5, maxX: s * 5.8 + 1.5, minZ: z - 1.2, maxZ: z + 1.2 });
    }
  }
  // колодец в центре площади
  addWell(0, -18);
  obstacles.push({ minX: -1.1, maxX: 1.1, minZ: -19.1, maxZ: -16.9 });
  // бочки и ящики у рядов
  addBarrel(-4.4, -13.6);
  addBarrel(4.5, -27.4);
  addCrate(4.4, -13.5, 0.9);
  addCrate(-4.5, -27.5, 1);

  // шатёр купца в глубине площади
  for (const px of [-2.6, 2.6]) {
    refs.world!.add(box(0.22, 3.6, 0.22, lam({ color: 0x6a4a28 }), px, 1.8, -40, false));
    obstacles.push({ minX: px - 0.3, maxX: px + 0.3, minZ: -40.3, maxZ: -39.7 });
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.12, 4.4), lam({ map: TEX.canopy }));
  canopy.position.set(0, 3.7, -40);
  canopy.rotation.x = 0.12;
  canopy.castShadow = true;
  refs.world!.add(canopy);
  // вывеска над шатром
  refs.world!.add(makeTextSign('КУПЕЦ', 3.6, 1, 0, 4.9, -39.4));

  // светящаяся дорожка стрелок к купцу — чтобы не плутать
  const chevMat = new THREE.MeshBasicMaterial({ color: 0xffd86a, transparent: true, opacity: 0.75 });
  for (const cz of [-12, -20, -28, -36]) {
    const ch = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.3, 3), chevMat);
    ch.rotation.x = -Math.PI / 2;
    ch.position.set(0, 0.05, cz);
    refs.world!.add(ch);
  }
  // фонарики вдоль прохода к купцу
  for (const [px, pz] of [[2.2, -12], [-2.2, -20], [2.2, -28], [-2.2, -36]] as const) {
    refs.world!.add(makeLamp(px, pz));
    obstacles.push({ minX: px - 0.25, maxX: px + 0.25, minZ: pz - 0.25, maxZ: pz + 0.25 });
  }

  const merchant = makeNPC({ fat: true, hat: 'rich', goldchain: true, jacket: 0x6a3a8a, pants: 0x3a2a4a });
  merchant.position.set(0, 0, -41);
  merchant.rotation.y = Math.PI;
  refs.world!.add(merchant);
  refs.city = { obstacles, lamps: [], merchant };

  const sack = makeSackMesh();
  sack.position.set(0.55, 0.35, 0.35);
  merchant.add(sack);
  placeSaying('market', 1.5, -33);

  // фонари по углам площади
  for (const [lx, lz] of [[-11, -4], [11, -4], [-11, -36], [11, -36]]) {
    refs.world!.add(makeLamp(lx, lz));
  }

  // толпа зевак — бродит по центральному проходу
  for (let i = 0; i < 8; i++) {
    addPedestrian(rnd(-3.5, 3.5), rnd(-34, -8), 6, 22);
  }
  // голуби у колодца
  addChicken(1.8, -16.5, true, 0.7);
  addChicken(-1.6, -16.8, true, 0.7);
  addChicken(0.9, -15.8, true, 0.65);
  addChicken(2.4, -20.5, true, 0.7);
  addChicken(-2.2, -21.5, true, 0.7);
  // рыночные котики
  addCat(4.5, -26);
  addCat(-4.2, -9.5);
  addCat(3.8, -34);
  addCat(-3.5, -50);

  // ЗАДВОРКИ (север площади): свинарники, телеги, стога, фонари
  const fm = lam({ map: TEX.wood });
  for (const [px, pz, pigs] of [[-8, -54, 2] as const, [8, -54, 2] as const, [-8, -63, 1] as const]) {
    const x0 = px - 2.2, x1 = px + 2.2, z0 = pz - 2, z1 = pz + 2;
    refs.world!.add(makeFenceRun(x0, z0, x1, z0, fm));
    refs.world!.add(makeFenceRun(x0, z1, x1, z1, fm));
    refs.world!.add(makeFenceRun(x0, z0, x0, z1, fm));
    refs.world!.add(makeFenceRun(x1, z0, x1, z1, fm));
    obstacles.push({ minX: x0 - 0.2, maxX: x1 + 0.2, minZ: z0 - 0.2, maxZ: z0 + 0.2 });
    obstacles.push({ minX: x0 - 0.2, maxX: x1 + 0.2, minZ: z1 - 0.2, maxZ: z1 + 0.2 });
    obstacles.push({ minX: x0 - 0.2, maxX: x0 + 0.2, minZ: z0 - 0.2, maxZ: z1 + 0.2 });
    obstacles.push({ minX: x1 - 0.2, maxX: x1 + 0.2, minZ: z0 - 0.2, maxZ: z1 + 0.2 });
    for (let i = 0; i < pigs; i++) {
      const p = makePig();
      p.position.set(px + rnd(-1.2, 1.2), 0, pz + rnd(-1, 1));
      p.rotation.y = rnd(0, 6.28);
      refs.world!.add(p);
    }
    addChicken(px, pz - 3.2, true, 0.7);
  }
  refs.world!.add(makeFenceRun(-13, -70, 13, -70, fm));
  obstacles.push({ minX: -13, maxX: 13, minZ: -70.3, maxZ: -69.7 });
  addHaystack(-11, -66, 1);
  addHaystack(11.5, -66, 0.85);
  addBarrel(-4.6, -58);
  addCrate(4.6, -58.5, 1);
  addBarrel(6.2, -44);
  addCrate(-6.2, -44.5, 0.9);
  for (const [lx, lz] of [[-4, -50], [4, -50], [-4, -64], [4, -64]]) {
    refs.world!.add(makeLamp(lx, lz));
    obstacles.push({ minX: lx - 0.25, maxX: lx + 0.25, minZ: lz - 0.25, maxZ: lz + 0.25 });
  }
  // телега у задворок
  const rearCart = makeCart();
  rearCart.position.set(-2, 0, -60);
  rearCart.rotation.y = 0.5;
  refs.world!.add(rearCart);
  obstacles.push({ minX: -3.2, maxX: -0.8, minZ: -61.2, maxZ: -58.8 });
  addPedestrian(0, -52, 8, 14);
  addPedestrian(2, -60, 8, 14);

  refs.cart = makeCart();
  refs.cart.position.set(3, 0, 3);
  refs.cart.rotation.y = 0.35;
  refs.world!.add(refs.cart);

  // туман: молочная пелена у входа, задних ворот и по бокам
  fogWall(56, 30, 0, 12, 12, 0x503a50, Math.PI);
  fogWall(56, 30, 0, 12, -80, 0x503a50);
  fogWall(60, 24, -27, 10, -37, 0x503a50, Math.PI / 2);
  fogWall(60, 24, 27, 10, -37, 0x503a50, -Math.PI / 2);
  for (const mz of [-8, -24, -40, -56, -70]) addFogCloud(0, mz, 26, 20, 0x6a5472, 0.4, 90, 5.5, 3);

  player.x = 0; player.z = 4; player.yaw = 0; player.pitch = 0; player.vy = 0; player.y = 1.7;
}

// ============================================================
// ПОБЕГ: сторожа-патрульные
// ============================================================
export function makeGuard(x: number, z: number, dir: number, z0: number, z1: number, speed: number): Guard {
  const m = makeNPC({ jacket: 0x5a3038, pants: 0x2e2020, hat: 'cap' });
  m.position.set(x, 0, z);
  m.rotation.y = dir > 0 ? Math.PI : 0;
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd070 }));
  lantern.position.set(0.42, 1.05, 0.22);
  m.add(lantern);
  refs.world!.add(m);
  return { m, lantern, z, homeZ: z, dir, homeDir: dir, z0, z1, speed, alert: 0, warned: false, bribed: false };
}

export function buildEscape(): void {
  buildStreetScene('escape');
  const spd = G.ngp ? 1.3 : 1;
  refs.city!.guards = [
    makeGuard(-1.6, -25, -1, -32, -18, 1.6 * spd),
    makeGuard(1.6, -38, 1, -46, -30, 1.8 * spd),
    makeGuard(-1.2, -56, -1, -64, -48, 2.0 * spd),
    makeGuard(1.2, -75, 1, -84, -66, 2.2 * spd),
    makeGuard(0.0, -95, -1, -102, -88, 2.4 * spd)
  ];
  refs.city!.obstacles.push({ minX: -3.6, maxX: -1.2, minZ: -3.4, maxZ: -0.6 });
  placeSaying('escape', -2.0, -76);
  refs.cart = makeCart();
  refs.cart.position.set(-2.4, 0, -2);
  refs.cart.rotation.y = 0.2;
  refs.world!.add(refs.cart);
  refs.fight = null; refs.chase = null; refs.chaseHand = null;
  player.x = 0; player.z = -14; player.yaw = 0; player.pitch = 0; player.vy = 0; player.y = 1.7;
}
