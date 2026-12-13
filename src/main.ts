import '../styles.css';
import * as THREE from 'three';
import {
  G, refs, renderer, scene, camera, player, ui,
  fadeTo, addFloat
} from './game/state';
import { initAudio, sfx, setMusic, updateAmbience, catSfx } from './core/audio';
import { setDialogDispatcher, showDialog, updateDialog, advanceDialog, isDialogOpen } from './game/dialogs';
import * as data from './game/dialogs-data';
import { showChoice, pickChoice, showEnding, retry, restart, startNgPlus, showCatReward, closeCatReward } from './game/panels';
import { buildVillage, buildRide, buildCity, buildMarket, buildEscape } from './game/levels';
import { keys, jump, camFromPlayer, walkUpdate } from './game/movement';
import { updateRide } from './game/ride';
import { startFight, punch, updateFight } from './game/fight';
import { updateMarket } from './game/market';
import { startChase, throwSack, updateChase } from './game/chase';
import { updateEscape, tryBribe } from './game/escape';
import { updateHud } from './game/hud';
import { checkSayings } from './game/sayings';
import { feedNearestCat, CATS_GOAL } from './world/ambient';
import { openSettings, closeSettings } from './game/settings';
import { openConsole, closeConsole, closeUiOverlay, isUiOverlay } from './game/devconsole';
import { updateAmbient } from './world/ambient';
import { preloadModels, type AnimHandle } from './world/models';
import { initMultiplayer, wireMpPanel, openMpPanel, closeMpPanel, updateMultiplayer, mpConnected, mpIsHost, mpHost, mpJoin, getRemoteIds } from './game/multiplayer';
import {
  startCoopHost, coopUpdate, coopAttack, coopInteract, coopJump, coopEat, coopBuyFood,
  coopBuyAmmo, coopRob, coopSwitchWeapon, coopIsRunning, coopRestartAll,
  coopSkipCut, coopCutsceneActive, coopGuestReady, coopDebugSolo,
  coopToggleInv, closeInvPanel, closeLootPanel, coopUseMedkit, coopTakeLoot
} from './game/coop';

// ============================================================
// СЦЕНАРИЙ: переходы между сценами по action из диалогов
// ============================================================
setDialogDispatcher(act => {
  if (act === 'goRide') fadeTo(() => { G.state = 'ride'; buildRide(); showDialog(data.rideDialog); });
  else if (act === 'goCity') fadeTo(() => { G.state = 'city'; buildCity(); });
  else if (act === 'choice') showChoice('ataman', 'АТАМАН ЛЫСЫЙ ждёт ответа');
  else if (act === 'marketChoice') showChoice('merchant', 'КУПЕЦ ждёт ответа');
  else if (act === 'fight') startFight();
  else if (act === 'toMarket') fadeTo(() => { G.state = 'market'; buildMarket(); });
  else if (act === 'toChase') { G.state = 'chase'; startChase(); }
  else if (act === 'toEscape') {
    ui.hurt.style.opacity = '0';
    fadeTo(() => {
      refs.chase = null; refs.chaseHand = null;
      G.state = 'escape';
      buildEscape();
      showDialog(data.escapeIntroDialog);
    });
  } else if (act === 'goEnding') { setMusic('feast'); showEnding(); }
});

function songFor(): 'town' | 'night' | 'market' | 'chase' {
  if (G.state === 'chase' || G.state === 'escape') return 'chase';
  if (G.state === 'market') return 'market';
  if (G.state === 'city') return 'night';
  return 'town';
}

function ambienceFor(): 'day' | 'night' | 'market' | null {
  if (G.state === 'village' || G.state === 'ride' || G.state === 'coop') return 'day';
  if (G.state === 'market') return 'market';
  if (G.state === 'city' || G.state === 'escape' || G.state === 'chase') return 'night';
  return null;
}

