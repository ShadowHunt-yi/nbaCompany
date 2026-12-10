# NBA 2K27 Dynasty GM (`nbaCompany`) — 产品现状、深度自我剖析与产品路线图

> **状态**：本地内部审视稿（未提交云端） · **日期**：2026-12-09  
> **当前代码规模**：88 个 TS/TSX 源文件 · 62,296 行代码 · 13 套自动化测试（93 用例全绿）· 9 套 Sculta 3D GLB 模型 · 489 张本地球员肖像 · 7 大经典历史年代真数据快照

---

## 一、产品定位校准：我们到底在做什么游戏？

在反思短板之前，必须先诚实锚定**品类边界**：

- **不是什么**：我们不是、也不可能在纯前端浏览器里做成「手柄操作球员打球」的 *NBA 2K* 动作竞技游戏。
- **真正对标什么**：**《Football Manager（足球经理）》+《Basketball GM》+《NBA 2K MyNBA Eras 总经理模式》三者融合的次世代纯前端篮球王朝经营模拟器**。
  - **核心护城河**：深度的 NBA 劳资与交易博弈 + 真实历史多年代推演 + 可审计的数据模拟与 3D 战术级虚拟播报（SimCast）+ 典藏级视觉与球星卡收藏体验。
  - **核心玩家爽点**：*“如果我在 2015 年接手骑士/雷霆/勇士/雄鹿，或者在 1984 年重建公牛，我能不能用真实的 CBA 规则、战术克制和选秀养成，亲手改写 NBA 历史？”*

---

## 二、当前产品现状盘点（做到了什么 vs 做到什么程度）

| 核心模块 | 当前完成度 | 真实水平评估（不吹牛） | 关键文件 |
|---|---:|---|---|
| **1. 逐回合比赛数据引擎** | 85% | **扎实可用**。Hawkes 势头、2K27 40 徽章五阶梯、14 分区热区、6 犯/体能/轮换、伤病、断点暂停重演、`evaluateTeamPower` 快慢模拟统一，93 项测试与多季 Soak 均稳过。 | [simEngine.ts](../src/engine/simEngine.ts), [tacticsFit.ts](../src/engine/tacticsFit.ts) |
| **2. 2023 CBA 交易机 & AI 博弈** | 88% | **全项目最硬核模块**。三档帽上配平、第一/第二土豪线、60 天聚合锁、7 年冻结首轮、Stepien、NTC、反洗劫凹函数估值、非卖品、伤病折价、动态概率保护签、Make-It-Work 反推、4 类 GM 性格与 14 天冷静期均已闭环。 | [tradeValidator.ts](../src/domain/tradeValidator.ts), [livingLeague.ts](../src/engine/livingLeague.ts) |
| **3. 历史年代系统 & 开源数据** | 70% | **刚跑通主干，但留有半接线债务**。7 大年代（1984/91/96/02/10/15/18）已接入 FiveThirtyEight CC-BY 4.0 真实单季数据（297–360 真人/季）与 146 球星 40 年逐季对比；**但 2019–2025 缺失、部分规则仅停留在 UI 展示未真生效**（见下节剖析）。 | [eraGenerator.ts](../src/engine/eraGenerator.ts), [eraRules.ts](../src/engine/eraRules.ts), [build_era_snapshots.py](../scripts/build_era_snapshots.py) |
| **4. 3D SimCast 播报与动作引擎** | 65% | **战术级可视化及格，距离「耐看/沉浸」仍有明显差距**。已解决三分线上篮、前场抢断回传后场、滑步（脚部 2-Bone IK）、解剖级四肢与 9 套 Sculta GLB，且有双引擎遥测审计；但受限于刚体程序化人偶架构，缺乏蒙皮骨骼动画、对抗碰撞和镜头叙事张力。 | [SimCastCourt3D.tsx](../src/features/simcast/SimCastCourt3D.tsx), [proceduralAnimEngine.ts](../src/features/simcast/proceduralAnimEngine.ts) |
| **5. 赛季生态与休赛期闭环** | 75% | 覆盖 82 场 B2B、全明星、附加赛、季后赛、14 队乐透、两轮 60 顺位选秀室（含选秀夜跳签）、自由市场竞价、买断、PO/TO、提前续约、名人堂；但**缺少球员自主培养训练、季后赛系列赛针对性博弈、历史全时期纪录榜单**。 | [seasonLifecycle.ts](../src/engine/seasonLifecycle.ts), [draftRoom.ts](../src/engine/draftRoom.ts), [freeAgency.ts](../src/engine/freeAgency.ts) |
| **6. 视觉、球星卡与肖像资产** | 85% | 暗黑 OLED 视觉统一、7 阶 3D 全息典藏卡（支持 PNG 导出）、14 区木地板热区图、489 张本地高清肖像 100% 覆盖；但移动端适配薄弱、缺乏自动化视觉回归测试。 | [PlayerCard2K.tsx](../src/components/visuals/PlayerCard2K.tsx), [playerMedia.ts](../src/data/playerMedia.ts) |

