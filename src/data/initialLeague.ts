import { normalizeRotationMinutes } from '@/domain';
import type {
  BirdRights,
  DraftPick,
  DraftProspect,
  InboxMessage,
  LeagueState,
  OffenseScheme,
  Player,
  PlayerHotZones,
  PlayerInjury,
  PlayerRatings,
  PlayerRole,
  PlayerTendencies,
  PlayerTrait,
  Position,
  ScheduledGame,
  Team,
} from '@/domain';
import { buildBadgesForProfile, CBA_2026_27 } from './cbaConstants';
import { buildOfficial2K27PlayerBadges } from './playerBadges2K27';
import { REAL_BENCH_CATALOG } from './realBenchCatalog';
import { INITIAL_TEAMS } from './teams';
import { generateFreeAgentPool } from '@/engine/freeAgency';
import { canPlayerPlaySlot } from '@/engine/tacticsFit';
import {
  buildFull82Schedule,
  DEFAULT_LEAGUE_RECORDS,
  generateOwnerGoals,
} from '@/engine/livingLeague';

interface StarSpec {
  id: string;
  name: string;
  englishName: string;
  pos: Position;
  secPos?: Position;
  age: number;
  ovr: number;
  pot: number;
  salaryM: number;
  years: number;
  jersey: number;
  height: string;
  weightKg: number;
  traits: string[];
  ntc?: boolean;
  kicker?: number;
  oneYearBird?: boolean;
  isRFA?: boolean;
  bird?: BirdRights;
  duoWith?: string;
  duoName?: string;
  bio?: string;
}

/** 2026–27 现役标志球星定制六维画像（如 41 岁老将詹姆斯、38 岁库里/杜兰特、31 岁约基奇/字母哥，与 2010/2015/2018 历史巅峰版本形成鲜明跨年代区分！） */
const MODERN_ICON_RATINGS_2026: Record<string, PlayerRatings> = {
  'lebron-james': { finishing: 86, shooting: 88, playmaking: 93, defense: 76, rebounding: 82, athleticism: 75 },
  'stephen-curry': { finishing: 82, shooting: 99, playmaking: 90, defense: 74, rebounding: 67, athleticism: 80 },
  'kevin-durant': { finishing: 88, shooting: 96, playmaking: 83, defense: 81, rebounding: 80, athleticism: 78 },
  'james-harden': { finishing: 78, shooting: 87, playmaking: 94, defense: 71, rebounding: 74, athleticism: 74 },
  'nikola-jokic': { finishing: 97, shooting: 89, playmaking: 98, defense: 82, rebounding: 97, athleticism: 79 },
  giannis: { finishing: 99, shooting: 73, playmaking: 89, defense: 92, rebounding: 96, athleticism: 96 },
  'luka-doncic': { finishing: 92, shooting: 92, playmaking: 98, defense: 75, rebounding: 86, athleticism: 86 },
  'victor-wembanyama': { finishing: 93, shooting: 85, playmaking: 81, defense: 99, rebounding: 96, athleticism: 93 },
  'kawhi-leonard': { finishing: 87, shooting: 91, playmaking: 79, defense: 91, rebounding: 80, athleticism: 80 },
  'anthony-davis': { finishing: 94, shooting: 76, playmaking: 75, defense: 97, rebounding: 96, athleticism: 87 },
  'kyrie-irving': { finishing: 90, shooting: 93, playmaking: 89, defense: 74, rebounding: 66, athleticism: 83 },
  sga: { finishing: 96, shooting: 90, playmaking: 91, defense: 89, rebounding: 76, athleticism: 94 },
  'jimmy-butler': { finishing: 85, shooting: 80, playmaking: 85, defense: 86, rebounding: 76, athleticism: 78 },
  'paul-george': { finishing: 82, shooting: 89, playmaking: 81, defense: 84, rebounding: 75, athleticism: 77 },
};

function makeRatings(ovr: number, pos: Position, seed: number, age?: number): PlayerRatings {
  const jitter = (offset: number) => ((seed * 17 + offset * 31) % 7) - 3;
  const clamp = (n: number) => Math.max(45, Math.min(99, Math.round(n)));
  const vetAthPenalty = age !== undefined && age >= 35 ? Math.min(14, (age - 34) * 2.4) : 0;
  let base: PlayerRatings;
  switch (pos) {
    case 'PG':
      base = {
        finishing: clamp(ovr - 2 + jitter(1)),
        shooting: clamp(ovr + 2 + jitter(2)),
        playmaking: clamp(ovr + 5 + jitter(3)),
        defense: clamp(ovr - 5 + jitter(4)),
        rebounding: clamp(ovr - 18 + jitter(5)),
        athleticism: clamp(ovr + 1 + jitter(6) - vetAthPenalty),
      };
      break;
    case 'SG':
      base = {
        finishing: clamp(ovr + 1 + jitter(1)),
        shooting: clamp(ovr + 4 + jitter(2)),
        playmaking: clamp(ovr - 4 + jitter(3)),
        defense: clamp(ovr - 2 + jitter(4)),
        rebounding: clamp(ovr - 12 + jitter(5)),
        athleticism: clamp(ovr + 3 + jitter(6) - vetAthPenalty),
      };
      break;
    case 'SF':
      base = {
        finishing: clamp(ovr + 1 + jitter(1)),
        shooting: clamp(ovr + 1 + jitter(2)),
        playmaking: clamp(ovr - 4 + jitter(3)),
        defense: clamp(ovr + 2 + jitter(4)),
        rebounding: clamp(ovr - 5 + jitter(5)),
        athleticism: clamp(ovr + 2 + jitter(6) - vetAthPenalty),
      };
      break;
    case 'PF':
      base = {
        finishing: clamp(ovr + 3 + jitter(1)),
        shooting: clamp(ovr - 3 + jitter(2)),
        playmaking: clamp(ovr - 9 + jitter(3)),
        defense: clamp(ovr + 3 + jitter(4)),
        rebounding: clamp(ovr + 4 + jitter(5)),
        athleticism: clamp(ovr + 1 + jitter(6) - vetAthPenalty),
      };
      break;
    case 'C':
      base = {
        finishing: clamp(ovr + 4 + jitter(1)),
        shooting: clamp(ovr - 10 + jitter(2)),
        playmaking: clamp(ovr - 12 + jitter(3)),
        defense: clamp(ovr + 5 + jitter(4)),
        rebounding: clamp(ovr + 7 + jitter(5)),
        athleticism: clamp(ovr - 4 + jitter(6) - vetAthPenalty),
      };
      break;
  }
  return base;
}

function makeStats(ovr: number, pos: Position, role: PlayerRole) {
  const scale =
    role === 'franchise' ? 1.0 : role === 'starter' ? 0.72 : role === 'sixth-man' ? 0.58 : 0.36;
  const ppg = Number(Math.max(4.2, ((ovr - 62) * 0.85 + 6) * scale).toFixed(1));
  const rpg = Number(
    Math.max(
      1.5,
      (pos === 'C' ? 11.2 : pos === 'PF' ? 8.4 : pos === 'SF' ? 5.8 : 3.9) * (0.55 + scale * 0.5)
    ).toFixed(1)
  );
  const apg = Number(
    Math.max(
      0.8,
      (pos === 'PG' ? 8.1 : pos === 'SG' ? 4.4 : pos === 'SF' ? 3.5 : 2.3) * (0.45 + scale * 0.6)
    ).toFixed(1)
  );
  return {
    gp: 24,
    mpg: Number(Math.min(37.5, Math.max(12.5, 14 + scale * 22)).toFixed(1)),
    ppg,
    rpg,
    apg,
    spg: Number((0.6 + (ovr - 70) * 0.03 * scale).toFixed(1)),
    bpg: Number(((pos === 'C' || pos === 'PF' ? 1.4 : 0.45) * (0.5 + scale * 0.6)).toFixed(1)),
    fgPct: Number(Math.min(64.5, 43.5 + (pos === 'C' ? 11 : 0) + (ovr - 75) * 0.35).toFixed(1)),
    tpPct: Number(Math.min(44.8, (pos === 'C' ? 30.5 : 35.8) + (ovr - 75) * 0.28).toFixed(1)),
    ftPct: Number(Math.min(92.5, (pos === 'C' ? 74.0 : 81.5) + (ovr - 75) * 0.25).toFixed(1)),
  };
}

/**
 * 2026–27 赛季最新真实格局 30 队核心阵容（截至 2026 年 12 月）
 * 涵盖 2026 休赛期重磅流转：字母哥加盟热火、杰伦布朗&詹姆斯齐聚76人、乔治加盟凯尔特人、
 * 鲍尔赴森林狼、莫兰特赴开拓者、伦纳德回归猛龙、波津加盟勇士、沃克凯斯勒入驻湖人、
 * 浓眉与特雷杨携手2026状元迪班萨坐镇奇才、2025状元弗拉格领军独行侠等。
 */
