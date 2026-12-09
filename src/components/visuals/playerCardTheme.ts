import type { BadgeTier, HistoricalPlayer, Player, PlayerRatings } from '@/domain';

/**
 * NBA 2K27 MyTEAM × Panini Prizm 典藏球员卡七阶宝石稀有度体系
 * 纯数据与主题令牌层（零 DOM 依赖，可独立单测与 Canvas 导出共享）
 */
export type CardGemTierId =
  | 'dark-matter'
  | 'galaxy-opal'
  | 'pink-diamond'
  | 'diamond'
  | 'amethyst'
  | 'ruby'
  | 'gold';

export interface CardGemTheme {
  id: CardGemTierId;
  labelZh: string;
  labelEn: string;
  minOvr: number;
  /** 外框主渐变 */
  frameGradient: string;
  /** 卡面深色底层渐变 */
  surfaceGradient: string;
  /** 顶部 OVR 徽章渐变 */
  ovrBadgeGradient: string;
  /** 边框高光主色 */
  borderHex: string;
  /** 次级点缀色 */
  accentHex: string;
  /** 光晕投影色 */
  glowRgba: string;
  /** 全息流光扫色（Prism Foil） */
  foilGradient: string;
  /** 是否开启虹彩全息折射特效 */
  hasPrismaticFoil: boolean;
  /** Canvas 导出渐变止色 */
  canvasBgStops: [string, string, string];
  canvasBorderStops: [string, string, string];
}

