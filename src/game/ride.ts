import * as THREE from 'three';
import { G, refs, player, camera, addFloat } from './state';
import { sfx } from '../core/audio';
import { clamp } from '../world/factories';
import { showDialog, isDialogOpen } from './dialogs';
import { cityGatesDialog } from './dialogs-data';
import { checkSayings } from './sayings';
import { keys } from './movement';

export function losePig(): void {
  if (G.pigs > 1) {
    G.pigs--;
    sfx.oink();
    addFloat('ХРЮ! −1 свинья');
    const cart = refs.cart!;
    const arr = cart.userData.pigs as THREE.Group[];
    if (arr.length) cart.remove(arr.pop()!);
  } else {
    addFloat('Ух! Едва удержал!', '#ffe08a');
  }
  sfx.thud();
  G.shakeT = 0.4;
  G.cartSquashT = 0.22;
}

export function updateRide(dt: number): void {
  const d = refs.ride!;
  const cart = refs.cart!;
  if (keys.KeyA) cart.rotation.y += 1.3 * dt;  // A — влево
  if (keys.KeyD) cart.rotation.y -= 1.3 * dt;  // D — вправо
  const target = keys.KeyW ? 5.2 : keys.KeyS ? 0.4 : 1.4;
  d.speed += (target - d.speed) * Math.min(1, 2.5 * dt);
  const yaw = cart.rotation.y;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  cart.position.x = clamp(cart.position.x + fx * d.speed * dt, -3.7, 3.7);
  cart.position.z += fz * d.speed * dt;

  const spin = d.speed * dt * 1.8;
  for (const w of cart.userData.wheels as THREE.Object3D[]) w.rotation.x += spin;
  const horseAnim = cart.userData.horseAnim as
    { play: (n: string, fade?: number) => void; update: (dt: number) => void; has: (n: string) => boolean } | undefined;
  if (horseAnim) {
    horseAnim.play(d.speed > 0.6 ? 'Gallop' : 'Idle', 0.3);
    horseAnim.update(dt);
  } else {
    (cart.userData.horse.userData.legs as THREE.Object3D[]).forEach((l, i) => {
      l.rotation.x = Math.sin(G.t * 0.012 + i * Math.PI) * 0.5 * Math.min(1, d.speed / 2);
    });
  }

  d.hitCd -= dt * 1000;
  for (const h of d.holes) {
    if (!h.hit && Math.abs(cart.position.x - h.x) < 1.0 && Math.abs(cart.position.z - h.z) < 1.0) {
      h.hit = true;
      if (d.hitCd <= 0) { d.hitCd = 800; losePig(); }
    }
  }
  if (Math.random() < 0.01) sfx.creak();
  checkSayings(cart.position.x, cart.position.z);

  if (G.cartSquashT > 0) {
    G.cartSquashT = Math.max(0, G.cartSquashT - dt);
    const k = G.cartSquashT / 0.22;
    cart.scale.set(1 + 0.12 * k, 1 - 0.18 * k, 1 + 0.12 * k);
  } else {
    cart.scale.set(1, 1, 1);
  }

  if (cart.position.z < -292 && G.overlay === null && !isDialogOpen() && !d.gateShown) {
    d.gateShown = true;
    showDialog(cityGatesDialog);
  }
  // прыжок на козлах
  if (player.y > 1.95 || player.vy > 0) {
    player.vy -= 12 * dt;
    player.y += player.vy * dt;
    if (player.y <= 1.95) { if (player.vy < -3) sfx.land(); player.y = 1.95; player.vy = 0; G.lastGroundT = G.t; }
  } else {
    G.lastGroundT = G.t;
  }
  if (player.y <= 1.96 && player.vy <= 0 && G.t - G.jumpBufT < 150) {
    G.jumpBufT = -1e9;
    player.vy = 4.4;
    sfx.whoosh();
  }
  const hop = Math.max(0, player.y - 1.95);
  camera.position.set(
    cart.position.x - fx * 0.5,
    1.95 + hop + Math.sin(G.t * 0.011) * 0.03 * Math.min(1, d.speed),
    cart.position.z - fz * 0.5
  );
  camera.rotation.y = yaw;
  camera.rotation.x = player.pitch;
}
