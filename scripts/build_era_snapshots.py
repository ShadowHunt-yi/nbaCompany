#!/usr/bin/env python3
"""
NBA 2K27 Dynasty GM — Reproducible Historical Era Data Pipeline
===============================================================

Data Sources (100% Open-Source / Public, Verifiable & Auditable):
1. FiveThirtyEight Historical NBA Player Advanced Metrics (CC-BY 4.0)
   URL: https://raw.githubusercontent.com/fivethirtyeight/nba-player-advanced-metrics/master/nba-data-historical.csv
   Coverage: 1976-77 through 2019-20 (regular season box & advanced metrics:
   G, Min, MPG, P/36, R/36, A/36, TS%, USG%, AST%, TRB%, STL%, BLK%,
   2P%, 3P%, FT%, 3PAr, FTAr, Raptor O, Raptor D, Raptor WAR).
2. Official NBA All-Time Player Index (`src/data/generated/nba_all_players_index.json`)
   Source: `nba_api` (`commonallplayers`, 5,198 official NBA personIds) for headshot resolution.
3. Local project canonical registries (`src/data/historicalPlayers.ts`, `src/data/initialLeague.ts`)
   Used strictly for canonical Chinese localization, NBA 75 status, and historical career-ceiling POT.

Outputs:
- `src/data/generated/eraSnapshots.json`
    7 classic eras (1984, 1991, 1996, 2002, 2010, 2015, 2018) with real NBA rosters,
    per-season calibrated 6-attribute 2K ratings, and real single-season stat baselines.
- `src/data/generated/starEraTimeline.json`
    Multi-year real season snapshots (1979-80 to 2018-19) for ~150 iconic stars,
    lazy-loaded on demand for the Cross-Era Comparison drawer and custom-year starts.
"""

from __future__ import annotations

import csv
import json
import math
import os
import re
import sys
import tempfile
import unicodedata
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
TMP_DIR = Path(tempfile.gettempdir())
CSV_CACHE = TMP_DIR / "538_nba_hist.csv"
CSV_URL = "https://raw.githubusercontent.com/fivethirtyeight/nba-player-advanced-metrics/master/nba-data-historical.csv"
BBGM_CACHE_DIR = TMP_DIR / "bbgm_rosters"
BBGM_BASE_URL = "https://raw.githubusercontent.com/alexnoob/BasketBall-GM-Rosters/master"
OUT_ERAS_DIR = ROOT / "src/data/generated/eras"
OUT_TIMELINE = ROOT / "src/data/generated/starEraTimeline.json"
OUT_DRAFTS = ROOT / "src/data/generated/historicalDraftClasses.json"
NBA_INDEX_PATH = ROOT / "src/data/generated/nba_all_players_index.json"
HIST_TS_PATH = ROOT / "src/data/historicalPlayers.ts"
INIT_TS_PATH = ROOT / "src/data/initialLeague.ts"

# 10 Official Preset Start Years (1984-2018 FiveThirtyEight CC-BY 4.0 + 2020/2023/2024 BBGM Open-Source NBA Stats!)
PRESET_START_YEARS = [1984, 1991, 1996, 2002, 2010, 2015, 2018, 2020, 2023, 2024]

CANONICAL_TEAMS = [
    "ATL", "BKN", "BOS", "CHA", "CHI", "CLE", "DAL", "DEN", "DET", "GSW",
    "HOU", "IND", "LAC", "LAL", "MEM", "MIA", "MIL", "MIN", "NOP", "NYK",
    "OKC", "ORL", "PHI", "PHX", "POR", "SAC", "SAS", "TOR", "UTA", "WAS",
]

# Historical Basketball-Reference / FiveThirtyEight team code -> Canonical 30-team ID
TEAM_CODE_MAP = {
    "SEA": "OKC",
    "NJN": "BKN",
    "BRK": "BKN",
    "VAN": "MEM",
    "WSB": "WAS",
    "KCK": "SAC",
    "SDC": "LAC",
    "CHH": "CHA",
    "CHO": "CHA",
    "NOH": "NOP",
    "NOK": "NOP",
    "PHO": "PHX",
}

# Normalize FiveThirtyEight names to match canonical English names in our repo & NBA CDN index
NAME_CANONICAL_MAP = {
    "Anfernee Hardaway": "Penny Hardaway",
    "Amare Stoudemire": "Amar'e Stoudemire",
    "J.R. Smith": "JR Smith",
    "P.J. Tucker": "PJ Tucker",
    "J.J. Redick": "JJ Redick",
    "O.J. Mayo": "OJ Mayo",
    "C.J. McCollum": "CJ McCollum",
    "T.J. Warren": "TJ Warren",
    "O.G. Anunoby": "OG Anunoby",
    "B.J. Armstrong": "BJ Armstrong",
    "A.C. Green": "AC Green",
    "World B. Free": "World B. Free",
    "Nene Hilario": "Nene",
    "Ron Artest": "Metta World Peace",
    "Peja Stojakovic": "Peja Stojakovic",
    "Predrag Stojakovic": "Peja Stojakovic",
    "Hedo Turkoglu": "Hedo Turkoglu",
    "Manu Ginobili": "Manu Ginobili",
    "Dennis Schroder": "Dennis Schroder",
    "Goran Dragic": "Goran Dragic",
    "Nikola Jokic": "Nikola Jokic",
    "Luka Doncic": "Luka Doncic",
    "Kristaps Porzingis": "Kristaps Porzingis",
    "Nikola Vucevic": "Nikola Vucevic",
    "Jonas Valanciunas": "Jonas Valanciunas",
    "Jusuf Nurkic": "Jusuf Nurkic",
    "Bojan Bogdanovic": "Bojan Bogdanovic",
    "Bogdan Bogdanovic": "Bogdan Bogdanovic",
    "Dario Saric": "Dario Saric",
    "Lou Williams": "Lou Williams",
    "Mo Williams": "Mo Williams",
    "Isiah Thomas": "Isiah Thomas",
    "Isaiah Thomas": "Isaiah Thomas",
    "DeAndre Ayton": "Deandre Ayton",
    "Nicolas Claxton": "Nic Claxton",
    "Mohamed Bamba": "Mo Bamba",
    "Kenyon Martin Jr.": "KJ Martin",
    "R.J. Barrett": "RJ Barrett",
    "Enes Freedom": "Enes Kanter",
    "Otto Porter Jr.": "Otto Porter",
    "Kelly Oubre Jr.": "Kelly Oubre",
    "Marvin Bagley III": "Marvin Bagley",
    "Robert Williams III": "Robert Williams",
    "Cameron Thomas": "Cam Thomas",
    "Cameron Johnson": "Cam Johnson",
    "Cameron Payne": "Cam Payne",
    "Cameron Reddish": "Cam Reddish",
    "Herbert Jones": "Herb Jones",
    "Sviatoslav Mykhailiuk": "Svi Mykhailiuk",
    "Guillermo Hernangomez": "Willy Hernangomez",
    "Juan Hernangomez": "Juancho Hernangomez",
}

# Lowercase/punctuation-normalized alias keys used for strict player deduplication across archives
PLAYER_DEDUP_ALIASES: dict[str, str] = {
    "nicolas claxton": "nic claxton",
    "mohamed bamba": "mo bamba",
    "kenyon martin jr": "kj martin",
    "enes freedom": "enes kanter",
    "anfernee hardaway": "penny hardaway",
    "ron artest": "metta world peace",
    "predrag stojakovic": "peja stojakovic",
    "nene hilario": "nene",
    "otto porter jr": "otto porter",
    "kelly oubre jr": "kelly oubre",
    "marvin bagley iii": "marvin bagley",
    "robert williams iii": "robert williams",
    "cameron thomas": "cam thomas",
    "cameron johnson": "cam johnson",
    "cameron payne": "cam payne",
    "cameron reddish": "cam reddish",
    "herbert jones": "herb jones",
    "sviatoslav mykhailiuk": "svi mykhailiuk",
    "guillermo hernangomez": "willy hernangomez",
    "juan hernangomez": "juancho hernangomez",
    "nahshon hyland": "bones hyland",
    "ishmael smith": "ish smith",
    "maurice williams": "mo williams",
    "louis williams": "lou williams",
    "marcus morris sr": "marcus morris",
    "xavier tillman sr": "xavier tillman",
    "kevin knox ii": "kevin knox",
    "lonnie walker iv": "lonnie walker",
    "trey murphy iii": "trey murphy",
    "dereck lively ii": "dereck lively",
    "jaime jaquez jr": "jaime jaquez",
    "gg jackson ii": "gg jackson",
    "jabari smith jr": "jabari smith",
    "danuel house jr": "danuel house",
    "troy brown jr": "troy brown",
    "kira lewis jr": "kira lewis",
    "brandon boston jr": "brandon boston",
    "harry giles iii": "harry giles",
    "vernon carey jr": "vernon carey",
    "alexandre sarr": "alex sarr",
    "carlton carrington": "bub carrington",
}

# Fix rare 1-season BRef positional quirks for recognizable icons so lineups stay natural
STAR_POS_OVERRIDES = {
    ("Giannis Antetokounmpo", 2015): "SF",
    ("Kobe Bryant", 1996): "SG",
    ("Dirk Nowitzki", 2003): "PF",
    ("Dirk Nowitzki", 2002): "PF",
    ("LeBron James", 2003): "SG",
    ("Tim Duncan", 2002): "PF",
    ("Tim Duncan", 2010): "PF",
    ("Magic Johnson", 1984): "PG",
    ("Luka Doncic", 2018): "PG",
    ("James Harden", 2018): "SG",
    ("Ben Simmons", 2018): "PG",
}