const TEAM_CORE_ROSTERS: Record<string, StarSpec[]> = {
  LAL: [
    {
      id: 'luka-doncic', name: '卢卡·东契奇', englishName: 'Luka Doncic', pos: 'PG', secPos: 'SG', age: 27, ovr: 97, pot: 98,
      salaryM: 52.8, years: 4, jersey: 77, height: '2.01m', weightKg: 104,
      traits: ['floor_general', 'clutch', 'pnr_maestro'], bird: 'full', duoWith: 'austin-reaves', duoName: '洛城后场双引擎',
      bio: '詹姆斯离队后正式独掌紫金王朝大旗，东契奇以场均准三双数据与无解挡拆统治洛杉矶进攻。',
    },
    {
      id: 'austin-reaves', name: '奥斯汀·里夫斯', englishName: 'Austin Reaves', pos: 'SG', secPos: 'PG', age: 28, ovr: 86, pot: 87,
      salaryM: 28.5, years: 4, jersey: 15, height: '1.96m', weightKg: 89,
      traits: ['pnr_maestro', 'clutch'], bird: 'full', duoWith: 'luka-doncic', duoName: '洛城后场双引擎',
      bio: '晋升紫金军团二当家，造犯规技巧与末节大心脏完美分担东契奇持球压力。',
    },
    {
      id: 'walker-kessler', name: '沃克·凯斯勒', englishName: 'Walker Kessler', pos: 'C', age: 25, ovr: 84, pot: 87,
      salaryM: 22.0, years: 4, jersey: 24, height: '2.13m', weightKg: 111,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'full',
      bio: '2026 休赛期重磅补强的禁区门神，为湖人筑起顶级护框与东契奇空接终结点。',
    },
    {
      id: 'collin-sexton', name: '科林·塞克斯顿', englishName: 'Collin Sexton', pos: 'SG', secPos: 'PG', age: 27, ovr: 82, pot: 83,
      salaryM: 19.5, years: 2, jersey: 2, height: '1.91m', weightKg: 86,
      traits: ['slasher', 'spark_plug'], bird: 'full',
      bio: '永不知疲倦的突击手，为湖人替补与快攻节奏注入强悍得分冲击力。',
    },
    {
      id: 'matisse-thybulle', name: '马蒂斯·赛布尔', englishName: 'Matisse Thybulle', pos: 'SF', secPos: 'SG', age: 29, ovr: 79, pot: 79,
      salaryM: 12.2, years: 2, jersey: 4, height: '1.96m', weightKg: 91,
      traits: ['lockdown', 'three_and_d'], bird: 'full',
    },
    {
      id: 'jake-laravia', name: '杰克·拉拉维亚', englishName: 'Jake LaRavia', pos: 'PF', secPos: 'SF', age: 25, ovr: 79, pot: 83,
      salaryM: 11.4, years: 3, jersey: 12, height: '2.03m', weightKg: 107,
      traits: ['three_and_d'], bird: 'early',
    },
  ],
  PHI: [
    {
      id: 'joel-embiid', name: '乔尔·恩比德', englishName: 'Joel Embiid', pos: 'C', age: 32, ovr: 94, pot: 94,
      salaryM: 59.5, years: 3, jersey: 21, height: '2.13m', weightKg: 127,
      traits: ['rim_protector', 'slasher', 'deadeye'], bird: 'full', duoWith: 'jaylen-brown', duoName: '费城银河战舰',
      bio: '坐镇费城四巨头内线核心，健康出战仍是全联盟最难防守的禁区怪兽。',
    },
    {
      id: 'jaylen-brown', name: '杰伦·布朗', englishName: 'Jaylen Brown', pos: 'SG', secPos: 'SF', age: 30, ovr: 92, pot: 92,
      salaryM: 57.1, years: 3, jersey: 7, height: '1.98m', weightKg: 101,
      traits: ['slasher', 'lockdown', 'clutch'], bird: 'full', duoWith: 'joel-embiid', duoName: '费城银河战舰',
      bio: '2026 休赛期震撼东部的重磅交易主角，离开波士顿加盟费城组成超级争冠锋线。',
    },
    {
      id: 'tyrese-maxey', name: '泰瑞斯·马克西', englishName: 'Tyrese Maxey', pos: 'PG', secPos: 'SG', age: 26, ovr: 91, pot: 93,
      salaryM: 40.9, years: 3, jersey: 0, height: '1.88m', weightKg: 91,
      traits: ['slasher', 'deadeye', 'clutch'], bird: 'full',
    },
    {
      id: 'lebron-james', name: '勒布朗·詹姆斯', englishName: 'LeBron James', pos: 'PF', secPos: 'SF', age: 41, ovr: 89, pot: 89,
      salaryM: 32.5, years: 1, jersey: 23, height: '2.06m', weightKg: 113,
      traits: ['floor_general', 'clutch', 'locker_leader'], ntc: true, bird: 'non',
      bio: '41 岁历史得分王于 2026 夏天告别湖人空降费城，携带稀缺交易否决权（NTC）全力冲击生涯第五冠。',
    },
    {
      id: 'jared-mccain', name: '贾里德·麦凯恩', englishName: 'Jared McCain', pos: 'SG', age: 22, ovr: 83, pot: 88,
      salaryM: 4.4, years: 2, jersey: 20, height: '1.91m', weightKg: 88,
      traits: ['deadeye', 'spark_plug'], bird: 'early',
    },
    {
      id: 'kelly-oubre', name: '凯利·乌布雷', englishName: 'Kelly Oubre Jr.', pos: 'SF', age: 30, ovr: 79, pot: 79,
      salaryM: 10.8, years: 2, jersey: 9, height: '2.01m', weightKg: 92,
      traits: ['slasher'], bird: 'full',
    },
  ],
  BOS: [
    {
      id: 'jayson-tatum', name: '杰森·塔图姆', englishName: 'Jayson Tatum', pos: 'PF', secPos: 'SF', age: 28, ovr: 96, pot: 96,
      salaryM: 58.4, years: 4, jersey: 0, height: '2.03m', weightKg: 95,
      traits: ['clutch', 'deadeye', 'lockdown'], bird: 'full', duoWith: 'paul-george', duoName: '波士顿新锋线双煞',
      bio: '在布朗离队后扛起波士顿绝对领袖大任，搭档保罗·乔治与怀特延续 18 冠豪门竞争力。',
    },
    {
      id: 'paul-george', name: '保罗·乔治', englishName: 'Paul George', pos: 'SF', secPos: 'SG', age: 36, ovr: 86, pot: 86,
      salaryM: 54.1, years: 2, jersey: 8, height: '2.03m', weightKg: 100,
      traits: ['three_and_d', 'deadeye'], kicker: 10, bird: 'early', duoWith: 'jayson-tatum', duoName: '波士顿新锋线双煞',
      bio: '在 2026 休赛期东区重磅互换中加盟绿军，以老辣侧翼投射与单防辅佐塔图姆。',
    },
    {
      id: 'derrick-white', name: '德里克·怀特', englishName: 'Derrick White', pos: 'PG', secPos: 'SG', age: 32, ovr: 87, pot: 87,
      salaryM: 30.2, years: 3, jersey: 9, height: '1.93m', weightKg: 86,
      traits: ['lockdown', 'three_and_d', 'clutch'], bird: 'full',
    },
    {
      id: 'mitchell-robinson', name: '米切尔·罗宾逊', englishName: 'Mitchell Robinson', pos: 'C', age: 28, ovr: 82, pot: 83,
      salaryM: 15.8, years: 3, jersey: 23, height: '2.13m', weightKg: 109,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'none',
      bio: '2026 自由市场 3 年 4740 万美元重磅签约，极大补强波士顿前场篮板与护框高度。',
    },
    {
      id: 'payton-pritchard', name: '佩顿·普理查德', englishName: 'Payton Pritchard', pos: 'PG', age: 28, ovr: 82, pot: 83,
      salaryM: 8.2, years: 2, jersey: 11, height: '1.85m', weightKg: 88,
      traits: ['spark_plug', 'deadeye'], bird: 'full',
    },
    {
      id: 'neemias-queta', name: '内米亚斯·克塔', englishName: 'Neemias Queta', pos: 'C', age: 27, ovr: 78, pot: 80,
      salaryM: 6.5, years: 2, jersey: 88, height: '2.13m', weightKg: 112,
      traits: ['glass_cleaner'], bird: 'full',
    },
  ],
  MIA: [
    {
      id: 'giannis', name: '扬尼斯·阿德托昆博', englishName: 'Giannis Antetokounmpo', pos: 'PF', secPos: 'C', age: 31, ovr: 97, pot: 97,
      salaryM: 58.5, years: 2, jersey: 34, height: '2.11m', weightKg: 110,
      traits: ['slasher', 'rim_protector', 'locker_leader'], bird: 'full', duoWith: 'bam-adebayo', duoName: '南海滩禁飞双塔',
      bio: '2026 休赛期最震撼交易主角！离开雄鹿加盟迈阿密热火，与阿德巴约铸造联盟最恐怖防守前场。',
    },
    {
      id: 'bam-adebayo', name: '巴姆·阿德巴约', englishName: 'Bam Adebayo', pos: 'C', secPos: 'PF', age: 29, ovr: 89, pot: 89,
      salaryM: 51.2, years: 3, jersey: 13, height: '2.06m', weightKg: 116,
      traits: ['lockdown', 'rim_protector', 'locker_leader'], bird: 'full', duoWith: 'giannis', duoName: '南海滩禁飞双塔',
    },
    {
      id: 'andrew-wiggins', name: '安德鲁·威金斯', englishName: 'Andrew Wiggins', pos: 'SF', age: 31, ovr: 82, pot: 82,
      salaryM: 30.2, years: 1, jersey: 22, height: '2.01m', weightKg: 89,
      traits: ['three_and_d', 'lockdown'], bird: 'full',
    },
    {
      id: 'bobby-portis', name: '鲍比·波蒂斯', englishName: 'Bobby Portis', pos: 'PF', age: 31, ovr: 80, pot: 80,
      salaryM: 14.5, years: 2, jersey: 9, height: '2.08m', weightKg: 113,
      traits: ['spark_plug', 'glass_cleaner'], bird: 'full',
    },
    {
      id: 'nikola-jovic', name: '尼古拉·约维奇', englishName: 'Nikola Jovic', pos: 'PF', secPos: 'SF', age: 23, ovr: 80, pot: 85,
      salaryM: 14.0, years: 4, jersey: 5, height: '2.08m', weightKg: 93,
      traits: ['deadeye'], bird: 'full',
    },
    {
      id: 'davion-mitchell', name: '戴维恩·米切尔', englishName: 'Davion Mitchell', pos: 'PG', age: 28, ovr: 78, pot: 79,
      salaryM: 11.0, years: 3, jersey: 45, height: '1.83m', weightKg: 92,
      traits: ['lockdown'], bird: 'early',
    },
  ],
  MIL: [
    {
      id: 'tyler-herro', name: '泰勒·希罗', englishName: 'Tyler Herro', pos: 'SG', secPos: 'PG', age: 26, ovr: 88, pot: 89,
      salaryM: 33.0, years: 1, jersey: 14, height: '1.96m', weightKg: 88,
      traits: ['deadeye', 'clutch'], bird: 'full', duoWith: 'myles-turner', duoName: '密城新空间核心',
      bio: '在字母哥交易中重返家乡威斯康星州，扛起后字母哥时代雄鹿的外线主攻大旗。',
    },
    {
      id: 'myles-turner', name: '迈尔斯·特纳', englishName: 'Myles Turner', pos: 'C', age: 30, ovr: 85, pot: 85,
      salaryM: 27.5, years: 3, jersey: 33, height: '2.11m', weightKg: 113,
      traits: ['rim_protector', 'three_and_d'], bird: 'early', duoWith: 'tyler-herro', duoName: '密城新空间核心',
    },
    {
      id: 'kelel-ware', name: '克莱尔·韦尔', englishName: "Kel'el Ware", pos: 'C', secPos: 'PF', age: 22, ovr: 83, pot: 89,
      salaryM: 4.7, years: 2, jersey: 7, height: '2.13m', weightKg: 104,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'early',
    },
    {
      id: 'jaime-jaquez', name: '海梅·哈克斯', englishName: 'Jaime Jaquez Jr.', pos: 'SF', age: 25, ovr: 81, pot: 84,
      salaryM: 5.9, years: 1, jersey: 11, height: '1.98m', weightKg: 102,
      traits: ['slasher'], isRFA: true, bird: 'full',
    },
    {
      id: 'brayden-burries', name: '布雷登·伯里斯', englishName: 'Brayden Burries', pos: 'SG', age: 19, ovr: 80, pot: 89,
      salaryM: 6.4, years: 4, jersey: 5, height: '1.96m', weightKg: 93,
      traits: ['slasher', 'spark_plug'], bird: 'none',
      bio: '2026 届第 10 顺位新锐，强壮后场突破手。',
    },
    {
      id: 'kyle-kuzma', name: '凯尔·库兹马', englishName: 'Kyle Kuzma', pos: 'PF', age: 31, ovr: 80, pot: 80,
      salaryM: 20.3, years: 1, jersey: 18, height: '2.06m', weightKg: 100,
      traits: ['slasher'], oneYearBird: true, bird: 'full',
    },
  ],
  OKC: [
    {
      id: 'sga', name: '谢伊·吉尔杰斯-亚历山大', englishName: 'Shai Gilgeous-Alexander', pos: 'PG', secPos: 'SG', age: 28, ovr: 97, pot: 98,
      salaryM: 54.0, years: 5, jersey: 2, height: '1.98m', weightKg: 88,
      traits: ['clutch', 'slasher', 'lockdown'], bird: 'full', duoWith: 'jalen-williams', duoName: '雷霆双核风暴',
      bio: '常规赛 MVP，率领全联盟深度最恐怖、选秀资产最雄厚的俄城王朝候选。',
    },
    {
      id: 'jalen-williams', name: '杰伦·威廉姆斯', englishName: 'Jalen Williams', pos: 'SF', secPos: 'SG', age: 25, ovr: 90, pot: 93,
      salaryM: 41.2, years: 5, jersey: 8, height: '1.96m', weightKg: 96,
      traits: ['slasher', 'lockdown', 'clutch'], bird: 'full', duoWith: 'sga', duoName: '雷霆双核风暴',
    },
    {
      id: 'chet-holmgren', name: '切特·霍姆格伦', englishName: 'Chet Holmgren', pos: 'PF', secPos: 'C', age: 24, ovr: 90, pot: 94,
      salaryM: 41.2, years: 5, jersey: 7, height: '2.16m', weightKg: 94,
      traits: ['rim_protector', 'three_and_d'], bird: 'full',
    },
    {
      id: 'isaiah-hartenstein', name: '以赛亚·哈尔滕施泰因', englishName: 'Isaiah Hartenstein', pos: 'C', age: 28, ovr: 83, pot: 84,
      salaryM: 28.5, years: 1, jersey: 55, height: '2.13m', weightKg: 113,
      traits: ['glass_cleaner', 'rim_protector'], bird: 'early',
    },
    {
      id: 'cason-wallace', name: '卡森·华莱士', englishName: 'Cason Wallace', pos: 'SG', secPos: 'PG', age: 23, ovr: 82, pot: 86,
      salaryM: 7.4, years: 1, jersey: 22, height: '1.93m', weightKg: 88,
      traits: ['lockdown', 'three_and_d'], isRFA: true, bird: 'full',
    },
    {
      id: 'alex-caruso', name: '亚历克斯·卡鲁索', englishName: 'Alex Caruso', pos: 'SG', secPos: 'PG', age: 32, ovr: 81, pot: 81,
      salaryM: 19.6, years: 3, jersey: 9, height: '1.96m', weightKg: 84,
      traits: ['lockdown', 'locker_leader'], bird: 'full',
    },
  ],
  NYK: [
    {
      id: 'jalen-brunson', name: '杰伦·布伦森', englishName: 'Jalen Brunson', pos: 'PG', age: 30, ovr: 94, pot: 94,
      salaryM: 37.8, years: 4, jersey: 11, height: '1.88m', weightKg: 86,
      traits: ['clutch', 'pnr_maestro', 'locker_leader'], bird: 'full', duoWith: 'karl-anthony-towns', duoName: '花园卫冕双煞',
      bio: '2026 总决赛 MVP，率尼克斯时隔 53 年捧起总冠军奖杯，本季全力冲刺两连冠。',
    },
    {
      id: 'karl-anthony-towns', name: '卡尔-安东尼·唐斯', englishName: 'Karl-Anthony Towns', pos: 'C', secPos: 'PF', age: 31, ovr: 91, pot: 91,
      salaryM: 57.1, years: 2, jersey: 32, height: '2.13m', weightKg: 112,
      traits: ['deadeye', 'glass_cleaner'], bird: 'full', duoWith: 'jalen-brunson', duoName: '花园卫冕双煞',
    },
    {
      id: 'og-anunoby', name: 'OG·阿奴诺比', englishName: 'OG Anunoby', pos: 'SF', secPos: 'PF', age: 29, ovr: 86, pot: 86,
      salaryM: 42.5, years: 3, jersey: 8, height: '2.01m', weightKg: 109,
      traits: ['lockdown', 'three_and_d'], bird: 'full',
    },
    {
      id: 'mikal-bridges', name: '米卡尔·布里奇斯', englishName: 'Mikal Bridges', pos: 'SG', secPos: 'SF', age: 30, ovr: 85, pot: 85,
      salaryM: 36.2, years: 4, jersey: 25, height: '1.98m', weightKg: 95,
      traits: ['three_and_d', 'lockdown'], bird: 'full',
    },
    {
      id: 'josh-hart', name: '约什·哈特', englishName: 'Josh Hart', pos: 'PF', secPos: 'SF', age: 31, ovr: 82, pot: 82,
      salaryM: 20.9, years: 2, jersey: 3, height: '1.93m', weightKg: 98,
      traits: ['glass_cleaner', 'locker_leader'], bird: 'full',
    },
    {
      id: 'miles-mcbride', name: '迈尔斯·麦克布莱德', englishName: 'Miles McBride', pos: 'PG', age: 26, ovr: 79, pot: 82,
      salaryM: 4.5, years: 1, jersey: 2, height: '1.85m', weightKg: 88,
      traits: ['spark_plug', 'three_and_d'], bird: 'full',
    },
  ],
  SAS: [
    {
      id: 'victor-wembanyama', name: '维克托·文班亚马', englishName: 'Victor Wembanyama', pos: 'C', secPos: 'PF', age: 22, ovr: 97, pot: 99,
      salaryM: 16.9, years: 1, jersey: 1, height: '2.24m', weightKg: 107,
      traits: ['rim_protector', 'clutch', 'lockdown'], isRFA: true, bird: 'full', duoWith: 'deaaron-fox', duoName: '银黑闪电双塔',
      bio: '2026 总决赛亚军核心，攻防覆盖全场的划时代独角兽，正迈向联盟第一人王座。',
    },
    {
      id: 'deaaron-fox', name: '达龙·福克斯', englishName: "De'Aaron Fox", pos: 'PG', age: 28, ovr: 90, pot: 90,
      salaryM: 49.5, years: 4, jersey: 4, height: '1.91m', weightKg: 84,
      traits: ['clutch', 'slasher', 'pnr_maestro'], bird: 'full', duoWith: 'victor-wembanyama', duoName: '银黑闪电双塔',
    },
    {
      id: 'stephon-castle', name: '斯蒂芬·卡斯尔', englishName: 'Stephon Castle', pos: 'SG', secPos: 'PG', age: 22, ovr: 86, pot: 92,
      salaryM: 10.1, years: 2, jersey: 5, height: '1.98m', weightKg: 98,
      traits: ['lockdown', 'slasher'], bird: 'early',
    },
    {
      id: 'devin-vassell', name: '德文·瓦塞尔', englishName: 'Devin Vassell', pos: 'SF', secPos: 'SG', age: 26, ovr: 83, pot: 85,
      salaryM: 27.0, years: 3, jersey: 24, height: '1.96m', weightKg: 91,
      traits: ['deadeye'], bird: 'full',
    },
    {
      id: 'julian-champagnie', name: '朱利安·尚帕尼', englishName: 'Julian Champagnie', pos: 'PF', secPos: 'SF', age: 25, ovr: 79, pot: 81,
      salaryM: 6.5, years: 2, jersey: 30, height: '2.01m', weightKg: 98,
      traits: ['three_and_d'], bird: 'full',
    },
    {
      id: 'jeremy-sochan', name: '杰里米·索汉', englishName: 'Jeremy Sochan', pos: 'PF', age: 23, ovr: 80, pot: 84,
      salaryM: 18.0, years: 4, jersey: 10, height: '2.03m', weightKg: 104,
      traits: ['lockdown', 'glass_cleaner'], bird: 'full',
    },
  ],
  DEN: [
    {
      id: 'nikola-jokic', name: '尼古拉·约基奇', englishName: 'Nikola Jokic', pos: 'C', age: 31, ovr: 98, pot: 98,
      salaryM: 59.0, years: 2, jersey: 15, height: '2.11m', weightKg: 129,
      traits: ['floor_general', 'clutch', 'glass_cleaner'], bird: 'full', duoWith: 'jamal-murray', duoName: '高原二人转',
      bio: '三届 MVP 得主，当代最无解的高位进攻中枢与历史级策应大师。',
    },
    {
      id: 'jamal-murray', name: '贾马尔·穆雷', englishName: 'Jamal Murray', pos: 'PG', age: 29, ovr: 88, pot: 88,
      salaryM: 50.1, years: 3, jersey: 27, height: '1.93m', weightKg: 98,
      traits: ['clutch', 'pnr_maestro'], bird: 'full', duoWith: 'nikola-jokic', duoName: '高原二人转',
    },
    {
      id: 'cameron-johnson', name: '卡梅隆·约翰逊', englishName: 'Cameron Johnson', pos: 'SF', age: 30, ovr: 83, pot: 83,
      salaryM: 23.1, years: 1, jersey: 23, height: '2.03m', weightKg: 95,
      traits: ['deadeye', 'three_and_d'], bird: 'full',
      bio: '顶替小波特出任掘金空间锋线，更均衡的防守与超高性价比三分火力。',
    },
    {
      id: 'aaron-gordon', name: '阿隆·戈登', englishName: 'Aaron Gordon', pos: 'PF', secPos: 'SF', age: 31, ovr: 84, pot: 84,
      salaryM: 31.9, years: 3, jersey: 32, height: '2.03m', weightKg: 107,
      traits: ['slasher', 'lockdown'], bird: 'full',
    },
    {
      id: 'christian-braun', name: '克里斯蒂安·布劳恩', englishName: 'Christian Braun', pos: 'SG', secPos: 'SF', age: 25, ovr: 82, pot: 85,
      salaryM: 22.0, years: 4, jersey: 0, height: '1.98m', weightKg: 100,
      traits: ['three_and_d', 'slasher'], bird: 'full',
    },
    {
      id: 'peyton-watson', name: '佩顿·沃特森', englishName: 'Peyton Watson', pos: 'SF', age: 24, ovr: 79, pot: 84,
      salaryM: 12.5, years: 3, jersey: 8, height: '2.03m', weightKg: 91,
      traits: ['rim_protector'], bird: 'full',
    },
  ],
  GSW: [
    {
      id: 'stephen-curry', name: '斯蒂芬·库里', englishName: 'Stephen Curry', pos: 'PG', age: 38, ovr: 93, pot: 93,
      salaryM: 62.6, years: 1, jersey: 30, height: '1.88m', weightKg: 84,
      traits: ['deadeye', 'clutch', 'floor_general'], bird: 'full', duoWith: 'kristaps-porzingis', duoName: '湾区空间双炮',
      bio: '历史三分王与勇士王朝图腾，联手波尔津吉斯与格林为生涯尾声再战冲冠。',
    },
    {
      id: 'kristaps-porzingis', name: '克里斯塔普斯·波尔津吉斯', englishName: 'Kristaps Porzingis', pos: 'C', secPos: 'PF', age: 31, ovr: 86, pot: 86,
      salaryM: 32.5, years: 2, jersey: 8, height: '2.18m', weightKg: 109,
      traits: ['rim_protector', 'deadeye'], bird: 'full', duoWith: 'stephen-curry', duoName: '湾区空间双炮',
      bio: '2026–27 赛季坐镇勇士五号位，为库里拉开前所未有的外线挡拆空间与禁区护框。',
    },
    {
      id: 'jimmy-butler', name: '吉米·巴特勒', englishName: 'Jimmy Butler', pos: 'SF', secPos: 'PF', age: 37, ovr: 87, pot: 87,
      salaryM: 56.8, years: 1, jersey: 10, height: '2.01m', weightKg: 104,
      traits: ['clutch', 'lockdown', 'locker_leader'], bird: 'full',
    },
    {
      id: 'draymond-green', name: '德雷蒙德·格林', englishName: 'Draymond Green', pos: 'PF', secPos: 'C', age: 36, ovr: 81, pot: 81,
      salaryM: 27.6, years: 1, jersey: 23, height: '1.98m', weightKg: 104,
      traits: ['lockdown', 'rim_protector', 'floor_general'], bird: 'full',
    },
    {
      id: 'brandin-podziemski', name: '布兰丁·波杰姆斯基', englishName: 'Brandin Podziemski', pos: 'SG', age: 23, ovr: 81, pot: 85,
      salaryM: 5.7, years: 1, jersey: 2, height: '1.96m', weightKg: 93,
      traits: ['spark_plug', 'glass_cleaner'], isRFA: true, bird: 'full',
    },
    {
      id: 'yaxel-lendeborg', name: '亚克塞尔·伦德伯格', englishName: 'Yaxel Lendeborg', pos: 'PF', age: 23, ovr: 78, pot: 84,
      salaryM: 5.9, years: 4, jersey: 15, height: '2.06m', weightKg: 104,
      traits: ['glass_cleaner', 'three_and_d'], bird: 'none',
    },
  ],
  HOU: [
    {
      id: 'kevin-durant', name: '凯文·杜兰特', englishName: 'Kevin Durant', pos: 'SF', secPos: 'PF', age: 38, ovr: 92, pot: 92,
      salaryM: 54.7, years: 2, jersey: 7, height: '2.11m', weightKg: 109,
      traits: ['deadeye', 'clutch', 'slasher'], kicker: 10, bird: 'full', duoWith: 'alperen-sengun', duoName: '航天城死神双轴',
      bio: '历史级得分死神领衔休斯顿青年军，以关键球干拔终结火箭重返西决之梦。',
    },
    {
      id: 'alperen-sengun', name: '阿尔佩伦·申京', englishName: 'Alperen Sengun', pos: 'C', age: 24, ovr: 90, pot: 93,
      salaryM: 36.6, years: 4, jersey: 28, height: '2.11m', weightKg: 110,
      traits: ['floor_general', 'glass_cleaner'], bird: 'full', duoWith: 'kevin-durant', duoName: '航天城死神双轴',
    },
    {
      id: 'amen-thompson', name: '阿门·汤普森', englishName: 'Amen Thompson', pos: 'SG', secPos: 'SF', age: 23, ovr: 88, pot: 94,
      salaryM: 12.3, years: 1, jersey: 1, height: '2.01m', weightKg: 91,
      traits: ['lockdown', 'slasher'], isRFA: true, bird: 'full',
    },
    {
      id: 'jabari-smith-jr', name: '小贾巴里·史密斯', englishName: 'Jabari Smith Jr.', pos: 'PF', age: 23, ovr: 83, pot: 87,
      salaryM: 25.0, years: 5, jersey: 10, height: '2.11m', weightKg: 100,
      traits: ['three_and_d'], bird: 'full',
    },
    {
      id: 'fred-vanvleet', name: '弗雷德·范弗里特', englishName: 'Fred VanVleet', pos: 'PG', age: 32, ovr: 81, pot: 81,
      salaryM: 26.5, years: 2, jersey: 5, height: '1.83m', weightKg: 89,
      traits: ['locker_leader', 'pnr_maestro'], bird: 'full',
    },
    {
      id: 'reed-sheppard', name: '里德·谢泼德', englishName: 'Reed Sheppard', pos: 'SG', secPos: 'PG', age: 22, ovr: 81, pot: 87,
      salaryM: 11.1, years: 2, jersey: 15, height: '1.88m', weightKg: 84,
      traits: ['deadeye', 'spark_plug'], bird: 'early',
    },
  ],
  DAL: [
    {
      id: 'cooper-flagg', name: '库珀·弗拉格', englishName: 'Cooper Flagg', pos: 'SF', secPos: 'PF', age: 20, ovr: 90, pot: 98,
      salaryM: 14.5, years: 3, jersey: 32, height: '2.06m', weightKg: 93,
      traits: ['lockdown', 'slasher', 'clutch'], bird: 'early', duoWith: 'kyrie-irving', duoName: '达拉斯新老王牌',
      bio: '2025 届状元兼 2025–26 年度最佳新秀！浓眉离队后全面接管达拉斯攻防体系的超级天才。',
    },
    {
      id: 'kyrie-irving', name: '凯里·欧文', englishName: 'Kyrie Irving', pos: 'PG', secPos: 'SG', age: 34, ovr: 89, pot: 89,
      salaryM: 43.2, years: 3, jersey: 11, height: '1.88m', weightKg: 88,
      traits: ['clutch', 'deadeye', 'slasher'], kicker: 10, bird: 'full', duoWith: 'cooper-flagg', duoName: '达拉斯新老王牌',
    },
    {
      id: 'pj-washington', name: 'PJ·华盛顿', englishName: 'P.J. Washington', pos: 'PF', age: 28, ovr: 81, pot: 82,
      salaryM: 17.5, years: 3, jersey: 25, height: '2.01m', weightKg: 104,
      traits: ['three_and_d'], bird: 'full',
    },
    {
      id: 'daniel-gafford', name: '丹尼尔·加福德', englishName: 'Daniel Gafford', pos: 'C', age: 28, ovr: 82, pot: 83,
      salaryM: 16.5, years: 3, jersey: 21, height: '2.08m', weightKg: 106,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'full',
    },
    {
      id: 'max-christie', name: '马克斯·克里斯蒂', englishName: 'Max Christie', pos: 'SG', age: 23, ovr: 80, pot: 85,
      salaryM: 8.3, years: 2, jersey: 0, height: '1.96m', weightKg: 86,
      traits: ['three_and_d', 'lockdown'], bird: 'full',
    },
    {
      id: 'khris-middleton', name: '克里斯·米德尔顿', englishName: 'Khris Middleton', pos: 'SF', age: 35, ovr: 79, pot: 79,
      salaryM: 22.0, years: 1, jersey: 22, height: '2.01m', weightKg: 101,
      traits: ['clutch', 'locker_leader'], oneYearBird: true, bird: 'full',
    },
  ],
  WAS: [
    {
      id: 'anthony-davis', name: '安东尼·戴维斯', englishName: 'Anthony Davis', pos: 'C', secPos: 'PF', age: 33, ovr: 93, pot: 93,
      salaryM: 58.5, years: 2, jersey: 3, height: '2.08m', weightKg: 115,
      traits: ['rim_protector', 'glass_cleaner', 'slasher'], kicker: 15, bird: 'full', duoWith: 'trae-young', duoName: '华盛顿空接重炮',
      bio: '2026 年 2 月从独行侠交易加盟奇才，个人场均仍砍 25+10，同时也是交易截止日前全联盟最受瞩目的重磅筹码。',
    },
    {
      id: 'trae-young', name: '特雷·杨', englishName: 'Trae Young', pos: 'PG', age: 28, ovr: 89, pot: 89,
      salaryM: 48.9, years: 1, jersey: 11, height: '1.85m', weightKg: 74,
      traits: ['floor_general', 'pnr_maestro', 'clutch'], bird: 'full', duoWith: 'anthony-davis', duoName: '华盛顿空接重炮',
    },
    {
      id: 'aj-dybantsa', name: 'AJ·迪班萨', englishName: 'AJ Dybantsa', pos: 'SF', secPos: 'SG', age: 19, ovr: 86, pot: 98,
      salaryM: 14.0, years: 4, jersey: 7, height: '2.06m', weightKg: 95,
      traits: ['slasher', 'clutch', 'lockdown'], bird: 'none',
      bio: '2026 届超级状元，天赋直指超级巨星上限，奇才未来十年的真正门面。',
    },
    {
      id: 'alex-sarr', name: '亚历克斯·萨尔', englishName: 'Alex Sarr', pos: 'PF', secPos: 'C', age: 21, ovr: 83, pot: 90,
      salaryM: 12.4, years: 2, jersey: 20, height: '2.13m', weightKg: 102,
      traits: ['rim_protector', 'lockdown'], bird: 'early',
    },
    {
      id: 'bilal-coulibaly', name: '比拉尔·库利巴利', englishName: 'Bilal Coulibaly', pos: 'SF', age: 22, ovr: 82, pot: 88,
      salaryM: 9.2, years: 1, jersey: 0, height: '2.03m', weightKg: 88,
      traits: ['lockdown', 'slasher'], isRFA: true, bird: 'full',
    },
    {
      id: 'bub-carrington', name: '卡尔顿·卡林顿', englishName: 'Carlton Carrington', pos: 'PG', age: 21, ovr: 79, pot: 85,
      salaryM: 4.9, years: 2, jersey: 8, height: '1.93m', weightKg: 86,
      traits: ['pnr_maestro'], bird: 'early',
    },
  ],
  MIN: [
    {
      id: 'anthony-edwards', name: '安东尼·爱德华兹', englishName: 'Anthony Edwards', pos: 'SG', age: 25, ovr: 95, pot: 97,
      salaryM: 48.9, years: 3, jersey: 5, height: '1.93m', weightKg: 102,
      traits: ['slasher', 'clutch', 'lockdown'], bird: 'full', duoWith: 'lamelo-ball', duoName: '明尼苏达华丽双枪',
      bio: '新生代美国篮球门面，2026 夏天迎来拉梅洛·鲍尔搭档后场，进攻想象力炸裂全联盟。',
    },
    {
      id: 'lamelo-ball', name: '拉梅洛·鲍尔', englishName: 'LaMelo Ball', pos: 'PG', age: 25, ovr: 89, pot: 92,
      salaryM: 40.7, years: 3, jersey: 1, height: '2.01m', weightKg: 82,
      traits: ['floor_general', 'deadeye'], bird: 'full', duoWith: 'anthony-edwards', duoName: '明尼苏达华丽双枪',
      bio: '2026 休赛期重磅交易空降明尼苏达，与爱德华兹组成联盟最具观赏性的天才后场。',
    },
    {
      id: 'rudy-gobert', name: '鲁迪·戈贝尔', englishName: 'Rudy Gobert', pos: 'C', age: 34, ovr: 85, pot: 85,
      salaryM: 36.5, years: 2, jersey: 27, height: '2.16m', weightKg: 117,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'full',
    },
    {
      id: 'jaden-mcdaniels', name: '杰登·麦克丹尼尔斯', englishName: 'Jaden McDaniels', pos: 'SF', age: 26, ovr: 83, pot: 86,
      salaryM: 26.2, years: 3, jersey: 3, height: '2.06m', weightKg: 84,
      traits: ['lockdown', 'three_and_d'], bird: 'full',
    },
    {
      id: 'donte-divincenzo', name: '唐特·迪温琴佐', englishName: 'Donte DiVincenzo', pos: 'SG', age: 29, ovr: 80, pot: 80,
      salaryM: 12.6, years: 1, jersey: 0, height: '1.93m', weightKg: 92,
      traits: ['deadeye', 'three_and_d'], bird: 'full',
    },
    {
      id: 'josh-green', name: '约什·格林', englishName: 'Josh Green', pos: 'SF', age: 26, ovr: 78, pot: 80,
      salaryM: 14.7, years: 1, jersey: 10, height: '1.96m', weightKg: 91,
      traits: ['three_and_d'], bird: 'full',
    },
  ],
  CHA: [
    {
      id: 'brandon-miller', name: '布兰登·米勒', englishName: 'Brandon Miller', pos: 'SF', secPos: 'SG', age: 24, ovr: 88, pot: 93,
      salaryM: 15.1, years: 1, jersey: 24, height: '2.01m', weightKg: 91,
      traits: ['deadeye', 'clutch'], isRFA: true, bird: 'full', duoWith: 'naz-reid', duoName: '夏洛特锋线新核',
    },
    {
      id: 'naz-reid', name: '纳兹·里德', englishName: 'Naz Reid', pos: 'C', secPos: 'PF', age: 27, ovr: 84, pot: 85,
      salaryM: 23.5, years: 4, jersey: 11, height: '2.06m', weightKg: 120,
      traits: ['spark_plug', 'deadeye'], bird: 'full', duoWith: 'brandon-miller', duoName: '夏洛特锋线新核',
    },
    {
      id: 'miles-bridges', name: '迈尔斯·布里奇斯', englishName: 'Miles Bridges', pos: 'PF', age: 28, ovr: 82, pot: 82,
      salaryM: 22.8, years: 1, jersey: 0, height: '2.01m', weightKg: 102,
      traits: ['slasher'], bird: 'full',
    },
    {
      id: 'tidjane-salaun', name: '蒂贾内·萨朗', englishName: 'Tidjane Salaun', pos: 'PF', age: 21, ovr: 79, pot: 87,
      salaryM: 8.2, years: 2, jersey: 31, height: '2.06m', weightKg: 94,
      traits: ['three_and_d'], bird: 'early',
    },
    {
      id: 'tre-mann', name: '特雷·曼恩', englishName: 'Tre Mann', pos: 'PG', age: 25, ovr: 79, pot: 82,
      salaryM: 11.0, years: 3, jersey: 23, height: '1.91m', weightKg: 81,
      traits: ['spark_plug'], bird: 'full',
    },
    {
      id: 'nick-smith-jr', name: '尼克·史密斯二世', englishName: 'Nick Smith Jr.', pos: 'SG', age: 22, ovr: 77, pot: 83,
      salaryM: 4.9, years: 1, jersey: 8, height: '1.91m', weightKg: 84,
      traits: ['deadeye'], isRFA: true, bird: 'full',
    },
  ],
  POR: [
    {
      id: 'ja-morant', name: '贾·莫兰特', englishName: 'Ja Morant', pos: 'PG', age: 27, ovr: 91, pot: 92,
      salaryM: 42.2, years: 2, jersey: 12, height: '1.88m', weightKg: 79,
      traits: ['slasher', 'clutch', 'pnr_maestro'], bird: 'full', duoWith: 'shaedon-sharpe', duoName: '撕裂之城飞人双枪',
      bio: '2026 休赛期转战波特兰，与夏普联手打造全联盟最炸裂的空中冲击后场。',
    },
    {
      id: 'shaedon-sharpe', name: '谢登·夏普', englishName: 'Shaedon Sharpe', pos: 'SG', age: 23, ovr: 85, pot: 91,
      salaryM: 28.0, years: 4, jersey: 17, height: '1.96m', weightKg: 91,
      traits: ['slasher', 'spark_plug'], bird: 'full', duoWith: 'ja-morant', duoName: '撕裂之城飞人双枪',
    },
    {
      id: 'deni-avdija', name: '德尼·阿夫迪亚', englishName: 'Deni Avdija', pos: 'SF', secPos: 'PF', age: 25, ovr: 84, pot: 87,
      salaryM: 13.1, years: 2, jersey: 8, height: '2.06m', weightKg: 95,
      traits: ['slasher', 'lockdown'], bird: 'full',
    },
    {
      id: 'jrue-holiday', name: '朱·霍勒迪', englishName: 'Jrue Holiday', pos: 'PG', secPos: 'SG', age: 36, ovr: 82, pot: 82,
      salaryM: 34.8, years: 2, jersey: 4, height: '1.93m', weightKg: 93,
      traits: ['lockdown', 'locker_leader'], bird: 'full',
    },
    {
      id: 'donovan-clingan', name: '多诺万·克林根', englishName: 'Donovan Clingan', pos: 'C', age: 22, ovr: 82, pot: 87,
      salaryM: 7.5, years: 2, jersey: 23, height: '2.18m', weightKg: 127,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'early',
    },
    {
      id: 'toumani-camara', name: '图马尼·卡马拉', englishName: 'Toumani Camara', pos: 'PF', age: 26, ovr: 81, pot: 84,
      salaryM: 14.0, years: 4, jersey: 33, height: '2.01m', weightKg: 100,
      traits: ['lockdown', 'three_and_d'], bird: 'full',
    },
  ],
  MEM: [
    {
      id: 'jaren-jackson-jr', name: '小贾伦·杰克逊', englishName: 'Jaren Jackson Jr.', pos: 'PF', secPos: 'C', age: 27, ovr: 89, pot: 90,
      salaryM: 45.0, years: 4, jersey: 13, height: '2.08m', weightKg: 110,
      traits: ['rim_protector', 'three_and_d'], bird: 'full', duoWith: 'cameron-boozer', duoName: '孟菲斯新铁血双塔',
    },
    {
      id: 'cameron-boozer', name: '卡梅隆·布泽尔', englishName: 'Cameron Boozer', pos: 'PF', secPos: 'C', age: 19, ovr: 85, pot: 95,
      salaryM: 11.4, years: 4, jersey: 12, height: '2.06m', weightKg: 107,
      traits: ['glass_cleaner', 'slasher'], bird: 'none', duoWith: 'jaren-jackson-jr', duoName: '孟菲斯新铁血双塔',
      bio: '2026 届探花秀，接棒莫兰特时代成为孟菲斯新一代攻防基石。',
    },
    {
      id: 'jerami-grant', name: '杰拉米·格兰特', englishName: 'Jerami Grant', pos: 'SF', age: 32, ovr: 81, pot: 81,
      salaryM: 34.2, years: 2, jersey: 9, height: '2.01m', weightKg: 95,
      traits: ['three_and_d'], bird: 'full',
    },
    {
      id: 'dangelo-russell', name: '丹吉洛·拉塞尔', englishName: "D'Angelo Russell", pos: 'PG', age: 30, ovr: 80, pot: 80,
      salaryM: 18.5, years: 2, jersey: 1, height: '1.91m', weightKg: 88,
      traits: ['pnr_maestro', 'deadeye'], bird: 'early',
    },
    {
      id: 'zach-edey', name: '扎克·伊迪', englishName: 'Zach Edey', pos: 'C', age: 24, ovr: 82, pot: 86,
      salaryM: 6.3, years: 2, jersey: 14, height: '2.24m', weightKg: 138,
      traits: ['glass_cleaner', 'rim_protector'], bird: 'early',
    },
    {
      id: 'jaylen-wells', name: '杰伦·韦尔斯', englishName: 'Jaylen Wells', pos: 'SF', age: 23, ovr: 80, pot: 84,
      salaryM: 2.3, years: 2, jersey: 0, height: '2.01m', weightKg: 93,
      traits: ['three_and_d'], bird: 'early',
    },
  ],
  TOR: [
    {
      id: 'kawhi-leonard', name: '科怀·伦纳德', englishName: 'Kawhi Leonard', pos: 'SF', secPos: 'PF', age: 35, ovr: 90, pot: 90,
      salaryM: 50.3, years: 1, jersey: 2, height: '2.01m', weightKg: 102,
      traits: ['lockdown', 'clutch', 'deadeye'], bird: 'full', duoWith: 'scottie-barnes', duoName: '北境双爪封锁',
      bio: '2026 休赛期重返多伦多！2019 冠军英雄回归携手巴恩斯，再现北境窒息侧翼防守。',
    },
    {
      id: 'scottie-barnes', name: '斯科蒂·巴恩斯', englishName: 'Scottie Barnes', pos: 'PF', secPos: 'SF', age: 25, ovr: 89, pot: 93,
      salaryM: 41.7, years: 4, jersey: 4, height: '2.01m', weightKg: 108,
      traits: ['floor_general', 'lockdown'], bird: 'full', duoWith: 'kawhi-leonard', duoName: '北境双爪封锁',
    },
    {
      id: 'rj-barrett', name: 'RJ·巴雷特', englishName: 'RJ Barrett', pos: 'SG', secPos: 'SF', age: 26, ovr: 84, pot: 86,
      salaryM: 29.6, years: 1, jersey: 9, height: '1.98m', weightKg: 97,
      traits: ['slasher'], bird: 'full',
    },
    {
      id: 'immanuel-quickley', name: '伊曼纽尔·奎克利', englishName: 'Immanuel Quickley', pos: 'PG', age: 27, ovr: 82, pot: 84,
      salaryM: 32.5, years: 3, jersey: 5, height: '1.88m', weightKg: 86,
      traits: ['deadeye', 'spark_plug'], bird: 'full',
    },
    {
      id: 'jakob-poeltl', name: '雅各布·珀尔特尔', englishName: 'Jakob Poeltl', pos: 'C', age: 31, ovr: 81, pot: 81,
      salaryM: 19.5, years: 1, jersey: 19, height: '2.13m', weightKg: 111,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'full',
    },
    {
      id: 'ochai-agbaji', name: '奥柴·阿巴吉', englishName: 'Ochai Agbaji', pos: 'SG', age: 26, ovr: 78, pot: 81,
      salaryM: 11.5, years: 3, jersey: 30, height: '1.96m', weightKg: 98,
      traits: ['three_and_d'], bird: 'full',
    },
  ],
  LAC: [
    {
      id: 'james-harden', name: '詹姆斯·哈登', englishName: 'James Harden', pos: 'PG', age: 37, ovr: 87, pot: 87,
      salaryM: 39.2, years: 2, jersey: 1, height: '1.96m', weightKg: 100,
      traits: ['pnr_maestro', 'floor_general'], bird: 'full', duoWith: 'brandon-ingram', duoName: '直觉巨蛋双枪',
    },
    {
      id: 'brandon-ingram', name: '布兰登·英格拉姆', englishName: 'Brandon Ingram', pos: 'SF', age: 29, ovr: 87, pot: 87,
      salaryM: 40.0, years: 3, jersey: 3, height: '2.03m', weightKg: 86,
      traits: ['clutch', 'deadeye'], kicker: 15, bird: 'full', duoWith: 'james-harden', duoName: '直觉巨蛋双枪',
      bio: '在伦纳德重返猛龙的交易中空降快船，与哈登、祖巴茨撑起直觉巨蛋全新进攻架构。',
    },
    {
      id: 'ivica-zubac', name: '伊维察·祖巴茨', englishName: 'Ivica Zubac', pos: 'C', age: 29, ovr: 85, pot: 85,
      salaryM: 19.5, years: 2, jersey: 40, height: '2.13m', weightKg: 109,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'full',
    },
    {
      id: 'norman-powell', name: '诺曼·鲍威尔', englishName: 'Norman Powell', pos: 'SG', age: 33, ovr: 83, pot: 83,
      salaryM: 22.0, years: 2, jersey: 24, height: '1.91m', weightKg: 98,
      traits: ['deadeye', 'spark_plug'], bird: 'full',
    },
    {
      id: 'gradey-dick', name: '格雷迪·迪克', englishName: 'Gradey Dick', pos: 'SG', age: 23, ovr: 80, pot: 85,
      salaryM: 7.1, years: 1, jersey: 14, height: '2.01m', weightKg: 93,
      traits: ['deadeye'], isRFA: true, bird: 'full',
    },
    {
      id: 'brook-lopez', name: '布鲁克·洛佩斯', englishName: 'Brook Lopez', pos: 'C', age: 38, ovr: 78, pot: 78,
      salaryM: 11.2, years: 1, jersey: 11, height: '2.16m', weightKg: 128,
      traits: ['rim_protector', 'deadeye'], oneYearBird: true, bird: 'non',
    },
  ],
  CLE: [
    {
      id: 'donovan-mitchell', name: '多诺万·米切尔', englishName: 'Donovan Mitchell', pos: 'SG', age: 30, ovr: 93, pot: 93,
      salaryM: 49.6, years: 2, jersey: 45, height: '1.91m', weightKg: 98,
      traits: ['clutch', 'slasher', 'deadeye'], bird: 'full', duoWith: 'evan-mobley', duoName: '克城内外双星',
    },
    {
      id: 'evan-mobley', name: '埃文·莫布里', englishName: 'Evan Mobley', pos: 'PF', secPos: 'C', age: 25, ovr: 91, pot: 94,
      salaryM: 46.4, years: 4, jersey: 4, height: '2.11m', weightKg: 98,
      traits: ['rim_protector', 'lockdown'], bird: 'full', duoWith: 'donovan-mitchell', duoName: '克城内外双星',
    },
    {
      id: 'darius-garland', name: '达里厄斯·加兰', englishName: 'Darius Garland', pos: 'PG', age: 26, ovr: 87, pot: 89,
      salaryM: 42.2, years: 2, jersey: 10, height: '1.85m', weightKg: 87,
      traits: ['pnr_maestro', 'deadeye'], bird: 'full',
    },
    {
      id: 'jarrett-allen', name: '贾勒特·阿伦', englishName: 'Jarrett Allen', pos: 'C', age: 28, ovr: 85, pot: 85,
      salaryM: 28.0, years: 3, jersey: 31, height: '2.06m', weightKg: 110,
      traits: ['rim_protector', 'glass_cleaner'], bird: 'full',
    },
    {
      id: 'deandre-hunter', name: '德安德烈·亨特', englishName: "De'Andre Hunter", pos: 'SF', age: 29, ovr: 82, pot: 82,
      salaryM: 24.9, years: 1, jersey: 12, height: '2.03m', weightKg: 100,
      traits: ['three_and_d'], bird: 'full',
    },
    {
      id: 'max-strus', name: '马克斯·斯特鲁斯', englishName: 'Max Strus', pos: 'SG', age: 30, ovr: 78, pot: 78,
      salaryM: 16.7, years: 1, jersey: 1, height: '1.96m', weightKg: 98,
      traits: ['deadeye'], bird: 'full',
    },
  ],
  ORL: [
    {
      id: 'paolo-banchero', name: '保罗·班凯罗', englishName: 'Paolo Banchero', pos: 'PF', secPos: 'SF', age: 24, ovr: 92, pot: 95,
      salaryM: 41.2, years: 5, jersey: 5, height: '2.08m', weightKg: 113,
      traits: ['clutch', 'slasher', 'floor_general'], bird: 'full', duoWith: 'franz-wagner', duoName: '奥兰多魔术双翼',
    },
    {
      id: 'franz-wagner', name: '弗朗茨·瓦格纳', englishName: 'Franz Wagner', pos: 'SF', secPos: 'SG', age: 25, ovr: 90, pot: 92,
      salaryM: 41.7, years: 4, jersey: 22, height: '2.08m', weightKg: 100,
      traits: ['slasher', 'lockdown'], bird: 'full', duoWith: 'paolo-banchero', duoName: '奥兰多魔术双翼',
    },
    {
      id: 'desmond-bane', name: '德斯蒙德·贝恩', englishName: 'Desmond Bane', pos: 'SG', age: 28, ovr: 86, pot: 86,
      salaryM: 39.4, years: 3, jersey: 3, height: '1.96m', weightKg: 98,
      traits: ['deadeye', 'three_and_d'], bird: 'full',
    },
    {
      id: 'jalen-suggs', name: '杰伦·萨格斯', englishName: 'Jalen Suggs', pos: 'PG', secPos: 'SG', age: 25, ovr: 85, pot: 87,
      salaryM: 32.4, years: 4, jersey: 4, height: '1.96m', weightKg: 93,
      traits: ['lockdown', 'three_and_d'], bird: 'full',
    },
    {
      id: 'wendell-carter', name: '温德尔·卡特', englishName: 'Wendell Carter Jr.', pos: 'C', age: 27, ovr: 80, pot: 81,
      salaryM: 18.1, years: 3, jersey: 34, height: '2.08m', weightKg: 122,
      traits: ['glass_cleaner'], bird: 'full',
    },
    {
      id: 'jonathan-isaac', name: '乔纳森·艾萨克', englishName: 'Jonathan Isaac', pos: 'PF', age: 29, ovr: 79, pot: 79,
      salaryM: 14.5, years: 3, jersey: 1, height: '2.08m', weightKg: 104,
      traits: ['rim_protector', 'lockdown'], bird: 'full',
    },
  ],
  IND: [
    {
      id: 'tyrese-haliburton', name: '泰瑞斯·哈利伯顿', englishName: 'Tyrese Haliburton', pos: 'PG', age: 26, ovr: 91, pot: 93,
      salaryM: 48.9, years: 3, jersey: 0, height: '1.96m', weightKg: 84,
      traits: ['floor_general', 'pnr_maestro', 'clutch'], bird: 'full', duoWith: 'pascal-siakam', duoName: '印城极速引擎',
    },
    {
      id: 'pascal-siakam', name: '帕斯卡尔·西亚卡姆', englishName: 'Pascal Siakam', pos: 'PF', age: 32, ovr: 88, pot: 88,
      salaryM: 48.9, years: 2, jersey: 43, height: '2.03m', weightKg: 111,
      traits: ['slasher', 'locker_leader'], bird: 'full', duoWith: 'tyrese-haliburton', duoName: '印城极速引擎',
    },
    {
      id: 'andrew-nembhard', name: '安德鲁·内姆布哈德', englishName: 'Andrew Nembhard', pos: 'SG', secPos: 'PG', age: 26, ovr: 83, pot: 85,
      salaryM: 19.5, years: 2, jersey: 2, height: '1.93m', weightKg: 87,
      traits: ['lockdown', 'clutch'], bird: 'full',
    },
    {
      id: 'bennedict-mathurin', name: '本尼迪克特·马瑟林', englishName: 'Bennedict Mathurin', pos: 'SG', age: 24, ovr: 82, pot: 86,
      salaryM: 21.5, years: 4, jersey: 6, height: '1.96m', weightKg: 95,
      traits: ['slasher', 'spark_plug'], bird: 'full',
    },
    {
      id: 'aaron-nesmith', name: '阿隆·内史密斯', englishName: 'Aaron Nesmith', pos: 'SF', age: 27, ovr: 80, pot: 81,
      salaryM: 11.0, years: 1, jersey: 23, height: '1.96m', weightKg: 98,
      traits: ['three_and_d'], bird: 'full',
    },
    {
      id: 'obi-toppin', name: '奥比·托平', englishName: 'Obi Toppin', pos: 'PF', age: 28, ovr: 79, pot: 79,
      salaryM: 15.0, years: 2, jersey: 1, height: '2.06m', weightKg: 100,
      traits: ['slasher', 'spark_plug'], bird: 'full',
    },
  ],
  DET: [
    {
      id: 'cade-cunningham', name: '凯德·坎宁安', englishName: 'Cade Cunningham', pos: 'PG', age: 25, ovr: 92, pot: 95,
      salaryM: 46.4, years: 4, jersey: 2, height: '1.98m', weightKg: 100,
      traits: ['floor_general', 'clutch', 'pnr_maestro'], bird: 'full', duoWith: 'jalen-duren', duoName: '汽车城新双煞',
    },
    {
      id: 'jalen-duren', name: '杰伦·杜伦', englishName: 'Jalen Duren', pos: 'C', age: 23, ovr: 85, pot: 89,
      salaryM: 28.0, years: 4, jersey: 0, height: '2.08m', weightKg: 113,
      traits: ['glass_cleaner', 'rim_protector'], bird: 'full', duoWith: 'cade-cunningham', duoName: '汽车城新双煞',
    },
    {
      id: 'jaden-ivey', name: '杰登·艾维', englishName: 'Jaden Ivey', pos: 'SG', age: 24, ovr: 83, pot: 87,
      salaryM: 24.5, years: 4, jersey: 23, height: '1.93m', weightKg: 88,
      traits: ['slasher'], bird: 'full',
    },
    {
      id: 'ausar-thompson', name: '奥萨尔·汤普森', englishName: 'Ausar Thompson', pos: 'SF', age: 23, ovr: 84, pot: 89,
      salaryM: 11.1, years: 1, jersey: 9, height: '1.98m', weightKg: 93,
      traits: ['lockdown'], isRFA: true, bird: 'full',
    },
    {
      id: 'duncan-robinson', name: '邓肯·罗宾逊', englishName: 'Duncan Robinson', pos: 'SF', age: 32, ovr: 78, pot: 78,
      salaryM: 14.2, years: 2, jersey: 55, height: '2.01m', weightKg: 98,
      traits: ['deadeye'], bird: 'early',
    },
    {
      id: 'ron-holland', name: '罗恩·霍兰德', englishName: 'Ron Holland II', pos: 'SF', age: 21, ovr: 80, pot: 87,
      salaryM: 9.1, years: 2, jersey: 5, height: '2.03m', weightKg: 93,
      traits: ['slasher', 'lockdown'], bird: 'early',
    },
  ],
  PHX: [
    {
      id: 'devin-booker', name: '德文·布克', englishName: 'Devin Booker', pos: 'SG', secPos: 'PG', age: 30, ovr: 93, pot: 93,
      salaryM: 57.1, years: 4, jersey: 1, height: '1.98m', weightKg: 93,
      traits: ['deadeye', 'clutch', 'pnr_maestro'], bird: 'full', duoWith: 'dejounte-murray', duoName: '凤凰城铁血后场',
    },
    {
      id: 'dejounte-murray', name: '德章泰·穆雷', englishName: 'Dejounte Murray', pos: 'PG', age: 30, ovr: 85, pot: 85,
      salaryM: 32.8, years: 2, jersey: 5, height: '1.96m', weightKg: 82,
      traits: ['lockdown', 'pnr_maestro'], bird: 'full', duoWith: 'devin-booker', duoName: '凤凰城铁血后场',
    },
    {
      id: 'bradley-beal', name: '布拉德利·比尔', englishName: 'Bradley Beal', pos: 'SG', age: 33, ovr: 81, pot: 81,
      salaryM: 57.1, years: 1, jersey: 3, height: '1.93m', weightKg: 94,
      traits: ['deadeye'], ntc: true, bird: 'full',
      bio: '持有稀缺交易否决权（NTC）的超级大合同，专业模式下极具交易策略挑战。',
    },
    {
      id: 'dillon-brooks', name: '狄龙·布鲁克斯', englishName: 'Dillon Brooks', pos: 'SF', age: 30, ovr: 80, pot: 80,
      salaryM: 20.0, years: 1, jersey: 9, height: '1.98m', weightKg: 102,
      traits: ['lockdown', 'three_and_d'], bird: 'full',
    },
    {
      id: 'grayson-allen', name: '格雷森·阿伦', englishName: 'Grayson Allen', pos: 'SG', age: 31, ovr: 79, pot: 79,
      salaryM: 18.1, years: 2, jersey: 8, height: '1.93m', weightKg: 90,
      traits: ['deadeye'], bird: 'full',
    },
    {
      id: 'nick-richards', name: '尼克·理查兹', englishName: 'Nick Richards', pos: 'C', age: 29, ovr: 78, pot: 78,
      salaryM: 10.5, years: 2, jersey: 2, height: '2.13m', weightKg: 111,
      traits: ['glass_cleaner'], bird: 'early',
    },
  ],
  ATL: [
    {
      id: 'jalen-johnson', name: '杰伦·约翰逊', englishName: 'Jalen Johnson', pos: 'PF', secPos: 'SF', age: 24, ovr: 89, pot: 93,
      salaryM: 30.0, years: 4, jersey: 1, height: '2.03m', weightKg: 99,
      traits: ['slasher', 'glass_cleaner', 'floor_general'], bird: 'full', duoWith: 'dyson-daniels', duoName: '亚城铁血侧翼',
    },
    {
      id: 'dyson-daniels', name: '戴森·丹尼尔斯', englishName: 'Dyson Daniels', pos: 'SG', secPos: 'PG', age: 23, ovr: 85, pot: 89,
      salaryM: 22.0, years: 4, jersey: 5, height: '2.01m', weightKg: 90,
      traits: ['lockdown'], bird: 'full', duoWith: 'jalen-johnson', duoName: '亚城铁血侧翼',
    },
    {
      id: 'zaccharie-risacher', name: '扎卡里·里萨谢', englishName: 'Zaccharie Risacher', pos: 'SF', age: 21, ovr: 83, pot: 90,
      salaryM: 13.8, years: 2, jersey: 10, height: '2.06m', weightKg: 91,
      traits: ['three_and_d'], bird: 'early',
    },
    {
      id: 'nickeil-alexander-walker', name: '尼基尔·亚历山大-沃克', englishName: 'Nickeil Alexander-Walker', pos: 'SG', age: 28, ovr: 81, pot: 81,
      salaryM: 15.2, years: 3, jersey: 9, height: '1.96m', weightKg: 93,
      traits: ['lockdown', 'three_and_d'], bird: 'early',
    },
    {
      id: 'onyeka-okongwu', name: '奥涅卡·奥孔古', englishName: 'Onyeka Okongwu', pos: 'C', age: 26, ovr: 82, pot: 84,
      salaryM: 16.1, years: 2, jersey: 17, height: '2.06m', weightKg: 109,
      traits: ['rim_protector'], bird: 'full',
    },
    {
      id: 'kingston-flemings', name: '金斯顿·弗莱明斯', englishName: 'Kingston Flemings', pos: 'PG', age: 19, ovr: 80, pot: 89,
      salaryM: 7.4, years: 4, jersey: 4, height: '1.91m', weightKg: 84,
      traits: ['spark_plug', 'pnr_maestro'], bird: 'none',
    },
  ],
  SAC: [
    {
      id: 'domantas-sabonis', name: '多曼塔斯·萨博尼斯', englishName: 'Domantas Sabonis', pos: 'C', age: 30, ovr: 90, pot: 90,
      salaryM: 45.4, years: 2, jersey: 11, height: '2.08m', weightKg: 109,
      traits: ['glass_cleaner', 'floor_general'], bird: 'full',
    },
    {
      id: 'zach-lavine', name: '扎克·拉文', englishName: 'Zach LaVine', pos: 'SG', age: 31, ovr: 86, pot: 86,
      salaryM: 48.9, years: 1, jersey: 8, height: '1.96m', weightKg: 91,
      traits: ['deadeye', 'slasher'], bird: 'full',
    },
    {
      id: 'demar-derozan', name: '德玛尔·德罗赞', englishName: 'DeMar DeRozan', pos: 'SF', age: 37, ovr: 83, pot: 83,
      salaryM: 25.7, years: 1, jersey: 10, height: '1.98m', weightKg: 100,
      traits: ['clutch'], bird: 'early',
    },
    {
      id: 'keegan-murray', name: '基根·穆雷', englishName: 'Keegan Murray', pos: 'PF', secPos: 'SF', age: 26, ovr: 83, pot: 86,
      salaryM: 24.5, years: 4, jersey: 13, height: '2.03m', weightKg: 98,
      traits: ['three_and_d'], bird: 'full',
    },
    {
      id: 'malik-monk', name: '马利克·蒙克', englishName: 'Malik Monk', pos: 'SG', age: 28, ovr: 82, pot: 82,
      salaryM: 20.1, years: 2, jersey: 0, height: '1.91m', weightKg: 91,
      traits: ['spark_plug', 'clutch'], bird: 'full',
    },
    {
      id: 'darius-acuff', name: '达里厄斯·阿库夫二世', englishName: 'Darius Acuff Jr.', pos: 'PG', age: 19, ovr: 79, pot: 89,
      salaryM: 7.9, years: 4, jersey: 3, height: '1.88m', weightKg: 84,
      traits: ['pnr_maestro', 'spark_plug'], bird: 'none',
    },
  ],
  NOP: [
    {
      id: 'zion-williamson', name: '锡安·威廉姆森', englishName: 'Zion Williamson', pos: 'PF', age: 26, ovr: 90, pot: 93,
      salaryM: 42.2, years: 2, jersey: 1, height: '1.98m', weightKg: 129,
      traits: ['slasher', 'glass_cleaner'], bird: 'full', duoWith: 'jalen-green', duoName: '新奥尔良飞天双星',
    },
    {
      id: 'jalen-green', name: '杰伦·格林', englishName: 'Jalen Green', pos: 'SG', age: 24, ovr: 85, pot: 89,
      salaryM: 36.0, years: 2, jersey: 4, height: '1.93m', weightKg: 84,
      traits: ['slasher', 'spark_plug'], bird: 'early', duoWith: 'zion-williamson', duoName: '新奥尔良飞天双星',
    },
    {
      id: 'trey-murphy', name: '特雷·墨菲三世', englishName: 'Trey Murphy III', pos: 'SF', secPos: 'SG', age: 26, ovr: 86, pot: 89,
      salaryM: 27.0, years: 3, jersey: 25, height: '2.03m', weightKg: 93,
      traits: ['deadeye', 'three_and_d'], bird: 'full',
    },
    {
      id: 'herbert-jones', name: '赫伯特·琼斯', englishName: 'Herbert Jones', pos: 'SF', age: 28, ovr: 82, pot: 83,
      salaryM: 14.9, years: 1, jersey: 2, height: '2.01m', weightKg: 93,
      traits: ['lockdown', 'three_and_d'], bird: 'full',
    },
    {
      id: 'yves-missi', name: '伊夫·米西', englishName: 'Yves Missi', pos: 'C', age: 22, ovr: 81, pot: 86,
      salaryM: 3.5, years: 2, jersey: 21, height: '2.11m', weightKg: 107,
      traits: ['rim_protector'], bird: 'early',
    },
    {
      id: 'jordan-hawkins', name: '乔丹·霍金斯', englishName: 'Jordan Hawkins', pos: 'SG', age: 24, ovr: 78, pot: 82,
      salaryM: 7.0, years: 1, jersey: 24, height: '1.96m', weightKg: 86,
      traits: ['deadeye'], isRFA: true, bird: 'full',
    },
  ],
  CHI: [
    {
      id: 'josh-giddey', name: '约什·吉迪', englishName: 'Josh Giddey', pos: 'PG', age: 24, ovr: 84, pot: 88,
      salaryM: 26.5, years: 4, jersey: 3, height: '2.03m', weightKg: 98,
      traits: ['floor_general', 'glass_cleaner'], bird: 'full',
    },
    {
      id: 'coby-white', name: '科比·怀特', englishName: 'Coby White', pos: 'SG', secPos: 'PG', age: 26, ovr: 84, pot: 86,
      salaryM: 28.0, years: 4, jersey: 0, height: '1.96m', weightKg: 88,
      traits: ['deadeye', 'spark_plug'], bird: 'full',
    },
    {
      id: 'caleb-wilson', name: '卡勒布·威尔逊', englishName: 'Caleb Wilson', pos: 'PF', secPos: 'SF', age: 19, ovr: 83, pot: 93,
      salaryM: 10.2, years: 4, jersey: 7, height: '2.06m', weightKg: 98,
      traits: ['lockdown', 'slasher'], bird: 'none',
      bio: '2026 届 4 号秀，机动性极佳的现代换防锋线。',
    },
    {
      id: 'matas-buzelis', name: '马塔斯·布泽利斯', englishName: 'Matas Buzelis', pos: 'SF', age: 22, ovr: 81, pot: 88,
      salaryM: 5.7, years: 2, jersey: 14, height: '2.08m', weightKg: 95,
      traits: ['slasher'], bird: 'early',
    },
    {
      id: 'tre-jones', name: '特雷·琼斯', englishName: 'Tre Jones', pos: 'PG', age: 26, ovr: 79, pot: 81,
      salaryM: 10.2, years: 2, jersey: 30, height: '1.85m', weightKg: 84,
      traits: ['floor_general'], bird: 'early',
    },
    {
      id: 'patrick-williams', name: '帕特里克·威廉姆斯', englishName: 'Patrick Williams', pos: 'PF', age: 25, ovr: 77, pot: 80,
      salaryM: 18.0, years: 3, jersey: 44, height: '2.01m', weightKg: 98,
      traits: ['three_and_d'], bird: 'full',
    },
  ],
  BKN: [
    {
      id: 'cam-thomas', name: '卡姆·托马斯', englishName: 'Cam Thomas', pos: 'SG', age: 25, ovr: 84, pot: 87,
      salaryM: 26.0, years: 4, jersey: 24, height: '1.91m', weightKg: 95,
      traits: ['deadeye', 'spark_plug'], bird: 'full',
    },
    {
      id: 'nic-claxton', name: '尼克·克拉克斯顿', englishName: 'Nic Claxton', pos: 'C', age: 27, ovr: 82, pot: 83,
      salaryM: 23.2, years: 2, jersey: 33, height: '2.11m', weightKg: 98,
      traits: ['rim_protector', 'lockdown'], bird: 'full',
    },
    {
      id: 'mikel-brown-jr', name: '迈克尔·布朗二世', englishName: 'Mikel Brown Jr.', pos: 'PG', age: 20, ovr: 81, pot: 91,
      salaryM: 8.6, years: 4, jersey: 1, height: '1.91m', weightKg: 82,
      traits: ['floor_general', 'deadeye'], bird: 'none',
      bio: '2026 届 6 号秀，布鲁克林全新重建控卫核心。',
    },
    {
      id: 'michael-porter-jr', name: '小迈克尔·波特', englishName: 'Michael Porter Jr.', pos: 'SF', secPos: 'PF', age: 28, ovr: 83, pot: 84,
      salaryM: 40.8, years: 1, jersey: 17, height: '2.08m', weightKg: 99,
      traits: ['deadeye'], bird: 'full',
    },
    {
      id: 'noah-clowney', name: '诺亚·克劳尼', englishName: 'Noah Clowney', pos: 'PF', age: 22, ovr: 79, pot: 85,
      salaryM: 5.4, years: 1, jersey: 21, height: '2.08m', weightKg: 95,
      traits: ['rim_protector'], isRFA: true, bird: 'full',
    },
    {
      id: 'dayron-sharpe', name: '戴伦·夏普', englishName: "Day'Ron Sharpe", pos: 'C', age: 25, ovr: 78, pot: 81,
      salaryM: 9.5, years: 3, jersey: 20, height: '2.06m', weightKg: 120,
      traits: ['glass_cleaner'], bird: 'full',
    },
  ],
  UTA: [
    {
      id: 'lauri-markkanen', name: '劳里·马尔卡宁', englishName: 'Lauri Markkanen', pos: 'PF', secPos: 'SF', age: 29, ovr: 87, pot: 87,
      salaryM: 46.4, years: 3, jersey: 23, height: '2.13m', weightKg: 109,
      traits: ['deadeye', 'slasher'], bird: 'full',
    },
    {
      id: 'darryn-peterson', name: '达林·彼得森', englishName: 'Darryn Peterson', pos: 'SG', secPos: 'PG', age: 19, ovr: 86, pot: 96,
      salaryM: 12.6, years: 4, jersey: 3, height: '1.98m', weightKg: 91,
      traits: ['clutch', 'slasher', 'lockdown'], bird: 'none',
      bio: '2026 届榜眼秀，攻守兼备的超级双能卫，盐湖城复兴的头号基石。',
    },
    {
      id: 'keyonte-george', name: '基扬特·乔治', englishName: 'Keyonte George', pos: 'PG', age: 23, ovr: 81, pot: 86,
      salaryM: 6.6, years: 1, jersey: 8, height: '1.93m', weightKg: 84,
      traits: ['spark_plug'], isRFA: true, bird: 'full',
    },
    {
      id: 'taylor-hendricks', name: '泰勒·亨德里克斯', englishName: 'Taylor Hendricks', pos: 'PF', age: 23, ovr: 80, pot: 86,
      salaryM: 7.8, years: 1, jersey: 0, height: '2.06m', weightKg: 98,
      traits: ['three_and_d'], isRFA: true, bird: 'full',
    },
    {
      id: 'kyle-filipowski', name: '凯尔·菲利波夫斯基', englishName: 'Kyle Filipowski', pos: 'C', age: 23, ovr: 79, pot: 84,
      salaryM: 3.1, years: 2, jersey: 22, height: '2.13m', weightKg: 113,
      traits: ['floor_general'], bird: 'early',
    },
    {
      id: 'cody-williams', name: '科迪·威廉姆斯', englishName: 'Cody Williams', pos: 'SF', age: 22, ovr: 78, pot: 85,
      salaryM: 5.8, years: 2, jersey: 5, height: '2.03m', weightKg: 86,
      traits: ['lockdown'], bird: 'early',
    },
  ],
};

