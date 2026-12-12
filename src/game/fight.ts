import * as THREE from 'three';
import { G, refs, player, addFloat, hurtFlash, cheats } from './state';
import { sfx } from '../core/audio';
import { showDialog, isDialogOpen } from './dialogs';
import { afterFightDialog } from './dialogs-data';
import { showFail } from './panels';
import { buildCity } from './levels';
import { collideMove } from './movement';

export function startFight(): void {
  // последствия выбора у атамана: «заплатил» — щадят (4 HP), «отдал свинью» — бьют вполсилы,
  // «отказался» — злее и быстрее, зато все свиньи при тебе
  const hard = G.playerChoice === 'refuse';
  const c = refs.city!;
  refs.fight = {
    bandits: [
      { m: c.ataman!, home: c.ataman!.position.clone(), down: false, downT: 0, cd: 0 },
      { m: c.kanalya!, home: c.kanalya!.position.clone(), down: false, downT: 0, cd: 0 },
      { m: c.fitil!, home: c.fitil!.position.clone(), down: false, downT: 0, cd: 0 }
    ],
    hp: G.playerChoice === 'pay' ? 4 : (G.ngp ? 2 : 3),
    pigCd: 4, punchCd: 0, flyPig: null, winT: 0,
    banditCd: G.playerChoice === 'give' ? 1.6 : hard ? (G.ngp ? 0.9 : 1.0) : 1.2,
    banditSp: hard ? (G.ngp ? 3.2 : 2.9) : 2.5
  };
  addFloat('ДРАКА! Пробел — удар!', '#ffd97a');
  sfx.thud();
}

function resetBandit(b: { m: THREE.Group; home?: THREE.Vector3; down: boolean; downT: number; cd: number }): void {
  b.down = false; b.downT = 0; b.cd = 0;
  b.m.position.copy(b.home!);
  b.m.rotation.x = 0; b.m.position.y = 0;
}

function downBandit(b: { down: boolean }, label?: string): void {
  if (b.down) return;
  b.down = true;
  sfx.thud();
  G.hitStop = 0.09;
  addFloat(label || 'БАМ!', '#ffd97a');
}

export function punch(): void {
  const f = refs.fight;
  if (!f || f.punchCd > 0) return;
  f.punchCd = 0.5;
  G.punchT = 0.18;
  sfx.whoosh();
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  for (const b of f.bandits) {
    if (b.down) continue;
    const dx = b.m.position.x - player.x, dz = b.m.position.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 2.3 && (dx * fx + dz * fz) / (dist || 1) > 0.3) {
      downBandit(b, 'ХРЯСЬ!');
      return;
    }
  }
}

export function updateFight(dt: number): void {
  const f = refs.fight!;
  const cart = refs.cart!;
  f.punchCd = Math.max(0, f.punchCd - dt);
  let alive = 0;
  for (const b of f.bandits) {
    if (b.down) {
      // падение
      b.m.rotation.x = Math.max(-1.45, b.m.rotation.x - 4 * dt);
      b.m.position.y = Math.max(-0.15, b.m.position.y - 0.5 * dt);
      continue;
    }
    alive++;
    b.cd = Math.max(0, b.cd - dt);
    // бегут к игроку
    const dx = player.x - b.m.position.x, dz = player.z - b.m.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    const sp = f.banditSp;
    if (dist > 1.1) {
      b.m.position.x += dx / dist * sp * dt;
      b.m.position.z += dz / dist * sp * dt;
      b.m.rotation.y = Math.atan2(dx, dz) + Math.PI;
    }
    // удар по игроку
    if (dist < 1.5 && b.cd <= 0 && !cheats.god) {
      b.cd = f.banditCd;
      f.hp--;
      sfx.punch();
      hurtFlash();
      G.shakeT = 0.35;
      G.hitStop = 0.12;
      addFloat('Ой!', '#ff9a8a');
      // отбрасываем игрока
      const px = player.x - dx / dist * 2, pz = player.z - dz / dist * 2;
      if (collideMove(px, pz)) { player.x = px; player.z = pz; }
      if (f.hp <= 0) {
        showFail('НАМЯЛИ БОКА!',
          '«За одного битого двух небитых дают» — но пока что били тебя. Пробел — и снова в драку!',
          () => { buildCity(); startFight(); });
        return;
      }
    }
  }
  // СВИНЬИ ПОМОГАЮТ
  f.pigCd -= dt;
  if (f.pigCd <= 0 && alive > 0 && (cart.userData.pigs as THREE.Group[]).length > 0) {
    f.pigCd = 5;
    const target = f.bandits.find(b => !b.down)!;
    const pig = (cart.userData.pigs as THREE.Group[]).pop()!;
    sfx.oink();
    addFloat('Свинья в атаку!', '#ffb0c0');
    f.flyPig = {
      m: pig,
      from: pig.getWorldPosition(new THREE.Vector3()),
      to: target.m.position.clone().setY(0.4),
      t: 0, target
    };
  }
  if (f.flyPig) {
    const p = f.flyPig;
    p.t += dt / 0.8;
    if (p.t >= 1) {
      if (refs.world) cart.remove(p.m);
      if (!p.target.down) downBandit(p.target, 'ХРЮ-Ю-Ю!');
      f.flyPig = null;
    } else {
      const wp = new THREE.Vector3().lerpVectors(p.from, p.to, p.t);
      wp.y += Math.sin(p.t * Math.PI) * 2.5;
      p.m.position.copy(cart.worldToLocal(wp.clone()));
      p.m.rotation.z = p.t * 9;
    }
  }
  // победа
  if (alive === 0) {
    f.winT += dt;
    if (f.winT > 1 && G.overlay === null && !isDialogOpen()) {
      refs.fight = null;
      showDialog(afterFightDialog);
    }
  }
}
