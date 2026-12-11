# NBA 2K27 SimCast 动捕数据管线、运动文法与战术流融合架构设计

> **文档状态**：Architecture Blueprint v1.0（已基于一手源码与本地资产实测勘测）  
> **目标**：彻底跳过「视频 → 2D/3D 姿态估计 → 人工自标注」链路，将 **SkillMimic (`BallPlay-M`)**、**本地 `Rokoko_Free_Mocap_FBX_263`**、**Motion Grammars (RSS 2011)** 与 **Basketball Flow** 四大资产/理论体系无损融合进现有 24Hz 空间引擎 + 72Hz Rapier3D + 36 通道弹簧渲染底座。

---

## 1. 背景痛点与四条工程铁律

### 1.1 现有体系的优势与瓶颈

当前项目已建成并验证通过的稳定底座（111/111 单测、20 条审计门禁 0 严重异常、WebGL E2E 全绿）：

- **权威空间与物理层**：`SPATIAL_HZ = 24`（`src/engine/spatialMatchEngine.ts`）+ `72Hz` Rust-WASM 刚体子步（`src/engine/rapierPhysicsWorld.ts`），保证 `Sim ↔ 3D = 0.00m` 与零瞬移。
- **模块化 3D 表现层**：13 个高精度 Sculta 球员部位 GLB + 6 张 CC0 Poly Haven PBR 贴图 + 6 维体型 DNA（`src/features/simcast/rigAppearanceBuilder.ts`、`playerAppearanceDNA.ts`）。
- **程序化骨骼融合层**：24 关节 / 36 通道临界阻尼弹簧（`src/features/simcast/proceduralAnimEngine.ts`）+ 解析 2-Bone 手臂 IK + 足底贴地约束。

**当前三大核心瓶颈**：
1. **微观动作质感上限**：运球链、无球跑动、急停转身、上篮对抗仍以数学波形与手工关键帧为主，缺少真实人类多关节相位滞后（躯干微扭、肩胛起伏、腕指随挥、重心沉降）。
2. **中层动作切换依赖手工状态机**：大量 `if/else` 拼接动作切换，缺少形式化文法约束与显式接触图（Contact Graph），一旦扩展复杂连招或对抗容易滋生非法动作组合或手球脱节。
3. **宏观无球跑位模板单一**：半场进攻跑位以固定锚点插值为主，缺少真实 NBA 战术的多样化走位与协防协同响应。

### 1.2 四条不可违背的工程铁律

1. **空间权威不可破坏**：动捕系统仅输出「局部关节姿态 `RigPose` + 局部球偏置 + 接触标签 + 脚掌锁地掩码」，**绝不覆盖** 24Hz `spatialMatchEngine` 的世界坐标与 72Hz Rapier 碰撞结果，确保 `Sim ↔ 3D = 0.00m` 恒成立。
2. **零首屏增重 & 零每帧 GC**：所有 `.pt` / `.fbx` 仅在离线构建期编译为紧凑量化 JSON（`public/assets/mocap/*.json`，总目标 `< 300 KB` 原始 / `< 85 KB` gzip），仅在打开 3D SimCast 时异步懒加载；60fps 渲染帧全程写入预分配缓冲对象。
3. **100% 兼容 6 维体型 DNA 与球星运动包**：动捕轨道只存**相对关节旋转与归一化相对球偏置**，不写死骨架绝对长度；保留文班亚马 2.24m / 特雷杨 1.85m 体型缩放与 10 大运球风格、36 种投篮包的参数化修饰叠加。
4. **原始大资产不入库，编译产物可审计可降级**：绝不将 582 个原始 `.fbx` 或完整 `.pt` 提交进 Git 仓库；任何动作在动捕未加载或无匹配切片时无缝降级为现有曲线，且全链路纳入 **24 条硬门禁审计**。

---

## 2. 四层融合总体架构