export const CARD_GEM_THEMES: Readonly<Record<CardGemTierId, CardGemTheme>> = Object.freeze({
  'dark-matter': {
    id: 'dark-matter',
    labelZh: '暗物质',
    labelEn: 'DARK MATTER',
    minOvr: 96,
    frameGradient:
      'linear-gradient(135deg, #F43F5E 0%, #A855F7 32%, #38BDF8 64%, #FACC15 100%)',
    surfaceGradient:
      'radial-gradient(circle at 50% 22%, rgba(168,85,247,0.34) 0%, rgba(15,10,28,0.94) 52%, #07050F 100%)',
    ovrBadgeGradient: 'linear-gradient(150deg, #FB7185 0%, #9333EA 55%, #3B0764 100%)',
    borderHex: '#E879F9',
    accentHex: '#FDA4AF',
    glowRgba: 'rgba(192, 132, 252, 0.42)',
    foilGradient:
      'linear-gradient(115deg, transparent 15%, rgba(244,63,94,0.32) 34%, rgba(168,85,247,0.38) 48%, rgba(56,189,248,0.34) 62%, rgba(250,204,21,0.28) 74%, transparent 88%)',
    hasPrismaticFoil: true,
    canvasBgStops: ['#160826', '#0C0818', '#05040A'],
    canvasBorderStops: ['#F43F5E', '#A855F7', '#38BDF8'],
  },
  'galaxy-opal': {
    id: 'galaxy-opal',
    labelZh: '银河蛋白石',
    labelEn: 'GALAXY OPAL',
    minOvr: 93,
    frameGradient:
      'linear-gradient(135deg, #F8FAFC 0%, #38BDF8 34%, #E879F9 68%, #FDE047 100%)',
    surfaceGradient:
      'radial-gradient(circle at 50% 20%, rgba(56,189,248,0.28) 0%, rgba(14,22,38,0.94) 55%, #060912 100%)',
    ovrBadgeGradient: 'linear-gradient(150deg, #E0F2FE 0%, #38BDF8 45%, #6366F1 100%)',
    borderHex: '#7DD3FC',
    accentHex: '#F0ABFC',
    glowRgba: 'rgba(56, 189, 248, 0.36)',
    foilGradient:
      'linear-gradient(115deg, transparent 18%, rgba(224,242,254,0.32) 38%, rgba(56,189,248,0.34) 52%, rgba(232,121,249,0.28) 68%, transparent 86%)',
    hasPrismaticFoil: true,
    canvasBgStops: ['#0C1D33', '#0B1324', '#060811'],
    canvasBorderStops: ['#E0F2FE', '#38BDF8', '#E879F9'],
  },
  'pink-diamond': {
    id: 'pink-diamond',
    labelZh: '粉钻',
    labelEn: 'PINK DIAMOND',
    minOvr: 90,
    frameGradient:
      'linear-gradient(135deg, #FBCFE8 0%, #EC4899 45%, #BE185D 75%, #F9A8D4 100%)',
    surfaceGradient:
      'radial-gradient(circle at 50% 22%, rgba(236,72,153,0.26) 0%, rgba(24,10,22,0.95) 56%, #09060D 100%)',
    ovrBadgeGradient: 'linear-gradient(150deg, #F9A8D4 0%, #DB2777 58%, #831843 100%)',
    borderHex: '#F472B6',
    accentHex: '#FBCFE8',
    glowRgba: 'rgba(236, 72, 153, 0.34)',
    foilGradient:
      'linear-gradient(115deg, transparent 20%, rgba(244,114,182,0.28) 44%, rgba(255,255,255,0.26) 52%, rgba(219,39,119,0.22) 66%, transparent 84%)',
    hasPrismaticFoil: true,
    canvasBgStops: ['#280D1F', '#140915', '#08050B'],
    canvasBorderStops: ['#FBCFE8', '#EC4899', '#F472B6'],
  },
  diamond: {
    id: 'diamond',
    labelZh: '蓝钻',
    labelEn: 'DIAMOND',
    minOvr: 87,
    frameGradient:
      'linear-gradient(135deg, #BAE6FD 0%, #0EA5E9 45%, #1D4ED8 80%, #7DD3FC 100%)',
    surfaceGradient:
      'radial-gradient(circle at 50% 22%, rgba(14,165,233,0.26) 0%, rgba(9,19,36,0.95) 56%, #060A13 100%)',
    ovrBadgeGradient: 'linear-gradient(150deg, #7DD3FC 0%, #0284C7 55%, #1E3A8A 100%)',
    borderHex: '#38BDF8',
    accentHex: '#BAE6FD',
    glowRgba: 'rgba(14, 165, 233, 0.32)',
    foilGradient:
      'linear-gradient(115deg, transparent 22%, rgba(125,211,252,0.26) 46%, rgba(255,255,255,0.22) 54%, transparent 82%)',
    hasPrismaticFoil: true,
    canvasBgStops: ['#0A1F38', '#081324', '#050911'],
    canvasBorderStops: ['#BAE6FD', '#0EA5E9', '#3B82F6'],
  },
  amethyst: {
    id: 'amethyst',
    labelZh: '紫晶',
    labelEn: 'AMETHYST',
    minOvr: 83,
    frameGradient:
      'linear-gradient(135deg, #DDD6FE 0%, #8B5CF6 48%, #5B21B6 82%, #C4B5FD 100%)',
    surfaceGradient:
      'radial-gradient(circle at 50% 22%, rgba(139,92,246,0.24) 0%, rgba(17,12,30,0.95) 56%, #08070F 100%)',
    ovrBadgeGradient: 'linear-gradient(150deg, #C4B5FD 0%, #7C3AED 58%, #4C1D95 100%)',
    borderHex: '#A78BFA',
    accentHex: '#DDD6FE',
    glowRgba: 'rgba(139, 92, 246, 0.28)',
    foilGradient:
      'linear-gradient(115deg, transparent 25%, rgba(196,181,253,0.22) 50%, transparent 78%)',
    hasPrismaticFoil: false,
    canvasBgStops: ['#1B1130', '#100C1E', '#07060D'],
    canvasBorderStops: ['#DDD6FE', '#8B5CF6', '#A78BFA'],
  },
  ruby: {
    id: 'ruby',
    labelZh: '红宝石',
    labelEn: 'RUBY',
    minOvr: 79,
    frameGradient:
      'linear-gradient(135deg, #FCA5A5 0%, #DC2626 48%, #7F1D1D 84%, #F59E0B 100%)',
    surfaceGradient:
      'radial-gradient(circle at 50% 22%, rgba(220,38,38,0.22) 0%, rgba(24,10,13,0.95) 56%, #090609 100%)',
    ovrBadgeGradient: 'linear-gradient(150deg, #FCA5A5 0%, #DC2626 55%, #7F1D1D 100%)',
    borderHex: '#F87171',
    accentHex: '#FDE68A',
    glowRgba: 'rgba(220, 38, 38, 0.26)',
    foilGradient:
      'linear-gradient(115deg, transparent 28%, rgba(252,165,165,0.18) 50%, transparent 76%)',
    hasPrismaticFoil: false,
    canvasBgStops: ['#260D11', '#14090C', '#080507'],
    canvasBorderStops: ['#FCA5A5', '#DC2626', '#F59E0B'],
  },
  gold: {
    id: 'gold',
    labelZh: '鎏金',
    labelEn: 'GOLD',
    minOvr: 0,
    frameGradient:
      'linear-gradient(135deg, #FEF08A 0%, #D4AF37 45%, #854D0E 82%, #FDE047 100%)',
    surfaceGradient:
      'radial-gradient(circle at 50% 22%, rgba(212,175,55,0.20) 0%, rgba(16,15,14,0.96) 56%, #07080C 100%)',
    ovrBadgeGradient: 'linear-gradient(150deg, #FEF08A 0%, #CA8A04 58%, #713F12 100%)',
    borderHex: '#E5C158',
    accentHex: '#FEF08A',
    glowRgba: 'rgba(212, 175, 55, 0.24)',
    foilGradient:
      'linear-gradient(115deg, transparent 28%, rgba(254,240,138,0.18) 50%, transparent 76%)',
    hasPrismaticFoil: false,
    canvasBgStops: ['#1F190D', '#11100E', '#07080C'],
    canvasBorderStops: ['#FEF08A', '#D4AF37', '#B45309'],
  },
});