const BENCH_FIRST_NAMES = [
  '马库斯', '以赛亚', '贾伦', '德文', '克里斯', '卡梅隆', '乔丹', '特雷', '杰伦', '达里尔',
  '布莱斯', '诺亚', '科尔', '泰勒', '马利克', '昆汀', '泽维尔', '多诺万', '以利亚', '凯勒',
];
const BENCH_LAST_NAMES = [
  '布朗', '格林', '莫里斯', '杰克逊', '华莱士', '格兰特', '霍华德', '米勒', '巴恩斯', '帕克',
  '卡特', '怀特', '布鲁克斯', '戴维斯', '沃克', '哈里斯', '威尔逊', '科林斯', '雷诺兹', '戈登',
];
const BENCH_ENG_FIRST = [
  'Marcus', 'Isaiah', 'Jalen', 'Devon', 'Chris', 'Cameron', 'Jordan', 'Trey', 'Jaylen', 'Daryl',
  'Bryce', 'Noah', 'Cole', 'Tyler', 'Malik', 'Quentin', 'Xavier', 'Donovan', 'Elijah', 'Caleb',
];
const BENCH_ENG_LAST = [
  'Brown', 'Green', 'Morris', 'Jackson', 'Wallace', 'Grant', 'Howard', 'Miller', 'Barnes', 'Parker',
  'Carter', 'White', 'Brooks', 'Davis', 'Walker', 'Harris', 'Wilson', 'Collins', 'Reynolds', 'Gordon',
];
const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function deriveArchetype(pos: Position, ratings: PlayerRatings, ovr: number): string {
  if (ovr >= 94 && ratings.playmaking >= 90 && ratings.shooting >= 88) return '划时代持球大核';
  if (ovr >= 94 && pos === 'C' && ratings.playmaking >= 85) return '历史级组织中锋';
  if (ovr >= 94 && pos === 'C' && ratings.defense >= 94) return '攻防一体独角兽';
  if (ratings.shooting >= 92 && pos === 'PG') return '历史级超远三分核心';
  if (ratings.finishing >= 92 && ratings.athleticism >= 92) return '暴力终结超巨';
  if (ratings.defense >= 88 && ratings.shooting >= 82) return '攻防一体顶级 3D';
  if (pos === 'C' && ratings.defense >= 86) return '禁飞区护框蓝领';
  if (ratings.playmaking >= 86) return '传统挡拆指挥官';
  if (ratings.shooting >= 85) return '外线冷血高炮台';
  if (ratings.defense >= 84) return '外线铁血防守大闸';
  if (ratings.finishing >= 84) return '禁区突破撕裂手';
  return pos === 'C' || pos === 'PF' ? '全能空间型内线' : '均衡型双能轮换';
}