---

## 三、深度自我剖析（7 个不留情面的核心痛点）

### 痛点 1：「纸面规则」与「引擎真执行」存在断层（最典型的自我欺骗风险）
我们刚刚写了 `eraRules.ts`，并在 UI 上亮出了漂亮的时代规则胶囊，但代码审计一查就露馅：
- `playInEnabled`（2020–21 起启用附加赛）：**未接入 `seasonLifecycle.ts`**——意味着 1984 赛季打完常规赛，依然会强行打 2021 年才发明的附加赛！
- `doubleApronCba`（2023–24 起启用双土豪线）：**未接入 `tradeValidator.ts` 与 `freeAgency.ts`**——1984/1996/2015 年代的球队做交易，依然会被 2023 CBA 的第二土豪线冻结 7 年首轮、禁止聚合薪资卡住！
- `illegalDefenseRule`（2001–02 前禁联防）：仅在开局默认教练战术里避开了 `zone-2-3`，**未在 `TacticsPage` 和 `simEngine` 里真正禁用或触发非法防守罚球惩罚**！
- **教训**：以后任何新规则，必须坚持「**模拟/校验层先闭环并写单测证明差异，最后才画 UI 标签**」，严禁先画标签后补逻辑。

### 痛点 2：数据覆盖的三大真实缺口
1. **2019–20 至 2024–25 存在 6 年真数据空窗**：FiveThirtyEight 历史库在 `2019–20` 字段大量为 `NULL` 并停止更新，导致「2020 园区湖人 / 2021 雄鹿 / 2022 勇士 / 2023 约基奇掘金 / 2024 凯尔特人」这 6 个现代热门年份无法走真实单季快照，退化回 106 名宿线性插值。
2. **2026–27 现代档并非纯真实实时数据**：[initialLeague.ts](../src/data/initialLeague.ts) 包含推演/架空性质的 2026–27 休赛期阵容（如 41 岁詹姆斯加盟 76 人、字母哥去热火、保罗·乔治去绿军），且开局自带 24 场合成战绩，缺少一个「纯真实 2024–25 / 2025–26 实况数据（0-0 开局）」模式给追求绝对真实的硬核玩家。
3. **历史年代的“伪 30 队”与选秀池偏薄**：
   - 1984 年 NBA 实际只有 23 支球队，当前强行保留现代 30 队（让魔术/热火/猛龙/灰熊/森林狼/黄蜂/鹈鹕提前穿越到 1984），且西雅图超音速/新泽西篮网/温哥华灰熊/华盛顿子弹仍挂现代队名与队徽（OKC/BKN/MEM/WAS）。
   - `buildHistoricalDraftClass` 仅从 106 名宿库抽真实新秀，导致每届历史选秀只有前 2–4 个真实球星，后面 6–56 顺位全是随机假人（如 1984 后进入 1985 选秀，缺少大量真实首轮/全明星配角）；同时经典年代仍有约 35%–60% 角色球员未中文化，中英混排观感割裂。

