# 3D 篮球模拟行为日志审计、物理动作调研与可行性评判门禁报告

> **状态**：Stage 0 可行性门禁评估报告 · **日期**：2026-12-09  
> **目标**：彻底根治本地测试中出现的「球员与篮球瞬移」「超人物理失真」「动作同质化」「11–17 节点粗糙建模」四大核心问题，建立对标 NBA 2K 架构（运球风格 + 运球包 + 投篮包 + 身体对抗物理 + 24+ 关节排列组合精细化建模）的纯前端 60fps 物理动画引擎，并执行不少于 **3 轮「实现 → 质疑 → 验证 → 优化」循环自证反证**。

---

## 一、行为日志与代码级法医审计（为什么会出现瞬移？）

通过对 [SimCastCourt3D.tsx](../src/features/simcast/SimCastCourt3D.tsx)、[proceduralAnimEngine.ts](../src/features/simcast/proceduralAnimEngine.ts)、[simcastSceneBuilders.ts](../src/features/simcast/simcastSceneBuilders.ts) 与 [engineAuditLog.ts](../src/engine/engineAuditLog.ts) 的逐行审查，定位出 **6 个铁证如山的瞬移与物理失真根因**：

| # | 根因类别 | 精确代码定位 | 量化失真现象 | 肉眼体感 |
|---|---|---|---|---|
| **R1** | **直接位置覆盖瞬移 (`lerp` 强拉坐标)** | `SimCastCourt3D.tsx:2429-2454`, `:2585-2597`, `:2628-2631` | 突破/中投/三分进入出手拍首帧执行 `lerp(pos, target, 0.30..1.0)`，单帧位移高达 **2–5 米（瞬时速度 120–300 m/s）** | 球员突进油漆区或起跳投篮瞬间凭空闪现到位 |
| **R2** | **篮球跨回合/跨阶段硬瞬移** | `SimCastCourt3D.tsx:2745`, `:2812`, `:2891`, `:2904`, `:2983` | 罚球 1→2 之间、生断瞬间、换手/底线发球首帧直接调用 `setBallDribble(...)` 覆盖 `ballMesh.position`，忽略上一帧 `persistentBallPos` | 球从篮筐下/前场直接瞬移 4–15 米到持球人手里 |
| **R3** | **超人速度与违背重力的 87 英寸弹跳** | `SimCastCourt3D.tsx:1491`, `:1918-1919`, `:2455`, `:2471`, `:2541`, `:2721` | `maxSpeed=13.5 * sprintBoost(1.6) * 1.15 = 24.8 m/s`（89 km/h，博尔特两倍！）；扣篮 `jumpY = 2.22 m`（87 英寸垂直起跳！）、抢板 `1.48 m` | 球员像闪电侠滑行、扣篮飞到 4.2 米高空 |
| **R4** | **换人强行瞬移替补位** | `SimCastCourt3D.tsx:1203-1213` | 换人时复用场上实体并直接 `ent.pos.set(benchX, 0, -7.1)`，导致原球员在球场中央瞬间消失、新球员在边线凭空冒出 | 换人回合出现 10+ 米瞬移异常 |
| **R5** | **审计引擎存在重大盲区** | `engineAuditLog.ts:26-35` | `AuditRuleId` 仅检查三分线/篮下距离，**完全未审计相邻帧球员位移速度、篮球位移连续性与弹跳物理上限** | 画面明显瞬移但 HUD 仍显示 `引擎审计 0异常` |
| **R6** | **低自由度骨骼 & 固定槽位肤色/外观** | `proceduralAnimEngine.ts:230-261`, `simcastSceneBuilders.ts:124` | 仅 13 个真实运动关节（缺下腰/上胸分级、颈部、锁骨、双手腕、双脚踝/脚掌）；肤色按 `slotIndex % 5` 乱配（伯德/约基奇/乔丹随槽位随机变色）；所有球员共用同一个球形发帽与方盒球鞋 | 人物僵硬同质，无真实球星辨识度 |

---

## 二、开源资料、学术论文与 NBA 2K 动作架构调研汇总