function buildRichBadges(
  baseIds: string[],
  ovr: number,
  ratings: PlayerRatings,
  pos: Position,
  heightStr?: string
): PlayerTrait[] {
  return buildBadgesForProfile(baseIds, ovr, ratings, pos, heightStr);
}

function buildHotZones(ratings: PlayerRatings, pos: Position): PlayerHotZones {
  return {
    rim: ratings.finishing >= 86 ? 'hot' : ratings.finishing <= 72 ? 'cold' : 'neutral',
    midRange: ratings.shooting >= 86 ? 'hot' : ratings.shooting <= 73 ? 'cold' : 'neutral',
    leftCorner: ratings.shooting >= 82 ? 'hot' : pos === 'C' && ratings.shooting < 74 ? 'cold' : 'neutral',
    rightCorner: ratings.shooting >= 83 ? 'hot' : pos === 'C' && ratings.shooting < 74 ? 'cold' : 'neutral',
    topArc: ratings.shooting >= 87 ? 'hot' : ratings.shooting < 75 ? 'cold' : 'neutral',
  };
}

function buildTendencies(ratings: PlayerRatings, pos: Position): PlayerTendencies {
  return {
    drivePct: Math.min(95, Math.max(20, Math.round(ratings.finishing * 0.65 + ratings.athleticism * 0.35 - 12))),
    threePtPct: Math.min(96, Math.max(12, Math.round(ratings.shooting * 0.95 - (pos === 'C' ? 24 : 4)))),
    passPct: Math.min(96, Math.max(18, Math.round(ratings.playmaking * 0.92 - 4))),
    drawFoulPct: Math.min(94, Math.max(20, Math.round(ratings.finishing * 0.72 + (pos === 'C' ? 8 : 0) - 10))),
  };
}

