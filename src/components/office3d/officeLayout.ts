import * as THREE from 'three';
import {
  EngineFeedData,
  Meja6NewsIntelSnapshot,
  OcoEngineSnapshot,
  TradeRecord,
} from '../../types/terminal';
import { formatRupiahPlain, formatSignedRupiah } from '../../utils/storage';

// Grand 2.5x 3D Circular Floating Trading Floor dimensions (Radius 38m, Diameter 76m)
// pctX (0..100) -> X in [-40, +40]  (width 80m)
// pctY (0..100) -> Z in [-30, +30]  (depth 60m)
export const FLOOR_WIDTH = 80;
export const FLOOR_DEPTH = 60;
export const FLOOR_SCALE = 2.5;
export const FLOOR_RADIUS = 38.0;
export const CURVED_LCD_RADIUS = 34.15;

export function pctToWorldX(pctX: number): number {
  return (pctX / 100 - 0.5) * FLOOR_WIDTH;
}

export function pctToWorldZ(pctY: number): number {
  return (pctY / 100 - 0.5) * FLOOR_DEPTH;
}

export function pctSizeToWorldW(pctW: number): number {
  return (pctW / 100) * FLOOR_WIDTH;
}

export function pctSizeToWorldD(pctH: number): number {
  return (pctH / 100) * FLOOR_DEPTH;
}

/**
 * Generates an inward-facing curved cylindrical screen arc along the front (-Z) half-circle.
 * angleDeg = 0 is due North (0, y, -R); negative is West (-X), positive is East (+X).
 * UVs run strictly 0 -> 1 from left (-X) to right (+X), so live CanvasTextures render unmirrored & razor-sharp.
 */
