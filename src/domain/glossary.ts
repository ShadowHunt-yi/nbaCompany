export type GlossaryCategory =
  | 'salary-cap'
  | 'contract'
  | 'trade'
  | 'draft'
  | 'game-system';

export interface GlossaryEntry {
  id: string;
  term: string;
  aliases: string[];
  category: GlossaryCategory;
  shortDef: string;
  longDef: string;
  formula?: string;
  appliesTo: 'pro-only' | 'both';
  related: string[];
  nbaRef?: string;
}

export const GLOSSARY_CATEGORY_META: Record<
  GlossaryCategory,
  { label: string; description: string }
> = {
  'salary-cap': {
    label: '薪资帽与红线',
    description: '决定球队薪资结构、税负惩罚与硬帽限制的核心财务边界',
  },
  contract: {
    label: '合同与特例',
    description: '续约权利、中产特例、自由球员规则与合同保护条款',
  },
  trade: {
    label: '交易规则',
    description: '专业模式下约束球队交易配平、现金与时间窗口的 CBA 规则',
  },
  draft: {
    label: '选秀与资产',
    description: '选秀权保护、互换机制与未来首轮签流动限制',
  },
  'game-system': {
    label: '球队与模拟系统',
    description: '双模式完全共享的更衣室氛围、老板评价与球员养成体系',
  },
};

