import { G, refs, ui, cheats } from './state';
import { SAYINGS_TOTAL } from './sayings';
import { isCatNear, CATS_GOAL } from '../world/ambient';

export function updateHud(): void {
  const playing = G.state !== 'title' && G.overlay === null;
  ui.cross.classList.toggle('hidden', !playing || G.state === 'village');
  ui.hud.classList.toggle('hidden', G.state === 'title');
  ui.hint.classList.toggle('hidden', G.overlay !== null);
  if (G.state === 'title') return;
  const cheatOn = cheats.noclip || cheats.speed || cheats.ghost || cheats.god;
  const sag = (cheatOn ? '<b style="color:#d8b0ff">ЧИТЫ ВКЛ</b><br>' : '') +
    'Поговорки: <b>' + G.sayings + ' / ' + SAYINGS_TOTAL + '</b>';
  const cats = 'Котики: <b>' + G.catsFed + ' / ' + CATS_GOAL + '</b><br>';

  if (G.state === 'village') {
    ui.hud.innerHTML = 'Свиньи в кузове: <b>3 / 3</b><br>' + cats + sag;
    ui.hint.textContent = 'мышь (клик) или ← → — осмотреться · пробел — дальше';
  } else if (G.state === 'ride') {
    const cart = refs.cart!;
    const dist = Math.max(0, Math.round((cart.position.z + 292) * 0.5));
    ui.hud.innerHTML = 'До города: <b>' + dist + ' вёрст</b><br>Свиньи в кузове: <b>' + G.pigs + ' / 3</b><br>' + sag;
    ui.hint.textContent = 'A — влево · D — вправо · W / S — скорость · пробел — подпрыгнуть · клик — мышь';
  } else if (G.state === 'city') {
    const f = refs.fight;
    if (f) {
      ui.hud.innerHTML = 'Здоровье: <b>' + '❤'.repeat(Math.max(0, f.hp)) + '</b><br>Бандиты на ногах: <b>' +
        f.bandits.filter(b => !b.down).length + '</b><br>Свиней в запасе: <b>' +
        ((refs.cart!.userData.pigs as unknown[]).length) + '</b><br>' + sag;
      ui.hint.textContent = 'пробел / клик — удар · свиньи сами придут на помощь!';
    } else {
      ui.hud.innerHTML = 'Свиньи: <b>' + G.pigs + ' / 3</b><br>' + cats + sag;
      ui.hint.textContent = 'Иди по улице — группировка ждёт · WASD + мышь (клик) + пробел';
    }
  } else if (G.state === 'market') {
    ui.hud.innerHTML = 'Деньги: <b>' + G.money + ' рублей</b><br>Свиньи: <b>' + G.pigs + ' / 3</b><br>' + cats + sag;
    ui.hint.textContent = 'Купец — в глубине площади, иди по стрелкам · WASD + мышь';
  } else if (G.state === 'escape') {
    const guards = refs.city!.guards ?? [];
    ui.hud.innerHTML = 'Деньги: <b>' + G.money + ' р.</b><br>Сторожей на улице: <b>' +
      guards.filter(g => !g.bribed).length + '</b><br>' + sag;
    ui.hint.textContent = 'Дойди до ворот на севере · E — откупить сторожа (25 р.) · WASD + мышь + пробел';
  } else if (G.state === 'chase') {
    const c = refs.chase!;
    ui.hud.innerHTML = 'Мешки для броска: <b>' + c.sacks + '</b><br>Погоня: <b>' +
      c.bandits.filter(b => !b.down).length + ' бандита</b><br>' + sag;
    ui.hint.textContent = 'WASD — беги от охраны · мышью осматривайся · пробел / клик — швырнуть мешок';
  }
  if (isCatNear() && G.overlay === null && G.state !== 'ride' && G.state !== 'chase')
    ui.hint.textContent += ' · F — покормить котика';
  if (G.overlay === null && !document.pointerLockElement)
    ui.hint.textContent += ' · клик — захват мыши';
}