// ============================================================
// ВВОД
// ============================================================
window.addEventListener('keydown', e => {
  // ввод в поля консоли/пароля не должен дёргать игру
  const tgt = e.target as HTMLElement | null;
  if (tgt && tgt.tagName === 'INPUT') {
    if (e.code === 'Escape') closeUiOverlay();
    return;
  }
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  initAudio();
  // Esc — настройки/панели; L — консоль
  if (e.code === 'Escape') {
    if (G.overlay === 'settings') closeSettings();
    else if (G.overlay === 'inv') { closeInvPanel(); return; }
    else if (G.overlay === 'loot') { closeLootPanel(); return; }
    else if (isUiOverlay(G.overlay)) closeUiOverlay();
    else if (G.overlay === null) openSettings();
    return;
  }
  if (e.code === 'KeyL') {
    if (G.overlay === null) openConsole();
    else if (G.overlay === 'console') closeConsole();
    return;
  }
  if (isUiOverlay(G.overlay)) return;
  // E в окне лута ящика — «взять всё»
  if (G.overlay === 'loot' && e.code === 'KeyE') { coopTakeLoot(); return; }
  if (G.state === 'title' && (e.code === 'Space' || e.code === 'Enter')) { startGame(); return; }
  // кооп-режим: свои клавиши
  if (G.state === 'coop' && G.overlay === null) {
    if (coopCutsceneActive()) { if (e.code === 'Space') coopSkipCut(); return; }
    if (e.code === 'Space') { coopJump(); return; }
    if (e.code === 'KeyE') { coopInteract(); return; }
    if (e.code === 'KeyQ') { coopEat(); return; }
    if (e.code === 'KeyR') { coopBuyAmmo(); return; }
    if (e.code === 'KeyT') { coopRob(); return; }
    if (e.code === 'KeyH') { coopUseMedkit(); return; }
    if (e.code === 'Tab') { coopToggleInv(); return; }
    if (e.code.startsWith('Digit')) {
      const n = +e.code.slice(5) - 1;
      if (n >= 0 && n < 5) coopSwitchWeapon(n);
      return;
    }
  }
  if (G.overlay === 'dialog' && (e.code === 'Space' || e.code === 'Enter')) { advanceDialog(); return; }
  if (G.overlay === 'choice' && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
    pickChoice((['pay', 'give', 'refuse'] as const)[+e.code.slice(5) - 1]);
    return;
  }
  if (G.overlay === 'fail' && (e.code === 'Space' || e.code === 'Enter')) { retry(); return; }
  if (G.overlay === 'ending' && e.code === 'KeyR') { restart(); return; }
  if (G.overlay === 'reward' && (e.code === 'Space' || e.code === 'Enter')) { closeCatReward(); return; }
  if (G.overlay === null && e.code === 'KeyF' &&
      (G.state === 'village' || G.state === 'city' || G.state === 'market' || G.state === 'escape')) {
    if (feedNearestCat()) {
      addFloat('+1 котик!', '#ffd97a');
      if (G.catsFed === CATS_GOAL) showCatReward();
    } else {
      addFloat('Рядом нет котика', '#e8e0d0');
    }
    return;
  }
  if (G.overlay === null && G.state === 'ride' && e.code === 'Space') jump();
  if (G.overlay === null && G.state === 'city' && e.code === 'Space') {
    if (refs.fight) punch(); else jump();
  }
  if (G.overlay === null && G.state === 'escape' && e.code === 'Space') jump();
  if (G.overlay === null && G.state === 'escape' && e.code === 'KeyE') tryBribe();
  if (G.overlay === null && G.state === 'chase' && e.code === 'Space') throwSack();
});

window.addEventListener('keyup', e => { keys[e.code] = false; });

renderer.domElement.addEventListener('pointerdown', () => {
  initAudio();
  if (G.state === 'title') { startGame(); return; }
  if (isUiOverlay(G.overlay)) return;
  if (G.overlay === 'reward') { closeCatReward(); return; }
  if (G.overlay !== null) return;
  if (G.state === 'coop') {
    if (coopCutsceneActive()) return;
    if (document.pointerLockElement !== renderer.domElement) relockSafe();
    else coopAttack();
    return;
  }
  if (document.pointerLockElement !== renderer.domElement) relockSafe();
  if (refs.fight) { punch(); return; }
  if (G.state === 'chase') { throwSack(); return; }
});

function relockSafe(): void {
  if (document.pointerLockElement === renderer.domElement) return;
  try {
    // unadjustedMovement — без системного ускорения мыши, одинаково на всех машинах
    const p = (renderer.domElement as HTMLCanvasElement & {
      requestPointerLock: (o?: { unadjustedMovement: boolean }) => Promise<void> | undefined;
    }).requestPointerLock({ unadjustedMovement: true }) as unknown as Promise<void> | undefined;
    if (p && p.catch) p.catch(() => {});
  } catch { /* старые браузеры */ }
}