# Curated Chinese localization for famous era starters, All-Stars & key championship role players
CURATED_ZH_NAMES: dict[str, str] = {
    # 1980s
    "Shaquille O'Neal": "沙奎尔·奥尼尔",
    "Jermaine O'Neal": "杰梅因·奥尼尔",
    "Kareem Abdul-Jabbar": "卡里姆·阿卜杜尔-贾巴尔",
    "Amar'e Stoudemire": "阿玛雷·斯塔德迈尔",
    "De'Aaron Fox": "达龙·福克斯",
    "D'Angelo Russell": "丹吉洛·拉塞尔",
    "De'Andre Hunter": "德安德烈·亨特",
    "Byron Scott": "拜伦·斯科特",
    "Michael Cooper": "迈克尔·库珀",
    "Kurt Rambis": "科特·兰比斯",
    "Bob McAdoo": "鲍勃·麦卡杜",
    "Mitch Kupchak": "米奇·库普切克",
    "Dennis Johnson": "丹尼斯·约翰逊",
    "Danny Ainge": "丹尼·安吉",
    "Cedric Maxwell": "塞德里克·麦克斯韦",
    "Sidney Moncrief": "西德尼·蒙克利夫",
    "Terry Cummings": "特里·卡明斯",
    "Paul Pressey": "保罗·普雷西",
    "Ricky Pierce": "里基·皮尔斯",
    "Bernard King": "伯纳德·金",
    "Mark Aguirre": "马克·阿奎尔",
    "Rolando Blackman": "罗兰多·布莱克曼",
    "Derek Harper": "德里克·哈珀",
    "Sam Perkins": "萨姆·帕金斯",
    "Fat Lever": "法特·利弗",
    "Calvin Natt": "卡尔文·纳特",
    "Dan Issel": "丹·伊塞尔",
    "Kiki Vandeweghe": "奇奇·范德维奇",
    "Ralph Sampson": "拉尔夫·桑普森",
    "Rodney McCray": "罗德尼·麦克雷",
    "John Lucas": "约翰·卢卡斯",
    "Lewis Lloyd": "刘易斯·劳埃德",
    "Andrew Toney": "安德鲁·托尼",
    "Maurice Cheeks": "莫里斯·奇克斯",
    "Bobby Jones": "鲍比·琼斯",
    "Orlando Woolridge": "奥兰多·伍尔里奇",
    "Quintin Dailey": "昆汀·戴利",
    "Steve Johnson": "史蒂夫·约翰逊",
    "Dave Corzine": "戴夫·科尔津",
    "Bill Laimbeer": "比尔·兰比尔",
    "Vinnie Johnson": "维尼·约翰逊",
    "Kelly Tripucka": "凯利·特里普卡",
    "John Long": "约翰·朗",
    "Kent Benson": "肯特·本森",
    "Mark Eaton": "马克·伊顿",
    "Adrian Dantley": "阿德里安·丹特利",
    "Darrell Griffith": "达雷尔·格里菲斯",
    "Rickey Green": "里基·格林",
    "Jack Sikma": "杰克·西克马",
    "Tom Chambers": "汤姆·钱伯斯",
    "Gus Williams": "格斯·威廉姆斯",
    "Jeff Ruland": "杰夫·鲁兰德",
    "Cliff Robinson": "克里夫·罗宾逊",
    "Larry Nance": "拉里·南斯",
    "Walter Davis": "沃尔特·戴维斯",
    "Alvan Adams": "阿尔万·亚当斯",
    "Maurice Lucas": "莫里斯·卢卡斯",
    "Buck Williams": "巴克·威廉姆斯",
    "Micheal Ray Richardson": "迈克尔·雷·理查德森",
    "Otis Birdsong": "奥蒂斯·伯德桑",
    "Darryl Dawkins": "达里尔·道金斯",
    "Albert King": "阿尔伯特·金",
    "Purvis Short": "珀维斯·肖特",
    "Sleepy Floyd": "斯利皮·弗洛伊德",
    "Larry Smith": "拉里·史密斯",
    "World B. Free": "沃尔德·B·弗里",
    "Roy Hinson": "罗伊·辛森",
    "John Bagley": "约翰·巴格利",
    "Doc Rivers": "道格·里弗斯",
    "Tree Rollins": "特里·罗林斯",
    "Kevin Willis": "凯文·威利斯",
    "Eddie Johnson": "埃迪·约翰逊",
    "Reggie Theus": "雷吉·西厄斯",
    "Mike Woodson": "迈克·伍德森",
    "Otis Thorpe": "奥蒂斯·索普",
    "Herb Williams": "赫伯·威廉姆斯",
    "Clark Kellogg": "克拉克·凯洛格",
    "Vern Fleming": "弗恩·弗莱明",
    "Mychel Thompson": "迈克尔·汤普森",
    "Mychal Thompson": "迈克尔·汤普森",
    "Jim Paxson": "吉姆·帕克森",
    "Kermit Washington": "科米特·华盛顿",
    "Norm Nixon": "诺姆·尼克松",
    "Marques Johnson": "马奎斯·约翰逊",
    "Derek Smith": "德里克·史密斯",
    "Bill Walton": "比尔·沃顿",
    "Artis Gilmore": "阿蒂斯·吉尔摩",
    "Mike Mitchell": "迈克·米切尔",
    "Johnny Moore": "约翰尼·摩尔",
    "Alvin Robertson": "阿尔文·罗伯逊",
    "Terry Porter": "特里·波特",
    # 1990s
    "Horace Grant": "霍勒斯·格兰特",
    "BJ Armstrong": "BJ·阿姆斯特朗",
    "John Paxson": "约翰·帕克森",
    "Bill Cartwright": "比尔·卡特赖特",
    "Stacey King": "斯泰西·金",
    "Scott Williams": "斯科特·威廉姆斯",
    "Toni Kukoc": "托尼·库科奇",
    "Ron Harper": "罗恩·哈珀",
    "Steve Kerr": "史蒂夫·科尔",
    "Luc Longley": "卢克·朗利",
    "Jud Buechler": "贾德·布奇勒",
    "Randy Brown": "兰迪·布朗",
    "Kevin Johnson": "凯文·约翰逊",
    "Dan Majerle": "丹·马尔利",
    "Jeff Hornacek": "杰夫·霍纳塞克",
    "Tim Hardaway": "蒂姆·哈达威",
    "Mitch Richmond": "米奇·里奇蒙德",
    "Chris Mullin": "克里斯·穆林",
    "Sarunas Marciulionis": "萨鲁纳斯·马修利奥尼斯",
    "Billy Owens": "比利·欧文斯",
    "Detlef Schrempf": "德特雷夫·施拉姆夫",
    "Shawn Kemp": "肖恩·坎普",
    "Ricky Pierce": "里基·皮尔斯",
    "Nate McMillan": "内特·麦克米兰",
    "Eddie Johnson": "埃迪·约翰逊",
    "Hersey Hawkins": "赫西·霍金斯",
    "Sam Perkins": "萨姆·帕金斯",
    "Latrell Sprewell": "拉特雷尔·斯普雷维尔",
    "Joe Dumars": "乔·杜马斯",
    "John Salley": "约翰·萨利",
    "Mark Price": "马克·普莱斯",
    "Brad Daugherty": "布拉德·多尔蒂",
    "Craig Ehlo": "克雷格·埃洛",
    "Terrell Brandon": "特雷尔·布兰登",
    "John Starks": "约翰·斯塔克斯",
    "Charles Oakley": "查尔斯·奥克利",
    "Anthony Mason": "安东尼·梅森",
    "Allan Houston": "阿兰·休斯顿",
    "Larry Johnson": "拉里·约翰逊",
    "Chris Childs": "克里斯·柴尔兹",
    "Kenny Smith": "肯尼·史密斯",
    "Vernon Maxwell": "弗农·麦克斯韦",
    "Mario Elie": "马里奥·埃利",
    "Robert Horry": "罗伯特·霍里",
    "Sam Cassell": "萨姆·卡塞尔",
    "Rik Smits": "里克·施密茨",
    "Mark Jackson": "马克·杰克逊",
    "Dale Davis": "戴尔·戴维斯",
    "Antonio Davis": "安东尼奥·戴维斯",
    "Derrick McKey": "德里克·麦基",
    "Glen Rice": "格伦·莱斯",
    "Steve Smith": "史蒂夫·史密斯",
    "Rony Seikaly": "罗尼·塞卡利",
    "Grant Long": "格兰特·朗",
    "Brian Shaw": "布莱恩·肖",
    "Nick Anderson": "尼克·安德森",
    "Dennis Scott": "丹尼斯·斯科特",
    "Scott Skiles": "斯科特·斯凯尔斯",
    "Penny Hardaway": "便士·哈达威",
    "Dell Curry": "戴尔·库里",
    "Muggsy Bogues": "马格西·博格斯",
    "Kendall Gill": "肯德尔·吉尔",
    "Anthony Peeler": "安东尼·皮勒",
    "Eddie Jones": "埃迪·琼斯",
    "Nick Van Exel": "尼克·范埃克塞尔",
    "Elden Campbell": "埃尔登·坎贝尔",
    "Cedric Ceballos": "塞德里克·塞巴洛斯",
    "Vlade Divac": "弗拉德·迪瓦茨",
    "Derek Fisher": "德里克·费舍尔",
    "Rick Fox": "里克·福克斯",
    "AC Green": "AC·格林",
    "Samaki Walker": "萨马基·沃克",
    "Sean Elliott": "肖恩·埃利奥特",
    "Avery Johnson": "艾弗里·约翰逊",
    "Vinny Del Negro": "维尼·德尔内格罗",
    "Will Perdue": "威尔·珀杜",
    "Drazen Petrovic": "德拉岑·彼得罗维奇",
    "Derrick Coleman": "德里克·科尔曼",
    "Kenny Anderson": "肯尼·安德森",
    "Sam Bowie": "萨姆·鲍维",
    "Chris Morris": "克里斯·莫里斯",
    "Kerry Kittles": "克里·基特尔斯",
    "Keith Van Horn": "基斯·范霍恩",
    "Stephon Marbury": "斯蒂芬·马布里",
    "Tom Gugliotta": "汤姆·古格里奥塔",
    "Christian Laettner": "克里斯蒂安·莱特纳",
    "Isaiah Rider": "以赛亚·莱德尔",
    "Vin Baker": "文·贝克",
    "Glenn Robinson": "格伦·罗宾逊",
    "Sherman Douglas": "谢尔曼·道格拉斯",
    "Dana Barros": "达纳·巴罗斯",
    "Reggie Lewis": "雷吉·刘易斯",
    "Dee Brown": "迪·布朗",
    "Antoine Walker": "安托万·沃克",
    "Dino Radja": "迪诺·拉贾",
    "Danny Manning": "丹尼·曼宁",
    "Ron Harper": "罗恩·哈珀",
    "Loy Vaught": "洛伊·沃特",
    "Charles Smith": "查尔斯·史密斯",
    "Ken Norman": "肯·诺曼",
    "Juwan Howard": "朱万·霍华德",
    "Rod Strickland": "罗德·斯特里克兰",
    "Gheorghe Muresan": "乔治·穆雷桑",
    "Calbert Cheaney": "卡尔伯特·钱尼",
    "Mookie Blaylock": "穆奇·布莱洛克",
    "Steve Smith": "史蒂夫·史密斯",
    "Christian Laettner": "克里斯蒂安·莱特纳",
    "Damon Stoudamire": "达蒙·斯塔德迈尔",
    "Marcus Camby": "马库斯·坎比",
    "Shareef Abdur-Rahim": "谢里夫·阿卜杜尔-拉希姆",
    "Bryant Reeves": "布莱恩特·里夫斯",
    "Jerry Stackhouse": "杰里·斯塔克豪斯",
    "Clarence Weatherspoon": "克拉伦斯·威瑟斯庞",
    "Derrick Coleman": "德里克·科尔曼",
    "Jamal Mashburn": "贾马尔·马什本",
    "Jim Jackson": "吉姆·杰克逊",
    "Michael Finley": "迈克尔·芬利",
    "Clifford Robinson": "克里福德·罗宾逊",
    "Arvydas Sabonis": "阿维达斯·萨博尼斯",
    "Rasheed Wallace": "拉希德·华莱士",
    "Isaiah Rider": "以赛亚·莱德尔",
    "Jermaine O'Neal": "杰梅因·奥尼尔",
    "Brian Grant": "布莱恩·格兰特",
    "Bryon Russell": "拜伦·拉塞尔",
    "Greg Ostertag": "格雷格·奥斯特塔格",
    "Howard Eisley": "霍华德·埃斯利",
    "Antoine Carr": "安托万·卡尔",
    "Mahmoud Abdul-Rauf": "马哈茂德·阿卜杜尔-拉乌夫",
    "LaPhonso Ellis": "拉方索·埃利斯",
    "Antonio McDyess": "安东尼奥·麦克戴斯",
    "Dale Ellis": "戴尔·埃利斯",
    "Rex Chapman": "雷克斯·查普曼",
    "Wesley Person": "韦斯利·珀森",
    # 2000s
    "Peja Stojakovic": "佩贾·斯托亚科维奇",
    "Mike Bibby": "迈克·毕比",
    "Doug Christie": "道格·克里斯蒂",
    "Bobby Jackson": "鲍比·杰克逊",
    "Hedo Turkoglu": "希度·特科格鲁",
    "Brad Miller": "布拉德·米勒",
    "Chauncey Billups": "昌西·比卢普斯",
    "Richard Hamilton": "理查德·汉密尔顿",
    "Tayshaun Prince": "泰肖恩·普林斯",
    "Ben Wallace": "本·华莱士",
    "Mehmet Okur": "梅米特·奥库",
    "Corliss Williamson": "科利斯·威廉姆森",
    "Amar'e Stoudemire": "阿玛雷·斯塔德迈尔",
    "Shawn Marion": "肖恩·马里昂",
    "Joe Johnson": "乔·约翰逊",
    "Quentin Richardson": "昆汀·理查德森",
    "Leandro Barbosa": "莱昂德罗·巴博萨",
    "Boris Diaw": "鲍里斯·迪奥",
    "Raja Bell": "拉贾·贝尔",
    "Baron Davis": "拜伦·戴维斯",
    "Andrei Kirilenko": "安德烈·基里连科",
    "Carlos Boozer": "卡洛斯·布泽尔",
    "Deron Williams": "德隆·威廉姆斯",
    "Matt Harpring": "马特·哈普林",
    "Bruce Bowen": "布鲁斯·鲍文",
    "Stephen Jackson": "斯蒂芬·杰克逊",
    "Malik Rose": "马利克·罗斯",
    "Steve Francis": "史蒂夫·弗朗西斯",
    "Cuttino Mobley": "卡蒂诺·莫布里",
    "James Posey": "詹姆斯·波西",
    "Eddie Griffin": "埃迪·格里芬",
    "Elton Brand": "埃尔顿·布兰德",
    "Corey Maggette": "科里·马盖蒂",
    "Lamar Odom": "拉马尔·奥多姆",
    "Andre Miller": "安德烈·米勒",
    "Gilbert Arenas": "吉尔伯特·阿里纳斯",
    "Antawn Jamison": "安托万·贾米森",
    "Caron Butler": "卡隆·巴特勒",
    "Brendan Haywood": "布伦丹·海伍德",
    "Larry Hughes": "拉里·休斯",
    "Kwame Brown": "夸梅·布朗",
    "Jason Richardson": "杰森·理查德森",
    "Troy Murphy": "特洛伊·墨菲",
    "Mike Dunleavy": "迈克·邓利维",
    "Kenyon Martin": "肯扬·马丁",
    "Richard Jefferson": "理查德·杰弗森",
    "Kerry Kittles": "克里·基特尔斯",
    "Jason Collins": "杰森·科林斯",
    "Lucious Harris": "卢修斯·哈里斯",
    "Metta World Peace": "慈世平",
    "Al Harrington": "艾尔·哈灵顿",
    "Jamaal Tinsley": "贾马尔·廷斯利",
    "Jeff Foster": "杰夫·福斯特",
    "Michael Redd": "迈克尔·里德",
    "Desmond Mason": "德斯蒙德·梅森",
    "Toni Kukoc": "托尼·库科奇",
    "Tim Thomas": "蒂姆·托马斯",
    "Tyson Chandler": "泰森·钱德勒",
    "Eddy Curry": "埃迪·库里",
    "Jalen Rose": "杰伦·罗斯",
    "Donyell Marshall": "唐耶尔·马歇尔",
    "Jamal Crawford": "贾马尔·克劳福德",
    "Kirk Hinrich": "柯克·辛里奇",
    "Ben Gordon": "本·戈登",
    "Luol Deng": "罗尔·邓",
    "Joakim Noah": "乔金·诺阿",
    "Taj Gibson": "泰·吉布森",
    "Zydrunas Ilgauskas": "扎伊德鲁纳斯·伊尔戈斯卡斯",
    "Ricky Davis": "里基·戴维斯",
    "Darius Miles": "达柳斯·迈尔斯",
    "Wally Szczerbiak": "沃利·斯泽比亚克",
    "Troy Hudson": "特洛伊·哈德森",
    "Rasho Nesterovic": "拉肖·内斯特罗维奇",
    "Joe Smith": "乔·史密斯",
    "Shane Battier": "肖恩·巴蒂尔",
    "Jason Williams": "贾森·威廉姆斯",
    "Mike Miller": "迈克·米勒",
    "Stromile Swift": "斯特罗迈尔·斯威夫特",
    "Lorenzen Wright": "洛伦岑·赖特",
    "Wesley Person": "韦斯利·珀森",
    "Rashard Lewis": "拉沙德·刘易斯",
    "Vladimir Radmanovic": "弗拉迪米尔·拉德马诺维奇",
    "Brent Barry": "布伦特·巴里",
    "Predrag Drobnjak": "佩贾·德罗布尼亚克",
    "Nene": "内内",
    "Marcus Camby": "马库斯·坎比",
    "Andre Iguodala": "安德烈·伊戈达拉",
    "Kyle Korver": "凯尔·科沃尔",
    "Samuel Dalembert": "塞缪尔·戴勒姆波特",
    "Eric Snow": "埃里克·斯诺",
    "Aaron McKie": "阿隆·麦基",
    "Keith Van Horn": "基斯·范霍恩",
    "Kurt Thomas": "科特·托马斯",
    "Howard Eisley": "霍华德·埃斯利",
    "Shandon Anderson": "尚登·安德森",
    "Nick Van Exel": "尼克·范埃克塞尔",
    "Raef LaFrentz": "拉夫·拉弗伦茨",
    "Shawn Bradley": "肖恩·布拉德利",
    "Eduardo Najera": "爱德华多·纳胡拉",
    "Walt Williams": "沃尔特·威廉姆斯",
    "David Wesley": "大卫·韦斯利",
    "P.J. Brown": "PJ·布朗",
    "Jamaal Magloire": "贾马尔·马格洛伊尔",
    "Elden Campbell": "埃尔登·坎贝尔",
    "Bonzi Wells": "邦奇·威尔斯",
    "Ruben Patterson": "鲁本·帕特森",
    "Derek Anderson": "德里克·安德森",
    "Dale Davis": "戴尔·戴维斯",
    "Zach Randolph": "扎克·兰多夫",
    "Drew Gooden": "德鲁·古登",
    "Pat Garrity": "帕特·加里蒂",
    "Darrell Armstrong": "达雷尔·阿姆斯特朗",
    "Gordan Giricek": "戈登·吉里塞克",
    "Morris Peterson": "莫里斯·皮特森",
    "Alvin Williams": "阿尔文·威廉姆斯",
    "Antonio Davis": "安东尼奥·戴维斯",
    "Jerome Williams": "杰罗姆·威廉姆斯",
    "Jason Terry": "杰森·特里",
    "Glenn Robinson": "格伦·罗宾逊",
    "Theo Ratliff": "西奥·拉特利夫",
    "Nazr Mohammed": "纳兹尔·穆罕默德",
    "Chris Bosh": "克里斯·波什",
    # 2010s
    "Rajon Rondo": "拉简·朗多",
    "Kendrick Perkins": "肯德里克·帕金斯",
    "Glen Davis": "格伦·戴维斯",
    "Andrew Bynum": "安德鲁·拜纳姆",
    "Pau Gasol": "保罗·加索尔",
    "Marc Gasol": "马克·加索尔",
    "Mike Conley": "迈克·康利",
    "Tony Allen": "托尼·阿伦",
    "Rudy Gay": "鲁迪·盖伊",
    "Serge Ibaka": "塞尔吉·伊巴卡",
    "Thabo Sefolosha": "萨博·塞福洛沙",
    "Jeff Green": "杰夫·格林",
    "Nick Collison": "尼克·科里森",
    "Mario Chalmers": "马里奥·查尔默斯",
    "Udonis Haslem": "乌杜尼斯·哈斯勒姆",
    "Joel Anthony": "乔尔·安东尼",
    "Chris Andersen": "克里斯·安德森",
    "Norris Cole": "诺里斯·科尔",
    "Derrick Rose": "德里克·罗斯",
    "LaMarcus Aldridge": "拉马库斯·阿尔德里奇",
    "Brandon Roy": "布兰登·罗伊",
    "Nicolas Batum": "尼古拉斯·巴图姆",
    "Wesley Matthews": "韦斯利·马修斯",
    "Gerald Wallace": "杰拉德·华莱士",
    "Blake Griffin": "布雷克·格里芬",
    "DeAndre Jordan": "德安德烈·乔丹",
    "Eric Gordon": "埃里克·戈登",
    "JJ Redick": "JJ·雷迪克",
    "Monta Ellis": "蒙塔·埃利斯",
    "David Lee": "大卫·李",
    "Dorell Wright": "多雷尔·赖特",
    "Andrew Bogut": "安德鲁·博古特",
    "Harrison Barnes": "哈里森·巴恩斯",
    "Shaun Livingston": "肖恩·利文斯顿",
    "Festus Ezeli": "费斯图斯·艾泽利",
    "Marreese Speights": "马利斯·斯贝茨",
    "JR Smith": "JR·史密斯",
    "Tristan Thompson": "特里斯坦·汤普森",
    "Iman Shumpert": "伊曼·香珀特",
    "Matthew Dellavedova": "马修·德拉维多瓦",
    "Timofey Mozgov": "季莫费·莫兹戈夫",
    "Channing Frye": "钱宁·弗莱",
    "Mo Williams": "莫·威廉姆斯",
    "Kevin Love": "凯文·乐福",
    "DeMar DeRozan": "德马尔·德罗赞",
    "Kyle Lowry": "凯尔·洛瑞",
    "Jonas Valanciunas": "约纳斯·瓦兰丘纳斯",
    "DeMarre Carroll": "德马雷·卡罗尔",
    "Patrick Patterson": "帕特里克·帕特森",
    "Terrence Ross": "特伦斯·罗斯",
    "Cory Joseph": "科里·约瑟夫",
    "Bismack Biyombo": "俾斯麦·比永博",
    "Al Horford": "艾尔·霍福德",
    "Paul Millsap": "保罗·米尔萨普",
    "Jeff Teague": "杰夫·蒂格",
    "Kent Bazemore": "肯特·贝兹莫尔",
    "Dennis Schroder": "丹尼斯·施罗德",
    "Gordon Hayward": "戈登·海沃德",
    "Derrick Favors": "德里克·费沃斯",
    "Rudy Gobert": "鲁迪·戈贝尔",
    "Rodney Hood": "罗德尼·胡德",
    "Joe Ingles": "乔·英格尔斯",
    "George Hill": "乔治·希尔",
    "Kemba Walker": "肯巴·沃克",
    "Marvin Williams": "马文·威廉姆斯",
    "Cody Zeller": "科迪·泽勒",
    "Jeremy Lin": "林书豪",
    "John Wall": "约翰·沃尔",
    "Bradley Beal": "布拉德利·比尔",
    "Marcin Gortat": "马辛·戈塔特",
    "Otto Porter": "奥托·波特",
    "Markieff Morris": "马基夫·莫里斯",
    "Marcus Morris": "马库斯·莫里斯",
    "Danny Green": "丹尼·格林",
    "Patty Mills": "帕蒂·米尔斯",
    "David West": "大卫·韦斯特",
    "Kyle Anderson": "李凯尔",
    "Steven Adams": "史蒂文·亚当斯",
    "Enes Kanter": "埃内斯·坎特",
    "Dion Waiters": "迪昂·韦特斯",
    "Andre Roberson": "安德烈·罗伯森",
    "Anthony Morrow": "安东尼·莫罗",
    "Trevor Ariza": "特雷沃·阿里扎",
    "Clint Capela": "克林特·卡佩拉",
    "Patrick Beverley": "帕特里克·贝弗利",
    "PJ Tucker": "PJ·塔克",
    "Danilo Gallinari": "达尼罗·加里纳利",
    "Kenneth Faried": "肯尼斯·法里德",
    "Will Barton": "威尔·巴顿",
    "Gary Harris": "加里·哈里斯",
    "Emmanuel Mudiay": "伊曼纽尔·穆迪埃",
    "Jusuf Nurkic": "优素福·努尔基奇",
    "Isaiah Thomas": "以赛亚·托马斯",
    "Avery Bradley": "艾弗里·布拉德利",
    "Jae Crowder": "杰·克劳德",
    "Marcus Smart": "马库斯·斯马特",
    "Evan Turner": "埃文·特纳",
    "Kelly Olynyk": "凯利·奥利尼克",
    "Amir Johnson": "阿米尔·约翰逊",
    "Jared Sullinger": "贾里德·萨林杰",
    "Hassan Whiteside": "哈桑·怀特塞德",
    "Goran Dragic": "戈兰·德拉季奇",
    "Justise Winslow": "贾斯蒂斯·温斯洛",
    "Josh Richardson": "约什·理查德森",
    "DeMarcus Cousins": "德马库斯·考辛斯",
    "Darren Collison": "达伦·科里森",
    "Omri Casspi": "欧米·卡斯比",
    "Willie Cauley-Stein": "威利·考利-斯坦",
    "Andre Drummond": "安德烈·德拉蒙德",
    "Reggie Jackson": "雷吉·杰克逊",
    "Tobias Harris": "托拜厄斯·哈里斯",
    "Kentavious Caldwell-Pope": "肯塔维奥斯·考德威尔-波普",
    "Aron Baynes": "阿隆·贝恩斯",
    "Stanley Johnson": "斯坦利·约翰逊",
    "Victor Oladipo": "维克多·奥拉迪波",
    "Nikola Vucevic": "尼古拉·武切维奇",
    "Evan Fournier": "埃文·富尼耶",
    "Aaron Gordon": "阿隆·戈登",
    "Elfrid Payton": "埃尔弗里德·佩顿",
    "CJ McCollum": "CJ·麦科勒姆",
    "Al-Farouq Aminu": "艾尔-法鲁克·阿米努",
    "Mason Plumlee": "梅森·普拉姆利",
    "Allen Crabbe": "阿伦·克拉布",
    "Maurice Harkless": "莫里斯·哈克莱斯",
    "Ed Davis": "埃德·戴维斯",
    "Khris Middleton": "克里斯·米德尔顿",
    "Jabari Parker": "贾巴里·帕克",
    "Greg Monroe": "格雷格·门罗",
    "Michael Carter-Williams": "迈克尔·卡特-威廉姆斯",
    "John Henson": "约翰·亨森",
    "OJ Mayo": "OJ·梅奥",
    "Brook Lopez": "布鲁克·洛佩斯",
    "Robin Lopez": "罗宾·洛佩斯",
    "Eric Bledsoe": "埃里克·布莱索",
    "Malcolm Brogdon": "马尔科姆·布罗格登",
    "Thaddeus Young": "赛迪斯·杨",
    "Bojan Bogdanovic": "博扬·博格达诺维奇",
    "Bogdan Bogdanovic": "博格丹·博格达诺维奇",
    "Kristaps Porzingis": "克里斯塔普斯·波尔津吉斯",
    "Arron Afflalo": "阿隆·阿弗拉罗",
    "Jose Calderon": "何塞·卡尔德隆",
    "Langston Galloway": "兰斯顿·加洛韦",
    "Lance Thomas": "兰斯·托马斯",
    "Derrick Williams": "德里克·威廉姆斯",
    "Ricky Rubio": "里基·卢比奥",
    "Andrew Wiggins": "安德鲁·威金斯",
    "Zach LaVine": "扎克·拉文",
    "Gorgui Dieng": "戈尔吉·吉昂",
    "Shabazz Muhammad": "沙巴兹·穆罕默德",
    "Brandon Knight": "布兰登·奈特",
    "Mirza Teletovic": "米尔扎·泰莱托维奇",
    "Alex Len": "亚历克斯·莱恩",
    "Tyson Chandler": "泰森·钱德勒",
    "TJ Warren": "TJ·沃伦",
    "Jrue Holiday": "朱·霍勒迪",
    "Ryan Anderson": "莱恩·安德森",
    "Tyreke Evans": "泰瑞克·埃文斯",
    "Omer Asik": "欧米尔·阿西克",
    "Dante Cunningham": "丹特·坎宁安",
    "Jordan Clarkson": "乔丹·克拉克森",
    "D'Angelo Russell": "丹吉洛·拉塞尔",
    "Julius Randle": "朱利叶斯·兰德尔",
    "Lou Williams": "路·威廉姆斯",
    "Larry Nance Jr.": "小拉里·南斯",
    "Roy Hibbert": "罗伊·希伯特",
    "Brandon Bass": "布兰登·巴斯",
    "Nick Young": "尼克·杨",
    "Monta Ellis": "蒙塔·埃利斯",
    "Ian Mahinmi": "伊恩·马辛米",
    "CJ Miles": "CJ·迈尔斯",
    "Myles Turner": "迈尔斯·特纳",
    "Rodney Stuckey": "罗德尼·斯塔基",
    "Jordan Hill": "乔丹·希尔",
    "Wesley Matthews": "韦斯利·马修斯",
    "Chandler Parsons": "钱德勒·帕森斯",
    "Zaza Pachulia": "扎扎·帕楚里亚",
    "Raymond Felton": "雷蒙德·费尔顿",
    "JJ Barea": "JJ·巴里亚",
    "Devin Harris": "德文·哈里斯",
    "Dwight Powell": "德怀特·鲍威尔",
    "Ben Simmons": "本·西蒙斯",
    "Robert Covington": "罗伯特·考文顿",
    "Nerlens Noel": "诺伦斯·诺埃尔",
    "Jahlil Okafor": "贾利尔·奥卡福",
    "Ish Smith": "伊斯·史密斯",
    "Jerami Grant": "杰拉米·格兰特",
    "TJ McConnell": "TJ·麦康奈尔",
    "Pascal Siakam": "帕斯卡尔·西亚卡姆",
    "Fred VanVleet": "弗雷德·范弗里特",
    "OG Anunoby": "OG·阿努诺比",
    "Norman Powell": "诺曼·鲍威尔",
    "Montrezl Harrell": "蒙特雷兹·哈雷尔",
    "Shai Gilgeous-Alexander": "谢伊·吉尔杰斯-亚历山大",
    "Landry Shamet": "兰德里·沙梅特",
    "Ivica Zubac": "伊维察·祖巴茨",
    "Jayson Tatum": "杰森·塔图姆",
    "Jaylen Brown": "杰伦·布朗",
    "Terry Rozier": "特里·罗齐尔",
    "Donovan Mitchell": "多诺万·米切尔",
    "Devin Booker": "德文·布克",
    "Deandre Ayton": "德安德烈·艾顿",
    "Mikal Bridges": "米卡尔·布里奇斯",
    "Trae Young": "特雷·杨",
    "John Collins": "约翰·科林斯",
    "Kevin Huerter": "凯文·许尔特",
    "De'Aaron Fox": "达龙·福克斯",
    "Buddy Hield": "巴迪·希尔德",
    "Marvin Bagley": "马文·巴格利",
    "Marvin Bagley III": "马文·巴格利",
    "Jamal Murray": "贾马尔·穆雷",
    "Malik Beasley": "马利克·比斯利",
    "Monte Morris": "蒙特·莫里斯",
    "Bam Adebayo": "巴姆·阿德巴约",
    "Brandon Ingram": "布兰登·英格拉姆",
    "Lonzo Ball": "朗佐·鲍尔",
    "Kyle Kuzma": "凯尔·库兹马",
    "Josh Hart": "约什·哈特",
    "JaVale McGee": "贾维尔·麦基",
    "Kentavious Caldwell-Pope": "肯塔维奥斯·考德威尔-波普",
    "Lauri Markkanen": "劳里·马尔卡宁",
    "Wendell Carter Jr.": "温德尔·卡特",
    "Collin Sexton": "科林·塞克斯顿",
    "Jaren Jackson Jr.": "小贾伦·杰克逊",
    "Domantas Sabonis": "多曼塔斯·萨博尼斯",
    "Caris LeVert": "卡里斯·勒韦尔",
    "Spencer Dinwiddie": "斯宾塞·丁威迪",
    "Jarrett Allen": "贾勒特·阿伦",
    "Joe Harris": "乔·哈里斯",
    "Mitchell Robinson": "米切尔·罗宾逊",
    "Kevin Knox": "凯文·诺克斯",
    "Dennis Smith Jr.": "小丹尼斯·史密斯",
    "Tim Hardaway Jr.": "小蒂姆·哈达威",
    "Dorian Finney-Smith": "多里安·芬尼-史密斯",
    "Maxi Kleber": "马克西·克勒贝尔",
    "Jalen Brunson": "杰伦·布伦森",
    "Derrick White": "德里克·怀特",
    "Dejounte Murray": "德章泰·穆雷",
    "Bryn Forbes": "布林·福布斯",
    "Jakob Poeltl": "雅各布·珀尔特尔",
    "Rudy Gay": "鲁迪·盖伊",
    "Davis Bertans": "戴维斯·贝尔坦斯",
    "Derrick Jones Jr.": "小德里克·琼斯",
    "Kelly Oubre Jr.": "凯利·乌布雷",
    "Kelly Oubre": "凯利·乌布雷",
    "P.J. Tucker": "PJ·塔克",
    "C.J. Miles": "CJ·迈尔斯",
    "C.J. McCollum": "CJ·麦科勒姆",
    "J.J. Barea": "JJ·巴里亚",
    "J.J. Redick": "JJ·雷迪克",
    "J.R. Smith": "JR·史密斯",
    "T.J. McConnell": "TJ·麦康奈尔",
    "T.J. Warren": "TJ·沃伦",
    "O.J. Mayo": "OJ·梅奥",
    "O.G. Anunoby": "OG·阿努诺比",
}