### 痛点 3：3D SimCast 的「视觉天花板」与「代码巨石」并存
- **技术债触目惊心**：[SimCastCourt3D.tsx](../src/features/simcast/SimCastCourt3D.tsx) 单文件高达 **4,850 行**，[SimCastModal.tsx](../src/features/simcast/SimCastModal.tsx) **2,234 行**，[proceduralAnimEngine.ts](../src/features/simcast/proceduralAnimEngine.ts) **1,534 行**。所有场景搭建、材质纹理、10 人骨骼更新、球体抛物线、特效粒子、镜头导演全耦合在一个巨型文件里，改一个扣篮动作都可能误伤罚球或内存回收。
- **表现力瓶颈**：刚体程序化人偶（Rigid Parts + IK）在近景特写下依然有明显的“木偶感”——缺少真正的 `SkinnedMesh` 蒙皮动画混合（或高质量开源动捕骨骼重定向）、缺少真实物理挡拆掩护碰撞与争抢卡位、缺少广播级镜头节奏与音效/解说情绪曲线（目前仍是纯静音或极简提示音）。

### 痛点 4：核心 GM 玩法中后期容易「点点点疲劳」（Depth vs Loop 问题）
当前单赛季流程跑得很顺，但玩到第 3–5 赛季时，深度玩家会感到**决策杠杆变少**：
1. **球员养成黑盒化**：休赛期成长几乎全靠年龄/POT 公式自动掷骰子，玩家无法安排「夏季训练营重点（练三分/练护框/增肌）」「双向合同 & 发展联盟练级」「指定徽章突破任务」，缺少亲手把 2015 年 21 岁字母哥从投射 70 练成怪兽的掌控感。
2. **季后赛缺乏 7 场系列赛博弈感**：G1–G7 目前是独立的 7 场单场模拟，AI 教练不会在 G2 针对你的头号得分手祭出 Box-and-1 或换防调整，你也没有“系列赛赛前针对布置 / 轮换缩减到 8 人死操主力”的专属博弈面板。
3. **赛中教练临场干预太浅**：SimCast 叫暂停只能改宏观体系，不能画单回合战术（ATO 边线球绝杀、砍鲨战术、故意犯规抢时间、精细对位指派）。
4. **AI 球队缺乏跨年度建队记忆**：AI 不会为「2003 勒布朗 / 2023 文班亚马」有策略地主动摆烂囤签，也不会提前一年腾出顶薪空间去 2010/2016 自由市场组三巨头，且缺乏三方交易主动撮合与先签后换（Sign-and-Trade）。

### 痛点 5：长期王朝的「历史沉浸感与荣誉叙事」不足
王朝经营游戏最让人上瘾的是**跨越 10–20 年亲手书写历史**，但目前缺少：
- **全联盟历史总榜追逐**（常规赛/季后赛历史总得分、总助攻、总三分、总盖帽实时榜单，看着詹姆斯/乔丹/库里实时刷新纪录）；
- **球衣退役仪式 & 队史雕塑/战旗室**（在你的存档里亲手退役陪伴球队夺冠的老将球衣，并在 3D 球馆穹顶挂起本档新夺冠的冠军旗帜！）；
- **跨赛季联盟编年史（League History Almanac）**（一页回溯每个赛季的总冠军、MVP、FMVP、DPOY、最佳新秀、重大交易与规则变革）。

### 痛点 6：工程架构与性能隐患
1. **核心模块“上帝文件”泛滥**：
   - `SimCastCourt3D.tsx` (4,850 行)、`useGameStore.ts` (2,732 行)、`simEngine.ts` (2,668 行)、`SimCastModal.tsx` (2,234 行)、`livingLeague.ts` (2,008 行)、`initialLeague.ts` (1,824 行)。
   - `useGameStore.ts` 把交易、模拟、选秀、自由市场、存档、UI 抽屉全塞进一个 Zustand Store，订阅粒度粗、极难维护。