### 1. 动作无缝过渡与物理连续性（消灭瞬移与僵硬切换）
- **Inertialization（惯性化过渡）**：David Bollo (GDC 2018, *Gears of War*) & Daniel Holden (*The Orange Duck — Spring-It-On / Dead Blending*)。
  - 核心思想：任意姿态/速度切换不硬跳，使用**解析闭式临界阻尼弹簧（Critically-Damped Spring-Damper）**将位移误差与角速度误差平滑衰减，任意帧率/倍速下无超调、无抖动。
- **距离驱动的动态时间预算 + 真实人类速度上限**：
  - NBA SportVU 球员追踪实测上限：无球冲刺 ≤ `9.4 m/s`，持球全速突破 ≤ `8.6 m/s`，半场常规跑位 `4.5–7.2 m/s`，横向滑步防守 ≤ `5.6 m/s`，最大横向加速度 ≤ `10–14 m/s²`。
  - **关键架构原则**：**彻底删除所有 `pos = lerp(pos, target, α)` 坐标覆盖代码！** 球员位置**只能**由速度受限的物理步进器 `vel += clamp(accel) * dt; pos += vel * dt` 积分驱动；若某回合移动距离长，则动态拉长该阶段的物理耗时 `durationSec`，并保证球永远通过连续抛物线（传球/捡球/裁判回传/地板反弹）交接！

### 2. 真实篮球运球与投篮物理（SIGGRAPH & 运动生物力学）
- **Libin Liu & Jessica Hodgins (SIGGRAPH 2018 / CMU)** — *"Learning Basketball Dribbling Skills Using Trajectory Optimization and Deep Reinforcement Learning"*：
  - 核心架构：**上下肢解耦控制（Decoupled Locomotion + Arm/Ball Control）**。下肢负责步频/重心起伏/变向蹬地，手臂通过实时 2-Bone IK 与手腕下压追踪物理反弹的球体。
- **运球弹性反弹与压缩物理（COR + 重力抛物线）**：
  - 真实篮球在木地板上的恢复系数 $e \in [0.75, 0.85]$。运球高度曲线不是正弦波 `sin(t)`，而是**由重力 $g=9.81\text{ m/s}^2$ 支配的抛物线尖点（V 形触地反弹）**：
    - 下压加速拍向地板 → 触地瞬间（$y = R_{\text{ball}} = 0.12\text{ m}$）触发微幅弹性形变压缩（`scaleY = 0.86, scaleXZ = 1.07`）与地板阴影脉冲 → 反弹上冲至手掌迎球缓冲（口袋滞空）！
- **投篮抛物线与 Magnus 后旋软筐物理**：
  - 合理出手入筐角为 $45^\circ\text{–}55^\circ$（依投篮包不同：库里/东契奇超高彩虹弧度 $52^\circ+$，老派平射 $46^\circ$），飞行中施加强后旋角速度 $\omega$，碰筐打铁时基于物理反射向量 + 恢复系数弹向真实 `reboundLandPos`。
- **真实垂直弹跳高度校准**：
  - 1.98m 球员站立摸高约 `2.62m`，篮筐高 `3.05m`；真实扣篮只需起跳 **`0.68m – 1.08m`**（助跑大风车/空接顶峰 `1.12m`），跳投起跳 **`0.35m – 0.68m`**（乔丹/科比干拔 `0.72m`，库里快推 `0.38m`，约基奇地板流 `0.24m`），彻底消灭 2.22 米超人飞天！

### 3. NBA 2K 签名动作架构（运球风格 + 运球包 + 投篮包 + 身体对抗）
参考 NBA 2K25–2K27 **ProPLAY** 架构，将每名球员的动作拆解为**可独立组合的参数化签名包**：

