import * as THREE from 'three';
import { G, refs, player, ui, addFloat, cheats } from './state';
import { sfx } from '../core/audio';
import { showDialog, isDialogOpen } from './dialogs';
import { cityExitDialog } from './dialogs-data';
import { showFail } from './panels';
import { checkSayings } from './sayings';
import { walkUpdate, camFromPlayer } from './movement';

export function resetEscape(): void {
  player.x = 0; player.z = -14; player.yaw = 0; player.pitch = 0; player.vy = 0; player.y = 1.7;
  for (const g of refs.city!.guards ?? []) {
    g.z = g.homeZ; g.dir = g.homeDir; g.alert = 0; g.warned = false; g.bribed = false;
    g.m.position.z = g.z;
    g.m.rotation.y = g.dir > 0 ? Math.PI : 0;
    (g.lantern.material as THREE.MeshBasicMaterial).color.setHex(0xffd070);
  }
  ui.hurt.style.opacity = '0';
}

export function tryBribe(): void {
  if (G.state !== 'escape' || !refs.city?.guards) return;
  let target = null as null | (typeof refs.city.guards)[number];
  let best = 1e9;
  for (const g of refs.city.guards) {
    if (g.bribed) continue;
    const d = Math.hypot(g.m.position.x - player.x, g.m.position.z - player.z);
    if (d < best) { best = d; target = g; }
  }
  if (!target || best > 3.2) { addFloat('Подойди к сторожу ближе', '#e8e0d0'); return; }
  if (G.money < 25) { addFloat('Нужно 25 рублей!', '#ff9a8a'); sfx.thud(); return; }
  G.money -= 25;
  target.bribed = true;
  target.speed = 0;
  target.m.rotation.y = 0;
  (target.lantern.material as THREE.MeshBasicMaterial).color.setHex(0x6a6a6a);
  sfx.coin();
  addFloat('«Молчу, как рыба» — сторож откуплен! −25 р.', '#ffd97a');
}

export function updateEscape(dt: number): void {
  walkUpdate(dt, -108, 8);
  checkSayings(player.x, player.z);
  for (const g of refs.city!.guards ?? []) {
    if (g.bribed) continue;
    g.z += g.dir * g.speed * dt;
    if (g.z >= g.z1) { g.z = g.z1; g.dir = -1; }
    if (g.z <= g.z0) { g.z = g.z0; g.dir = 1; }
    g.m.position.z = g.z;
    g.m.rotation.y = g.dir > 0 ? Math.PI : 0;
    const dx = player.x - g.m.position.x, dz = player.z - g.z;
    const dist = Math.hypot(dx, dz) || 1;
    const inCone = !cheats.ghost && dist < 9 && (dz * g.dir) > dist * 0.45;
    if (inCone) {
      g.alert += dt * (dist < 4 ? 2.5 : 1);
      if (!g.warned) {
        g.warned = true;
        sfx.select();
        addFloat('Эй! Кто шастает по ночи?!', '#ffd97a');
      }
      if (g.alert >= 1) {
        showFail('ЗАМЕЧЕН СТОРОЖЕМ!',
          'Фонарь шарнул по лицу: «Стой! Куда посреди ночи?!» «Тише едешь — дальше будешь». Пробел — попробуй пройти незаметнее!',
          resetEscape);
        return;
      }
    } else {
      g.alert = Math.max(0, g.alert - dt * 2);
      g.warned = g.alert > 0.2;
    }
    (g.lantern.material as THREE.MeshBasicMaterial).color.setHex(g.alert > 0.25 ? 0xff5040 : 0xffd070);
  }
  if (player.z < -104 && G.overlay === null && !isDialogOpen()) {
    sfx.coin();
    showDialog(cityExitDialog);
  }
  camFromPlayer(dt);
}