export function createInwardCurvedArcGeometry(
  radius: number,
  height: number,
  angleStartDeg: number,
  angleEndDeg: number,
  segments = 32,
  yCenter = 0
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const cols = segments + 1;
  const positions = new Float32Array(cols * 2 * 3);
  const normals = new Float32Array(cols * 2 * 3);
  const uvs = new Float32Array(cols * 2 * 2);
  const indices: number[] = [];

  const startRad = (angleStartDeg * Math.PI) / 180;
  const endRad = (angleEndDeg * Math.PI) / 180;
  const yBot = yCenter - height * 0.5;
  const yTop = yCenter + height * 0.5;

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const theta = startRad + (endRad - startRad) * u;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const x = radius * sinT;
    const z = -radius * cosT;
    // Inward normal pointing toward center (0, y, 0)
    const nx = -sinT;
    const nz = cosT;

    const botIdx = i * 2;
    const topIdx = botIdx + 1;

    positions[botIdx * 3] = x;
    positions[botIdx * 3 + 1] = yBot;
    positions[botIdx * 3 + 2] = z;
    normals[botIdx * 3] = nx;
    normals[botIdx * 3 + 1] = 0;
    normals[botIdx * 3 + 2] = nz;
    uvs[botIdx * 2] = u;
    uvs[botIdx * 2 + 1] = 0;

    positions[topIdx * 3] = x;
    positions[topIdx * 3 + 1] = yTop;
    positions[topIdx * 3 + 2] = z;
    normals[topIdx * 3] = nx;
    normals[topIdx * 3 + 1] = 0;
    normals[topIdx * 3 + 2] = nz;
    uvs[topIdx * 2] = u;
    uvs[topIdx * 2 + 1] = 1;

    if (i < segments) {
      const a = botIdx;
      const b = botIdx + 2;
      const c = topIdx + 2;
      const d = topIdx;
      // Winding (a, b, c) and (a, c, d) yields normal T_u x T_v = (-sinT, 0, cosT) = INWARD
      indices.push(a, b, c, a, c, d);
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Generates a solid extruded curved architectural arc (inner + outer + top + bottom + end caps)
 * along the front (-Z) arc from angleStartDeg to angleEndDeg.
 */
export function createCurvedShellArcGeometry(
  innerRadius: number,
  outerRadius: number,
  height: number,
  angleStartDeg: number,
  angleEndDeg: number,
  segments = 36,
  yBottom = 0
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const startRad = (angleStartDeg * Math.PI) / 180;
  const endRad = (angleEndDeg * Math.PI) / 180;

  // Shape lives in XY plane; after rotateX(-Math.PI/2) & translate(0, yBottom, 0):
  // shape.x -> world X, shape.y -> world -Z, extrude z -> world +Y!
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const theta = startRad + (endRad - startRad) * t;
    const sx = outerRadius * Math.sin(theta);
    const sy = outerRadius * Math.cos(theta);
    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
  }
  for (let i = segments; i >= 0; i--) {
    const t = i / segments;
    const theta = startRad + (endRad - startRad) * t;
    const sx = innerRadius * Math.sin(theta);
    const sy = innerRadius * Math.cos(theta);
    shape.lineTo(sx, sy);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, yBottom, 0);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Nocturnal Obsidian Matte-Black & Electric Navy-Blue Neon Wall Street palette */
export const SLATE_PALETTE = {
  bgSky: 0x050a16,
  fogColor: 0x060d1d,
  navyDeep: 0x09162e,
  navyMid: 0x11254a,
  navyAccent: 0x1d4ed8,
  neonNavyCore: 0x2563eb,
  neonNavyEmissive: 0x1d4ed8,
  neonNavyBright: 0x3b82f6,
  neonNavyHalo: 0x1e40af,
  lightGrey: 0xd6e0ec,
  lightGreySoft: 0xc2cfe0,
  lineNavy: 0x1e3a8a,
  lineLight: 0x93c5fd,
  floorBase: 0x090c12,
  floorMedallion: 0x0b0f17,
  floorTrim: 0x0d1b36,
  floorBoardroom: 0x0d111a,
  floorExecutive: 0x101624,
  floorPantry: 0x0c1018,
  floorPorch: 0x0b0f17,
  wallBack: 0x0e1d3b,
  wallTrim: 0x081329,
  wallLowCurb: 0x11254a,
  pillarStone: 0x1c2c47,
  pillarCap: 0x0f2040,
  deskSurface: 0xd6e0ec,
  deskBody: 0x102344,
  deskDrawer: 0xb8c7db,
  execWood: 0x152c54,
  execWoodDark: 0x0b1933,
  chairFabric: 0x13284d,
  chairFrame: 0x0a162e,
  metalChrome: 0xdce6f2,
  monitorBezel: 0x0a1324,
  monitorBack: 0x16294a,
  glassTint: 0x60a5fa,
  plantPot: 0x162b4d,
  plantSoil: 0x1f2937,
  plantLeafLight: 0x4ca657,
  plantLeafDark: 0x2f753d,
  serverBody: 0x0c1c36,
  copierWhite: 0xdbe4f0,
  copierDark: 0x182e54,
  loungeWood: 0x1b2b45,
} as const;

export type WallLcdMonitorId = 'COMMAND' | 'DESKS' | 'CHART' | 'PNL' | 'NEWS';

export interface WallMonitorLivePayload {
  engine: OcoEngineSnapshot;
  feed?: EngineFeedData;
  trades: TradeRecord[];
  killSwitchActive?: boolean;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  ocoLogCount?: number;
  ictLogCount?: number;
  exnessBalanceIdr?: number | null;
}

/** Procedural matte-doff obsidian black architectural floor tiles with crisp fine navy-slate grid lines */
export function createSlateFloorTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Deep matte obsidian black base
  ctx.fillStyle = '#080a0f';
  ctx.fillRect(0, 0, size, size);

  const tiles = 8;
  const step = size / tiles;
  for (let row = 0; row < tiles; row++) {
    for (let col = 0; col < tiles; col++) {
      const alt = (row + col) % 2 === 0;
      // Ultra-subtle matte tonal variation so surface feels tactile, never flat plastic
      ctx.fillStyle = alt ? '#0b0e15' : '#090c12';
      ctx.fillRect(col * step + 1.5, row * step + 1.5, step - 3, step - 3);

      // Hairline micro sub-grid cross inside each tile
      ctx.strokeStyle = 'rgba(30, 64, 132, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(col * step + step * 0.5, row * step + 2);
      ctx.lineTo(col * step + step * 0.5, (row + 1) * step - 2);
      ctx.moveTo(col * step + 2, row * step + step * 0.5);
      ctx.lineTo((col + 1) * step - 2, row * step + step * 0.5);
      ctx.stroke();

      // Fine slate-navy architectural grid border per tile
      ctx.strokeStyle = 'rgba(37, 86, 178, 0.30)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(col * step + 0.8, row * step + 0.8, step - 1.6, step - 1.6);
    }
  }

  // Refined major architectural grid lines every 4 tiles
  ctx.strokeStyle = 'rgba(56, 118, 232, 0.44)';
  ctx.lineWidth = 2.6;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = 'rgba(48, 104, 214, 0.38)';
  ctx.stroke();

  // Subtle navy-blue micro-node dots at major grid intersections
  ctx.fillStyle = 'rgba(59, 130, 246, 0.45)';
  const majorPts = [0, size / 2, size];
  for (const gx of majorPts) {
    for (const gy of majorPts) {
      ctx.fillRect(gx - 2.5, gy - 2.5, 5, 5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 8);
  tex.anisotropy = anisotropy;
  return tex;
}

/** Procedural elegant dark midnight-navy night sky dome with subtle metropolitan horizon glow & stars */
export function createSkyDomeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#02040a'); // Deep midnight obsidian zenith
  grad.addColorStop(0.28, '#050c1d'); // Deep midnight navy upper sky
  grad.addColorStop(0.54, '#0a1733'); // Royal midnight horizon
  grad.addColorStop(0.68, '#10244a'); // Subtle nocturnal skyline glow band
  grad.addColorStop(0.82, '#071124'); // Dark navy canyon mist below deck
  grad.addColorStop(1.0, '#02060f'); // Abyssal midnight below floating platform
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle deterministic distant stars in upper night hemisphere
  for (let i = 0; i < 95; i++) {
    const sx = ((i * 73 + 19) % 254) + 1;
    const sy = ((i * 41 + 11) % 108) + 4;
    const alpha = 0.18 + ((i * 17) % 10) * 0.045;
    const r = i % 7 === 0 ? 1.3 : 0.8;
    ctx.fillStyle = i % 5 === 0 ? `rgba(147, 197, 253, ${alpha})` : `rgba(226, 232, 240, ${alpha * 0.8})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural Wall Street Skyscraper Glass & Light-Grey Mullion Facade Texture */
export function createSkyscraperFacadeTexture(
  variant: 0 | 1 | 2,
  anisotropy: number
): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base color: alternate between Deep Navy glass towers and Crisp Light-Grey concrete/glass towers
  const isLightTower = variant === 1;
  ctx.fillStyle = isLightTower ? '#cfd9e6' : variant === 2 ? '#163059' : '#0d2040';
  ctx.fillRect(0, 0, w, h);

  const cols = 8;
  const rows = 24;
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 0; r < rows; r++) {
    // Mechanical / structural floor band every 8 floors
    if (r % 8 === 0) {
      ctx.fillStyle = isLightTower ? '#142c54' : '#c6d3e3';
      ctx.fillRect(0, r * rh, w, rh * 0.85);
      continue;
    }

    for (let c = 0; c < cols; c++) {
      const seed = Math.sin(r * 13.7 + c * 7.3 + variant * 5.1);
      const isLit = seed > 0.36;
      const isWarmLit = seed > 0.78;

      if (isLightTower) {
        ctx.fillStyle = isWarmLit
          ? '#fde68a'
          : isLit
          ? '#93c5fd'
          : '#162f59';
      } else {
        ctx.fillStyle = isWarmLit
          ? '#fcd34d'
          : isLit
          ? '#bae6fd'
          : '#1b3866';
      }

      ctx.fillRect(c * cw + 4, r * rh + 3, cw - 8, rh - 6);
    }
  }

  // Bold vertical architectural mullions & horizontal spandrel lines
  ctx.strokeStyle = isLightTower ? '#0d1f3d' : '#b7c7db';
  ctx.lineWidth = 2.5;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * cw, 0);
    ctx.lineTo(c * cw, h);
    ctx.stroke();
  }
  ctx.lineWidth = 2;
  for (let r = 0; r <= rows; r += 2) {
    ctx.beginPath();
    ctx.moveTo(0, r * rh);
    ctx.lineTo(w, r * rh);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

/** Procedural Roblox face texture with crisp eyes, eyebrows & expressive mouth */
export function createRobloxFaceTexture(
  skinHex: string,
  mood: 'NORMAL' | 'PANIC' | 'HAPPY' = 'NORMAL'
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle rosy cheeks
  ctx.fillStyle = 'rgba(235, 130, 120, 0.16)';
  ctx.beginPath();
  ctx.ellipse(66, 152, 18, 10, 0, 0, Math.PI * 2);
  ctx.ellipse(190, 152, 18, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes (classic sleek Roblox oval eyes with specular dot)
  ctx.fillStyle = '#181f2c';
  ctx.beginPath();
  ctx.ellipse(86, 114, 12, 17, 0, 0, Math.PI * 2);
  ctx.ellipse(170, 114, 12, 17, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(82, 107, 4.5, 0, Math.PI * 2);
  ctx.arc(166, 107, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = '#242b38';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  if (mood === 'PANIC') {
    ctx.beginPath();
    ctx.moveTo(64, 86);
    ctx.lineTo(106, 76);
    ctx.moveTo(192, 86);
    ctx.lineTo(150, 76);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(66, 84);
    ctx.lineTo(104, 82);
    ctx.moveTo(152, 82);
    ctx.lineTo(190, 84);
    ctx.stroke();
  }

  // Mouth
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 8;
  ctx.beginPath();
  if (mood === 'PANIC') {
    ctx.fillStyle = '#2d1a22';
    ctx.ellipse(128, 174, 16, 20, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (mood === 'HAPPY') {
    ctx.arc(128, 152, 30, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else {
    ctx.arc(128, 150, 26, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural Wall Street trading desk mini-monitor texture */
export function createDeskMonitorTexture(accentHex: string, variant: number): THREE.CanvasTexture {
  const w = 256;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0c1524';
  ctx.fillRect(0, 0, w, h);

  // Subtle grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 24; x < w; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 18);
    ctx.lineTo(x, h - 14);
    ctx.stroke();
  }
  for (let y = 26; y < h; y += 26) {
    ctx.beginPath();
    ctx.moveTo(10, y);
    ctx.lineTo(w - 10, y);
    ctx.stroke();
  }

  // Top header bar
  ctx.fillStyle = '#152238';
  ctx.fillRect(0, 0, w, 18);
  ctx.fillStyle = accentHex;
  ctx.fillRect(6, 5, 36, 8);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(50, 6, 48, 6);

  if (variant % 2 === 0) {
    // Candlesticks
    let y = 92;
    for (let i = 0; i < 16; i++) {
      const seed = Math.sin(i * 1.37 + variant * 2.1);
      const delta = seed * 18;
      const open = y;
      const close = Math.max(30, Math.min(132, y - delta));
      const up = close <= open;
      const x = 16 + i * 14;
      ctx.strokeStyle = up ? '#34d399' : '#fb7185';
      ctx.fillStyle = up ? '#34d399' : '#fb7185';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 3, Math.min(open, close) - 7);
      ctx.lineTo(x + 3, Math.max(open, close) + 7);
      ctx.stroke();
      ctx.fillRect(x, Math.min(open, close), 7, Math.max(4, Math.abs(close - open)));
      y = close;
    }
  } else {
    // Orderbook / ADX Matrix bars
    for (let r = 0; r < 8; r++) {
      const ry = 26 + r * 15;
      const barW = 40 + ((r * 37 + variant * 19) % 140);
      ctx.fillStyle = r < 4 ? 'rgba(52, 211, 153, 0.72)' : 'rgba(251, 113, 133, 0.72)';
      ctx.fillRect(14, ry, barW, 8);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(w - 46, ry + 1, 32, 6);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** LCD 1 (Far-Left Bay): Engine Control, Kill Switch & Dual CCTV Command Panel */
export function drawWallMonitorFarLeftCommand(
  canvas: HTMLCanvasElement,
  payload: WallMonitorLivePayload
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const { engine, killSwitchActive, ocoLogCount = 0, ictLogCount = 0, exnessBalanceIdr } = payload;

  ctx.fillStyle = '#08101d';
  ctx.fillRect(0, 0, w, h);

  // Header strip
  ctx.fillStyle = '#132036';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 19px monospace';
  ctx.fillText('KONTROL ENGINE & KILL', 16, 30);

  // START / STOP ENGINE status block
  const isRunning = Boolean(engine.isRunning);
  const isWeekend = Boolean(engine.isWeekendWita);
  ctx.fillStyle = isWeekend ? '#3f1d28' : isRunning ? '#065f46' : '#1e293b';
  ctx.fillRect(16, 60, w - 32, 76);
  ctx.strokeStyle = isWeekend ? '#f43f5e' : isRunning ? '#34d399' : '#64748b';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(16, 60, w - 32, 76);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('STATUS ROBOT OCO & ICT', 28, 84);
  ctx.fillStyle = isWeekend ? '#fda4af' : isRunning ? '#6ee7b7' : '#fbbf24';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(isWeekend ? 'MARKET CLOSED' : isRunning ? '▶ ENGINE AKTIF' : '■ STANDBY / OFF', 28, 120);

  // KILL SWITCH status block
  ctx.fillStyle = killSwitchActive ? '#881337' : '#181826';
  ctx.fillRect(16, 150, w - 32, 68);
  ctx.strokeStyle = killSwitchActive ? '#fb7185' : '#e11d48';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(16, 150, w - 32, 68);

  ctx.fillStyle = '#fda4af';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('EMERGENCY KILL SWITCH', 28, 173);
  ctx.fillStyle = killSwitchActive ? '#ffffff' : '#fecdd3';
  ctx.font = 'bold 25px monospace';
  ctx.fillText(killSwitchActive ? '⚠ KILL AKTIF' : '🛡 SIAGA (NORMAL)', 28, 205);

  // Dual CCTV counters
  const halfW = (w - 42) / 2;
  ctx.fillStyle = '#0f1b2e';
  ctx.fillRect(16, 234, halfW, 66);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(16, 234, halfW, 66);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('CCTV TIM OCO', 26, 258);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(`${ocoLogCount} LOG`, 26, 288);

  ctx.fillStyle = '#0f1b2e';
  ctx.fillRect(26 + halfW, 234, halfW, 66);
  ctx.strokeStyle = '#22d3ee';
  ctx.strokeRect(26 + halfW, 234, halfW, 66);
  ctx.fillStyle = '#67e8f9';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('CCTV TIM ICT', 36 + halfW, 258);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(`${ictLogCount} LOG`, 36 + halfW, 288);

  // Balance & Session quick readout
  ctx.fillStyle = '#0d1829';
  ctx.fillRect(16, 314, w - 32, 78);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px monospace';
  ctx.fillText(`SESI: ${(engine.activeSession || 'ASIA').toUpperCase()}`, 26, 338);
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(
    typeof exnessBalanceIdr === 'number' ? formatRupiahPlain(exnessBalanceIdr) : 'EXNESS STANDBY',
    26,
    372
  );

  // Footer hint
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('KLIK UNTUK KONTROL ENGINE ↗', 16, h - 16);
}

/** LCD 2 (Mid-Left Bay): Tim OCO Meja 1–7, Bias 6-TF & Ring Squad Summary */
export function drawWallMonitorLeftTrend(
  canvas: HTMLCanvasElement,
  payload: WallMonitorLivePayload
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const { engine, feed } = payload;

  const liveBid = feed?.bid ?? engine.bid;
  const liveAsk = feed?.ask ?? engine.ask;
  const liveSpot = feed?.xauusd ?? (liveBid + liveAsk) / 2;
  const bias = engine.effectiveBias ?? engine.dmsBias ?? 'HOLD';
  const ringBias = engine.ringSquad?.bias ?? feed?.ringSquad?.bias ?? 'NEUTRAL';

  ctx.fillStyle = '#0a1220';
  ctx.fillRect(0, 0, w, h);

  // Header strip
  ctx.fillStyle = '#132036';
  ctx.fillRect(0, 0, w, 44);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 19px monospace';
  ctx.fillText('MEJA OCO 1–7 & BIAS 6-TF', 16, 29);

  // Active Bias + Ring Squad inherited bias
  const biasBg = bias === 'BULLISH' ? '#065f46' : bias === 'BEARISH' ? '#881337' : '#334155';
  const biasFg = bias === 'BULLISH' ? '#6ee7b7' : bias === 'BEARISH' ? '#fda4af' : '#fcd34d';
  ctx.fillStyle = biasBg;
  ctx.fillRect(16, 56, w - 32, 46);
  ctx.fillStyle = biasFg;
  ctx.font = 'bold 23px monospace';
  ctx.fillText(`OCO: ${bias}`, 26, 87);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(`ICT: ${ringBias}`, w - 150, 86);

  // Spot & OCO summary
  const limDist = engine.limitLegDistanceUsd ?? engine.sellStopDistanceUsd;
  const stpDist = engine.stopLegDistanceUsd ?? engine.buyStopDistanceUsd;
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(`$${liveSpot.toFixed(2)}`, 16, 132);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 15px monospace';
  ctx.fillText(
    `MEJA AKTIF #${engine.activeDesk || 7} · OCO $${limDist.toFixed(1)}/$${stpDist.toFixed(1)}`,
    16,
    158
  );
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(
    `PENDING: ${engine.pendingOrders.length} · POSISI: ${engine.openPositions.length}`,
    16,
    182
  );

  // 6-TF rows
  const steps = engine.topDown?.timeframes ?? [];
  const startY = 218;
  ctx.font = 'bold 16px monospace';
  if (steps.length > 0) {
    steps.slice(0, 6).forEach((s, idx) => {
      const y = startY + idx * 32;
      ctx.fillStyle = idx % 2 === 0 ? '#0f1b2e' : '#0c1626';
      ctx.fillRect(16, y - 19, w - 32, 26);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(s.tf.padEnd(4, ' '), 24, y);
      ctx.fillStyle =
        s.dmsBias === 'BULLISH' ? '#34d399' : s.dmsBias === 'BEARISH' ? '#fb7185' : '#fbbf24';
      ctx.fillText(s.dmsBias.slice(0, 4), 88, y);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`ADX ${s.adx.toFixed(1)}`, 170, y);
    });
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`H4 ADX: ${engine.adx14.toFixed(1)}`, 24, startY);
    ctx.fillText(`+DI ${engine.plusDi14.toFixed(1)} / -DI ${engine.minusDi14.toFixed(1)}`, 24, startY + 32);
    ctx.fillText(`SESI: ${engine.activeSession || 'Asia'}`, 24, startY + 64);
  }

  // Footer hint
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('KLIK UNTUK MEJA OCO 1–7 ↗', 16, h - 16);
}

