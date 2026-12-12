import { G, refs, player, baseY, camera, cheats } from './state';
import { sfx } from '../core/audio';
import { clamp } from '../world/factories';

// расшаренные клавиши (заполняются обработчиками в main.ts)
export const keys: Record<string, boolean> = {};

export function collideMove(nx: number, nz: number): boolean {
  const r = 0.32;
  const obs = refs.city?.obstacles;
  if (!obs) return true;
  for (const o of obs) {
    if (nx + r > o.minX && nx - r < o.maxX && nz + r > o.minZ && nz - r < o.maxZ) return false;
  }
  return true;
}

export function walkUpdate(dt: number, zMin: number, zMax: number): void {
  if (player.y > baseY() || player.vy > 0) {
    player.vy -= 12 * dt;
    player.y += player.vy * dt;
    if (player.y <= baseY()) { if (player.vy < -3) sfx.land(); player.y = baseY(); player.vy = 0; G.lastGroundT = G.t; }
  } else {
    G.lastGroundT = G.t;
  }
  if (player.y <= baseY() + 0.01 && player.vy <= 0 && G.t - G.jumpBufT < 150) {
    G.jumpBufT = -1e9;
    player.vy = 4.4;
    sfx.whoosh();
  }
  const sp = 3.4 * (cheats.speed ? 2.2 : 1) * dt;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const rx = -fz, rz = fx; // rx>0 при взгляде на север — это ПРАВО
  let mx = 0, mz = 0;
  if (keys.KeyW) { mx += fx * sp; mz += fz * sp; }
  if (keys.KeyS) { mx -= fx * sp; mz -= fz * sp; }
  if (keys.KeyA) { mx -= rx * sp; mz -= rz * sp; } // A — влево
  if (keys.KeyD) { mx += rx * sp; mz += rz * sp; } // D — вправо
  if (mx || mz) {
    if (cheats.noclip) {
      player.x += mx;
      player.z += mz;
    } else {
      if (collideMove(player.x + mx, player.z)) player.x += mx;
      if (collideMove(player.x, player.z + mz)) player.z += mz;
    }
  }
  player.x = clamp(player.x, cheats.noclip ? -120 : -13, cheats.noclip ? 120 : 13);
  player.z = clamp(player.z, cheats.noclip ? zMin - 60 : zMin, cheats.noclip ? zMax + 60 : zMax);
}

export function camFromPlayer(dt: number): void {
  camera.position.set(player.x, player.y + Math.sin(G.t * 0.013) * 0.035, player.z);
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;
}

export function jump(): void {
  const grounded = player.y <= baseY() + 0.01 && player.vy <= 0;
  if (grounded || G.t - G.lastGroundT < 120) {
    player.vy = 4.4;
    sfx.whoosh();
  } else {
    G.jumpBufT = G.t; // нажал чуть раньше — прыжок сработает при приземлении
  }
}