// защита от срыва мыши: после захвата первый event часто прыгает,
// а мыши с высоким polling шлют гигантские дельты — режем их
let skipMove = false;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === renderer.domElement) skipMove = true;
});
window.addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement || G.overlay !== null) return;
  if (skipMove) { skipMove = false; return; }
  const MAX = 120;
  const dx = Math.max(-MAX, Math.min(MAX, e.movementX));
  const dy = Math.max(-MAX, Math.min(MAX, e.movementY));
  if (G.state === 'ride') refs.cart!.rotation.y -= dx * 0.0016;
  else player.yaw -= dx * 0.0026;
  player.pitch = Math.max(-1.1, Math.min(1.1, player.pitch - dy * 0.0022));
});

ui.dlg.addEventListener('pointerdown', () => advanceDialog());
ui.choice.querySelectorAll('button').forEach(b =>
  b.addEventListener('click', () => pickChoice((b.dataset.v as 'pay' | 'give' | 'refuse'))));
ui.againBtn.addEventListener('click', restart);
ui.ngpBtn.addEventListener('click', startNgPlus);
document.getElementById('failBtn')!.addEventListener('click', retry);

// главное меню
document.getElementById('btnSingle')!.addEventListener('click', () => startGame());
document.getElementById('btnMulti')!.addEventListener('click', () => {
  sfx.thud();
  openMpPanel();
});
wireMpPanel();
document.getElementById('coopStart')!.addEventListener('click', () => {
  if (!mpConnected()) {
    document.getElementById('mpStatus')!.textContent = 'Сначала создайте сервер или подключитесь к другу';
    return;
  }
  if (!mpIsHost()) {
    document.getElementById('mpStatus')!.textContent = 'Кооп-гон начинает только хост сервера';
    return;
  }
  closeMpPanel();
  startCoopHost();
});
document.getElementById('coopEndBtn')!.addEventListener('click', () => coopRestartAll());
document.getElementById('coopReadyBtn')!.addEventListener('click', () => coopGuestReady());
// после подключения к серверу — тихий старт без сюжетного диалога
initMultiplayer(() => {
  if (G.state !== 'title') return;
  sfx.select();
  ui.title.classList.add('hidden');
  G.state = 'village';
  G.gameStartT = G.t;
  fadeTo(() => { /* лобби: ждём начала кооп-гона */ });
});
document.getElementById('btnSettings')!.addEventListener('click', () => {
  if (G.state === 'title' || G.overlay === null) openSettings();
});
// выход в главное меню из Esc-панели: перезапуск приложения — самый надёжный сброс
document.getElementById('btnExitMenu')!.addEventListener('click', () => {
  if (G.state === 'title') { closeSettings(); return; }
  location.reload();
});

// рекорд на титульном экране
try {
  const b = JSON.parse(localStorage.getItem('svinopas_best') || 'null') as { grade: string; timeS: number } | null;
  let line = b ? 'Лучший результат: оценка ' + b.grade + ' · ' + Math.floor(b.timeS / 60) + ' мин ' + (b.timeS % 60) + ' с' : '';
  if (G.ngp) line += (line ? ' · ' : '') + 'РЕЖИМ: НОВАЯ ИГРА+';
  if (line) ui.bestLine.textContent = line;
} catch { /* приватный режим */ }

function startGame(): void {
  if (G.state !== 'title') return;
  sfx.select();
  ui.title.classList.add('hidden');
  G.state = 'village';
  G.gameStartT = G.t;
  fadeTo(() => { showDialog(data.villageDialog); });
}

// ============================================================
// КАМЕРЫ ПРОСТЫХ СЦЕН
// ============================================================
function updateVillageCam(dt: number): void {
  if (keys.ArrowLeft) player.yaw += 1.6 * dt;
  if (keys.ArrowRight) player.yaw -= 1.6 * dt;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  camera.position.set(refs.cart!.position.x - fx * 0.5, 1.95, refs.cart!.position.z - fz * 0.5);
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;
  if (refs.mother) refs.mother.rotation.y = -2.2 + Math.sin(G.t * 0.002) * 0.15;
  bobPigs();
}

function updateTitleCam(dt: number): void {
  const a = G.t * 0.00022;
  camera.position.set(refs.cart!.position.x + Math.sin(a) * 7, 2.6, refs.cart!.position.z + Math.cos(a) * 7);
  camera.lookAt(refs.cart!.position.x, 1.4, refs.cart!.position.z);
  bobPigs();
}