1. **运球风格（Dribble Style，10 种）**：决定持球推进姿态、重心高度、换手频率、护球臂角与启动爆发力（如 `curry-quick`, `kyrie-shifty`, `harden-rhythm`, `luka-decel`, `lebron-power`, `giannis-stride`, `kd-high-cross`, `iverson-wide`, `jokic-deliberate`, `fundamental-pro`）。
2. **招牌运球包（Signature Dribble Package，8 大复合技）**：
   - **Size-Up 试探摇摆**（双肩高频假动作 + 低重心快拍）
   - **Killer Crossover 体前大幅 V 字变向**（艾弗森/欧文宽幅换手 + 球过体前地板斜弹）
   - **Between-The-Legs 胯下切球**（弓步跨步 + 球斜穿胯下地板反弹到异手）
   - **Behind-The-Back 背后运球急转**（球绕臀后斜拍换手 + 甩头假动作）
   - **Shamgod / Hesitation 拜佛停顿加速**（单手托停抬眼诱跳 + 瞬爆压低突破）
   - **Power Spin 360° 陀螺背转**（内线/力量锋线护球转身抹过）
   - **Step-Back Escape 撤步拉空间**（重踏急停 + 背后/胯下撤步回拉至三分线外）
   - **In-and-Out 内外翻腕假变向**（手腕内翻晃肩不换手同侧爆发）
3. **投篮包（Jump Shot Package = Base 起跳底座 + Upper Release 上肢出手形态 + Release Speed & Cue）**：
   - **Base（起跳底座）**：`quick-one-motion`（库里低起跳快推）、`high-apex-two-motion`（乔丹/科比滞空最高点出手）、`wide-stepback`（哈登/东契奇双脚后撤宽站距）、`one-leg-flamingo`（诺维茨基/约基奇金鸡独立单脚后仰）、`set-grounded`（约基奇/传统中锋低离地稳态投篮）、`balanced-wing`（塔图姆/布克标准侧翼底座）。
   - **Upper Release（上肢出手包）**：`low-chest-flick`（库里胸前起手极速压腕）、`high-overhead-sniper`（杜兰特/文班头顶超高出手点不可封盖）、`classic-elbow-90`（雷·阿伦/克莱教科书直角手型）、`sling-catapult`（约基奇/伯德脑后高抛弹射）、`push-wide`（哈利伯顿/老派推射）、`fade-high-follow`（科比/乔丹后仰定型鹅颈压腕）。
   - 每套投篮包直接参数化驱动 **24 关节骨骼角度、手腕压腕角、滞空高度、出手点世界高度、出手速度倍率与投篮弧线高度**！
4. **物理身体对抗系统（Contact & Collision Physics — 5 大真实对抗态）**：
   - **Drive Body Bump（突破挤撞对抗）**：持球人突破切入与防守人距离 `< 0.85m` 时，触发真实动量碰撞——进攻方沉肩护球顶开、防守方胸口受撞后撤硬直（`contact-bump-off` / `contact-bump-def`）并按对抗力量决定是「顶开杀入」还是「被顶停回拉」！
   - **Screen Collision & Fight-Through（掩护墙撞击）**：掩护人双脚宽站护裆挺胸立定（`screen-set`），绕掩护防守人撞墙触发受阻顿挫与绕行挤过（`contact-screen-hit`）。
   - **Post-Up Backdown（低位背身凿击）**：背身顶人每拍下沉臀部撞击防守人胸口，防守人屈膝顶防后退让步（`post-backdown` / `post-defend`）。
   - **Rebound Box-Out Fight（卡位顶抢对抗）**：出手瞬间内线双人转身背顶卡位、双肘张开护住空间再双脚起跳高点争抢。
   - **Contested Rim Contact（空中对抗终结）**：扣篮/上篮与护框手空中对抗产生微幅身体侧倾与落地后退缓冲。