export function drawWallMonitorCenterChart(
  canvas: HTMLCanvasElement,
  payload: WallMonitorLivePayload
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const { engine, feed } = payload;

  const liveBid = feed?.bid ?? engine.bid;
  const liveAsk = feed?.ask ?? engine.ask;
  const liveSpot = feed?.xauusd ?? (liveBid + liveAsk) / 2;
  const chg = feed?.xauusdChange ?? 0;

  ctx.fillStyle = '#09111e';
  ctx.fillRect(0, 0, w, h);

  // Header
  ctx.fillStyle = '#121f35';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('OANDA:XAUUSD · M15 LIVE MARKET STRUCTURE', 18, 30);
  ctx.fillStyle = chg >= 0 ? '#34d399' : '#fb7185';
  ctx.fillText(`$${liveSpot.toFixed(2)} (${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%)`, w - 280, 30);

  // Chart grid
  const padL = 24;
  const padR = 92;
  const padT = 64;
  const padB = 42;
  const cw = w - padL - padR;
  const ch = h - padT - padB;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const gy = padT + (ch / 4) * i;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(w - padR, gy);
    ctx.stroke();
  }
  for (let i = 0; i <= 8; i++) {
    const gx = padL + (cw / 8) * i;
    ctx.beginPath();
    ctx.moveTo(gx, padT);
    ctx.lineTo(gx, h - padB);
    ctx.stroke();
  }

  // Deterministic live-anchored candlesticks shaped by liveSpot + bias
  const biasSign =
    engine.effectiveBias === 'BULLISH' ? 1 : engine.effectiveBias === 'BEARISH' ? -1 : 0.15;
  const count = 34;
  const candles: Array<{ o: number; c: number; hi: number; lo: number }> = [];
  let price = liveSpot - biasSign * 8.5;
  const seedBase = Math.floor(liveSpot * 2);
  for (let i = 0; i < count; i++) {
    const wave =
      Math.sin((i + seedBase * 0.1) * 0.62) * 1.45 +
      Math.cos((i + seedBase * 0.07) * 1.15) * 0.9 +
      biasSign * 0.28;
    const o = price;
    const c = i === count - 1 ? liveSpot : price + wave;
    const hi = Math.max(o, c) + 0.55 + Math.abs(Math.sin(i * 2.1)) * 0.85;
    const lo = Math.min(o, c) - 0.55 - Math.abs(Math.cos(i * 1.7)) * 0.85;
    candles.push({ o, c, hi, lo });
    price = c;
  }

  const minP = Math.min(...candles.map((c) => c.lo)) - 0.8;
  const maxP = Math.max(...candles.map((c) => c.hi)) + 0.8;
  const span = Math.max(0.5, maxP - minP);
  const toY = (p: number) => padT + ch - ((p - minP) / span) * ch;

  // Trend line glow
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  candles.forEach((c, idx) => {
    const cx = padL + ((idx + 0.5) / count) * cw;
    const cy = toY((c.o + c.c) / 2);
    if (idx === 0) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  });
  ctx.stroke();

  // Draw candles
  const candleSlot = cw / count;
  const bodyW = Math.max(5, candleSlot * 0.58);
  candles.forEach((c, idx) => {
    const cx = padL + (idx + 0.5) * candleSlot;
    const up = c.c >= c.o;
    const col = up ? '#22c55e' : '#ef4444';
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, toY(c.hi));
    ctx.lineTo(cx, toY(c.lo));
    ctx.stroke();

    const y1 = toY(c.o);
    const y2 = toY(c.c);
    ctx.fillRect(cx - bodyW / 2, Math.min(y1, y2), bodyW, Math.max(3, Math.abs(y2 - y1)));
  });

  // Live spot horizontal line + price tag
  const spotY = toY(liveSpot);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(padL, spotY);
  ctx.lineTo(w - padR, spotY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(w - padR + 4, spotY - 13, padR - 10, 26);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(liveSpot.toFixed(1), w - padR + 10, spotY + 5);

  // Price axis labels
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px monospace';
  for (let i = 0; i <= 4; i++) {
    const pVal = maxP - (span / 4) * i;
    const gy = padT + (ch / 4) * i;
    ctx.fillText(pVal.toFixed(1), w - padR + 8, gy + 5);
  }

  // Footer
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('KLIK UNTUK BUKA TRADINGVIEW FULLSCREEN ↗', 18, h - 14);
}