export const CARD_GEM_ORDER: readonly CardGemTierId[] = [
  'dark-matter',
  'galaxy-opal',
  'pink-diamond',
  'diamond',
  'amethyst',
  'ruby',
  'gold',
];

export function getPlayerCardGemTier(ovr: number): CardGemTierId {
  if (ovr >= 96) return 'dark-matter';
  if (ovr >= 93) return 'galaxy-opal';
  if (ovr >= 90) return 'pink-diamond';
  if (ovr >= 87) return 'diamond';
  if (ovr >= 83) return 'amethyst';
  if (ovr >= 79) return 'ruby';
  return 'gold';
}

export function getPlayerCardTheme(ovr: number): CardGemTheme {
  return CARD_GEM_THEMES[getPlayerCardGemTier(ovr)];
}

export function getRatingValueColor(val: number): string {
  if (val >= 94) return '#FDA4AF';
  if (val >= 88) return '#FDE047';
  if (val >= 82) return '#6EE7B7';
  if (val >= 75) return '#E2E8F0';
  return '#94A3B8';
}

export interface UnifiedPlayerCardData {
  id: string;
  name: string;
  englishName: string;
  ovr: number;
  pot?: number;
  position: string;
  secondaryPosition?: string;
  jersey?: number;
  age?: number;
  height?: string;
  weightKg?: number;
  archetype: string;
  teamAbbr: string;
  teamName: string;
  teamPrimaryHex: string;
  teamSecondaryHex: string;
  editionTag: string;
  eraVersionTag?: string;
  serialCode: string;
  isLegend: boolean;
  isNBA75?: boolean;
  rings: number;
  allStars: number;
  allNbaOrMvpsLabel: string;
  ratings: PlayerRatings;
  ppg: number;
  rpg: number;
  apg: number;
  fgPct?: number;
  tpPct?: number;
  badgeCounts: Record<BadgeTier, number>;
  totalBadges: number;
  topBadges: Array<{ id: string; name: string; tier: BadgeTier }>;
  hotZones?: Player['hotZones'];
  salaryText?: string;
  bioLine?: string;
  dynamicDuoName?: string;
  injuredLabel?: string;
}

const EMPTY_BADGES: Record<BadgeTier, number> = {
  legend: 0,
  hof: 0,
  gold: 0,
  silver: 0,
  bronze: 0,
};

function makeSerialCode(id: string, jersey?: number): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const num = jersey !== undefined ? String(jersey).padStart(2, '0') : String((Math.abs(h) % 99) + 1).padStart(2, '0');
  const mint = String((Math.abs(h >> 4) % 499) + 1).padStart(3, '0');
  return `#${num} · ${mint}/999`;
}