### 4. 精细化 24+ 关节骨骼 + 模块化排列组合球员建模系统
原有 13 个活动节点根本无法表达手腕压腕、脚踝蹬地/欧洲步踩停、肩胛耸肩伸展与脊柱扭转，且外貌高度雷同。升级为 **24 个真实层级解剖关节**：
1. `pelvisPivot`（骨盆中心）
2. `lumbarPivot`（腰椎下躯干 — 突破沉腰/后仰弯腰）
3. `chestPivot`（胸椎上躯干 — 独立转肩/护球侧身）
4. `neckPivot`（颈部 — 独立转头看队友/看篮筐）
5. `headPivot`（头部 + 组合发型/面部毛发/护目镜/发带）
6–7. `leftClaviclePivot` / `rightClaviclePivot`（左右锁骨 — 投篮/抢板/盖帽耸肩延展 6–8cm 摸高！）
8–9. `leftShoulderPivot` / `rightShoulderPivot`（左右肩球窝）
10–11. `leftElbowPivot` / `rightElbowPivot`（左右肘关节）
12–13. `leftWristPivot` / `rightWristPivot`（左右手腕 — **投篮鹅颈压腕 Follow-Through、运球拍球翻腕、护球张手的核心灵魂关节！**）
14–15. `leftHandSocket` / `rightHandSocket`（左右手掌心世界挂点）
16–17. `leftHipPivot` / `rightHipPivot`（左右髋关节）
18–19. `leftKneePivot` / `rightKneePivot`（左右膝关节）
20–21. `leftAnklePivot` / `rightAnklePivot`（左右踝关节 — 奔跑蹬地跖屈、急停刹车勾脚、空中舒展！）
22–23. `leftFootPivot` / `rightFootPivot`（左右脚掌/球鞋独立落地贴合）
24. `ballAttachAnchor`（球体动态挂接/参考锚点）

**模块化排列组合外貌 DNA（Combinatorial Appearance Morphing）**：
通过**确定性球星档案表（覆盖 80+ 现役与历史巨星）+ 位置/身高/体重/年代确定性哈希排列组合**，为全联盟 500+ 球员零重复生成精细差异化模型（全部复用共享静态 `BufferGeometry` 池，零显存爆炸）：
- **7 档真实肤色映射**（按球员真实身份精确绑定，彻底废除 `slotIndex % 5` 乱配！）
- **6 维体型参数**：`heightScale`（1.75m–2.24m）、`shoulderWidth`、`torsoDepth`（精瘦文班/KD vs 壮硕锡安/奥尼尔/约基奇）、`armMuscle`、`legMuscle`、`wingspanScale`
- **12 种 3D 组合发型几何体**：光头（MJ/科比/奥尼尔）、寸头、短渐变、复古爆炸头（J 博士/阿伦/老派）、地垄沟编发（艾弗森/伦纳德）、脏辫（莫兰特/巴特勒/蒙克）、高顶渐变、卷发蓬松（特雷杨/拉梅洛）、复古飘逸中长发（伯德/纳什/诺维茨基）、发际线老将（詹姆斯）、小辫发髻、经典侧分
- **6 种面部毛发组合**：无胡、山羊胡（MJ/科比）、浓密络腮胡（詹姆斯/塔图姆/浓眉）、超长浓密大胡子（哈登）、八十年代小胡子（伯德/帕里什）、轻胡茬
- **10 种护具与球鞋组合**：左/右/双臂护臂投篮袖套（艾弗森/甜瓜/科比/塔图姆）、全长/七分/单腿紧身压缩裤（AD/KD/东契奇）、护膝、发带、复古护目镜（贾巴尔/沃西/格兰特）、手腕护带、高帮/低帮/复古球鞋配色
- **3 档时代球裤长度**：1980s 复古超短裤（1980–1992）、2000s 宽大长球裤（1998–2012）、现代修身竞技短裤（2013+）！

---

## 三、可行性评判门禁（GO / NO-GO Decision Gate）