```mermaid
flowchart TD
  subgraph OFFLINE["离线编译管线 (零视频自标注 · 构建期执行)"]
    SM["SkillMimic BallPlay-M (.pt)\n120/60fps · 52骨 · 337维人球同步"] --> PY["scripts/compile_skillmimic_mocap.py\n世界坐标矢量重定向 + Contact Graph 提取"]
    RK["本地 Rokoko_Free_Mocap_FBX_263\nMixamo 67骨(24fps) / HumanIK 53骨(100fps)"] --> JS["scripts/compile_rokoko_fbx.mjs\nThree FBXLoader + 能量窗口自动切片"]
    BF["Basketball_Flow / SportVU 战术草图\n25Hz 5v5 攻防轨迹样本"] --> TF["scripts/compile_tactical_flows.mjs\n8大战术 × 防守协同变体聚类"]

    PY --> C1["public/assets/mocap/ballplay_clips.json\n(核心运球/投篮/上篮/抢板/传接)"]
    JS --> C2["public/assets/mocap/rokoko_clips.json\n(精选14条跑跳/转向/撞击失衡/庆祝)"]
    TF --> C3["src/data/generated/tacticalFlowTemplates.json\n(宏观5v5战术流样条库)"]
  end

  subgraph ONLINE["浏览器实时引擎 (60fps 零GC · 24Hz权威 · 72Hz物理)"]
    C3 --> L1["L1 宏观战术流层 (TacticalFlowPlanner)\n按体系+防守策略条件采样10人轨迹"]
    L1 --> L2["L2 形式化运动文法层 (BasketballMotionGrammar)\nCFG产生式 + 6边ContactGraph + Parse Tree"]
    L2 --> SP["24Hz SpatialMatchEngine + 72Hz Rapier3D\n世界坐标 / 速度 / 跳跃 / 裁判 / 球轨"]

    C1 --> L3["L3 动捕原语与STG拼接层 (MocapClipRuntime)\nSTG最优切入帧 + 上下肢遮罩分层混合 + 球星风格残差"]
    C2 --> L3
    L2 --> L3

    SP --> L4["L4 骨骼弹簧与IK呈现层 (proceduralAnimEngine + SimCastCourt3D)\n36通道临界阻尼弹簧 + Contact驱动2-Bone IK + Foot-Lock"]
    L3 --> L4

    L2 --> AUD["24条双引擎硬门禁审计 (engineAuditLog + EngineAuditDrawer)\n原20条空间规则 + 4条文法/接触/滑步/解剖门禁"]
    SP --> AUD
    L4 --> AUD
  end
```

---

## 3. 一手实测数据规格与重定向数学

所有以下规格均已通过实际文件解析与上游源码检查核验，无任何猜测字段。

### 3.1 数据源 A：SkillMimic `BallPlay-M`（核心篮球人球动捕）

#### 实测 `.pt` 张量列布局（源自 `wyhuai/SkillMimic` `skillmimic/utils/motion_data_handler.py`）

单条 `.pt` 文件为形状 `[N_frames, 337]` 的浮点张量，原始采集频率 60/120fps，文件名前 3 位数字为技能类别 ID（`001`–`0xx`）：

| 列切片 | 维度 | 字段含义 | 坐标与单位 |
| :--- | :---: | :--- | :--- |
| `[:, 0:3]` | 3 | `root_pos`（骨盆全局坐标） | Isaac Gym **Z-up**，米 |
| `[:, 3:6]` | 3 | `root_rot_3d`（骨盆指数映射旋转） | 轴角向量 (rad) |
| `[:, 9:165]` | 156 | `dof_pos`（52 关节 × 3 轴铰链角） | MJCF XML 顺序，弧度 |
| `[:, 165:324]` | 159 | `body_pos`（53 刚体世界 3D 坐标） | **Z-up**，米，含头/肩/肘/腕/指/髋/膝/踝/脚尖 |
| `[:, 324:327]` | 3 | `obj_pos`（篮球 3D 球心坐标） | **Z-up**，米（`[:, 2]` 为高度） |
| `[:, 327:330]` | 3 | `-obj_rot`（篮球指数映射旋转） | 轴角向量 (rad) |
| `[:, 336:337]` | 1 | `contact`（人球二值接触标注） | `0` 离手 / `1` 触球 |

#### 关键坐标坑点与「世界关节矢量重定向」策略

实测发现两个极其关键的坐标差异：
1. **轴系差异**：`.pt` 全局位置是 **Isaac Gym Z-up**（`obj_pos[:, 2]` 为垂直高度），而我们 Three.js 场景为 **Y-up、角色面向 `+Z`**。
2. **左右 X 轴镜像差异**：`mocap_humanoid.xml` 中 `L_Hip.x = +0.1097`、`R_Hip.x = -0.1097`；而在我们 `proceduralAnimEngine.ts` 中 `leftShoulderPivot.x = -0.168`、`rightShoulderPivot.x = +0.168`。