function buildSystemProficiency(ratings: PlayerRatings, pos: Position): Record<OffenseScheme, number> {
  const clamp = (n: number) => Math.max(58, Math.min(99, Math.round(n)));
  return {
    'pace-and-space': clamp(ratings.shooting * 0.62 + ratings.athleticism * 0.22 + ratings.playmaking * 0.16),
    motion: clamp(ratings.playmaking * 0.44 + ratings.shooting * 0.38 + ratings.athleticism * 0.18),
    'pick-and-roll': clamp(ratings.playmaking * 0.42 + ratings.finishing * 0.36 + ratings.shooting * 0.22),
    'post-centric': clamp(ratings.finishing * 0.52 + ratings.rebounding * 0.28 + (pos === 'C' || pos === 'PF' ? 14 : -4)),
    'seven-seconds': clamp(ratings.athleticism * 0.56 + ratings.finishing * 0.24 + ratings.shooting * 0.2),
    balanced: clamp((ratings.finishing + ratings.shooting + ratings.playmaking + ratings.defense) / 4 + 4),
  };
}

// 赛季初联盟真实感轻伤病清单（展示伤病与带伤出战机制，不影响用户主队头号核心）
const INITIAL_INJURIES: Record<string, PlayerInjury> = {
  'joel-embiid': {
    type: '左膝负荷管理（酸痛）',
    severity: 'day-to-day',
    gamesRemaining: 2,
    playable: true,
    ovrPenalty: 4,
  },
  'zion-williamson': {
    type: '左腿筋轻度拉伤',
    severity: 'minor',
    gamesRemaining: 4,
    playable: false,
    ovrPenalty: 0,
  },
  'bradley-beal': {
    type: '右脚踝扭伤',
    severity: 'minor',
    gamesRemaining: 3,
    playable: false,
    ovrPenalty: 0,
  },
  'matisse-thybulle': {
    type: '右膝撞伤（每日观察）',
    severity: 'day-to-day',
    gamesRemaining: 1,
    playable: true,
    ovrPenalty: 3,
  },
};

