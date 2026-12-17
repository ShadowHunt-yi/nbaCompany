import * as THREE from 'three';
import type { Team } from '@/domain';
import { getTeamLogoUrl } from '@/data/playerMedia';
import {
  resolveTeamArenaTheme,
  type CourtFloorPattern,
  type TeamArenaTheme,
} from './arenaThemes';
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
 * 程序化球馆定制木地板 PBR 粗糙度贴图（按地板纹路匹配真实高光反射：红橡木正交拼花 / 灰调人字拼花 / 六边形蜂巢 / 抛光枫木条！）
 */
export function createCourtRoughnessTexture(
  pattern: CourtFloorPattern = 'two-tone-maple'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5c5c5c';
  ctx.fillRect(0, 0, 512, 256);

  if (pattern === 'parquet') {
    // 凯尔特人 TD 花园经典正交拼花高光反射（横竖木纹交替反射不同光泽度！）
    const tile = 32;
    for (let y = 0; y < 256; y += tile) {
      for (let x = 0; x < 512; x += tile) {
        const horiz = ((x / tile + y / tile) & 1) === 0;
        const base = horiz ? 72 : 108;
        ctx.fillStyle = `rgb(${base},${base},${base})`;
        ctx.fillRect(x, y, tile, tile);
        ctx.fillStyle = `rgb(${base + 24},${base + 24},${base + 24})`;
        for (let k = 0; k < tile; k += 6) {
          if (horiz) ctx.fillRect(x, y + k, tile, 1);
          else ctx.fillRect(x + k, y, 1, tile);
        }
        ctx.strokeStyle = '#9a9a9a';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);
      }
    }
  } else if (pattern === 'herringbone') {
    // 篮网巴克莱中心 45° 人字拼花粗糙度（雾面炭灰木板斜向交替！）
    const step = 24;
    for (let y = -256; y < 512; y += step) {
      for (let x = -256; x < 768; x += step) {
        const odd = ((Math.floor(x / step) + Math.floor(y / step)) & 1) === 0;
        ctx.fillStyle = odd ? '#666666' : '#8e8e8e';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + step, y + (odd ? step : -step) * 0.5);
        ctx.lineTo(x + step, y + (odd ? step : -step) * 0.5 + step * 0.5);
        ctx.lineTo(x, y + step * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (pattern === 'honeycomb') {
    // 黄蜂光谱中心六边形蜂巢微浮雕光泽图
    const r = 20;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    ctx.strokeStyle = '#a0a0a0';
    ctx.lineWidth = 2;
    for (let row = -1; row < 12; row++) {
      for (let col = -1; col < 20; col++) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
        const shade = ((row * 7 + col * 11) & 1) === 0 ? 74 : 96;
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.beginPath();
        for (let s = 0; s < 6; s++) {
          const a = (Math.PI / 3) * s;
          const px = cx + Math.cos(a) * r;
          const py = cy + Math.sin(a) * r;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  } else {
    const plankH = 8;
    for (let y = 0; y < 256; y += plankH) {
      const row = Math.floor(y / plankH);
      for (let x = (row % 3) * 28; x < 512; x += 84) {
        const shade = 70 + ((row * 17 + x * 3) % 36);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.fillRect(x, y, 82, plankH - 1);
      }
      ctx.fillStyle = '#929292';
      ctx.fillRect(0, y + plankH - 1, 512, 1);
    }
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

/** 绘制精细木地板底纹（按 30 支球队主题区分红橡木正交拼花 / 灰调人字拼花 / 蜂巢纹 / 经典双色硬枫木！） */
function drawHardwoodPattern(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
  baseHex: string,
  pattern: CourtFloorPattern,
  yScale: number
): void {
  ctx.save();
  ctx.fillStyle = baseHex;
  ctx.fillRect(x0, y0, w, h);

  if (pattern === 'parquet') {
    // 凯尔特人 TD 花园标志性 5 条红橡木正交方块拼花（按 yScale 严格保真世界空间棋盘格横竖交错！）
    const tileX = 44;
    const tileY = 44 * yScale;
    const rowsCount = Math.ceil(h / tileY);
    for (let ty = 0; ty < rowsCount; ty++) {
      const y = y0 + ty * tileY;
      for (let x = x0; x < x0 + w; x += tileX) {
        const tx = Math.floor((x - x0) / tileX);
        const horiz = ((tx + ty) & 1) === 0;
        ctx.fillStyle = horiz ? 'rgba(255, 240, 200, 0.085)' : 'rgba(65, 36, 12, 0.095)';
        ctx.fillRect(x, y, tileX, tileY);
        // 方块内部 5 根细木条拼缝
        const strips = 5;
        const stepX = tileX / strips;
        const stepY = tileY / strips;
        for (let s = 0; s < strips; s++) {
          const jitter = ((tx * 13 + ty * 7 + s * 5) % 3) - 1;
          ctx.fillStyle =
            jitter > 0
              ? 'rgba(255, 245, 214, 0.065)'
              : jitter < 0
                ? 'rgba(55, 30, 10, 0.08)'
                : 'rgba(0,0,0,0)';
          if (horiz) ctx.fillRect(x, y + s * stepY, tileX, Math.max(1, stepY - 1));
          else ctx.fillRect(x + s * stepX, y, stepX - 1, tileY);
          ctx.fillStyle = 'rgba(42, 22, 6, 0.16)';
          if (horiz) ctx.fillRect(x, y + s * stepY, tileX, 1);
          else ctx.fillRect(x + s * stepX, y, 1, tileY);
        }
        ctx.strokeStyle = 'rgba(38, 20, 6, 0.24)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x + 0.5, y + 0.5, tileX - 1, Math.max(1, tileY - 1));
      }
    }
  } else if (pattern === 'herringbone') {
    // 篮网巴克莱中心标志性 45° 炭灰人字拼花地板
    const colW = 36;
    const rowH = 18 * yScale;
    const yPad = colW * yScale;
    for (let x = x0 - colW; x < x0 + w + colW; x += colW) {
      const col = Math.floor((x - x0) / colW);
      const goDown = (col & 1) === 0;
      const rowSteps = Math.ceil((h + yPad * 2) / rowH);
      for (let rIdx = 0; rIdx <= rowSteps; rIdx++) {
        const y = y0 - yPad + rIdx * rowH;
        const row = Math.floor((y - y0) / rowH);
        const shade = ((col * 11 + row * 7) % 5) - 2;
        ctx.fillStyle =
          shade > 0
            ? `rgba(255, 255, 255, ${0.03 * shade})`
            : shade < 0
              ? `rgba(0, 0, 0, ${0.045 * Math.abs(shade)})`
              : 'rgba(255, 255, 255, 0.015)';
        ctx.beginPath();
        const dy = (goDown ? colW * 0.55 : -colW * 0.55) * yScale;
        ctx.moveTo(x, y);
        ctx.lineTo(x + colW, y + dy);
        ctx.lineTo(x + colW, y + dy + rowH);
        ctx.lineTo(x, y + rowH);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(10, 12, 16, 0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  } else {
    // 真实 NBA 精细硬枫木长条拼接地板（每根木条独立明暗色差 + 端头错缝 + 清漆纹理）
    const plankH = 14 * yScale;
    const plankRows = Math.ceil(h / plankH);
    for (let row = 0; row < plankRows; row++) {
      const y = y0 + row * plankH;
      let x = x0 - ((row * 67) % 140);
      let idx = 0;
      while (x < x0 + w) {
        const len = 110 + ((row * 31 + idx * 53) % 110);
        const tone = ((row * 19 + idx * 13) % 7) - 3;
        ctx.fillStyle =
          tone > 0
            ? `rgba(255, 244, 214, ${tone * 0.028})`
            : tone < 0
              ? `rgba(68, 36, 10, ${Math.abs(tone) * 0.032})`
              : 'rgba(0, 0, 0, 0)';
        ctx.fillRect(x, y, len - 1, Math.max(1, plankH - 1));
        // 板条横缝与竖向接头缝
        ctx.fillStyle = 'rgba(58, 32, 10, 0.16)';
        ctx.fillRect(x + len - 1, y, 1, plankH);
        x += len;
        idx++;
      }
      ctx.fillStyle = 'rgba(54, 28, 8, 0.14)';
      ctx.fillRect(x0, y + plankH - 1, w, 1);
    }

    if (pattern === 'honeycomb') {
      // 夏洛特黄蜂光谱中心标志性六边形蜂巢木纹暗印！
      const r = 30;
      const dx = r * 1.5;
      const dy = r * Math.sqrt(3) * yScale;
      ctx.strokeStyle = 'rgba(0, 120, 140, 0.22)';
      ctx.lineWidth = 1.6;
      for (let row = -1; row < h / dy + 2; row++) {
        for (let col = -1; col < w / dx + 2; col++) {
          const cx = x0 + col * dx;
          const cy = y0 + row * dy + (col % 2 === 0 ? 0 : dy / 2);
          ctx.beginPath();
          for (let s = 0; s < 6; s++) {
            const a = (Math.PI / 3) * s;
            const px = cx + Math.cos(a) * r;
            const py = cy + Math.sin(a) * r * yScale;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          if (((row + col * 3) & 3) === 0) {
            ctx.fillStyle = 'rgba(0, 120, 140, 0.07)';
            ctx.fill();
          } else if (((row * 2 + col) & 5) === 0) {
            ctx.fillStyle = 'rgba(75, 40, 132, 0.055)';
            ctx.fill();
          }
          ctx.stroke();
        }
      }
    }
  }
  ctx.restore();
}

/** 构造单侧半场三分线闭合路径（供双色木地板内区裁剪 + 精确三分白线绘制复用！） */
function buildThreeArcClipPath(
  ctx: CanvasRenderingContext2D,
  isRight: boolean,
  wxToPx: (wx: number) => number,
  wzToPy: (wz: number) => number,
  pxPerMeterX: number,
  pxPerMeterZ: number
): void {
  const sign = isRight ? 1 : -1;
  const basePx = wxToPx(sign * HALF_LENGTH);
  const hoopPx = wxToPx(sign * HOOP_X);
  const midPy = wzToPy(0);
  const cornerTopPy = wzToPy(-CORNER_THREE_Z);
  const cornerBotPy = wzToPy(CORNER_THREE_Z);
  const cornerBreakPx = wxToPx(sign * CORNER_BREAK_X);
  const arcHalfAngle = Math.asin(Math.min(0.999, CORNER_THREE_Z / THREE_ARC_RADIUS));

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
  ctx.closePath();
}

/** 绘制 30 支 NBA 球队专属球场水印与 Apron 标志装饰图案 */
function drawTeamCourtMotifs(
  ctx: CanvasRenderingContext2D,
  theme: TeamArenaTheme,
  leftEdge: number,
  rightEdge: number,
  topEdge: number,
  botEdge: number,
  midX: number,
  midY: number,
  yScale: number
): void {
  const cw = rightEdge - leftEdge;
  const ch = botEdge - topEdge;
  ctx.save();

  switch (theme.centerMotif) {
    case 'shamrock-ring': {
      // 凯尔特人：三叶草复古双圆环 + 四角幸运草暗印
      ctx.strokeStyle = 'rgba(11, 93, 54, 0.29)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.ellipse(midX, midY, 170, 170 * yScale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(11, 93, 54, 0.16)';
      for (const [cx, cy] of [
        [leftEdge + 115, topEdge + 72 * yScale],
        [rightEdge - 115, topEdge + 72 * yScale],
        [leftEdge + 115, botEdge - 72 * yScale],
        [rightEdge - 115, botEdge - 72 * yScale],
      ]) {
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
          ctx.beginPath();
          ctx.ellipse(
            cx + Math.cos(a) * 14,
            cy + Math.sin(a) * 14 * yScale,
            13,
            13 * yScale,
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
      break;
    }
    case 'golden-gate': {
      // 勇士大通中心：中圈背后金门大桥双塔与斜拉悬索水印
      ctx.strokeStyle = 'rgba(29, 66, 138, 0.20)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(midX, midY, 195, 195 * yScale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(midX - 240, midY + 42 * yScale);
      ctx.quadraticCurveTo(midX, midY - 145 * yScale, midX + 240, midY + 42 * yScale);
      ctx.stroke();
      for (let i = -5; i <= 5; i++) {
        const vx = midX + i * 34;
        ctx.beginPath();
        ctx.moveTo(vx, midY - 62 * yScale);
        ctx.lineTo(vx, midY + 56 * yScale);
        ctx.stroke();
      }
      break;
    }
    case 'showtime-stars': {
      // 湖人 Showtime：中圈金色星环 + 四角好莱坞五角星
      ctx.strokeStyle = 'rgba(253, 185, 39, 0.36)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.ellipse(midX, midY, 178, 178 * yScale, 0, 0, Math.PI * 2);
      ctx.stroke();
      const drawStar = (sx: number, sy: number, r: number, col: string) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const rad = i % 2 === 0 ? r : r * 0.44;
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          const px = sx + Math.cos(a) * rad;
          const py = sy + Math.sin(a) * rad * yScale;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      };
      for (const [sx, sy] of [
        [leftEdge + 118, topEdge + 72 * yScale],
        [rightEdge - 118, topEdge + 72 * yScale],
        [leftEdge + 118, botEdge - 72 * yScale],
        [rightEdge - 118, botEdge - 72 * yScale],
      ]) {
        drawStar(sx, sy, 22, 'rgba(85, 37, 131, 0.24)');
      }
      break;
    }
    case 'vice-neon': {
      // 迈阿密热火：黑边 Apron 叠加经典 Vice 粉红 + 迈阿密青双霓虹光带！
      ctx.strokeStyle = '#FF2A85';
      ctx.lineWidth = 8;
      ctx.strokeRect(leftEdge - 28, topEdge - 28 * yScale, cw + 56, ch + 56 * yScale);
      ctx.strokeStyle = '#00E5FF';
      ctx.lineWidth = 5;
      ctx.strokeRect(leftEdge - 16, topEdge - 16 * yScale, cw + 32, ch + 32 * yScale);
      break;
    }
    case 'fiesta-stripes': {
      // 圣城马刺：Apron 外沿经典 Fiesta 绿松石 / 玫红 / 橙三色复古条纹！
      const colors = ['#00B2A9', '#EF426F', '#FF8200'];
      const stripeH = 6 * yScale;
      colors.forEach((col, i) => {
        ctx.fillStyle = col;
        const off = (14 + i * 10) * yScale;
        ctx.fillRect(leftEdge, topEdge - off - stripeH, cw, stripeH);
        ctx.fillRect(leftEdge, botEdge + off, cw, stripeH);
      });
      break;
    }
    case 'valley-sunset': {
      // 菲尼克斯太阳：The Valley 沙漠紫橙落日渐变边围条纹 + 山脊剪影
      const grad = ctx.createLinearGradient(
        leftEdge,
        topEdge - 48 * yScale,
        rightEdge,
        topEdge - 48 * yScale
      );
      grad.addColorStop(0, '#1D1160');
      grad.addColorStop(0.28, '#7C2D8C');
      grad.addColorStop(0.5, '#E56020');
      grad.addColorStop(0.72, '#F59E0B');
      grad.addColorStop(1, '#1D1160');
      ctx.fillStyle = grad;
      ctx.fillRect(leftEdge - 12, topEdge - 36 * yScale, cw + 24, 24 * yScale);
      ctx.fillRect(leftEdge - 12, botEdge + 12 * yScale, cw + 24, 24 * yScale);
      break;
    }
    case 'rocky-peaks':
    case 'wasatch-peaks': {
      // 掘金 / 爵士：落基/瓦萨奇雪山连绵山脉剪影暗印 + 高原海拔徽章
      ctx.fillStyle =
        theme.centerMotif === 'rocky-peaks'
          ? 'rgba(14, 34, 64, 0.14)'
          : 'rgba(59, 30, 112, 0.15)';
      ctx.beginPath();
      ctx.moveTo(leftEdge + 260, botEdge - 4 * yScale);
      const peaks = [
        [0.24, 155],
        [0.34, 95],
        [0.44, 190],
        [0.54, 125],
        [0.64, 175],
        [0.74, 105],
      ];
      for (const [rx, ph] of peaks) {
        ctx.lineTo(leftEdge + cw * rx, botEdge - ph * yScale);
        ctx.lineTo(leftEdge + cw * (rx + 0.06), botEdge - 28 * yScale);
      }
      ctx.lineTo(rightEdge - 260, botEdge - 4 * yScale);
      ctx.closePath();
      ctx.fill();
      if (theme.centerMotif === 'rocky-peaks') {
        ctx.fillStyle = 'rgba(14, 34, 64, 0.24)';
        ctx.font = '900 42px "Barlow Condensed", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('5280 FT', midX, topEdge + 54 * yScale);
      }
      break;
    }
    case 'ripcity-sash': {
      // 波特兰开拓者：四角经典红白黑风车斜带！
      const drawSash = (cx: number, cy: number, dx: number, dy: number) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.strokeStyle = '#E03A3E';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(0, dy * 88 * yScale);
        ctx.lineTo(dx * 88, 0);
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(0, dy * 64 * yScale);
        ctx.lineTo(dx * 64, 0);
        ctx.stroke();
        ctx.restore();
      };
      drawSash(leftEdge - 6, topEdge - 6 * yScale, 1, 1);
      drawSash(rightEdge + 6, botEdge + 6 * yScale, -1, -1);
      break;
    }
    case 'colonial-stars': {
      // 76人：中圈 13 颗独立星环！
      ctx.fillStyle = 'rgba(14, 57, 122, 0.34)';
      for (let i = 0; i < 13; i++) {
        const a = (i / 13) * Math.PI * 2 - Math.PI / 2;
        const sx = midX + Math.cos(a) * 164;
        const sy = midY + Math.sin(a) * 164 * yScale;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 6.5, 6.5 * yScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'checkered-race': {
      // 步行者：印第安纳赛车黑白方格边条！
      const sq = 16;
      const barH = 10 * yScale;
      for (let x = leftEdge; x < rightEdge; x += sq) {
        const odd = Math.floor((x - leftEdge) / sq) % 2 === 0;
        ctx.fillStyle = odd ? '#FDBB30' : '#002D62';
        ctx.fillRect(x, topEdge - 24 * yScale, sq, barH);
        ctx.fillRect(x, botEdge + 14 * yScale, sq, barH);
      }
      break;
    }
    case 'north-chevron': {
      // 猛龙：北境锐利红黑双箭头
      ctx.strokeStyle = 'rgba(206, 17, 65, 0.30)';
      ctx.lineWidth = 12;
      for (const dir of [-1, 1] as const) {
        ctx.beginPath();
        ctx.moveTo(midX + dir * 230, midY - 120 * yScale);
        ctx.lineTo(midX + dir * 290, midY);
        ctx.lineTo(midX + dir * 230, midY + 120 * yScale);
        ctx.stroke();
      }
      break;
    }
    case 'aurora-pines': {
      // 森林狼：边围极光绿锯齿松树纹！
      ctx.fillStyle = '#78BE20';
      for (let x = leftEdge + 20; x < rightEdge - 20; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, topEdge - 8 * yScale);
        ctx.lineTo(x + 12, topEdge - 26 * yScale);
        ctx.lineTo(x + 24, topEdge - 8 * yScale);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'nautical-compass': {
      // 快船直觉巨蛋：中圈航海罗盘十字刻度线
      ctx.strokeStyle = 'rgba(16, 33, 61, 0.25)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(midX, midY, 182, 182 * yScale, 0, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const r0 = i % 4 === 0 ? 156 : 170;
        ctx.beginPath();
        ctx.moveTo(midX + Math.cos(a) * r0, midY + Math.sin(a) * r0 * yScale);
        ctx.lineTo(midX + Math.cos(a) * 194, midY + Math.sin(a) * 194 * yScale);
        ctx.stroke();
      }
      break;
    }
    case 'sac-beam': {
      // 国王：边线点亮紫色激光条纹
      ctx.fillStyle = '#9333EA';
      ctx.fillRect(leftEdge - 10, topEdge - 22 * yScale, cw + 20, 8 * yScale);
      ctx.fillRect(leftEdge - 10, botEdge + 14 * yScale, cw + 20, 8 * yScale);
      ctx.fillStyle = 'rgba(192, 132, 252, 0.55)';
      ctx.fillRect(leftEdge - 10, topEdge - 14 * yScale, cw + 20, 3 * yScale);
      ctx.fillRect(leftEdge - 10, botEdge + 11 * yScale, cw + 20, 3 * yScale);
      break;
    }
    default: {
      // 其余球队：定制中圈辅助光环与 Apron 精致镶边
      ctx.strokeStyle = `${theme.apronAccentHex}48`;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(midX, midY, 168, 168 * yScale, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

/**
 * 2048×1024 (Power-Of-Two) 全 30 支 NBA 球队定制主场抛光木地板 + 异步中圈主队官方矢量队徽
 */
export function createCourtCanvasTexture(
  homeTeam: Team,
  _awayTeam: Team,
  isDisposed: () => boolean
): { texture: THREE.CanvasTexture; cancel: () => void } {
  const theme = resolveTeamArenaTheme(homeTeam);
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const yScale = canvas.height / 1088;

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
  const midX = wxToPx(0);
  const midY = wzToPy(0);

  // 1. 球场出界边围 Apron 主队专属涂装 + 撞色外框
  ctx.fillStyle = theme.apronHex;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // 细微 Apron 暗角层次
  const apronGrad = ctx.createRadialGradient(midX, midY, 420, midX, midY, 1220);
  apronGrad.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
  apronGrad.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
  ctx.fillStyle = apronGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 2. 比赛场内区专属木地板（红橡木正交拼花 / 灰调人字拼花 / 蜂巢纹 / 双色硬枫木！）
  drawHardwoodPattern(ctx, leftEdge, topEdge, cw, ch, theme.woodOuterHex, theme.floorPattern, yScale);

  // 3. 双色木纹层次：三分线内区采用独立对比木色（真实 NBA 现代球场标准工艺！）
  if (theme.woodInnerHex !== theme.woodOuterHex) {
    for (const isRight of [false, true]) {
      ctx.save();
      buildThreeArcClipPath(ctx, isRight, wxToPx, wzToPy, pxPerMeterX, pxPerMeterZ);
      ctx.clip();
      drawHardwoodPattern(
        ctx,
        leftEdge,
        topEdge,
        cw,
        ch,
        theme.woodInnerHex,
        theme.floorPattern,
        yScale
      );
      ctx.restore();
    }
  }

  // 4. 场馆顶灯柔和球场清漆中心光晕
  const spot = ctx.createRadialGradient(midX, midY, 80, midX, midY, 980);
  spot.addColorStop(0, 'rgba(255, 248, 224, 0.14)');
  spot.addColorStop(0.65, 'rgba(255, 244, 210, 0.03)');
  spot.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
  ctx.fillStyle = spot;
  ctx.fillRect(leftEdge, topEdge, cw, ch);

  // 5. 球队专属球场水印与 Apron 标志装饰（凯尔特人幸运草 / 勇士金门大桥 / 热火 Vice / 马刺 Fiesta / 太阳落日等！）
  drawTeamCourtMotifs(ctx, theme, leftEdge, rightEdge, topEdge, botEdge, midX, midY, yScale);

  // 6. 球场外沿高对比镶边与白色正式界线
  ctx.strokeStyle = theme.apronAccentHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(leftEdge - 6, topEdge - 6 * yScale, cw + 12, ch + 12 * yScale);

  ctx.strokeStyle = theme.courtLineHex;
  ctx.lineWidth = 5;
  ctx.strokeRect(leftEdge, topEdge, cw, ch);

  // 中线与中圈
  ctx.beginPath();
  ctx.moveTo(midX, topEdge);
  ctx.lineTo(midX, botEdge);
  ctx.strokeStyle = theme.courtLineHex;
  ctx.lineWidth = 4.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(midX, midY, 1.83 * pxPerMeterX, 1.83 * pxPerMeterZ, 0, 0, Math.PI * 2);
  ctx.fillStyle = `${theme.paintFillHex}30`;
  ctx.fill();
  ctx.strokeStyle = theme.courtLineHex;
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(midX, midY, 1.38 * pxPerMeterX, 1.38 * pxPerMeterZ, 0, 0, Math.PI * 2);
  ctx.strokeStyle = theme.apronAccentHex;
  ctx.lineWidth = 3;
  ctx.stroke();

  // 中圈占位字标（官方高清队徽加载完成后覆盖）
  ctx.fillStyle = theme.paintFillHex;
  ctx.font = '900 84px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(homeTeam.abbr, midX, midY + 4 * yScale);

  // 7. 边线球馆冠名字标（远侧 + 近侧 Apron）与两侧底线球队巨幅字标！
  ctx.save();
  ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
  ctx.font = '900 28px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(theme.arenaEnglish, midX, topEdge - 36 * yScale);
  ctx.fillText(theme.arenaEnglish, midX, botEdge + 36 * yScale);

  // 左侧底线球队字标（顺时针旋转 90° 面向中场）
  ctx.save();
  ctx.translate(leftEdge - 42, midY);
  ctx.rotate(-Math.PI / 2);
  ctx.font = '900 40px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = 'rgba(5, 7, 11, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeText(theme.baselineScript, 0, 0);
  ctx.fillText(theme.baselineScript, 0, 0);
  ctx.restore();

  // 右侧底线球队字标（逆时针旋转 90° 面向中场）
  ctx.save();
  ctx.translate(rightEdge + 42, midY);
  ctx.rotate(Math.PI / 2);
  ctx.font = '900 40px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = 'rgba(5, 7, 11, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeText(theme.baselineScript, 0, 0);
  ctx.fillText(theme.baselineScript, 0, 0);
  ctx.restore();
  ctx.restore();

  // 8. 两侧半场（主队统一主题三秒区涂装 + 真实抢篮板卡位块 + 严格 1:1 三分线！）
  const drawHalfCourt = (isRight: boolean) => {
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

    // 真实 NBA 实色饱和油漆区（半透明清漆叠木纹质感！）
    ctx.fillStyle = `${theme.paintFillHex}D9`;
    ctx.fillRect(paintLeft, paintTop, paintW, paintH);
    ctx.strokeStyle = theme.paintBorderHex;
    ctx.lineWidth = 5;
    ctx.strokeRect(paintLeft, paintTop, paintW, paintH);

    // 三秒区外沿 4 处 NBA 官方罚球站位刻度块（Lane Hash Marks）
    ctx.fillStyle = theme.courtLineHex;
    const hashH = 12 * yScale;
    for (const frac of [0.32, 0.46, 0.62, 0.78]) {
      const hx = basePx - sign * paintW * frac;
      ctx.fillRect(hx - 3, paintTop - hashH, 6, hashH);
      ctx.fillRect(hx - 3, paintBot, 6, hashH);
    }

    // 罚球圈（上半实线 + 篮下侧虚线，严格半径 FT_CIRCLE_RADIUS = 1.83m）
    ctx.beginPath();
    ctx.ellipse(
      ftPx,
      midPy,
      FT_CIRCLE_RADIUS * pxPerMeterX,
      FT_CIRCLE_RADIUS * pxPerMeterZ,
      0,
      isRight ? Math.PI * 0.5 : -Math.PI * 0.5,
      isRight ? Math.PI * 1.5 : Math.PI * 0.5
    );
    ctx.strokeStyle = theme.courtLineHex;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.ellipse(
      ftPx,
      midPy,
      FT_CIRCLE_RADIUS * pxPerMeterX,
      FT_CIRCLE_RADIUS * pxPerMeterZ,
      0,
      isRight ? -Math.PI * 0.5 : Math.PI * 0.5,
      isRight ? Math.PI * 0.5 : Math.PI * 1.5
    );
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.restore();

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
    ctx.strokeStyle = theme.courtLineHex;
    ctx.lineWidth = 4;
    ctx.stroke();

    // 精确 NBA 三分线（底角 ±6.70m 直线至 CORNER_BREAK_X ±9.907m，再平滑衔接 7.24m 圆弧！）
    const cornerTopPy = wzToPy(-CORNER_THREE_Z);
    const cornerBotPy = wzToPy(CORNER_THREE_Z);
    const cornerBreakPx = wxToPx(sign * CORNER_BREAK_X);
    const arcHalfAngle = Math.asin(Math.min(0.999, CORNER_THREE_Z / THREE_ARC_RADIUS));
    ctx.strokeStyle = theme.courtLineHex;
    ctx.lineWidth = 5;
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

  drawHalfCourt(false);
  drawHalfCourt(true);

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
      ctx.ellipse(midX, midY, 118, 118 * yScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = theme.woodInnerHex;
      ctx.fill();
      ctx.fillStyle = `${theme.paintFillHex}24`;
      ctx.fill();
      ctx.clip();
      ctx.globalAlpha = 0.94;
      const logoW = 198;
      const logoH = 198 * yScale;
      ctx.drawImage(img, midX - logoW / 2, midY - logoH / 2, logoW, logoH);
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(midX, midY, 120, 120 * yScale, 0, 0, Math.PI * 2);
      ctx.strokeStyle = theme.apronAccentHex;
      ctx.lineWidth = 6;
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

/**
 * 256×256 (Power-Of-Two) 程序化透明 NBA 白色棉绳菱形编织篮网贴图
 * 包含：顶部挂环横绳 + 粗壮高可读性双向交叉斜织棉绳 + 绳结立体层次 + 底部收口流苏
 * 关闭 Mipmap 衰减避免广播/2K 远景下 alpha 均值跌破 alphaTest 导致篮网消失！
 */
export function createBasketballNetTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cols = 10;
  const rows = 4;
  const cellW = size / cols;
  const topY = 24;
  const botY = 238;
  const cellH = (botY - topY) / rows;

  // 1. 顶部挂环（加粗加固横绳 + 10 组清晰挂钩绳圈，确保远景篮筐下沿轮廓饱满分明）
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let pass = 0; pass < 2; pass++) {
    const isShadow = pass === 0;
    const dy = isShadow ? 2.2 : 0;
    ctx.strokeStyle = isShadow ? 'rgba(203, 213, 225, 0.72)' : '#FFFFFF';
    ctx.lineWidth = isShadow ? 11.5 : 8.2;

    // 顶部水平加固绳带
    ctx.beginPath();
    ctx.moveTo(0, topY + dy);
    ctx.lineTo(size, topY + dy);
    ctx.stroke();

    // 挂环半圆弧（无缝跨越左右接缝）
    for (let c = -1; c <= cols; c++) {
      const cx = (c + 0.5) * cellW;
      ctx.beginPath();
      ctx.moveTo(cx - cellW * 0.3, topY + dy);
      ctx.quadraticCurveTo(cx, 5 + dy, cx + cellW * 0.3, topY + dy);
      ctx.stroke();
    }
  }

  // 2. 双向斜织菱形棉绳（高可读性粗棉绳：柔灰底影 -> 亮白棉绳主干 -> 纯白纤维高光）
  const drawDiamondCords = (strokeStyle: string, lineWidth: number, yOffset: number) => {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let r = 0; r < rows; r++) {
      const y0 = topY + r * cellH + yOffset;
      const yMid = y0 + cellH * 0.5;
      const y1 = y0 + cellH;
      for (let c = -1; c <= cols; c++) {
        const xLeft = c * cellW;
        const xMid = xLeft + cellW * 0.5;
        const xRight = xLeft + cellW;
        ctx.moveTo(xMid, y0);
        ctx.lineTo(xLeft, yMid);
        ctx.moveTo(xMid, y0);
        ctx.lineTo(xRight, yMid);
        ctx.moveTo(xLeft, yMid);
        ctx.lineTo(xMid, y1);
        ctx.moveTo(xRight, yMid);
        ctx.lineTo(xMid, y1);
      }
    }
    ctx.stroke();
  };

  drawDiamondCords('rgba(203, 213, 225, 0.70)', 10.8, 1.8);
  drawDiamondCords('#F8FAFC', 7.4, 0);
  drawDiamondCords('#FFFFFF', 3.6, -0.6);

  // 3. 菱形交叉绳结（饱满棉绳双结，增强近景质感与远景白色像素填充率）
  for (let r = 0; r <= rows; r++) {
    const yNode = topY + r * cellH;
    for (let c = 0; c <= cols; c++) {
      const xMid = (c + 0.5) * cellW;
      if (xMid >= -6 && xMid <= size + 6) {
        ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
        ctx.beginPath();
        ctx.arc(xMid, yNode + 1.6, 5.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(xMid, yNode, 4.4, 0, Math.PI * 2);
        ctx.fill();
      }

      if (r < rows) {
        const xEdge = c * cellW;
        const yMid = yNode + cellH * 0.5;
        ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
        ctx.beginPath();
        ctx.arc(xEdge, yMid + 1.6, 5.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(xEdge, yMid, 4.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 4. 底部收口波浪环（NBA 经典白网底沿）
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 5.6;
  for (let c = 0; c < cols; c++) {
    const cx = (c + 0.5) * cellW;
    ctx.beginPath();
    ctx.arc(cx, botY + 3, 5.8, 0, Math.PI);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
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