export const GLOSSARY_ENTRIES: GlossaryEntry[] = [
  // ===================== 1. 薪资帽与红线 (salary-cap) =====================
  {
    id: 'salary-cap',
    term: '薪资帽',
    aliases: ['Salary Cap', '工资帽', '软帽', 'Cap'],
    category: 'salary-cap',
    shortDef: '联盟设定的球队基础总薪资软上限，低于此线可用裸空间签约。',
    longDef:
      '薪资帽是 NBA 劳资协议设定的基准软帽，本游戏 2026–27 赛季口径为 $164.96M（后续每季随联盟营收增长 5%–8%）。球队总薪资加上 Cap Hold 低于薪资帽时，可以直接使用薪资空间签下任意自由球员或在交易中直接吃进合同。超过薪资帽后球队并非无法引援，而是必须依靠鸟权、中产特例、底薪特例或满足配平的交易进行补强。简易与专业模式均实时追踪该数值。',
    formula: '2026–27 基准：$164,961,000（穷鬼线为 90% 即 $148,465,000）',
    appliesTo: 'both',
    related: ['cap-space', 'luxury-tax', 'cap-hold', 'bird-rights'],
    nbaRef: 'CBA Article VII, Section 2 — Team Salary Cap',
  },
  {
    id: 'luxury-tax',
    term: '奢侈税线',
    aliases: ['Luxury Tax', 'Luxury Tax Line', '奢侈税', '税线'],
    category: 'salary-cap',
    shortDef: '总薪资超此红线须向联盟缴纳阶梯罚金，连续超线税率飙升。',
    longDef:
      '奢侈税线是控制豪门球队无限堆砌球星的财务红线，本游戏 2026–27 赛季口径为 $200.43M。赛季结算时，球队总薪资超出奢侈税线的部分按每 $5M 一档累进计税；若连续 3/4 个赛季触发奢侈税将升级为“超级奢侈税”，税率进一步上浮。高额奢侈税会直接消耗球队盈利并给 GM 信任考核施加压力，但若顺利夺冠老板通常愿意买单。',
    formula: '2026–27 基准：$200,428,000（超额部分按 1.5x → 4.75x 阶梯征税）',
    appliesTo: 'both',
    related: ['salary-cap', 'first-apron', 'gm-trust'],
    nbaRef: 'CBA Article VII, Section 2(f) — Luxury Tax',
  },
  {
    id: 'first-apron',
    term: '第一土豪线',
    aliases: ['First Apron', '第一围裙线', '一档土豪线', 'Apron 1'],
    category: 'salary-cap',
    shortDef: '高于奢侈税线的硬性运营红线，专业模式收紧配平并限制特例。',
    longDef:
      '第一土豪线位于奢侈税线上方，本游戏 2026–27 赛季为 $209.02M。在本游戏专业模式中，一旦交易后球队薪资超过第一土豪线，交易薪资配平比例从 125% + $100K 收紧为严苛的 100%（接收薪资不得高于送出薪资），且无法动用上季遗留的交易特例。此外，动用全额中产特例或双年特例签约都会把球队“硬帽”锁死在该线以下。',
    formula: '2026–27 基准：$209,015,000；超线后交易需满足 接收薪资 ≤ 送出薪资 × 100%',
    appliesTo: 'pro-only',
    related: ['luxury-tax', 'second-apron', 'salary-matching', 'full-mle', 'hard-cap'],
    nbaRef: 'CBA Article VII, Section 2(h) — First Apron Level',
  },
  {
    id: 'second-apron',
    term: '第二土豪线',
    aliases: ['Second Apron', '第二围裙线', '二档土豪线', 'Apron 2'],
    category: 'salary-cap',
    shortDef: '联盟最严苛的薪资红线，禁止聚合薪资、送现金及使用迷你中产。',
    longDef:
      '第二土豪线是 2023 版 CBA 引入的终极超级阵容限制线，本游戏 2026–27 赛季口径为 $221.69M。专业模式下，超过第二土豪线的球队将触发四重枷锁：① 交易接收薪资 ≤ 100% 送出薪资；② 禁止将多名球员的薪资打包聚合（No Aggregation）换取单名更高薪球员；③ 交易禁止送出现金；④ 彻底失去迷你中产特例资格。建议争冠队在越线前务必规划好未来 3 年的阵容弹性。',
    formula: '2026–27 基准：$221,686,000；禁止薪资聚合 + 禁止送现金 + 禁用迷你中产',
    appliesTo: 'pro-only',
    related: ['first-apron', 'salary-matching', 'taxpayer-mle', 'hard-cap'],
    nbaRef: 'CBA Article VII, Section 2(i) — Second Apron Level',
  },
  {
    id: 'cap-space',
    term: '薪资空间',
    aliases: ['Cap Space', '帽下空间', '裸空间'],
    category: 'salary-cap',
    shortDef: '工资帽减去保障合同与 Cap Hold 后可直接用于签约或吃合同的余额。',
    longDef:
      '薪资空间代表球队在工资帽以下的真实可用额度，等于薪资帽减去现有球员保障薪资、未放弃的 Cap Hold 以及未满 12 人时的空位虚拟占位。在专业模式交易中，若球队在接收新合同后总薪资仍低于薪资帽，则无需遵守薪资配平比例，可直接用薪资空间吃进不对等合同。重建球队常通过交易到期合同或放弃自由球员鸟权来腾出大额薪资空间。',
    formula: '薪资空间 = max(0, 薪资帽 − 球队保障总薪资 − Cap Hold 总额)',
    appliesTo: 'both',
    related: ['salary-cap', 'cap-hold', 'room-mle', 'salary-matching'],
    nbaRef: 'CBA Article VII, Section 4 — Team Salary Computation',
  },
  {
    id: 'cap-hold',
    term: 'Cap Hold',
    aliases: ['薪资占位', '虚拟占位', '自由球员占位'],
    category: 'salary-cap',
    shortDef: '未续约也未放弃的自由球员在薪资表上占据的虚拟额度。',
    longDef:
      'Cap Hold 是防止球队利用规则漏洞“先用帽下空间大肆签约、再用鸟权无限帽上续约自家球星”的平衡机制。进入休赛期后，队内尚未签约但保留鸟权的自由球员会自动按上季薪资的 150%（低薪球员为 190%，上限为顶薪）计入球队总薪资，未签约的首轮新秀也会按顺位标准工资产生占位。玩家可随时点击“放弃权利（Renounce）”清除 Cap Hold 以释放薪资空间，但代价是永久丧失该球员的鸟权。',
    formula: '全鸟权占位 = min(顶薪, 上季薪资 × 150%)；放弃鸟权后占位归零',
    appliesTo: 'both',
    related: ['salary-cap', 'cap-space', 'bird-rights', 'moratorium'],
    nbaRef: 'CBA Article VII, Section 4(d) — Free Agent Amounts',
  },
  {
    id: 'hard-cap',
    term: '硬帽',
    aliases: ['Hard Cap', '硬工资帽', '第一土豪线硬帽'],
    category: 'salary-cap',
    shortDef: '触发特定特例后本赛季任何时刻都绝对不可突破的薪资天花板。',
    longDef:
      'NBA 平时采用软帽制度，但在球队于同一赛季内使用了全额中产特例（超迷你中产部分）、双年特例或通过先签后换接收球员时，系统将立即在该队身上激活“第一土豪线硬帽”。一旦被硬帽锁定，专业模式下该队在本赛季剩余时间内无论通过交易还是签约，总薪资都绝对不能超过第一土豪线哪怕 $1。硬帽状态会在下一个休赛期自动解除。',
    formula: '触发硬帽后全年约束：球队总薪资 ≤ 第一土豪线（$209,015,000）',
    appliesTo: 'pro-only',
    related: ['first-apron', 'full-mle', 'bi-annual-exception'],
    nbaRef: 'CBA Article VII, Section 2(h) — Apron Hard Cap Trigger',
  },

  // ===================== 2. 合同与特例 (contract) =====================
  {
    id: 'bird-rights',
    term: '鸟权',
    aliases: ['Full Bird Rights', '伯德条款', '全鸟权', 'Larry Bird Exception'],
    category: 'contract',
    shortDef: '球员连续效力满 3 季后，母队可无视薪资帽开出顶薪续约的特权。',
    longDef:
      '鸟权以凯尔特人传奇拉里·伯德命名，是 NBA 鼓励球队留住自家核心的基石条款。球员连续在同一支球队效力满 3 个赛季（期间被交易可完整继承鸟权，若在自由市场离队则重置）即获得完整鸟权。母队可无视薪资帽上限，为其提供最长 5 年、年涨幅高达 8% 的顶薪续约合同；且在专业模式中，交易得到到期球星同时意味着继承其宝贵的鸟权。',
    formula: '效力满 3 季激活：帽上最高续约 5 年 · 顶薪 · 年涨幅 8%',
    appliesTo: 'both',
    related: ['early-bird-rights', 'non-bird-rights', 'cap-hold', 'one-year-bird-consent'],
    nbaRef: 'CBA Article VII, Section 6(b)(1) — Qualifying Veteran Free Agent',
  },
  {
    id: 'early-bird-rights',
    term: '早鸟权',
    aliases: ['Early Bird Rights', '早伯德条款', 'Early Bird'],
    category: 'contract',
    shortDef: '球员连续效力满 2 季后，母队可在帽上提供中等涨幅续约的权利。',
    longDef:
      '当球员连续为同一球队（或通过交易继承年限）效力满 2 个赛季且未经历自由市场离队时，自动激活早鸟权。母队可在超过薪资帽的情况下，为其开出起薪为“上赛季薪资 175%”或“联盟平均薪资 105%”（取两者较高值）的新合同，合同年限须为 2 至 4 年、年涨幅最高 8%。早鸟权常用于留住性价比爆发的中产签约或轮换主力。',
    formula: '效力满 2 季激活：起薪 ≤ max(上季薪资 × 175%, 联盟均薪 × 105%)，2–4 年',
    appliesTo: 'both',
    related: ['bird-rights', 'non-bird-rights', 'cap-hold'],
    nbaRef: 'CBA Article VII, Section 6(b)(2) — Early Qualifying Veteran Free Agent',
  },
  {
    id: 'non-bird-rights',
    term: '非鸟权',
    aliases: ['Non-Bird Rights', '非伯德条款', 'Non-Bird'],
    category: 'contract',
    shortDef: '效力仅 1 季的自由球员续约权利，帽上最高按上季 120% 起薪续约。',
    longDef:
      '仅代表球队效力 1 个赛季的自由球员既无全鸟权也无早鸟权，适用非鸟权条款。母队仍可在薪资帽以上直接续约该球员，无需消耗中产特例，但首年起薪最高只能达到其上赛季薪资的 120%（或底薪的 120%，取较高者），最长可签 4 年且年涨幅上限为 5%。对于一年短约来投并打出好表现的老将，非鸟权往往难以匹配外部高价竞争。',
    formula: '效力 1 季激活：起薪 ≤ 上季薪资 × 120%，最长 4 年，年涨幅 5%',
    appliesTo: 'both',
    related: ['bird-rights', 'early-bird-rights', 'full-mle'],
    nbaRef: 'CBA Article VII, Section 6(b)(3) — Non-Qualifying Veteran Free Agent',
  },
  {
    id: 'full-mle',
    term: '全额中产特例',
    aliases: ['Full MLE', 'Non-Taxpayer MLE', '全额中产', 'NTMLE'],
    category: 'contract',
    shortDef: '帽上但未超第一土豪线的球队每年可用的主力级引援特例。',
    longDef:
      '全额中产特例（非纳税人中产）是帽上球队在自由市场补强首发或超级第六人的最主要武器，本游戏 2026–27 赛季额度为 $14.10M，可拆分签多人、单份最长 4 年。使用全额中产中超出迷你中产额度的部分时，将立即触发第一土豪线硬帽，导致球队整季薪资被锁死在第一土豪线以下。该特例每赛季休赛期重置，不可跨年累计。',
    formula: '2026–27 额度：$14,104,000（最长 4 年；使用超 $5.68M 触发第一土豪线硬帽）',
    appliesTo: 'both',
    related: ['taxpayer-mle', 'room-mle', 'first-apron', 'hard-cap'],
    nbaRef: 'CBA Article VII, Section 6(c) — Non-Taxpayer Mid-Level Salary Exception',
  },
  {
    id: 'taxpayer-mle',
    term: '迷你中产特例',
    aliases: ['Taxpayer MLE', 'Mini MLE', '迷你中产', '纳税人中产', 'TPMLE'],
    category: 'contract',
    shortDef: '第一与第二土豪线之间球队可用的精简版中产，超二档土豪线禁用。',
    longDef:
      '迷你中产特例（纳税人中产）专为高薪争冠球队设计，本游戏 2026–27 赛季额度为 $5.69M，最长可签 2 年，使用它不会触发第一土豪线硬帽，但会触发第二土豪线硬帽。一旦球队总薪资已经突破第二土豪线，则彻底丧失迷你中产特例的使用权，在自由市场只能开出老将底薪。',
    formula: '2026–27 额度：$5,685,000（最长 2 年；仅限未超第二土豪线球队）',
    appliesTo: 'both',
    related: ['full-mle', 'room-mle', 'second-apron'],
    nbaRef: 'CBA Article VII, Section 6(d) — Taxpayer Mid-Level Salary Exception',
  },
  {
    id: 'room-mle',
    term: '空间中产特例',
    aliases: ['Room MLE', '空间中产', 'RMLE'],
    category: 'contract',
    shortDef: '帽下球队在花光裸薪资空间后额外获得的补充签约特例。',
    longDef:
      '如果一支球队休赛期选择降至工资帽以下并直接用裸空间签人，系统会自动收回其全额中产与双年特例，并改为授予一份空间中产特例。本游戏 2026–27 赛季空间中产额度为 $8.78M，最长可签 2 年，非常适合重建或腾空薪资的大球市在签完核心巨星后，再补进一名可靠轮换老将。',
    formula: '2026–27 额度：$8,781,000（最长 2 年；与全额中产/双年特例互斥）',
    appliesTo: 'both',
    related: ['cap-space', 'full-mle', 'taxpayer-mle'],
    nbaRef: 'CBA Article VII, Section 6(e) — Mid-Level Exception for Room Teams',
  },
  {
    id: 'bi-annual-exception',
    term: '双年特例',
    aliases: ['Bi-Annual Exception', 'BAE', '双年条款'],
    category: 'contract',
    shortDef: '隔年可用一次的小额帽上引援特例，使用即触发第一土豪线硬帽。',
    longDef:
      '双年特例是一份可供帽上非硬帽球队使用的小额签约工具，本游戏 2026–27 赛季额度为 $5.13M，最长签约 2 年。顾名思义，该特例不能连续两个赛季使用——今年动用后，下一赛季自动锁定为不可用。此外，使用双年特例会立刻触发第一土豪线硬帽，因此高薪球队在使用前须确认自身距一档土豪线仍有足够缓冲。',
    formula: '2026–27 额度：$5,134,000（最长 2 年；隔季可用，触发第一土豪线硬帽）',
    appliesTo: 'both',
    related: ['full-mle', 'first-apron', 'hard-cap'],
    nbaRef: 'CBA Article VII, Section 6(f) — Bi-Annual Exception',
  },
  {
    id: 'traded-player-exception',
    term: '交易特例',
    aliases: ['Traded Player Exception', 'TPE', '交易特例额度'],
    category: 'contract',
    shortDef: '不等额交易中多送出薪资方获得的 1 年期合同吸收信用额度。',
    longDef:
      '在专业模式下，当球队在交易中送出的球员总薪资大于接收的球员总薪资时，差额部分会转化为一份有效期为 1 年的交易特例（TPE）。后续交易中，球队无需送出匹配球员即可直接用该 TPE 吃进一份薪资不超过“TPE 额度 + $100K”的合同；但 TPE 不可与队内其他球员的薪资打包合并以换取更高薪球星，且超第一土豪线球队禁止使用过往赛季留存的 TPE。本规则仅在专业模式生效。',
    formula: '生成额度 = 送出薪资 − 接收薪资；可单独吸收 ≤ TPE + $100,000 的合同',
    appliesTo: 'pro-only',
    related: ['salary-matching', 'first-apron', 'cap-space'],
    nbaRef: 'CBA Article VII, Section 6(j) — Traded Player Exception',
  },
  {
    id: 'restricted-free-agent',
    term: '受限制自由球员',
    aliases: ['Restricted Free Agent', 'RFA', '受限自由球员'],
    category: 'contract',
    shortDef: '母队享有 48 小时报价匹配权的自由球员，可强行留住新星。',
    longDef:
      '受限制自由球员（RFA）主要产生于 4 年首轮新秀合同期满、且母队及时开出 Qualifying Offer 的年轻球员。在自由市场中，其他球队可以向 RFA 开出正式报价单（Offer Sheet），一旦球员签字，母队拥有 2 个游戏日（48 小时）的匹配窗口：选择匹配则按完全相同合同留队，放弃匹配则球员加盟报价方。这让母队几乎不会白白失去自家培养的年轻核心。',
    formula: '触发条件：首轮 4 年期满 + 母队开出 QO；母队匹配窗口 = 2 天',
    appliesTo: 'both',
    related: ['qualifying-offer', 'moratorium', 'bird-rights'],
    nbaRef: 'CBA Article XI, Section 5 — Right of First Refusal',
  },
  {
    id: 'qualifying-offer',
    term: 'Qualifying Offer',
    aliases: ['QO', '资质报价', '合格报价'],
    category: 'contract',
    shortDef: '母队为激活新秀期满球员受限制自由球员身份开出的 1 年标准报价。',
    longDef:
      '在每年休赛期的“选项与资质报价”阶段，母队可以向即将合同到期的首轮新秀开出 Qualifying Offer（QO）。开出 QO 后，该球员立刻获得受限制自由球员（RFA）标签，母队从而锁定匹配权；若市场遇冷或球员一心想早日试水完全自由市场，球员也可直接签署这份 1 年 QO 合同打完最后一年并在次年成为完全自由球员（同时获得一年伯德条款交易否决权）。',
    formula: '阶段：OPTIONS_AND_QO 开出；额度依新秀顺位为第 4 年薪资的 125%–140%',
    appliesTo: 'both',
    related: ['restricted-free-agent', 'one-year-bird-consent', 'bird-rights'],
    nbaRef: 'CBA Article XI, Section 4 — Qualifying Offer',
  },
  {
    id: 'no-trade-clause',
    term: '交易否决权',
    aliases: ['No-Trade Clause', 'NTC', '霸王条款'],
    category: 'contract',
    shortDef: '赋予超级老将一票否决任何涉及自身交易方案的稀缺合同条款。',
    longDef:
      '交易否决权（NTC）是 NBA 极其罕见的特权条款，只有联盟效力满 8 年且为当前球队效力满 4 年的球星在重新签约时才有资格写入合同。本游戏中该规则仅在专业模式生效：当你的交易草案包含持有 NTC 的球员时，系统会根据目标球队的争冠实力、球权地位与球员士气判断其是否同意放弃否决权；一旦被拒绝，该交易将产生阻断级违规，无法提交。',
    formula: '专业模式校验：NTC 球员仅在目标队为争冠期或意愿分 ≥ 70 时放行',
    appliesTo: 'pro-only',
    related: ['trade-kicker', 'one-year-bird-consent', 'morale'],
    nbaRef: 'CBA Article XXIV, Section 1 — No-Trade Provisions',
  },
  {
    id: 'trade-kicker',
    term: '交易保证金',
    aliases: ['Trade Kicker', 'Trade Bonus', '交易奖金'],
    category: 'contract',
    shortDef: '球员被交易时自动触发的额外薪资补偿，最高可达剩余合同 15%。',
    longDef:
      '交易保证金是保护球员免受频繁交易冲击的经济条款，通常为剩余保障合同总额的 5%–15%。在本游戏专业模式中，一旦含交易保证金的球员被放入交易，保证金会均摊计入其剩余各年的接收方帽上薪资（但上浮后不得超过该球员对应球龄的顶薪上限），这会直接拉高接收方的薪资配平要求并可能令球队意外触发奢侈税或土豪线。简易模式自动忽略此项计算。',
    formula: '年薪资增幅 = (剩余合同总额 × 保证金比例) ÷ 剩余年数（不超顶薪）',
    appliesTo: 'pro-only',
    related: ['salary-matching', 'no-trade-clause', 'first-apron'],
    nbaRef: 'CBA Article II, Section 3(k) — Trade Bonus',
  },
  {
    id: 'one-year-bird-consent',
    term: '一年伯德条款限制',
    aliases: ['One-Year Bird Consent', '隐性交易否决权', '一年鸟权否决'],
    category: 'contract',
    shortDef: '签下 1 年合同且季末将获鸟权的球员自带隐性交易否决权。',
    longDef:
      '如果一名球员签下 1 年短约（或 1+1 含选项合同）且打完本季即可在母队获得全鸟权或早鸟权，在专业模式下该球员自动获得隐性交易否决权。原因在于一旦被交易，球员将丧失鸟权并蒙受续约经济损失，因此联盟赋予其否决交易的权利（接受 QO 的球员同样享有此保护）。简易模式自动忽略此限制。',
    formula: '专业模式校验：1 年合同 + 季末鸟权/早鸟权 = 需球员同意方可交易',
    appliesTo: 'pro-only',
    related: ['bird-rights', 'no-trade-clause', 'qualifying-offer'],
    nbaRef: 'CBA Article XXIV, Section 2 — One-Year Bird Consent',
  },

  // ===================== 3. 交易规则 (trade) =====================
  {
    id: 'salary-matching',
    term: '薪资配平',
    aliases: ['Salary Matching', '薪资匹配', '125%配平'],
    category: 'trade',
    shortDef: '帽上球队交易时，送出与接收薪资必须符合的比例规则。',
    longDef:
      '薪资配平是专业模式交易的核心门槛。总薪资高于工资帽但未超第一土豪线的球队，必须满足“送出薪资 × 1.25 + $100,000 ≥ 接收薪资”；若球队交易后处于第一土豪线以上，配平比例收紧为 100%（接收 ≤ 送出）；若处于第二土豪线以上，更禁止将多名球员薪资打包聚合去换取单名高薪球星。本规则仅在专业模式生效，简易模式会自动视为合法。',
    formula: '常规帽上：送出 × 1.25 + $100,000 ≥ 接收；超土豪线：送出 × 1.00 ≥ 接收',
    appliesTo: 'pro-only',
    related: ['first-apron', 'second-apron', 'traded-player-exception', 'cap-space'],
    nbaRef: 'CBA Article VII, Section 6(j)(1) — Simultaneous Trade Matching',
  },
  {
    id: 'trade-deadline',
    term: '交易截止日',
    aliases: ['Trade Deadline', '交易截止时间', '季中截止日'],
    category: 'trade',
    shortDef: '常规赛中后段关闭交易窗口的最后期限，此后须待季后赛结束重启。',
    longDef:
      '每个赛季常规赛进行至 2 月初（本游戏固定为 2 月第 1 个周四，约完成 52 场比赛）时，联盟将迎来交易截止日。截止日之前，争冠队会积极补强冲刺季后赛，重建队则趁机兜售到期老将换取选秀权；截止日一过，所有球队交易通道将彻底冻结，直到本季总决赛落幕、进入选秀周才会重新开启。请务必在截止日前完成关键阵容微调。',
    formula: '2026–27 赛季交易截止日：2027 年 2 月 4 日（约第 52 场）',
    appliesTo: 'both',
    related: ['moratorium', 'salary-matching', 'team-chemistry'],
    nbaRef: 'NBA Operations Manual — Annual Trade Deadline',
  },
  {
    id: 'moratorium',
    term: 'Moratorium 冻结期',
    aliases: ['Moratorium', '冻结期', '自由市场冻结期', 'July Moratorium'],
    category: 'trade',
    shortDef: '每年 7 月初自由市场开启后的 5 天谈判缓冲与审计窗口。',
    longDef:
      'Moratorium 是 NBA 休赛期每年 7 月 1 日至 7 月 5 日的官方冻结窗口，用于联盟完成上季篮球相关收入审计并正式公布新赛季薪资帽与土豪线数值。在本游戏的冻结期内，你可以与自由球员展开谈判并达成口头协议、处理队内 Cap Hold 以及拟定交易草案，但所有正式签约和交易落盘都会在 7 月 6 日冻结期解除的一刻统一生效。',
    formula: '休赛期 7 月 1 日 – 7 月 5 日：仅限口头谈判，7 月 6 日正式生效',
    appliesTo: 'both',
    related: ['cap-hold', 'restricted-free-agent', 'salary-cap'],
    nbaRef: 'CBA Article VII, Section 12 — July Moratorium Period',
  },

  // ===================== 4. 选秀与资产 (draft) =====================
  {
    id: 'pick-protection',
    term: '选秀权保护',
    aliases: ['Pick Protection', '首轮保护', '乐透保护', 'Top-3 Protected'],
    category: 'draft',
    shortDef: '约定选秀权落入指定高顺位区间时仍由原队保留的风险对冲条款。',
    longDef:
      '在专业模式交易选秀权时，你可以为送出的首轮签附加“前 3 / 前 5 / 前 10 / 乐透（前 14）”保护条款，防止球队遭遇意外伤病战绩崩盘后白白送出状元签。若乐透抽签后该签确实落入保护区间，原队将保留这枚选秀权，而债务按约定顺延至次年或转化为两枚次轮签。保护范围越宽，该选秀权在 AI 评估中的交易价值折价就越大。本条款仅在专业模式可配置。',
    formula: 'AI 价值折算：无保护 100%｜前3 92%｜前5 86%｜前10 75%｜乐透保护 66%',
    appliesTo: 'pro-only',
    related: ['pick-swap', 'stepien-rule'],
    nbaRef: 'NBA Draft Pick Conveyance & Protection Rules',
  },
  {
    id: 'pick-swap',
    term: '选秀权互换',
    aliases: ['Pick Swap', '首轮互换', '互换权'],
    category: 'draft',
    shortDef: '约定选秀夜有权用己方顺位置换对方更优顺位的灵活资产形式。',
    longDef:
      '选秀权互换允许一方在未来指定年份的选秀夜，选择是否与另一方交换各自的首轮签位（持有互换权的一方必然拿走顺位更靠前的那枚签）。由于互换后双方依然各自保有一枚首轮签，互换权绝不会违反 Stepien 规则，因此成为豪门梭哈换巨星时最常搭配的隔年补充筹码。本资产形态仅在专业模式生效。',
    formula: '互换权不消耗首轮签数量，天然规避 Stepien 规则限制',
    appliesTo: 'pro-only',
    related: ['stepien-rule', 'pick-protection'],
    nbaRef: 'NBA Draft Pick Swap Rights',
  },
  {
    id: 'stepien-rule',
    term: 'Stepien 规则',
    aliases: ['Stepien Rule', '史泰平规则', '连续无首轮禁令'],
    category: 'draft',
    shortDef: '禁止球队通过交易导致未来连续两个选秀年都没有任何首轮签。',
    longDef:
      'Stepien 规则源于 1980 年代骑士老板泰德·史泰平疯狂贱卖未来首轮签的历史教训，旨在防止球队彻底透支未来。在本游戏专业模式中，交易校验器会扫描每支球队未来 7 年的首轮签持有清单：如果交易完成后存在任意相邻两年（如 2028 与 2029）均没有任何首轮签（即使不是自己的，只要手握任意他队首轮签即可满足），交易将被直接阻断。可以通过搭配选秀权互换或隔年送签绕开此限制。',
    formula: '专业模式校验：未来任意相邻两年 (Y, Y+1) 须至少合计保有 ≥ 1 枚无冲突首轮签',
    appliesTo: 'pro-only',
    related: ['pick-swap', 'pick-protection'],
    nbaRef: 'NBA Ted Stepien Rule (1983 Amendment)',
  },

  // ===================== 5. 球队与模拟系统 (game-system) =====================
  {
    id: 'gm-trust',
    term: 'GM 信任',
    aliases: ['GM Trust', '老板信任度', '老板满意度', 'Owner Patience'],
    category: 'game-system',
    shortDef: '球队老板对玩家建队与战绩表现的综合满意度评分（0–100）。',
    longDef:
      'GM 信任衡量球队管理层与老板对你的耐心程度，初始值依球队当前处境定在 60–80 之间。每个赛季初老板会结合建队方向发布阶段目标（如冲冠、打进季后赛、避税或培养新星），赛季结算时达标可获得 +10 至 +20 分奖励，未达标或大缴奢侈税却无缘季后赛将大幅扣分。若连续两个赛季结束时 GM 信任低于 20，将触发下课警告。双模式完全一致。',
    formula: '评分范围 0–100；连续两季 < 20 触发老板解雇评估',
    appliesTo: 'both',
    related: ['team-chemistry', 'luxury-tax', 'morale'],
  },
  {
    id: 'team-chemistry',
    term: '球队化学反应',
    aliases: ['Team Chemistry', '化学反应', '默契度'],
    category: 'game-system',
    shortDef: '反映全队磨合程度与更衣室凝聚力的核心指标，直接影响赛场命中率。',
    longDef:
      '球队化学反应（0–100）决定这支球队是“1+1 > 2”的铁血之师还是各自为战的雇佣兵。保持主力框架稳定、赢下连胜、拥有更衣室领袖特质及激活 Dynamic Duo 都会持续推高化学反应；相反，季中频繁大交易（单次变动 ≥ 3 名轮换球员）会让化学反应短期骤降 10–18 点。在比赛模拟引擎中，化学反应会直接对全队有效命中率与失误控制施加最高 ±4% 的全局修正。',
    formula: '比赛修正：化学反应 ≥ 80 提供最高 +4% eFG/低失误增益；< 45 产生负面惩罚',
    appliesTo: 'both',
    related: ['dynamic-duo', 'morale', 'gm-trust', 'trade-deadline'],
  },
  {
    id: 'player-potential',
    term: '球员潜力',
    aliases: ['Player Potential', 'Potential', 'POT', '潜力'],
    category: 'game-system',
    shortDef: '球员在合理出场时间与培养环境下可成长触及的总评天花板。',
    longDef:
      '球员潜力（POT，40–99）决定了年轻球员休赛期属性成长的上限空间。23 岁及以下的年轻球员在每年赛季结算时，会按 `(POT − OVR) × 22%~35%` 并结合上场时间与球队培养系数稳步兑现天赋；进入 25 岁后逐渐贴近巅峰，30 岁后则以身体素质衰减为主。在选秀大会前，新秀的潜力以球探误差区间展示，投入更多球探点才能看清真实上限。',
    formula: '新秀年成长 ≈ (POT − OVR) × (0.22 ~ 0.35) × 出场时间系数',
    appliesTo: 'both',
    related: ['player-traits', 'dynamic-duo', 'morale'],
  },
  {
    id: 'player-traits',
    term: '球员特质',
    aliases: ['Player Traits', 'Traits', '徽章', 'Badges', '特质'],
    category: 'game-system',
    shortDef: '在关键时刻或特定战术回合触发额外加成的标志性技能标签。',
    longDef:
      '对标 NBA 2K27 四大分类（终结 / 投射 / 组织 / 防守篮板）共 40 枚专属徽章，分为铜、银、金、名人堂（HOF）、传奇（Legend 赤焰）五个阶梯，用于深度刻画球星之间超越基础面板的真实球风差异。例如「无限射程 / 绿条机器」主导外线空间，「脚踝终结者 / 闪电第一步」撕裂持球防线，「禁飞区大闸 / 鹰眼拦截 / 追帽大闸」统治防守端。比赛引擎每个回合均实时检定徽章触发条件并呈现在 3D 播报镜头中，也可通过老将导师制逐级晋升至传奇满级。',
    formula: '五档倍率：铜牌 0.65×｜银牌 0.90×｜金牌 1.15×｜名人堂 HOF 1.45×｜传奇 Legend 1.75×',
    appliesTo: 'both',
    related: ['player-potential', 'dynamic-duo', 'team-chemistry'],
  },
  {
    id: 'dynamic-duo',
    term: 'Dynamic Duo',
    aliases: ['双人默契', '双人组合', '绝代双骄', 'Duo'],
    category: 'game-system',
    shortDef: '两名高度互补的核心球员同时在场时触发的双向属性与效率加成。',
    longDef:
      'Dynamic Duo 用于还原 NBA 历史与现役中相得益彰的经典双核搭档（如约基奇+穆雷、塔图姆+布朗、东契奇+里夫斯等）。除开局预设组合外，队内任意两名首发共同出战满 40 场且球队化学反应 ≥ 75 也有机会觉醒新组合。当两位搭档同时站在场上时，双方核心子属性临时提升 +2 至 +4，所在五人组进攻效率额外 +1.5%，且二人基础士气常驻 +5。',
    formula: '同场激活：双核核心属性 +2~+4，场上阵容进攻效率 +1.5%，士气基线 +5',
    appliesTo: 'both',
    related: ['team-chemistry', 'player-traits', 'morale'],
  },
  {
    id: 'morale',
    term: '士气',
    aliases: ['Morale', '球员士气', '情绪', '满意度'],
    category: 'game-system',
    shortDef: '体现球员对上场时间、队内角色、战绩与合同满意度的动态状态。',
    longDef:
      '每位球员都拥有独立的士气值（0–100），实时响应你在轮换、战绩和交易上的每一个决定。当球星或老将的实际出场时间长期低于其角色预期，或球队深陷连败泥潭时，士气会快速下滑并触发更衣室抱怨；高昂的士气不仅会在比赛模拟中带来最高 +3% 的临场手感微调，更直接影响球员休赛期的续约意愿以及专业模式下对交易否决权的态度。',
    formula: '士气 ≥ 85 触发 +3% 状态加成；< 35 触发 -3% 发挥下滑与续约抵触',
    appliesTo: 'both',
    related: ['team-chemistry', 'no-trade-clause', 'dynamic-duo', 'gm-trust'],
  },
];

const GLOSSARY_BY_ID: Record<string, GlossaryEntry> = Object.fromEntries(
  GLOSSARY_ENTRIES.map((entry) => [entry.id, entry])
);

export function getGlossaryEntry(id: string): GlossaryEntry | undefined {
  return GLOSSARY_BY_ID[id];
}

export function searchGlossary(
  query: string,
  options?: { category?: GlossaryCategory | 'all'; appliesTo?: 'all' | 'pro-only' | 'both' }
): GlossaryEntry[] {
  const normalized = query.trim().toLowerCase();
  return GLOSSARY_ENTRIES.filter((entry) => {
    if (options?.category && options.category !== 'all' && entry.category !== options.category) {
      return false;
    }
    if (options?.appliesTo && options.appliesTo !== 'all' && entry.appliesTo !== options.appliesTo) {
      return false;
    }
    if (!normalized) return true;
    const inTerm = entry.term.toLowerCase().includes(normalized);
    const inAlias = entry.aliases.some((a) => a.toLowerCase().includes(normalized));
    const inShort = entry.shortDef.toLowerCase().includes(normalized);
    const inId = entry.id.toLowerCase().includes(normalized);
    return inTerm || inAlias || inShort || inId;
  });
}
