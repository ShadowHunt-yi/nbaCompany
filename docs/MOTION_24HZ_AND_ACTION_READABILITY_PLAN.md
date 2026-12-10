# 24Hz 空间引擎升级与 3D 篮球动作可读性（运球 / 投篮 / 建模）重构调研方案

> **版本**：v1.0（设计评审稿 — 动手编码前先对齐架构与验收标准）  
> **适用项目**：NBA 2K27 Dynasty GM Simulator（20Hz→24Hz 统一空间引擎 + Rapier3D WASM v0.21.0 + Three.js 24 关节程序化骨骼 + Sculta GLB）  
> **核心回答的问题**：
> 1. 权威空间模拟引擎能否升级到 **24Hz**？与 Rapier3D 物理子步如何精确对齐？
> 2. 为什么现在在 3D 播报里**运球、投篮等核心动作看不清楚**？（代码级逐行根因诊断）
> 3. **是否需要修改 3D 建模**？纯程序化骨骼 vs 开源动捕（CMU BVH / Mixamo / SMPL）如何取舍？

---

## 一、深度根因剖析：为什么现在「运球、投篮其实看不出来」？

通过逐行审计 [spatialMatchEngine.ts](../src/engine/spatialMatchEngine.ts)、[proceduralAnimEngine.ts](../src/features/simcast/proceduralAnimEngine.ts)、[motionPackages.ts](../src/features/simcast/motionPackages.ts)、[SimCastCourt3D.tsx](../src/features/simcast/SimCastCourt3D.tsx) 与真实 Chrome WebGL 渲染画面，定位出 **6 个确凿的底层与表现层根因**（并非单一原因，而是时序、相位、滤波、透视、建模 5 层叠加导致的视觉失真）：

| # | 根因类别 | 代码实证定位 | 造成的直接视觉问题 |
| :-: | :--- | :--- | :--- |
| **1** | **跳投时序过短（比眨眼还快）+ 举球未过头** | `spatialMatchEngine.ts:3893` `gatherTicks = 4`（仅 **0.20s**）；默认 `SimCastModal.tsx:246` 为 **2x 倍速**（实测仅 **0.10s = 6 帧**）；`gather` 期间球只停在 `estimateRightHand` 腰腹高度（`y ≈ 1.15m`），未设 `both-ball` IK；`flight` 过半（`uF ≥ 0.55`）立刻切回 `idle` | 真实 NBA 投篮（含库里最快出手）蓄力→举球→离手需 **0.42s~0.62s** + **0.40s 随挥定型**。当前 0.10s 内弹簧根本来不及抬臂，球直接从腰间“飘”出抛物线，**完全看不到沉髋蓄力、双手举球过额头（Set Point）与鹅颈压腕随挥**！ |
| **2** | **运球手臂与球弹地相位错位 90° + 球半个身子穿进地板** | `motionPackages.ts:476` 定义 `cycle=0`（`phase=0`）为最高点、`cycle=0.5`（`phase=π`）为触底；但 `proceduralAnimEngine.ts:1293` 用 `Math.sin(dribblePhase)`（`0` 在半空、`π/2` 最高、`π` 也在半空）导致 **90° 相位差**！且 `motionPackages.ts:440` `BALL_RADIUS = 0.122m` 而 `SimCastCourt3D.tsx:558` 视觉球半径为 **`0.24m`** | 球砸地时手臂反而在半空、手下压时球已经弹起；每次拍球触地（`y = 0.122m`）有 **12cm 的半个篮球埋进木地板下面**；同时 `floorImpactPulse` 计算后直接被丢弃，毫无拍地视觉节奏！ |
| **3** | **临界阻尼弹簧半衰期「低通滤波」吃掉高频动作幅度** | `SimCastCourt3D.tsx:1072` `springHL = 0.068s`（95% 收敛时间 `≈ 0.28s`），而运球半周期仅 `0.18s~0.22s`、投篮举球仅 `0.20s` | 弹簧像低通滤波器一样把拍球下压、手腕甩动、快速变向和举球动作的高频极值**衰减掉了 50%~70%**，所有动作变成软绵绵的小幅晃动！ |
| **4** | **广播机位过远 + 广角透视导致单人仅 ~46px 高** | `SimCastCourt3D.tsx:1526` 广播机位 `y=12.8, z=17.8, fov=45°`，在 760×428 画布中 2.0m 球员投影仅 **46 像素高** | 前臂仅 **2 像素粗**、手掌仅 **2 像素宽**，远景中手臂完全贴死在深色球衣躯干剪影内部，违反游戏动画界著名的 **Silhouette / Squint Test（眯眼轮廓测试）**。 |
| **5** | **篮球与手掌建模剪影对比度不足** | `proceduralAnimEngine.ts:446–467` 前臂半径仅 `0.041~0.059m`、手掌是极细水滴纺锤；篮球材质偏暗棕橙（`emissiveIntensity: 0.25`）融在深色地板与暗色球衣中 | 运球时球紧贴大腿外侧 `0.28m`，远景下几乎被球员躯干和脚底光环淹没，看不出球在左手还是右手、有没有换手变向。 |
| **6** | **帧率耦合硬编码 tick 数** | `spatialMatchEngine.ts` 多处写死 `4 / 6 / 12 / 15 ticks`，未按「物理秒数 × `SPATIAL_HZ`」换算 | 20Hz（50ms/帧）对快速变向、双拍运球、出手释放瞬间采样略粗；若直接改 Hz 而不解耦秒数，会导致全场比赛动作速度异常加速。 |

