import type { Team } from '@/domain';

export interface HistoricalFranchiseIdentity {
  abbr: string;
  city: string;
  name: string;
  arena: string;
  colors?: Team['colors'];
}

/**
 * 按历史年份还原 NBA 球队真实历史队名、城市简称、球馆与经典配色（保持规范 team.id 不变以确保选秀权/存档/代码兼容！）
 * 例如：1984–2007 OKC → 西雅图超音速（SEA）；1984–2011 BKN → 新泽西篮网（NJN）；1984–1996 WAS → 华盛顿子弹（WSB）
 */
export function getHistoricalFranchiseIdentity(
  canonicalTeamId: string,
  startYear: number
): HistoricalFranchiseIdentity | null {
  if (startYear >= 2014) return null;

  if (canonicalTeamId === 'OKC' && startYear <= 2007) {
    return {
      abbr: 'SEA',
      city: '西雅图',
      name: '超音速',
      arena: '钥匙球馆 (KeyArena)',
      colors: {
        primary: '#00653A',
        secondary: '#FFC200',
        softTint: 'rgba(0, 101, 58, 0.28)',
      },
    };
  }
  if (canonicalTeamId === 'BKN' && startYear <= 2011) {
    return {
      abbr: 'NJN',
      city: '新泽西',
      name: '篮网',
      arena: '大陆航空球馆',
      colors: {
        primary: '#002A60',
        secondary: '#CD1041',
        softTint: 'rgba(0, 42, 96, 0.28)',
      },
    };
  }
  if (canonicalTeamId === 'WAS' && startYear <= 1996) {
    return {
      abbr: 'WSB',
      city: '华盛顿',
      name: '子弹',
      arena: '首都中心球馆',
      colors: {
        primary: '#E31837',
        secondary: '#002B5C',
        softTint: 'rgba(227, 24, 55, 0.24)',
      },
    };
  }
  if (canonicalTeamId === 'MEM' && startYear <= 2000) {
    return {
      abbr: 'VAN',
      city: '温哥华',
      name: '灰熊',
      arena: '通用汽车球馆',
      colors: {
        primary: '#00B2A9',
        secondary: '#E43C40',
        softTint: 'rgba(0, 178, 169, 0.25)',
      },
    };
  }
  if (canonicalTeamId === 'SAC' && startYear <= 1984) {
    return {
      abbr: 'KCK',
      city: '堪萨斯城',
      name: '国王',
      arena: '肯珀球馆 (Kemper Arena)',
    };
  }
  if (canonicalTeamId === 'NOP' && startYear <= 2012) {
    return {
      abbr: 'NOH',
      city: '新奥尔良',
      name: '黄蜂',
      arena: '新奥尔良球馆',
      colors: {
        primary: '#00778B',
        secondary: '#FFC72C',
        softTint: 'rgba(0, 119, 139, 0.25)',
      },
    };
  }
  if (canonicalTeamId === 'CHA' && startYear >= 2004 && startYear <= 2013) {
    return {
      abbr: 'CHA',
      city: '夏洛特',
      name: '山猫',
      arena: '时代华纳有线球馆',
      colors: {
        primary: '#F26522',
        secondary: '#002B5C',
        softTint: 'rgba(242, 101, 34, 0.24)',
      },
    };
  }
  return null;
}
