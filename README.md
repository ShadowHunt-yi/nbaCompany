# 🏀 NBA 2K27 Dynasty GM Simulator (`nbaCompany`)

[![License: MIT](https://img.shields.io/badge/License-MIT-gold.svg)](./LICENSE)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.187-black?logo=threedotjs)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)](https://vite.dev/)

一款纯前端驱动、零后端依赖的 **NBA 篮球王朝总经理模拟器（GM Simulator）**。项目融合了 **SimLeague / ZenGM 风格逐回合数据模拟引擎**、**Three.js + Sculta 3D 实时球场播报与骨骼程序化动作引擎**、**2023 NBA CBA 专业级交易机** 以及 **NBA 2K26/2K27 40 枚徽章与 14 区半场投篮热区系统**，支持离线自动存档并在浏览器内流畅运行。

- 🌐 **在线体验（GitHub Pages）**：[https://shadowhunt-yi.github.io/nbaCompany/](https://shadowhunt-yi.github.io/nbaCompany/)
- 📂 **代码仓库**：[https://github.com/ShadowHunt-yi/nbaCompany](https://github.com/ShadowHunt-yi/nbaCompany)

---

## ✨ 核心特性（Key Features）

### 1. 3D SimCast 实时球场与程序化动作引擎
- **9 套高复用 Sculta 3D GLB 模块化资产**：含解剖级球衣躯干、运动短裤、立体五官头模、弧底减震球鞋、篮球架、标准篮球、记分台与替补席；支持 10 名场上球员按身高/臂展/体重体型实时非均匀缩放与防头部畸变补偿。
- **防滑步脚部 IK 与上下半身解耦**：
  - 步频与场上实时移动速度严格数学锁死（`computeVelocityLockedStrideStep`），消除「原地踏步 / 冰面滑行」。
  - 闭式双骨脚部逆运动学（`applyTwoBoneLegIK`）与地面接触约束（`enforceGroundedFootContact`），保证支撑脚鞋底贴合木地板 `y = 0` 且不穿模悬空。
  - 解剖级 `LatheGeometry` 四肢（股四头肌大腿、腓肠肌小腿、肱二头肌上臂）配合大半径球形关节盖，大幅度屈膝举臂无断缝。
  - 覆盖运球推进、交叉步过人、后撤步三分、欧洲步上篮、战斧扣篮、抢板、封盖、罚球、防守滑步、犯规抗议等 32 套动作状态。
- **双引擎可审计遥测资产中心（Dual-Engine Telemetry Audit Center）**：每回合数据引擎（`simEngine`）与 3D 渲染引擎共享统一球场坐标几何（`courtGeometry.ts`），支持导出 JSON/CSV 逐帧位置与事件遥测审计日志，从根源消灭「三分线上篮」与前场抢断回传后场等逻辑断层。

### 2. 2023 NBA CBA 专业交易机与反洗劫经济引擎
- **真实 2023 NBA CBA 合规规则校验**：
  - 帽上三档阶梯配平（≤$7.25M `200%+$250K` / ≤$29M `+$7.5M` / >$29M `125%+$250K`，并随 1980–2035 历史年代工资帽自动等比缩放）。
  - 第一/第二土豪线 100% 匹配、第二土豪线严禁聚合多合同配平、严禁现金交易与 **7 年后自有首轮签冻结**。
  - **交易后 60 天聚合锁定期**（新交易加盟球员 60 天内可单独再交易，但严禁与其他球员打包聚合薪资）。
  - Stepien 规则、交易否决权（NTC）、交易保证金（Trade Kicker）、一年伯德条款、交易特例（TPE）与 3–4 队定向路由交易。
- **反洗劫 AI 评估与真实谈判博弈**：
  - **凹函数递减折现（Anti-Cheese）+ 净名额挤压税 + 巨星整合溢价**：彻底封堵「3–4 名轮换拼盘白嫖 95+ 超巨」漏洞，同时保持 2 换 2 公平交易对称无偏。
  - **建队非卖品锁（Untouchables）**、**实时伤病折价**（长期伤停低至 `0.65×` 且争冠队拒接大伤号）、**动态概率保护签模型**（精准区分强队 28 顺位前 3 保护与鱼腩 3 顺位乐透保护）。
  - **4 类 AI 总经理性格**（梭哈争冠型 / 囤签重建型 / 追星豪门型 / 稳健均衡型）+ **谈判耐心值（0–100）与 14 天冷静期** + **具体反提案提示**。
  - **BBGM 风格「还差什么能成交？」反向求购求解器（Make-It-Work）**：圈定对方目标球星后，自动反推「选秀权主导流 / 年轻新星流 / 即战力互换流」最多 3 套 100% 合法成交报价。
  - **交易货架（Trade Block）** 与 **NBA 2K 风格 Trade Finder**（支持多人+选秀权打包向全联盟 29 队一键寻价）。

### 3. 完整篮球深度与 NBA 2K MyNBA Eras 多时代王朝生态
- **官方 40 枚 NBA 2K26/2K27 五阶徽章系统**（终结 11 / 投射 5 / 组织 9 / 防守 10 / 篮板 5；铜/银/金/HOF/传奇 5 阶盾牌徽章）与 180 名现役核心球星定制徽章画像。
- **14 区域半场木地板投篮热区图** 与 **7 阶全息球星卡**（支持海报 PNG 导出，360 现役 + 106 名宿 + 8 名 2027 新秀 **100% 本地高清肖像覆盖**，并支持 5,198 名官方历史球员按需解析）。
- **NBA 2K MyNBA Eras 级真实历史年代系统（数据源透明可复现）**：
  - 基于开源 **FiveThirtyEight NBA Historical Metrics（CC-BY 4.0，1979–2019）** 构建 **7 大经典历史时代（1984 / 1991 / 1996 / 2002 / 2010 / 2015 / 2018）** + **2026–27 现代联盟** + 1980–2026 任意自定义年份，每个经典时代均搭载 **297–360 名真实在役 NBA 球员与传奇主帅**。
  - **同一球星跨年代真实差异化建模**：如 `2010 热火 #6 詹姆斯` vs `2015 骑士 #23 詹姆斯` vs `2018 湖人詹姆斯` vs `2026 费城 41 岁老将詹姆斯`，以及 `1984 新秀乔丹 / 1991 巅峰乔丹 / 2002 奇才乔丹`、`2015 青涩字母哥 & 约基奇` 等均按当年真实单季效率与年龄曲线生成独立六维、倾向、热区与徽章，并在球员详情抽屉内置 **「跨年代版本对比」** 面板。
  - **动态年代规则引擎（`eraRules.ts`）**：真实模拟 2004 前手部接触防守（Hand-Checking）、2001 前非法防守（禁止联防）、1994–97 22 英尺短三分线、历年三分出手与节奏演变、2018 前场板 14 秒新规与跨季规则变革大事件播报。
- **纯本地持久化**：基于 IndexedDB (`idb`) 多槽位自动存档 + JSON 导入导出。

---

## 🚀 本地开发与部署（Quick Start）

### 环境要求
- Node.js `>= 20`（推荐 `22 LTS`）
- npm `>= 10`

### 常用命令

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器
npm run dev

# 3. （可选）从 scripts/models/*.sculta 重新编译全部 9 个 3D GLB 模型资产
npm run build:models

# 3b. （可选）基于 FiveThirtyEight CC-BY 4.0 重新生成 7 大经典时代快照与 146 球星逐年档案
npm run sync:eras

# 4. 运行全量自动化单元测试（含多年份 Soak / Fuzz / CBA / 双引擎审计 / 跨年代真实性审计）
npm test

# 5. 严格类型检查与生产构建
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
npm run build
```

### GitHub Pages 自动部署
本仓库已内置 [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml)：
1. 在 GitHub 仓库进入 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。
2. 推送到 `main` 分支（或手动触发 `workflow_dispatch`）后，CI 将自动运行 `tsc`、`vitest` 与 `VITE_BASE_PATH=/nbaCompany/ npm run build`，并发布至 GitHub Pages。

---

## 📚 项目技术与调研文档

- [docs/MOCAP_AND_MOTION_GRAMMAR_ARCHITECTURE.md](./docs/MOCAP_AND_MOTION_GRAMMAR_ARCHITECTURE.md) — 双源动捕（SkillMimic BallPlay-M + Rokoko FBX）、Motion Grammars (RSS'11) 运动文法与 Basketball Flow 战术流四层融合架构
- [docs/engine-architecture.html](./docs/engine-architecture.html) — 游戏引擎、模拟引擎与 3D 动作引擎三层架构全景说明
- [docs/trade-system-research.html](./docs/trade-system-research.html) — 篮球经理游戏交易系统深度调研与 Phase 1/2 落地清单
- [docs/trade-sim-unified-research.html](./docs/trade-sim-unified-research.html) — 交易系统 × 比赛模拟引擎双向耦合架构调研与 `evaluateTeamPower` 统一内核落地清单
- [docs/DATA_PIPELINE.md](./docs/DATA_PIPELINE.md) — 球员与历史数据同步管线说明

---

## ⚠️ 免责声明（Legal Disclaimer）

请在使用、修改或部署本项目前仔细阅读以下免责声明：

1. **非官方、非商业性质声明**  
   本项目（`nbaCompany`）为个人及开源社区用于**编程学习、前端 3D 图形学实验、博弈算法与体育数据模拟研究**的非商业开源项目。本项目与 **NBA（National Basketball Association）**、**NBPA（National Basketball Players Association）**、**Take-Two Interactive / 2K Sports** 或任何职业篮球联盟、球队俱乐部、经纪公司及其关联机构**无任何隶属、授权、背书、赞助或合作关系**。
2. **第三方商标、名称与肖像权声明**  
   项目中引用的球队名称、城市简称、球衣配色、球员姓名、选秀年份及页面按需加载的第三方公开图片链接（如 NBA / ESPN 公开头像资源）之商标权、著作权、肖像权及其他合法权益均归原权利人所有。本项目不对任何第三方知识产权主张所有权；若相关权利人认为本仓库中的任何内容存在潜在侵权风险，请通过 GitHub Issue 联系维护者，我们将在核实后第一时间删除或替换为纯虚构内容。
3. **虚构模拟数据与非专业建议声明**  
   游戏中展示的全部球员能力值（OVR / POT）、徽章配置、投篮热区、合同金额、薪资帽推演、伤病概率、球队战绩及比赛逐回合过程均为基于公开信息与伪随机算法生成的**虚构游戏娱乐数据**，不代表对真实运动员竞技水平、健康状况或商业价值的客观评价，亦不可用于任何体育预测、财务评估、博彩或其他商业决策。
4. **3D 资产、PBR 贴图与动捕/研究参考说明**  
   本项目全部 3D 模型均由仓库内原创 `.sculta` 参数化脚本分模块构建；`public/assets/textures/pbr/` 下的织物/针织/皮革法线与粗糙度 PBR 贴图均源自 [Poly Haven](https://polyhaven.com/) 开源资产（`cotton_jersey`、`bi_stretch`、`leather_white`），遵循 **CC0 1.0 Universal（公有领域）** 协议使用；`public/assets/mocap/` 下为离线重定向提取的超轻量抽象 36 通道关节角度参数表（`< 80 KB` gzip），分别由学术开源项目 [wyhuai/SkillMimic](https://github.com/wyhuai/SkillMimic)（CVPR 2025 `BallPlay-M` 光学动捕子集）与 Rokoko 免费开源动作样本经本仓库脚本离线编译生成，**仓库中不包含、亦未二次分发任何原始 `.fbx` / `.pt` 二进制素材包或商业受限游戏动捕数据**；形式化运动文法与宏观战术流架构分别参考 **Neil Dantam & Mike Stilman (RSS 2011) *The Motion Grammar*** 与 [MingFengKuo/Basketball_Flow](https://github.com/MingFengKuo/Basketball_Flow)。
5. **无担保与责任限制**  
   本软件按「现状（AS IS）」免费提供，不附带任何明示或默示的担保（包括但不限于适销性、特定用途适用性及不侵权担保）。在任何情况下，作者与贡献者均不对因使用、修改、托管或无法使用本软件所导致的任何直接、间接、附带或衍生损失承担法律责任。

---

## 📄 开源协议（License）

本项目原创源代码、构建脚本及原创 `.sculta` 参数化 3D 建模脚本遵循 **[MIT License](./LICENSE)** 开源协议发布。

> **特别说明**：MIT 协议仅适用于本仓库原创代码与原创脚本资产；上述「免责声明」中提及的所有第三方商标、联盟/球队名称、球员姓名及外部引用的肖像/媒体资源均不适用 MIT 再授权，使用本项目进行二次分发或公开托管时须自行遵守相关法律法规与第三方权利规范。