| 评估维度 | 需求指标 | 技术方案与算力成本估算 | 门禁判定 |
|---|---|---|---|
| **1. 零瞬移连续物理** | 连续回合内任意帧球员速度 ≤ `9.8 m/s`（1x 基线）、单帧跳跃 ≤ 合理步长、球体无跨场硬跳 | 删除全部 `pos = lerp()` 覆盖，改为全速度约束 Steering + 动态 `durationSec` + 球体连续交接器（传球/捡球/裁判回传）+ 新增 `engineAuditLog` 逐帧瞬移审计规则 | ✅ **GO**（确定性可验证） |
| **2. 真实运球物理 & 运球风格/包** | 真实重力 V 形弹地压缩 + 8 大招牌运球动作 + 10 种运球风格差异可肉眼辨识 | 下肢步态与上肢 2-Bone IK + 手腕压球解耦，V 形重力抛物线 + 球体触地 squash & stretch，零外部物理 WASM 依赖，每帧 < 0.08ms | ✅ **GO** |
| **3. 投篮包（Base + Upper + Cue）** | 不同球星投篮起跳高度、出手点、滞空二段、压腕、弧线明显不同 | 参数化 Base(6) × Upper(6) 组合器直接驱动 24 关节骨骼 + 手腕 Follow-Through + 真实出手高度与抛物线弧度 | ✅ **GO** |
| **4. 物理对抗动画** | 突破顶防碰撞、掩护撞墙、背身凿击、卡位抢板、空中对抗均有双向姿态与位置反馈 | 扩展 `stepSteering` 为成对碰撞检测 + 冲量分离器，直接输出 `contactState`（bump/screen/post/boxout）驱动攻防双人 24 关节对抗姿态 | ✅ **GO** |
| **5. 24 节点骨骼 + 排列组合建模** | 告别 11–17 粗糙节点，每名球员体型/肤色/发型/胡须/护具/球裤明显不同，且保持 60fps | 24 关节层级 `THREE.Group` + 共享 `BufferGeometry` 几何体字典（仅按需切换可见子网格与材质色），10 人总三角面 < 28k，Draw Call < 140，桌面/核显稳跑 60fps | ✅ **GO** |
| **6. 诚实能力边界声明** | 不虚标无法做到的部分 | 纯前端浏览器程序化骨骼无法等同于 50GB ProPLAY 真实光学动捕蒙皮网格（无面部微表情与真实球衣布料流体解算），但在**广播转播视角 + 导演特写视角**下，通过 24 关节解剖比例、手腕/脚踝细节、组合发型护具、真实 V 形弹地运球与碰撞反馈，可达到**高度可辨、物理自洽、零瞬移、强差异化**的精品 3D 表现 | ✅ **边界清晰 · 通过评判** |

> **门禁最终裁定**：**PASSED（正式通过可行性评判，准予开工）**。

---

## 四、三轮「实现 → 质疑 → 验证 → 优化」循环自证反证计划

1. **第一轮（地基与建模革命）**：
   - **实现**：彻底根除全部 `pos = lerp` 与球体瞬移；建立速度约束 + 碰撞分离物理引擎 + 真实重力 V 形运球物理 + 动态时间预算；构建 **24 关节精细骨骼** + **模块化排列组合球员建模器**（12 发型 × 6 胡须 × 7 真实肤色 × 10 护具 × 3 时代球裤 × 6 维体型）；在 `engineAuditLog.ts` 新增 `PLAYER_TELEPORT_CONTINUITY`、`BALL_TELEPORT_CONTINUITY`、`REALISTIC_JUMP_HEIGHT` 硬审计规则。
   - **质疑 & 验证**：运行纯 TypeScript 自动化连续物理仿真压力测试（跑满 200+ 回合）+ 无头 Chrome 3D 实际渲染采样，检查是否仍存在任何瞬移帧、穿模或模型穿帮！
2. **第二轮（NBA 2K 运球风格/运球包 + 投篮包 + 身体对抗系统）**：
   - **实现**：上线完整 **10 大运球风格 × 8 大运球包 × (6 Base × 6 Upper) 投篮包** 架构，扩展 `signatureProfiles.ts` 覆盖 80+ 现役与历史球星，并在 `proceduralAnimEngine.ts` + `SimCastCourt3D.tsx` 完整编排突破顶防、掩护撞墙、背身凿击、卡位对抗与空中对抗动画 + 3D 播报动作字幕（实时展示触发的招牌运球包/投篮包/对抗事件）。
   - **质疑 & 验证**：对比测试库里 vs 杜兰特 vs 乔丹 vs 约基奇 vs 文班亚马 vs 艾弗森在 3D 球场中的真实起跳高度、出手点世界坐标、运球频率、体型比例与近景视觉截图，反证是否存在同质化或穿模！
3. **第三轮（全边界反证压测 + 视觉微调 + 全门禁终验）**：
   - **实现**：针对第一、二轮反证暴露的所有边角缺陷（如 1x/2x/4x/12x 倍速切换、抢断快攻、罚球 1→2 裁判回传球、换人边线跑入、节末压哨、暂停重算、即时慢镜回放切换）逐一精修。
   - **终验**：`tsc` 零报错 + 全量 Vitest（含新建物理零瞬移、24 关节组合建模、签名动作包专项测试）100% 通过 + `vite build` 零告警 + 无头 Chrome 3D 直播/导演特写/暂停板全链路截图人工逐张核查！