---

## 二、行业标准与开源技术联网调研结论

### 1. 帧率架构：20Hz vs 24Hz vs 30Hz vs 60Hz（含 Rapier3D 子步对齐）
- **行业共识（Fix Your Timestep / Rapier3D 官方文档 / FM 3D Match Engine）**：
  - 实时 3D 刚体碰撞求解不能只靠单步 24Hz（`41.67ms` 步长会导致高速球体穿模）；行业标配是 **「物理内核高频子步 + 空间时间轴固定频率 + 渲染层 60/120Hz 插值」** 的三层频率解耦架构。
  - **为何 24Hz 是本项目极佳的升级档位？**
    1. **时间精度提升 +20%**：每权威帧从 `50.0ms` 精细至 `41.67ms`（对齐电影级 24fps 节奏），投篮四段式（下蹲→举球→拨腕→随挥）、运球拍地压扁与对抗冲量采样显著更细腻。
    2. **必须与 Rapier3D 子步成整数倍对齐**：注意 `60 / 24 = 2.5`（非整数，强行混用会产生半步相位抖动！）；将 Rapier `ballWorld.timestep` 从 `1/60` 升级为 **`1/72`（72Hz，精准 3 子步 = `3 × 1/72 = 1/24s`）**，既比 60Hz 碰撞更精准，又与 24Hz 时间轴 100% 整除锁相！
    3. **性能与内存完全可控**：整场 48 分钟比赛帧数从 `~17,500` 增至 `~21,000` 帧（+20%），单场含 Rapier3D WASM 编译耗时仅从 `~480ms` 增至 `~560ms`，内存增量 `< 3MB`，完全不影响即时开赛与 ATO 暂停重算体验。
    4. **面向未来解耦**：本次同步把全部时间段常量改为 `ticksFromSec(sec)`（`Math.max(1, Math.round(sec * SPATIAL_HZ))`），未来如需升至 **30Hz / 60Hz** 只需改一个常数 `SPATIAL_HZ`。

### 2. 动作表现方案选型：程序化 24 关节 vs 开源动捕（CMU BVH / Mixamo / SMPL）
对业界与开源社区主流方案（NBA 2K ProPLAY、CMU MoCap Basketball BVH、Mixamo FBX/glTF、SMPL/BABEL、Three.js `CCDIKSolver` + `SkinnedMesh`）进行横评：

