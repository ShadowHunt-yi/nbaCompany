# NBA 实战视频运动学拆解与 ProPLAY 级动画引擎架构方案

> 本文基于对真实 NBA 比赛录像（凯里·欧文 / 斯蒂芬·库里持球运球生物力学、库里 / 克莱·汤普森无球绕掩护接球机制、NBA 防守 Closeout 碎步与协防站姿）以及业界 **NBA 2K ProPLAY** / **GDC Motion Matching & Procedural Locomotion** 架构的深度拆解，沉淀为本项目的五层实时动画引擎升级规范与落地实现。

---

## 一、从 NBA 实战录像中提炼的核心运动学真相（为何传统程序动画显得“僵硬”）

对照真实 NBA 比赛慢放录像与传统程序化骨骼动画，造成“持球运球僵硬”与“无球球员像机器人”的 6 大本质差距如下：

| 维度 | 传统程序化僵硬表现 | 真实 NBA 录像生物力学真相 | 本项目落地机制 |
|---|---|---|---|
| **1. 方向步态解耦** | 侧移或倒退时仍机械播放正向前冲步态（滑冰感） | 真实球员存在清晰的三轴步态：**前冲冲刺 / 倒退步（Backpedal）/ 侧向滑步与碎步（Shuffle & Closeout Chop）** | `evaluateBasketballPose` 实时将世界速度投影至局部 `(velLocalFwd, velLocalLat)`，平滑混合三轴生物力学步态 |
| **2. 骨盆重心转移** | 骨盆死锁在水平直线上，像推纸板人 | 每迈一步重心向支撑脚侧移（**Trendelenburg 骨盆落差 + 横移 `pelvisX`**），变向时大幅横甩重心 | 升级 `RigPose` 至 **36 弹簧通道（新增 `pelvisX`）** + `sampleGaitMocapCurve` 真实双峰膝屈曲（落地缓冲峰 + 摆动折叠峰） |
| **3. 惯性倾体与压弯** | 启停和急转瞬间匀速贴轨，零物理重量感 | 库里绕掩护会向圆心倾斜 12°–18° 抗离心力（**Centripetal Banking**）；启动爆步前倾、急停刹车坐胯 | `SimCastCourt3D` 60fps 平滑积分局部加速度 `(accelLocalFwd, accelLocalLat)` 驱动前倾、刹车坐胯与弧线压弯 |
| **4. 追球注视与地平线稳定** | 全场无球球员目光呆滞直视正前方 | 无论无球进攻或协防，球员颈椎+头颅实时追球、高抛投篮自然仰头盯筐，同时保持地平线视觉稳定 | 实时计算 `lookYawToBall` / `lookPitchToBall`，分层驱动 `neckYaw (38%) + headYaw (54%) + headPitch` 并补偿躯干前倾 |
| **5. 无球预备架势** | 静止射手双臂垂体侧站军姿；防守人慢跑 | **进攻无球（克莱/库里）**：屈膝弹性微弹 + 双手抬至胸前「接球投篮口袋」，来球飞行中张手要球；**防守无球**：低重心枪手协防架势（Ball-You-Man） | 彻底移除 `speed > 0.65` 硬跳断层，采用连续 `smoothstep` 融合；结合 `isOffense` 与 `isBallInFlight` 动态切换无球站姿 |
| **6. 欧文/库里级运球动力学链** | 只有拍球手上下动，躯干/骨盆/副手像雕像，且 IK 强拽直臂 | **沉胯（Hip Drop）→ 随拍沉肩（Shoulder Dip）→ 活性护球副手（Off-Hand Guard）→ 反向眼神假晃 → 零错相压腕** | 全部 8 套运球动作接入 `sampleDribbleMocapCurve` / `sampleHesiDribbleCurve`，叠加 `pelvisX` 横移与平滑三次包络 IK（`≤ 0.52`） |

---

## 二、五层动画引擎演进架构（对标 NBA 2K ProPLAY）

```
[Layer 1] 24Hz 权威空间引擎 + Rapier3D 72Hz WASM 刚体物理 (src/engine/spatialMatchEngine.ts)
          └─ 唯一空间真相源（Sim↔3D = 0.00m，20 条硬门禁零异常，绝不被渲染层破坏）
                ↓
[Layer 2] 60fps 实时运动学遥测层 (src/features/simcast/SimCastCourt3D.tsx)
          └─ 局部速度分解 (velLocalFwd/Lat) + 平滑加速度/向心压弯 (accelLocalFwd/Lat)
             + 实时球体注视向量 (lookYawToBall/lookPitchToBall) + 攻防/球飞行上下文
                ↓
[Layer 3] 蒸馏生物力学关键帧曲线库 (src/features/simcast/basketballMocapCurves.ts)
          └─ 单调保形三次埃尔米特轨道：4 拍跳投曲线 / 0° 零错相运球曲线 / 拜佛悬浮曲线 / 双峰膝屈曲步态曲线
                ↓
[Layer 4] 24 关节 36 通道临界阻尼弹簧惯性层 (src/features/simcast/proceduralAnimEngine.ts)
          └─ Inertialization 临界阻尼弹簧 + 分通道半衰期（手腕 0.32× / 双臂 0.48× / 骨盆 0.72×）+ 落地吸能冲量
                ↓
[Layer 5] 闭式解析 IK 与接地脚锁层 (applyTwoBoneArmIK + enforceGroundedFootContact)
          └─ 平滑三次包络运球触球 IK + 封盖/抢板精确抓球 + 支撑脚鞋底严丝合缝贴地（0 悬空 0 穿地）
```

---

## 三、后续迈向真实视频驱动（Video-to-Animation）的进阶路线

本项目已具备与 **NBA 2K ProPLAY** 同构的解耦运行时底座。若后续希望接入真实 NBA 公开比赛视频片段进行动作提取：
1. **离线姿态提取管线**：使用开源 3D 人体姿态估计（如 `WHAM` / `4D-Humans (HMR2)` / `MediaPipe Holistic 3D`）从公开篮球教学/集锦视频中离线抽取逐帧 3D 关节欧拉角；
2. **曲线蒸馏压缩**：将提取出的 60fps 序列按步态周期/运球周期/投篮周期重采样为 6–8 个单调三次埃尔米特关键帧（每套动作仅 ~400 字节 JSON/TS），直接注册到 `basketballMocapCurves.ts`；
3. **零体积膨胀接入**：运行时依然零网络下载、零 FBX 体积膨胀、100% 兼容 13 套 Sculta 模块化 CG 球员与 24Hz/72Hz 物理硬门禁。