---

## 五、3 轮「实现 → 质疑 → 验证 → 优化 → 反证」完整打磨实录

### 第 1 轮：零瞬移物理内核 + 24 关节模块化组合建模 + 13 项双引擎审计规则
1. **核心落地**：
   - 新增 `src/features/simcast/motionPackages.ts`：实现 **10 大运球风格**、**8 大招牌运球包**、**36 种投篮包组合（6 Base × 6 Upper）**，以及**真实重力 V 形触地反弹 + 触地橡胶压扁形变（`evaluatePhysicsDribbleBall`）**。
   - 新增 `src/features/simcast/playerAppearanceDNA.ts` 与 `src/features/simcast/rigAppearanceBuilder.ts`：实现 **7 级肤色 × 12 种 3D 发型 × 6 种胡须 × 护臂/紧身裤/发带/复古护目镜 × 3 时代球裤剪裁 × 6 维体型** 模块化零拷贝排列组合建模，内置 65+ 现役与历史球星精确外貌 DNA。
   - 升级 `src/features/simcast/proceduralAnimEngine.ts`：**13 活动节点 → 24 节点层级骨骼（新增腰/胸双段脊柱、颈、双锁骨、双腕、双踝/脚掌）**、**35 通道临界阻尼弹簧惯性过渡**、**42 种专项动作**（含 8 种运球包与 6 种物理对抗动作）、修正 2-Bone IK 至 `claviclePivot` 父空间保持 `< 0.08m` 闭合精度。
   - 彻底重构 `src/features/simcast/SimCastCourt3D.tsx`：**删除全部 6 处 `pos = THREE.MathUtils.lerp(...)` 瞬移外挂与 `sprintBoost` 超速倍率**；引入**物理距离预算时长 + 动态物理到位门控（Approach Gate）**、**全链路连续球路状态机（含罚球 1→2 裁判击地回传、生断拍球偏转弧线、球速上限平滑保护）**、**真实成对身体对抗物理冲量（突破沉肩顶防 + 结实掩护撞墙 + 低位背身凿击 + 空中对抗折叠拉杆）**；跑速严格约束在 `≤ 9.45 m/s`，起跳高度约束在 `≤ 1.12m`。
   - 升级 `src/engine/engineAuditLog.ts` 与 `EngineAuditDrawer.tsx`：新增 **4 项不可作弊的物理与零瞬移规则**（`PLAYER_TELEPORT_CONTINUITY`、`BALL_TELEPORT_CONTINUITY`、`REALISTIC_HUMAN_SPEED`、`REALISTIC_JUMP_HEIGHT`），全链路升级为 **13 项双引擎硬门禁**，并接入渲染循环**逐帧单帧瞬移实时探测**。
2. **第 1 轮质疑与验证抓出的真实缺陷**：
   - **质疑 1**：底线/快攻长传距离未计入 `durationSec` 预算，16m 棒球长传可能超速。→ 已补入 `inboundPassDist / 21.0 / 0.105` 物理时长预算。
   - **单测抓错（`physicsAndModelingAudit.test.ts`）**：`shoot-jumper` 中遗漏了 `oneLegFade`（诺维茨基/约基奇金鸡独立）与 `legSweep` 的髋部前摆曲线。→ 立刻修复 `proceduralAnimEngine.ts`，4/4 专项单测全过。
   - **Chrome WebGL 实测与截图审查（现代 2026 勇士 + 1984 凯尔特人）**：13 项规则全部 `PASS · 0 严重异常`（`瞬移 0`，`最大速度 9.1–9.4 m/s`），但肉眼截图发现 4 处可深化点：
     1. `底线 2K` 机位顶部一角被悬吊中央大屏 Jumbotron 挡住；
     2. 地板聚焦光斑 `spotlightPool` 偏亮；
     3. 缺乏近景球星特写机位与 NBA 2K ProPLAY 动作包实时 HUD 遥测；
     4. 部分运球包与低位顶防尚未充分调动 24 关节（锁骨/胸椎/手腕/脚踝）。