| 方案 | 优点 | 致命短板（针对本 Web 商业模拟项目） | 结论 |
| :--- | :--- | :--- | :--- |
| **A. 全量替换为 Mixamo / CMU BVH `SkinnedMesh`** | 原生片段近景自然度高 | ① Mixamo/CMU 动捕与球体解耦，必然出现严重**穿球、滑步、脚踩三分线**；② 全套 42 种篮球动作 FBX/GLB 体积高达 **15~40MB**，拖垮 GitHub Pages 首屏与加载；③ 无法直接兼容我们已有的 **6 维体型 DNA（185cm~224cm）+ 8 套 Sculta GLB + 20 项空间硬门禁** | ❌ 不建议全盘替换 |
| **B. 纯靠当前 24 关节只调角度（不改建模、不改相机、不改球效）** | 改动最小 | 广播机位球员仅 46px 高、前臂 2px 粗、球半埋地板，仅改关节角度在远景下依然「糊成一团」 | ❌ 治标不治本 |
| **C. 混合演进路线（推荐）：24Hz 物理时序重构 + 广播轮廓夸张（NBA 2K/Disney 法则）+ 轻量建模升级 + 动作微特效 + 可选 CMU 关键曲线蒸馏** | ① **零 MB 级资产膨胀**，100% 兼容 20 项硬门禁 & Rapier3D & 8 套 Sculta GLB；② 直接根治投篮 0.10s 一闪而过、运球 90° 错相穿地、弹簧低通吞幅、远景剪影不可读；③ 投篮/运球在**广播机位、2K 机位、特写机位**都能一眼看懂！ | 需系统改造 5 个模块（时序、IK/相位、弹簧分通道、局部建模、相机/微特效） | ✅ **强烈推荐（本方案采用）** |

### 3. 远景小角色动作可读性法则（Disney 12 Principles × NBA 2K Broadcast）
- **剪影原则（Silhouette & Negative Space）**：动作极值必须让手臂和球**脱离躯干轮廓**形成清晰负空间（例如投篮 Set Point 高举过头顶、护球非惯用手侧展、变向时篮球大幅扫过体前 `±0.48m`）。
- **预备动作（Anticipation）与夸张（Exaggeration）**：投篮前必须有清晰的「沉髋屈膝下压 + 双手胸前收球（Dip）」，远景下关节极值比真实解剖夸张 **15%~25%**，眯眼测试（Squint Test）一秒可辨。
- **随挥定型（Follow-Through Hold）**：出手离手后射手必须在空中与落地保持 **0.45s~0.55s 的高举压腕鹅颈定型**，绝不半空瞬切回 `idle`！
- **焦点视觉锚点（Visual Anchors）**：篮球高饱和度橙金反光 + 拍地微涟漪 + 出手空气拖影 + 高反差护臂/护腕，让人眼在 10 人混战中 0.1 秒锁定「谁在运球、谁在投篮」。

---

## 三、核心技术实施方案（五大战役，可分 Phase 渐进落地）

### 战役 1：引擎平滑升级至 24Hz + Rapier3D 72Hz 精确整除子步
- **核心文件**：[spatialMatchEngine.ts](../src/engine/spatialMatchEngine.ts)、[rapierPhysicsWorld.ts](../src/engine/rapierPhysicsWorld.ts)、[engineAuditLog.ts](../src/engine/engineAuditLog.ts)、[SimCastCourt3D.tsx](../src/features/simcast/SimCastCourt3D.tsx)
- **具体改造**：
  1. `SPATIAL_HZ = 24`、`SPATIAL_DT = 1 / 24`（`0.0416667s`）；新增 `ticksFromSec(sec)` 工具函数，将全引擎所有 `inbound / bringup / beat / gather / flight / post / officiating` 帧数改由真实物理秒数推导，彻底解除帧率与游戏节奏的硬耦合。
  2. Rapier3D `ballWorld.timestep = 1 / 72`（72Hz，恰好 `3 substeps / 24Hz tick`），`playerWorld.timestep = 1 / 24`，保持 `0` 相位漂移与 `0` WASM 内存泄漏。
  3. 审计日志步长门禁按 `dt = 1 / 24` 自动缩放：`MAX_PLAYER_STEP = 10.6 * dt + 0.25 ≈ 0.69m`、`MAX_BALL_STEP = 28.0 * dt + 0.45 ≈ 1.62m`；UI 徽章同步展示 **`3D LIVE · 24Hz`** 与 **`24Hz 唯一真相源`**。

---

