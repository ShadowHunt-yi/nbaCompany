import * as THREE from 'three';
import type { Team } from '@/domain';
import { getTeamLogoUrl } from '@/data/playerMedia';
import {
  CORNER_BREAK_X,
  CORNER_THREE_Z,
  COURT_LENGTH,
  COURT_WIDTH,
  FT_CIRCLE_RADIUS,
  FT_LINE_X,
  HALF_LENGTH,
  HALF_WIDTH,
  HOOP_X,
  PAINT_HALF_WIDTH,
  RESTRICTED_AREA_RADIUS,
  THREE_ARC_RADIUS,
} from '@/engine/courtGeometry';

/**
 * 程序化枫木地板 PBR 粗糙度贴图（让场馆顶灯在油漆木纹上呈现真实镜面反光光泽，0 额外外部下载）
 */
export function createCourtRoughnessTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5a5a5a';
  ctx.fillRect(0, 0, 512, 256);
  const plankH = 8;
  for (let y = 0; y < 256; y += plankH) {
    const row = Math.floor(y / plankH);
    for (let x = (row % 3) * 28; x < 512; x += 84) {
      const shade = 74 + ((row * 17 + x * 3) % 38);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(x, y, 82, plankH - 1);
    }
    ctx.fillStyle = '#929292';
    ctx.fillRect(0, y + plankH - 1, 512, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

/**
 * 动态绘制 512×256 高精 NBA 球衣胸前+背后织物网眼贴图（含队名缩写字标、双描边背号、透气网孔与衣褶阴影！）
 */
export function createJerseyTorsoTexture(
  primaryHex: string,
  secondaryHex: string,
  jersey: number,
  teamAbbr?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // 1. 球衣底色 + 胸肌/肋部自然衣褶明暗渐变
  const bodyGrad = ctx.createLinearGradient(0, 0, 0, 256);
  bodyGrad.addColorStop(0.0, primaryHex);
  bodyGrad.addColorStop(0.72, primaryHex);
  bodyGrad.addColorStop(1.0, primaryHex);
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, 512, 256);

  // 2. NBA 球衣透气微网眼（Breathable Athletic Mesh 微孔纹理）
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  for (let y = 4; y < 252; y += 6) {
    const xOff = (y % 12 === 0) ? 0 : 3;
    for (let x = xOff; x < 512; x += 6) {
      ctx.fillRect(x, y, 2, 2);
    }
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  for (let y = 6; y < 252; y += 6) {
    for (let x = 2; x < 512; x += 6) {
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  // 3. 球衣左右侧肋撞色主条 + 细白金镶边（u=0, u=0.5, u=1.0）
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(0, 0, 26, 256);
  ctx.fillRect(240, 0, 32, 256);
  ctx.fillRect(486, 0, 26, 256);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fillRect(26, 0, 4, 256);
  ctx.fillRect(236, 0, 4, 256);
  ctx.fillRect(272, 0, 4, 256);
  ctx.fillRect(482, 0, 4, 256);

  // 4. 领口与下摆罗纹滚边
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.fillRect(0, 14, 512, 4);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.fillRect(0, 236, 512, 20);

  // 5. 微妙胸肌高光与腰部褶皱阴影（提升 CG 立体层次！）
  const chestLight = ctx.createRadialGradient(128, 72, 8, 128, 72, 78);
  chestLight.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  chestLight.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = chestLight;
  ctx.fillRect(40, 16, 176, 140);

  const waistShadow = ctx.createLinearGradient(0, 185, 0, 256);
  waistShadow.addColorStop(0, 'rgba(0, 0, 0, 0)');
  waistShadow.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = waistShadow;
  ctx.fillRect(0, 185, 512, 71);

  // 6. 胸前队徽字标（U≈0.25 -> x=128）+ 胸前/背后双描边 NBA 学院风号码（U≈0.25 & U≈0.75）
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (teamAbbr) {
    ctx.font = '900 28px "Barlow Condensed", system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(5, 7, 11, 0.78)';
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeText(teamAbbr, 128, 66);
    ctx.fillText(teamAbbr, 128, 66);
  }

  const numStr = String(jersey);
  // 胸前主号码
  ctx.font = '900 94px "Barlow Condensed", system-ui, sans-serif';
  ctx.lineWidth = 9;
  ctx.strokeStyle = secondaryHex;
  ctx.strokeText(numStr, 128, teamAbbr ? 142 : 128);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(5, 7, 11, 0.8)';
  ctx.strokeText(numStr, 128, teamAbbr ? 142 : 128);
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(numStr, 128, teamAbbr ? 142 : 128);

  // 背后大号背号 + 顶部 NBA 标识短横条
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(366, 36, 36, 10);
  ctx.font = '900 106px "Barlow Condensed", system-ui, sans-serif';
  ctx.lineWidth = 9;
  ctx.strokeStyle = secondaryHex;
  ctx.strokeText(numStr, 384, 134);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(5, 7, 11, 0.8)';
  ctx.strokeText(numStr, 384, 134);
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(numStr, 384, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * NBA 场边裁判经典灰黑竖条纹裁判服贴图（直接复用 Sculta athlete-torso.glb 柱面 UV！）
 */
export function createRefereeShirtTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#0F172A';
  for (let x = 0; x < 256; x += 16) {
    ctx.fillRect(x, 0, 7, 128);
  }
  // 黑色衣领与腰部收口
  ctx.fillStyle = '#090D16';
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 114, 256, 14);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 球场聚光灯动态光斑贴图（柔和追踪当前持球核心 / Takeover 巨星脚下）
 */
export function createSpotlightPoolTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 240, 185, 0.55)');
  grad.addColorStop(0.45, 'rgba(234, 179, 8, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 2048×1088 奢华 NBA 抛光木地板 + 异步中圈主队官方矢量队徽
 */
export function createCourtCanvasTexture(
  homeTeam: Team,
  awayTeam: Team,
  isDisposed: () => boolean
): { texture: THREE.CanvasTexture; cancel: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1088;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0A0E17';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const plankH = 26;
  for (let y = 0; y < canvas.height; y += plankH) {
    const row = Math.floor(y / plankH);
    const baseL = row % 2 === 0 ? 15 : 13;
    ctx.fillStyle = `hsl(220, 22%, ${baseL}%)`;
    ctx.fillRect(0, y, canvas.width, plankH);

    for (let x = (row % 3) * 110; x < canvas.width; x += 320) {
      ctx.fillStyle =
        (row + Math.floor(x / 320)) % 2 === 0
          ? 'rgba(212, 175, 55, 0.032)'
          : 'rgba(255, 255, 255, 0.018)';
      ctx.fillRect(x, y, 220, plankH - 1);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(0, y + plankH - 1, canvas.width, 1);
  }

  const spot = ctx.createRadialGradient(
    canvas.width / 2,
    canvas.height / 2,
    80,
    canvas.width / 2,
    canvas.height / 2,
    980
  );
  spot.addColorStop(0, 'rgba(232, 196, 104, 0.14)');
  spot.addColorStop(0.65, 'rgba(212, 175, 55, 0.04)');
  spot.addColorStop(1, 'rgba(4, 6, 10, 0.45)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 严格按 courtGeometry.ts 世界坐标 -> 画布像素映射，确保 3D 地板所有三分线/油漆区/合理冲撞区与数学判定 100% 像素级重合！
  const planeW = COURT_LENGTH + 2.6;
  const planeH = COURT_WIDTH + 2.2;
  const pxPerMeterX = canvas.width / planeW;
  const pxPerMeterZ = canvas.height / planeH;
  const wxToPx = (wx: number) => ((wx + planeW / 2) / planeW) * canvas.width;
  const wzToPy = (wz: number) => ((wz + planeH / 2) / planeH) * canvas.height;

  const leftEdge = wxToPx(-HALF_LENGTH);
  const rightEdge = wxToPx(HALF_LENGTH);
  const topEdge = wzToPy(-HALF_WIDTH);
  const botEdge = wzToPy(HALF_WIDTH);
  const cw = rightEdge - leftEdge;
  const ch = botEdge - topEdge;

  ctx.strokeStyle = `${homeTeam.colors.primary}CC`;
  ctx.lineWidth = 16;
  ctx.strokeRect(leftEdge - 10, topEdge - 10, cw + 20, ch + 20);

  ctx.strokeStyle = 'rgba(229, 193, 88, 0.82)';
  ctx.lineWidth = 5;
  ctx.strokeRect(leftEdge, topEdge, cw, ch);

  ctx.beginPath();
  ctx.moveTo(wxToPx(0), topEdge);
  ctx.lineTo(wxToPx(0), botEdge);
  ctx.strokeStyle = 'rgba(229, 193, 88, 0.55)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(wxToPx(0), wzToPy(0), 1.83 * pxPerMeterX, 1.83 * pxPerMeterZ, 0, 0, Math.PI * 2);
  ctx.fillStyle = `${homeTeam.colors.primary}2E`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 193, 88, 0.85)';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(wxToPx(0), wzToPy(0), 1.35 * pxPerMeterX, 1.35 * pxPerMeterZ, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = 'rgba(244, 214, 128, 0.88)';
  ctx.font = '900 84px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(homeTeam.abbr, wxToPx(0), wzToPy(0) + 4);

  const drawHalfCourt = (isRight: boolean, tintHex: string) => {
    const sign = isRight ? 1 : -1;
    const basePx = wxToPx(sign * HALF_LENGTH);
    const ftPx = wxToPx(sign * FT_LINE_X);
    const hoopPx = wxToPx(sign * HOOP_X);
    const midPy = wzToPy(0);
    const paintTop = wzToPy(-PAINT_HALF_WIDTH);
    const paintBot = wzToPy(PAINT_HALF_WIDTH);
    const paintLeft = Math.min(basePx, ftPx);
    const paintW = Math.abs(basePx - ftPx);
    const paintH = paintBot - paintTop;

    ctx.fillStyle = `${tintHex}3D`;
    ctx.fillRect(paintLeft, paintTop, paintW, paintH);
    ctx.strokeStyle = 'rgba(245, 247, 250, 0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(paintLeft, paintTop, paintW, paintH);

    // 罚球圈（严格半径 FT_CIRCLE_RADIUS = 1.83m）
    ctx.beginPath();
    ctx.ellipse(
      ftPx,
      midPy,
      FT_CIRCLE_RADIUS * pxPerMeterX,
      FT_CIRCLE_RADIUS * pxPerMeterZ,
      0,
      0,
      Math.PI * 2
    );
    ctx.strokeStyle = 'rgba(245, 247, 250, 0.45)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // 合理冲撞区（严格半径 RESTRICTED_AREA_RADIUS = 1.25m）
    ctx.beginPath();
    ctx.ellipse(
      hoopPx,
      midPy,
      RESTRICTED_AREA_RADIUS * pxPerMeterX,
      RESTRICTED_AREA_RADIUS * pxPerMeterZ,
      0,
      isRight ? Math.PI * 0.5 : -Math.PI * 0.5,
      isRight ? Math.PI * 1.5 : Math.PI * 0.5
    );
    ctx.strokeStyle = 'rgba(229, 193, 88, 0.72)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // 精确 NBA 三分线（底角 ±6.70m 直线至 CORNER_BREAK_X ±9.907m，再平滑衔接 7.24m 圆弧！）
    const cornerTopPy = wzToPy(-CORNER_THREE_Z);
    const cornerBotPy = wzToPy(CORNER_THREE_Z);
    const cornerBreakPx = wxToPx(sign * CORNER_BREAK_X);
    const arcHalfAngle = Math.asin(Math.min(0.999, CORNER_THREE_Z / THREE_ARC_RADIUS));
    ctx.strokeStyle = 'rgba(245, 247, 250, 0.82)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(basePx, cornerTopPy);
    ctx.lineTo(cornerBreakPx, cornerTopPy);
    if (!isRight) {
      ctx.ellipse(
        hoopPx,
        midPy,
        THREE_ARC_RADIUS * pxPerMeterX,
        THREE_ARC_RADIUS * pxPerMeterZ,
        0,
        -arcHalfAngle,
        arcHalfAngle,
        false
      );
    } else {
      ctx.ellipse(
        hoopPx,
        midPy,
        THREE_ARC_RADIUS * pxPerMeterX,
        THREE_ARC_RADIUS * pxPerMeterZ,
        0,
        Math.PI + arcHalfAngle,
        Math.PI - arcHalfAngle,
        true
      );
    }
    ctx.lineTo(basePx, cornerBotPy);
    ctx.stroke();
  };

  drawHalfCourt(false, awayTeam.colors.primary);
  drawHalfCourt(true, homeTeam.colors.primary);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const logoUrl = getTeamLogoUrl(homeTeam.abbr);
  let pendingImg: HTMLImageElement | null = null;
  if (logoUrl && typeof Image !== 'undefined') {
    const img = new Image();
    pendingImg = img;
    img.decoding = 'async';
    img.onload = () => {
      pendingImg = null;
      if (isDisposed() || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2, 114, 0, Math.PI * 2);
      ctx.fillStyle = '#181E2B';
      ctx.fill();
      ctx.fillStyle = `${homeTeam.colors.primary}38`;
      ctx.fill();
      ctx.clip();
      ctx.globalAlpha = 0.92;
      const logoSize = 186;
      ctx.drawImage(
        img,
        canvas.width / 2 - logoSize / 2,
        canvas.height / 2 - logoSize / 2,
        logoSize,
        logoSize
      );
      ctx.restore();
      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2, 118, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(229, 193, 88, 0.88)';
      ctx.lineWidth = 5;
      ctx.stroke();
      tex.needsUpdate = true;
    };
    img.onerror = () => {
      pendingImg = null;
    };
    img.src = logoUrl;
  }

  return {
    texture: tex,
    cancel: () => {
      if (pendingImg) {
        pendingImg.onload = null;
        pendingImg.onerror = null;
        pendingImg.src = '';
        pendingImg = null;
      }
    },
  };
}

export function createBasketballTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // 1. 高对比度 NBA 官方皮革暖橙渐变基底（在深色硬木地板上清晰跳脱！）
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#C8560E');
  grad.addColorStop(0.24, '#ED761C');
  grad.addColorStop(0.5, '#F68D28');
  grad.addColorStop(0.76, '#ED761C');
  grad.addColorStop(1.0, '#C4520C');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // 2. 确定性荔枝纹真皮微颗粒（零随机抖动，增强近景质感）
  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  ctx.fillStyle = 'rgba(72, 24, 4, 0.22)';
  for (let i = 0; i < 1400; i++) {
    const px = nextRand() * 512;
    const py = nextRand() * 256;
    ctx.fillRect(px, py, 1.5, 1.5);
  }
  ctx.fillStyle = 'rgba(255, 224, 178, 0.16)';
  for (let i = 0; i < 600; i++) {
    const px = nextRand() * 512;
    const py = nextRand() * 256;
    ctx.fillRect(px, py, 1.2, 1.2);
  }

  // 3. 高辨识度粗黑 NBA 8 瓣接缝（赤道缝 + 纵缝 + 经典曲面 S 肋缝，旋转回旋一眼可辨！）
  ctx.strokeStyle = '#140B06';
  ctx.lineWidth = 7.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  // 赤道接缝
  ctx.moveTo(0, 128);
  ctx.lineTo(512, 128);
  // 两条主子午接缝
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(384, 0);
  ctx.lineTo(384, 256);
  // 两条经典弧形球面侧肋（强化 3D 投篮后旋与运球旋转可读性）
  for (let x = 0; x <= 512; x += 4) {
    const u = (x / 512) * Math.PI * 2;
    const yUpper = 62 + Math.sin(u) * 34;
    if (x === 0) ctx.moveTo(x, yUpper);
    else ctx.lineTo(x, yUpper);
  }
  for (let x = 0; x <= 512; x += 4) {
    const u = (x / 512) * Math.PI * 2;
    const yLower = 194 - Math.sin(u) * 34;
    if (x === 0) ctx.moveTo(x, yLower);
    else ctx.lineTo(x, yLower);
  }
  ctx.stroke();

  // 接缝边缘轻微高光勾边，强化黑缝立体感
  ctx.strokeStyle = 'rgba(255, 210, 155, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 132.5);
  ctx.lineTo(512, 132.5);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createNumberSpriteTexture(
  label: string,
  accentHex: string,
  isActive: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 64);

  ctx.fillStyle = isActive ? 'rgba(212, 175, 55, 0.96)' : 'rgba(8, 12, 20, 0.84)';
  ctx.strokeStyle = isActive ? '#FEF08A' : accentHex;
  ctx.lineWidth = isActive ? 4 : 3;
  ctx.beginPath();
  ctx.roundRect(14, 10, 100, 44, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isActive ? '#05070B' : '#F8FAFC';
  ctx.font = '800 26px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