export function drawWallMonitorRightPnl(
  canvas: HTMLCanvasElement,
  payload: WallMonitorLivePayload
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const { engine, feed, trades } = payload;

  const usdIdr = feed?.usdIdr ?? 16500;
  const closedTrades = trades.filter(
    (t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE'
  );
  const wins = closedTrades.filter((t) => t.status === 'WIN').length;
  const losses = closedTrades.filter((t) => t.status === 'LOSS').length;
  const decided = wins + losses;
  const winRate = decided > 0 ? Math.round((wins / decided) * 100) : 0;
  const realizedIdr = closedTrades.reduce((s, t) => s + (Number(t.pnlIdr) || 0), 0);
  const rawFloat = engine.openPositions.reduce(
    (s, p) => s + (Number(p.profit ?? p.profitUsd ?? 0) || 0),
    0
  );
  const accCurr = (engine.lotAudit?.rawExnessCurrency || 'IDR').toUpperCase();
  const floatingIdr =
    accCurr === 'USD'
      ? Math.round(rawFloat * usdIdr)
      : accCurr === 'USC' || accCurr === 'CENT'
      ? Math.round((rawFloat / 100) * usdIdr)
      : Math.round(rawFloat);

  ctx.fillStyle = '#0a1220';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#132036';
  ctx.fillRect(0, 0, w, 44);
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('PNL & EQUITY CURVE', 16, 29);

  // Realized PnL
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('REALIZED PNL', 16, 74);
  ctx.fillStyle = realizedIdr >= 0 ? '#34d399' : '#fb7185';
  ctx.font = 'bold 30px monospace';
  ctx.fillText(formatSignedRupiah(realizedIdr), 16, 108);

  // Floating + WR
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 15px monospace';
  ctx.fillText(`FLOATING (${engine.openPositions.length} POS)`, 16, 142);
  ctx.fillStyle = floatingIdr >= 0 ? '#38bdf8' : '#fb7185';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(formatSignedRupiah(floatingIdr), 16, 170);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(`WIN RATE: ${winRate}% (${wins}W / ${losses}L)`, 16, 206);

  // Equity curve mini graph
  const gx = 16;
  const gy = 224;
  const gw = w - 32;
  const gh = h - gy - 44;
  ctx.fillStyle = '#0e1a2d';
  ctx.fillRect(gx, gy, gw, gh);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.strokeRect(gx, gy, gw, gh);

  const pts: number[] = [engine.baseBalanceIdr || 0];
  let acc = engine.baseBalanceIdr || 0;
  for (const t of closedTrades) {
    acc += Number(t.pnlIdr) || 0;
    pts.push(acc);
  }
  if (engine.openPositions.length > 0) pts.push(acc + floatingIdr);
  if (pts.length === 1) pts.push(acc);

  const minE = Math.min(...pts);
  const maxE = Math.max(...pts);
  const sp = Math.max(1, maxE - minE);

  ctx.strokeStyle = realizedIdr >= 0 ? '#34d399' : '#fb7185';
  ctx.lineWidth = 4;
  ctx.beginPath();
  pts.forEach((v, i) => {
    const px = gx + 10 + (i / Math.max(1, pts.length - 1)) * (gw - 20);
    const py = gy + gh - 12 - ((v - minE) / sp) * (gh - 24);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('KLIK UNTUK PNL · JURNAL · KAS ↗', 16, h - 16);
}

/** LCD 5 (Far-Right Bay): ForexFactory News Tape & Volatility Guard */
export function drawWallMonitorFarRightNews(
  canvas: HTMLCanvasElement,
  payload: WallMonitorLivePayload
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const { engine, newsIntel } = payload;

  ctx.fillStyle = '#08101d';
  ctx.fillRect(0, 0, w, h);

  // Header strip
  ctx.fillStyle = '#132036';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 19px monospace';
  ctx.fillText('NEWS TAPE & VOLATILITAS', 16, 30);

  // ATR & Volatility Guard summary box
  const atrM15 = engine.atrVolatilitySynergy?.atrM15 ?? 0;
  const regime = engine.atrVolatilitySynergy?.volatilityRegime ?? 'NORMAL_HEALTHY';
  const regimeLabel = engine.atrVolatilitySynergy?.volatilityRegimeLabel ?? regime;
  const guardTone =
    regime === 'EXTREME_SPIKE'
      ? '#fb7185'
      : regime === 'EXPANDING_TREND' || regime === 'DEAD_CALM'
        ? '#fbbf24'
        : '#34d399';

  ctx.fillStyle = '#0f1b2e';
  ctx.fillRect(16, 58, w - 32, 64);
  ctx.strokeStyle = guardTone;
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 58, w - 32, 64);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(`GUARD VOLATILITAS · ${(engine.activeSession || 'ASIA').toUpperCase()}`, 26, 80);
  ctx.fillStyle = guardTone;
  ctx.font = 'bold 21px monospace';
  ctx.fillText(`ATR M15 $${atrM15.toFixed(2)} · ${regimeLabel}`, 26, 108);

  // ForexFactory events
  const events = newsIntel?.events ?? engine.newsIntel?.events ?? [];
  const upcoming = events.filter((e) => e.status !== 'RELEASED');
  const shown = (upcoming.length > 0 ? upcoming : events).slice(0, 5);

  let y = 152;
  ctx.font = 'bold 15px monospace';
  if (shown.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Tidak ada jadwal USD High-Impact', 18, y + 12);
    ctx.fillText('terdekat · Kondisi kalender tenang.', 18, y + 36);
  } else {
    shown.forEach((ev, idx) => {
      const rowY = y + idx * 46;
      ctx.fillStyle = idx % 2 === 0 ? '#0e192b' : '#0b1525';
      ctx.fillRect(16, rowY - 18, w - 32, 40);

      const impactCol =
        ev.impact === 'High' ? '#fb7185' : ev.impact === 'Medium' ? '#fbbf24' : '#94a3b8';
      ctx.fillStyle = impactCol;
      ctx.fillRect(16, rowY - 18, 5, 40);

      const mins = ev.minutesUntilRelease;
      const cd =
        ev.status === 'RELEASED' || mins < -1
          ? 'RILIS'
          : mins <= 1
            ? 'LIVE'
            : mins < 60
              ? `T-${Math.round(mins)}m`
              : `T-${Math.floor(mins / 60)}j`;
      ctx.fillStyle = impactCol;
      ctx.font = 'bold 14px monospace';
      ctx.fillText(cd, 28, rowY);

      ctx.fillStyle = '#f1f5f9';
      ctx.font = 'bold 14px monospace';
      const title = String(ev.title || 'USD Event');
      ctx.fillText(title.length > 26 ? `${title.slice(0, 25)}…` : title, 94, rowY);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px monospace';
      ctx.fillText(`${ev.currency || 'USD'} · ${ev.impact || 'INFO'}`, 94, rowY + 16);
    });
  }

  // Footer hint
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('KLIK UNTUK NEWS TAPE ↗', 16, h - 16);
}

/** Procedural 360° Scrolling Wall Street LED Ticker Ring Canvas (2048x128) */
export function drawTickerRingCanvas(
  canvas: HTMLCanvasElement,
  payload: WallMonitorLivePayload
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const { engine, feed } = payload;

  const bid = feed?.bid ?? engine.bid;
  const ask = feed?.ask ?? engine.ask;
  const spot = feed?.xauusd ?? (bid + ask) / 2;
  const spread = Math.max(0, ask - bid);
  const chg = feed?.xauusdChange ?? 0;
  const bias = engine.effectiveBias ?? engine.dmsBias ?? 'HOLD';
  const adx = engine.adx14 ?? 0;
  const session = (engine.activeSession || 'GLOBAL').toUpperCase();
  const statusStr = engine.isRunning ? 'ENGINE LIVE' : 'STANDBY';
  const posCount = engine.openPositions.length;
  const pendCount = engine.pendingOrders.length;

  // Deep NYSE LED black-navy backing
  ctx.fillStyle = '#060c17';
  ctx.fillRect(0, 0, w, h);

  // Top & bottom subtle LED scanline rail
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, 0, w, 6);
  ctx.fillRect(0, h - 6, w, 6);

  // Subtle LED matrix grid lines
  ctx.fillStyle = 'rgba(148, 163, 184, 0.06)';
  for (let y = 12; y < h - 10; y += 8) {
    ctx.fillRect(0, y, w, 2);
  }

  interface TickerSegment {
    label: string;
    value: string;
    color: string;
  }

  const segments: TickerSegment[] = [
    {
      label: 'XAUUSD',
      value: `$${spot.toFixed(2)} ${chg >= 0 ? '▲' : '▼'}${Math.abs(chg).toFixed(2)}%`,
      color: chg >= 0 ? '#34d399' : '#fb7185',
    },
    {
      label: 'BID/ASK',
      value: `${bid.toFixed(2)} / ${ask.toFixed(2)} (SP ${spread.toFixed(2)})`,
      color: '#38bdf8',
    },
    {
      label: '6-TF BIAS',
      value: `${bias} · ADX ${adx.toFixed(1)}`,
      color: bias === 'BULLISH' ? '#34d399' : bias === 'BEARISH' ? '#fb7185' : '#fbbf24',
    },
    {
      label: 'FLOOR',
      value: `${statusStr} · ${posCount} OPEN · ${pendCount} OCO`,
      color: engine.isRunning ? '#a7f3d0' : '#cbd5e1',
    },
    {
      label: 'SESI',
      value: `${session} · LOT ${engine.lotSize.toFixed(2)}`,
      color: '#fcd34d',
    },
  ];

  // Repeat twice seamlessly across 2048px width so 360° wrap has zero gap
  ctx.textBaseline = 'middle';
  const cy = h / 2 + 2;
  let cursorX = 22;

  for (let pass = 0; pass < 2; pass++) {
    for (const seg of segments) {
      // Tag chip
      ctx.font = 'bold 24px monospace';
      const labelW = ctx.measureText(seg.label).width + 18;
      ctx.fillStyle = '#15253d';
      ctx.fillRect(cursorX, cy - 22, labelW, 44);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.strokeRect(cursorX, cy - 22, labelW, 44);

      ctx.fillStyle = '#94a3b8';
      ctx.fillText(seg.label, cursorX + 9, cy);
      cursorX += labelW + 14;

      ctx.font = 'bold 34px monospace';
      ctx.fillStyle = seg.color;
      ctx.fillText(seg.value, cursorX, cy);
      cursorX += ctx.measureText(seg.value).width + 26;

      // Amber diamond separator
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(cursorX, cy - 5, 10, 10);
      cursorX += 32;
      if (cursorX > w - 40) break;
    }
    if (cursorX > w - 40) break;
  }
}

/** Procedural 4-Zone World Exchange Clock Board (NY · LONDON · TOKYO · WITA) */
export function drawWorldClockBoardCanvas(
  canvas: HTMLCanvasElement,
  activeSessionLabel = ''
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;

  ctx.fillStyle = '#09111f';
  ctx.fillRect(0, 0, w, h);

  // Metallic gold/sky top & bottom accent border
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, w, 34);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, 0, w, 4);
  ctx.fillRect(0, h - 4, w, 4);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('WALL STREET GLOBAL EXCHANGE CLOCKS · NYSE · LSE · TSE · WITA FLOOR', w / 2, 23);

  const now = new Date();
  const fmtZone = (tz: string) => {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).formatToParts(now);
      const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
      const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
      const ss = parts.find((p) => p.type === 'second')?.value ?? '00';
      return { text: `${hh}:${mm}:${ss}`, hour: Number(hh) };
    } catch {
      return { text: '--:--:--', hour: 0 };
    }
  };

  const zones = [
    { city: 'NEW YORK', code: 'NYSE · EST', tz: 'America/New_York', openStart: 8, openEnd: 17 },
    { city: 'LONDON', code: 'LSE · GMT', tz: 'Europe/London', openStart: 8, openEnd: 17 },
    { city: 'TOKYO', code: 'TSE · JST', tz: 'Asia/Tokyo', openStart: 9, openEnd: 15 },
    { city: 'WITA', code: 'LOCAL · FLOOR', tz: 'Asia/Makassar', openStart: 0, openEnd: 24 },
  ];

  const colW = w / 4;
  zones.forEach((z, idx) => {
    const cx = idx * colW + colW / 2;
    const t = fmtZone(z.tz);
    const isOpen =
      z.city === 'WITA'
        ? true
        : t.hour >= z.openStart && t.hour < z.openEnd;
    const isHighlight =
      (z.city === 'NEW YORK' && /NY|NEW YORK|US/i.test(activeSessionLabel)) ||
      (z.city === 'LONDON' && /LON|EU/i.test(activeSessionLabel)) ||
      (z.city === 'TOKYO' && /ASIA|TOKYO/i.test(activeSessionLabel)) ||
      z.city === 'WITA';

    // Card box
    const bx = idx * colW + 10;
    const by = 44;
    const bw = colW - 20;
    const bh = h - 56;
    ctx.fillStyle = isHighlight ? '#11223a' : '#0d1728';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = isHighlight ? '#38bdf8' : '#263449';
    ctx.lineWidth = isHighlight ? 3 : 2;
    ctx.strokeRect(bx, by, bw, bh);

    // City header
    ctx.fillStyle = isHighlight ? '#fbbf24' : '#cbd5e1';
    ctx.font = 'bold 21px monospace';
    ctx.fillText(z.city, cx, by + 28);

    // Sub label
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(z.code, cx, by + 48);

    // Digital Time
    ctx.fillStyle = isOpen ? '#34d399' : '#e2e8f0';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(t.text, cx, by + 92);

    // Open/Closed Pill
    const statusText = z.city === 'WITA' ? 'FLOOR ACTIVE' : isOpen ? 'SESSION OPEN' : 'AFTER HOURS';
    ctx.fillStyle = isOpen ? '#064e3b' : '#1e293b';
    ctx.fillRect(cx - 72, by + 110, 144, 24);
    ctx.fillStyle = isOpen ? '#6ee7b7' : '#94a3b8';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(statusText, cx, by + 127);
  });
  ctx.textAlign = 'left';
}