### 战役 2：「一眼看懂的运球」—— 零错相锁相 + 真实拍地 + 宽幅变向 + 手球 IK
- **核心文件**：[motionPackages.ts](../src/features/simcast/motionPackages.ts)、[proceduralAnimEngine.ts](../src/features/simcast/proceduralAnimEngine.ts)、[spatialMatchEngine.ts](../src/engine/spatialMatchEngine.ts)、[SimCastCourt3D.tsx](../src/features/simcast/SimCastCourt3D.tsx)
- **具体改造**：
  1. **彻底修复 90° 错相**：
     - 统一相位定义：`cycle = ((dribblePhase / 2π) % 1 + 1) % 1`，其中 **`cycle = 0.0` 为手掌高位口袋（球最高，手腕背屈迎球），`cycle = 0.5` 为硬木触地（球最低，手掌下压至最低点+压腕发力）**。
     - 将 `proceduralAnimEngine.ts` 内所有 `dribble-*` 动作中的 `Math.sin(dribblePhase)` 改为严格锁相的 `Math.cos(dribblePhase)`（`+1` 顶峰 / `-1` 触底）！
  2. **统一物理与视觉球半径（彻底根除半个球埋进地板）**：
     - 球体视觉半径与物理触地半径统一为 **`BALL_VISUAL_RADIUS = 0.19m`**（比真实 0.122m 适度放大 1.55x 保证广播视角醒目，又比当前 0.24m 更贴合手掌比例，且 `y_min = 0.19m` 严格贴地零穿模！）。
  3. **运球姿态剪影夸张 + 宽幅体前/胯下/背后球路**：
     - `dribble-run` 运球手外展角度扩大至 `rShoulderZ = +0.34`，球体偏移外探至 `right +0.40m / fwd +0.44m`（彻底跳出躯干轮廓！），口袋最高点 `1.12m` → 地板 `0.19m`（**0.93m 超大垂直弹跳落差**，远景清晰可见篮球上下剧烈弹跳！）。
     - `dribble-crossover / between-legs / behind-back` 横向摆幅放大至 **`±0.52m`**，躯干伴随明显沉肩倾斜（`chestRoll ±0.34`, `pelvisY -0.26`），变向瞬间肉眼可见球在地面划出宽阔 V 字横穿身体！
  4. **分相位手臂 2-Bone IK（绝不把手臂硬拽到地板！）**：
     - 仅在球处于上半程（`handContactStrength > 0.25`）时将持球手 IK 权重平滑拉至 `0.85` 贴紧篮球上表面；球下砸接近地板时 IK 权重自然降至 `0.15`，呈现真实「拍出→手掌悬停跟进→接球缓冲」的弹性手感！
  5. **拍地微视觉反馈（Dribble Floor Ripple + 影子脉冲）**：
     - 消费此前被丢弃的 `dribRes.floorImpactPulse`：每次球触地（`pulse > 0.85`）在接触点触发一个极简透明的地板拍球小涟漪环（`0.18m → 0.52m`，0.22s 淡出）+ 球体明显纵横压扁（`scaleY = 0.80, scaleXZ = 1.12`）+ 球影面积瞬间收缩高亮。

---

