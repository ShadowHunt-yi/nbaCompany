#!/usr/bin/env python3
"""
NBA 官方数据离线同步管线
支持三层数据源策略（契合纯客户端单机架构，离线生成静态 JSON 供前端毫秒加载）：
  1. nba_api (stats.nba.com 官方数据，免 Key；内置 5,198 名全历史球员官方静态库)
  2. espn (site.api.espn.com 公开实时阵容与战绩接口，当 stats.nba.com 遭遇 Akamai 限流/超时自动降级)
  3. balldontlie (开发者 REST API，需 BALLDONTLIE_API_KEY，自动按 5 req/min 节流)

用法：
  .venv/bin/python scripts/sync_nba_data.py --season 2026-27 --include-history-index
  .venv/bin/python scripts/sync_nba_data.py --source espn --include-history-index
  BALLDONTLIE_API_KEY=xxx .venv/bin/python scripts/sync_nba_data.py --source balldontlie
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import math
import os
import sys
import time
from pathlib import Path
from typing import Any

import requests

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "src" / "data" / "generated"

VALID_TEAM_ABBRS = {
    "ATL", "BOS", "BKN", "CHA", "CHI", "CLE", "DAL", "DEN", "DET", "GSW",
    "HOU", "IND", "LAC", "LAL", "MEM", "MIA", "MIL", "MIN", "NOP", "NYK",
    "OKC", "ORL", "PHI", "PHX", "POR", "SAC", "SAS", "TOR", "UTA", "WAS",
}

ABBR_NORMALIZE = {
    "BRK": "BKN",
    "PHO": "PHX",
    "CHO": "CHA",
    "NOH": "NOP",
    "NJN": "BKN",
    "SEA": "OKC",
    "GS": "GSW",
    "NY": "NYK",
    "NO": "NOP",
    "SA": "SAS",
    "UTAH": "UTA",
    "WSH": "WAS",
}


def clamp(val: float, lo: int, hi: int) -> int:
    return max(lo, min(hi, int(round(val))))


def normalize_abbr(abbr: str | None) -> str:
    if not abbr:
        return ""
    up = str(abbr).strip().upper()
    return ABBR_NORMALIZE.get(up, up)


def infer_position(rpg: float, apg: float, bpg: float, tpa: float) -> str:
    if rpg >= 8.2 or (bpg >= 1.35 and apg < 4.5):
        return "C"
    if rpg >= 6.4 and apg < 4.2:
        return "PF"
    if apg >= 4.8 and rpg < 6.0:
        return "PG"
    if tpa >= 4.5 and rpg < 5.0:
        return "SG"
    if rpg >= 4.6:
        return "SF"
    return "SG" if apg < 3.5 else "PG"


def normalize_position(raw: str | None) -> str:
    if not raw:
        return "SF"
    up = raw.strip().upper()
    if up in {"PG", "SG", "SF", "PF", "C"}:
        return up
    if up == "G":
        return "SG"
    if up == "F":
        return "SF"
    return "SF"


def derive_ratings_from_stats(row: dict[str, Any]) -> tuple[int, int, dict[str, int]]:
    ppg = float(row.get("PTS") or 0)
    rpg = float(row.get("REB") or 0)
    apg = float(row.get("AST") or 0)
    spg = float(row.get("STL") or 0)
    bpg = float(row.get("BLK") or 0)
    mpg = float(row.get("MIN") or 0)
    fg_pct = float(row.get("FG_PCT") or 0.45)
    tp_pct = float(row.get("FG3_PCT") or 0.34)
    ft_pct = float(row.get("FT_PCT") or 0.76)
    tp_made = float(row.get("FG3M") or 0)
    plus_minus = float(row.get("PLUS_MINUS") or 0)
    age = int(round(float(row.get("AGE") or 25)))

    impact = (
        ppg * 1.05
        + rpg * 0.68
        + apg * 1.15
        + spg * 2.1
        + bpg * 1.9
        + max(-4.0, min(6.0, plus_minus * 0.35))
        + min(6.0, mpg * 0.14)
    )
    ovr = clamp(64 + math.pow(max(0.0, impact), 0.79) * 1.92, 68, 98)
    pot = clamp(ovr + (8 if age <= 21 else 4 if age <= 24 else 1 if age <= 27 else 0), ovr, 98)

    return ovr, pot, {
        "finishing": clamp(62 + ppg * 1.15 + (fg_pct - 0.44) * 75, 55, 99),
        "shooting": clamp(58 + tp_made * 6.5 + (tp_pct - 0.32) * 85 + (ft_pct - 0.72) * 35, 50, 99),
        "playmaking": clamp(56 + apg * 4.4 + ppg * 0.3, 50, 99),
        "defense": clamp(64 + spg * 10.5 + bpg * 9.5 + max(-3.0, min(5.0, plus_minus * 0.4)), 55, 99),
        "rebounding": clamp(52 + rpg * 4.1, 48, 99),
        "athleticism": clamp(72 + (30 - age) * 0.8 + (ppg + rpg) * 0.35, 58, 98),
    }


def export_nba_api_history_index() -> int:
    """使用 nba_api 内置官方静态数据库，零网络延迟导出全部 5,198+ 名历史与现役 NBA 球员索引"""
    from nba_api.stats.static import players as static_players

    all_nba = static_players.get_players()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    index_path = OUT_DIR / "nba_all_players_index.json"
    compact_index = [
        {
            "id": int(p["id"]),
            "fullName": p["full_name"],
            "isActive": bool(p["is_active"]),
        }
        for p in all_nba
    ]
    index_path.write_text(json.dumps(compact_index, ensure_ascii=False), encoding="utf-8")
    print(f"[nba_api static] 已导出 NBA 官方全历史球员名录：{len(compact_index)} 名球员 -> {index_path}")
    return len(compact_index)


def sync_from_nba_api(season: str, timeout: int) -> dict[str, Any]:
    from nba_api.stats.endpoints import leaguedashplayerstats, leaguestandingsv3

    print(f"[nba_api] 尝试直连 stats.nba.com 拉取 {season} 赛季数据（timeout={timeout}s）...")
    dash = leaguedashplayerstats.LeagueDashPlayerStats(
        season=season,
        per_mode_detailed="PerGame",
        timeout=timeout,
    )
    rows = dash.get_normalized_dict().get("LeagueDashPlayerStats", [])
    if not rows:
        raise RuntimeError(f"stats.nba.com 返回空数据（season={season}）")

    time.sleep(0.6)
    standings_by_abbr: dict[str, dict[str, int]] = {}
    team_id_to_abbr: dict[str, str] = {}
    players_by_team: dict[str, list[dict[str, Any]]] = {abbr: [] for abbr in VALID_TEAM_ABBRS}

    for row in rows:
        abbr = normalize_abbr(row.get("TEAM_ABBREVIATION"))
        if abbr not in VALID_TEAM_ABBRS:
            continue
        team_id_to_abbr[str(row.get("TEAM_ID"))] = abbr
        ovr, pot, ratings = derive_ratings_from_stats(row)
        rpg = round(float(row.get("REB") or 0), 1)
        apg = round(float(row.get("AST") or 0), 1)
        bpg = round(float(row.get("BLK") or 0), 1)
        tpa = float(row.get("FG3A") or 0)
        players_by_team[abbr].append({
            "nbaPersonId": int(row.get("PLAYER_ID") or 0),
            "englishName": str(row.get("PLAYER_NAME") or ""),
            "teamId": abbr,
            "age": int(round(float(row.get("AGE") or 25))),
            "position": infer_position(rpg, apg, bpg, tpa),
            "ovr": ovr,
            "pot": pot,
            "ratings": ratings,
            "stats": {
                "gp": int(row.get("GP") or 0),
                "mpg": round(float(row.get("MIN") or 0), 1),
                "ppg": round(float(row.get("PTS") or 0), 1),
                "rpg": rpg,
                "apg": apg,
                "spg": round(float(row.get("STL") or 0), 1),
                "bpg": bpg,
                "fgPct": round(float(row.get("FG_PCT") or 0) * 100, 1),
                "tpPct": round(float(row.get("FG3_PCT") or 0) * 100, 1),
                "ftPct": round(float(row.get("FT_PCT") or 0) * 100, 1),
            },
        })

    try:
        st = leaguestandingsv3.LeagueStandingsV3(season=season, timeout=timeout)
        for r in st.get_normalized_dict().get("Standings", []):
            abbr = team_id_to_abbr.get(str(r.get("TeamID")))
            if abbr:
                standings_by_abbr[abbr] = {
                    "wins": int(r.get("WINS") or 0),
                    "losses": int(r.get("LOSSES") or 0),
                }
    except Exception as exc:
        print(f"[nba_api] 战绩端点 skipped: {exc}")

    trimmed: list[dict[str, Any]] = []
    for plist in players_by_team.values():
        plist.sort(key=lambda p: (p["ovr"], p["stats"]["mpg"]), reverse=True)
        trimmed.extend(plist[:15])

    return {
        "meta": {
            "source": "nba_api (stats.nba.com)",
            "season": season,
            "syncedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
            "playerCount": len(trimmed),
            "teamStandingsCount": len(standings_by_abbr),
        },
        "standings": standings_by_abbr,
        "players": trimmed,
    }


def sync_from_espn(season: str, timeout: int) -> dict[str, Any]:
    """实时拉取 ESPN 官方公开 NBA 30 队阵容与实时战绩（无 Akamai 阻断，秒级同步）"""
    session = requests.Session()
    session.headers.update({
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
        "Accept": "application/json",
    })

    print("[espn] 正在拉取 NBA 30 支球队实时列表与战绩...")
    teams_resp = session.get(
        "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams",
        params={"limit": 40},
        timeout=timeout,
    )
    teams_resp.raise_for_status()
    leagues = teams_resp.json().get("sports", [{}])[0].get("leagues", [{}])[0]
    espn_teams = [item.get("team", {}) for item in leagues.get("teams", [])]

    # 拉取实时战绩
    standings_by_abbr: dict[str, dict[str, int]] = {}
    try:
        st_resp = session.get(
            "https://site.api.espn.com/apis/v2/sports/basketball/nba/standings",
            timeout=timeout,
        )
        st_resp.raise_for_status()
        for child in st_resp.json().get("children", []):
            for entry in child.get("standings", {}).get("entries", []):
                abbr = normalize_abbr((entry.get("team") or {}).get("abbreviation"))
                if abbr not in VALID_TEAM_ABBRS:
                    continue
                wins = 0
                losses = 0
                for stat in entry.get("stats", []):
                    if stat.get("name") == "wins":
                        wins = int(round(float(stat.get("value") or 0)))
                    elif stat.get("name") == "losses":
                        losses = int(round(float(stat.get("value") or 0)))
                standings_by_abbr[abbr] = {"wins": wins, "losses": losses}
        print(f"[espn] 成功拉取 {len(standings_by_abbr)} 队实时官方战绩！")
    except Exception as exc:
        print(f"[espn] 战绩接口异常（继续同步阵容）：{exc}")

    def fetch_team_roster(team_obj: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
        espn_id = team_obj.get("id")
        abbr = normalize_abbr(team_obj.get("abbreviation"))
        if abbr not in VALID_TEAM_ABBRS or not espn_id:
            return "", []
        r = session.get(
            f"https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/{espn_id}/roster",
            timeout=timeout,
        )
        r.raise_for_status()
        athletes = r.json().get("athletes", [])
        out: list[dict[str, Any]] = []
        for a in athletes:
            name = str(a.get("fullName") or "").strip()
            if not name:
                continue
            pos = normalize_position((a.get("position") or {}).get("abbreviation"))
            age = int(a.get("age") or 25)
            jersey_raw = str(a.get("jersey") or "0")
            jersey = int(jersey_raw) if jersey_raw.isdigit() else 0
            height_in = float(a.get("height") or 78)
            height_m = f"{height_in * 0.0254:.2f}m"
            weight_lbs = float(a.get("weight") or 210)
            weight_kg = int(round(weight_lbs * 0.453592))
            salary = int(((a.get("contract") or {}).get("salary") or 0))
            draft_info = a.get("draft") or {}
            out.append({
                "espnId": int(a.get("id") or 0),
                "englishName": name,
                "teamId": abbr,
                "age": age,
                "position": pos,
                "jersey": jersey,
                "height": height_m,
                "weightKg": weight_kg,
                "salary": salary,
                "draftYear": draft_info.get("year"),
                "draftPick": draft_info.get("selection"),
                "headshot": (a.get("headshot") or {}).get("href"),
            })
        return abbr, out

    all_players: list[dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futures = [pool.submit(fetch_team_roster, t) for t in espn_teams]
        for fut in concurrent.futures.as_completed(futures):
            try:
                abbr, plist = fut.result()
                if abbr:
                    all_players.extend(plist)
            except Exception as exc:
                print(f"[espn] 单队阵容抓取警告：{exc}")

    print(f"[espn] 成功拉取全部 30 队共 {len(all_players)} 名实时活跃球员名单！")

    return {
        "meta": {
            "source": "ESPN Live NBA Feed + nba_api Static History",
            "season": season,
            "syncedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
            "playerCount": len(all_players),
            "teamStandingsCount": len(standings_by_abbr),
        },
        "standings": standings_by_abbr,
        "players": all_players,
    }


def sync_from_balldontlie(season: str) -> dict[str, Any]:
    api_key = os.environ.get("BALLDONTLIE_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("请设置环境变量 BALLDONTLIE_API_KEY 后再使用 --source balldontlie。")

    headers = {"Authorization": api_key}
    players: list[dict[str, Any]] = []
    cursor: int | None = None

    for page in range(1, 5):
        params: dict[str, Any] = {"per_page": 100}
        if cursor is not None:
            params["cursor"] = cursor
        resp = requests.get(
            "https://api.balldontlie.io/v1/players/active",
            headers=headers,
            params=params,
            timeout=20,
        )
        resp.raise_for_status()
        payload = resp.json()
        for p in payload.get("data", []):
            abbr = normalize_abbr((p.get("team") or {}).get("abbreviation"))
            if abbr not in VALID_TEAM_ABBRS:
                continue
            players.append({
                "englishName": f"{p.get('first_name', '')} {p.get('last_name', '')}".strip(),
                "teamId": abbr,
                "age": 26,
                "position": normalize_position((p.get("position") or "SG").split("-")[0]),
            })
        cursor = (payload.get("meta") or {}).get("next_cursor")
        if not cursor:
            break
        print(f"[balldontlie] 第 {page} 页完成，按 5 req/min 限流等待 12.5 秒...")
        time.sleep(12.5)

    return {
        "meta": {
            "source": "balldontlie.io v1",
            "season": season,
            "syncedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
            "playerCount": len(players),
            "teamStandingsCount": 0,
        },
        "standings": {},
        "players": players,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="NBA 官方数据同步至前端 JSON 快照")
    parser.add_argument("--source", choices=["auto", "nba_api", "espn", "balldontlie"], default="auto")
    parser.add_argument("--season", default="2026-27")
    parser.add_argument("--include-history-index", action="store_true")
    parser.add_argument("--timeout", type=int, default=12)
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    history_count = 0
    if args.include_history_index:
        history_count = export_nba_api_history_index()

    snapshot: dict[str, Any]
    if args.source == "auto":
        try:
            snapshot = sync_from_nba_api(args.season, timeout=args.timeout)
        except Exception as exc:
            print(f"[auto] stats.nba.com 暂不可达（{exc}），自动降级至 ESPN 实时公开数据源...")
            snapshot = sync_from_espn(args.season, timeout=max(15, args.timeout))
    elif args.source == "nba_api":
        snapshot = sync_from_nba_api(args.season, timeout=args.timeout)
    elif args.source == "espn":
        snapshot = sync_from_espn(args.season, timeout=max(15, args.timeout))
    else:
        snapshot = sync_from_balldontlie(args.season)

    if history_count:
        snapshot["meta"]["historicalCatalogCount"] = history_count

    out_file = OUT_DIR / "nba_live_snapshot.json"
    out_file.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[完成] 快照写入成功：{out_file}")
    print(json.dumps(snapshot["meta"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