function canonicalPlayerNameKey(raw: string): string {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019'`.-]/g, ' ')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, ' ')
    .replace(/\balexandre\b/g, 'alex')
    .replace(/\bnicolas\b/g, 'nic')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized;
}

function buildInitialPlayers(): Record<string, Player> {
  const players: Record<string, Player> = {};
  const teamIds = Object.keys(INITIAL_TEAMS);
  const usedNames = new Set<string>();
  // 预先把全部 30 支球队的真实核心球员规范化英文名写入去重集合，杜绝撇号/世代后缀/缩写差异导致双胞胎克隆！
  for (const specs of Object.values(TEAM_CORE_ROSTERS)) {
    for (const s of specs) {
      usedNames.add(canonicalPlayerNameKey(s.englishName));
    }
  }
  let benchSerial = 0;

  teamIds.forEach((teamId, teamIndex) => {
    const core = TEAM_CORE_ROSTERS[teamId] ?? [];
    core.forEach((spec, idx) => {
      const role: PlayerRole = idx === 0 ? 'franchise' : idx < 5 ? 'starter' : 'sixth-man';
      const salary = Math.round(spec.salaryM * 1_000_000);
      const annualSalaries = Array.from({ length: spec.years }, (_, y) =>
        Math.round(salary * Math.pow(1.05, y))
      );
      const ratings =
        MODERN_ICON_RATINGS_2026[spec.id] ?? makeRatings(spec.ovr, spec.pos, teamIndex * 13 + idx, spec.age);
      const durability = Math.max(
        68,
        Math.min(
          97,
          spec.id === 'joel-embiid' || spec.id === 'zion-williamson' || spec.id === 'kawhi-leonard'
            ? 71
            : spec.age >= 35
              ? 80
              : 87 + ((teamIndex + idx) % 10)
        )
      );

      usedNames.add(canonicalPlayerNameKey(spec.englishName));
      players[spec.id] = {
        id: spec.id,
        name: spec.name,
        englishName: spec.englishName,
        teamId,
        age: spec.age,
        position: spec.pos,
        secondaryPosition: spec.secPos,
        archetype: deriveArchetype(spec.pos, ratings, spec.ovr),
        height: spec.height,
        weightKg: spec.weightKg,
        jersey: spec.jersey,
        ovr: spec.ovr,
        pot: spec.pot,
        durability,
        ratings,
        traits: buildOfficial2K27PlayerBadges(
          spec.id,
          spec.traits,
          spec.ovr,
          ratings,
          spec.pos,
          spec.height
        ),
        hotZones: buildHotZones(ratings, spec.pos),
        tendencies: buildTendencies(ratings, spec.pos),
        systemProficiency: buildSystemProficiency(ratings, spec.pos),
        dynamicDuoWith: spec.duoWith,
        dynamicDuoName: spec.duoName,
        morale: Math.min(96, 74 + ((teamIndex * 7 + idx * 5) % 20)),
        fatigue: Math.min(38, 12 + (idx < 2 ? 12 : 4) + ((teamIndex + idx * 3) % 10)),
        injury: INITIAL_INJURIES[spec.id] ?? null,
        role,
        contract: {
          currentSalary: salary,
          yearsRemaining: spec.years,
          annualSalaries,
          birdRights: spec.bird ?? 'full',
          noTradeClause: spec.ntc,
          tradeKickerPct: spec.kicker,
          isRFA: spec.isRFA,
          isOneYearBirdConsent: spec.oneYearBird,
        },
        stats: makeStats(spec.ovr, spec.pos, role),
        eraVersionTag: '2026–27',
        bio:
          spec.bio ??
          `${INITIAL_TEAMS[teamId].name} 2026–27 赛季核心主力，兼具稳定的攻防输出与明确战术定位。`,
      };
    });

    const needed = Math.max(0, 12 - core.length);
    const availableBench = (REAL_BENCH_CATALOG[teamId] ?? []).filter(
      (seed) => !usedNames.has(canonicalPlayerNameKey(seed.englishName))
    );
    const usedJerseys = new Set(core.map((c) => c.jersey));
    for (let i = 0; i < needed; i++) {
      const seed = teamIndex * 31 + i * 11 + 7;
      let realSeed = availableBench.shift();
      while (realSeed && usedNames.has(canonicalPlayerNameKey(realSeed.englishName))) {
        realSeed = availableBench.shift();
      }
      let pName: string;
      let pEng: string;
      let pos: Position;
      let secPos: Position | undefined;
      let age: number;
      let height: string;
      let weightKg: number;
      let ovr: number;

      if (realSeed) {
        usedNames.add(canonicalPlayerNameKey(realSeed.englishName));
        pName = realSeed.name;
        pEng = realSeed.englishName;
        pos = realSeed.pos;
        secPos = realSeed.secPos;
        age = realSeed.age;
        height = realSeed.height;
        weightKg = realSeed.weightKg;
        // 保持 72–78 轮换战力区间，既反映真实 2K27 轮换梯度又确保全联盟 30 队薪资/战力完全平衡
        ovr = Math.max(72, Math.min(78, realSeed.ovr2k));
      } else {
        // 回退至 20×20 = 400 唯一组合 + 线性递增去重
        let fnIdx = benchSerial % BENCH_FIRST_NAMES.length;
        let lnIdx =
          (Math.floor(benchSerial / BENCH_FIRST_NAMES.length) + teamIndex * 3 + i * 7) %
          BENCH_LAST_NAMES.length;
        let candidateEng = `${BENCH_ENG_FIRST[fnIdx]} ${BENCH_ENG_LAST[lnIdx]}`;
        let guard = 0;
        while (usedNames.has(canonicalPlayerNameKey(candidateEng)) && guard < 400) {
          benchSerial++;
          guard++;
          fnIdx = benchSerial % BENCH_FIRST_NAMES.length;
          lnIdx = Math.floor(benchSerial / BENCH_FIRST_NAMES.length) % BENCH_LAST_NAMES.length;
          candidateEng = `${BENCH_ENG_FIRST[fnIdx]} ${BENCH_ENG_LAST[lnIdx]}`;
        }
        benchSerial++;
        usedNames.add(canonicalPlayerNameKey(candidateEng));
        pName = `${BENCH_FIRST_NAMES[fnIdx]}·${BENCH_LAST_NAMES[lnIdx]}`;
        pEng = candidateEng;
        pos = POSITIONS[(i + teamIndex) % POSITIONS.length];
        age = 21 + (seed % 12);
        ovr = 72 + (seed % 6);
        height = pos === 'C' ? '2.11m' : pos === 'PF' ? '2.04m' : pos === 'SF' ? '2.00m' : '1.92m';
        weightKg = pos === 'C' ? 112 : pos === 'PF' ? 104 : 91;
      }

      let jersey = 14 + i * 3;
      while (usedJerseys.has(jersey)) jersey = (jersey + 1) % 99;
      usedJerseys.add(jersey);

      const pot = age <= 24 ? Math.min(86, ovr + 5 + (seed % 5)) : ovr;
      const salaryM = i < 2 ? 6.5 + (seed % 5) * 1.1 : 2.3 + (seed % 4) * 0.7;
      const salary = Math.round(salaryM * 1_000_000);
      const years = 1 + (seed % 3);
      const id = `${teamId.toLowerCase()}-rot-${i + 1}`;
      const role: PlayerRole = i < 3 ? 'rotation' : age <= 22 ? 'prospect' : 'bench';
      const ratings = makeRatings(ovr, pos, seed, age);
      const baseTraitIds = i === 0 ? ['three_and_d', 'set_shot'] : i === 1 ? ['spark_plug'] : i === 2 ? ['glass_cleaner'] : [];

      players[id] = {
        id,
        name: pName,
        englishName: pEng,
        teamId,
        age,
        position: pos,
        secondaryPosition: secPos,
        archetype: deriveArchetype(pos, ratings, ovr),
        height,
        weightKg,
        jersey,
        ovr,
        pot,
        durability: 84 + (seed % 12),
        ratings,
        traits: buildRichBadges(baseTraitIds, ovr, ratings, pos, height),
        hotZones: buildHotZones(ratings, pos),
        tendencies: buildTendencies(ratings, pos),
        systemProficiency: buildSystemProficiency(ratings, pos),
        morale: 68 + (seed % 20),
        fatigue: 6 + (seed % 12),
        injury: null,
        role,
        contract: {
          currentSalary: salary,
          yearsRemaining: years,
          annualSalaries: Array.from({ length: years }, (_, y) => Math.round(salary * Math.pow(1.04, y))),
          birdRights: years >= 3 ? 'full' : years === 2 ? 'early' : 'non',
          isOneYearBirdConsent: years === 1 && i === 2,
        },
        stats: makeStats(ovr, pos, role),
        eraVersionTag: '2026–27',
        bio: `${INITIAL_TEAMS[teamId].name} 2026–27 赛季现役轮换拼图，提供可靠的替补火力与防守能量。`,
      };
    }
  });

  return players;
}