function bobPigs(): void {
  const cart = refs.cart!;
  (cart.userData.pigs as THREE.Group[]).forEach((p, i) => {
    p.position.y = 0.72 + Math.abs(Math.sin(G.t * 0.004 + i * 2)) * 0.06;
  });
}

// ============================================================
// ГЛАВНЫЙ ЦИКЛ
// ============================================================
buildVillage(); // заменено на boot() внизу файла

let last = 0;

function loop(ts: number): void {
  let dt = Math.min(0.05, (ts - last) / 1000 || 0.016);
  last = ts; G.t = ts;
  if (G.hitStop > 0) { G.hitStop -= dt; dt = Math.max(0.0005, dt * 0.07); }

  if (G.state === 'title') updateTitleCam(dt);
  else if (G.state === 'coop') coopUpdate(dt);
  else if (G.state === 'village') updateVillageCam(dt);
  else if (G.state === 'ride' && G.overlay === null) updateRide(dt);
  else if (G.state === 'city') {
    if (G.overlay === null) {
      walkUpdate(dt, -60, 8);
      checkSayings(player.x, player.z);
      if (!refs.fight && player.z < -16 && !isDialogOpen() && !refs.city!.metGang) {
        refs.city!.metGang = true;
        showDialog(data.cityDialog);
      }
      if (refs.fight) updateFight(dt);
    }
    camFromPlayer(dt);
  } else if (G.state === 'market' && G.overlay === null) updateMarket(dt);
  else if (G.state === 'chase' && G.overlay === null) updateChase(dt);
  else if (G.state === 'escape') {
    if (G.overlay === null) updateEscape(dt);
    camFromPlayer(dt);
  }
  updateDialog(dt);
  setMusic(songFor());
  updateAmbience(dt, ambienceFor());

  // окна домов подмигивают светом
  if (refs.city?.winMats) {
    for (let i = 0; i < refs.city.winMats.length; i++) {
      const m = refs.city.winMats[i];
      m.emissiveIntensity = 0.7 + Math.sin(G.t * 0.0012 + i * 2.4) * 0.12 + Math.random() * 0.06;
    }
  }

  // светящиеся поговорки покачиваются и крутятся
  const sayings = refs.world?.userData.sayings as { m: THREE.Mesh }[] | undefined;
  if (sayings) {
    for (const s of sayings) {
      s.m.rotation.y += dt * 2;
      s.m.position.y = 1.05 + Math.sin(G.t * 0.003) * 0.1;
    }
  }

  // тряска + удар кулаком
  if (G.punchT > 0) {
    G.punchT -= dt;
    const k = Math.sin((0.18 - G.punchT) / 0.18 * Math.PI) * 0.35;
    camera.position.x += -Math.sin(player.yaw) * k;
    camera.position.z += -Math.cos(player.yaw) * k;
  }
  if (G.shakeT > 0) {
    G.shakeT -= dt;
    camera.position.x += (Math.random() - 0.5) * G.shakeT * 1.6;
    camera.position.y += (Math.random() - 0.5) * G.shakeT * 1.2;
  }
  if (refs.chase) {
    for (const l of refs.city!.lamps) {
      const L = l.userData.light as THREE.PointLight | undefined;
      if (L) L.intensity = 24 + Math.sin(G.t * 0.02 + l.position.z) * 4 + Math.random() * 2;
    }
  }

  updateAmbient(dt);
  updateMultiplayer(dt);
  updateHud();

  // небо-купол и звёзды следуют за камерой: иначе на длинных картах
  // игрок выходит из купола и за его краем видна чёрная пустота
  if (refs.sky) refs.sky.position.set(camera.position.x, 0, camera.position.z);
  if (refs.stars) refs.stars.position.set(camera.position.x, 0, camera.position.z);

  // лошадь в тележке: вне поездки дышит (в ride.ts — галоп/шаг)
  if (G.state !== 'ride') {
    const ha = refs.cart?.userData.horseAnim as AnimHandle | undefined;
    if (ha) { ha.play('Idle'); ha.update(dt); }
  }

  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

// старт: сначала грузим glTF-модели (CC0 Quaternius), потом строим мир
void (async function boot(): Promise<void> {
  const dlog0 = (m: string): void => { (window as unknown as { tropaLog?: (s: string) => void }).tropaLog?.(m); };
  const dbg = new URLSearchParams(location.search).has('blob');
  if (dbg) dlog0('DEBUG boot enter');
  try {
    await preloadModels();
    if (dbg) dlog0('DEBUG models loaded');
  } catch {
    if (dbg) dlog0('DEBUG models failed');
  }
  buildVillage();
  ui.fade.style.opacity = '0'; // убрать чёрную шторку загрузки
  requestAnimationFrame(loop);

// отладка чёрной кляксы: ?blob — сольный кооп + скан сцены, лог в файл
  if (dbg) {
    const dlog = (m: string): void => { console.log(m); (window as unknown as { tropaLog?: (s: string) => void }).tropaLog?.(m); };
    dlog('DEBUG blob mode, coop start');
    let beat = 0;
    const pulse = setInterval(() => { beat++; dlog('DEBUG pulse ' + beat); if (beat > 20) clearInterval(pulse); }, 500);
    window.addEventListener('error', e => dlog('ERRWIN: ' + e.message));
    window.addEventListener('unhandledrejection', e => dlog('ERRREJ: ' + String(e.reason)));
    setTimeout(() => {
      try { coopDebugSolo(); } catch (e) { dlog('ERR coopDebugSolo: ' + String(e)); }
      try { coopSkipCut(); } catch (e) { dlog('ERR coopSkipCut: ' + String(e)); }
      setTimeout(() => {
        dlog('DEBUG scan begin');
        scene.traverse(o => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          m.geometry.computeBoundingSphere();
          const bs = m.geometry.boundingSphere;
          if (!bs) return;
          const wr = bs.radius * m.getWorldScale(new THREE.Vector3()).x;
          if (wr < 6) return;
          const p = m.getWorldPosition(new THREE.Vector3());
          const mat = m.material as THREE.MeshLambertMaterial;
          const col = mat && mat.color ? '#' + mat.color.getHexString() : '?';
          dlog('BLOB r=' + wr.toFixed(1)
            + ' pos=' + p.x.toFixed(0) + ',' + p.y.toFixed(0) + ',' + p.z.toFixed(0)
            + ' mat=' + (mat ? mat.type + ':' + col : 'null')
            + ' map=' + (mat && mat.map ? (mat.map.image ? 'ok' : 'EMPTY') : 'none')
            + ' ' + (m.name || '(noname)'));
        });
        dlog('DEBUG scan end');
      }, 2500);
    }, 1500);
  }

  // автотест коопа: ?autotest=host|guest — автоматическое лобби + готовность,
  // весь обмен сообщениями пишется в debug.log (проверка на двух экземплярах)
  const at = new URLSearchParams(location.search).get('autotest');
  if (at === 'host' || at === 'guest') {
    const host = at === 'host';
    const alog = (m: string): void => { console.log('AT ' + m); dlog0('AT ' + m); };
    alog('begin ' + at);
    window.addEventListener('error', e => alog('ERRWIN: ' + e.message));
    window.addEventListener('unhandledrejection', e => alog('ERRREJ: ' + String(e.reason)));
    const beat = setInterval(() =>
      alog('state=' + G.state + ' mp=' + mpConnected() + ' built=' + coopIsRunning()), 2500);
    if (host) {
      void mpHost('AutoHost');
      const h = setInterval(() => {
        if (mpIsHost()) {
          clearInterval(h);
          alog('host connected, startCoopHost');
          startCoopHost();
          // «ГОТОВ» только когда гость из второго экземпляра уже в лобби
          const w = setInterval(() => {
            if (getRemoteIds().length > 0) {
              clearInterval(w);
              setTimeout(() => { alog('host ready (guest present)'); coopGuestReady(); }, 1200);
            }
          }, 300);
        }
      }, 300);
    } else {
      mpJoin('127.0.0.1:25565', 'AutoGuest');
      const g = setInterval(() => {
        const p = document.getElementById('coopReady');
        if (p && !p.classList.contains('hidden')) {
          clearInterval(g);
          setTimeout(() => { alog('guest ready'); coopGuestReady(); }, 1200);
        }
      }, 300);
    }
    const ok = setInterval(() => {
      if (coopIsRunning()) {
        clearInterval(ok);
        alog('AUTOTEST OK coop world built');
        setTimeout(() => { alog('AUTOTEST STILL ALIVE'); clearInterval(beat); }, 6000);
      }
    }, 500);
  }
})();