def clamp(val: float, lo: float, hi: float) -> int:
    return int(round(max(lo, min(hi, val))))


def fnum(raw: Any, default: float = 0.0) -> float:
    if raw is None or raw == "" or raw == "NULL":
        return default
    try:
        v = float(raw)
        return default if math.isnan(v) else v
    except ValueError:
        return default


def normalize_name(raw: str) -> str:
    s = raw.strip()
    return NAME_CANONICAL_MAP.get(s, s)


def normalize_dedup_key(raw: str) -> str:
    """Case-insensitive, diacritic/punctuation-stripped, alias-resolved deduplication key."""
    nfd = unicodedata.normalize("NFD", raw.strip())
    ascii_s = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    ascii_s = (
        ascii_s.replace("đ", "d")
        .replace("Đ", "d")
        .replace("ł", "l")
        .replace("Ł", "l")
        .lower()
    )
    ascii_s = re.sub(r"['’`.]", "", ascii_s)
    ascii_s = re.sub(r"[-_]", " ", ascii_s)
    ascii_s = re.sub(r"\s+", " ", ascii_s).strip()
    return PLAYER_DEDUP_ALIASES.get(ascii_s, ascii_s)


def parse_existing_repo_metadata() -> tuple[dict[str, str], dict[str, int], dict[str, list[int]], set[str]]:
    """Extract canonical Chinese names, career peak POT, and scouting athletic priors from repo data."""
    zh_map: dict[str, str] = dict(CURATED_ZH_NAMES)
    peak_pot_map: dict[str, int] = {}
    legend_ratings_map: dict[str, list[int]] = {}
    iconic_names: set[str] = set()

    # 1. historicalPlayers.ts: handles both single-quoted and double-quoted names (e.g., "Shaquille O'Neal")
    hist_src = HIST_TS_PATH.read_text(encoding="utf-8")
    pattern_hist = re.compile(
        r"\[\s*'[^']+'\s*,\s*'([^']+)'\s*,\s*(?:'([^']+)'|\"([^\"]+)\")\s*,\s*'[^']+'\s*,\s*'[^']+'\s*,\s*'[^']+'\s*,\s*\[[^\]]*\]\s*,\s*'[A-Z]+'\s*,\s*(\d+)[^\[]*\[(\d+),\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\]"
    )
    for m in pattern_hist.finditer(hist_src):
        zh = m.group(1)
        eng = (m.group(2) or m.group(3)).replace("\\'", "'")
        peak = int(m.group(4))
        r6 = [int(m.group(i)) for i in range(5, 11)]
        zh_map[eng] = zh
        peak_pot_map[eng] = max(peak_pot_map.get(eng, 0), peak)
        legend_ratings_map[eng] = r6
        iconic_names.add(eng)

    # 2. initialLeague.ts: name: '中文名', englishName: 'English Name', ..., ovr: X, pot: Y
    init_src = INIT_TS_PATH.read_text(encoding="utf-8")
    pattern_init = re.compile(
        r"name:\s*'([^']+)'\s*,\s*englishName:\s*(?:'([^']+)'|\"([^\"]+)\")[^\n]*?ovr:\s*(\d+)\s*,\s*pot:\s*(\d+)"
    )
    for m in pattern_init.finditer(init_src):
        zh = m.group(1)
        eng = (m.group(2) or m.group(3)).replace("\\'", "'")
        ovr = int(m.group(4))
        pot = int(m.group(5))
        zh_map.setdefault(eng, zh)
        peak_pot_map[eng] = max(peak_pot_map.get(eng, 0), ovr, pot)
        if ovr >= 87 or pot >= 91:
            iconic_names.add(eng)

    # 3. Also load realBenchCatalog.ts if present for Chinese names (supports both JSON-object and tuple styles)
    bench_path = ROOT / "src/data/realBenchCatalog.ts"
    if bench_path.exists():
        b_src = bench_path.read_text(encoding="utf-8")
        for m in re.finditer(r'"name"\s*:\s*"([^"]+)"\s*,\s*"englishName"\s*:\s*"([^"]+)"', b_src):
            zh = m.group(1)
            eng = m.group(2)
            if eng:
                zh_map.setdefault(eng, zh)
        for m in re.finditer(r"\[\s*'([^']+)'\s*,\s*(?:'([^']+)'|\"([^\"]+)\")", b_src):
            zh = m.group(1)
            eng = (m.group(2) or m.group(3)).replace("\\'", "'")
            if eng and not eng.isupper():
                zh_map.setdefault(eng, zh)

    # Add iconic multi-era All-Stars & legends explicitly
    extra_iconic = [
        "Shaquille O'Neal", "Jermaine O'Neal", "Amar'e Stoudemire", "De'Aaron Fox", "D'Angelo Russell",
        "Penny Hardaway", "Grant Hill", "Vince Carter", "Tracy McGrady", "Yao Ming",
        "Chris Bosh", "Pau Gasol", "Marc Gasol", "Manu Ginobili", "Tony Parker",
        "Derrick Rose", "Blake Griffin", "DeMarcus Cousins", "LaMarcus Aldridge",
        "DeMar DeRozan", "Kyle Lowry", "John Wall", "Bradley Beal", "Kemba Walker",
        "Klay Thompson", "Draymond Green", "Andre Iguodala", "Kevin Love", "Rajon Rondo",
        "Ben Wallace", "Chauncey Billups", "Rasheed Wallace", "Richard Hamilton",
        "Peja Stojakovic", "Chris Webber", "Shawn Marion",
        "Gilbert Arenas", "Baron Davis", "Joe Johnson", "Andrei Kirilenko", "Deron Williams",
        "Carlos Boozer", "Shawn Kemp", "Tim Hardaway", "Mitch Richmond", "Chris Mullin",
        "Alonzo Mourning", "Dikembe Mutombo", "Bernard King", "Sidney Moncrief",
        "Alex English", "Adrian Dantley", "Mark Price", "Joe Dumars", "Bill Laimbeer",
        "Toni Kukoc", "Horace Grant", "Glen Rice", "Latrell Sprewell", "Stephon Marbury",
        "Rudy Gobert", "Khris Middleton", "Jrue Holiday", "Al Horford", "Paul Millsap",
        "Gordon Hayward", "Victor Oladipo", "Kristaps Porzingis", "Ben Simmons",
        "Pascal Siakam", "Devin Booker", "Donovan Mitchell", "Jayson Tatum", "Jaylen Brown",
        "Karl-Anthony Towns", "Joel Embiid", "Jimmy Butler", "Paul George", "Damian Lillard",
        "Kyrie Irving", "Anthony Davis", "Kawhi Leonard", "Russell Westbrook", "James Harden",
        "Kevin Durant", "Stephen Curry", "LeBron James", "Giannis Antetokounmpo", "Nikola Jokic",
        "Luka Doncic", "Trae Young", "Shai Gilgeous-Alexander", "Jamal Murray",
        "Bam Adebayo", "Domantas Sabonis", "Zach LaVine", "Brandon Ingram", "CJ McCollum",
        "Victor Wembanyama", "Anthony Edwards", "Tyrese Haliburton", "Jalen Brunson",
        "Ja Morant", "Zion Williamson", "LaMelo Ball", "Tyrese Maxey", "Paolo Banchero",
        "Chet Holmgren", "Jalen Williams", "Cade Cunningham", "Evan Mobley", "Scottie Barnes",
        "Franz Wagner", "Alperen Sengun", "Darius Garland", "Desmond Bane", "Mikal Bridges",
        "OG Anunoby", "Jaren Jackson Jr.", "Lauri Markkanen", "Dejounte Murray", "Derrick White",
    ]
    iconic_names.update(extra_iconic)
    return zh_map, peak_pot_map, legend_ratings_map, iconic_names