**解决方案（彻底避免欧拉角顺序错乱与反关节）**：
- **不直接硬拷贝 `dof_pos` 欧拉角**，而是直接利用 `.pt` 自带的 `body_pos (N, 53, 3)` 精确 3D 关节点世界坐标：
  1. 先将 Z-up 转为角色局部 Y-up（对齐每一帧角色水平朝向 `yaw`，使角色始终面向 `+Z`，右肩位于 `+X`，左肩位于 `-X`）：
     $$\mathbf{p}_{\text{local}} = R_y(-\psi_{\text{heading}}) \cdot \begin{bmatrix} -p_x^{\text{ig}} \\ p_z^{\text{ig}} \\ p_y^{\text{ig}} \end{bmatrix}$$
  2. 直接从局部相邻骨骼矢量闭式反求我们的 36 通道 `RigPose`：
     - **骨盆/腰椎/胸椎**：由 `Pelvis → Torso → Chest` 矢量 + `L_Shoulder - R_Shoulder` 水平夹角解出 `pelvisPitch/Roll/Yaw`、`spinePitch/Yaw/Roll`、`chestPitch/Yaw/Roll`；
     - **肩/肘/腕**：由 `Shoulder → Elbow` 矢量解出 `shoulderX/Z`，由 `Elbow → Wrist` 与上臂夹角解出 `elbowX`（严格 $\le 0$ 向前屈肘），由 `Wrist → Middle1` 矢量解出 `wristX/Z`（精确还原跳投鹅颈压腕与运球拍球压腕！）；
     - **髋/膝/踝**：由 `Hip → Knee → Ankle → Toe` 矢量解出 `hipX/Z`、`kneeX`（严格 $\ge 0$ 防反屈）、`ankleX`；
     - **人球局部偏置**：`ballLocal = p_ball_local - p_pelvis_local`（记录真实运球/合球/举球轨迹！）。
  3. **6 边 Contact Graph 自动标注**：
     - `rHandBall` = `contact == 1 && dist(ball, R_Wrist) < 0.24m`
     - `lHandBall` = `contact == 1 && dist(ball, L_Wrist) < 0.24m`
     - `ballFloor` = `obj_pos.z <= BALL_RADIUS + 0.035m`
     - `lFootFloor` = `L_Toe.z < 0.06m && speedXZ(L_Toe) < 0.45 m/s`
     - `rFootFloor` = `R_Toe.z < 0.06m && speedXZ(R_Toe) < 0.45 m/s`
     - `ballRim` = 由 24Hz 空间引擎投篮命中/打铁事件注入。
  4. **左右对称镜像数据增强**：将单侧采集的 `dribble_left` / `layup_right` 按左右对称通道镜像生成双侧版本，直接翻倍动作覆盖面。

> **Python 零重依赖读取策略**：`.pt` 本质是 PyTorch ZIP 归档（`data.pkl` + `data/0` float32 原始二进制流）。若本机未安装 PyTorch，`compile_skillmimic_mocap.py` 内置 40 行纯 Python 标准库 `zipfile + pickle + struct` 读取器直接解出 NumPy/原生数组，**无需下载 2GB PyTorch 或 Isaac Gym**。

---

### 3.2 数据源 B：本地 `Rokoko_Free_Mocap_FBX_263`（通用运动/对抗/庆祝补全）

#### 实测 FBX 结构（源自本地 `FBXLoader` 实测）

| 骨架类型 | 典型目录 | 骨骼数 | 单位与轴系 | 原始帧率 | 实测避坑点 |
| :--- | :--- | :---: | :--- | :---: | :--- |
| **Mixamo** | `Rokoko Studio (Mocap)/IdlesMocapPack_noFACE`、`Sports` | 67 骨 | Y-up，cm（`Hips.y = 94cm`） | **~24 fps** (`dt=0.0417s`) | 与我们 24Hz 完美对齐；文件为 22s–65s 多拍长录像 |
| **HumanIK** | `Rokoko Studio Legacy Mocap (older)/Movement`、`Sports`、`Misc` | 53 骨 | Y-up，cm（`Hips.y = 89cm`） | **~97–100 fps** | 部分文件（如 `Celebration_HUMANIK_TF1.fbx`）仅导出动画轨无完整 `Bone` 节点，**必须按 `AnimationClip.tracks` 名称解析并驱动离线虚拟骨架做 FK 采样** |

#### 精选 14 条高价值切片映射表

