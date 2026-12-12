import { G, ui, hideHudBits, relock } from './state';
import { sfx, voiceBlip } from '../core/audio';
import type { DialogLine } from './dialogs-data';

let curDialog: DialogLine[] | null = null;
let dlgStep = 0;
let dlgChar = 0;
let dlgDone = false;

type Dispatcher = (act?: string) => void;
let dispatcher: Dispatcher = () => {};

/** Главный модуль подключает сюда переходы между сценами (goRide, fight, toMarket...). */
export function setDialogDispatcher(fn: Dispatcher): void { dispatcher = fn; }

export const isDialogOpen = () => curDialog !== null;

export function showDialog(lines: DialogLine[]): void {
  curDialog = lines; dlgStep = 0; dlgChar = 0; dlgDone = false;
  G.overlay = 'dialog';
  ui.dlg.classList.remove('hidden');
  hideHudBits();
  if (document.pointerLockElement) document.exitPointerLock();
}

function renderDlgLine(): void {
  const line = curDialog![dlgStep];
  ui.dlgWho.textContent = line.who || '';
  ui.dlgWho.style.display = line.who ? 'block' : 'none';
  dlgDone = false;
}

export function updateDialog(dt: number): void {
  if (G.overlay !== 'dialog' || !curDialog) return;
  const full = curDialog[dlgStep].text;
  if (!dlgDone) {
    const before = Math.floor(dlgChar);
    dlgChar += dt * 0.055;
    const idx = Math.floor(dlgChar);
    if (idx > before) {
      ui.dlgText.textContent = full.slice(0, idx);
      const ch = full[idx - 1];
      if (idx % 2 === 0 && ch && ch !== ' ' && ch !== '—') voiceBlip(curDialog[dlgStep].who);
    }
    if (idx >= full.length) { dlgDone = true; sfx.advance(); }
  }
}

export function advanceDialog(): void {
  if (G.overlay !== 'dialog' || !curDialog) return;
  const line = curDialog[dlgStep];
  if (!dlgDone) {
    dlgChar = line.text.length;
    ui.dlgText.textContent = line.text;
    dlgDone = true;
    return;
  }
  sfx.select();
  dlgStep++; dlgChar = 0;
  if (dlgStep >= curDialog.length) {
    const act = line.action;
    curDialog = null;
    G.overlay = null;
    ui.dlg.classList.add('hidden');
    relock();
    dispatcher(act);
    return;
  }
  renderDlgLine();
}