function buildInitialPicks(calibratedTeams: Record<string, Team> = INITIAL_TEAMS): DraftPick[] {
  const picks: DraftPick[] = [];
  const teamIds = Object.keys(calibratedTeams);
  // 严格按战绩由弱到强排序：最弱队 projectedSlot = 1（状元热门），最强队 projectedSlot = 30（末段首轮）！
  const worstToBest = [...teamIds].sort((a, b) => {
    const ta = calibratedTeams[a];
    const tb = calibratedTeams[b];
    const pctA = ta.wins / Math.max(1, ta.wins + ta.losses);
    const pctB = tb.wins / Math.max(1, tb.wins + tb.losses);
    return pctA - pctB || ta.wins - tb.wins;
  });
  const rankByTeam: Record<string, number> = {};
  worstToBest.forEach((tid, idx) => {
    rankByTeam[tid] = idx + 1;
  });

  const preTradedFirsts: Record<string, string> = {
    'LAL-2027-1': 'UTA',
    'PHX-2027-1': 'HOU',
    'PHX-2029-1': 'HOU',
    'MIA-2027-1': 'MIL',
    'MIA-2029-1': 'MIL',
    'PHI-2027-1': 'BOS',
    'NYK-2027-1': 'BKN',
    'NYK-2029-1': 'BKN',
    'LAC-2027-1': 'OKC',
    'MIN-2027-1': 'CHA',
    'MIN-2029-1': 'CHA',
    'DEN-2027-1': 'ORL',
  };

  for (const tid of teamIds) {
    const projectedFirst = rankByTeam[tid] ?? 15;

    for (let year = 2027; year <= 2033; year++) {
      const r1Key = `${tid}-${year}-1`;
      const owner1 = preTradedFirsts[r1Key] ?? tid;
      picks.push({
        id: r1Key,
        year,
        round: 1,
        originalTeamId: tid,
        ownerTeamId: owner1,
        protection: owner1 !== tid && year === 2027 ? 'top-5' : 'unprotected',
        isSwap: false,
        projectedSlot: projectedFirst,
      });

      const r2Key = `${tid}-${year}-2`;
      picks.push({
        id: r2Key,
        year,
        round: 2,
        originalTeamId: tid,
        ownerTeamId: tid,
        protection: 'unprotected',
        isSwap: false,
        projectedSlot: 30 + projectedFirst,
      });
    }
  }

  return picks;
}

const INITIAL_PROSPECTS: DraftProspect[] = [
  {
    id: 'prospect-2027-1', name: '泰兰·斯托克斯', englishName: 'Tyran Stokes', age: 19, position: 'SF', height: '2.01m',
    schoolOrTeam: '肯塔基大学', projectedPick: 1, scoutedPct: 78, ovrRange: [81, 86], potRange: [92, 97],
    archetype: '全能锋线爆破手', strengths: ['顶级对抗终结', '转换一条龙', '外线换防'], weaknesses: ['三分稳定性起伏'], comparison: '保罗·乔治 / 杰伦·布朗',
  },
  {
    id: 'prospect-2027-2', name: '卡梅隆·威廉姆斯', englishName: 'Cameron Williams', age: 19, position: 'PF', height: '2.11m',
    schoolOrTeam: '杜克大学', projectedPick: 2, scoutedPct: 70, ovrRange: [79, 85], potRange: [90, 96],
    archetype: '空间护框四号位', strengths: ['超长臂展协防', '接球投射柔和', '顺下机动性'], weaknesses: ['下肢力量待加强'], comparison: '切特·霍姆格伦 / 埃文·莫布里',
  },
  {
    id: 'prospect-2027-3', name: '布兰登·麦考伊', englishName: 'Brandon McCoy Jr.', age: 19, position: 'PG', height: '1.96m',
    schoolOrTeam: '南加州大学', projectedPick: 3, scoutedPct: 65, ovrRange: [78, 84], potRange: [89, 95],
    archetype: '攻防一体高控卫', strengths: ['死亡缠绕外线单防', '突破爆发力', '大局观'], weaknesses: ['持球干拔三分'], comparison: '朱·霍勒迪 / 谢伊',
  },
  {
    id: 'prospect-2027-4', name: '乔丹·史密斯二世', englishName: 'Jordan Smith Jr.', age: 19, position: 'SG', height: '1.93m',
    schoolOrTeam: '阿肯色大学', projectedPick: 4, scoutedPct: 60, ovrRange: [77, 83], potRange: [88, 93],
    archetype: '铁血双能得分手', strengths: ['防守压迫感极强', '关键球胆识', '造罚球能力'], weaknesses: ['控场失误控制'], comparison: '安东尼·爱德华兹（简化版）',
  },
  {
    id: 'prospect-2027-5', name: '卡勒布·霍尔特', englishName: 'Caleb Holt', age: 19, position: 'SG', height: '1.96m',
    schoolOrTeam: '阿拉巴马大学', projectedPick: 5, scoutedPct: 54, ovrRange: [76, 82], potRange: [87, 92],
    archetype: '运动型 3D 得分手', strengths: ['无球空切', '底角三分精准', '强硬拼抢'], weaknesses: ['半场自主持球'], comparison: '杰伦·萨格斯',
  },
  {
    id: 'prospect-2027-6', name: '马库斯·斯皮尔斯', englishName: 'Marcus Spears Jr.', age: 20, position: 'C', height: '2.13m',
    schoolOrTeam: '堪萨斯大学', projectedPick: 6, scoutedPct: 48, ovrRange: [75, 82], potRange: [85, 91],
    archetype: '传统吃饼护框中锋', strengths: ['前场篮板嗅觉', '护框封盖', '挡拆掩护扎实'], weaknesses: ['罚球与外线射程'], comparison: '杰伦·杜伦',
  },
  {
    id: 'prospect-2027-7', name: '米卡·穆里宁', englishName: 'Miikka Muurinen', age: 19, position: 'PF', height: '2.11m',
    schoolOrTeam: '芬兰 / 阿肯色大学', projectedPick: 7, scoutedPct: 42, ovrRange: [75, 82], potRange: [88, 94],
    archetype: '北欧空间高炮台锋线', strengths: ['2.11 米顶配机动性', '外线空间高炮台', '转换空接终结'], weaknesses: ['对抗核心力量待加强'], comparison: '劳里·马尔卡宁 / 弗朗茨·瓦格纳',
  },
  {
    id: 'prospect-2027-8', name: '迪伦·明戈', englishName: 'Dylan Mingo', age: 19, position: 'PG', height: '1.96m',
    schoolOrTeam: '北卡大学', projectedPick: 8, scoutedPct: 36, ovrRange: [73, 80], potRange: [84, 90],
    archetype: '节奏型挡拆大师', strengths: ['抛投细腻', '传导球视野', '身高优势'], weaknesses: ['对抗终结'], comparison: '泰瑞斯·哈利伯顿（雏形）',
  },
];

