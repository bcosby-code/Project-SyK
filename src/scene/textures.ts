import * as THREE from 'three';

export interface TexturePair {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createStoneCooktopTextures(maxAnisotropy = 4): TexturePair {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const rand = seededRandom(101);

  // Base warm slate stone
  ctx.fillStyle = '#5c5852';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#888888';
  bctx.fillRect(0, 0, size, size);

  // Carved stone slabs with bevelled mortar seams
  const cols = 4;
  const rows = 4;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cellW + offset;
      const y = r * cellH;
      const shade = 78 + Math.floor(rand() * 26);
      const warm = Math.floor(rand() * 10);
      ctx.fillStyle = `rgb(${shade + warm}, ${shade + Math.floor(warm * 0.5)}, ${shade - 4})`;
      ctx.fillRect(x + 3, y + 3, cellW - 6, cellH - 6);

      // Subtle bevel edge highlight
      ctx.strokeStyle = 'rgba(220, 210, 195, 0.14)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 4, y + 4, cellW - 8, cellH - 8);

      // Mortar groove in bump map
      bctx.fillStyle = '#b4b4b4';
      bctx.fillRect(x + 3, y + 3, cellW - 6, cellH - 6);
      bctx.strokeStyle = '#303030';
      bctx.lineWidth = 5;
      bctx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2);
    }
  }

  // Fine mineral grain & arcane chisel speckle
  for (let i = 0; i < 2800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 1 + rand() * 3.5;
    const h = 1 + rand() * 3.5;
    const light = rand() > 0.5;
    ctx.fillStyle = light ? 'rgba(215, 205, 190, 0.09)' : 'rgba(25, 22, 18, 0.12)';
    ctx.fillRect(x, y, w, h);

    bctx.fillStyle = light ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
    bctx.fillRect(x, y, w, h);
  }

  // Subtle carved brass-dust rune circle near cooktop center
  ctx.strokeStyle = 'rgba(232, 190, 108, 0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.28, 0, Math.PI * 2);
  ctx.stroke();

  return {
    map: configureTexture(colorCanvas, true, 2, 1, maxAnisotropy),
    bumpMap: configureTexture(bumpCanvas, false, 2, 1, maxAnisotropy),
  };
}

export function createStoneWallTextures(maxAnisotropy = 4): TexturePair {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const rand = seededRandom(202);

  ctx.fillStyle = '#3a3531';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#282828';
  bctx.fillRect(0, 0, size, size);

  const rows = 8;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -((r % 2) * 48);
    while (x < size) {
      const blockW = 72 + Math.floor(rand() * 56);
      const base = 66 + Math.floor(rand() * 28);
      const rCol = base + 8;
      const gCol = base + 2;
      const bCol = base - 5;
      ctx.fillStyle = `rgb(${rCol}, ${gCol}, ${bCol})`;
      ctx.fillRect(x + 3, r * rowH + 3, blockW - 6, rowH - 6);

      bctx.fillStyle = `rgb(${150 + Math.floor(rand() * 50)}, ${150 + Math.floor(rand() * 50)}, ${150 + Math.floor(rand() * 50)})`;
      bctx.fillRect(x + 3, r * rowH + 3, blockW - 6, rowH - 6);

      x += blockW;
    }
  }

  for (let i = 0; i < 2400; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const s = 1 + rand() * 3;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,240,215,0.06)' : 'rgba(12,10,8,0.12)';
    ctx.fillRect(px, py, s, s);
  }

  return {
    map: configureTexture(colorCanvas, true, 3, 2, maxAnisotropy),
    bumpMap: configureTexture(bumpCanvas, false, 3, 2, maxAnisotropy),
  };
}

export function createWoodTextures(maxAnisotropy = 4): TexturePair {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const rand = seededRandom(303);

  ctx.fillStyle = '#4e331e';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, size, size);

  // Wood grain streaks
  for (let i = 0; i < 160; i++) {
    const y = (i / 160) * size;
    const h = 2 + rand() * 5;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? 'rgba(34, 20, 10, 0.25)' : 'rgba(130, 88, 52, 0.16)';
    ctx.fillRect(0, y, size, h);
    bctx.fillStyle = dark ? 'rgba(40,40,40,0.3)' : 'rgba(200,200,200,0.22)';
    bctx.fillRect(0, y, size, h);
  }

  // Plank seams
  for (let p = 1; p < 4; p++) {
    const y = (p / 4) * size;
    ctx.fillStyle = 'rgba(18, 10, 5, 0.65)';
    ctx.fillRect(0, y - 2, size, 4);
    bctx.fillStyle = '#141414';
    bctx.fillRect(0, y - 2, size, 4);
  }

  return {
    map: configureTexture(colorCanvas, true, 2, 1, maxAnisotropy),
    bumpMap: configureTexture(bumpCanvas, false, 2, 1, maxAnisotropy),
  };
}

export function createFloorTextures(maxAnisotropy = 4): TexturePair {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const rand = seededRandom(404);
  ctx.fillStyle = '#2d2926';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#303030';
  bctx.fillRect(0, 0, size, size);

  const tiles = 4;
  const tileS = size / tiles;
  for (let r = 0; r < tiles; r++) {
    for (let c = 0; c < tiles; c++) {
      const shade = 52 + Math.floor(rand() * 20);
      ctx.fillStyle = `rgb(${shade + 5}, ${shade + 1}, ${shade - 3})`;
      ctx.fillRect(c * tileS + 4, r * tileS + 4, tileS - 8, tileS - 8);
      bctx.fillStyle = '#a8a8a8';
      bctx.fillRect(c * tileS + 4, r * tileS + 4, tileS - 8, tileS - 8);
    }
  }

  return {
    map: configureTexture(colorCanvas, true, 5, 5, maxAnisotropy),
    bumpMap: configureTexture(bumpCanvas, false, 5, 5, maxAnisotropy),
  };
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createStarrySkyTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRandom(777);

  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, '#091026');
  skyGrad.addColorStop(0.6, '#182449');
  skyGrad.addColorStop(1, '#31325a');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft moon glow
  const moonGrad = ctx.createRadialGradient(340, 140, 12, 340, 140, 95);
  moonGrad.addColorStop(0, 'rgba(255, 245, 200, 0.95)');
  moonGrad.addColorStop(0.3, 'rgba(255, 232, 165, 0.35)');
  moonGrad.addColorStop(1, 'rgba(255, 232, 165, 0)');
  ctx.fillStyle = moonGrad;
  ctx.fillRect(240, 40, 200, 200);

  // Crescent moon disc
  ctx.fillStyle = '#fff5cc';
  ctx.beginPath();
  ctx.arc(340, 140, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111b3a';
  ctx.beginPath();
  ctx.arc(352, 134, 24, 0, Math.PI * 2);
  ctx.fill();

  // Twinkling stars
  for (let i = 0; i < 120; i++) {
    const sx = rand() * w;
    const sy = rand() * h * 0.85;
    const sr = 0.8 + rand() * 2.1;
    ctx.fillStyle = rand() > 0.3 ? 'rgba(255, 250, 220, 0.9)' : 'rgba(170, 225, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