| 编译后 `clipId` | 来源 FBX 文件 | 目标 `BasketballAction` | 切片模式 |
| :--- | :--- | :--- | :--- |
| `rk_idle_athletic` | `IdlesMocapPack_noFACE/Regular_Light_mixamo.fbx` | `idle`（呼吸微动） | 循环窗 2.4s |
| `rk_idle_ready` | `Movement/Idle_FightStance_HUMANIK_769.fbx` | `idle` / `defense-slide` 低重心预备 | 循环窗 2.0s |
| `rk_step_jab` | `IdlesMocapPack_noFACE/StepForward_mixamo.fbx` | 试探步 / 启动第一步 | 峰值窗 1.2s |
| `rk_turn_pivot` | `IdlesMocapPack_noFACE/Turns_mixamo.fbx` | 急停转身 / 轴心脚转体 | 峰值窗 1.4s |
| `rk_jog_cycle` | `Movement/JogginginPlace_HUMANIK_769.fbx` | `run`（中低速无球跑动下肢底座） | 循环窗 1.1s |
| `rk_skip_burst` | `Movement/SkipCycle_HUMANIK_769.fbx` | 垫步启动 / 转换垫步 | 循环窗 1.0s |
| `rk_jump_vertical` | `Movement/Jumping_ROM_HUMANIK_WHS.fbx` | 纵跳摘板 / 垂直起跳封盖 | 峰值窗 1.3s |
| `rk_contact_screen_01` | `Movement/KnockedintoWall01_HUMANIK_TF1.fbx` | `contact-screen-hit`（撞掩护硬直） | 峰值窗 1.1s |
| `rk_contact_screen_02` | `Movement/KnockedintoWall02_HUMANIK_TF1.fbx` | `contact-bump-def`（对抗弹开） | 峰值窗 1.1s |
| `rk_stumble_fall` | `Movement/Falling_HUMANIK_769.fbx` | `stumble`（脚踝终结/重摔踉跄） | 峰值窗 1.2s |
| `rk_pass_outlet` | `Sports/Football_Quarterback_mixamo.fbx` | `pass-lob`（后场四分卫长甩快攻） | 峰值窗 1.2s |
| `rk_pickup_throw` | `Sports/Cricket_PickUpandThrow_HUMANIK_769.fbx` | 地板球拾取+快速出球 | 峰值窗 1.4s |
| `rk_lateral_cut` | `Sports/Tennis_mixamo.fbx` | 强侧横移急停变向发力 | 峰值窗 1.2s |
| `rk_celebrate_score` | `Movement/Emote_Celebrate_HUMANIK_769.fbx` + `Misc/Celebration_HUMANIK_TF1.fbx` | `celebrate`（三分/关键球庆祝） | 峰值窗 2.0s |

**能量窗口自动切片算法（Energy Window Slicer）**：
对每条 13s–65s 的 Rokoko 长录像，在 30fps 重采样后计算每帧躯干+四肢角速度动能 $E(t)$：
- **非循环动作（撞击/长传/起跳/庆祝）**：寻找主动能峰 $t_{\text{peak}}$，按前缓冲 35% + 后随挥 65% 截取目标时长窗口。
- **循环动作（待机/慢跑）**：在稳定区间内搜索首尾姿态欧氏距离 $\|q(t_0) - q(t_0 + T)\|_2$ 最小的周期 $T$，并对末端 15% 帧施加 Cosine 交叉淡化，实现零接缝无限循环。

---

### 3.3 统一运行时动捕产物 Schema（`CompiledMocapLibrary`）

编译产物存放于 `public/assets/mocap/ballplay_clips.json` 与 `public/assets/mocap/rokoko_clips.json`，采用 **整数定点量化（弧度/米 × 1000 取整）** 压缩体积：