export function buildScheduleForTeam(
  userTeamId: string,
  startYear = 2026,
  alreadyPlayed = 24,
  minStartDateStr?: string
): ScheduledGame[] {
  return buildFull82Schedule(
    userTeamId,
    Object.keys(INITIAL_TEAMS),
    startYear,
    alreadyPlayed,
    minStartDateStr
  );
}

/**
 * 为指定执教球队动态生成专属总经理收件箱（老板季度备忘、AI 询价流言、更衣室轮换沟通）
 * 严格使用当前球队花名册、当前日期与当前赛季标签，杜绝跨队残留（如选凯尔特人却收到湖人/东契奇邮件）！
 */
export function buildInboxForTeam(
  teams: Record<string, Team>,
  players: Record<string, Player>,
  tid: string,
  seasonLabel: string,
  currentDate: string,
  gmName?: string
): InboxMessage[] {
  const team = teams[tid];
  if (!team) return [];
  const roster = Object.values(players)
    .filter((p) => p.teamId === tid)
    .sort((a, b) => b.ovr - a.ovr);
  const star = roster[0];
  const sixth = roster[5] ?? roster[4] ?? roster[1];
  const tradePartnerId = tid === 'WAS' ? 'PHX' : 'WAS';
  const partnerTeam = teams[tradePartnerId];
  const partnerStar = Object.values(players)
    .filter((p) => p.teamId === tradePartnerId)
    .sort((a, b) => b.ovr - a.ovr)[0];
  const greeting = gmName && gmName.trim() ? `${gmName.trim()} 总经理，` : '';

  return [
    {
      id: `inbox-owner-${tid}-${seasonLabel}`,
      date: currentDate,
      category: 'owner',
      title: `老板季度备忘录：${team.city}${team.name} ${seasonLabel} 赛季目标`,
      body:
        team.direction === 'contender'
          ? `${greeting}管理层对本季寄予厚望：请围绕 ${star?.name ?? '核心阵容'} 维持东部/西部前四席位并全力冲击总决赛，同时密切监控土豪线与核心疲劳度。`
          : `${greeting}老板给予你充分的建队耐心：请重点培养年轻球员、用好老将导师制传承徽章，并在交易截止日前积极收集未来首轮签。`,
      read: false,
      resolved: false,
      actions: [{ id: 'ack-owner', label: '收到，全力推进（GM信任 +2）', variant: 'gold' }],
    },
    {
      id: `inbox-trade-${tid}-${seasonLabel}`,
      date: currentDate,
      category: 'trade-offer',
      title: `交易流言：${partnerTeam?.name ?? '联盟劲旅'} 主动询价重磅交易`,
      body: `${partnerTeam?.city ?? ''}${partnerTeam?.name ?? ''} 总经理致电办公室：他们愿意将 ${partnerStar?.name ?? '主力球星'}（OVR ${partnerStar?.ovr ?? 85}）摆上谈判桌，询问你是否愿意以主力拼图开启对话。`,
      read: false,
      resolved: false,
      suggestedTrade: {
        partnerTeamId: tradePartnerId,
        userPlayerIds: roster[2] ? [roster[2].id] : [],
        partnerPlayerIds: partnerStar ? [partnerStar.id] : [],
      },
      actions: [
        { id: 'open-trade-offer', label: '载入交易机谈判', variant: 'gold' },
        { id: 'decline-trade-offer', label: '礼貌婉拒', variant: 'secondary' },
      ],
    },
    {
      id: `inbox-morale-${tid}-${seasonLabel}`,
      date: currentDate,
      category: 'morale',
      title: `更衣室对话：${sixth?.name ?? '轮换主力'} 渴望更多末节出场时间`,
      body: `${sixth?.name ?? '队内轮换球员'} 近期训练状态火热，向教练组表达希望承担更重轮换戏份。你可以选择承诺加时提振其士气，或强调团队纪律稳固化学反应。`,
      read: false,
      resolved: false,
      relatedPlayerId: sixth?.id,
      actions: [
        { id: 'promise-minutes', label: '承诺增加轮换（士气 +10）', variant: 'gold' },
        { id: 'team-first', label: '强调团队为先（化学反应 +3）', variant: 'secondary' },
      ],
    },
  ];
}

export function createInitialLeagueState(userTeamId = 'LAL'): LeagueState {
  const players = buildInitialPlayers();
  const teams = structuredClone(INITIAL_TEAMS);

  for (const teamId of Object.keys(teams)) {
    const teamPlayers = Object.values(players)
      .filter((p) => p.teamId === teamId)
      .sort((a, b) => b.ovr - a.ovr);

    // 为 PG/SG/SF/PF/C 五个首发站位智能分配最契合的健康主力（遵循位置资格体系）
    const picked = new Set<string>();
    const startingLineup: Record<Position, string> = { PG: '', SG: '', SF: '', PF: '', C: '' };
    const available = teamPlayers.filter((p) => !p.injury || p.injury.playable);

    for (const slot of POSITIONS) {
      const candidate =
        available.find((p) => !picked.has(p.id) && p.position === slot) ??
        available.find((p) => !picked.has(p.id) && p.secondaryPosition === slot) ??
        available.find((p) => !picked.has(p.id) && canPlayerPlaySlot(p, slot)) ??
        available.find((p) => !picked.has(p.id));
      if (candidate) {
        startingLineup[slot] = candidate.id;
        picked.add(candidate.id);
      }
    }

    const mins = [36, 34, 32, 30, 28, 24, 20, 18, 12, 6, 0, 0];
    const rawRotationMinutes: Record<string, number> = {};
    teamPlayers.forEach((p) => {
      rawRotationMinutes[p.id] = 0;
    });
    available.forEach((p, i) => {
      rawRotationMinutes[p.id] = mins[i] ?? 0;
    });
    const rotationMinutes = normalizeRotationMinutes(
      teamPlayers,
      rawRotationMinutes,
      startingLineup
    );

    // 自动指派一名队内最强外线单防大闸作为默认锁防人选
    const stopper =
      available.find((p) => p.traits.some((t) => t.id === 'lockdown')) ??
      available.find((p) => p.position === 'SF' || p.position === 'SG') ??
      null;

    // 自动配置 1 组初始老将导师带教（27+ 岁持高阶徽章老将带队内 24 岁以下新星）
    const mentor = teamPlayers.find((p) => p.age >= 27 && p.traits.length > 0);
    const mentee = teamPlayers.find((p) => p.age <= 25 && p.id !== mentor?.id);
    if (mentor && mentee && mentor.traits[0]) {
      teams[teamId].mentorships = [
        {
          id: `ment-${teamId.toLowerCase()}-1`,
          mentorId: mentor.id,
          menteeId: mentee.id,
          targetBadgeId: mentor.traits[0].id,
          progress: 35,
        },
      ];
    }

    teams[teamId].tactics.startingLineup = startingLineup;
    teams[teamId].tactics.defensiveMatchup = {
      stopperId: stopper?.id ?? null,
      doubleTeamStar: false,
    };
    teams[teamId].tactics.rotationMinutes = rotationMinutes;
    teams[teamId].deadCapTotal = 0;
    teams[teamId].deadCapSchedule = [];
    teams[teamId].staffBudget = 18_000_000;

    // 严格按各队实际总薪资（含 Cap Hold）对标 CBA 2026-27 档位初始化中产与双年特例，杜绝二土豪线队带 MLE、帽上队带 Room MLE！
    const teamPayroll =
      teamPlayers.reduce((sum, p) => sum + p.contract.currentSalary, 0) +
      (teams[teamId].capHoldsTotal ?? 0);
    const isUnderCap = teamPayroll < CBA_2026_27.salaryCap;
    const isOverFirstApron = teamPayroll >= CBA_2026_27.firstApron;
    const isOverSecondApron = teamPayroll >= CBA_2026_27.secondApron;
    // 若开局真实总薪资已高于第一土豪线，不可能合法处于第一土豪线硬帽状态（修复 MIA/GSW 开局自相矛盾锁死交易！）
    if (teamPayroll > CBA_2026_27.firstApron) {
      teams[teamId].hardCappedAtFirstApron = false;
    }
    teams[teamId].exceptions = {
      ...teams[teamId].exceptions,
      fullMleRemaining: !isUnderCap && !isOverFirstApron ? CBA_2026_27.fullMle : 0,
      taxpayerMleRemaining: isOverFirstApron && !isOverSecondApron ? CBA_2026_27.taxpayerMle : 0,
      roomMleRemaining: isUnderCap ? CBA_2026_27.roomMle : 0,
      baeAvailable: !isUnderCap && !isOverFirstApron,
      tpes: isUnderCap ? [] : teams[teamId].exceptions.tpes,
    };
  }

  // 严格守恒校准初始 24 场常规赛快照（保证开局全联盟 30 队总胜场 === 总负场，且每队均为 24 场，同时完全保留 30 队强弱梯队！）
  const allTeamList = Object.values(teams).sort(
    (a, b) => b.wins / Math.max(1, b.wins + b.losses) - a.wins / Math.max(1, a.wins + a.losses)
  );
  // 30 队对称 24 场分布（总和严格 = 360 胜 / 360 负，最强 19-5，最弱 5-19）
  const balancedWins24 = [
    19, 18, 17, 17, 16, 16, 15, 15, 14, 14,
    13, 13, 13, 12, 12, 12, 12, 11, 11, 11,
    10, 10, 9, 9, 8, 8, 7, 7, 6, 5,
  ];
  allTeamList.forEach((t, idx) => {
    const w = balancedWins24[idx] ?? 12;
    teams[t.id].wins = w;
    teams[t.id].losses = 24 - w;
  });

  const baseLeague: LeagueState = {
    seasonYear: 2027,
    currentDate: '2026-12-14',
    phase: 'REGULAR_SEASON',
    tradeDeadlineDate: '2027-02-04',
    userTeamId,
    capRules: CBA_2026_27,
    teams,
    players,
    picks: buildInitialPicks(teams),
    prospects: INITIAL_PROSPECTS.map((p, idx) => {
      // 注入隐藏真值 trueOvr / truePot（包含真实水货/捡漏偏差，让球探考察具有实质信息价值！）
      const hash = ((idx + 1) * 37 + p.name.charCodeAt(0) * 13) % 11; // 0..10
      const ovrSpread = p.ovrRange[1] - p.ovrRange[0];
      const potSpread = p.potRange[1] - p.potRange[0];
      const trueOvr = Math.max(
        p.ovrRange[0] - 2,
        Math.min(p.ovrRange[1] + 2, p.ovrRange[0] + Math.round((hash / 10) * ovrSpread) + (hash === 1 ? -2 : hash === 9 ? 2 : 0))
      );
      const truePot = Math.max(
        trueOvr + 2,
        Math.min(99, p.potRange[0] + Math.round((((hash * 3) % 11) / 10) * potSpread) + (hash === 2 ? -3 : hash === 8 ? 3 : 0))
      );
      return { ...p, trueOvr, truePot };
    }),
    scoutingPoints: 12,
    lotteryCompleted: false,
    gmFired: false,
    // 严格传入 currentDate='2026-12-14'，确保首场未打赛程从 12-15 起步，彻底消灭开局模拟第 1 场时光倒流至 12-08 的 Bug！
    schedule: buildScheduleForTeam(userTeamId, 2026, 24, '2026-12-14'),
    playInResults: [],
    playoffs: null,
    lotteryResults: [],
    freeAgents: [],
    latestAwards: null,
    inbox: buildInboxForTeam(teams, players, userTeamId, CBA_2026_27.seasonLabel, '2026-12-14'),
    leagueNews: [
      {
        id: 'news-open-2026',
        date: '2026-12-08',
        category: 'ai-trade',
        headline: '2026–27 赛季正式开战！交易截止日倒计时开启',
        detail: '全联盟 30 队已完成重磅格局洗牌，常规赛剩余 58 场（含背靠背魔鬼赛程）与 AI 联盟动态交易市场全面激活！',
      },
    ],
    hallOfFame: [],
    records: structuredClone(DEFAULT_LEAGUE_RECORDS),
    allStarRosters: null,
    allNbaTeams: null,
    draftRoom: null,
    pendingOptions: [],
    buyoutPool: [],
    buyoutMarketOpened: false,
    isFantasyLegendsMode: false,
    ownerGoals: [],
    lastWeekRecap: null,
    dynastyHistory: [],
  };

  baseLeague.freeAgents = generateFreeAgentPool(baseLeague);
  baseLeague.ownerGoals = generateOwnerGoals(baseLeague);
  return baseLeague;
}