2. **首屏 Bundle 悄悄回胀**：最新构建中 `data-eras`（288 KB / 110 KB gzip）因被 `eraGenerator.ts` 静态 import，已被打进 `dist/index.html` 的 `<link rel="modulepreload">`——哪怕玩家只玩 2026–27 现代模式，首屏也要多下 110 KB gzip！应当改为按需动态加载（进入历史年代或选年代时再加载）。
3. **测试盲区：强逻辑单测，零端到端视觉/交互测试**：93 项 Vitest 单测覆盖引擎数学很强，但对真实浏览器渲染（WebGL 上下文丢失、抽屉遮挡、卡片头顶裁切、窄屏/移动端溢出、IndexedDB 跨版本迁移）完全缺乏 Playwright 自动化回归，之前多次 UI 缺陷都是靠用户截图才暴露。

### 痛点 7：交互细节与设备覆盖
- **移动端 / 平板基本不可用**：当前多列看板、交易机、战术轮换与 SimCast 强依赖 1280px+ 桌面视口。
- **信息密度与新手引导的矛盾**：专业模式 CBA 术语、土豪线、60 天聚合锁非常硬核，虽然有 `<Term>` 词典，但在交易失败、阵容空间不足、历史规则限制时，仍需要更直白的“一句话行动建议”（例如直接给一键修复按钮）。

---

## 四、分阶段产品路线图（Product Roadmap）

遵循**「先还真债务、补齐闭环 → 再做深玩法与历史沉浸 → 最后拔高视听表现与平台化」**的务实节奏，不画空饼，每阶段都可独立交付验收。

### Phase 1：规则真闭环 + 数据补全 + 工程止血（P0 · 1–2 周）
> **目标**：彻底消灭「纸面规则」「数据断层」「首屏预载回胀」和「零 E2E 盲区」，把地基夯死。

1. **历史年代规则 100% 真接入引擎（消灭半接线）**：
   - `seasonLifecycle.ts` 严格读取 `eraRules.playInEnabled`：2020–21 之前直接东西部前 8 进季后赛，彻底告别 1984 打附加赛。
   - `tradeValidator.ts` & `freeAgency.ts` 严格读取 `eraRules.doubleApronCba`：2023–24 之前关闭第二土豪线聚合禁令与 7 年首轮冻结，按传统软工资帽/奢侈税规则结算。
   - `TacticsPage.tsx` & `simEngine.ts` 严格读取 `eraRules.illegalDefenseRule`：2001–02 之前锁定禁用 `zone-2-3` 联防（或在模拟中触发非法防守技术犯规罚球），让 80/90 年代真正变成“一对一单打+包夹”的球风。
2. **补齐 2019–2025 真实历史年代数据 + 真实历史选秀池**：
   - 接入开源 `nba_api` / Basketball-Reference 公开常规赛数据补齐 **2019–20 至 2024–25**（新增 **2020 园区 / 2022 勇士 / 2024 绿军** 时代与 6 年完整球星时间轴，彻底消除 2019–2025 空窗）。
   - 为每届历史选秀池扩展至真实前 15–30 名新秀（从同源数据按球员 `rookieYear` 自动提取，零手工硬编码！），让 1984 一路玩到 2026 每年都能抽到完整的真实选秀大年。
   - 补齐 7 大年代高出场率球员中文译名，历史球队名/简称按年代切换（如 1984–2007 显示 **SEA 西雅图超音速 / NJN 新泽西篮网 / WSB 华盛顿子弹 / VAN 温哥华灰熊**）。
3. **工程止血与性能回瘦**：
   - 将 `eraSnapshots.json` 改为**分年代按需动态 `import()`**（例如 `era-1984.json` ~40KB、`era-2015.json` ~45KB），彻底从 `dist/index.html` 首屏预载移除 110 KB gzip！
   - 拆分最危险的 3 个上帝文件：`SimCastCourt3D.tsx`（拆为 `courtScene.ts` / `playerRigBuilder.ts` / `cameraDirector.ts` / `ballPhysics.ts`）、`useGameStore.ts`（按 Zustand Slices 拆为 `leagueSlice` / `tradeSlice` / `simSlice` / `uiSlice`）。
   - 引入 **Playwright 无头浏览器冒烟与视觉截图回归测试**（覆盖 Onboarding、Roster、PlayerCard、Trade、Draft、SimCast 6 大核心页面与 WebGL 零报错校验）。

---

