import * as THREE from 'three';

export interface CityWallTex { map: THREE.CanvasTexture; em: THREE.CanvasTexture; }
export interface TexSet {
  grass: THREE.CanvasTexture;
  dirt: THREE.CanvasTexture;
  cobble: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  straw: THREE.CanvasTexture;
  canopy: THREE.CanvasTexture;
  sign: THREE.CanvasTexture;
  cityWalls: CityWallTex[];
}

export const TEX = {} as TexSet;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, rx = 1, ry = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function noiseOn(g: CanvasRenderingContext2D, w: number, h: number, n: number, colors: string[], s = 2): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

export function buildTextures(): void {
  TEX.grass = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#7cb852'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      g.fillStyle = ['#8ac460', '#6fae48', '#94cc6c'][(Math.random() * 3) | 0];
      g.beginPath();
      g.ellipse(Math.random() * w, Math.random() * h, 14 + Math.random() * 18, 10 + Math.random() * 12, Math.random() * 3, 0, 7);
      g.fill();
    }
    noiseOn(g, w, h, 900, ['#86c05c', '#72ab4a', '#93c768', '#68a242'], 3);
  }, 30, 30);

  TEX.dirt = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#c39a67'; g.fillRect(0, 0, w, h);
    noiseOn(g, w, h, 1600, ['#b68c58', '#cfa876', '#a87e4d', '#d8b283'], 3);
    g.fillStyle = 'rgba(120,88,50,0.4)';
    g.fillRect(w * 0.2, 0, w * 0.1, h); g.fillRect(w * 0.7, 0, w * 0.1, h);
  }, 3, 60);

  TEX.cobble = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#565660'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const px = x * 32 + (y % 2) * 16 + 2, py = y * 32 + 2;
      g.fillStyle = ['#71717c', '#7d7d88', '#686873', '#82828d'][(Math.random() * 4) | 0];
      g.beginPath(); g.roundRect(px, py, 28, 28, 7); g.fill();
    }
    noiseOn(g, w, h, 700, ['rgba(0,0,0,0.15)', 'rgba(255,255,255,0.08)'], 2);
  }, 8, 44);

  TEX.wood = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#8a5a2b'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      g.fillStyle = ['#7c4e22', '#96652f', '#84552a'][(Math.random() * 3) | 0];
      g.fillRect(x, 0, 14, h);
      g.strokeStyle = 'rgba(60,36,14,0.5)'; g.strokeRect(x + 0.5, 0.5, 14, h);
    }
  }, 1, 1);

  TEX.straw = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#d3a94f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 220; i++) {
      g.strokeStyle = ['#c1963f', '#e0b95e', '#b3862f'][(Math.random() * 3) | 0];
      g.beginPath();
      const x = Math.random() * w, y = Math.random() * h;
      g.moveTo(x, y); g.lineTo(x + 6, y + 3); g.stroke();
    }
  }, 3, 2);

  TEX.canopy = canvasTex(128, 128, (g, w, h) => {
    for (let x = 0; x < 8; x++) {
      g.fillStyle = x % 2 ? '#c94f42' : '#e8dcc8';
      g.fillRect(x * 16, 0, 16, h);
    }
    noiseOn(g, w, h, 300, ['rgba(0,0,0,0.08)'], 3);
  }, 2, 1);

  TEX.cityWalls = [];
  for (let v = 0; v < 4; v++) {
    const lit: boolean[] = [];
    for (let i = 0; i < 20; i++) lit.push(Math.random() < 0.4);
    const drawBase = (g: CanvasRenderingContext2D, w: number, h: number, emissive: boolean) => {
      g.fillStyle = emissive ? '#000' : ['#8a7862', '#96826a', '#7e6e5a', '#8c7c66'][v];
      g.fillRect(0, 0, w, h);
      if (!emissive) {
        g.strokeStyle = 'rgba(0,0,0,0.25)';
        for (let y = 0; y < h; y += 22) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      }
      let i = 0;
      for (let wy = 0; wy < 5; wy++) for (let wx = 0; wx < 4; wx++) {
        const on = lit[i++];
        const x = wx * 64 + 16, y = wy * 52 + 12;
        if (emissive) {
          if (on) { g.fillStyle = '#ffd070'; g.fillRect(x, y, 32, 30); }
        } else {
          g.fillStyle = '#3a3226'; g.fillRect(x - 2, y - 2, 36, 34);
          g.fillStyle = on ? '#e8b45c' : '#241f18'; g.fillRect(x, y, 32, 30);
          g.strokeStyle = 'rgba(0,0,0,0.4)'; g.strokeRect(x, y, 32, 30);
        }
      }
    };
    TEX.cityWalls.push({
      map: canvasTex(256, 256, (g, w, h) => drawBase(g, w, h, false)),
      em: canvasTex(256, 256, (g, w, h) => drawBase(g, w, h, true))
    });
  }

  TEX.sign = canvasTex(256, 96, (g, w, h) => {
    g.fillStyle = '#4a3018'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9a86a'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#ffd97a'; g.font = 'bold 34px Georgia';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('КАБАК «ЧАЙКА»', w / 2, h / 2 + 2);
  });
}

buildTextures();
