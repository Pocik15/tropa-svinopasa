// Аудио-движок: эффекты, музыка (свободные треки с OpenGameArt),
// «болталка» персонажей. Синтез — резервный путь, если файлы не сыграли.

import meow1Url from '../assets/meow1.ogg';
import meow2Url from '../assets/meow2.ogg';
import mewfoodUrl from '../assets/mewfood.wav';
import softmewUrl from '../assets/softmew.wav';
import kittenUrl from '../assets/kitten.ogg';
import purrUrl from '../assets/purr.ogg';
import birdUrl from '../assets/bird.ogg';
import cricketsUrl from '../assets/crickets.mp3';
import crowdUrl from '../assets/crowd.ogg';
import musicTownUrl from '../assets/music_town.mp3';
import musicNightUrl from '../assets/music_night.mp3';
import musicMarketUrl from '../assets/music_market.mp3';
import musicChaseUrl from '../assets/music_chase.ogg';
import musicFeastUrl from '../assets/music_feast.mp3';

let AC: AudioContext | null = null;

export function initAudio(): void {
  if (!AC) {
    try { AC = new (window.AudioContext || (window as any).webkitAudioContext)(); } catch { /* нет аудио */ }
  }
  if (AC && AC.state === 'suspended') AC.resume();
}

export function beep(f0: number, f1: number, dur: number, type: OscillatorType, vol: number): void {
  if (!AC) return;
  try {
    const o = AC.createOscillator();
    const g = AC.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, AC.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), AC.currentTime + dur);
    g.gain.setValueAtTime(vol * volSfx, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g);
    g.connect(AC.destination);
    o.start();
    o.stop(AC.currentTime + dur);
  } catch { /* игнорируем */ }
}

// ------------------------------------------------------------
// Качественный синтез эффектов: шумовые буферы, фильтры, огибающие.
// Каждая «дорожка» — несколько слоёв (тело + щелчок + хвост).
// ------------------------------------------------------------
let noiseBuf: AudioBuffer | null = null;
function getNoise(): AudioBuffer | null {
  if (!AC) return null;
  if (!noiseBuf) {
    try {
      noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { return null; }
  }
  return noiseBuf;
}

interface NoiseOpts {
  dur: number; vol: number;
  f0: number; f1?: number;          // полоса фильтра ( sweep )
  q?: number;                        // резонанс
  type?: BiquadFilterType;           // lowpass | bandpass | highpass
  attack?: number;                   // доля атаки
  delay?: number;                    // задержка старта, сек
}

function noiseHit(o: NoiseOpts, delay = 0): void {
  if (!AC) return;
  try {
    const buf = getNoise();
    if (!buf) return;
    const t0 = AC.currentTime + (o.delay ?? 0) + delay;
    const src = AC.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = AC.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f0, t0);
    if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + o.dur);
    const g = AC.createGain();
    const a = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.vol * volSfx), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0002, t0 + o.dur);
    src.connect(f); f.connect(g); g.connect(AC.destination);
    src.start(t0);
    src.stop(t0 + o.dur + 0.05);
  } catch { /* игнорируем */ }
}