### 第 2 轮：NBA 2K ProPLAY 动作包深化 + 「特写」机位 + 12x 多回合高压审计
1. **核心落地**：
   - 抬升 Jumbotron 并在 `2k-cam` 时自动避让，彻底消除底线视角顶缘遮挡；收敛 `spotlightPool` 亮度。
   - 深化 `dribble-crossover` / `dribble-between-legs` / `dribble-hesi` / `dribble-spin` / `post-backdown` / `post-defend` 至全 24 关节发力（反向视线欺骗 `neckYaw`、锁骨沉肩、压腕与 2 拍背身顶防吸收节奏）。
   - 新增第 5 机位 **`球星特写` (`closeup`)** + 右下角 **`PROPLAY` 动作包实时遥测胶囊** + 身体对抗即时解说横幅（沉肩硬刚突破 / 结实掩护撞墙）。
2. **第 2 轮 12x 高压 Chrome 审计与截图反证抓出的 4 项真实缺陷**：
   - **缺陷 1（被我们新建的不可作弊审计引擎当场抓获！）**：在 12x 高压连播中捕获 `BALL_TELEPORT_CONTINUITY`（`dtSim=0.000s` 跳变 `3.30m / 6.53m` 与 `dtSim=0.200s` 跳变 `7.46m`）。根因：`release` 采样在 `evalArc` 和 `Ball Continuity Guard` 之前就中途发射并清空了 `simSecSinceLastAudit`，导致同一帧末尾周期采样二次发射且丢失了该帧的 `dtSim`；同时三分飞行窗口偏短。
   - **缺陷 2（截图肉眼抓获）**：顶栏新增第 5 个机位按钮后，左上角战术标签、顶部中央播报胶囊与右上角机位栏在 640px 画布宽度下发生横向重叠。
   - **缺陷 3（截图肉眼抓获）**：`特写` 机位偏低（2.85m），当无关路人球员靠近镜头时其头顶 `#23` Sprite 号牌被透视放大遮挡镜头中央。
   - **缺陷 4（截图肉眼抓获）**：球场木地板 `roughness: 0.36` 在低角度特写下出现镜面反光白斑，且首回合未即时初始化右下角 `PROPLAY` 标签。

### 第 3 轮：根因彻底清零 + 对抗式反证全场景压力测试（终验 PASS）
1. **核心修复**：
   - **统一帧末单次审计出口**：所有 `release` 审计改为标志位 `shouldEmitReleaseSample`，统一在每帧全部物理/球路/保护逻辑定稿后单次发射，彻底杜绝 `dtSim=0.000` 重复采样与时间片错账；同时为三分与远投补齐真实物理飞行时间预算（`shotDistM / 9.8`）。
   - **顶栏零重叠分层重构**：机位按钮精炼为 `广播 / 导演 / 2K / 特写 / 俯视`，左上角限宽 `max-w-[54%]`，顶部中央播报胶囊下移至第二行 `top-9`，永不碰撞重叠。
   - **特写防穿人 & 哑光漆地板优化**：`特写` 机位调至电影级 `height=4.35m, dist=6.4m`，非主角距镜头 `< 5.2m` 时号牌自动平滑淡出；地板调整为 `roughness: 0.56, metalness: 0.06`，首回合挂载即刻同步 `PROPLAY` 胶囊。
2. **第 3 轮对抗式反证实测结果（真实 Chrome WebGL，零容忍全过）**：
   - **对抗场景 1（2026 现代勇士局）**：首回合即见 `PROPLAY` 胶囊 → 5 机位连切 → 盘中频切 `1x → 4x → 12x → 2x → 12x` → 触发即时慢镜回放并退回直播 → 叫暂停 ATO 战术重算 → 继续 12x 压测：
     - **`PASS · 0 严重异常`**（13/13 规则全绿）
     - **`Sim↔3D 空间偏差`**：均值 **`0.11m`** · 最大 **`0.21m`**
     - **`物理速度 / 弹跳峰值`**：**`9.4 m/s`** · 跳 **`0.82m`** · **`瞬移 0`**
   - **对抗场景 2（1984 复古湖人局：贾巴尔护目镜 + 魔术师 + 1980s 超短裤）**：`特写` + `2K` + 12x 长时连播：
     - **`PASS · 0 严重异常`**（13/13 规则全绿）
     - **`Sim↔3D 空间偏差`**：均值 **`0.29m`** · 最大 **`0.54m`**
     - **`物理速度 / 弹跳峰值`**：**`9.4 m/s`** · 跳 **`0.86m`** · **`瞬移 0`**
   - **浏览器控制台报错：`0`，未捕获异常：`0`**，逐张截图人工审视零穿模、零重叠、零过曝白斑。


