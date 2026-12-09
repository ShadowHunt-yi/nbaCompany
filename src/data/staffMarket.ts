import type { LeagueCapRules, TeamCoach, TeamStaff } from '@/domain';

const MODERN_CAP_BASELINE = 164_961_000;

/**
 * 按当年工资帽比例缩放每季职员预算（2026 年 $18M；1984 年约 $400K，彻底杜绝 1984 年 $18M 预算比整支球队工资帽高 5 倍！）
 */
export function getSeasonStaffBudget(capRules?: Pick<LeagueCapRules, 'salaryCap'>): number {
  const scale = (capRules?.salaryCap ?? MODERN_CAP_BASELINE) / MODERN_CAP_BASELINE;
  return Math.max(360_000, Math.round((18_000_000 * scale) / 10_000) * 10_000);
}

export function getCoachHiringCost(
  coach: TeamCoach,
  capRules?: Pick<LeagueCapRules, 'salaryCap'>
): number {
  const scale = (capRules?.salaryCap ?? MODERN_CAP_BASELINE) / MODERN_CAP_BASELINE;
  const modernCost = Math.round(
    (coach.synergyBonus >= 0.03 ? 9_500_000 : 7_500_000) +
      (coach.offenseGrade === 'A+' || coach.defenseGrade === 'A+' ? 1_000_000 : 0)
  );
  return Math.max(150_000, Math.round((modernCost * scale) / 10_000) * 10_000);
}

export function getStaffHiringCost(
  grade: string,
  capRules?: Pick<LeagueCapRules, 'salaryCap'>
): number {
  const scale = (capRules?.salaryCap ?? MODERN_CAP_BASELINE) / MODERN_CAP_BASELINE;
  const modernCost = grade === 'A+' ? 6_500_000 : grade === 'A' ? 4_500_000 : 2_500_000;
  return Math.max(80_000, Math.round((modernCost * scale) / 10_000) * 10_000);
}

/**
 * 自由市场教练与医疗/球探团队雇佣池
 */
export const FREE_AGENT_COACHES: TeamCoach[] = [
  {
    name: '迈克尔·马龙',
    englishName: 'Michael Malone',
    specialtyLabel: '冠军级内外传切教头',
    offenseGrade: 'A+',
    defenseGrade: 'A-',
    developmentGrade: 'A',
    preferredOffense: 'motion',
    preferredDefense: 'drop-coverage',
    synergyBonus: 0.031,
    philosophy: '2023 总冠军名帅，极擅挖掘中锋策应潜力并打造高凝聚力更衣室。',
  },
  {
    name: '汤姆·锡伯杜',
    englishName: 'Tom Thibodeau',
    specialtyLabel: '极度铁血防守宗师',
    offenseGrade: 'B+',
    defenseGrade: 'A+',
    developmentGrade: 'B+',
    preferredOffense: 'pick-and-roll',
    preferredDefense: 'pack-paint',
    synergyBonus: 0.03,
    philosophy: '将常规赛当抢七打的防守狂人，全队护框与篮板拼抢拉满（注意控制主力体能）。',
  },
  {
    name: '泰勒·詹金斯',
    englishName: 'Taylor Jenkins',
    specialtyLabel: '现代极速快攻与养成名帅',
    offenseGrade: 'A',
    defenseGrade: 'A-',
    developmentGrade: 'A+',
    preferredOffense: 'seven-seconds',
    preferredDefense: 'switch-everything',
    synergyBonus: 0.029,
    philosophy: '极擅培养年轻新星与构建全联盟最快转换反击节奏。',
  },
  {
    name: '迈克·布登霍尔泽',
    englishName: 'Mike Budenholzer',
    specialtyLabel: '常规赛魔球空间大师',
    offenseGrade: 'A+',
    defenseGrade: 'A-',
    developmentGrade: 'B+',
    preferredOffense: 'pace-and-space',
    preferredDefense: 'drop-coverage',
    synergyBonus: 0.03,
    philosophy: '两届最佳教练兼总冠军主帅，五外空间三分与沉退护框的教科书级代表。',
  },
  {
    name: '弗兰克·沃格尔',
    englishName: 'Frank Vogel',
    specialtyLabel: '总冠军护框联防专家',
    offenseGrade: 'B',
    defenseGrade: 'A+',
    developmentGrade: 'B+',
    preferredOffense: 'post-centric',
    preferredDefense: 'drop-coverage',
    synergyBonus: 0.028,
    philosophy: '2020 湖人总冠军主帅，能迅速将任何内线改造成顶级禁飞区防守核心。',
  },
];

export const FREE_AGENT_DOCTORS: TeamStaff['headDoctor'][] = [
  { name: '菲尼克斯传奇神医组', grade: 'A+', recoveryBonus: 10, injuryReduction: 0.38 },
  { name: '斯坦福运动医学总监', grade: 'A', recoveryBonus: 8, injuryReduction: 0.31 },
  { name: '欧洲体能康复首席专家', grade: 'A-', recoveryBonus: 7, injuryReduction: 0.27 },
];

export const FREE_AGENT_SCOUTS: TeamStaff['headScout'][] = [
  { name: '俄城选秀大师首席球探', grade: 'A+', scoutBoost: 35 },
  { name: '欧洲国际球探总监', grade: 'A', scoutBoost: 28 },
];