```ts
export type MocapSourceTag = 'skillmimic-ballplay-m' | 'rokoko-fbx';

export type MocapBodyMask = 'full' | 'upper-only' | 'lower-only' | 'additive-upper';

/** 6 边接触图位掩码（对应 SkillMimic Contact Graph + Foot-Lock） */
export const CONTACT_BIT = {
  L_HAND_BALL: 1 << 0,
  R_HAND_BALL: 1 << 1,
  BALL_FLOOR: 1 << 2,
  L_FOOT_FLOOR: 1 << 3,
  R_FOOT_FLOOR: 1 << 4,
  BALL_RIM: 1 << 5,
} as const;

export interface CompiledMocapClip {
  readonly id: string;
  readonly source: MocapSourceTag;
  readonly actionTag: string;
  readonly fps: 30;
  readonly frameCount: number;
  readonly loop: boolean;
  readonly defaultMask: MocapBodyMask;
  /** 36 通道 RigPose 定点数组（长度 = frameCount * 36，存储 Math.round(val * 1000)） */
  readonly poseQ1000: number[];
  /** 可选人球相对骨盆 3D 偏移（长度 = frameCount * 3，单位 mm；仅 BallPlay-M 含此项） */
  readonly ballLocalMm?: number[];
  /** 每帧接触图 6-bit 位掩码（长度 = frameCount） */
  readonly contactMask: number[];
  /** 关键动作事件归一化时间戳（供音效、地板涟漪与文法切换同步） */
  readonly events: {
    readonly ballBounceT?: number[];
    readonly releaseT?: number;
    readonly gatherT?: number;
    readonly peakJumpT?: number;
  };
  /** STG 特征摘要（供 SkillMimic-V2 风格轨迹拼接图选帧：首尾姿态向量与速度） */
  readonly stgSignature: {
    readonly startPose6: readonly [number, number, number, number, number, number];
    readonly endPose6: readonly [number, number, number, number, number, number];
    readonly avgSpeedMps: number;
  };
}

export interface CompiledMocapLibrary {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly channels: readonly string[]; // 严格与 POSE_KEYS (36) 顺序 1:1 对应
  readonly clips: Record<string, CompiledMocapClip>;
}
```

**包体预算估算**：
- `rokoko_clips.json`（14 条 × 平均 45 帧 × 36 通道 ≈ 22,680 整数）：约 **95 KB** 原始 / **~28 KB** gzip。
- `ballplay_clips.json`（~18 条含左右镜像 × 平均 55 帧 × 39 通道 ≈ 38,610 整数）：约 **165 KB** 原始 / **~48 KB** gzip。
- **合计 `< 80 KB` gzip**，且仅进入 3D SimCast 弹窗时按需 `fetch()` 加载，首屏 **0 KB** 增加！

---

## 4. L2：形式化篮球运动文法（Motion Grammars）与接触图

借鉴 **Dantam & Stilman (RSS 2011) *The Motion Grammar*** 与 **SkillMimic Contact Graph**，新增纯 TypeScript 模块 `src/engine/basketballMotionGrammar.ts`（零 Three.js 依赖，可在 Vitest 确定性回放审计）。

### 4.1 四元组形式定义 $G = (V, Z, P, S)$

#### 1. 感知终结符 Token 集 $Z$（每 24Hz Tick 由空间引擎 + Contact Graph 实时计算）

| Token | 触发断言（确定性数学条件） |
| :--- | :--- |
| `DEAD_BALL` | 死球吹哨 / 暂停 / 罚球 / 换人期间 |
| `LIVE_DRIBBLE_L` / `LIVE_DRIBBLE_R` | 持球人处于活球运球状态且未合球，主手为左/右 |
| `GATHERED` | 双手合球（`L_HAND_BALL & R_HAND_BALL` 或运球收球），**此后禁止再产生运球 Token** |
| `FEET_CLEAR_3PT` | `isThreePointToeClear(x, z, offSign) === true` |
| `INSIDE_3PT_CLEAR` | `isTwoPointInsideClear(x, z, offSign) === true` |
| `IN_RIM_TAKEOFF` | `distToHoop(x, z) <= RIM_TAKEOFF_MAX_DIST (2.35m)` |
| `FASTBREAK_OPEN_LANE` | 抢断/长篮板转换且持球人前方无防守人拦阻 |
| `DEF_TIGHT_LT_1_1M` | 最近对位防守人距离 `< 1.1m`（触发护球/变向/对抗分支） |
| `SCREEN_CONTACT` | 防守人进入掩护圆柱体碰撞域（触发 `contact-screen-hit`） |
| `BALL_AIRBORNE_SHOT` / `BALL_AIRBORNE_PASS` | 篮球处于投篮或传球飞行中 |
| `RIM_REBOUND_WINDOW` | 投篮打铁弹筐进入争抢窗口 |

#### 2. 核心上下文无关产生式 $P$（文法即篮球规则）

