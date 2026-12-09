# NBA 官方数据同步管线与外部数据源指南（DATA PIPELINE）

本游戏是**纯客户端单机浏览器应用**（无后端运行时依赖），所有真实 NBA 阵容、战绩与历史球员名录均通过**离线构建期同步管线**写入 `src/data/generated/`，既避免了浏览器直接请求 `stats.nba.com` 遭遇 CORS/限流，又保证游戏随时可一键刷新至最新赛季。

---

## 1. 三层数据源对比与选型策略

| 方案 | 适用阶段 | API Key | 速率与稳定性 | 本项目集成状态 |
|---|---|---|---|---|
| **`nba_api`（Python）** | 独立开发 / 离线同步首选 | 无需 Key | 访问 `stats.nba.com` 公开端点（支持 1996 至今全量数据，且内置 **5,198 名全历史 NBA 球员静态库**）；注意官方端点受 Akamai 风控，代理/休赛期可能限流或超时 | 已内置 [sync_nba_data.py](../scripts/sync_nba_data.py) 并已导出 `nba_all_players_index.json`（5,198 名官方球员） |
| **`balldontlie` REST API** | 原型验证 / 商用 SLA 升级 | 需要 Key | 免费层 `5 req/min`，付费层具备稳定 SLA 与更高吞吐 | 已内置 `--source balldontlie` 适配器与 `12.5s` 自动限流节拍 |
| **NBA MCP Server 中间层** | AI 辅助运营 / 统一缓存网关 | 视部署而定 | 在官方 API 之上封装统一缓存、速率限制与标准 Tool Schema，降低端点变动维护成本 | 可通过 MCP 拉取 JSON 后直接喂给 `hydrateLeagueWithSnapshot()` 合并 |

---

## 2. 一键同步命令

```bash
# 安装 Python 同步环境（项目内隔离 .venv）
python3 -m venv .venv
.venv/bin/pip install -r scripts/requirements.txt

# 方案 A（推荐）：nba_api 优先 + ESPN 公开接口自动降级 + 导出 5,198 名全历史球员名录
npm run sync:nba

# 方案 B：使用 balldontlie 官方开发者 API（自动按 5 次/分钟限流）
BALLDONTLIE_API_KEY=你的Key npm run sync:nba:bdl
```

同步完成后会生成：
- `src/data/generated/nba_all_players_index.json`：来自 `nba_api` 官方静态库的 **5,198 名历史与现役 NBA 球员完整名录**（已直接接入前端「阵容 → 官方全历史名录 5,198 人」检索页签）。
- `src/data/generated/nba_live_snapshot.json`：最新赛季 30 队实时战绩与活跃球员场均数据，由 [liveHydrator.ts](../src/data/liveHydrator.ts) 中的 `hydrateLeagueWithSnapshot()` 无损合并进游戏引擎（保留中文译名、CBA 合同条款与 Dynamic Duo）。

---

## 3. 合规与限流注意事项
- 使用 `nba_api` 同步 `stats.nba.com` 时须遵守 NBA.com Terms of Use，仅作本地开发/离线快照用途，切勿在浏览器前端发起高频并发轮询。
- 若本机代理出口 IP 触发 `stats.nba.com` Akamai 超时，脚本会自动提示并切换至备用源或保留本地已同步的 2026–27 基准数据集。
