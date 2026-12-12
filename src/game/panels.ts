import { G, ui, refs, hideHudBits, relock, addFloat } from './state';
import { sfx, playPurr } from '../core/audio';
import { showDialog } from './dialogs';
import { prefights, soldDialog, lastPigDialog, leaveDialog, cheatDialog } from './dialogs-data';
import { takePig, SAYINGS_TOTAL } from './sayings';
import type { ChoiceValue } from './state';
import respectPhoto from '../assets/respect.jpg';

// ============================================================
// ВЫБОР (у атамана и у купца)
// ============================================================
export function showChoice(context: 'ataman' | 'merchant', title: string): void {
  G.choiceContext = context;
  ui.choiceTitle.textContent = title;
  const labels = context === 'ataman'
    ? ['1. Заплатить взнос', '2. Отдать свинью добровольно', '3. Отказаться — свиней не отдам!']
    : ['1. Продать свинью за 40 рублей', '2. Продать «мешок свиней» за 100', '3. Отказаться от сделки'];
  ui.choice.querySelectorAll('button').forEach((b, i) => { b.textContent = labels[i]; });
  G.overlay = 'choice';
  ui.choice.classList.remove('hidden');
  hideHudBits();
  if (document.pointerLockElement) document.exitPointerLock();
}

export function pickChoice(v: ChoiceValue): void {
  if (G.overlay !== 'choice') return;
  G.overlay = null;
  ui.choice.classList.add('hidden');
  sfx.select();
  if (G.choiceContext === 'ataman') {
    G.playerChoice = v;
    if (v === 'give' && G.pigs > 0) {
      G.pigs--;
      takePig();
      sfx.oink();
      addFloat('−1 свинья', '#ff9aa8');
    }
    showDialog(prefights[v]);
  } else if (v === 'pay') {
    if (G.pigs > 1) {
      G.pigs--;
      G.money += 40;
      takePig();
      sfx.coin();
      addFloat('+40 рублей', '#ffe08a');
      showDialog(soldDialog);
    } else {
      showDialog(lastPigDialog);
    }
  } else if (v === 'give') {
    G.money += 100;
    sfx.coin();
    addFloat('+100 рублей', '#ffe08a');
    showDialog(cheatDialog);
  } else {
    showDialog(leaveDialog);
  }
}

// ============================================================
// НАГРАДА ЗА КОТИКОВ
// ============================================================
export function showCatReward(): void {
  G.overlay = 'reward';
  sfx.coin();
  playPurr();
  (document.getElementById('catPhoto') as HTMLImageElement).src = respectPhoto;
  ui.reward.classList.remove('hidden');
  hideHudBits();
  if (document.pointerLockElement) document.exitPointerLock();
}

export function closeCatReward(): void {
  if (G.overlay !== 'reward') return;
  G.overlay = null;
  ui.reward.classList.add('hidden');
  relock();
}

// ============================================================
// ФИНАЛ / ПРОВАЛ
// ============================================================
function gradeValue(g: string): number { return { S: 4, A: 3, B: 2, C: 1 }[g] || 0; }

export function showEnding(): void {
  G.overlay = 'ending';
  ui.hurt.style.opacity = '0';
  const boots = G.money >= 40;
  const choiceLine = G.playerChoice === 'pay'
    ? 'Ты пытался договориться с бандитами — и это сберегло тебе шкуру.'
    : G.playerChoice === 'give'
      ? 'Одной свиньёй ты откупил дорогу — она этого не забудет.'
      : 'Ты ни за что не отступил — и свиньи этого не забыли.';
  let text: string;
  if (G.pigs > 0 && boots) {
    text = 'Ворота позади, сторожа — тем более. Свиньи целы, а на вырученные деньги — мамке новые сапоги, и ещё останется. ' + choiceLine;
  } else if (G.pigs > 0) {
    text = 'Ворота позади, свиньи целы, а сапоги... «Голь на выдумки хитра» — слупишь в другой раз. ' + choiceLine;
  } else if (boots) {
    text = 'Ворота позади, сапоги будут — да только кузов-то пуст: всех голубушек продал. Рыжуха молчит... ' + choiceLine;
  } else {
    text = 'Ворота позади — а в руках ветер. Ни денег, ни свиней. «Долг платежом красен», как говорится... ' + choiceLine;
  }
  if (G.sayings >= SAYINGS_TOTAL) {
    text += ' (Секрет: все четыре поговорки дороги собраны — мудрости у тебя теперь на всю волость!)';
  }
  ui.endTitle.textContent = 'ГЛАВА 2: «НОЧНАЯ ТРОПА»';
  ui.endText.textContent = text;

  const timeS = Math.max(1, Math.round((G.t - (G.gameStartT ?? G.t)) / 1000));
  const points = G.pigs * 30 + Math.floor(G.money / 10) * 5 + G.sayings * 10 + (G.ngp ? 15 : 0);
  const grade = points >= 140 ? 'S' : points >= 100 ? 'A' : points >= 60 ? 'B' : 'C';
  ui.endStats.textContent = 'Время: ' + Math.floor(timeS / 60) + ' мин ' + (timeS % 60) + ' с · Свиньи: ' + G.pigs +
    '/3 · Деньги: ' + G.money + ' р. · Поговорки: ' + G.sayings + '/' + SAYINGS_TOTAL +
    (G.ngp ? ' · Новая Игра+' : '') + ' · Оценка: ' + grade;

  let best: { grade: string; timeS: number } | null = null;
  try { best = JSON.parse(localStorage.getItem('svinopas_best') || 'null'); } catch { best = null; }
  if (!best || gradeValue(grade) > gradeValue(best.grade) ||
      (gradeValue(grade) === gradeValue(best.grade) && timeS < best.timeS)) {
    best = { grade, timeS };
    try { localStorage.setItem('svinopas_best', JSON.stringify(best)); } catch { /* приватный режим */ }
  }

  ui.ngpBtn.style.display = G.ngp ? 'none' : 'inline-block';
  ui.ending.classList.remove('hidden');
  hideHudBits();
  if (document.pointerLockElement) document.exitPointerLock();
}

export function showFail(title: string, text: string, retryFn: () => void): void {
  G.overlay = 'fail';
  G.failRetry = retryFn;
  ui.failTitle.textContent = title;
  ui.failText.textContent = text;
  ui.fail.classList.remove('hidden');
  hideHudBits();
  if (document.pointerLockElement) document.exitPointerLock();
}

export function retry(): void {
  if (G.overlay !== 'fail') return;
  G.overlay = null;
  ui.fail.classList.add('hidden');
  if (G.failRetry) G.failRetry();
  relock();
}

export function restart(): void { location.reload(); }

export function startNgPlus(): void {
  try { sessionStorage.setItem('svinopas_ngp', '1'); } catch { /* приватный режим */ }
  restart();
}