```ebnf
Possession       ::= DeadBallSetup? LivePhase EndPhase

DeadBallSetup    ::= RefWhistle SubIfAny InboundPass
LivePhase        ::= FastBreakChain | HalfCourtAttack

(* 抢断/前场无人快攻：直接派生推进终结，文法层彻底封死“无人拦截还停球回传”！ *)
FastBreakChain   ::= [FASTBREAK_OPEN_LANE] SprintDribble+ Gather RimFinish
                   | OutletPass SprintDribble+ Gather FinishMove

HalfCourtAttack  ::= BringUp TacticalFlowRun AttackBranch
AttackBranch     ::= DriveSequence
                   | CatchAndShoot
                   | PostUpSequence

(* 不可逆合球律：DribbleUnit+ 之后一旦进入 Gather，后续只能派生 FinishMove 或 Pass，绝不二次运球！ *)
DriveSequence    ::= DribbleUnit+ [DEF_TIGHT_LT_1_1M -> EscapeCombo]? Gather (RimFinish | PullupShot | KickoutPass)
DribbleUnit      ::= DribbleForward | DribbleLeft | DribbleRight | Crossover | BetweenLegs | BehindBack | Hesi

(* 空间清线律：三分出手必须先满足 FEET_CLEAR_3PT 终结符 *)
CatchAndShoot    ::= [FEET_CLEAR_3PT] CatchGather ThreePtJumper
                   | [INSIDE_3PT_CLEAR] CatchGather MidRangeJumper

RimFinish        ::= [IN_RIM_TAKEOFF] (LayupScoop | LayupEuro | LayupReverse | TurnaroundLayup | DunkFinish)
EndPhase         ::= ScoreCelebrate | ReboundBattle | FoulFreeThrow | TurnoverReset
```

#### 3. 语法制导语义绑定（SDD）与 STG 轨迹拼接

每个文法叶节点绑定一条语义控制描述 `GrammarLeafSemantics`：
- `mocapClipId`：指向 `BallPlay-M` 或 `Rokoko` 动捕切片（带自动降级 `fallbackAction`）。
- `bodyMask`：
  - **运球推进**：`upper-only`（上肢 + 躯干 + 球偏置取自 `BallPlay-M` 真动捕）**叠加** 方向步态下肢（根据 `vx, vz` 相对朝向投影实时驱动前跑/侧滑/后退步态，确保**步态方向永远匹配 24Hz 真实速度矢量，绝不滑步**！）；
  - **跳投 / 上篮 / 撞击 / 庆祝**：`full` 全身动捕驱动 + 球星 `JumpShotBase/Upper` 残差叠加（出手速度、起跳高度、压腕角度）。
- **STG 切招选帧（借鉴 SkillMimic-V2）**：当文法从叶节点 $A$ 切换到 $B$ 时，在 $B$ 的允许切入窗口 $[0, 0.25]$ 内检索与当前骨骼 `startPose6` 欧氏距离最小的帧 `entryPhase`，再用现有的 **36 通道临界阻尼弹簧（Inertialization）** 过渡 0.08s–0.14s，消除动作切换跳变。

#### 4. 回合可审计语法推导树（Parse Tree）

`SpatialPossessionTimeline` 新增轻量字段 `grammarTree: PossessionParseNode`，记录本回合全部派生的非终结符、叶节点起止时间、消费的 Token 与绑定的动捕切片 ID，直接在 `EngineAuditDrawer.tsx` 展开展示！

---

## 5. L1：宏观 5v5 战术流层（借鉴 `Basketball_Flow`）

借鉴 `MingFengKuo/Basketball_Flow`「**战术草图条件 → 生成多样化 5v5 攻防协同轨迹**」的核心范式，不把重型 PyTorch 模型塞进前端，而是在 `src/data/generated/tacticalFlowTemplates.json` 预编译 **8 大经典 NBA 战术流族 × 3 种防守响应变体（Drop / Switch / Blitz）**：

