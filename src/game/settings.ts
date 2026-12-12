import { G, applyGfx, type GfxQuality } from './state';
import { getVolumes, setVolumes, catSfx } from '../core/audio';

// ============================================================
// НАСТРОЙКИ: Esc — открыть/закрыть. Громкость музыки/звуков,
// качество графики. Всё сохраняется в localStorage.
// ============================================================

function byId(id: string): HTMLElement { return document.getElementById(id)!; }

export function openSettings(): void {
  G.overlay = 'settings';
  const { m, s } = getVolumes();
  (byId('volMusic') as HTMLInputElement).value = String(Math.round(m * 100));
  (byId('volSfx') as HTMLInputElement).value = String(Math.round(s * 100));
  try {
    const saved = localStorage.getItem('svinopas_gfx');
    (byId('gfxSel') as HTMLSelectElement).value = saved === 'low' || saved === 'med' ? saved : 'high';
  } catch { (byId('gfxSel') as HTMLSelectElement).value = 'high'; }
  byId('settings').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}

export function closeSettings(): void {
  byId('settings').classList.add('hidden');
  G.overlay = null;
}

let blipT = 0;
function initOnce(): void {
  (byId('volMusic') as HTMLInputElement).addEventListener('input', e => {
    setVolumes(+(e.target as HTMLInputElement).value / 100, getVolumes().s);
  });
  (byId('volSfx') as HTMLInputElement).addEventListener('input', e => {
    setVolumes(getVolumes().m, +(e.target as HTMLInputElement).value / 100);
    blipT--;
    if (blipT <= 0) { catSfx.meow(); blipT = 6; } // пробный звук при смене громкости
  });
  (byId('gfxSel') as HTMLSelectElement).addEventListener('change', e => {
    applyGfx((e.target as HTMLSelectElement).value as GfxQuality);
  });
}
initOnce();