function thump(f0: number, f1: number, dur: number, vol: number, delay = 0): void {
  if (!AC) return;
  try {
    const t0 = AC.currentTime + delay;
    const o = AC.createOscillator();
    const g = AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(vol * volSfx, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(AC.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  } catch { /* игнорируем */ }
}

export const sfx = {
  // свинья: два «хрюка» с формантным фильтром
  oink: () => {
    noiseHit({ dur: 0.13, vol: 0.1, f0: 420, f1: 160, q: 3, type: 'bandpass' });
    thump(210, 110, 0.12, 0.1);
    setTimeout(() => {
      noiseHit({ dur: 0.1, vol: 0.07, f0: 380, f1: 140, q: 3, type: 'bandpass' });
      thump(180, 95, 0.1, 0.07);
    }, 110);
  },
  // глухой удар телом + шлепок
  thud: () => {
    thump(115, 42, 0.2, 0.24);
    noiseHit({ dur: 0.07, vol: 0.12, f0: 500, f1: 160, q: 0.8, type: 'lowpass' });
  },
  // кулак: щелчок + короткий бас
  punch: () => {
    noiseHit({ dur: 0.05, vol: 0.14, f0: 1800, f1: 500, q: 0.7, type: 'bandpass' });
    thump(190, 70, 0.09, 0.16);
  },
  // свист замаха
  whoosh: () => noiseHit({ dur: 0.2, vol: 0.05, f0: 350, f1: 1500, q: 1.4, type: 'bandpass', attack: 0.06 }),
  creak: () => beep(150, 120, 0.06, 'triangle', 0.015),
  // скрип открытой крышки ящика
  creakOpen: () => {
    beep(85, 65, 0.3, 'sawtooth', 0.022);
    noiseHit({ dur: 0.28, vol: 0.03, f0: 700, f1: 300, q: 4, type: 'bandpass', attack: 0.05 });
  },
  select: () => {
    beep(660, 660, 0.05, 'square', 0.04);
    setTimeout(() => beep(880, 880, 0.07, 'square', 0.04), 55);
  },
  advance: () => beep(600, 420, 0.05, 'triangle', 0.035),
  // приземление
  land: () => {
    noiseHit({ dur: 0.09, vol: 0.1, f0: 300, f1: 120, q: 0.8, type: 'lowpass' });
    thump(95, 50, 0.09, 0.12);
  },
  // монеты/покупка: звон + шелест
  coin: () => {
    beep(880, 880, 0.06, 'square', 0.05);
    setTimeout(() => beep(1318, 1318, 0.1, 'square', 0.05), 65);
    noiseHit({ dur: 0.12, vol: 0.02, f0: 5000, f1: 7000, q: 2, type: 'bandpass', delay: 0.06 });
  },
  // выстрел револьвера: резкий щелчок, тело, эхо
  shot: () => {
    noiseHit({ dur: 0.045, vol: 0.3, f0: 4000, f1: 1200, q: 0.6, type: 'highpass' });
    noiseHit({ dur: 0.16, vol: 0.18, f0: 900, f1: 180, q: 0.8, type: 'lowpass' });
    thump(160, 55, 0.14, 0.22);
    noiseHit({ dur: 0.3, vol: 0.05, f0: 500, f1: 200, q: 0.7, type: 'bandpass', attack: 0.02, delay: 0.12 });
  },
  // шаг: мягкий шорох, каждый раз чуть другой
  step: () => {
    const f = 350 + Math.random() * 250;
    noiseHit({ dur: 0.055, vol: 0.035, f0: f, f1: f * 0.5, q: 0.9, type: 'lowpass' });
  },
  // еда: хруст — три укуса
  crunch: () => {
    for (let i = 0; i < 3; i++) {
      setTimeout(() => noiseHit({
        dur: 0.06, vol: 0.09, f0: 1400 + Math.random() * 600, f1: 500, q: 1.2, type: 'bandpass'
      }), i * 110);
    }
  },
  // глоток
  gulp: () => {
    thump(330, 120, 0.14, 0.1);
    noiseHit({ dur: 0.12, vol: 0.04, f0: 800, f1: 300, q: 2, type: 'bandpass' });
  },
  // касса: «динь» + звон монет
  ding: () => {
    beep(1568, 1568, 0.35, 'sine', 0.07);
    beep(2093, 2093, 0.28, 'sine', 0.045);
    noiseHit({ dur: 0.1, vol: 0.03, f0: 6000, f1: 8000, q: 2, type: 'bandpass' });
  },
  // тревога при ограблении
  alarm: () => {
    for (let i = 0; i < 4; i++) {
      setTimeout(() => beep(i % 2 ? 950 : 720, i % 2 ? 950 : 720, 0.12, 'square', 0.06), i * 140);
    }
  },
  // стон от удара
  grunt: () => {
    beep(190, 95, 0.16, 'sawtooth', 0.09);
    noiseHit({ dur: 0.1, vol: 0.04, f0: 500, f1: 250, q: 2.4, type: 'bandpass' });
  },
  neigh: () => {
    // ржание: визг с вибрато + выдох
    beep(640, 300, 0.32, 'sawtooth', 0.05);
    setTimeout(() => beep(520, 210, 0.28, 'sawtooth', 0.04), 240);
    noiseHit({ dur: 0.45, vol: 0.022, f0: 1200, f1: 500, q: 1.2, type: 'bandpass', attack: 0.08 });
  }
};

// ------------------------------------------------------------
// Общая громкость (настройки)
// ------------------------------------------------------------
let volMusic = 0.5, volSfx = 1;
try {
  const v = JSON.parse(localStorage.getItem('svinopas_vol') || 'null') as { m: number; s: number } | null;
  if (v && typeof v.m === 'number' && typeof v.s === 'number') { volMusic = v.m; volSfx = v.s; }
} catch { /* приватный режим */ }

export function getVolumes(): { m: number; s: number } { return { m: volMusic, s: volSfx }; }

export function setVolumes(m: number, s: number): void {
  volMusic = m; volSfx = s;
  try { localStorage.setItem('svinopas_vol', JSON.stringify({ m, s })); } catch { /* приватный режим */ }
  if (curMusic && curName) curMusic.volume = MUSIC[curName].vol * volMusic;
  if (cricketsA) cricketsA.volume = 0.16 * volSfx;
  if (crowdA) crowdA.volume = 0.14 * volSfx;
}

// ============================================================
// СКАЧАННЫЕ ЗВУКИ (OpenGameArt, CC0) — через HTMLAudio,
// потому что fetch() недоступен для file:// в Electron
// ============================================================

function playOnce(url: string, vol = 0.7): void {
  try {
    const a = new Audio(url);
    a.volume = Math.min(1, vol * volSfx);
    a.play().catch(() => { /* нет жеста пользователя — промолчим */ });
  } catch { /* нет поддержки */ }
}

export const catSfx = {
  meow: () => playOnce(Math.random() < 0.5 ? meow1Url : meow2Url, 0.75),
  mewFood: () => playOnce(mewfoodUrl, 0.7),
  softMew: () => playOnce(softmewUrl, 0.7),
  kitten: () => playOnce(kittenUrl, 0.7),
  feed: () => {
    const r = Math.random();
    if (r < 0.35) playOnce(mewfoodUrl, 0.75);
    else if (r < 0.6) playOnce(softmewUrl, 0.75);
    else if (r < 0.8) playOnce(kittenUrl, 0.75);
    else playOnce(meow1Url, 0.75);
  }
};

export function playPurr(): void { playOnce(purrUrl, 0.6); }
export function playBirdChirp(): void { playOnce(birdUrl, 0.25); }

// ============================================================
// МУЗЫКА: свободные треки, свой для каждой сцены
// ============================================================

type MusicName = 'town' | 'night' | 'market' | 'chase' | 'feast';
const MUSIC: Record<MusicName, { url: string; vol: number }> = {
  town: { url: musicTownUrl, vol: 0.5 },     // TOWN 2 (CC0)
  night: { url: musicNightUrl, vol: 0.45 },  // yoiyami core theme (CC0)
  market: { url: musicMarketUrl, vol: 0.5 }, // Market theme 1 (CC0)
  chase: { url: musicChaseUrl, vol: 0.5 },   // It's Time To Run (CC-BY, Alexandr Zhelanov)
  feast: { url: musicFeastUrl, vol: 0.5 }    // King's Feast (CC0)
};

let curMusic: HTMLAudioElement | null = null;
let curName: MusicName | null = null;

export function setMusic(name: MusicName): void {
  if (name === curName) return;
  if (curMusic) { try { curMusic.pause(); } catch { /* ок */ } }
  curName = name;
  const spec = MUSIC[name];
  try {
    const a = new Audio(spec.url);
    a.loop = true;
    a.volume = spec.vol * volMusic;
    curMusic = a;
    a.play().catch(() => { /* запустится после первого жеста */ });
  } catch { curMusic = null; }
}

export function stopMusic(): void {
  if (curMusic) { try { curMusic.pause(); } catch { /* ок */ } }
  curMusic = null; curName = null;
}

// ============================================================
// ЭМБИЕНТ: сверчки (ночь), гул толпы (рынок), птицы (день)
// ============================================================

let cricketsA: HTMLAudioElement | null = null;
let crowdA: HTMLAudioElement | null = null;
let birdT = 3;

function loopA(cur: HTMLAudioElement | null, url: string, vol: number, on: boolean): HTMLAudioElement | null {
  if (on) {
    if (cur) { cur.volume = vol; return cur; }
    try {
      const a = new Audio(url);
      a.loop = true; a.volume = vol;
      a.play().catch(() => { /* после жеста */ });
      return a;
    } catch { return null; }
  }
  if (cur) { try { cur.pause(); } catch { /* ок */ } }
  return null;
}

export type Ambience = 'day' | 'night' | 'market' | null;

export function updateAmbience(dt: number, kind: Ambience): void {
  cricketsA = loopA(cricketsA, cricketsUrl, 0.16 * volSfx, kind === 'night' || kind === 'market');
  crowdA = loopA(crowdA, crowdUrl, 0.14 * volSfx, kind === 'market');
  if (kind === 'day') {
    birdT -= dt;
    if (birdT <= 0) { playBirdChirp(); birdT = 4 + Math.random() * 7; }
  }
}

/** «Болталка» в стиле Super Bear Adventure: блип на буквы, свой тон у каждого героя. */
export function voiceBlip(who: string | undefined): void {
  const w = (who || '').toUpperCase();
  let f = 460;
  if (w.indexOf('МАТЬ') >= 0) f = 720;
  else if (w.indexOf('КУПЕЦ') >= 0) f = 300;
  else if (w.indexOf('АТАМАН') >= 0) f = 250;
  else if (w.indexOf('КАНАЛЬЯ') >= 0 || w.indexOf('ФИТИЛЬ') >= 0 || w.indexOf('ОХРАНА') >= 0) f = 390;
  else if (w.indexOf('ПЕРЕСВЕТ') >= 0) f = 540;
  const j = 0.88 + Math.random() * 0.28;
  beep(f * j, f * j * 0.72, 0.05, 'square', 0.03);
}

// ============================================================
// САУНДТРЕК: своя тема для каждой сцены
// ============================================================
export type SongName = 'sunny' | 'city' | 'market' | 'tense' | 'escape';

const N = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface Song { iv: number; wave: OscillatorType; mvol: number; mel: number[]; bass: number[]; }

const SONGS: Record<SongName, Song> = {
  sunny: { iv: 0.23, wave: 'square', mvol: 0.02,
    mel:  [72, 0, 76, 0, 79, 0, 76, 0, 81, 79, 76, 0, 72, 0, 0, 0, 74, 0, 77, 0, 81, 0, 79, 0, 76, 74, 72, 0, 67, 0, 0, 0],
    bass: [48, 0, 55, 0, 45, 0, 52, 0, 50, 0, 57, 0, 43, 0, 55, 0] },
  city: { iv: 0.3, wave: 'triangle', mvol: 0.022,
    mel:  [69, 0, 0, 0, 72, 0, 71, 0, 69, 0, 0, 0, 64, 0, 0, 0, 67, 0, 0, 0, 72, 0, 74, 0, 71, 0, 69, 0, 0, 0, 0, 0],
    bass: [45, 0, 0, 0, 52, 0, 0, 0, 41, 0, 0, 0, 48, 0, 0, 0] },
  market: { iv: 0.2, wave: 'square', mvol: 0.018,
    mel:  [65, 69, 72, 0, 74, 72, 69, 0, 70, 0, 74, 0, 77, 0, 74, 0, 65, 69, 72, 0, 74, 72, 69, 0, 70, 74, 77, 0, 72, 0, 0, 0],
    bass: [41, 0, 48, 0, 46, 0, 53, 0, 41, 0, 48, 0, 43, 0, 50, 0] },
  tense: { iv: 0.17, wave: 'square', mvol: 0.018,
    mel:  [74, 0, 74, 0, 77, 0, 74, 0, 73, 0, 74, 0, 0, 0, 74, 0, 74, 0, 74, 0, 80, 0, 77, 0, 73, 0, 74, 0, 0, 0, 0, 0],
    bass: [38, 38, 0, 38, 45, 0, 38, 0, 36, 36, 0, 36, 43, 0, 36, 0] },
  escape: { iv: 0.21, wave: 'triangle', mvol: 0.022,
    mel:  [69, 0, 72, 0, 76, 0, 72, 0, 74, 0, 72, 0, 69, 0, 0, 0, 67, 0, 71, 0, 74, 0, 71, 0, 69, 0, 67, 0, 64, 0, 0, 0],
    bass: [45, 0, 0, 52, 41, 0, 0, 48, 43, 0, 0, 50, 45, 0, 0, 52] }
};

const music = { nextT: 0, step: 0 };

export function updateMusic(song: SongName): void {
  if (!AC || AC.state !== 'running') return;
  if (AC.currentTime < music.nextT) return;
  const s0 = SONGS[song];
  music.nextT = Math.max(AC.currentTime, music.nextT) + s0.iv;
  const s = music.step++;
  const m = s0.mel[s % s0.mel.length];
  if (m) beep(N(m), N(m), s0.iv * 0.9, s0.wave, s0.mvol);
  const b = s0.bass[s % s0.bass.length];
  if (b) beep(N(b), N(b), s0.iv * 1.6, 'triangle', 0.028);
  if (s % 4 === 0) beep(110, 45, 0.1, 'sine', 0.05);
  if (s % 4 === 2) beep(3200, 2600, 0.03, 'square', 0.006);
}