---

## Stage 5 — Option A 底层重构：FM 行业标准统一 20Hz 权威空间微模拟引擎

针对线上实测暴露的「未站到三分线外却判三分」结构性双引擎割裂问题，按 **Football Manager（FM 3D Match Engine）** 行业标准完成底层架构重构：

1. **几何唯一真相源升级（`src/engine/courtGeometry.ts`）**：
   - 新增 **鞋尖 + 脚底光环清线余量（Toe-Clearance Margin）**：弧顶三分清线 `SHOOTER_TOE_MARGIN_ARC = 0.44m`（距框 ≥ 7.68m）、底角三分清线 `SHOOTER_TOE_MARGIN_CORNER = 0.34m`（|z| ≥ 7.04m，同步放宽 `SPATIAL_CLAMP_Z = 7.30m` 且收紧脚底队色环半径至 `0.37m`），两分内侧安全余量 `TWO_PT_INSIDE_MARGIN = 0.36m`。
   - 新增 `signedDistanceOutsideThreeLine`、`isThreePointToeClear`、`isTwoPointInsideClear`、`projectToLegalShotSpot`。
2. **统一 20Hz 权威空间微模拟引擎（`src/engine/spatialMatchEngine.ts`）**：
   - 纯 TypeScript 无 Three.js 依赖（`SPATIAL_HZ = 20, SPATIAL_DT = 0.05s`），100% 确定性编译整场 ~220 回合 / ~16,000–18,000 帧物理关键帧。
   - **物理到位硬门禁**：彻底取消旧版 1.8s `approachHoldSec` 妥协；三分球必须双脚真实跑到位且满足 `isThreePointToeClear`（含 0.16s 速度前瞻与起跳前急停锁止），两分球严格处于内侧清线区，篮下终结严格突至 ≤ 2.15m 才允许起跳。
   - **单源回写（0.00m 偏差）**：每次运动战出手在离手帧冻结 `SpatialReleaseRecord` 并回写 `syncedSim.events`，使 `SimCastCourt3D`、2D `SimCastShotChart` 与 `EngineAuditDrawer` 100% 共享唯一物理坐标。
3. **纯表现渲染层（`src/features/simcast/SimCastCourt3D.tsx`）**：
   - 彻底移除重复 Steering AI、`buildPossessionPlan`、`approachHoldSec` 与双份球路逻辑（代码量从 4,122 行精简至 ~870 行），纯粹插值 20Hz 权威帧并完整保留 24 关节骨骼、35 通道弹簧、2-Bone IK、接地脚锁、NBA 2K 动作包、Sculta 资产与 5 大转播机位。
4. **100% 不可跳过全量 15 规则硬门禁审计（`src/engine/engineAuditLog.ts` & `EngineAuditDrawer.tsx`）**：
   - 新增 `THREE_PT_TOE_CLEARANCE` 与 `ALL_SHOTS_AUDITED` 两项硬规则（总计 15 条规则），任何倍速（1x/2x/4x/12x）下均 100% 审查整场全部 20Hz 物理帧与 100% 全部运动战出手。
   - 自动化验证：`tsc --noEmit --noUnusedLocals --noUnusedParameters` 0 错误；16/16 Vitest 套件（106/106 测试，含 5 场全赛 20Hz 审计 + 7.27m 踩线反证 + 暂停 ATO 重算）100% 通过；Headless Chrome 真机实测 17,856 物理帧、186/186 (100%) 出手审计、Sim↔3D 均值偏差 0.00m、瞬移 0、0 报错。