| 战术族 ID | 对应 `SimPlayCall` / 体系 | 核心多智能体协同特征 |
| :--- | :--- | :--- |
| `flow_pnr_spread` | `pnr` / 挡拆主导 | 5 号位提上挂掩护 + 顺下牵制弱侧底角协防 Tag + 45° 射手提位接应 |
| `flow_spain_pnr` | `pnr` / 现代空间 | 经典西班牙挡拆：双掩护（大个顺下 + 射手背掩护外弹三分） |
| `flow_horns_elbow` | `motion` / 牛角双肘 | 双大个牛角位策应，持球人选侧切入或肘区 Hand-Off |
| `flow_5out_zoom_dho` | `pace-and-space` | 约基奇/萨博尼斯式手递手 Zoom Action，无球弱侧底角反跑 Backdoor |
| `flow_iverson_cut` | `iso` / 巨星单打 | 艾弗森横切借双掩护兜出接球，四名队友拉开强弱侧清边 |
| `flow_warriors_split` | `motion` / 勇士传切 | 弧顶喂低位/肘区后，外线双射手交叉无球掩护（Split Cut） |
| `flow_floppy_pindown` | `three-point-barrage` | 双底角下掩护（Pin-Down）兜出接球三分，防守人追防绕掩护 |
| `flow_transition_3lane` | 快攻转换 | 三线推进（中路推进 + 左右底角拖车填充），杜绝 5 人挤成一团 |

**多样性采样（防千篇一律）**：
- 每套战术流存 3 组真实感微扰控制点（类似 `Basketball_Flow` 的多元轨迹采样分布），结合回合随机种子、左右半场镜像翻转（`mirrorZ: ±1`）与进攻节奏倍率，生成数十种不重样的真实跑位。
- 进攻人沿战术流样条走位，**防守人采用带延迟响应（0.18s 人类反应滞后）与掩护绕行物理的协同跟踪**，在 72Hz Rapier 刚体排斥下自然出现「挤过掩护 / 换防交代 / 弱侧收缩护筐」。

---

## 6. 审计门禁升级（20 条 → 24 条硬门禁）

