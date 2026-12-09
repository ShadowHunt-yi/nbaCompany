# NBA 开源数据管线、年代快照与肖像资产指南（DATA PIPELINE）

本游戏是**纯客户端单机浏览器应用**（无后端运行时依赖），所有历史年代真实球员基线、官方全历史球员索引与高清本地肖像资产均通过**可复现离线构建管线**产出，避免浏览器运行时遭遇 CORS/限流，同时让每一项数据出处完全透明可审计。

---

## 1. 数据源全景清单与开源许可（Data Provenance）

| 数据域 | 开源/公开来源 | 许可与用途口径 | 覆盖规模 | 生成资产与脚本 |
|---|---|---|---|---|
| **历史年代单季真实数据（1979–2019）** | [FiveThirtyEight `nba-player-advanced-metrics`](https://github.com/fivethirtyeight/nba-player-advanced-metrics) (`nba-data-historical.csv`) | **CC-BY 4.0**（非商业/开源署名） | 40 个常规赛季（28,179 行，含 `G / MPG / P36 / R36 / A36 / TS% / USG% / AST% / TRB% / STL% / BLK% / 2P% / 3P% / FT% / 3PAr / FTAr / RAPTOR O / D / WAR`） | [`scripts/build_era_snapshots.py`](../scripts/build_era_snapshots.py) → `src/data/generated/eraSnapshots.json`（7 大经典时代）& `starEraTimeline.json`（146 标志球星逐年档案） |
| **全历史 NBA 官方球员 ID 索引** | [`nba_api`](https://github.com/swar/nba_api) (`commonallplayers`) | MIT（静态官方球员名录） | **5,198 名**历史与现役 NBA 球员 `personId` | [`scripts/sync_nba_data.py`](../scripts/sync_nba_data.py) → `src/data/generated/nba_all_players_index.json` |
| **现代 & 经典高清透明肖像** | NBA Official CDN (`cdn.nba.com`) + ESPN Public API (`a.espncdn.com`) | 公开体育媒体头像链接（离线镜像用于本地学习演示） | 360 名 2026–27 现役 + 106 名宿 + 8 名 2027 乐透新秀 + 3 名买断老将 + 12 名经典自由球员（**100% 本地落地**，并支持 5,198 名历史球员按需解析） | [`scripts/sync_player_portraits.mjs`](../scripts/sync_player_portraits.mjs) → `public/assets/players/*` & [`src/data/playerMedia.ts`](../src/data/playerMedia.ts) |
| **复古名宿老照片补齐** | [Basketball GM Community `player-photos.json`](https://github.com/zengm-games/zengm) & Wikimedia Commons | 社区整理公开历史照片 / CC 许可 | 补齐 NBA CDN 返回灰色剪影的复古名宿（如 Patrick Ewing、Alex English、Lenny Wilkens、Darnell Hillman、Chris Ford、John Lucas II 等） | `public/assets/players/legend-*.jpg` |
| **实时赛季同步（可选）** | `nba_api` / `balldontlie` REST API | 免费公开 API（需遵守调用速率限制） | 30 队实时战绩与场均数据 | `npm run sync:nba` / `npm run sync:nba:bdl` → `src/data/generated/nba_live_snapshot.json` |

---

## 2. NBA 2K MyNBA Eras 风格年代建模机制

1. **同一球星不同年代独立快照（彻底告别线性缩放！）**：
   - 每个经典年代（`1984 / 1991 / 1996 / 2002 / 2010 / 2015 / 2018`）及 146 位标志球星的任意自定义年份（1979–2019），均由 `scripts/build_era_snapshots.py` 基于**该球员在那一年的真实常规赛统计**与**真实年龄运动衰减曲线**计算六维能力（终结/投射/组织/防守/篮板/运动）、真实倾向（`3PAr` 驱动三分倾向、`FTAr` 驱动造犯规倾向）、热区与 2K27 徽章阶梯：
     - **勒布朗·詹姆斯**：`2003–04 CLE (19岁 新秀 OVR 86)` → `2010–11 MIA (#6 26岁 运动95 OVR 96)` → `2015–16 CLE (#23 31岁 终结96 组织96 运动89 OVR 95)` → `2018–19 LAL (34岁 运动83 OVR 94)` → `2026–27 PHI (41岁 投射88 组织93 运动75 OVR 89)`。
     - **迈克尔·乔丹**：`1984–85 CHI (21岁 新秀 OVR 92 / POT 99 / 投射79 / 运动96)` → `1991–92 CHI (28岁 OVR 96 / 防守89)` → `1996–97 CHI (33岁 OVR 96 / 投射90)` → `2002–03 WAS (39岁 OVR 85 / 运动68)`。
     - **未来名人堂青涩期**：`2015–16` 中的 **21 岁字母哥**（`OVR 83 / POT 98 / 投射70`）与 **20 岁新秀约基奇**（`OVR 83 / POT 99`）、`1996–97` 中的 **18 岁科比**（`OVR 78 / POT 98`）保留真实历史潜力天花板，可在王朝模式中亲手养成。
2. **真实时代配角阵容覆盖**：
   - 7 大经典时代每季内置 **297–360 名真实 NBA 球员**（1991–2018 覆盖 356–360 人，1984 覆盖 297 人，NBA 官方 `personId` 匹配率 **95.3%–99.2%**），并配置 Phil Jackson、Pat Riley、Gregg Popovich、Steve Kerr、Erik Spoelstra 等真实时代名帅。
3. **NBA 2K 时代规则演变引擎（`src/engine/eraRules.ts`）**：
   - 完整驱动模拟引擎：手部接触防守（2004–05 禁用）、非法防守/联防合法化（2001–02 解禁）、22 英尺短三分线（1994–97 命中红利）、各年代三分出手比例与比赛节奏、前场篮板 24s → 14s（2018–19）、季后赛附加赛（2020–21）与新版双土豪线 CBA（2023–24）。

---

## 3. 一键复现与同步命令

```bash
# 1. 初始化项目隔离 Python 环境
python3 -m venv .venv
.venv/bin/pip install -r scripts/requirements.txt

# 2. 重新构建 7 大经典时代快照 + 146 标志球星 40 年逐季档案（自动拉取 FiveThirtyEight CC-BY 4.0 CSV）
npm run sync:eras

# 3. 批量升级/校验全量球员本地透明 PNG 头像（自动过滤 NBA CDN 4,937B 灰色剪影）
npm run sync:portraits

# 4. （可选）刷新 5,198 名官方全历史球员 ID 索引与实时快照
npm run sync:nba
```

---

## 4. 合规与限流注意事项
- FiveThirtyEight `nba-data-historical.csv` 遵循 **CC-BY 4.0** 协议，游戏 UI（跨年代对比面板与球员历史基线卡片）及本文档均明确标注出处。
- 游戏中由历史数据换算生成的 OVR / 六维评分、徽章等级、合同金额与逐回合模拟表现均为服务单机游戏体验的虚构参数化建模，不代表对真实运动员的商业或竞技评定。
- 离线同步脚本若遇 `stats.nba.com` Akamai 限流，会自动回退至 ESPN 公开接口或保留已生成的本地 JSON 数据包。