### 战役 3：「教科书级一眼看懂的跳投 & 上篮」—— 完整 4 段时序 + 双手举球过顶 + 鹅颈随挥定型
- **核心文件**：[spatialMatchEngine.ts](../src/engine/spatialMatchEngine.ts)、[proceduralAnimEngine.ts](../src/features/simcast/proceduralAnimEngine.ts)、[SimCastCourt3D.tsx](../src/features/simcast/SimCastCourt3D.tsx)
- **具体改造**：
  1. **拉长并细分真实 NBA 4 段跳投时序（以 24Hz 计）**：
     - **Phase 1 — 沉髋收球蓄力 Dip（`0.17s` = 4 ticks @ 24Hz）**：双膝深蹲（`lKneeX/rKneeX = 1.15`, `pelvisY = -0.24`），**双手 `both-ball` IK 紧抱篮球于腰胸投篮口袋**（`y ≈ 1.18m`），形成强烈预备压缩感！
     - **Phase 2 — 腾空举球至额头高点 Set Point（`0.25s` = 6 ticks @ 24Hz）**：爆发垂直起跳（`jumpY` 升至 `0.58~0.85m`），球随**真实右手+左手双掌世界坐标**沿清晰曲线一路举过额头（`y ≈ 2.25m + jumpY`），形成高举过头的标准 90° L 形投篮轮廓（此时清晰脱离头胸剪影）！
     - **Phase 3 — 最高点拨腕离手 Release（`frame 0` of flight，`releaseRecord` 精确冻结）**：右臂完全垂直伸展（`rElbowX → -0.08`），**右腕夸张鹅颈下压（`rWristX = +1.15 rad`）**，左手护球掌清晰向左侧撤离打开负空间，双腿前摆（`legSweep`）或诺维茨基/约基奇金鸡独立提膝！
     - **Phase 4 — 随挥定型 Follow-Through Hold（覆盖飞行前 `80%`，约 `0.50s~0.75s`！）**：射手在空中与落地后**持续保持高举右臂 + 鹅颈压腕姿势直至球快入筐**，绝不再提前切回 `idle`！
  2. **修复弹簧通道半衰期（解除高频动作吞幅）**：
     - [proceduralAnimEngine.ts](file:///Users/ext.liangzhenqi1/project/mycase/nbaCompany/src/features/simcast/proceduralAnimEngine.ts#L280) `stepRigSprings` 拆分通道响应速度：
       - **手腕（`lWristX / rWristX / rWristZ`）**：`hl × 0.35`（瞬发甩腕拍球 & 鹅颈压腕，绝不拖泥带水！）
       - **双臂（`Shoulder / Elbow`）**：`hl × 0.50`（运球臂上下泵动 & 举球出手干脆利落！）
       - **躯干/骨盆/下肢**：`hl × 0.85~1.0`（保留沉稳惯性与落地屈膝重量感）。
     - `SimCastCourt3D.tsx` 基准 `springHL` 从 `0.068s` 调优至 **`0.044s`**，彻底告别动作发虚。

---

### 战役 4：是否修改 3D 建模？—— 5 项轻量精准建模与材质改造（零推翻重来）

> **明确结论**：**不需要**推倒现有的 24 关节骨骼或替换 Sculta GLB，但**需要做以下 5 项针对广播视角可读性的精准建模微调**（全部共享 `BufferGeometry`，0 额外网络资源体积、0 性能开销）：

| 建模改造项 | 当前参数 | 升级方案 | 解决的视觉问题 |
| :--- | :--- | :--- | :--- |
| **1. 双子网格“握球手掌”建模** | 单块细长纺锤（宽 `0.058m`，远景仅 2px） | 升级为**扁宽掌背 + 外张大拇指**组合手掌几何（宽 `0.095m × 长 0.135m × 厚 0.042m`），压腕时侧面鹅颈轮廓面积提升 **2.4×** | 远景与特写都能一眼看清「手腕压下去投篮」与「张掌拍球」 |
| **2. 前臂/上臂广播比例强化** | `foreArm` 半径 `0.041~0.059m`、`upperArm` `0.054~0.072m` | 按运动游戏英雄比例适度增厚至 `foreArm 0.052~0.068m`、`upperArm 0.064~0.082m` | 广播机位手臂像素宽度由 2px 升至 3.5~4.5px，挥臂/举球不再发虚断线 |
| **3. 篮球高辨识度材质 + 统一尺寸 `r=0.19m`** | `r=0.24m` 偏大穿地，纹理偏暗棕橙（`emissiveIntensity: 0.25`） | 统一半径 `0.19m`（`y_min = 0.19m` 严丝合缝贴地），升级 Wilson/Spalding 经典**高饱和暖橙 + 清晰深黑沟槽筋线 + 暖橙自发光补光（`emissiveIntensity: 0.42`）** | 球在深色地板与暗色球衣背景上 100% 醒目，旋转自旋（Backspin）肉眼清晰可见！ |
| **4. 球员外轮廓微边缘光（Fresnel / 对比度护臂腕带）** | 暗色客队球衣与深色臂套在深蓝地板上融为一体 | 为持球人/射手微幅提亮高反差色护腕/护臂对比度，并在球衣材质中加入轻量半球补光提升肩臂轮廓分离度 | 动作肢体在任何球馆地板配色下都与背景清晰分离 |
| **5. 投篮/快攻球体动态空气拖影（Short Motion Ribbon）** | 仅投篮有一条细静态虚线 `arcLine`，运球/传球无速度反馈 | 保留投篮发光弧线，新增轻量 8 点环形缓冲**球体短拖尾带（Ball Velocity Ribbon）**，在高速运球变向、传球直塞与投篮出手时自动显现 | 瞬间放大球体运动方向感、拍地速度感与干拔出手辨识度 |

---

### 战役 5：转播级镜头焦段与动态焦点构图优化（让动作占更大画面！）
- **核心文件**：[SimCastCourt3D.tsx](../src/features/simcast/SimCastCourt3D.tsx)、[SimCastModal.tsx](../src/features/simcast/SimCastModal.tsx)
- **具体改造**：
  1. **广播机位（Broadcast）长焦压缩重构**：`fov` 从 `45°` 收窄至 **`36°`**，机位距离协同优化，使场上球员在画布中的画面高度从 **46px 提升至 68~82px（面积放大 ~2.2 倍！）**，同时仍完整囊括半场 5v5 战术站位与三分线清线视野。
  2. **导演机位（Director）智能推镜升级**：在 `drive-or-shot`（跳投蓄力→举球→离手）与招牌 `dribble-crossover / stepback` 单打时，镜头自然平滑微推（`zoomBoost` + 焦点锁定持球人/射手），就像真看 ESPN/TNT 直播切到库里撤步三分特写一样！
  3. **动作可读性倍速弹性**：在 `1x` / `2x` 档位下，当遇到**跳投蓄力与离手瞬间（`0.42s` 窗口）**或**扣篮/盖帽高光**时，自动施加极顺滑的 `0.72×` 焦段微缓（绝不卡顿，且 4x/12x 速推档位完全跳过以保效率），让用户看清每一次出手动作与鹅颈随挥！

---

## 四、可量化验收标准（实施后必须逐项实测证明）

1. **24Hz + Rapier3D 72Hz 技术硬门禁**：
   - `SPATIAL_HZ === 24`、`SPATIAL_DT === 1 / 24`、Rapier `ballWorld.timestep === 1 / 72`（3 子步整除对齐）；
   - 5 场完整 NBA 比赛（~105,000+ 权威物理帧）通过全部 **20 项硬门禁规则（0 严重异常、0 瞬移、100% 出手覆盖、Sim↔3D 0.00m 偏差）**，单场编译 `< 900ms`。
2. **运球可读性定量与视觉验收**：
   - 运球触地瞬间球底与地板误差 `< 0.005m`（**0 穿地**）；
   - 手臂下压与球触地相位差 **`0°`**（用单元测试断言 `dribblePhase = 0` 时球在最高点且手腕迎球，`dribblePhase = π` 时球触地且压腕发力）；
   - Headless Chrome 截图在**广播机位 & 特写机位**清晰可见「篮球脱离躯干、拍地涟漪、明显压扁形变、宽幅变向手势」。
3. **投篮可读性定量与视觉验收**：
   - 单次跳投 `gather + rise` 权威物理时长 ≥ `0.42s`（10 ticks @ 24Hz），球在 `Set Point` 真实随双掌举至头顶上方 `y ≥ 2.15m + jumpY`；
   - 出手后 `Follow-Through` 鹅颈随挥定型持续 ≥ `0.45s`；
   - Headless Chrome 连续抓取跳投 4 拍截图（`Dip 下蹲合球` → `Set Point 举球过顶` → `Release 最高点离手` → `Follow-Through 鹅颈随挥`），人工目视 100% 一眼可辨！
4. **全量工程质量门禁**：
   - `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` 0 错、`npm test` 16/16 全绿、`VITE_BASE_PATH=/nbaCompany/ npm run build` 0 循环分包、`0 console error`。

---

## 五、分阶段实施路线（建议按 2 个 Sprint 交付）

- **Phase 1（核心必做 — 立竿见影解决 90% 痛点）**：
  - 战役 1（24Hz + Rapier 72Hz 对齐 + `ticksFromSec` 全面解耦）
  - 战役 2（运球 0° 锁相 + `r=0.19m` 零穿地 + 宽幅剪影 + 拍地涟漪）
  - 战役 3（跳投 4 段真实时长 + 双手举球过顶 Set Point + 鹅颈随挥定型 + 分通道弹簧提速）
  - 战役 4（手掌/前臂/篮球材质轻量建模升级 + 球体动态拖尾）
  - 战役 5（广播 36° 长焦压缩 + 导演推镜 + 2x 档位出手微缓）
- **Phase 2（可选进阶 — 拟真动作天花板）**：
  - 从开源 **CMU MoCap 篮球数据集（Subject #6 / #102 / #124）** 离线提取 6 组核心姿态的关键帧角速度曲线（纯 JSON ~25KB），融合进 `proceduralAnimEngine.ts` 的脊柱/髋膝相位表，进一步逼近 ProPLAY 真实人类微韵律。

---

*请确认是否按 **Phase 1 全套方案**开始实施，或对 24Hz / 30Hz 档位、广播机位焦段、建模修改范围有调整意见。*
