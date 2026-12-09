/**
 * 纯 HTML5 Canvas 高清黑金海报导出器（1200×675，一键下载分享战报/重磅交易/王朝夺冠）
 */
export interface PosterPayload {
  kicker: string;
  title: string;
  subtitle: string;
  accentHex: string;
  seasonLabel?: string;
  highlights: Array<{ label: string; value: string }>;
  footerNote: string;
  filename: string;
}

function normalizeHexColor(input: string): string {
  const trimmed = (input ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return '#D4AF37';
}

function clipText(str: string, maxChars: number): string {
  return str.length > maxChars ? `${str.slice(0, maxChars - 1)}…` : str;
}

export function exportPosterPng(payload: PosterPayload): boolean {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // 1. 深邃黑金总经理办公室背景渐变
  const bg = ctx.createLinearGradient(0, 0, 1200, 675);
  bg.addColorStop(0, '#070A12');
  bg.addColorStop(0.55, '#0F1524');
  bg.addColorStop(1, '#090C14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 675);

  // 球队主题光晕（严格校验 6 位 HEX，避免非标准色值导致 addColorStop 抛 SyntaxError）
  const safeAccent = normalizeHexColor(payload.accentHex);
  const glow = ctx.createRadialGradient(220, 160, 20, 220, 160, 480);
  glow.addColorStop(0, `${safeAccent}44`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1200, 675);

  const goldGlow = ctx.createRadialGradient(1020, 520, 20, 1020, 520, 440);
  goldGlow.addColorStop(0, 'rgba(212,175,55,0.22)');
  goldGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = goldGlow;
  ctx.fillRect(0, 0, 1200, 675);

  // 顶部香槟金 + 球队色光带
  const bar = ctx.createLinearGradient(0, 0, 1200, 0);
  bar.addColorStop(0, safeAccent);
  bar.addColorStop(0.5, '#D4AF37');
  bar.addColorStop(1, 'rgba(212,175,55,0.15)');
  ctx.fillStyle = bar;
  ctx.fillRect(0, 0, 1200, 8);

  // 外边框
  ctx.strokeStyle = 'rgba(212,175,55,0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, 1128, 603);

  // 品牌标识
  ctx.fillStyle = '#D4AF37';
  ctx.font = 'bold 20px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(
    `${payload.seasonLabel ? `${payload.seasonLabel} · ` : ''}DYNASTY GM · NBA GENERAL MANAGER SIMULATION`,
    76,
    92,
    1048
  );

  // Kicker
  ctx.fillStyle = '#E8CC68';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(payload.kicker, 76, 148, 1048);

  // 主标题（限定 maxWidth 防止超宽中文溢出画布）
  ctx.fillStyle = '#F5F7FA';
  ctx.font = 'bold 54px "Barlow Condensed", system-ui, sans-serif';
  ctx.fillText(clipText(payload.title, 34), 76, 224, 1048);

  // 副标题
  ctx.fillStyle = '#B8C1D1';
  ctx.font = '400 24px system-ui, sans-serif';
  ctx.fillText(clipText(payload.subtitle, 52), 76, 276, 1048);

  // 高亮数据卡片（最多 3 张）
  const cards = payload.highlights.slice(0, 3);
  const cardW = 328;
  const gap = 30;
  cards.forEach((c, idx) => {
    const x = 76 + idx * (cardW + gap);
    const y = 335;
    ctx.fillStyle = 'rgba(7,10,18,0.78)';
    ctx.fillRect(x, y, cardW, 175);
    ctx.strokeStyle = 'rgba(212,175,55,0.42)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, cardW, 175);

    ctx.fillStyle = '#9AA5B8';
    ctx.font = '500 18px system-ui, sans-serif';
    ctx.fillText(clipText(c.label, 20), x + 24, y + 48, cardW - 48);

    ctx.fillStyle = '#E8CC68';
    ctx.font = 'bold 42px "Barlow Condensed", system-ui, sans-serif';
    ctx.fillText(clipText(c.value, 18), x + 24, y + 116, cardW - 48);
  });

  // 底部落款
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(76, 562, 1048, 1);
  ctx.fillStyle = '#8F9BB0';
  ctx.font = '400 18px system-ui, sans-serif';
  ctx.fillText(payload.footerNote, 76, 602, 1048);

  try {
    const link = document.createElement('a');
    link.download = payload.filename.endsWith('.png') ? payload.filename : `${payload.filename}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    return true;
  } catch {
    return false;
  }
}