def ensure_bbgm_roster(yr_label: str) -> Path:
    BBGM_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    p = BBGM_CACHE_DIR / f"{yr_label}.json"
    if p.exists() and p.stat().st_size > 100_000:
        return p
    url = f"{BBGM_BASE_URL}/{yr_label}.NBA.Roster.json"
    print(f"Downloading open-source BBGM roster {yr_label} -> {p} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "nbaCompany-DataPipeline/1.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        p.write_bytes(resp.read())
    return p


def load_relaxed_json(path: Path) -> Any:
    raw = path.read_text(encoding="utf-8-sig")
    raw = re.sub(r",(\s*[}\]])", r"\1", raw)
    return json.loads(raw)


def normalize_bbgm_pos(raw_pos: str) -> str:
    p = (raw_pos or "SF").strip().upper()
    if p in ("PG", "SG", "SF", "PF", "C"):
        return p
    if p == "G":
        return "PG"
    if p == "GF":
        return "SG"
    if p == "F":
        return "SF"
    if p == "FC":
        return "PF"
    return "SF"


def aggregate_bbgm_2019_2024_rows() -> dict[int, list[dict[str, Any]]]:
    """
    Extract real NBA regular-season box & advanced metrics for 2019-20 through 2024-25
    from open-source alexnoob/BasketBall-GM-Rosters JSON archives, bridging the post-2019 FiveThirtyEight gap.
    """
    # Map (start_year, canonical_name) -> list of season stat stints
    stints: dict[tuple[int, str], dict[str, Any]] = {}
    bbgm_pos_by_name: dict[str, str] = {}
    bbgm_born_by_name: dict[str, int] = {}

    for yr_label in ["2019-20", "2020-21", "2021-22", "2022-23", "2023-24", "2024-25", "2025-26"]:
        data = load_relaxed_json(ensure_bbgm_roster(yr_label))
        team_map: dict[int, str] = {}
        for t in data.get("teams", []):
            tid = t.get("tid")
            ab = str(t.get("abbrev", "")).strip().upper()
            ab = TEAM_CODE_MAP.get(ab, ab)
            if isinstance(tid, int) and 0 <= tid < 30 and ab in CANONICAL_TEAMS:
                team_map[tid] = ab

        for p in data.get("players", []):
            raw_name = (p.get("name") or f"{p.get('firstName', '')} {p.get('lastName', '')}").strip()
            if not raw_name:
                continue
            # Strip diacritics to match canonical ASCII names cleanly
            eng = normalize_name(
                raw_name.replace("ć", "c").replace("č", "c").replace("š", "s").replace("ž", "z")
                .replace("ņ", "n").replace("ģ", "g").replace("ū", "u").replace("ā", "a")
                .replace("é", "e").replace("è", "e").replace("ö", "o").replace("ü", "u")
                .replace("ñ", "n").replace("í", "i").replace("á", "a").replace("ó", "o")
                .replace("ý", "y").replace("Š", "S").replace("Đ", "D").replace("Č", "C")
                .replace("Ž", "Z").replace("Ö", "O").replace("Ü", "U").replace("É", "E")
                .replace("Kristaps Porzingis", "Kristaps Porzingis")
            )
            dedup_key = normalize_dedup_key(eng)
            bbgm_pos_by_name[dedup_key] = normalize_bbgm_pos(p.get("pos", "SF"))
            born_yr = p.get("born", {}).get("year")
            if isinstance(born_yr, int) and 1960 <= born_yr <= 2010:
                bbgm_born_by_name[dedup_key] = born_yr

            for s in p.get("stats") or []:
                if s.get("playoffs"):
                    continue
                season_end = int(s.get("season", 0) or 0)
                start_year = season_end - 1
                if start_year < 2019 or start_year > 2024:
                    continue
                tid_int = s.get("tid")
                if tid_int not in team_map:
                    continue
                mins = float(s.get("min", 0) or 0)
                gp = int(s.get("gp", 0) or 0)
                if mins <= 0 or gp <= 0:
                    continue

                key = (start_year, dedup_key)
                # Keep the most complete archive snapshot for each (start_year, normalized player, team)
                entry = stints.setdefault(key, {"by_team": {}, "eng": eng, "startYear": start_year})
                # Prefer later-archive canonical spelling (e.g. Nic Claxton / Deandre Ayton / Mo Bamba)
                entry["eng"] = eng
                tid_str = team_map[tid_int]
                prev = entry["by_team"].get(tid_str)
                if prev is None or mins >= prev.get("min", 0):
                    entry["by_team"][tid_str] = s

    seasons: dict[int, list[dict[str, Any]]] = defaultdict(list)

    for (start_year, dedup_key), entry in stints.items():
        eng = entry["eng"]
        rows = sorted(entry["by_team"].items(), key=lambda kv: float(kv[1].get("min", 0) or 0), reverse=True)
        if not rows:
            continue
        primary_team = rows[0][0]
        tot_gp = sum(int(r.get("gp", 0) or 0) for _, r in rows)
        tot_min = sum(float(r.get("min", 0) or 0) for _, r in rows)
        if tot_gp <= 0 or tot_min <= 0:
            continue

        tot_pts = sum(float(r.get("pts", 0) or 0) for _, r in rows)
        tot_orb = sum(float(r.get("orb", 0) or 0) for _, r in rows)
        tot_drb = sum(float(r.get("drb", 0) or 0) for _, r in rows)
        tot_reb = tot_orb + tot_drb
        tot_ast = sum(float(r.get("ast", 0) or 0) for _, r in rows)
        tot_tov = sum(float(r.get("tov", 0) or 0) for _, r in rows)
        tot_fg = sum(float(r.get("fg", 0) or 0) for _, r in rows)
        tot_fga = sum(float(r.get("fga", 0) or 0) for _, r in rows)
        tot_tp = sum(float(r.get("tp", 0) or 0) for _, r in rows)
        tot_tpa = sum(float(r.get("tpa", 0) or 0) for _, r in rows)
        tot_ft = sum(float(r.get("ft", 0) or 0) for _, r in rows)
        tot_fta = sum(float(r.get("fta", 0) or 0) for _, r in rows)

        def wavg_bbgm(col: str, fallback: float = 0.0) -> float:
            num = 0.0
            den = 0.0
            for _, r in rows:
                w = float(r.get("min", 0) or 0)
                v = r.get(col)
                if w > 0 and v is not None:
                    num += float(v) * w
                    den += w
            return num / den if den > 0 else fallback

        mpg = tot_min / max(1, tot_gp)
        # Convert raw per-36 into the exact pace-normalized scale expected by compute_era_ratings (which multiplies by 0.96)
        p36 = (tot_pts / tot_min) * 36.0 / 0.96
        r36 = (tot_reb / tot_min) * 36.0 / 0.96
        a36 = (tot_ast / tot_min) * 36.0 / 0.96
        tsa = tot_fga + 0.44 * tot_fta
        ts = (tot_pts / (2.0 * tsa)) * 100.0 if tsa > 0 else 54.0
        two_m = max(0.0, tot_fg - tot_tp)
        two_a = max(0.0, tot_fga - tot_tpa)
        p2 = (two_m / two_a) * 100.0 if two_a > 0 else 48.0
        p3 = (tot_tp / tot_tpa) * 100.0 if tot_tpa > 0 else 0.0
        ft = (tot_ft / tot_fta) * 100.0 if tot_fta > 0 else 76.0
        p3ar = (tot_tpa / tot_fga) * 100.0 if tot_fga > 0 else 0.0
        ftar = (tot_fta / tot_fga) * 100.0 if tot_fga > 0 else 0.0
        tov_denom = tsa + tot_tov
        tov_pct = (tot_tov / tov_denom) * 100.0 if tov_denom > 0 else 13.0

        usg = wavg_bbgm("usgp", 19.0)
        ast_pct = wavg_bbgm("astp", 12.0)
        trb_pct = wavg_bbgm("trbp", 9.0)
        stl_pct = wavg_bbgm("stlp", 1.4)
        blk_pct = wavg_bbgm("blkp", 1.2)
        obpm = wavg_bbgm("obpm", -0.5)
        dbpm = wavg_bbgm("dbpm", -0.2)
        # Map OBPM/DBPM/EWA cleanly onto FiveThirtyEight RAPTOR O/D/WAR scale
        rap_o = obpm * 1.05
        rap_d = dbpm * 1.15
        ewa_tot = sum(float(r.get("ewa", 0) or 0) for _, r in rows)
        war = max(-3.0, min(24.0, ewa_tot * 0.85))

        born_yr = bbgm_born_by_name.get(dedup_key, start_year - 25)
        age = max(19, min(43, (start_year + 1) - born_yr))
        pos = STAR_POS_OVERRIDES.get((eng, start_year), bbgm_pos_by_name.get(dedup_key, "SF"))

        seasons[start_year].append({
            "pid": f"bbgm-{eng.lower().replace(' ', '-')}",
            "eng": eng,
            "startYear": start_year,
            "teamId": primary_team,
            "pos": pos,
            "age": age,
            "gp": tot_gp,
            "min": tot_min,
            "mpg": mpg,
            "p36": p36,
            "r36": r36,
            "a36": a36,
            "ts": ts,
            "usg": usg,
            "ast_pct": ast_pct,
            "tov_pct": tov_pct,
            "trb_pct": trb_pct,
            "stl_pct": stl_pct,
            "blk_pct": blk_pct,
            "p2": p2,
            "p3": p3,
            "ft": ft,
            "p3ar": p3ar,
            "ftar": ftar,
            "rap_o": rap_o,
            "rap_d": rap_d,
            "war": war,
            "pace_pm": 0.0,
            "dataSource": "BBGM Open-Source NBA Stats (2019–2025)",
        })

    return seasons


def ensure_csv() -> Path:
    if CSV_CACHE.exists() and CSV_CACHE.stat().st_size > 1_000_000:
        return CSV_CACHE
    print(f"Downloading FiveThirtyEight historical NBA CSV -> {CSV_CACHE} ...")
    req = urllib.request.Request(CSV_URL, headers={"User-Agent": "nbaCompany-DataPipeline/1.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        CSV_CACHE.write_bytes(resp.read())
    return CSV_CACHE


def aggregate_season_rows(csv_path: Path) -> dict[int, list[dict[str, Any]]]:
    """Group regular-season rows by startYear (year_id - 1) and deduplicate traded players."""
    grouped: dict[tuple[int, str], list[dict[str, str]]] = defaultdict(list)

    with csv_path.open("r", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row.get("type") != "RS":
                continue
            year_id = int(row["year_id"])
            start_year = year_id - 1
            if start_year < 1979 or start_year > 2019:
                continue
            # 2019-20 (year_id == 2020) in 538 CSV has NULL P/36, 2P%, 3P% — skip incomplete 2020
            if year_id >= 2020 or row.get("P/36") in (None, "", "NULL"):
                continue
            grouped[(start_year, row["player_id"])].append(row)

    seasons: dict[int, list[dict[str, Any]]] = defaultdict(list)

    for (start_year, pid), rows in grouped.items():
        # Sort rows by minutes descending so primary team is where the player logged the most minutes
        rows_sorted = sorted(rows, key=lambda r: fnum(r.get("Min"), 0.0), reverse=True)
        total_min = sum(fnum(r.get("Min"), 0.0) for r in rows_sorted)
        total_g = sum(int(fnum(r.get("G"), 0.0)) for r in rows_sorted)
        if total_min <= 0 or total_g <= 0:
            continue

        primary = rows_sorted[0]
        raw_team = primary["team_id"].strip()
        team_id = TEAM_CODE_MAP.get(raw_team, raw_team)
        if team_id not in CANONICAL_TEAMS:
            franch = primary.get("franch_id", "").strip()
            team_id = TEAM_CODE_MAP.get(franch, franch)
        if team_id not in CANONICAL_TEAMS:
            continue

        def wavg(col: str, fallback: float = 0.0) -> float:
            num = 0.0
            den = 0.0
            for r in rows_sorted:
                w = fnum(r.get("Min"), 0.0)
                val_raw = r.get(col)
                if w > 0 and val_raw not in (None, "", "NULL"):
                    num += fnum(val_raw, fallback) * w
                    den += w
            return num / den if den > 0 else fallback

        eng = normalize_name(primary["name_common"])
        raw_pos = primary.get("pos", "SF").split("-")[0].strip().upper()
        pos = raw_pos if raw_pos in ("PG", "SG", "SF", "PF", "C") else "SF"
        pos = STAR_POS_OVERRIDES.get((eng, start_year), pos)

        age = int(fnum(primary.get("age"), 25))
        mpg = total_min / max(1, total_g)
        p36 = wavg("P/36", 12.0)
        r36 = wavg("R/36", 5.0)
        a36 = wavg("A/36", 2.5)
        ts = wavg("TS%", 52.0)
        usg = wavg("USG%", 18.0)
        ast_pct = wavg("AST%", 12.0)
        tov_pct = wavg("TOV%", 13.0)
        trb_pct = wavg("TRB%", 9.0)
        stl_pct = wavg("STL%", 1.4)
        blk_pct = wavg("BLK%", 1.2)
        p2 = wavg("2P%", 47.0)
        p3 = wavg("3P%", 0.0)
        ft = wavg("FT%", 75.0)
        p3ar = wavg("3PAr", 10.0)
        ftar = wavg("FTAr", 25.0)
        rap_o = wavg("Raptor O", -1.0)
        rap_d = wavg("Raptor D", -0.5)
        war = sum(fnum(r.get("Raptor WAR"), 0.0) for r in rows_sorted)
        pace_pm = wavg("Pace +/-", 0.0)

        seasons[start_year].append({
            "pid": pid,
            "eng": eng,
            "startYear": start_year,
            "teamId": team_id,
            "pos": pos,
            "age": age,
            "gp": total_g,
            "min": total_min,
            "mpg": mpg,
            "p36": p36,
            "r36": r36,
            "a36": a36,
            "ts": ts,
            "usg": usg,
            "ast_pct": ast_pct,
            "tov_pct": tov_pct,
            "trb_pct": trb_pct,
            "stl_pct": stl_pct,
            "blk_pct": blk_pct,
            "p2": p2,
            "p3": p3,
            "ft": ft,
            "p3ar": p3ar,
            "ftar": ftar,
            "rap_o": rap_o,
            "rap_d": rap_d,
            "war": war,
            "pace_pm": pace_pm,
        })

    return seasons


def compute_era_ratings(
    rec: dict[str, Any],
    career_peak_pot: int,
    legend_r6: list[int] | None,
    era_avg_ts: float,
    era_avg_3par: float,
) -> tuple[int, int, list[int], list[float]]:
    """
    Derive NBA 2K-calibrated single-season OVR, POT, 6 ratings [fin, sht, ply, def, reb, ath],
    and real season stat baseline [gp, mpg, ppg, rpg, apg, tsPct, threePct, usgPct, threePar, ftar, war].

    Design principles (NBA 2K MyNBA Eras parity):
    - Blends 55% box-score production/usage (PPG, RPG, APG, TS%, USG%) + 45% two-way impact (Raptor+/-, WAR)
      with smooth asymptotic compression above 89 so only 1-3 transcendent seasons per year hit 96-99,
      preventing low-usage system specialists (e.g. JJ Redick / Draymond / rookie Jokic) from reaching 95-99.
    - Every individual rating is driven by THAT EXACT SEASON's stats & age curve so 2010 vs 2015 vs 2018 vs 2026
      LeBron, or 1984 vs 1991 vs 1996 vs 2002 Jordan, differ authentically in OVR, athleticism, shooting, defense, and playmaking!
    """
    pos = rec["pos"]
    age = rec["age"]
    gp = rec["gp"]
    mpg = rec["mpg"]
    min_tot = rec["min"]
    p36 = rec["p36"]
    r36 = rec["r36"]
    a36 = rec["a36"]
    ts = rec["ts"]
    usg = rec["usg"]
    ast_pct = rec["ast_pct"]
    tov_pct = rec["tov_pct"]
    trb_pct = rec["trb_pct"]
    stl_pct = rec["stl_pct"]
    blk_pct = rec["blk_pct"]
    p2 = rec["p2"]
    p3 = rec["p3"]
    ft = rec["ft"]
    p3ar = rec["p3ar"]
    ftar = rec["ftar"]
    rap_o = rec["rap_o"]
    rap_d = rec["rap_d"]
    war = rec["war"]
    start_year = rec["startYear"]

    # Real single-season per-game baseline (pace-adjusted 0.96 factor matches official NBA box score closely)
    pace_factor = 0.96
    ppg = round(p36 * (mpg / 36.0) * pace_factor, 1)
    rpg = round(r36 * (mpg / 36.0) * pace_factor, 1)
    apg = round(a36 * (mpg / 36.0) * pace_factor, 1)

    rel_ts = ts - era_avg_ts
    role_weight = max(0.25, min(1.0, (mpg - 8.0) / 25.0))
    sample_weight = max(0.50, min(1.0, min_tot / 1450.0))

    # --- 1. Single-Season OVR (69 - 99) ---
    # Component A: Box-Score Star Production (PPG + RPG + APG + USG + relative efficiency)
    box_score = (
        (ppg - 11.0) * 0.56
        + (rpg - 4.2) * 0.42
        + (apg - 2.3) * 0.58
        + max(-6.0, min(10.0, rel_ts)) * 0.34
        + max(-4.0, min(14.0, usg - 18.0)) * 0.24
    )
    # Component B: Two-Way Advanced Impact (capped Raptor O/D so defensive role players don't dwarf MVPs)
    capped_rap_o = max(-4.5, min(10.5, rap_o))
    capped_rap_d = max(-4.0, min(5.0, rap_d))
    war_pace = war * (76.0 / max(48.0, gp)) if gp >= 35 else war * 1.1
    impact_score = (
        capped_rap_o * 1.15
        + capped_rap_d * 0.85
        + max(-2.5, min(20.0, war_pace)) * 0.44
    )

    combined = box_score * 0.56 + impact_score * 0.44
    raw_ovr = 75.2 + combined * 1.44 * (0.52 + 0.48 * role_weight)

    # Low-minute cap (1996 rookie Kobe 15.5 MPG -> ~78, 2015 rookie Jokic 21.7 MPG -> ~81)
    if mpg < 25.0:
        mpg_cap = 74.5 + (mpg - 10.0) * 0.56 + max(0.0, capped_rap_o + capped_rap_d) * 0.35
        raw_ovr = min(raw_ovr, max(73.0, mpg_cap))

    # Smooth asymptotic compression above 90 -> creates authentic NBA 2K27 distribution:
    # 98-99: historic GOAT seasons (1991 MJ, 2015 Unanimous MVP Curry, 2010 Peak Heat LeBron)
    # 95-97: MVP / All-NBA 1st superstars (2015 LeBron, 1984 Bird, 1996 MJ, 2002 Shaq/Duncan/Kobe, 2015 KD/Kawhi, 2018 Harden/Giannis)
    # 90-94: All-NBA 2nd/3rd & perennial All-Stars (2018 LeBron/Jokic/Curry/KD, 1984 Rookie MJ, 2015 CP3/Westbrook/AD/Draymond)
    # 84-89: All-Stars & rising prodigies (2018 Rookie Luka, 2015 Klay/Kyrie/Butler)
    if raw_ovr > 90.0:
        excess = raw_ovr - 90.0
        raw_ovr = 90.0 + 9.2 * (1.0 - math.exp(-excess / 10.5))

    # Rookie superstar / aging Hall-of-Famer realism nudges:
    if age <= 21 and raw_ovr > 93.0:
        raw_ovr = 93.0 - (22 - age) * 0.5
    if career_peak_pot >= 95 and age >= 36 and mpg >= 14.0:
        veteran_floor = 75.5 + min(7.0, ppg * 0.25)
        raw_ovr = max(raw_ovr, veteran_floor)
    if career_peak_pot >= 96 and age <= 20 and mpg >= 14.0:
        raw_ovr = max(raw_ovr, 77.5 + min(5.5, (mpg - 14.0) * 0.22))

    raw_ovr = 72.0 + (raw_ovr - 72.0) * (0.76 + 0.24 * sample_weight)
    ovr = clamp(raw_ovr, 69, 99)

    # --- 2. Potential (POT) ---
    # Young stars preserve real historical Hall-of-Fame ceiling (2015 Giannis 82/98, 2015 Jokic 81/99, 1996 Kobe 78/98)
    if age <= 24:
        inferred_pot = max(ovr + (25 - age) * 2, career_peak_pot)
        pot = clamp(inferred_pot, ovr, 99)
    elif age <= 27:
        pot = clamp(max(ovr, career_peak_pot - 1 if career_peak_pot > ovr else ovr), ovr, 99)
    else:
        pot = ovr

    # --- 3. Six Distinct Single-Season Ratings (46 - 99) ---
    # (a) Finishing: 2P%, rim pressure (FTAr), interior scoring volume, RapO
    interior_p36 = p36 * (1.0 - min(0.70, p3ar / 115.0))
    fin_raw = (
        54.0
        + (p2 - 44.0) * 1.30
        + (interior_p36 - 10.0) * 1.05
        + min(55.0, ftar) * 0.22
        + max(-3.0, min(8.0, rap_o)) * 1.05
        + (2.5 if pos in ("C", "PF") else 0.0)
    )
    if fin_raw > 90.0:
        fin_raw = 90.0 + 9.0 * (1.0 - math.exp(-(fin_raw - 90.0) / 8.5))
    fin = clamp(fin_raw, 52, 99)

    # (b) Shooting: 3P% weighted by volume (3PAr) + FT% + mid-range touch
    # Calibrated so:
    # - 2015 Curry (45.4% 3P, 55.4% 3PAr, 90.8% FT) -> 99
    # - 1984 Bird (42.7% 3P, 88% FT) -> 96
    # - 1996 MJ (37.4% 3P, 83% FT) -> 90  vs  1984 Rookie MJ (17.3% 3P) -> 76
    # - 2018 LeBron (33.9% 3P on 30% 3PAr) -> 85  >  2015 LeBron (30.9% 3P on 20% 3PAr) -> 82  >  2003 LeBron (29% 3P) -> 74
    # - 2015 Giannis (25.7% 3P) -> 66; Shaq (0% 3P, 53% FT) -> 50
    vol_factor = min(1.0, p3ar / max(15.0, era_avg_3par * 1.05))
    if p3ar >= 3.0:
        three_skill = (p3 - 31.0) * 1.25 * (0.40 + 0.60 * vol_factor) + min(9.0, max(0.0, p3ar - 18.0) * 0.22)
    else:
        three_skill = -10.0
    if p3ar >= 35.0 and p3 >= 39.0:
        three_skill += (p3 - 38.0) * 0.95
    ft_skill = (ft - 74.0) * 0.48
    mid_skill = max(-5.0, min(8.0, rel_ts)) * 0.55
    sht_raw = 73.0 + three_skill + ft_skill + mid_skill + max(-2.0, min(6.0, rap_o)) * 0.65
    if pos == "C" and p3ar < 4.0 and ft < 70.0:
        sht_raw -= 11.0
    if start_year <= 1992 and p3ar < 8.0 and ft >= 82.0 and p2 >= 50.0:
        sht_raw += 3.5
    if sht_raw > 90.0:
        sht_raw = 90.0 + 9.0 * (1.0 - math.exp(-(sht_raw - 90.0) / 8.0))
    sht = clamp(sht_raw, 46, 99)

    # (c) Playmaking: AST%, A/36, TOV% discipline, RapO
    ply_raw = (
        49.0
        + ast_pct * 0.98
        + a36 * 1.35
        + max(-3.0, min(7.0, rap_o)) * 1.1
        - max(0.0, tov_pct - 14.5) * 0.70
        + (3.5 if pos == "PG" else 0.0)
    )
    if ply_raw > 90.0:
        ply_raw = 90.0 + 9.0 * (1.0 - math.exp(-(ply_raw - 90.0) / 9.0))
    ply = clamp(ply_raw, 45, 99)

    # (d) Defense: Raptor D (capped) + STL% + BLK% + role weight
    def_raw = (
        70.0
        + max(-3.5, min(4.8, rap_d)) * 3.5
        + (stl_pct - 1.4) * 3.8
        + (blk_pct - 1.2) * 2.1
        + (role_weight - 0.5) * 5.0
    )
    if age >= 34 and rap_d < 0.5:
        def_raw -= min(6.5, (age - 33) * 1.05)
    # Prevent rookie/young non-DPOY bigs (e.g. 20yo Jokic 21.7 MPG) from hitting 98 DEF off small-sample Raptor D
    if mpg < 25.0 and def_raw > 83.0:
        def_raw = 83.0 + (def_raw - 83.0) * 0.25
    if def_raw > 90.0:
        def_raw = 90.0 + 9.0 * (1.0 - math.exp(-(def_raw - 90.0) / 8.0))
    defense = clamp(def_raw, 50, 99)

    # (e) Rebounding: TRB% + R/36
    reb_raw = (
        43.0
        + trb_pct * 2.45
        + r36 * 0.95
        + (2.5 if pos in ("C", "PF") else 0.0)
    )
    if reb_raw > 90.0:
        reb_raw = 90.0 + 9.0 * (1.0 - math.exp(-(reb_raw - 90.0) / 8.5))
    reb = clamp(reb_raw, 44, 99)

    # (f) Athleticism: Realistic Age Curve + Scouting Athletic Baseline + Rim/Defensive Motor!
    # Age multiplier: 1.00 at 20-26, 0.98 at 29, 0.95 at 31, 0.89 at 34, 0.81 at 37, 0.74 at 40
    if age <= 26:
        age_mult = 1.00
    elif age <= 31:
        age_mult = 1.00 - (age - 26) * 0.011
    elif age <= 35:
        age_mult = 0.945 - (age - 31) * 0.024
    else:
        age_mult = max(0.68, 0.849 - (age - 35) * 0.030)

    stat_ath_peak = (
        76.5
        + (stl_pct - 1.4) * 3.4
        + (blk_pct - 1.2) * 1.9
        + (min(52.0, ftar) - 25.0) * 0.18
        + (p2 - 48.0) * 0.22
        + (3.0 if pos in ("PG", "SG", "SF") else -3.5 if pos == "C" and blk_pct < 3.0 else 0.0)
    )
    stat_ath = stat_ath_peak * age_mult

    if legend_r6 is not None:
        # Blend real legend peak athleticism prior (adjusted by exact season age!) with season motor stats
        peak_prior_ath = float(legend_r6[5])
        age_adjusted_prior = peak_prior_ath * age_mult
        ath_raw = age_adjusted_prior * 0.72 + stat_ath * 0.28
    else:
        ath_raw = stat_ath
    ath = clamp(ath_raw, 52, 99)

    ratings = [fin, sht, ply, defense, reb, ath]
    baseline = [
        int(gp),
        round(mpg, 1),
        ppg,
        rpg,
        apg,
        round(ts, 1),
        round(p3, 1),
        round(usg, 1),
        round(p3ar, 1),
        round(ftar, 1),
        round(war, 1),
    ]
    return ovr, pot, ratings, baseline


def build_outputs() -> None:
    csv_path = ensure_csv()
    zh_map, peak_pot_map, legend_ratings_map, iconic_names = parse_existing_repo_metadata()
    seasons = aggregate_season_rows(csv_path)
    # Merge 2019-20 .. 2024-25 real NBA seasons from open-source BBGM archives (eliminating the 6-year post-2019 gap!)
    bbgm_seasons = aggregate_bbgm_2019_2024_rows()
    for sy, recs in bbgm_seasons.items():
        seasons[sy] = recs

    # Load NBA official personId index for coverage audit
    nba_index_raw = json.loads(NBA_INDEX_PATH.read_text(encoding="utf-8"))
    nba_index_keys = {item["fullName"].lower() for item in nba_index_raw if isinstance(item, dict) and "fullName" in item}

    # Compute per-season league-average TS% and 3PAr (weighted by minutes) for era normalization
    era_avgs: dict[int, tuple[float, float]] = {}
    for sy, recs in seasons.items():
        tot_m = sum(r["min"] for r in recs) or 1.0
        avg_ts = sum(r["ts"] * r["min"] for r in recs) / tot_m
        avg_3par = sum(r["p3ar"] * r["min"] for r in recs) / tot_m
        era_avgs[sy] = (avg_ts, avg_3par)

    # Pre-compute career peak OVR and debut year across ALL 46 seasons (1979..2024) for authentic draft classes!
    career_peak_ovr: dict[str, int] = dict(peak_pot_map)
    player_first_season: dict[str, tuple[int, dict[str, Any], int]] = {}
    for sy in sorted(seasons.keys()):
        avg_ts, avg_3par = era_avgs[sy]
        for r in seasons[sy]:
            if r["min"] < 80:
                continue
            ovr, _, _, _ = compute_era_ratings(
                r, peak_pot_map.get(r["eng"], 0), legend_ratings_map.get(r["eng"]), avg_ts, avg_3par
            )
            eng = r["eng"]
            if ovr > career_peak_ovr.get(eng, 0):
                career_peak_ovr[eng] = ovr
            if eng not in player_first_season:
                player_first_season[eng] = (sy, r, ovr)

    # Build normalized-key lookup for zh_map so spelling/casing variants resolve cleanly
    zh_by_dedup: dict[str, str] = {}
    for k, v in zh_map.items():
        if v:
            zh_by_dedup.setdefault(normalize_dedup_key(k), v)

    # 1. Build 10 Per-Era Lazy JSON files under src/data/generated/eras/era-{sy}.json (0 KB cold-start preload!)
    OUT_ERAS_DIR.mkdir(parents=True, exist_ok=True)
    for sy in PRESET_START_YEARS:
        recs = seasons.get(sy, [])
        avg_ts, avg_3par = era_avgs[sy]

        scored = []
        seen_keys: set[str] = set()
        for r in recs:
            if r["min"] < 80 and r["eng"] not in iconic_names:
                continue
            dedup_key = normalize_dedup_key(r["eng"])
            if dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)
            ovr, pot, ratings, baseline = compute_era_ratings(
                r, career_peak_ovr.get(r["eng"], 0), legend_ratings_map.get(r["eng"]), avg_ts, avg_3par
            )
            scored.append((r, ovr, pot, ratings, baseline))

        by_team: dict[str, list[Any]] = defaultdict(list)
        for item in scored:
            by_team[item[0]["teamId"]].append(item)

        chosen: list[Any] = []
        surplus: list[Any] = []
        for tid in CANONICAL_TEAMS:
            t_list = by_team.get(tid, [])
            t_list.sort(
                key=lambda it: (
                    1 if it[0]["eng"] in iconic_names else 0,
                    it[1] * 1.8 + it[0]["mpg"] * 0.55 + it[0]["min"] * 0.002,
                ),
                reverse=True,
            )
            chosen.extend(t_list[:12])
            surplus.extend(t_list[12:])

        missing_teams = [tid for tid in CANONICAL_TEAMS if len(by_team.get(tid, [])) < 8]
        if missing_teams and surplus:
            surplus.sort(key=lambda it: (it[1], it[0]["min"]), reverse=True)
            idx_m = 0
            team_counts = {tid: min(12, len(by_team.get(tid, []))) for tid in CANONICAL_TEAMS}
            for item in surplus:
                placed = False
                for _ in range(len(missing_teams)):
                    target_tid = missing_teams[idx_m % len(missing_teams)]
                    idx_m += 1
                    if team_counts[target_tid] < 12:
                        r_copy = dict(item[0])
                        r_copy["teamId"] = target_tid
                        chosen.append((r_copy, item[1], item[2], item[3], item[4]))
                        team_counts[target_tid] += 1
                        placed = True
                        break
                if not placed:
                    break

        tuples = []
        matched_ids = 0
        zh_hits = 0
        for r, ovr, pot, ratings, baseline in chosen:
            zh = zh_map.get(r["eng"]) or zh_by_dedup.get(normalize_dedup_key(r["eng"]), "")
            if zh:
                zh_hits += 1
            if r["eng"].lower() in nba_index_keys:
                matched_ids += 1
            tuples.append([
                r["eng"],
                zh,
                r["teamId"],
                r["pos"],
                r["age"],
                ovr,
                pot,
                ratings,
                baseline,
            ])

        era_file = OUT_ERAS_DIR / f"era-{sy}.json"
        era_source = (
            "FiveThirtyEight NBA Historical Metrics (CC-BY 4.0)"
            if sy <= 2018
            else "BBGM Open-Source NBA Historical Stats (2019–2025)"
        )
        era_file.write_text(
            json.dumps(
                {"startYear": sy, "source": era_source, "players": tuples},
                ensure_ascii=False,
                separators=(",", ":"),
            ),
            encoding="utf-8",
        )
        print(
            f"Era {sy}-{str(sy+1)[-2:]}: {len(tuples):3d} real NBA players ({era_file.stat().st_size/1024:.1f} KB) | "
            f"NBA personId match: {matched_ids}/{len(tuples)} ({100*matched_ids/max(1,len(tuples)):.1f}%) | "
            f"ZH localized: {zh_hits}"
        )

    # 2. Build starEraTimeline.json for ~175 Iconic Stars across ALL 46 SEASONS (1979-80 .. 2024-25!)
    star_timeline: dict[str, list[Any]] = defaultdict(list)
    for sy in sorted(seasons.keys()):
        avg_ts, avg_3par = era_avgs[sy]
        for r in seasons[sy]:
            if r["eng"] not in iconic_names:
                continue
            if r["gp"] < 15 and r["min"] < 350:
                continue
            ovr, pot, ratings, baseline = compute_era_ratings(
                r, career_peak_ovr.get(r["eng"], 0), legend_ratings_map.get(r["eng"]), avg_ts, avg_3par
            )
            star_timeline[r["eng"]].append([
                sy,
                r["teamId"],
                r["pos"],
                r["age"],
                ovr,
                ratings,
                [
                    baseline[0],  # gp
                    baseline[1],  # mpg
                    baseline[2],  # ppg
                    baseline[3],  # rpg
                    baseline[4],  # apg
                    baseline[5],  # tsPct
                    baseline[6],  # threePct
                    baseline[7],  # usgPct
                    baseline[10], # raptorWar
                ],
            ])

    clean_timeline = {
        k: v for k, v in sorted(star_timeline.items()) if len(v) >= 1
    }

    # 3. Build historicalDraftClasses.json (1980..2024): Top 16 real NBA rookies per draft year!
    # Tuple format: [englishName, zhName, pos, age, rookieOvr, peakPot]
    rookies_by_year: dict[int, list[tuple[float, list[Any]]]] = defaultdict(list)
    for eng, (first_sy, r, rookie_ovr) in player_first_season.items():
        # Filter true rookies (debut age <= 24, debut season >= 1980)
        if first_sy < 1980 or first_sy > 2024 or r["age"] > 24:
            continue
        peak_pot = max(rookie_ovr + 3, min(99, career_peak_ovr.get(eng, rookie_ovr + 4)))
        # Rank by career ceiling + rookie impact so legends/All-Stars lead lottery picks!
        rank_score = peak_pot * 2.2 + rookie_ovr * 1.1 + (8.0 if eng in iconic_names else 0.0)
        rookies_by_year[first_sy].append((
            rank_score,
            [eng, zh_map.get(eng, ""), r["pos"], min(22, max(19, r["age"])), max(71, min(91, rookie_ovr)), peak_pot],
        ))

    draft_classes: dict[str, list[Any]] = {}
    for dy in range(1980, 2025):
        cand = sorted(rookies_by_year.get(dy, []), key=lambda x: x[0], reverse=True)[:16]
        draft_classes[str(dy)] = [item[1] for item in cand]

    OUT_TIMELINE.parent.mkdir(parents=True, exist_ok=True)
    OUT_TIMELINE.write_text(
        json.dumps(
            {
                "meta": {
                    "source": "FiveThirtyEight NBA Historical Metrics (CC-BY 4.0, 1979–2019) + BBGM Open-Source NBA Stats (2019–2025)",
                    "license": "CC-BY 4.0 / MIT",
                    "coverage": "1979-80 through 2024-25",
                },
                "stars": clean_timeline,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    OUT_DRAFTS.write_text(
        json.dumps(
            {
                "meta": {
                    "source": "Auto-extracted real NBA rookie cohorts (1980–2024) from FiveThirtyEight CC-BY 4.0 + BBGM Open-Source Archives",
                    "coverage": "1980 through 2024",
                },
                "classes": draft_classes,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    print(
        f"\nWrote 10 per-era files in {OUT_ERAS_DIR.relative_to(ROOT)}, "
        f"{OUT_TIMELINE.relative_to(ROOT)} ({OUT_TIMELINE.stat().st_size / 1024:.1f} KB, {len(clean_timeline)} stars), "
        f"and {OUT_DRAFTS.relative_to(ROOT)} ({OUT_DRAFTS.stat().st_size / 1024:.1f} KB, {len(draft_classes)} draft classes)"
    )

    # 4. Print Calibration Audit Table across 1984..2024!
    print("\n=== MULTI-ERA STAR CALIBRATION AUDIT (1984-2024) ===")
    audit_stars = [
        "LeBron James", "Stephen Curry", "Nikola Jokic", "Giannis Antetokounmpo",
        "Luka Doncic", "Victor Wembanyama", "Shai Gilgeous-Alexander",
    ]
    audit_years = {2010, 2015, 2018, 2020, 2023, 2024}
    for name in audit_stars:
        entries = [e for e in clean_timeline.get(name, []) if e[0] in audit_years]
        if not entries:
            continue
        print(f"\n[{name}] ({zh_map.get(name, name)})")
        for sy, tid, pos, age, ovr, r6, st in entries:
            fin, sht, ply, df, reb, ath = r6
            print(
                f"  {sy}-{str(sy+1)[-2:]} {tid} {pos:2s} {age:2d}yo | OVR {ovr:2d} | "
                f"FIN {fin:2d} SHT {sht:2d} PLY {ply:2d} DEF {df:2d} REB {reb:2d} ATH {ath:2d} | "
                f"{st[2]:4.1f}p/{st[3]:4.1f}r/{st[4]:4.1f}a TS {st[5]:4.1f}% 3P {st[6]:4.1f}% WAR {st[8]:4.1f}"
            )
    print("\nSample Auto-Extracted Draft Classes:")
    for dy in [1985, 1996, 2003, 2018, 2023]:
        top5 = [(x[0], x[4], x[5]) for x in draft_classes.get(str(dy), [])[:6]]
        print(f"  {dy} Draft ({len(draft_classes.get(str(dy), []))} rookies): {top5}")
    for name in audit_stars:
        entries = [e for e in clean_timeline.get(name, []) if e[0] in audit_years]
        if not entries:
            continue
        print(f"\n[{name}] ({zh_map.get(name, name)})")
        for sy, tid, pos, age, ovr, r6, st in entries:
            fin, sht, ply, df, reb, ath = r6
            print(
                f"  {sy}-{str(sy+1)[-2:]} {tid} {pos:2s} {age:2d}yo | OVR {ovr:2d} | "
                f"FIN {fin:2d} SHT {sht:2d} PLY {ply:2d} DEF {df:2d} REB {reb:2d} ATH {ath:2d} | "
                f"{st[2]:4.1f}p/{st[3]:4.1f}r/{st[4]:4.1f}a TS {st[5]:4.1f}% 3P {st[6]:4.1f}% WAR {st[8]:4.1f}"
            )


if __name__ == "__main__":
    build_outputs()
