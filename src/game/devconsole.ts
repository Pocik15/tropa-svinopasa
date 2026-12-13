import { G, cheats, relock, addFloat, type Overlay } from './state';
import { closeMpPanel } from './multiplayer';
import { sfx } from '../core/audio';

// ============================================================
// КОНСОЛЬ (L) → команда cheat → пароль 5512 → меню читов
// ============================================================

const UI_OVERLAYS = ['settings', 'console', 'cheatpass', 'cheatmenu', 'mp', 'inv', 'loot'] as const;
export const isUiOverlay = (o: Overlay): boolean =>
  o !== null && (UI_OVERLAYS as readonly string[]).includes(o);

function byId(id: string): HTMLElement { return document.getElementById(id)!; }

function log(text: string): void {
  const el = byId('conLog');
  el.textContent += text + '\n';
  el.scrollTop = el.scrollHeight;
}

export function openConsole(): void {
  G.overlay = 'console';
  byId('consoleBox').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  (byId('conInput') as HTMLInputElement).focus();
}

export function closeConsole(): void {
  byId('consoleBox').classList.add('hidden');
  G.overlay = null;
  relock();
}

export function handleConsoleCommand(): void {
  const input = byId('conInput') as HTMLInputElement;
  const cmd = input.value.trim().toLowerCase();
  input.value = '';
  if (!cmd) return;
  log('> ' + cmd);
  if (cmd === 'cheat') {
    closeConsole();
    openCheatPass();
  } else if (cmd === 'help') {
    log('Доступные команды: cheat');
  } else {
    log('Неизвестная команда. Доступно: cheat');
  }
}

// ---------------- пароль ----------------

export function openCheatPass(): void {
  G.overlay = 'cheatpass';
  byId('cheatPass').classList.remove('hidden');
  (byId('passInput') as HTMLInputElement).value = '';
  (byId('passErr') as HTMLElement).textContent = '';
  (byId('passInput') as HTMLInputElement).focus();
}

export function closeCheatPass(): void {
  byId('cheatPass').classList.add('hidden');
  G.overlay = null;
  relock();
}

export function tryPassword(): void {
  const input = byId('passInput') as HTMLInputElement;
  if (input.value === '5512') {
    sfx.select();
    byId('cheatPass').classList.add('hidden');
    openCheatMenu();
  } else {
    sfx.thud();
    (byId('passErr') as HTMLElement).textContent = 'Неверный пароль!';
    input.value = '';
    input.focus();
  }
}

// ---------------- меню читов ----------------

function cheatLabel(on: boolean, name: string): string {
  return name + ': ' + (on ? 'ВКЛ' : 'ВЫКЛ');
}

function refreshCheatMenu(): void {
  (byId('chNoclip') as HTMLButtonElement).textContent = cheatLabel(cheats.noclip, 'Noclip (проход сквозь стены)');
  (byId('chSpeed') as HTMLButtonElement).textContent = cheatLabel(cheats.speed, 'Speedhack (скорость x2)');
  (byId('chGhost') as HTMLButtonElement).textContent = cheatLabel(cheats.ghost, 'Сторожа слепы');
  (byId('chGod') as HTMLButtonElement).textContent = cheatLabel(cheats.god, 'Бессмертие в драке');
}

export function openCheatMenu(): void {
  G.overlay = 'cheatmenu';
  refreshCheatMenu();
  byId('cheatMenu').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}

export function closeCheatMenu(): void {
  byId('cheatMenu').classList.add('hidden');
  G.overlay = null;
  relock();
}

export function toggleCheat(which: 'noclip' | 'speed' | 'ghost' | 'god'): void {
  cheats[which] = !cheats[which];
  sfx.select();
  refreshCheatMenu();
}

export function cheatMoney(): void {
  G.money += 100;
  sfx.coin();
  addFloat('+100 рублей (чит)', '#d8b0ff');
}

export function cheatPig(): void {
  G.pigs++;
  sfx.oink();
  addFloat('+1 свинья (чит)', '#d8b0ff');
}

// ---------------- Esc закрывает любой UI-оверлей ----------------

export function closeUiOverlay(): void {
  if (G.overlay === 'console') closeConsole();
  else if (G.overlay === 'cheatpass') closeCheatPass();
  else if (G.overlay === 'cheatmenu') closeCheatMenu();
  else if (G.overlay === 'mp') closeMpPanel();
}

// ---------------- привязка кнопок ----------------

byId('conInput').addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.code === 'Escape') { closeUiOverlay(); return; }
  if (e.code === 'Enter') handleConsoleCommand();
});
byId('passInput').addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.code === 'Escape') { closeCheatPass(); return; }
  if (e.code === 'Enter') tryPassword();
});
byId('chNoclip').addEventListener('click', () => toggleCheat('noclip'));
byId('chSpeed').addEventListener('click', () => toggleCheat('speed'));
byId('chGhost').addEventListener('click', () => toggleCheat('ghost'));
byId('chGod').addEventListener('click', () => toggleCheat('god'));
byId('chMoney').addEventListener('click', cheatMoney);
byId('chPigs').addEventListener('click', cheatPig);