在 [engineAuditLog.ts](file:///Users/ext.liangzhenqi1/project/mycase/nbaCompany/src/engine/engineAuditLog.ts) 原有 20 条空间与规则门禁基础上，新增 4 条面向动捕与文法的硬门禁：

| 编号 | 规则 ID | 严重级别 | 判定标准 |
| :---: | :--- | :---: | :--- |
| **21** | `GRAMMAR_LEGAL_TRANSITION` | `error` | 回合 Parse Tree 100% 合法；禁止 `GATHERED` 后重回 `LIVE_DRIBBLE`、禁止无前置清线 Token 触发三分、禁止空位快攻非法回传 |
| **22** | `CONTACT_GRAPH_HAND_BALL_LOCK` | `warn`/`error` | 当 `contactMask` 标记 `L_HAND_BALL` 或 `R_HAND_BALL` 且处于非飞行帧时，3D 对应手掌 Socket 与篮球中心距离 `<= 0.16m`（彻底消灭隔空拍球） |
| **23** | `FOOT_LOCK_ZERO_SKATE` | `warn` | 当 `L_FOOT_FLOOR` 或 `R_FOOT_FLOOR` 锁地期间且角色处于慢速/急停态，支撑脚水平漂移 `< 0.08m/帧` |
| **24** | `MOCAP_POSE_ANATOMY_BOUNDS` | `error` | 动捕重定向及弹簧叠加后的 36 通道全量无 `NaN`/`Infinity`，膝屈 `>= 0`、肘屈 `<= 0.05`、颈/腰转角在人体安全阈值内 |

---

## 7. 分阶段推进计划（5 Phase，每阶段独立可测、可交付）

| 阶段 | 核心交付物 | 代码变更范围 | 阶段验收标准（硬门槛） |
| :--- | :--- | :--- | :--- |
| **Phase 1：统一动捕运行时 + 本地 Rokoko FBX 编译管线** | 1. 动捕 Schema 与运行时播放器 `mocapClipRuntime.ts`（含上下肢遮罩与弹簧融合接口）<br>2. 离线编译器 `scripts/compile_rokoko_fbx.mjs`（基于仓库 `FBXLoader` + 能量窗口切片）<br>3. 编译本地 `Rokoko_Free_Mocap_FBX_263` 精选 14 条 → `public/assets/mocap/rokoko_clips.json`<br>4. 接入 `proceduralAnimEngine.ts` + `SimCastCourt3D.tsx` | 新增 `mocapClipRuntime.ts`、`scripts/compile_rokoko_fbx.mjs`、`rokoko_clips.json`；微改 `proceduralAnimEngine.ts`、`SimCastCourt3D.tsx` | 1. 14 条真实 FBX 成功重定向至 36 通道，0 `NaN` / 0 关节反屈<br>2. `rokoko_clips.json` gzip `< 35 KB`<br>3. `tsc` 0 错 + Vitest 全绿 + `build` 通过 |
| **Phase 2：SkillMimic `BallPlay-M` 核心篮球动捕 + Contact Graph 接入** | 1. 拉取 `wyhuai/SkillMimic` 开源 `BallPlay-M` 样本到临时缓存（不入 Git）<br>2. 离线编译器 `scripts/compile_skillmimic_mocap.py`（337 维 `.pt` 矢量重定向 + 左右镜像 + 6 边 Contact Graph + 脚掌锁地）<br>3. 产出 `public/assets/mocap/ballplay_clips.json`（覆盖运球/变向/跳投/上篮/转身终结/拾球/抢板）<br>4. 上下肢分层混合（真实运球上肢+球体接触 × 三轴步态下肢 × 球星风格残差）+ Contact 驱动 2-Bone IK | 新增 `scripts/compile_skillmimic_mocap.py`、`ballplay_clips.json`；增强 `mocapClipRuntime.ts`、`proceduralAnimEngine.ts`、`SimCastCourt3D.tsx` | 1. 运球手掌-球心贴合误差 `< 0.14m`<br>2. `ballplay_clips.json` gzip `< 55 KB`<br>3. 运球/跳投/上篮动作帧连续且与 24Hz 球轨同步 |
| **Phase 3：Basketball Motion Grammar + STG 拼接 + 24 条审计门禁** | 1. 新增 `src/engine/basketballMotionGrammar.ts`（CFG 文法、Contact Graph 状态演化、Parse Tree、STG 切招选帧）<br>2. 接入 `spatialMatchEngine.ts` 驱动每回合合法派生<br>3. `engineAuditLog.ts` 升级至 24 条硬门禁<br>4. `EngineAuditDrawer.tsx` 新增回合语法推导树与接触图状态条 | 新增 `basketballMotionGrammar.ts` + 专项测试；更新 `spatialMatchEngine.ts`、`engineAuditLog.ts`、`EngineAuditDrawer.tsx` | 1. 连续模拟 20 场完整比赛，24 条门禁 0 `error`<br>2. 审计抽屉可展开任意回合的语法树与接触边遥测 |
| **Phase 4：`Basketball_Flow` 风格 5v5 宏观战术流模板库** | 1. 构建 `src/data/generated/tacticalFlowTemplates.json`（8 大战术族 × 多防守响应变体）<br>2. 在 `spatialMatchEngine.ts` `play` 阶段接入条件战术流采样与协防滞后跟踪 | 新增 `tacticalFlowTemplates.json`、`tacticalFlowPlanner.ts`；更新 `spatialMatchEngine.ts` | 1. 进攻无球跑位与掩护顺下轨迹具备真实弧线与多变性<br>2. 24 条门禁全绿、0 越界、0 瞬移 |
| **Phase 5：全量 WebGL E2E 视觉核验、性能压测与分模块推送** | 1. Headless Chrome WebGL 关键动作逐帧截图人工/视觉自审（运球、变向、跳投、上篮、无球掩护、撞击、庆祝）<br>2. 首屏包体 / 动捕懒加载 / 60fps 帧时间审计<br>3. 更新 `README.md` 开源致谢与许可说明，分模块提交推送 | 测试脚本、文档与 `README.md` | 1. `0` console error / `0` 严重异常<br>2. 100% 资产 HTTP 200<br>3. 全套测试与 GitHub Pages 构建绿灯 |

---

## 8. 风险控制与开源合规边界

1. **原始大文件绝不进入 Git**：`Rokoko_Free_Mocap_FBX_263`（582 个 FBX）与 `SkillMimic` 原始 `.pt` 仓库仅留在本地/临时构建目录，仓库仅提交离线脚本与编译后的超轻量化抽象姿态参数表（`< 80 KB` gzip），并严格遵守 Rokoko Free Mocap 与 SkillMimic MIT/学术开源署名要求。
2. **`BallPlay-M` 子集缺口补齐**：开源子集已涵盖运球（前/左/右）、上篮、转身拉杆、跳投、勾手、拾球、跑动；对于花式胯下/背后/后撤步，采用「`BallPlay-M` 真实运球躯干与拍球基座 + 左右镜像 + 现有 `motionPackages.ts` 签名轨迹残差」混合生成，避免断档。
3. **无网络/慢网兜底**：3D SimCast 启动时 `fetch()` 动捕 JSON 设为非阻塞异步加载；在到达前的首几十毫秒或离线异常情况下，自动使用既有 `basketballMocapCurves.ts` 程序化曲线，绝不白屏或报错。