### Phase 2：深度王朝玩法升级（P1 · 2–4 周）
> **目标**：把「能玩 1 个赛季」升级为「让人熬夜肝 10 个赛季停不下来的 Football Manager 级体验」。

1. **球员自主养成系统（Player Development）**：
   - 休赛期/赛季中「专项训练营」：为年轻球员指派主攻方向（外线投射 / 篮下对抗 / 持球组织 / 外线锁防 / 护框体型），绑定训练师等级与上场时间成长公式，肉眼可见地培养 2015 年 21 岁字母哥或自己选中的乐透状元。
   - 双向合同（Two-Way）与 G 联盟练级通道，解决年轻末位新秀坐穿板凳无法成长的问题。
2. **季后赛 7 场系列赛棋局系统（Playoff Series Chess）**：
   - 战前球探情报 + 针对性策略调整（轮换压缩至 7–8 人、指定单防锁死谁、放投防突 / 夹击持球核心、针对弱环点名）。
   - AI 主帅具备跨场次记忆：若 G1 你靠五外三分轰下 130 分，AI 在 G2 会自动调整外线换防与防三分焦点，逼迫你做出反制。
3. **赛中 SimCast 深度教练干预**：
   - 关键时刻（最后 2 分钟）解锁「战术画板（ATO 单回合叫战术：挡拆错位 / 电梯门三分 / 低位背身 / 球星单打）」「故意犯规战术（砍鲨 / 落后抢时间）」「精确 1v1 防守对位分配」。
4. **AI 总经理长线战略智能**：
   - 识别选秀大年（如 1997 邓肯、2003 詹姆斯、2023 文班亚马）触发弱队战略性摆烂与甩卖到期合同；
   - 强队支持自由市场提前腾空间与「先签后换（Sign-and-Trade）」、三方主动撮合报价。

---

### Phase 3：王朝编年史、历史沉浸与收藏系统（P2 · 2–3 周）
> **目标**：强化情绪价值与长期成就感，打造真正的“我的 NBA 历史博物馆”。

1. **全联盟历史总榜与纪录追逐系统**：
   - 常规赛/季后赛历史总得分、总篮板、总助攻、总抢断、总盖帽、总三分实时排行榜，逼近历史里程碑（如超越贾巴尔/乔丹/雷·阿伦）时触发全联盟头条新闻与赛中庆典横幅。
2. **队史荣誉殿堂与球衣退役**：
   - 为功勋老将举办球衣退役仪式（锁定队内该号码不可再被新秀选用），并将本档新夺得的总冠军旗帜实时渲染悬挂至 3D 球馆穹顶！
3. **联盟编年史（League Almanac）与时间线对比**：
   - 可视化回溯本档每一个赛季的总冠军、FMVP、MVP、选秀前三顺位、最佳交易与历史规则演变节点。
4. **真实实况开局模式（Real 2024–25 / 2025–26 0-0 开局）**：
   - 与当前的「2026–27 演进新格局」并列，给硬核玩家提供 100% 对齐现实 0 胜 0 负开局的纯净赛季选项。

---

### Phase 4：视听表现跃迁与跨端平台化（P3 · 长期演进）
> **目标**：从“硬核极客网页工具”迈向“可传播的独立精品 Web 游戏”。

1. **3D 播报视听升级**：
   - 探索轻量级 `SkinnedMesh` 共享蒙皮骨骼 + 开源动捕切片（如 CMU / Mixamo 基础跑动/投篮/扣篮循环），替代刚体拼接人偶，提升近景动作观感；
   - 引入程序化 Web Audio 球场音景（运球拍地板、球鞋摩擦声、空心入网刷网声、打铁声、蜂鸣器与主客场观众欢呼分贝随 Hawkes 势头动态起伏！），投入产出比极高且零版权风险。
2. **移动端 / 平板响应式适配 + PWA 离线安装**：
   - 适配 iPad 横屏与手机端精简 GM 视图，支持 PWA 添加到桌面离线畅玩。
3. **社区可分享剧本与 Roster Mod 生态**：
   - 开放轻量 JSON 剧本导入/导出（允许玩家自建“灌篮高手宇宙”“2008 奥运梦之队”“自定义架空大交易”并一键分享链接/文件）。