export function buildCardDataFromPlayer(
  player: Player,
  team?: { abbr: string; city: string; name: string; colors: { primary: string; secondary: string } },
  seasonLabel = '2026-27',
  salaryText?: string
): UnifiedPlayerCardData {
  const counts: Record<BadgeTier, number> = { ...EMPTY_BADGES };
  for (const t of player.traits) {
    counts[t.tier] = (counts[t.tier] ?? 0) + 1;
  }
  const tierRank: Record<BadgeTier, number> = { legend: 5, hof: 4, gold: 3, silver: 2, bronze: 1 };
  const topBadges = [...player.traits]
    .sort((a, b) => tierRank[b.tier] - tierRank[a.tier])
    .slice(0, 6)
    .map((b) => ({ id: b.id, name: b.name, tier: b.tier }));

  return {
    id: player.id,
    name: player.name,
    englishName: player.englishName,
    ovr: player.ovr,
    pot: player.pot,
    position: player.position,
    secondaryPosition: player.secondaryPosition,
    jersey: player.jersey,
    age: player.age,
    height: player.height,
    weightKg: player.weightKg,
    archetype: player.archetype,
    teamAbbr: team?.abbr ?? player.teamId,
    teamName: team ? `${team.city}${team.name}` : player.teamId,
    teamPrimaryHex: team?.colors.primary ?? '#D4AF37',
    teamSecondaryHex: team?.colors.secondary ?? '#F5E1A4',
    editionTag: player.eraVersionTag ? `${player.eraVersionTag} ERA` : `${seasonLabel} SERIES`,
    eraVersionTag: player.eraVersionTag,
    serialCode: makeSerialCode(player.id, player.jersey),
    isLegend: false,
    rings: player.rings ?? 0,
    allStars: player.allStarAppearances ?? 0,
    allNbaOrMvpsLabel: `${player.allNbaSelections ?? 0} 最佳阵`,
    ratings: player.ratings,
    ppg: player.stats.ppg,
    rpg: player.stats.rpg,
    apg: player.stats.apg,
    fgPct: player.stats.fgPct,
    tpPct: player.stats.tpPct,
    badgeCounts: counts,
    totalBadges: player.traits.length,
    topBadges,
    hotZones: player.hotZones,
    salaryText,
    bioLine: player.bio,
    dynamicDuoName: player.dynamicDuoName,
    injuredLabel: player.injury
      ? player.injury.playable
        ? `带伤 -${player.injury.ovrPenalty}`
        : `伤停 ${player.injury.gamesRemaining}场`
      : undefined,
  };
}

export function buildCardDataFromLegend(legend: HistoricalPlayer): UnifiedPlayerCardData {
  // 严格对齐 cbaConstants.ts :: buildBadgesForProfile 传奇/HOF 阶梯规则（绝不虚标 4 传奇，且 94 以下不出现传奇徽章！）
  const legendCount = legend.peakOvr >= 97 ? 3 : legend.peakOvr >= 95 ? 2 : 0;
  const hofCount = legend.peakOvr >= 96 ? 6 : legend.peakOvr >= 92 ? 4 : 3;
  const goldCount = 4;
  const silverCount = 2;
  const counts: Record<BadgeTier, number> = {
    legend: legendCount,
    hof: hofCount,
    gold: goldCount,
    silver: silverCount,
    bronze: 0,
  };

  const topBadges = (legend.signatureTraits ?? []).slice(0, 6).map((label, idx) => ({
    id: `legend-trait-${idx}`,
    name: label,
    tier: (idx < legendCount ? 'legend' : idx < legendCount + hofCount ? 'hof' : 'gold') as BadgeTier,
  }));

  return {
    id: legend.id,
    name: legend.name,
    englishName: legend.englishName,
    ovr: legend.peakOvr,
    position: legend.position,
    archetype: legend.isNBA75 ? 'NBA 75 大殿堂传奇' : '历史巅峰传奇名宿',
    // 严格采用巅峰代表球队 primaryTeamId（修复奥尼尔 LAL / 贾巴尔 LAL / 詹姆斯 LAL / 哈登 HOU / SGA OKC 等 34 位名宿错标新秀队！）
    teamAbbr: legend.primaryTeamId || legend.teamsPlayed[0] || 'NBA',
    teamName: legend.teamsPlayed.join(' / '),
    teamPrimaryHex: '#D4AF37',
    teamSecondaryHex: '#FEF08A',
    editionTag: legend.isNBA75 ? 'NBA 75 · HALL OF FAME' : `LEGENDS · ${legend.activeYears}`,
    serialCode: makeSerialCode(legend.id),
    isLegend: true,
    isNBA75: legend.isNBA75,
    rings: legend.championships,
    allStars: legend.allStars,
    allNbaOrMvpsLabel: `${legend.mvps} MVP`,
    ratings: legend.ratings,
    ppg: legend.careerPpg,
    rpg: legend.careerRpg,
    apg: legend.careerApg,
    badgeCounts: counts,
    totalBadges: legendCount + hofCount + goldCount + silverCount,
    topBadges:
      topBadges.length > 0
        ? topBadges
        : [
            { id: 'hof-signature', name: '传奇殿堂领袖', tier: legendCount > 0 ? 'legend' : 'hof' },
            { id: 'hof-clutch', name: '关键先生', tier: 'hof' },
          ],
    bioLine: legend.accoladesSummary,
  };
}
