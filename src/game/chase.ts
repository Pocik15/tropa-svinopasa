import * as THREE from 'three';
import { G, refs, player, ui, addFloat, cheats } from './state';
import { sfx } from '../core/audio';
import { makeNPC, makeSackMesh, clamp } from '../world/factories';
import { showDialog } from './dialogs';
import { chaseOutroDialog } from './dialogs-data';
import { showFail } from './panels';
import { buildMarket } from './levels';
import { camFromPlayer, keys, collideMove } from './movement';

export function startChase(): void {
  const bandits = [];
  const xs = G.ngp ? [-2.2, -0.8, 0.8, 2.2] : [-1.6, 0, 1.6];
  for (const x of xs) {
    const m = makeNPC({ jacket: 0x8a2a2a, hat: 'beanie' });
    m.position.set(x, 0, player.z + 8);
    refs.world!.add(m);
    bandits.push({ m, down: false, downT: 0, cd: 0 });
  }
  refs.chase = { bandits, sacks: 5, thrown: [], cd: 0, winT: 0, won: false };
  const hand = makeSackMesh();
  hand.scale.set(1.4, 1.4, 1.4);
  refs.world!.add(hand);
  refs.chaseHand = hand;
  player.z = -16; player.x = 0; player.yaw = 0; player.pitch = 0;
  addFloat('БЕГИ! Пробел — швырнуть мешок!', '#ffd97a');
  sfx.thud();
}

export function throwSack(): void {
  const c = refs.chase;
  if (!c || c.cd > 0 || c.sacks <= 0) return;
  c.cd = 0.4;
  c.sacks--;
  sfx.whoosh();
  const m = makeSackMesh();
  const from = new THREE.Vector3(player.x, 1.4, player.z + 0.4);
  m.position.copy(from);
  refs.world!.add(m);
  // целится в ближайшего живого бандита позади
  let target: { m: THREE.Group; down: boolean } | null = null;
  let best = 1e9;
  for (const b of c.bandits) {
    if (b.down) continue;
    const d = Math.hypot(b.m.position.x - player.x, b.m.position.z - player.z);
    if (d < best) { best = d; target = b; }
  }
  let vel: THREE.Vector3;
  if (target) {
    const to = target.m.position.clone().setY(1.0).sub(from).normalize().multiplyScalar(15);
    vel = to.setY(to.y + 2.5);
  } else {
    vel = new THREE.Vector3(0, 2.5, 12);
  }
  c.thrown.push({ m, vel, life: 2 });
  addFloat('Получай, мешком!', '#e8d0a0');
}

export function updateChase(dt: number): void {
  const c = refs.chase!;
  c.cd = Math.max(0, c.cd - dt);
  // бег на WASD: мышью смотришь, куда бежать
  const run = 5.6 * (cheats.speed ? 1.9 : 1) * dt;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const rx = -fz, rz = fx;
  let mx = 0, mz = 0;
  if (keys.KeyW) { mx += fx * run; mz += fz * run; }
  if (keys.KeyS) { mx -= fx * run * 0.6; mz -= fz * run * 0.6; }
  if (keys.KeyA) { mx -= rx * run * 0.85; mz -= rz * run * 0.85; }
  if (keys.KeyD) { mx += rx * run * 0.85; mz += rz * run * 0.85; }
  const canPass = (nx: number, nz: number): boolean =>
    cheats.noclip || collideMove(nx, nz);
  if (mx || mz) {
    if (canPass(player.x + mx, player.z)) player.x += mx;
    if (canPass(player.x, player.z + mz)) player.z += mz;
  }
  player.x = clamp(player.x, cheats.noclip ? -120 : -12, cheats.noclip ? 120 : 12);
  player.z = clamp(player.z, cheats.noclip ? -140 : -70, cheats.noclip ? 140 : 4);

  // бандиты догоняют
  let alive = 0;
  for (const b of c.bandits) {
    if (b.down) {
      b.m.rotation.x = Math.max(-1.45, b.m.rotation.x - 4 * dt);
      b.m.position.y = Math.max(-0.15, b.m.position.y - 0.5 * dt);
      continue;
    }
    alive++;
    const dx = player.x - b.m.position.x, dz = player.z - b.m.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    const sp2 = (G.ngp ? 5.0 : 4.4) * dt;
    b.m.position.x += (dx / dist) * sp2;
    b.m.position.z += (dz / dist) * sp2;
    b.m.rotation.y = Math.atan2(dx, dz) + Math.PI;
    if (dist < 1.5) {
      showFail('ПОПАЛСЯ!',
        'Купцова охрана сцапала тебя. «Обещанного три года ждут» — но мешок обещали вернуть сразу! Пробел — бежать заново!',
        () => { buildMarket(); startChase(); });
      return;
    }
  }
  // летящие мешки
  for (const s of c.thrown) {
    s.life -= dt;
    s.vel.y -= 7 * dt;
    s.m!.position.addScaledVector(s.vel, dt);
    s.m!.rotation.x += 8 * dt;
    if (s.life > 0) {
      for (const b of c.bandits) {
        if (b.down) continue;
        if (s.m!.position.distanceTo(b.m.position.clone().setY(1)) < 1.2) {
          b.down = true;
          s.life = 0;
          sfx.thud();
          G.hitStop = 0.09;
          addFloat('Оглушён мешком!', '#ffd97a');
          break;
        }
      }
    }
    if (s.life <= 0 || s.m!.position.y < 0.2) {
      refs.world!.remove(s.m!);
      s.m = null;
    }
  }
  c.thrown = c.thrown.filter(s => s.m);

  // победа
  if (alive === 0) {
    c.winT += dt;
    if (c.winT > 1.2 && G.overlay === null && !c.won) {
      c.won = true;
      ui.hurt.style.opacity = '0';
      showDialog(chaseOutroDialog);
      return;
    }
  }
  // красная тревога, когда близко
  let closest = 1e9;
  for (const b of c.bandits) {
    if (b.down) continue;
    closest = Math.min(closest, Math.hypot(b.m.position.x - player.x, b.m.position.z - player.z));
  }
  ui.hurt.style.opacity = String(Math.max(0, Math.min(0.55, (6 - closest) / 6)));

  camFromPlayer(dt);
  // мешок в руке (вид снизу справа)
  const hand = refs.chaseHand;
  if (hand) {
    hand.visible = c.sacks > 0;
    if (c.sacks > 0) {
      const bob = Math.sin(G.t * 0.014) * 0.03;
      hand.position.set(
        player.x - Math.sin(player.yaw) * 0.5 + Math.cos(player.yaw) * 0.4,
        player.y - 0.5 + bob,
        player.z - Math.cos(player.yaw) * 0.5 - Math.sin(player.yaw) * 0.4
      );
      hand.rotation.y = player.yaw;
    }
  }
}