---

## 五、路线图落地验收追踪表（Phase 1 – Phase 4 实装状态）

> 更新日期：2026-12-09（均仅落地本地，未推送云端）

| 阶段 | 核心交付项 | 落地状态 | 关键实现与验收证据 |
|---|---|---|---|
| **Phase 1 (P0)** | `eraRules.ts` 3 条核心规则真接入引擎（附加赛开关 / 双土豪线 CBA 开关 / 非法防守禁用 2-3 联防） | ✅ 已落地 | [seasonLifecycle.ts](../src/engine/seasonLifecycle.ts), [trade.ts](../src/domain/trade.ts), [freeAgency.ts](../src/engine/freeAgency.ts), [TacticsPage.tsx](../src/features/tactics/TacticsPage.tsx), [simEngine.ts](../src/engine/simEngine.ts) |
| **Phase 1 (P0)** | 补齐 2019–2025 真实历史年代数据 + 45 届真实历史选秀池（1980–2024）+ 历史队名（超音速/子弹/篮网/灰熊/黄蜂） | ✅ 已落地 | [build_era_snapshots.py](../scripts/build_era_snapshots.py), [eraFranchises.ts](../src/engine/eraFranchises.ts), `src/data/generated/eras/era-*.json`, `historicalDraftClasses.json` |
| **Phase 1 (P0)** | `eraSnapshots` 分年代动态按需加载（首屏 0 字节预载）+ 拆分 3D 巨石文件 + 真实无头 Chrome E2E 回归 | ✅ 已落地 | [eraSnapshotLoader.ts](../src/data/eraSnapshotLoader.ts), [simcastTextures.ts](../src/features/simcast/simcastTextures.ts), [simcastSceneBuilders.ts](../src/features/simcast/simcastSceneBuilders.ts) |
| **Phase 2 (P1)** | 球员休赛期专项养成与 G-League 发展联盟练级（含 2K27 徽章定向觉醒） | ✅ 已落地 | [playerDevelopment.ts](../src/engine/playerDevelopment.ts), [RosterPage.tsx](../src/features/roster/RosterPage.tsx) |
| **Phase 2 (P1)** | 季后赛 7 场系列赛棋局面板（轮换缩减 / 防守变阵 / 节奏调控 + AI G2 反制播报） | ✅ 已落地 | [seasonLifecycle.ts](../src/engine/seasonLifecycle.ts), [SchedulePage.tsx](../src/features/schedule/SchedulePage.tsx) |
| **Phase 2 (P1)** | SimCast 临场暂停 ATO 战术画板（ISO/挡拆错位/电梯门三分/低位背身）与末节故意犯规开关 | ✅ 已落地 | [simEngine.ts](../src/engine/simEngine.ts), [SimCastModal.tsx](../src/features/simcast/SimCastModal.tsx) |
| **Phase 3 (P2)** | 全联盟历史生涯总榜实时追踪（PTS/REB/AST/3PM/BLK + 历史第一/里程碑头条） | ✅ 已落地 | [allTimeRecords.ts](../src/engine/allTimeRecords.ts), [AlmanacSection.tsx](../src/components/visuals/AlmanacSection.tsx) |
| **Phase 3 (P2)** | 球衣退役仪式（永久封号禁新秀复用）+ 3D 球馆穹顶冠军旗帜与退役球衣实时渲染 + 2024–25 实况纯净 0–0 开局 | ✅ 已落地 | [simcastSceneBuilders.ts](../src/features/simcast/simcastSceneBuilders.ts), [draftRoom.ts](../src/engine/draftRoom.ts), [CinematicOnboarding.tsx](../src/features/onboarding/CinematicOnboarding.tsx) |
| **Phase 4 (P3)** | Web Audio 球馆音景升级（运球拍地板 + 球馆风琴冲锋和弦 + 势头欢呼声浪）+ 交易违规一键反推引导 | ✅ 已落地 | [soundEngine.ts](../src/audio/soundEngine.ts), [TradePage.tsx](../src/features/trade/TradePage.tsx) |
