import type { TeamCoach } from '@/domain';

/**
 * 30 支 NBA 球队主教练档案（2K27 教练体系评级、擅长攻防体系与加成口径）
 */
export const TEAM_COACHES: Record<string, TeamCoach> = {
  LAL: {
    name: 'JJ·雷迪克', englishName: 'JJ Redick', specialtyLabel: '现代挡拆与空间战术师',
    offenseGrade: 'A', defenseGrade: 'B+', developmentGrade: 'A-',
    preferredOffense: 'pick-and-roll', preferredDefense: 'drop-coverage', synergyBonus: 0.026,
    philosophy: '以东契奇高位挡拆为核心，搭配护框中锋顺下与底角精准射手拉开五外空间。',
  },
  BOS: {
    name: '乔·马祖拉', englishName: 'Joe Mazzulla', specialtyLabel: '极致五外三分魔球教头',
    offenseGrade: 'A+', defenseGrade: 'A', developmentGrade: 'A-',
    preferredOffense: 'pace-and-space', preferredDefense: 'switch-everything', synergyBonus: 0.03,
    philosophy: '崇尚数学最优解：疯狂三分产量配合全场无限换防，用空间撕碎传统沉退阵型。',
  },
  PHI: {
    name: '尼克·纳斯', englishName: 'Nick Nurse', specialtyLabel: '多变联防与巨星调度宗师',
    offenseGrade: 'A', defenseGrade: 'A', developmentGrade: 'B+',
    preferredOffense: 'post-centric', preferredDefense: 'blitz-pnr', synergyBonus: 0.028,
    philosophy: '擅长在季后赛祭出激进夹击与混合联防，最大化恩比德与锋线四巨头天赋。',
  },
  MIA: {
    name: '埃里克·斯波尔斯特拉', englishName: 'Erik Spoelstra', specialtyLabel: '联盟第一临场应变大师',
    offenseGrade: 'A', defenseGrade: 'A+', developmentGrade: 'A+',
    preferredOffense: 'motion', preferredDefense: 'zone-2-3', synergyBonus: 0.032,
    philosophy: '铁血防守纪律与 2-3 联防变阵登峰造极，能将任何阵容打磨成季后赛硬骨头。',
  },
  OKC: {
    name: '马克·戴格诺特', englishName: 'Mark Daigneault', specialtyLabel: '全能五外与新星培养名帅',
    offenseGrade: 'A+', defenseGrade: 'A+', developmentGrade: 'A+',
    preferredOffense: 'pace-and-space', preferredDefense: 'switch-everything', synergyBonus: 0.032,
    philosophy: '全员具备持球与换防能力的无位置篮球，兼具全联盟顶级年轻球员养成速度。',
  },
  SAS: {
    name: '米奇·约翰逊', englishName: 'Mitch Johnson', specialtyLabel: '马刺传切基因传承者',
    offenseGrade: 'A-', defenseGrade: 'A', developmentGrade: 'A+',
    preferredOffense: 'motion', preferredDefense: 'drop-coverage', synergyBonus: 0.027,
    philosophy: '围绕文班亚马历史级护框覆盖构建防守铁幕，进攻端坚持无私传导球。',
  },
  DEN: {
    name: '大卫·阿德尔曼', englishName: 'David Adelman', specialtyLabel: '高原手递手动态进攻专家',
    offenseGrade: 'A+', defenseGrade: 'B+', developmentGrade: 'A-',
    preferredOffense: 'motion', preferredDefense: 'drop-coverage', synergyBonus: 0.028,
    philosophy: '以约基奇弧顶发牌为轴心，通过无穷无尽的无球空切与手递手瓦解防线。',
  },
  GSW: {
    name: '史蒂夫·科尔', englishName: 'Steve Kerr', specialtyLabel: '王朝动态传切宗师',
    offenseGrade: 'A+', defenseGrade: 'A-', developmentGrade: 'B+',
    preferredOffense: 'motion', preferredDefense: 'switch-everything', synergyBonus: 0.03,
    philosophy: '以库里无球引力与连续无球掩护为核心，全联盟最华丽的传切体系。',
  },
  NYK: {
    name: '迈克·布朗', englishName: 'Mike Brown', specialtyLabel: '铁血冠军攻防统筹名帅',
    offenseGrade: 'A', defenseGrade: 'A', developmentGrade: 'B+',
    preferredOffense: 'pick-and-roll', preferredDefense: 'switch-everything', synergyBonus: 0.028,
    philosophy: '强调强硬身体对抗、关键球挡拆点名与高强度防守轮转。',
  },
  HOU: {
    name: '伊梅·乌度卡', englishName: 'Ime Udoka', specialtyLabel: '窒息换防与硬度塑造者',
    offenseGrade: 'B+', defenseGrade: 'A+', developmentGrade: 'A',
    preferredOffense: 'balanced', preferredDefense: 'switch-everything', synergyBonus: 0.028,
    philosophy: '防守立队、寸土不让，辅以杜兰特关键球硬解与申京高位策应。',
  },
  DAL: {
    name: '杰森·基德', englishName: 'Jason Kidd', specialtyLabel: '高大侧翼换防与快攻主帅',
    offenseGrade: 'A-', defenseGrade: 'A-', developmentGrade: 'A-',
    preferredOffense: 'pick-and-roll', preferredDefense: 'drop-coverage', synergyBonus: 0.025,
    philosophy: '充分发挥弗拉格全能防守覆盖与欧文单打终结，兼顾转换反击。',
  },
  CLE: {
    name: '肯尼·阿特金森', englishName: 'Kenny Atkinson', specialtyLabel: '现代双塔空间开发大师',
    offenseGrade: 'A+', defenseGrade: 'A', developmentGrade: 'A',
    preferredOffense: 'pace-and-space', preferredDefense: 'drop-coverage', synergyBonus: 0.029,
    philosophy: '将节奏提速与双内线错开搭配做到极致，常规赛进攻效率常年霸榜。',
  },
  ORL: {
    name: '贾马尔·莫斯利', englishName: 'Jamahl Mosley', specialtyLabel: '铁桶锋线防守构建者',
    offenseGrade: 'B+', defenseGrade: 'A+', developmentGrade: 'A',
    preferredOffense: 'balanced', preferredDefense: 'switch-everything', synergyBonus: 0.027,
    philosophy: '靠联盟第一身高臂展压迫对手每一回合出手，防反一气呵成。',
  },
  IND: {
    name: '里克·卡莱尔', englishName: 'Rick Carlisle', specialtyLabel: '冠军级七秒快打名帅',
    offenseGrade: 'A+', defenseGrade: 'B', developmentGrade: 'A-',
    preferredOffense: 'seven-seconds', preferredDefense: 'blitz-pnr', synergyBonus: 0.029,
    philosophy: '用窒息节奏拖垮对手体能，哈利伯顿推进快攻与早攻三分赏心悦目。',
  },
  MIN: {
    name: '克里斯·芬奇', englishName: 'Chris Finch', specialtyLabel: '自由流动进攻架构师',
    offenseGrade: 'A', defenseGrade: 'A-', developmentGrade: 'A-',
    preferredOffense: 'pace-and-space', preferredDefense: 'drop-coverage', synergyBonus: 0.026,
    philosophy: '释放爱德华兹与拉梅洛·鲍尔的创造力，同时依托戈贝尔稳固篮下。',
  },
  DET: {
    name: 'JB·比克斯塔夫', englishName: 'J.B. Bickerstaff', specialtyLabel: '铁血文化与青年军教头',
    offenseGrade: 'B+', defenseGrade: 'A', developmentGrade: 'A',
    preferredOffense: 'pick-and-roll', preferredDefense: 'pack-paint', synergyBonus: 0.025,
    philosophy: '以坎宁安挡拆为轴，打造底特律传统强硬篮板与禁区对抗。',
  },
  LAC: {
    name: '泰伦·卢', englishName: 'Tyronn Lue', specialtyLabel: '季后赛战术拆解大师',
    offenseGrade: 'A', defenseGrade: 'A-', developmentGrade: 'B+',
    preferredOffense: 'pick-and-roll', preferredDefense: 'switch-everything', synergyBonus: 0.028,
    philosophy: '最擅长在七场四胜制系列赛中精准打击对手弱点并最大化球星单打。',
  },
  MIL: {
    name: '道格·里弗斯', englishName: 'Doc Rivers', specialtyLabel: '资深冠军更衣室统帅',
    offenseGrade: 'B+', defenseGrade: 'B+', developmentGrade: 'B',
    preferredOffense: 'pace-and-space', preferredDefense: 'drop-coverage', synergyBonus: 0.021,
    philosophy: '围绕希罗与迈尔斯·特纳重构外线空间与沉退护框体系。',
  },
  TOR: {
    name: '达科·拉贾科维奇', englishName: 'Darko Rajakovic', specialtyLabel: '欧洲团队传导与养成派',
    offenseGrade: 'A-', defenseGrade: 'A-', developmentGrade: 'A',
    preferredOffense: 'motion', preferredDefense: 'switch-everything', synergyBonus: 0.025,
    philosophy: '结合伦纳德单防统治力与巴恩斯全能组织，强调整体分享球。',
  },
  POR: {
    name: '昌西·比卢普斯', englishName: 'Chauncey Billups', specialtyLabel: '后场双枪转换进攻主帅',
    offenseGrade: 'B+', defenseGrade: 'B+', developmentGrade: 'A-',
    preferredOffense: 'seven-seconds', preferredDefense: 'blitz-pnr', synergyBonus: 0.023,
    philosophy: '释放莫兰特与夏普极限速度，搭配老将霍勒迪稳住外线防守下限。',
  },
  MEM: {
    name: '图奥马斯·伊萨洛', englishName: 'Tuomas Iisalo', specialtyLabel: '欧洲极速高频挡拆革新者',
    offenseGrade: 'A', defenseGrade: 'A-', developmentGrade: 'A',
    preferredOffense: 'seven-seconds', preferredDefense: 'drop-coverage', synergyBonus: 0.026,
    philosophy: '独树一帜的高频短轮换节奏与极速二次掩护，极大激活年轻人活力。',
  },
  ATL: {
    name: '奎因·斯奈德', englishName: 'Quin Snyder', specialtyLabel: '空间跑位与防守结构派',
    offenseGrade: 'A-', defenseGrade: 'B+', developmentGrade: 'A-',
    preferredOffense: 'pace-and-space', preferredDefense: 'switch-everything', synergyBonus: 0.024,
    philosophy: '围绕杰伦·约翰逊与戴森·丹尼尔斯打造长臂换防反击铁军。',
  },
  PHX: {
    name: '乔丹·奥特', englishName: 'Jordan Ott', specialtyLabel: '现代外线火力整合教头',
    offenseGrade: 'A-', defenseGrade: 'B', developmentGrade: 'B+',
    preferredOffense: 'pace-and-space', preferredDefense: 'drop-coverage', synergyBonus: 0.022,
    philosophy: '依托布克中远投引力与穆雷外线撕咬力重建球队攻防秩序。',
  },
  SAC: {
    name: '道格·克里斯蒂', englishName: 'Doug Christie', specialtyLabel: '强硬防守与手递手主帅',
    offenseGrade: 'B+', defenseGrade: 'B+', developmentGrade: 'B+',
    preferredOffense: 'motion', preferredDefense: 'blitz-pnr', synergyBonus: 0.022,
    philosophy: '延续萨博尼斯高位手递手进攻同时狠抓外线防守拼抢。',
  },
  NOP: {
    name: '威利·格林', englishName: 'Willie Green', specialtyLabel: '禁区冲击与团队凝聚主帅',
    offenseGrade: 'B+', defenseGrade: 'B+', developmentGrade: 'A-',
    preferredOffense: 'post-centric', preferredDefense: 'pack-paint', synergyBonus: 0.022,
    philosophy: '发挥锡安无人可挡的油漆区破坏力，外围配置墨菲与琼斯拉开空间。',
  },
  CHI: {
    name: '比利·多诺万', englishName: 'Billy Donovan', specialtyLabel: '多控卫推进与纪律教练',
    offenseGrade: 'B+', defenseGrade: 'B+', developmentGrade: 'A-',
    preferredOffense: 'seven-seconds', preferredDefense: 'pack-paint', synergyBonus: 0.022,
    philosophy: '用吉迪与怀特的转换节奏带动年轻锋线快速成长。',
  },
  CHA: {
    name: '查尔斯·李', englishName: 'Charles Lee', specialtyLabel: '冠军助教出身空间革新派',
    offenseGrade: 'B+', defenseGrade: 'B+', developmentGrade: 'A',
    preferredOffense: 'pace-and-space', preferredDefense: 'drop-coverage', synergyBonus: 0.023,
    philosophy: '围绕布兰登·米勒与纳兹·里德打造高出手三分与护框体系。',
  },
  BKN: {
    name: '乔迪·费尔南德斯', englishName: 'Jordi Fernandez', specialtyLabel: '国际篮坛强硬执教新星',
    offenseGrade: 'B+', defenseGrade: 'A-', developmentGrade: 'A',
    preferredOffense: 'motion', preferredDefense: 'blitz-pnr', synergyBonus: 0.024,
    philosophy: '注重无球执行力与每球必争的防守硬度，极擅发掘年轻球员潜力。',
  },
  UTA: {
    name: '威尔·哈迪', englishName: 'Will Hardy', specialtyLabel: '鬼才战术画板少帅',
    offenseGrade: 'A', defenseGrade: 'B', developmentGrade: 'A',
    preferredOffense: 'motion', preferredDefense: 'zone-2-3', synergyBonus: 0.025,
    philosophy: '极具想象力的底线球与无球掩护设计，悉心雕琢榜眼彼得森与马尔卡宁。',
  },
  WAS: {
    name: '布莱恩·基夫', englishName: 'Brian Keefe', specialtyLabel: '重建养成与锋线防守教头',
    offenseGrade: 'B', defenseGrade: 'B+', developmentGrade: 'A',
    preferredOffense: 'pick-and-roll', preferredDefense: 'drop-coverage', synergyBonus: 0.021,
    philosophy: '在特雷·杨+浓眉即战力与状元迪班萨长期培养之间寻找平衡。',
  },
};