/** Procedural Side Data Matrix Video Wall Texture (Left = Liquidity/Macro, Right = Orderflow/Risk) */
export function createSideVideoWallTexture(
  side: 'LEFT' | 'RIGHT',
  anisotropy: number
): THREE.CanvasTexture {
  const w = 512;
  const h = 440;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#08101d';
  ctx.fillRect(0, 0, w, h);

  // Header
  ctx.fillStyle = '#132238';
  ctx.fillRect(0, 0, w, 40);
  ctx.fillStyle = side === 'LEFT' ? '#fbbf24' : '#38bdf8';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(
    side === 'LEFT' ? 'MACRO LIQUIDITY · DXY / US10Y / GOLD' : 'INSTITUTIONAL ORDERFLOW · 7-DESK MATRIX',
    14,
    26
  );

  // 2x2 internal multi-screen bevel tiles
  const panels = [
    { x: 12, y: 52, pw: 238, ph: 178 },
    { x: 262, y: 52, pw: 238, ph: 178 },
    { x: 12, y: 242, pw: 238, ph: 184 },
    { x: 262, y: 242, pw: 238, ph: 184 },
  ];

  const titles =
    side === 'LEFT'
      ? ['DXY INDEX', 'US10Y YIELD', 'GOLD DEPTH L2', 'VOLATILITY ATR']
      : ['BID/ASK IMBALANCE', 'DESK LATENCY MS', 'SESSION FLOW', 'NEWS RISK RADAR'];

  panels.forEach((p, idx) => {
    ctx.fillStyle = '#0d192b';
    ctx.fillRect(p.x, p.y, p.pw, p.ph);
    ctx.strokeStyle = '#1e324d';
    ctx.lineWidth = 2;
    ctx.strokeRect(p.x, p.y, p.pw, p.ph);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(titles[idx], p.x + 10, p.y + 20);

    if (idx % 2 === 0) {
      // Sparkline wave + area
      ctx.strokeStyle = idx === 0 ? '#34d399' : '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i <= 18; i++) {
        const px = p.x + 12 + (i / 18) * (p.pw - 24);
        const py =
          p.y +
          96 +
          Math.sin(i * 0.7 + idx * 1.9 + (side === 'RIGHT' ? 1.1 : 0)) * 34 +
          Math.cos(i * 1.3) * 14;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Numeric readout
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(
        side === 'LEFT'
          ? idx === 0
            ? '104.28 (-0.14%)'
            : 'BID 62% · ASK 38%'
          : idx === 0
          ? '+1.42σ BULL FLOW'
          : 'NY + LON OVERLAP',
        p.x + 10,
        p.y + p.ph - 16
      );
    } else {
      // Horizontal depth/heat bars
      for (let r = 0; r < 6; r++) {
        const ry = p.y + 34 + r * 22;
        const barW = 48 + ((r * 41 + idx * 29 + (side === 'RIGHT' ? 37 : 0)) % 140);
        ctx.fillStyle = r < 3 ? 'rgba(52, 211, 153, 0.72)' : 'rgba(251, 113, 133, 0.68)';
        ctx.fillRect(p.x + 12, ry, barW, 12);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(p.x + p.pw - 44, ry + 2, 32, 8);
      }
    }
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

