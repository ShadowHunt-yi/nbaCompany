import { getPlayerPortraitUrl } from '@/data/playerMedia';
import {
  getPlayerCardTheme,
  getRatingValueColor,
  type UnifiedPlayerCardData,
} from '@/components/visuals/playerCardTheme';
import { resolveSignatureProfile } from '@/features/simcast/signatureProfiles';

/**
 * 纯 HTML5 Canvas 高清 NBA 2K27 典藏球员卡 PNG 导出器（760 × 1060 竖版典藏规格）
 * - 支持 7 阶 MyTEAM 宝石渐变切角外框、斜向 Prizm 金属光纹、球队光晕、本地真实球员头像异步绘制与 6 维评分矩阵
 * - 离线/无头环境安全降级（头像跨域或未找到时自动绘制球衣背号微章，绝不抛异常）
 */

function normalizeHex(hex: string, fallback = '#D4AF37'): string {
  const t = (hex ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(t)) return t;
  if (/^#[0-9a-fA-F]{3}$/.test(t)) {
    return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  }
  return fallback;
}

function traceChamferRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
}

function loadPortraitImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, 2500);
    img.onload = () => {
      window.clearTimeout(timer);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

export async function exportPlayerCardPng(data: UnifiedPlayerCardData): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  const W = 760;
  const H = 1060;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const theme = getPlayerCardTheme(data.ovr);
  const teamPrimary = normalizeHex(data.teamPrimaryHex, '#D4AF37');
  const sig = resolveSignatureProfile(data.englishName, data.position, data.id);

  // 1. 透明画布外框切角裁剪
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  traceChamferRect(ctx, 14, 14, W - 28, H - 28, 34);
  const borderGrad = ctx.createLinearGradient(0, 0, W, H);
  borderGrad.addColorStop(0, theme.canvasBorderStops[0]);
  borderGrad.addColorStop(0.5, theme.canvasBorderStops[1]);
  borderGrad.addColorStop(1, theme.canvasBorderStops[2]);
  ctx.fillStyle = borderGrad;
  ctx.fill();

  // 2. 内层黑曜石宝石底面
  traceChamferRect(ctx, 22, 22, W - 44, H - 44, 29);
  ctx.clip();
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, theme.canvasBgStops[0]);
  bgGrad.addColorStop(0.52, theme.canvasBgStops[1]);
  bgGrad.addColorStop(1, theme.canvasBgStops[2]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(22, 22, W - 44, H - 44);

  // 3. 球队主题体积光晕 + Prizm 斜向折射光带
  const teamGlow = ctx.createRadialGradient(W * 0.54, 340, 24, W * 0.54, 340, 390);
  teamGlow.addColorStop(0, `${teamPrimary}66`);
  teamGlow.addColorStop(0.55, `${teamPrimary}1E`);
  teamGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = teamGlow;
  ctx.fillRect(22, 22, W - 44, H - 44);

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 26;
  for (let i = -300; i < W + 400; i += 92) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - 280, H);
    ctx.stroke();
  }
  ctx.restore();

  // 4. 背景巨型水印（背号 / 英文姓氏）
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.055)';
  ctx.font = '900 220px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    data.jersey !== undefined ? `#${data.jersey}` : data.teamAbbr,
    W - 44,
    290
  );
  ctx.restore();

  // 5. 球员真实大头照（限宽防遮挡 OVR 盾牌，椭圆柔边裁剪兼容 .jpg 肖像，零生硬矩形边界）
  const portraitUrl = getPlayerPortraitUrl(data.englishName, true);
  const portraitImg = await loadPortraitImage(portraitUrl);
  const drawCardArt = (withPortrait: boolean) => {
    if (withPortrait && portraitImg && portraitImg.naturalWidth > 0 && portraitImg.naturalHeight > 0) {
      ctx.save();
      const maxDrawW = 430;
      const targetH = 475;
      const scale = Math.min(targetH / portraitImg.naturalHeight, maxDrawW / portraitImg.naturalWidth);
      const drawW = portraitImg.naturalWidth * scale;
      const drawH = portraitImg.naturalHeight * scale;
      const drawX = (W - drawW) / 2 + 12;
      const drawY = 148 + (targetH - drawH);
      // 柔和椭圆裁剪，确保 58 张 .jpg 球员肖像平滑融入 Prizm 暗背景
      ctx.beginPath();
      ctx.ellipse(W / 2 + 12, 376, Math.min(220, drawW * 0.52), 248, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(portraitImg, drawX, drawY, drawW, drawH);
      ctx.restore();
    } else {
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.font = '900 180px "Barlow Condensed", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(data.jersey !== undefined ? `#${data.jersey}` : data.teamAbbr, W / 2, 430);
      ctx.restore();
    }
  };
  drawCardArt(true);

  // 下半部过渡渐暗遮罩，保证铭牌文字极致清晰
  const fadeMask = ctx.createLinearGradient(0, 440, 0, 680);
  fadeMask.addColorStop(0, 'rgba(7,10,18,0)');
  fadeMask.addColorStop(0.55, 'rgba(7,10,18,0.82)');
  fadeMask.addColorStop(1, 'rgba(7,10,18,0.98)');
  ctx.fillStyle = fadeMask;
  ctx.fillRect(22, 440, W - 44, H - 462);

  // 6. 左上角 2K27 OVR 宝石盾牌
  ctx.save();
  traceChamferRect(ctx, 50, 54, 152, 224, 18);
  ctx.fillStyle = 'rgba(7, 10, 18, 0.86)';
  ctx.fill();
  ctx.strokeStyle = theme.borderHex;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = theme.accentHex;
  ctx.font = '800 18px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(theme.labelZh, 126, 86);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '900 84px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(String(data.ovr), 126, 166);

  ctx.fillStyle = theme.borderHex;
  ctx.font = '800 28px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(
    data.secondaryPosition ? `${data.position}/${data.secondaryPosition}` : data.position,
    126,
    208
  );

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText(
    data.jersey !== undefined ? `${data.teamAbbr} · #${data.jersey}` : data.teamAbbr,
    126,
    248
  );
  ctx.restore();

  // 7. 右上角版本与徽章计数胶囊
  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = theme.accentHex;
  ctx.font = '800 19px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(data.editionTag, W - 52, 82);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.fillText(data.serialCode, W - 52, 108);

  const badgePills: Array<{ text: string; bg: string; color: string }> = [];
  if (data.badgeCounts.legend > 0) {
    badgePills.push({ text: `LEGEND ${data.badgeCounts.legend}`, bg: 'rgba(220,38,38,0.38)', color: '#FECACA' });
  }
  if (data.badgeCounts.hof > 0) {
    badgePills.push({ text: `HOF ${data.badgeCounts.hof}`, bg: 'rgba(139,92,246,0.38)', color: '#E9D5FF' });
  }
  if (data.badgeCounts.gold > 0) {
    badgePills.push({ text: `GOLD ${data.badgeCounts.gold}`, bg: 'rgba(212,175,55,0.34)', color: '#FEF08A' });
  }
  if (badgePills.length < 3 && data.badgeCounts.silver > 0) {
    badgePills.push({ text: `SILVER ${data.badgeCounts.silver}`, bg: 'rgba(148,163,184,0.30)', color: '#E2E8F0' });
  }
  if (badgePills.length < 3 && data.badgeCounts.bronze > 0) {
    badgePills.push({ text: `BRONZE ${data.badgeCounts.bronze}`, bg: 'rgba(180,83,9,0.34)', color: '#FDBA74' });
  }
  badgePills.forEach((pill, idx) => {
    const py = 132 + idx * 40;
    ctx.fillStyle = pill.bg;
    traceChamferRect(ctx, W - 188, py, 136, 32, 6);
    ctx.fill();
    ctx.fillStyle = pill.color;
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(pill.text, W - 120, py + 22);
  });
  ctx.restore();

  // 8. 球员主铭牌与球星签名绝技条
  ctx.save();
  ctx.fillStyle = borderGrad;
  ctx.fillRect(50, 618, W - 100, 3);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F8FAFC';
  const nameFontPx = data.name.length > 10 ? 38 : data.name.length > 7 ? 46 : 54;
  ctx.font = `900 ${nameFontPx}px "Barlow Condensed", "PingFang SC", system-ui, sans-serif`;
  ctx.fillText(data.name, W / 2, 678, W - 110);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 22px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(data.englishName.toUpperCase(), W / 2, 712, W - 110);

  ctx.fillStyle = theme.accentHex;
  ctx.font = '600 21px "PingFang SC", system-ui, sans-serif';
  const subTag = sig.isSuperstar && sig.signatureTag
    ? `${data.archetype}  ·  ★ ${sig.signatureTag}`
    : `${data.teamName}  ·  ${data.archetype}`;
  ctx.fillText(subTag, W / 2, 748, W - 110);
  ctx.restore();

  // 9. 六维能力值矩阵（2K27 标准六维）
  const attrs = [
    { label: '终结', val: data.ratings.finishing },
    { label: '投射', val: data.ratings.shooting },
    { label: '组织', val: data.ratings.playmaking },
    { label: '防守', val: data.ratings.defense },
    { label: '篮板', val: data.ratings.rebounding },
    { label: '运动', val: data.ratings.athleticism },
  ];
  const boxW = 104;
  const gap = 10;
  const startX = (W - (boxW * 6 + gap * 5)) / 2;
  attrs.forEach((a, idx) => {
    const bx = startX + idx * (boxW + gap);
    const by = 782;
    traceChamferRect(ctx, bx, by, boxW, 102, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 18px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(a.label, bx + boxW / 2, by + 32);

    ctx.fillStyle = getRatingValueColor(a.val);
    ctx.font = '900 42px "Barlow Condensed", system-ui, sans-serif';
    ctx.fillText(String(a.val), bx + boxW / 2, by + 82);
  });

  // 10. 底部赛季场均数据 + 荣誉落款
  traceChamferRect(ctx, 50, 908, W - 100, 94, 12);
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.fill();
  ctx.strokeStyle = `${theme.borderHex}66`;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 30px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(
    `${data.ppg} PPG   ·   ${data.rpg} RPG   ·   ${data.apg} APG`,
    W / 2,
    950,
    W - 130
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 17px "PingFang SC", system-ui, sans-serif';
  ctx.fillText(
    `${data.rings} 冠  ·  ${data.allStars} 全明星  ·  ${data.allNbaOrMvpsLabel}  ·  DYNASTY GM 2K27 COLLECTOR EDITION`,
    W / 2,
    984,
    W - 130
  );

  ctx.restore();

  const safeSlug = (data.englishName || data.id)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  try {
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `2k27-card-${safeSlug || 'player'}-${data.ovr}.png`;
    link.href = dataUrl;
    link.click();
    return true;
  } catch {
    return false;
  }
}
