import { normalizeMediaKey } from './playerMedia';

export interface PlayerBioMeta {
  wingspan?: string;
  college?: string;
  draft?: string;
  build2k?: string;
  origin?: string;
}

const PLAYER_BIO_META: Record<string, PlayerBioMeta> = {
  "lukadoncic": {
    "wingspan": "2.11m (6'11\")",
    "college": "Slovenia",
    "draft": "2018 年 探花",
    "build2k": "Crafty Offensive Engine",
    "origin": "Ljubljana, Slovenia"
  },
  "austinreaves": {
    "wingspan": "1.98m (6'6\")",
    "college": "Oklahoma",
    "draft": "2021 落选秀",
    "build2k": "Playmaking 3PT Creator",
    "origin": "Philadelphia, PA"
  },
  "walkerkessler": {
    "wingspan": "2.29m (7'6\")",
    "college": "Auburn",
    "draft": "2022 年 第 1 轮第 22 顺位 (总 #22)",
    "build2k": "Paint Terror",
    "origin": "Fairburn, GA"
  },
  "collinsexton": {
    "wingspan": "2.01m (6'7\")",
    "college": "Alabama",
    "draft": "2018 年 第 1 轮第 8 顺位 (总 #8)",
    "build2k": "Athletic Iso Sniper",
    "origin": "Atlanta, GA"
  },
  "matissethybulle": {
    "wingspan": "2.13m (7'0\")",
    "college": "Washington",
    "draft": "2019 年 第 1 轮第 20 顺位 (总 #20)",
    "build2k": "3 & D Two Guard",
    "origin": "Scottsdale, AZ"
  },
  "jakelaravia": {
    "wingspan": "2.08m (6'10\")",
    "college": "Wake Forest",
    "draft": "2022 年 第 1 轮第 19 顺位 (总 #19)",
    "build2k": "Wing Warden",
    "origin": "Pasadena, CA"
  },
  "joelembiid": {
    "wingspan": "2.26m (7'5\")",
    "college": "Kansas",
    "draft": "2014 年 探花",
    "build2k": "2-Way 3-Level Bully",
    "origin": "Yaounde, Cameroon"
  },
  "jaylenbrown": {
    "wingspan": "2.13m (7'0\")",
    "college": "California",
    "draft": "2016 年 探花",
    "build2k": "2-Way Mid-Post Slasher",
    "origin": "Marietta, GA"
  },
  "tyresemaxey": {
    "wingspan": "2.01m (6'7\")",
    "college": "Kentucky",
    "draft": "2020 年 第 1 轮第 21 顺位 (总 #21)",
    "build2k": "Athletic Iso Savant",
    "origin": "Dallas, TX"
  },
  "lebronjames": {
    "wingspan": "2.13m (7'0\")",
    "college": "St. Vincent–St. Mary High School",
    "draft": "2003 年 状元",
    "build2k": "Mid-Paint Playmaker",
    "origin": "Akron, OH"
  },
  "jaredmccain": {
    "wingspan": "1.93m (6'4\")",
    "college": "Duke",
    "draft": "2024 年 第 1 轮第 16 顺位 (总 #16)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Corona, CA"
  },
  "kellyoubrejr": {
    "wingspan": "2.18m (7'2\")",
    "college": "Kansas",
    "build2k": "High-Flying Sharpshooter"
  },
  "jaysontatum": {
    "wingspan": "2.11m (6'11\")",
    "college": "Duke",
    "draft": "2017 年 探花",
    "build2k": "2-Way Bucket Chaser",
    "origin": "St. Louis, MO"
  },
  "paulgeorge": {
    "wingspan": "2.11m (6'11\")",
    "college": "Fresno State",
    "draft": "2010 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "Pesky Playmaking Creator",
    "origin": "Palmdale, CA"
  },
  "derrickwhite": {
    "wingspan": "2.03m (6'8\")",
    "college": "Colorado",
    "draft": "2017 年 第 1 轮第 29 顺位 (总 #29)",
    "build2k": "2-Way Middy Playmaker",
    "origin": "Parker, CO"
  },
  "mitchellrobinson": {
    "wingspan": "2.18m (7'2\")",
    "college": "Chalmette HS (LA)",
    "draft": "2018 年 第 2 轮第 6 顺位 (总 #36)",
    "build2k": "Paint-Protecting Riser",
    "origin": "New Orleans, LA"
  },
  "paytonpritchard": {
    "wingspan": "1.93m (6'4\")",
    "college": "Oregon Ducks",
    "draft": "2020 年 第 1 轮第 26 顺位 (总 #26)",
    "build2k": "Sharpshooter",
    "origin": "Tualatin, OR"
  },
  "neemiasqueta": {
    "wingspan": "2.24m (7'4\")",
    "college": "Utah State",
    "draft": "2021 年 第 2 轮第 9 顺位 (总 #39)",
    "build2k": "Rugged Rim Protector",
    "origin": "Barreiro, Portugal"
  },
  "giannisantetokounmpo": {
    "wingspan": "2.24m (7'4\")",
    "college": "Filathlitikos (Greece)",
    "draft": "2013 年 第 1 轮第 15 顺位 (总 #15)",
    "build2k": "2-Way Paint Slasher",
    "origin": "Athens, Greece"
  },
  "bamadebayo": {
    "wingspan": "2.21m (7'3\")",
    "college": "Kentucky",
    "draft": "2017 年 第 1 轮第 14 顺位 (总 #14)",
    "build2k": "2-Way Post Bully",
    "origin": "Gatesville, NC"
  },
  "andrewwiggins": {
    "wingspan": "2.13m (7'0\")",
    "college": "Kansas",
    "draft": "2014 年 状元",
    "build2k": "Faceup Rim Rocker",
    "origin": "Toronto, Canada"
  },
  "bobbyportis": {
    "college": "Arkansas",
    "draft": "2015 年 第 1 轮第 22 顺位 (总 #22)",
    "origin": "Little Rock, AR"
  },
  "nikolajovic": {
    "wingspan": "2.13m (7'0\")",
    "college": "Serbia",
    "build2k": "Playmaking 3PT Creator"
  },
  "davionmitchell": {
    "wingspan": "1.93m (6'4\")",
    "college": "Baylor",
    "draft": "2021 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "2-Way Iso Sniper",
    "origin": "Hinesville, GA"
  },
  "tylerherro": {
    "wingspan": "1.91m (6'3\")",
    "college": "Kentucky",
    "draft": "2019 年 第 1 轮第 13 顺位 (总 #13)",
    "build2k": "Crafty Offensive Engine",
    "origin": "Milwaukee, WI"
  },
  "mylesturner": {
    "wingspan": "2.24m (7'4\")",
    "college": "Texas",
    "draft": "2015 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "2-Way Stretch",
    "origin": "Bedford, TX"
  },
  "jaimejaquezjr": {
    "wingspan": "2.08m (6'10\")",
    "college": "UCLA",
    "build2k": "Off-Ball Cutter"
  },
  "braydenburries": {
    "wingspan": "1.98m (6'6\")",
    "college": "Arizona",
    "draft": "2026 落选秀",
    "build2k": "Iso Savant",
    "origin": "Eastvale, CA"
  },
  "kylekuzma": {
    "wingspan": "2.13m (7'0\")",
    "college": "Utah",
    "draft": "2017 年 第 1 轮第 27 顺位 (总 #27)",
    "build2k": "Drive & Rise Bully",
    "origin": "Flint, MI"
  },
  "shaigilgeousalexander": {
    "wingspan": "2.13m (7'0\")",
    "college": "Kentucky",
    "draft": "2018 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "2-Way Mid-Post Playmaker",
    "origin": "Toronto, Canada"
  },
  "jalenwilliams": {
    "wingspan": "2.16m (7'1\")",
    "college": "Santa Clara",
    "draft": "2022 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "2-Way Playmaking Glider",
    "origin": "Denver, CO"
  },
  "chetholmgren": {
    "wingspan": "2.29m (7'6\")",
    "college": "Gonzaga",
    "draft": "2022 年 榜眼",
    "build2k": "Backline Middy Scooper",
    "origin": "Minneapolis, MN"
  },
  "isaiahhartenstein": {
    "wingspan": "2.18m (7'2\")",
    "college": "Žalgiris Kaunas (Lithuania)",
    "draft": "2017 年 第 2 轮第 13 顺位 (总 #43)",
    "build2k": "Bullmashing Board Enforcer",
    "origin": "Eugene, OR - Country: Germany"
  },
  "casonwallace": {
    "wingspan": "2.06m (6'9\")",
    "college": "Kentucky",
    "draft": "2023 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "Pressure Cooker",
    "origin": "Richardson, TX"
  },
  "alexcaruso": {
    "wingspan": "1.98m (6'6\")",
    "college": "Texas A&M",
    "draft": "2016 落选秀",
    "build2k": "Pesky Pull-Up Pro",
    "origin": "College Station, TX"
  },
  "jalenbrunson": {
    "wingspan": "1.93m (6'4\")",
    "college": "Villanova",
    "draft": "2018 年 第 2 轮第 3 顺位 (总 #33)",
    "build2k": "Crafty Offensive Engine",
    "origin": "New Brunswick, NJ"
  },
  "karlanthonytowns": {
    "wingspan": "2.24m (7'4\")",
    "college": "Kentucky",
    "draft": "2015 年 状元",
    "build2k": "Diming Post Popper",
    "origin": "Piscataway, NJ"
  },
  "oganunoby": {
    "wingspan": "2.18m (7'2\")",
    "college": "Indiana",
    "draft": "2017 年 第 1 轮第 23 顺位 (总 #23)",
    "build2k": "2-Way Posterizing Sniper",
    "origin": "London, England"
  },
  "mikalbridges": {
    "wingspan": "2.16m (7'1\")",
    "college": "Villanova",
    "draft": "2018 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "2-Way PlayShot Bully",
    "origin": "Malvern, PA"
  },
  "joshhart": {
    "wingspan": "2.03m (6'8\")",
    "college": "Villanova",
    "draft": "2017 年 第 1 轮第 30 顺位 (总 #30)",
    "build2k": "2-Way Faceup Layup Pro",
    "origin": "Silver Spring, MD"
  },
  "milesmcbride": {
    "wingspan": "2.06m (6'9\")",
    "college": "West Virginia",
    "draft": "2021 年 第 2 轮第 6 顺位 (总 #36)",
    "build2k": "2-Way Shot Hunter",
    "origin": "Cincinnati, OH"
  },
  "victorwembanyama": {
    "wingspan": "2.44m (8'0\")",
    "college": "Metropolitans 92 (France)",
    "draft": "2023 年 状元",
    "build2k": "Backline Post Pro",
    "origin": "Le Chesnay, France"
  },
  "stephoncastle": {
    "wingspan": "2.06m (6'9\")",
    "college": "UConn",
    "draft": "2024 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "2-Way Diming Finisher",
    "origin": "Covington, GA"
  },
  "devinvassell": {
    "wingspan": "2.08m (6'10\")",
    "college": "Florida State",
    "draft": "2020 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "2-Way Playmaking Creator",
    "origin": "Suwanee, GA"
  },
  "julianchampagnie": {
    "wingspan": "2.08m (6'10\")",
    "college": "St. John's",
    "draft": "2022 落选秀",
    "build2k": "2-Way Stretch",
    "origin": "Staten Island, NY"
  },
  "jeremysochan": {
    "wingspan": "2.13m (7'0\")",
    "college": "Baylor",
    "draft": "2022 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "2-Way Crafty Playmaker",
    "origin": "Southampton, England - Country: Poland"
  },
  "nikolajokic": {
    "wingspan": "2.21m (7'3\")",
    "college": "Serbia",
    "draft": "2014 年 第 2 轮第 11 顺位 (总 #41)",
    "build2k": "Triple-Double Threat",
    "origin": "Sombor, Serbia"
  },
  "jamalmurray": {
    "wingspan": "2.01m (6'7\")",
    "college": "Kentucky",
    "draft": "2016 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Crafty Bucket Chaser",
    "origin": "Kitchner, Canada"
  },
  "cameronjohnson": {
    "wingspan": "2.08m (6'10\")",
    "college": "North Carolina",
    "draft": "2019 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "2-Way Crafty Sniper",
    "origin": "Moon Township, PA"
  },
  "aarongordon": {
    "wingspan": "2.13m (7'0\")",
    "college": "Arizona",
    "draft": "2014 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "2-Way Stretch Slammer",
    "origin": "San Jose, CA"
  },
  "christianbraun": {
    "wingspan": "2.01m (6'7\")",
    "college": "Kansas",
    "draft": "2022 年 第 1 轮第 21 顺位 (总 #21)",
    "build2k": "2-Way Off-Ball Cutter",
    "origin": "Overland Park, KS"
  },
  "peytonwatson": {
    "wingspan": "2.11m (6'11\")",
    "college": "UCLA",
    "draft": "2022 年 第 1 轮第 30 顺位 (总 #30)",
    "build2k": "2-Way Sharpshooter",
    "origin": "Long Beach, CA"
  },
  "stephencurry": {
    "wingspan": "1.93m (6'4\")",
    "college": "Davidson",
    "draft": "2009 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Crafty Offensive Engine",
    "origin": "Akron, OH"
  },
  "kristapsporzingis": {
    "wingspan": "2.29m (7'6\")",
    "college": "Latvia",
    "draft": "2015 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "Post-Scoring Stretch",
    "origin": "Ventspils, Latvia"
  },
  "jimmybutler": {
    "wingspan": "2.03m (6'8\")",
    "college": "Marquette",
    "draft": "2011 年 第 1 轮第 30 顺位 (总 #30)",
    "build2k": "2-Way Mid-Paint Playmaker",
    "origin": "Houston, TX"
  },
  "draymondgreen": {
    "wingspan": "2.16m (7'1\")",
    "college": "Michigan State",
    "draft": "2012 年 第 2 轮第 5 顺位 (总 #35)",
    "build2k": "Defensive Playmaker",
    "origin": "Saginaw, MI"
  },
  "brandinpodziemski": {
    "wingspan": "1.98m (6'6\")",
    "college": "Santa Clara",
    "draft": "2023 年 第 1 轮第 19 顺位 (总 #19)",
    "build2k": "Crafty Sniper",
    "origin": "Muskego, WI"
  },
  "yaxellendeborg": {
    "wingspan": "2.24m (7'4\")",
    "college": "Michigan",
    "draft": "2026 落选秀",
    "build2k": "Faceup Rim Rocker",
    "origin": "Waukee, IA"
  },
  "kevindurant": {
    "wingspan": "2.26m (7'5\")",
    "college": "Texas",
    "draft": "2007 年 榜眼",
    "build2k": "Bucket Chaser",
    "origin": "Washington, DC"
  },
  "alperensengun": {
    "wingspan": "2.18m (7'2\")",
    "college": "Turkey",
    "draft": "2021 年 第 1 轮第 16 顺位 (总 #16)",
    "build2k": "Post Bully Facilitator",
    "origin": "Giresun, Turkey"
  },
  "amenthompson": {
    "wingspan": "2.13m (7'0\")",
    "college": "Overtime Elite",
    "draft": "2023 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "2-Way High-Flying Slasher",
    "origin": "Fort Lauderdale, FL"
  },
  "jabarismithjr": {
    "wingspan": "2.16m (7'1\")",
    "college": "Auburn",
    "build2k": "Rim-Rocking Stretch"
  },
  "fredvanvleet": {
    "wingspan": "1.88m (6'2\")",
    "college": "Wichita State",
    "draft": "2016 落选秀",
    "build2k": "2-Way Burner",
    "origin": "Rockford, IL"
  },
  "reedsheppard": {
    "wingspan": "1.91m (6'3\")",
    "college": "Kentucky",
    "draft": "2024 年 探花",
    "build2k": "Iso-Sniping Ball Hawk",
    "origin": "London, KY"
  },
  "cooperflagg": {
    "wingspan": "2.13m (7'0\")",
    "college": "Duke",
    "draft": "2025 年 状元",
    "build2k": "2-Way Mid-Paint Bully",
    "origin": "Newport, ME"
  },
  "kyrieirving": {
    "wingspan": "1.93m (6'4\")",
    "college": "Duke",
    "draft": "2011 年 状元",
    "build2k": "Iso Savant",
    "origin": "Melbourne, Australia - Country: USA"
  },
  "pjwashington": {
    "wingspan": "2.21m (7'3\")",
    "college": "Kentucky",
    "draft": "2019 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "Rim-Rocking Lock",
    "origin": "Frisco, TX"
  },
  "danielgafford": {
    "wingspan": "2.18m (7'2\")",
    "college": "Arkansas",
    "draft": "2019 年 第 2 轮第 8 顺位 (总 #38)",
    "build2k": "2-Way Wing-Running Riser",
    "origin": "El Dorado, AR"
  },
  "maxchristie": {
    "wingspan": "2.06m (6'9\")",
    "college": "Michigan State",
    "draft": "2022 年 第 2 轮第 5 顺位 (总 #35)",
    "build2k": "3 & D Two Guard",
    "origin": "Arlington Heights, IL"
  },
  "khrismiddleton": {
    "wingspan": "2.11m (6'11\")",
    "college": "Texas A&M",
    "draft": "2012 年 第 2 轮第 9 顺位 (总 #39)",
    "build2k": "Physical Mid-Post Maestro",
    "origin": "Charleston, SC"
  },
  "anthonydavis": {
    "wingspan": "2.29m (7'6\")",
    "college": "Kentucky",
    "draft": "2012 年 状元",
    "build2k": "Bruising Backline Riser",
    "origin": "Chicago, IL"
  },
  "traeyoung": {
    "wingspan": "1.91m (6'3\")",
    "college": "Oklahoma",
    "draft": "2018 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "Crafty Offensive Engine",
    "origin": "Lubbock, TX"
  },
  "ajdybantsa": {
    "wingspan": "2.16m (7'1\")",
    "college": "BYU",
    "draft": "2026 落选秀",
    "build2k": "Slashing Middy Ace",
    "origin": "Brockton, MA"
  },
  "alexsarr": {
    "wingspan": "2.24m (7'4\")",
    "college": "Perth Wildcats (NBL, Australia)",
    "draft": "2024 年 榜眼",
    "build2k": "Shot-Erasing Slasher",
    "origin": "Toulouse, France"
  },
  "bilalcoulibaly": {
    "wingspan": "2.18m (7'2\")",
    "college": "Metropolitans 92 (France)",
    "draft": "2023 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "High-Flying Lockdown",
    "origin": "Saint-Cloud, France"
  },
  "carltoncarrington": {
    "wingspan": "2.03m (6'8\")",
    "college": "Pittsburgh",
    "draft": "2024 年 第 1 轮第 14 顺位 (总 #14)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Baltimore, MD"
  },
  "anthonyedwards": {
    "wingspan": "2.06m (6'9\")",
    "college": "Georgia",
    "draft": "2020 年 状元",
    "build2k": "2-Way Slashing Iso Sniper",
    "origin": "Atlanta, GA"
  },
  "lameloball": {
    "wingspan": "2.08m (6'10\")",
    "college": "Illawarra Hawks (Australia)",
    "draft": "2020 年 探花",
    "build2k": "PlayShot Point",
    "origin": "Los Angeles, CA"
  },
  "rudygobert": {
    "wingspan": "2.36m (7'9\")",
    "college": "France",
    "draft": "2013 年 第 1 轮第 27 顺位 (总 #27)",
    "build2k": "Rising Board Enforcer",
    "origin": "Saint-Quentin, France"
  },
  "jadenmcdaniels": {
    "wingspan": "2.13m (7'0\")",
    "college": "Washington",
    "draft": "2020 年 第 1 轮第 28 顺位 (总 #28)",
    "build2k": "2-Way 3-Level Scorer",
    "origin": "Federal Way, WA"
  },
  "dontedivincenzo": {
    "wingspan": "1.98m (6'6\")",
    "college": "Villanova",
    "draft": "2018 年 第 1 轮第 17 顺位 (总 #17)",
    "build2k": "2-Way Off-Screen Shooter",
    "origin": "Newark, DE"
  },
  "joshgreen": {
    "wingspan": "2.08m (6'10\")",
    "college": "Arizona",
    "draft": "2020 年 第 1 轮第 18 顺位 (总 #18)",
    "build2k": "Perimeter Lock",
    "origin": "Sydney, Australia"
  },
  "brandonmiller": {
    "wingspan": "2.16m (7'1\")",
    "college": "Alabama",
    "draft": "2023 年 榜眼",
    "build2k": "Bouncy Iso Sniper",
    "origin": "Antioch, TN"
  },
  "nazreid": {
    "wingspan": "2.21m (7'3\")",
    "college": "LSU",
    "draft": "2019 落选秀",
    "build2k": "Stretch Layup Bully",
    "origin": "Neptune City, NJ"
  },
  "milesbridges": {
    "wingspan": "2.08m (6'10\")",
    "college": "Michigan State",
    "draft": "2018 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "Paint-Scoring Popper",
    "origin": "Flint, MI"
  },
  "tidjanesalaun": {
    "wingspan": "2.18m (7'2\")",
    "college": "Cholet Basket (LNB Pro A, France)",
    "draft": "2024 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "Glass-Cleaning Stretch",
    "origin": "Paris, France"
  },
  "tremann": {
    "wingspan": "1.93m (6'4\")",
    "college": "Florida",
    "draft": "2021 年 第 1 轮第 18 顺位 (总 #18)",
    "build2k": "Crafty Iso Sniper",
    "origin": "Gainesville, FL"
  },
  "nicksmithjr": {
    "wingspan": "2.03m (6'8\")",
    "college": "Arkansas",
    "build2k": "Blow-By Finisher"
  },
  "jamorant": {
    "wingspan": "2.01m (6'7\")",
    "college": "Murray State",
    "draft": "2019 年 榜眼",
    "build2k": "Versatile Slasher",
    "origin": "Dalzell, SC"
  },
  "shaedonsharpe": {
    "wingspan": "2.13m (7'0\")",
    "college": "Kentucky",
    "draft": "2022 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Versatile Slasher",
    "origin": "London, Canada"
  },
  "deniavdija": {
    "wingspan": "2.06m (6'9\")",
    "college": "Maccabi Tel Aviv (Israel)",
    "draft": "2020 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "2-Way Mid-Paint Maestro",
    "origin": "Beit Zera, Israel"
  },
  "jrueholiday": {
    "wingspan": "2.01m (6'7\")",
    "college": "UCLA",
    "draft": "2009 年 第 1 轮第 17 顺位 (总 #17)",
    "build2k": "3 & D Point",
    "origin": "Chatsworth, CA"
  },
  "donovanclingan": {
    "wingspan": "2.31m (7'7\")",
    "college": "UConn",
    "draft": "2024 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Paint-Protecting Riser",
    "origin": "Bristol, CT"
  },
  "toumanicamara": {
    "wingspan": "2.16m (7'1\")",
    "college": "Dayton",
    "draft": "2023 年 第 2 轮第 22 顺位 (总 #52)",
    "build2k": "2-Way Stretch",
    "origin": "Brussels, Belgium"
  },
  "jarenjacksonjr": {
    "wingspan": "2.26m (7'5\")",
    "college": "Michigan State",
    "build2k": "2-Way Post-Up Stretch"
  },
  "cameronboozer": {
    "wingspan": "2.18m (7'2\")",
    "college": "Duke",
    "draft": "2026 落选秀",
    "build2k": "Glass-Cleaning Stretch",
    "origin": "Miami, FL"
  },
  "jeramigrant": {
    "wingspan": "2.21m (7'3\")",
    "college": "Syracuse",
    "draft": "2014 年 第 2 轮第 9 顺位 (总 #39)",
    "build2k": "Hash-Sinking Slasher",
    "origin": "Portland, OR"
  },
  "zachedey": {
    "wingspan": "2.41m (7'11\")",
    "college": "Purdue",
    "draft": "2024 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "Glass Guardian",
    "origin": "Ontario, Canada"
  },
  "jaylenwells": {
    "wingspan": "2.01m (6'7\")",
    "college": "Washington State",
    "draft": "2024 年 第 2 轮第 9 顺位 (总 #39)",
    "build2k": "2-Way Sharpshooter",
    "origin": "Sacramento, CA"
  },
  "kawhileonard": {
    "wingspan": "2.21m (7'3\")",
    "college": "San Diego State",
    "draft": "2011 年 第 1 轮第 15 顺位 (总 #15)",
    "build2k": "2-Way Mid-Post Creator",
    "origin": "Los Angeles, CA"
  },
  "scottiebarnes": {
    "wingspan": "2.21m (7'3\")",
    "college": "Florida State",
    "draft": "2021 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "2-Way Mid-Post Maestro",
    "origin": "West Palm Beach, FL"
  },
  "rjbarrett": {
    "wingspan": "2.08m (6'10\")",
    "college": "Duke",
    "draft": "2019 年 探花",
    "build2k": "2-Way Bullmaker",
    "origin": "Mississauga, Canada"
  },
  "immanuelquickley": {
    "wingspan": "2.03m (6'8\")",
    "college": "Kentucky",
    "draft": "2020 年 第 1 轮第 25 顺位 (总 #25)",
    "build2k": "2-Way Shot Hunter",
    "origin": "Havre de Grace, MD"
  },
  "jakobpoeltl": {
    "wingspan": "2.21m (7'3\")",
    "college": "Utah",
    "draft": "2016 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "Mid-Post Pro",
    "origin": "Vienna, Austria"
  },
  "ochaiagbaji": {
    "wingspan": "2.08m (6'10\")",
    "college": "Kansas",
    "draft": "2022 年 第 1 轮第 14 顺位 (总 #14)",
    "build2k": "Pull-Up Pro",
    "origin": "Kansas City, MO"
  },
  "jamesharden": {
    "wingspan": "2.11m (6'11\")",
    "college": "Arizona State",
    "draft": "2009 年 探花",
    "build2k": "Iso-Scoring Bully",
    "origin": "Los Angeles, CA"
  },
  "brandoningram": {
    "wingspan": "2.21m (7'3\")",
    "college": "Duke",
    "draft": "2016 年 榜眼",
    "build2k": "Iso-Scoring Post Pro",
    "origin": "Kinston, NC"
  },
  "ivicazubac": {
    "wingspan": "2.24m (7'4\")",
    "college": "Croatia",
    "draft": "2016 年 第 2 轮第 2 顺位 (总 #32)",
    "build2k": "2-Way Post Bully",
    "origin": "Mostar, Bosnia and Herzegovina - Country: Croatia"
  },
  "normanpowell": {
    "wingspan": "2.11m (6'11\")",
    "college": "UCLA",
    "draft": "2015 年 第 2 轮第 16 顺位 (总 #46)",
    "build2k": "2-Way Crafty Sniper",
    "origin": "San Diego, CA"
  },
  "gradeydick": {
    "wingspan": "2.06m (6'9\")",
    "college": "Kansas",
    "draft": "2023 年 第 1 轮第 13 顺位 (总 #13)",
    "build2k": "Pull-Up Pro",
    "origin": "Wichita, KS"
  },
  "brooklopez": {
    "wingspan": "2.29m (7'6\")",
    "college": "Stanford",
    "draft": "2008 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "Shot-Erasing Post Bully",
    "origin": "North Hollywood, CA"
  },
  "donovanmitchell": {
    "wingspan": "2.08m (6'10\")",
    "college": "Louisville",
    "draft": "2017 年 第 1 轮第 13 顺位 (总 #13)",
    "build2k": "Inside-Out Combo Guard",
    "origin": "Greenwich, CT"
  },
  "evanmobley": {
    "wingspan": "2.24m (7'4\")",
    "college": "USC",
    "draft": "2021 年 探花",
    "build2k": "Backline Post Pro",
    "origin": "San Diego, CA"
  },
  "dariusgarland": {
    "wingspan": "1.91m (6'3\")",
    "college": "Vanderbilt",
    "draft": "2019 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "Athletic Shot Hunter",
    "origin": "Gary, IN"
  },
  "jarrettallen": {
    "wingspan": "2.26m (7'5\")",
    "college": "Texas",
    "draft": "2017 年 第 1 轮第 22 顺位 (总 #22)",
    "build2k": "2-Way Paint Master",
    "origin": "San Diego, CA"
  },
  "maxstrus": {
    "wingspan": "2.03m (6'8\")",
    "college": "DePaul",
    "draft": "2019 落选秀",
    "build2k": "Gritty Sharpshooter",
    "origin": "Hickory Hills, IL"
  },
  "paolobanchero": {
    "wingspan": "2.16m (7'1\")",
    "college": "Duke",
    "draft": "2022 年 状元",
    "build2k": "Mid-Paint Glass Cleaner",
    "origin": "Seattle, WA"
  },
  "franzwagner": {
    "wingspan": "2.13m (7'0\")",
    "college": "Michigan",
    "draft": "2021 年 第 1 轮第 8 顺位 (总 #8)",
    "build2k": "Mid-Paint Playmaker",
    "origin": "Berlin, Germany"
  },
  "desmondbane": {
    "wingspan": "1.93m (6'4\")",
    "college": "Texas Christian",
    "draft": "2020 年 第 1 轮第 30 顺位 (总 #30)",
    "build2k": "2-Way Crafty Sniper",
    "origin": "Richmond, IN"
  },
  "jalensuggs": {
    "wingspan": "1.98m (6'6\")",
    "college": "Gonzaga",
    "draft": "2021 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "2-Way High-Flying Slasher",
    "origin": "St. Paul, MN"
  },
  "wendellcarterjr": {
    "wingspan": "2.26m (7'5\")",
    "college": "Duke",
    "build2k": "Post-Scoring Stretch"
  },
  "jonathanisaac": {
    "wingspan": "2.16m (7'1\")",
    "college": "Florida State",
    "draft": "2017 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "Defensive Demon",
    "origin": "Naples, FL"
  },
  "tyresehaliburton": {
    "wingspan": "2.03m (6'8\")",
    "college": "Iowa State",
    "draft": "2020 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "Crafty Offensive Engine",
    "origin": "Oshkosh, WI"
  },
  "pascalsiakam": {
    "wingspan": "2.21m (7'3\")",
    "college": "New Mexico State",
    "draft": "2016 年 第 1 轮第 27 顺位 (总 #27)",
    "build2k": "2-Way Post Creator",
    "origin": "Douala, Cameroon"
  },
  "andrewnembhard": {
    "wingspan": "1.98m (6'6\")",
    "college": "Gonzaga",
    "draft": "2022 年 第 2 轮第 1 顺位 (总 #31)",
    "build2k": "3 & D Point",
    "origin": "Aurora, Canada"
  },
  "bennedictmathurin": {
    "wingspan": "2.06m (6'9\")",
    "college": "Arizona",
    "draft": "2022 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "Showmaker",
    "origin": "Montreal, Canada"
  },
  "aaronnesmith": {
    "wingspan": "2.08m (6'10\")",
    "college": "Vanderbilt Commodores",
    "draft": "2020 年 第 1 轮第 14 顺位 (总 #14)",
    "build2k": "3 & D Wing",
    "origin": "Charleston, SC"
  },
  "obitoppin": {
    "wingspan": "2.18m (7'2\")",
    "college": "Dayton Flyers",
    "draft": "2020 年 第 1 轮第 8 顺位 (总 #8)",
    "build2k": "Glass-Cleaning Finisher",
    "origin": "Brooklyn, NY"
  },
  "cadecunningham": {
    "wingspan": "2.13m (7'0\")",
    "college": "Oklahoma State",
    "draft": "2021 年 状元",
    "build2k": "2-Way 3-Level Playmaker",
    "origin": "Arlington, TX"
  },
  "jalenduren": {
    "wingspan": "2.26m (7'5\")",
    "college": "Memphis",
    "draft": "2022 年 第 1 轮第 13 顺位 (总 #13)",
    "build2k": "Board-Enforcing Paint Bully",
    "origin": "Philadelphia, PA"
  },
  "jadenivey": {
    "wingspan": "2.08m (6'10\")",
    "college": "Purdue",
    "draft": "2022 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "Mid-Paint Playmaker",
    "origin": "Mishawaka, IN"
  },
  "ausarthompson": {
    "wingspan": "2.13m (7'0\")",
    "college": "Overtime Elite",
    "draft": "2023 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "2-Way High-Flying Slasher",
    "origin": "Fort Lauderdale, FL"
  },
  "duncanrobinson": {
    "wingspan": "2.16m (7'1\")",
    "college": "Michigan",
    "draft": "2018 落选秀",
    "build2k": "Sharpshooter",
    "origin": "York, ME"
  },
  "devinbooker": {
    "wingspan": "2.03m (6'8\")",
    "college": "Kentucky",
    "draft": "2015 年 第 1 轮第 13 顺位 (总 #13)",
    "build2k": "Crafty Offensive Engine",
    "origin": "Ocean Springs, MS"
  },
  "dejountemurray": {
    "wingspan": "2.08m (6'10\")",
    "college": "Washington",
    "draft": "2016 年 第 1 轮第 29 顺位 (总 #29)",
    "build2k": "2-Way Mid-Paint Creator",
    "origin": "Seattle, WA"
  },
  "bradleybeal": {
    "wingspan": "2.03m (6'8\")",
    "college": "Florida",
    "draft": "2012 年 探花",
    "build2k": "Aerial Laymaker",
    "origin": "St. Louis, MO"
  },
  "dillonbrooks": {
    "wingspan": "1.98m (6'6\")",
    "college": "Oregon",
    "draft": "2017 年 第 2 轮第 15 顺位 (总 #45)",
    "build2k": "2-Way Post Bully",
    "origin": "Mississauga, Canada"
  },
  "graysonallen": {
    "wingspan": "2.01m (6'7\")",
    "college": "Duke",
    "draft": "2018 年 第 1 轮第 21 顺位 (总 #21)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Jacksonville, FL"
  },
  "nickrichards": {
    "wingspan": "2.18m (7'2\")",
    "college": "Kentucky",
    "draft": "2020 年 第 2 轮第 12 顺位 (总 #42)",
    "build2k": "Middy Rim Reaper",
    "origin": "Kingston, Jamaica"
  },
  "jalenjohnson": {
    "wingspan": "2.13m (7'0\")",
    "college": "Duke",
    "draft": "2021 年 第 1 轮第 20 顺位 (总 #20)",
    "build2k": "High-Post Playmaker",
    "origin": "Wausau, WI"
  },
  "dysondaniels": {
    "wingspan": "2.11m (6'11\")",
    "college": "NBA G League Ignite",
    "draft": "2022 年 第 1 轮第 8 顺位 (总 #8)",
    "build2k": "Defensive Playmaker",
    "origin": "Bendigo, Australia"
  },
  "zaccharierisacher": {
    "wingspan": "2.08m (6'10\")",
    "college": "JL Bourg (LNB Pro A, France)",
    "draft": "2024 年 状元",
    "build2k": "2-Way Iso Sniper",
    "origin": "Malaga, Spain - Country: France"
  },
  "nickeilalexanderwalker": {
    "wingspan": "2.08m (6'10\")",
    "college": "Virginia Tech",
    "draft": "2019 年 第 1 轮第 17 顺位 (总 #17)",
    "build2k": "2-Way Sniping Layup Bully",
    "origin": "Toronto, Canada"
  },
  "onyekaokongwu": {
    "wingspan": "2.18m (7'2\")",
    "college": "USC",
    "draft": "2020 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "3-Level Scorer",
    "origin": "Chino Hills, CA"
  },
  "kingstonflemings": {
    "wingspan": "1.93m (6'4\")",
    "college": "Houston",
    "draft": "2026 落选秀",
    "build2k": "Middy Slasher",
    "origin": "San Antonio, TX"
  },
  "domantassabonis": {
    "wingspan": "2.11m (6'11\")",
    "college": "Gonzaga",
    "draft": "2016 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "High-Post Facilitator",
    "origin": "Portland, OR - Country: Lithuania"
  },
  "zachlavine": {
    "wingspan": "2.03m (6'8\")",
    "college": "UCLA",
    "draft": "2014 年 第 1 轮第 13 顺位 (总 #13)",
    "build2k": "Hash-Sinking Slasher",
    "origin": "Renton, WA"
  },
  "demarderozan": {
    "wingspan": "2.06m (6'9\")",
    "college": "Southern California",
    "draft": "2009 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "Mid-Post Bully",
    "origin": "Compton, CA"
  },
  "keeganmurray": {
    "wingspan": "2.11m (6'11\")",
    "college": "Iowa",
    "draft": "2022 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "Shot-Obliterating Lock",
    "origin": "Cedar Rapids, IA"
  },
  "malikmonk": {
    "wingspan": "1.96m (6'5\")",
    "college": "Kentucky",
    "draft": "2017 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "Playmaking 3PT Creator",
    "origin": "Lepanto, AR"
  },
  "dariusacuffjr": {
    "wingspan": "2.01m (6'7\")",
    "college": "Arkansas",
    "draft": "2026 落选秀",
    "build2k": "Bouncy Iso Sniper",
    "origin": "Detroit, MI"
  },
  "zionwilliamson": {
    "wingspan": "2.08m (6'10\")",
    "college": "Duke",
    "draft": "2019 年 状元",
    "build2k": "Paint Bully",
    "origin": "Salisbury, NC"
  },
  "jalengreen": {
    "wingspan": "2.03m (6'8\")",
    "college": "NBA G League Ignite",
    "draft": "2021 年 榜眼",
    "build2k": "Middy Slasher",
    "origin": "Fresno, CA"
  },
  "treymurphyiii": {
    "wingspan": "2.13m (7'0\")",
    "college": "Virginia",
    "build2k": "Bulldozing Bomber"
  },
  "herbertjones": {
    "wingspan": "2.13m (7'0\")",
    "college": "Alabama",
    "draft": "2021 年 第 2 轮第 5 顺位 (总 #35)",
    "build2k": "Wing Warden",
    "origin": "Northport, AL"
  },
  "yvesmissi": {
    "wingspan": "2.18m (7'2\")",
    "college": "Baylor",
    "draft": "2024 年 第 1 轮第 21 顺位 (总 #21)",
    "build2k": "Putback Apex Eraser",
    "origin": "Brussels, Belgium - Country: Cameroon"
  },
  "jordanhawkins": {
    "wingspan": "2.01m (6'7\")",
    "college": "UConn",
    "draft": "2023 年 第 1 轮第 14 顺位 (总 #14)",
    "build2k": "Playmaking 3PT Creator",
    "origin": "Gaithersburg, MD"
  },
  "joshgiddey": {
    "wingspan": "2.03m (6'8\")",
    "college": "Australia",
    "draft": "2021 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "Grab & Go Playmaker",
    "origin": "Melbourne, Australia"
  },
  "cobywhite": {
    "wingspan": "1.96m (6'5\")",
    "college": "North Carolina",
    "draft": "2019 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Shifty Sniper",
    "origin": "Goldsboro, NC"
  },
  "calebwilson": {
    "wingspan": "2.13m (7'0\")",
    "college": "North Carolina",
    "draft": "2026 落选秀",
    "build2k": "2-Way Rim-Rocking Slasher",
    "origin": "Atlanta, GA"
  },
  "matasbuzelis": {
    "wingspan": "2.08m (6'10\")",
    "college": "NBA G League Ignite",
    "draft": "2024 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "3-Level Shot Eraser",
    "origin": "Hinsdale, IL - Country: Lithuania"
  },
  "trejones": {
    "wingspan": "1.93m (6'4\")",
    "college": "Duke",
    "draft": "2020 年 第 2 轮第 11 顺位 (总 #41)",
    "build2k": "Middy Scooper",
    "origin": "Saint Paul, MN"
  },
  "patrickwilliams": {
    "wingspan": "2.11m (6'11\")",
    "college": "Florida State",
    "draft": "2020 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "2-Way Stretch",
    "origin": "Charlotte, NC"
  },
  "camthomas": {
    "wingspan": "2.01m (6'7\")",
    "college": "LSU",
    "draft": "2021 年 第 1 轮第 27 顺位 (总 #27)",
    "build2k": "Crafty Laymaker",
    "origin": "Yokosuka, Japan - Country: USA"
  },
  "nicclaxton": {
    "wingspan": "2.21m (7'3\")",
    "college": "Georgia",
    "draft": "2019 年 第 2 轮第 1 顺位 (总 #31)",
    "build2k": "Switch Defender",
    "origin": "Greenville, SC"
  },
  "mikelbrownjr": {
    "wingspan": "2.03m (6'8\")",
    "college": "Louisville",
    "build2k": "Hash-Sinking Slasher"
  },
  "michaelporterjr": {
    "wingspan": "2.13m (7'0\")",
    "college": "Missouri",
    "build2k": "Sniping Layup Bully"
  },
  "noahclowney": {
    "wingspan": "2.18m (7'2\")",
    "college": "Alabama",
    "draft": "2023 年 第 1 轮第 21 顺位 (总 #21)",
    "build2k": "Rim-Wrecking Stretch",
    "origin": "Roebuck, SC"
  },
  "laurimarkkanen": {
    "wingspan": "2.11m (6'11\")",
    "college": "Arizona",
    "draft": "2017 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Post Bully Sniper",
    "origin": "Vantaa, Finland"
  },
  "darrynpeterson": {
    "wingspan": "2.08m (6'10\")",
    "college": "Kansas",
    "draft": "2026 落选秀",
    "build2k": "High-Flying Slasher",
    "origin": "Canton, OH"
  },
  "keyontegeorge": {
    "wingspan": "1.96m (6'5\")",
    "college": "Baylor",
    "draft": "2023 年 第 1 轮第 16 顺位 (总 #16)",
    "build2k": "Crafty Iso Sniper",
    "origin": "Lewisville, TX"
  },
  "taylorhendricks": {
    "wingspan": "2.16m (7'1\")",
    "college": "UCF",
    "draft": "2023 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "Crafty Stretch",
    "origin": "Fort Lauderdale, FL"
  },
  "kylefilipowski": {
    "wingspan": "2.11m (6'11\")",
    "college": "Duke",
    "draft": "2024 年 第 2 轮第 2 顺位 (总 #32)",
    "build2k": "Rim-Running Cleaner",
    "origin": "Wilbraham, MA"
  },
  "codywilliams": {
    "wingspan": "2.16m (7'1\")",
    "college": "Colorado",
    "draft": "2024 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "Mid-Paint Creator",
    "origin": "Gilbert, AZ"
  },
  "tyranstokes": {
    "college": "Notre Dame HS (CA)",
    "draft": "2027 落选秀",
    "origin": "Louisville, KY"
  },
  "cameronwilliams": {
    "college": "Duke",
    "draft": "2027 落选秀",
    "origin": "Goodyear, AZ"
  },
  "brandonmccoyjr": {
    "college": "St. John Bosco HS (CA)",
    "draft": "2027 落选秀",
    "origin": "Oakland, CA"
  },
  "calebholt": {
    "college": "Prolific Prep (FL)",
    "draft": "2027 落选秀",
    "origin": "New Market, AL"
  },
  "malikbeasley": {
    "college": "Florida State",
    "draft": "2016 年 第 1 轮第 19 顺位 (总 #19)",
    "origin": "Alpharetta, GA"
  },
  "clintcapela": {
    "wingspan": "2.26m (7'5\")",
    "college": "Switzerland",
    "draft": "2014 年 第 1 轮第 25 顺位 (总 #25)",
    "build2k": "Board-Crashing Anchor",
    "origin": "Geneva, Switzerland"
  },
  "garypaytonii": {
    "wingspan": "2.03m (6'8\")",
    "college": "Oregon State",
    "build2k": "2-Way Aerial Laymaker"
  },
  "tyusjones": {
    "wingspan": "1.96m (6'5\")",
    "college": "Duke",
    "draft": "2015 年 第 1 轮第 24 顺位 (总 #24)",
    "build2k": "Playmaking Layup Pro",
    "origin": "Burnsville, MN"
  },
  "nicolasbatum": {
    "wingspan": "2.16m (7'1\")",
    "college": "Le Mans (Pro A, France)",
    "draft": "2008 年 第 1 轮第 25 顺位 (总 #25)",
    "build2k": "2-Way Stretch Dimer",
    "origin": "Lisieux, France"
  },
  "larrynancejr": {
    "wingspan": "2.18m (7'2\")",
    "college": "Wyoming",
    "build2k": "Rim-Rocking Bandit"
  },
  "samhauser": {
    "wingspan": "2.06m (6'9\")",
    "college": "Virginia",
    "draft": "2021 落选秀",
    "build2k": "Sharpshooter",
    "origin": "Green Bay, WI"
  },
  "lukagarza": {
    "wingspan": "2.18m (7'2\")",
    "college": "Iowa",
    "draft": "2021 年 第 2 轮第 22 顺位 (总 #52)",
    "build2k": "Board-Crashing Stretch",
    "origin": "Washington, DC"
  },
  "baylorscheierman": {
    "wingspan": "2.03m (6'8\")",
    "college": "Creighton",
    "draft": "2024 年 第 1 轮第 30 顺位 (总 #30)",
    "build2k": "Wing-Running Sharpshooter",
    "origin": "Aurora, NE"
  },
  "hugogonzalez": {
    "wingspan": "2.11m (6'11\")",
    "college": "Spain",
    "draft": "2025 年 第 1 轮第 28 顺位 (总 #28)",
    "build2k": "2-Way Sharpshooter",
    "origin": "Madrid, Spain"
  },
  "mikeconley": {
    "wingspan": "1.98m (6'6\")",
    "college": "Ohio State",
    "draft": "2007 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "Defensive Playmaker",
    "origin": "Fayetteville, AR"
  },
  "jordanwalsh": {
    "wingspan": "2.18m (7'2\")",
    "college": "Arkansas",
    "build2k": "2-Way Stretch"
  },
  "ronharperjr": {
    "wingspan": "2.06m (6'9\")",
    "college": "Rutgers",
    "build2k": "Perimeter Shot Hunter"
  },
  "landryshamet": {
    "wingspan": "2.01m (6'7\")",
    "college": "Wichita State",
    "draft": "2018 年 第 1 轮第 26 顺位 (总 #26)",
    "build2k": "Playmaking 3PT Creator",
    "origin": "Kansas City, MO"
  },
  "josealvarado": {
    "wingspan": "1.85m (6'1\")",
    "college": "Georgia Tech",
    "draft": "2021 落选秀",
    "build2k": "Pesky Perimeter Lock",
    "origin": "Brooklyn, NY"
  },
  "jordanclarkson": {
    "wingspan": "2.03m (6'8\")",
    "college": "Missouri",
    "draft": "2014 年 第 2 轮第 16 顺位 (总 #46)",
    "build2k": "Dribble Technician",
    "origin": "Tampa, FL - Country: Philippines"
  },
  "andredrummond": {
    "wingspan": "2.29m (7'6\")",
    "college": "Connecticut",
    "draft": "2012 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "Board-Hunting Stretch Riser",
    "origin": "Mount Vernon, NY"
  },
  "tylerkolek": {
    "wingspan": "1.91m (6'3\")",
    "college": "Marquette",
    "draft": "2024 年 第 2 轮第 4 顺位 (总 #34)",
    "build2k": "2-Way Crafty Sharpshooter",
    "origin": "Cumberland, RI"
  },
  "mohameddiawara": {
    "wingspan": "2.24m (7'4\")",
    "college": "France",
    "draft": "2025 年 第 2 轮第 21 顺位 (总 #51)",
    "build2k": "Rim-Rocking Stretch",
    "origin": "Paris, France"
  },
  "pacomedadiet": {
    "wingspan": "2.06m (6'9\")",
    "college": "Ratiopharm Ulm (BBL, Germany)",
    "draft": "2024 年 第 1 轮第 25 顺位 (总 #25)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Aubagne, France"
  },
  "vjedgecombe": {
    "wingspan": "2.03m (6'8\")",
    "college": "Baylor",
    "draft": "2025 年 探花",
    "build2k": "Middy Slasher",
    "origin": "Bimini, Bahamas"
  },
  "anferneesimons": {
    "wingspan": "2.06m (6'9\")",
    "college": "IMG Academy (FL)",
    "draft": "2018 年 第 1 轮第 24 顺位 (总 #24)",
    "build2k": "Hash-Sinking Slasher",
    "origin": "Altamonte Springs, FL"
  },
  "deanwade": {
    "wingspan": "2.08m (6'10\")",
    "college": "Kansas State",
    "draft": "2019 落选秀",
    "build2k": "2-Way Masher",
    "origin": "Wichita, KS"
  },
  "adembona": {
    "wingspan": "2.13m (7'0\")",
    "college": "UCLA",
    "draft": "2024 年 第 2 轮第 11 顺位 (总 #41)",
    "build2k": "Apex Eraser",
    "origin": "Lagos, Nigeria - Country: Turkey"
  },
  "kentaviouscaldwellpope": {
    "wingspan": "2.03m (6'8\")",
    "college": "Georgia",
    "draft": "2013 年 第 1 轮第 8 顺位 (总 #8)",
    "build2k": "2-Way Sharpshooter",
    "origin": "Thomaston, GA"
  },
  "justinedwards": {
    "wingspan": "2.08m (6'10\")",
    "college": "Kentucky",
    "draft": "2024 落选秀",
    "build2k": "Iso-Sniping Ball Hawk",
    "origin": "Philadelphia, PA"
  },
  "dominickbarlow": {
    "wingspan": "2.16m (7'1\")",
    "college": "St. Joseph's Prep",
    "draft": "2022 落选秀",
    "build2k": "Off-Ball Cutter",
    "origin": "Dumont, NJ"
  },
  "collinmurrayboyles": {
    "wingspan": "2.16m (7'1\")",
    "college": "South Carolina",
    "draft": "2025 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "Ball-Hawking Laymaker",
    "origin": "Columbia, SC"
  },
  "jamalshead": {
    "wingspan": "1.91m (6'3\")",
    "college": "Houston",
    "draft": "2024 年 第 2 轮第 15 顺位 (总 #45)",
    "build2k": "Open-Lane Burner",
    "origin": "Austin, TX"
  },
  "jakobewalter": {
    "wingspan": "2.08m (6'10\")",
    "college": "Baylor",
    "draft": "2024 年 第 1 轮第 19 顺位 (总 #19)",
    "build2k": "Ball-Hawking Bomber",
    "origin": "McKinney, TX"
  },
  "jamisonbattle": {
    "wingspan": "2.11m (6'11\")",
    "college": "Ohio State",
    "draft": "2024 落选秀",
    "build2k": "Sharpshooter",
    "origin": "Robbinsdale, MN"
  },
  "kyleanderson": {
    "wingspan": "2.21m (7'3\")",
    "college": "UCLA",
    "draft": "2014 年 第 1 轮第 30 顺位 (总 #30)",
    "build2k": "2-Way Playmaking Glider",
    "origin": "New York, NY"
  },
  "traycejacksondavis": {
    "wingspan": "2.13m (7'0\")",
    "college": "Indiana",
    "draft": "2023 年 第 2 轮第 27 顺位 (总 #57)",
    "build2k": "Rim-Running Hammer",
    "origin": "Greenwood, IN"
  },
  "treyjemisoniii": {
    "wingspan": "2.18m (7'2\")",
    "college": "Alabama-Birmingham",
    "build2k": "Ball-Snatching Rim Rocker"
  },
  "juliusrandle": {
    "wingspan": "2.13m (7'0\")",
    "college": "Kentucky",
    "draft": "2014 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Post Bully",
    "origin": "Dallas, TX"
  },
  "egordemin": {
    "wingspan": "2.08m (6'10\")",
    "college": "BYU",
    "draft": "2025 年 第 1 轮第 8 顺位 (总 #8)",
    "build2k": "Playmaking 3PT Creator",
    "origin": "Moscow, Russia"
  },
  "nolantraore": {
    "wingspan": "2.03m (6'8\")",
    "college": "France",
    "draft": "2025 年 第 1 轮第 19 顺位 (总 #19)",
    "build2k": "Open-Lane Burner",
    "origin": "Creteil, France"
  },
  "keonellis": {
    "wingspan": "2.06m (6'9\")",
    "college": "Alabama",
    "draft": "2022 落选秀",
    "build2k": "Pesky Perimeter Lock",
    "origin": "Leesburg, FL"
  },
  "dayronsharpe": {
    "wingspan": "2.13m (7'0\")",
    "college": "North Carolina",
    "draft": "2021 年 第 1 轮第 29 顺位 (总 #29)",
    "build2k": "Ball Snatcher",
    "origin": "Greenville, NC"
  },
  "dannywolf": {
    "wingspan": "2.18m (7'2\")",
    "college": "Michigan",
    "draft": "2025 年 第 1 轮第 27 顺位 (总 #27)",
    "build2k": "Break-Starting Stretch",
    "origin": "Glencoe, IL"
  },
  "terancemann": {
    "wingspan": "2.03m (6'8\")",
    "college": "Florida State",
    "draft": "2019 年 第 2 轮第 18 顺位 (总 #48)",
    "build2k": "3-Level Facilitator",
    "origin": "Lowell, MA"
  },
  "ryanrollins": {
    "wingspan": "2.08m (6'10\")",
    "college": "Toledo",
    "draft": "2022 年 第 2 轮第 14 顺位 (总 #44)",
    "build2k": "Athletic Iso Sniper",
    "origin": "Detroit, MI"
  },
  "kevinporterjr": {
    "wingspan": "2.06m (6'9\")",
    "college": "Southern California",
    "build2k": "Bouncy Middy Ball Hawk"
  },
  "kelelware": {
    "wingspan": "2.26m (7'5\")",
    "college": "Indiana",
    "draft": "2024 年 第 1 轮第 15 顺位 (总 #15)",
    "build2k": "Inside-Out Board Hunter",
    "origin": "North Little Rock, AR"
  },
  "carislevert": {
    "wingspan": "2.08m (6'10\")",
    "college": "Michigan",
    "draft": "2016 年 第 1 轮第 20 顺位 (总 #20)",
    "build2k": "Point-Fading Wizard",
    "origin": "Columbus, OH"
  },
  "ousmanedieng": {
    "wingspan": "2.16m (7'1\")",
    "college": "France",
    "draft": "2022 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Villeneuve-sur-Lot, France"
  },
  "garytrentjr": {
    "wingspan": "2.06m (6'9\")",
    "college": "Duke",
    "build2k": "Sharpshooter"
  },
  "ajgreen": {
    "wingspan": "2.01m (6'7\")",
    "college": "Northern Iowa",
    "draft": "2022 落选秀",
    "build2k": "Sharpshooter",
    "origin": "Cedar Falls, IA"
  },
  "sammerrill": {
    "wingspan": "1.96m (6'5\")",
    "college": "Utah State",
    "draft": "2020 年 第 2 轮第 30 顺位 (总 #60)",
    "build2k": "Deep-Range Dimer",
    "origin": "Salt Lake City, UT"
  },
  "jaylontyson": {
    "wingspan": "2.03m (6'8\")",
    "college": "California",
    "draft": "2024 年 第 1 轮第 20 顺位 (总 #20)",
    "build2k": "Shifty Sniper",
    "origin": "Plano, TX"
  },
  "thomasbryant": {
    "wingspan": "2.29m (7'6\")",
    "college": "Indiana",
    "draft": "2017 年 第 2 轮第 12 顺位 (总 #42)",
    "build2k": "Stretch Five",
    "origin": "Rochester, NY"
  },
  "mariohezonja": {
    "wingspan": "2.13m (7'0\")",
    "college": "Croatia",
    "build2k": "Shifty Sniper"
  },
  "craigporterjr": {
    "wingspan": "1.96m (6'5\")",
    "college": "Wichita State",
    "build2k": "Chaos Trigger"
  },
  "naeqwantomlin": {
    "wingspan": "2.16m (7'1\")",
    "college": "Memphis",
    "draft": "2024 落选秀",
    "build2k": "2-Way Rim-Rocking Eraser",
    "origin": "New York, NY"
  },
  "tyreseproctor": {
    "wingspan": "2.01m (6'7\")",
    "college": "Duke",
    "draft": "2025 年 第 2 轮第 19 顺位 (总 #49)",
    "build2k": "Combo Guard",
    "origin": "Canberra, Australia"
  },
  "tjmcconnell": {
    "wingspan": "1.88m (6'2\")",
    "college": "Arizona",
    "draft": "2015 落选秀",
    "build2k": "2-Way Mid-Paint Maestro",
    "origin": "Pittsburgh, PA"
  },
  "jaracewalker": {
    "wingspan": "2.21m (7'3\")",
    "college": "Houston",
    "draft": "2023 年 第 1 轮第 8 顺位 (总 #8)",
    "build2k": "Poster Dunker",
    "origin": "Susquehanna, PA"
  },
  "jayhuff": {
    "wingspan": "2.26m (7'5\")",
    "college": "Virginia",
    "draft": "2021 落选秀",
    "build2k": "Shot-Erasing Stretch",
    "origin": "Durham, NC"
  },
  "quentonjackson": {
    "wingspan": "2.03m (6'8\")",
    "college": "Texas",
    "draft": "2022 落选秀",
    "build2k": "Deep-Range Dimer",
    "origin": "Los Angeles, CA"
  },
  "bensheppard": {
    "wingspan": "2.03m (6'8\")",
    "college": "Belmont",
    "draft": "2023 年 第 1 轮第 26 顺位 (总 #26)",
    "build2k": "2-Way Sharpshooter",
    "origin": "Atlanta, GA"
  },
  "kobebrown": {
    "wingspan": "2.16m (7'1\")",
    "college": "Missouri",
    "draft": "2023 年 第 1 轮第 30 顺位 (总 #30)",
    "build2k": "Crafty Stretch Dimer",
    "origin": "Hunstville, AL"
  },
  "johnnyfurphy": {
    "wingspan": "2.03m (6'8\")",
    "college": "Kansas",
    "draft": "2024 年 第 2 轮第 5 顺位 (总 #35)",
    "build2k": "Glass-Cleaning Sniper",
    "origin": "Melbourne, Australia"
  },
  "nicolasclaxton": {
    "wingspan": "2.21m (7'3\")",
    "college": "Georgia",
    "build2k": "Switch Defender"
  },
  "jalensmith": {
    "wingspan": "2.18m (7'2\")",
    "college": "Maryland Terrapins",
    "draft": "2020 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "Stretch Riser",
    "origin": "Baltimore, MD"
  },
  "zachcollins": {
    "wingspan": "2.16m (7'1\")",
    "college": "Gonzaga",
    "draft": "2017 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "Post-Scoring Stretch",
    "origin": "Las Vegas, NV"
  },
  "isaacokoro": {
    "wingspan": "2.06m (6'9\")",
    "college": "Auburn",
    "draft": "2020 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "2-Way Silky Iso Sniper",
    "origin": "Atlanta, GA"
  },
  "leonardmiller": {
    "wingspan": "2.18m (7'2\")",
    "college": "NBA G League Ignite",
    "draft": "2023 年 第 2 轮第 3 顺位 (总 #33)",
    "build2k": "Off-Ball Cutter",
    "origin": "Fort Erie, Canada"
  },
  "robertdillingham": {
    "wingspan": "1.91m (6'3\")",
    "college": "Kentucky",
    "build2k": "Open-Lane Burner"
  },
  "noaessengue": {
    "wingspan": "2.16m (7'1\")",
    "college": "France",
    "draft": "2025 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "Rim-Running Hammer",
    "origin": "Orleans, France"
  },
  "danissjenkins": {
    "wingspan": "2.03m (6'8\")",
    "college": "St. John's",
    "draft": "2024 落选秀",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Dallas, TX"
  },
  "johncollins": {
    "wingspan": "2.11m (6'11\")",
    "college": "Wake Forest",
    "draft": "2017 年 第 1 轮第 19 顺位 (总 #19)",
    "build2k": "Stretch Paint Master",
    "origin": "Layton, UT"
  },
  "isaiahjoe": {
    "wingspan": "2.03m (6'8\")",
    "college": "Arkansas",
    "draft": "2020 年 第 2 轮第 19 顺位 (总 #49)",
    "build2k": "Crafty Sharpshooter",
    "origin": "Fort Smith, AR"
  },
  "paulreed": {
    "wingspan": "2.18m (7'2\")",
    "college": "DePaul",
    "draft": "2020 年 第 2 轮第 28 顺位 (总 #58)",
    "build2k": "Disruptive Board Crasher",
    "origin": "Orlando, FL"
  },
  "ronholland": {
    "wingspan": "2.11m (6'11\")",
    "college": "NBA G League Ignite",
    "build2k": "2-Way Break Leader"
  },
  "javontegreen": {
    "wingspan": "2.13m (7'0\")",
    "college": "Radford",
    "draft": "2015 落选秀",
    "build2k": "High-Flying Bandit",
    "origin": "Petersburg, VA"
  },
  "kevinhuerter": {
    "wingspan": "2.03m (6'8\")",
    "college": "Maryland",
    "draft": "2018 年 第 1 轮第 19 顺位 (总 #19)",
    "build2k": "Crafty Iso Sniper",
    "origin": "Albany, NY"
  },
  "bobbyportisjr": {
    "wingspan": "2.18m (7'2\")",
    "college": "Arkansas",
    "draft": "2015 年 第 1 轮第 22 顺位 (总 #22)",
    "build2k": "Post-Scoring Stretch",
    "origin": "Little Rock, AR"
  },
  "timhardawayjr": {
    "wingspan": "2.01m (6'7\")",
    "college": "Michigan",
    "build2k": "Crafty Sharpshooter"
  },
  "pellelarsson": {
    "wingspan": "2.03m (6'8\")",
    "college": "Arizona",
    "build2k": "Mid-Paint Pro"
  },
  "klaythompson": {
    "wingspan": "2.06m (6'9\")",
    "college": "Washington State",
    "draft": "2011 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "2-Way Sharpshooter",
    "origin": "Los Angeles, CA"
  },
  "simonefontecchio": {
    "wingspan": "2.11m (6'11\")",
    "college": "Italy",
    "build2k": "Crafty Sharpshooter"
  },
  "drusmith": {
    "wingspan": "1.98m (6'6\")",
    "college": "Missouri",
    "draft": "2021 落选秀",
    "build2k": "2-Way Dribble Tech",
    "origin": "Evansville, IN"
  },
  "myrongardner": {
    "wingspan": "2.06m (6'9\")",
    "college": "Arkansas-Little Rock",
    "draft": "2023 落选秀",
    "build2k": "Glass-Cleaning Sniper",
    "origin": "Detroit, MI"
  },
  "anthonyblack": {
    "wingspan": "2.03m (6'8\")",
    "college": "Arkansas",
    "draft": "2023 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "2-Way Crafty Iso Sniper",
    "origin": "Coppell, TX"
  },
  "nikolavucevic": {
    "wingspan": "2.26m (7'5\")",
    "college": "Southern California",
    "draft": "2011 年 第 1 轮第 16 顺位 (总 #16)",
    "build2k": "Triple-Double Threat",
    "origin": "Morges, Switzerland - Country: Montenegro"
  },
  "tristandasilva": {
    "wingspan": "2.08m (6'10\")",
    "college": "Colorado",
    "build2k": "Catch & Shoot Sniper"
  },
  "gogabitadze": {
    "wingspan": "2.18m (7'2\")",
    "college": "Budućnost (Prva A Liga, Montenegro)",
    "draft": "2019 年 第 1 轮第 18 顺位 (总 #18)",
    "build2k": "Shot-Erasing Tip-In Bully",
    "origin": "Sagarejo, Georgia"
  },
  "noahpenda": {
    "wingspan": "2.13m (7'0\")",
    "college": "France",
    "draft": "2025 年 第 2 轮第 2 顺位 (总 #32)",
    "build2k": "2-Way Stretch",
    "origin": "Paris, France"
  },
  "jevoncarter": {
    "wingspan": "1.93m (6'4\")",
    "college": "West Virginia",
    "draft": "2018 年 第 2 轮第 2 顺位 (总 #32)",
    "build2k": "2-Way Sharpshooter",
    "origin": "Maywood, IL"
  },
  "jamalcain": {
    "wingspan": "2.11m (6'11\")",
    "college": "Oakland",
    "draft": "2022 落选秀",
    "build2k": "Crafty Sniper",
    "origin": "Pontiac, MI"
  },
  "cjmccollum": {
    "wingspan": "1.98m (6'6\")",
    "college": "Lehigh",
    "draft": "2013 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Canton, OH"
  },
  "luguentzdort": {
    "wingspan": "2.06m (6'9\")",
    "college": "Arizona State",
    "draft": "2019 落选秀",
    "build2k": "2-Way Middy Posterizer",
    "origin": "Montreal, Canada"
  },
  "aaronwiggins": {
    "wingspan": "2.08m (6'10\")",
    "college": "Maryland",
    "draft": "2021 年 第 2 轮第 25 顺位 (总 #55)",
    "build2k": "Wing-Running Sharpshooter",
    "origin": "High Point, NC"
  },
  "jocklandale": {
    "wingspan": "2.21m (7'3\")",
    "college": "Australia",
    "draft": "2018 落选秀",
    "build2k": "Post-Scoring Stretch",
    "origin": "Melbourne, Australia"
  },
  "devincarter": {
    "wingspan": "2.06m (6'9\")",
    "college": "Providence",
    "draft": "2024 年 第 1 轮第 13 顺位 (总 #13)",
    "build2k": "High-Flying Slasher",
    "origin": "Miami, FL"
  },
  "buddyhield": {
    "wingspan": "2.06m (6'9\")",
    "college": "Oklahoma",
    "draft": "2016 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "Shifty Sniper",
    "origin": "Freeport, Bahamas"
  },
  "asanewell": {
    "wingspan": "2.26m (6'17\")",
    "college": "Georgia",
    "draft": "2025 年 第 1 轮第 23 顺位 (总 #23)",
    "build2k": "Rim-Wrecking Stretch",
    "origin": "Atlanta, GA"
  },
  "konknueppel": {
    "wingspan": "1.98m (6'6\")",
    "college": "Duke",
    "draft": "2025 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "Crafty Diming Sniper",
    "origin": "Milwaukee, WI"
  },
  "ryankalkbrenner": {
    "wingspan": "2.26m (7'5\")",
    "college": "Creighton",
    "draft": "2025 年 第 2 轮第 4 顺位 (总 #34)",
    "build2k": "Tip-In Shot Eraser",
    "origin": "St. Louis, MO"
  },
  "moussadiabate": {
    "wingspan": "2.18m (7'2\")",
    "college": "Michigan",
    "draft": "2022 年 第 2 轮第 13 顺位 (总 #43)",
    "build2k": "Board-Crashing Cutter",
    "origin": "Paris, France"
  },
  "royceoneale": {
    "wingspan": "2.08m (6'10\")",
    "college": "Baylor",
    "draft": "2015 落选秀",
    "build2k": "2-Way Stretch",
    "origin": "Killeen, TX"
  },
  "dennisschroder": {
    "wingspan": "2.03m (6'8\")",
    "college": "SG Braunschweig (ProB, Germany)",
    "draft": "2013 年 第 1 轮第 17 顺位 (总 #17)",
    "build2k": "Open-Lane Burner",
    "origin": "Braunschweig, Germany"
  },
  "sionjames": {
    "wingspan": "2.01m (6'7\")",
    "college": "Duke",
    "build2k": "Catch & Shoot Sniper"
  },
  "grantwilliams": {
    "wingspan": "2.08m (6'10\")",
    "college": "Tennessee",
    "draft": "2019 年 第 1 轮第 22 顺位 (总 #22)",
    "build2k": "Stretch Four",
    "origin": "Houston, TX"
  },
  "alexandresarr": {
    "wingspan": "2.24m (7'4\")",
    "college": "Perth Wildcats (NBL, Australia)",
    "build2k": "Shot-Erasing Slasher"
  },
  "kyshawngeorge": {
    "wingspan": "2.08m (6'10\")",
    "college": "Miami",
    "draft": "2024 年 第 1 轮第 24 顺位 (总 #24)",
    "build2k": "Crafty Stretch",
    "origin": "Monthey, Switzerland"
  },
  "trejohnson": {
    "wingspan": "2.08m (6'10\")",
    "college": "Texas",
    "draft": "2025 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Dallas, TX"
  },
  "willriley": {
    "wingspan": "2.06m (6'9\")",
    "college": "Illinois",
    "draft": "2025 年 第 1 轮第 21 顺位 (总 #21)",
    "build2k": "Blow-By Finisher",
    "origin": "Kitchener, Canada"
  },
  "deandreayton": {
    "wingspan": "2.29m (7'6\")",
    "college": "Arizona",
    "draft": "2018 年 状元",
    "build2k": "Middy Bullmasher",
    "origin": "Nassau, Bahamas"
  },
  "justinchampagnie": {
    "wingspan": "2.08m (6'10\")",
    "college": "Pittsburgh",
    "draft": "2021 落选秀",
    "build2k": "2-Way Middy Crasher",
    "origin": "Staten Island, NY"
  },
  "jamirwatkins": {
    "wingspan": "2.11m (6'11\")",
    "college": "Florida State",
    "draft": "2025 年 第 2 轮第 13 顺位 (总 #43)",
    "build2k": "Ball-Hawking Slasher",
    "origin": "Trenton, NJ"
  },
  "marvinbagleyiii": {
    "wingspan": "2.16m (7'1\")",
    "college": "Duke",
    "build2k": "Possession Extender"
  },
  "julianstrawther": {
    "wingspan": "2.06m (6'9\")",
    "college": "Gonzaga",
    "draft": "2023 年 第 1 轮第 29 顺位 (总 #29)",
    "build2k": "2-Way Iso Sniper",
    "origin": "Las Vegas, NV"
  },
  "spencerjones": {
    "wingspan": "2.11m (6'11\")",
    "college": "Stanford",
    "draft": "2024 落选秀",
    "build2k": "Stretch Four",
    "origin": "Shawnee Mission, KS"
  },
  "kjsimpson": {
    "wingspan": "1.96m (6'5\")",
    "college": "Colorado",
    "draft": "2024 年 第 2 轮第 12 顺位 (总 #42)",
    "build2k": "Shifty Thief",
    "origin": "West Hills, CA"
  },
  "lonniewalkeriv": {
    "wingspan": "2.11m (6'11\")",
    "college": "Miami (FL)",
    "build2k": "Middy Ace"
  },
  "zekennaji": {
    "wingspan": "2.18m (7'2\")",
    "college": "Arizona",
    "draft": "2020 年 第 1 轮第 22 顺位 (总 #22)",
    "build2k": "Athlete",
    "origin": "Hopkins, MN"
  },
  "daronholmesii": {
    "wingspan": "2.16m (7'1\")",
    "college": "Dayton",
    "build2k": "Rim-Running Stretch"
  },
  "ayodosunmu": {
    "wingspan": "2.08m (6'10\")",
    "college": "Illinois",
    "draft": "2021 年 第 2 轮第 8 顺位 (总 #38)",
    "build2k": "Crafty Sharpshooter",
    "origin": "Chicago, IL"
  },
  "terrenceshannonjr": {
    "wingspan": "2.03m (6'8\")",
    "college": "Illinois",
    "build2k": "Hash-Sinking Slasher"
  },
  "nahshonhyland": {
    "wingspan": "2.06m (6'9\")",
    "college": "VCU",
    "build2k": "Perimeter Shot Hunter"
  },
  "treylyles": {
    "wingspan": "2.18m (7'2\")",
    "college": "Kentucky",
    "draft": "2015 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "Glass-Cleaning Stretch",
    "origin": "Saskatoon, Canada"
  },
  "jonathankuminga": {
    "wingspan": "2.11m (6'11\")",
    "college": "NBA G League Ignite",
    "draft": "2021 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Blow-By Finisher",
    "origin": "Kinshasa, Democratic Republic of the Congo"
  },
  "jaylenclark": {
    "wingspan": "2.06m (6'9\")",
    "college": "UCLA",
    "draft": "2023 年 第 2 轮第 23 顺位 (总 #53)",
    "build2k": "Pressure Cooker",
    "origin": "Corona, CA"
  },
  "joanberinger": {
    "wingspan": "2.26m (7'5\")",
    "college": "France",
    "draft": "2025 年 第 1 轮第 17 顺位 (总 #17)",
    "build2k": "Rim-Wrecking Crasher",
    "origin": "Selestat, France"
  },
  "ajaymitchell": {
    "wingspan": "1.98m (6'6\")",
    "college": "UC Santa Barbara",
    "draft": "2024 年 第 2 轮第 8 顺位 (总 #38)",
    "build2k": "2-Way Crafty Layup Pro",
    "origin": "Liege, Belgium"
  },
  "jaylinwilliams": {
    "wingspan": "2.16m (7'1\")",
    "college": "Arkansas",
    "draft": "2022 年 第 2 轮第 4 顺位 (总 #34)",
    "build2k": "Glass-Cleaning Stretch",
    "origin": "Fort Smith, AR"
  },
  "kenrichwilliams": {
    "wingspan": "2.01m (6'7\")",
    "college": "TCU",
    "draft": "2018 落选秀",
    "build2k": "2-Way Stretch",
    "origin": "Waco, TX"
  },
  "adaymara": {
    "wingspan": "2.29m (7'6\")",
    "college": "Michigan",
    "draft": "2026 落选秀",
    "build2k": "Rim-Protecting Dimer",
    "origin": "Zaragoza, Spain"
  },
  "nikolatopic": {
    "wingspan": "1.98m (6'6\")",
    "college": "Crvena zvezda (KLS, Serbia)",
    "draft": "2024 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "Floor General",
    "origin": "Novi Sad, Serbia"
  },
  "thomassorber": {
    "wingspan": "2.29m (7'6\")",
    "college": "Georgetown",
    "draft": "2025 年 第 1 轮第 15 顺位 (总 #15)",
    "build2k": "Showmaker",
    "origin": "Trenton, NJ"
  },
  "bennettstirtz": {
    "wingspan": "1.98m (6'6\")",
    "college": "Iowa",
    "draft": "2026 落选秀",
    "build2k": "PlayShot Point",
    "origin": "Liberty, MO"
  },
  "damianlillard": {
    "wingspan": "2.03m (6'8\")",
    "college": "Weber State",
    "draft": "2012 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "3-Level Posterizer",
    "origin": "Oakland, CA"
  },
  "scoothenderson": {
    "wingspan": "2.06m (6'9\")",
    "college": "NBA G League Ignite",
    "draft": "2023 年 探花",
    "build2k": "High-Flying Slasher",
    "origin": "Marietta, GA"
  },
  "robertwilliamsiii": {
    "wingspan": "2.29m (7'6\")",
    "college": "Texas A&M",
    "build2k": "Board-Enforcing Finisher"
  },
  "vitkrejci": {
    "wingspan": "2.13m (7'0\")",
    "college": "Basket Zaragoza (Liga ACB, Spain)",
    "draft": "2020 年 第 2 轮第 7 顺位 (总 #37)",
    "build2k": "Crafty Iso Sniper",
    "origin": "Strakonice, Czech Republic"
  },
  "sidycissoko": {
    "wingspan": "2.08m (6'10\")",
    "college": "NBA G League Ignite",
    "draft": "2023 年 第 2 轮第 14 顺位 (总 #44)",
    "build2k": "Power Cutter",
    "origin": "Saint-Maurice, France"
  },
  "micahpotter": {
    "wingspan": "2.16m (7'1\")",
    "college": "Wisconsin",
    "draft": "2021 落选秀",
    "build2k": "Glass-Cleaning Stretch",
    "origin": "Mentor, OH"
  },
  "brandencarlson": {
    "wingspan": "2.24m (7'4\")",
    "college": "Utah",
    "draft": "2024 落选秀",
    "build2k": "Shot-Erasing Stretch",
    "origin": "South Jordan, UT"
  },
  "isaiahcollier": {
    "wingspan": "1.96m (6'5\")",
    "college": "USC",
    "draft": "2024 年 第 1 轮第 29 顺位 (总 #29)",
    "build2k": "Downhill Dimer",
    "origin": "Marietta, GA"
  },
  "bricesensabaugh": {
    "wingspan": "2.01m (6'7\")",
    "college": "Ohio State",
    "draft": "2023 年 第 1 轮第 28 顺位 (总 #28)",
    "build2k": "Crafty Sniper",
    "origin": "Orlando, FL"
  },
  "acebailey": {
    "wingspan": "2.16m (7'1\")",
    "college": "Rutgers",
    "draft": "2025 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "Bouncy Sniper",
    "origin": "Powder Springs, GA"
  },
  "jusufnurkic": {
    "wingspan": "2.18m (7'2\")",
    "college": "Bosnia and Herzegovina",
    "draft": "2014 年 第 1 轮第 16 顺位 (总 #16)",
    "build2k": "Ball-Snatching Popper",
    "origin": "Tuzla, Bosnia and Herzegovina"
  },
  "jaxsonhayes": {
    "wingspan": "2.24m (7'4\")",
    "college": "Texas",
    "draft": "2019 年 第 1 轮第 8 顺位 (总 #8)",
    "build2k": "Rim Wrecker",
    "origin": "Norman, OK"
  },
  "joshokogie": {
    "wingspan": "2.13m (7'0\")",
    "college": "Georgia Tech",
    "draft": "2018 年 第 1 轮第 20 顺位 (总 #20)",
    "build2k": "Shifty Sniper",
    "origin": "Lagos, Nigeria"
  },
  "sviatoslavmykhailiuk": {
    "wingspan": "1.96m (6'5\")",
    "college": "Kansas",
    "draft": "2018 年 第 2 轮第 17 顺位 (总 #47)",
    "build2k": "Sharpshooter",
    "origin": "Cherkasy, Ukraine"
  },
  "guisantos": {
    "wingspan": "2.11m (6'11\")",
    "college": "Minas (Novo Basquete Brasil, Brazil)",
    "draft": "2022 年 第 2 轮第 25 顺位 (总 #55)",
    "build2k": "Crafty Sniper",
    "origin": "Brasilia, Brazil"
  },
  "alhorford": {
    "wingspan": "2.16m (7'1\")",
    "college": "Florida",
    "draft": "2007 年 探花",
    "build2k": "Facilitating Popper",
    "origin": "Puerto Plata, Dominican Republic"
  },
  "mosesmoody": {
    "wingspan": "2.16m (7'1\")",
    "college": "Arkansas",
    "draft": "2021 年 第 1 轮第 14 顺位 (总 #14)",
    "build2k": "Crafty Iso Sniper",
    "origin": "Little Rock, AR"
  },
  "deanthonymelton": {
    "wingspan": "2.06m (6'9\")",
    "college": "Southern California",
    "draft": "2018 年 第 2 轮第 16 顺位 (总 #46)",
    "build2k": "2-Way Dribble Tech",
    "origin": "North Hollywood, CA"
  },
  "brandonwilliams": {
    "wingspan": "1.98m (6'6\")",
    "college": "Arizona",
    "draft": "2021 落选秀",
    "build2k": "Middy Layup Bully",
    "origin": "Encino, CA"
  },
  "willrichard": {
    "wingspan": "2.08m (6'10\")",
    "college": "Florida",
    "draft": "2025 年 第 2 轮第 26 顺位 (总 #56)",
    "build2k": "Middy-Scooping Bandit",
    "origin": "Fairburn, GA"
  },
  "ljcryer": {
    "wingspan": "1.96m (6'5\")",
    "college": "Houston",
    "draft": "2025 落选秀",
    "build2k": "Perimeter Shot Hunter",
    "origin": "New Orleans, LA"
  },
  "ruihachimura": {
    "wingspan": "2.18m (7'2\")",
    "college": "Gonzaga",
    "draft": "2019 年 第 1 轮第 9 顺位 (总 #9)",
    "build2k": "Stretch Riser",
    "origin": "Toyama, Japan"
  },
  "derrickjonesjr": {
    "wingspan": "2.13m (7'0\")",
    "college": "UNLV",
    "build2k": "2-Way Middy Rim Wrecker"
  },
  "krisdunn": {
    "wingspan": "2.08m (6'10\")",
    "college": "Providence",
    "draft": "2016 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "Pressure Cooker",
    "origin": "New London, CT"
  },
  "keatonwagler": {
    "wingspan": "1.98m (6'6\")",
    "college": "Illinois",
    "draft": "2026 落选秀",
    "build2k": "Playmaking 3PT Creator",
    "origin": "Shawnee, KS"
  },
  "jordanmiller": {
    "wingspan": "2.13m (7'0\")",
    "college": "Miami (Florida)",
    "draft": "2023 年 第 2 轮第 18 顺位 (总 #48)",
    "build2k": "Mid-Paint Pro",
    "origin": "Purcellville, VA"
  },
  "kobesanders": {
    "wingspan": "2.03m (6'8\")",
    "college": "Nevada",
    "build2k": "Slamming Sniper"
  },
  "isaiahjackson": {
    "wingspan": "2.21m (7'3\")",
    "college": "Kentucky",
    "draft": "2021 年 第 1 轮第 22 顺位 (总 #22)",
    "build2k": "Tip-In Shot Eraser",
    "origin": "Detroit, MI"
  },
  "quentingrimes": {
    "wingspan": "2.03m (6'8\")",
    "college": "Kansas",
    "draft": "2021 年 第 1 轮第 25 顺位 (总 #25)",
    "build2k": "2-Way Silky Iso Sniper",
    "origin": "Houston, TX"
  },
  "jarredvanderbilt": {
    "wingspan": "2.16m (7'1\")",
    "college": "Kentucky",
    "draft": "2018 年 第 2 轮第 11 顺位 (总 #41)",
    "build2k": "Switch Defender",
    "origin": "Houston, TX"
  },
  "sandromamukelashvili": {
    "wingspan": "2.16m (7'1\")",
    "college": "Seton Hall",
    "draft": "2021 年 第 2 轮第 24 顺位 (总 #54)",
    "build2k": "Popper",
    "origin": "New York, NY - Country: Georgia"
  },
  "ziairewilliams": {
    "wingspan": "2.08m (6'10\")",
    "college": "Stanford",
    "draft": "2021 年 第 1 轮第 10 顺位 (总 #10)",
    "build2k": "Ball-Hawking Burner",
    "origin": "Lancaster, CA"
  },
  "daltonknecht": {
    "wingspan": "2.06m (6'9\")",
    "college": "Tennessee",
    "draft": "2024 年 第 1 轮第 17 顺位 (总 #17)",
    "build2k": "Mid-Paint Pro",
    "origin": "Thornton, CO"
  },
  "jadenhardy": {
    "wingspan": "2.06m (6'9\")",
    "college": "Coronado High School",
    "draft": "2022 年 第 2 轮第 7 顺位 (总 #37)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "Henderson, NV"
  },
  "cameroncarr": {
    "wingspan": "2.16m (7'1\")",
    "college": "Baylor",
    "draft": "2026 落选秀",
    "build2k": "Wing-Running High Flyer",
    "origin": "Eden Prairie, MN"
  },
  "collingillespie": {
    "wingspan": "1.93m (6'4\")",
    "college": "Villanova",
    "draft": "2022 落选秀",
    "build2k": "Shifty Sniper",
    "origin": "Warminster, PA"
  },
  "markwilliams": {
    "wingspan": "2.31m (7'7\")",
    "college": "Duke",
    "draft": "2022 年 第 1 轮第 15 顺位 (总 #15)",
    "build2k": "Putback Bullmasher",
    "origin": "Norfolk, VA"
  },
  "jordangoodwin": {
    "wingspan": "2.08m (6'10\")",
    "college": "Saint Louis",
    "draft": "2021 落选秀",
    "build2k": "3 & D Point",
    "origin": "Centreville, IL"
  },
  "osoighodaro": {
    "wingspan": "2.11m (6'11\")",
    "college": "Marquette",
    "draft": "2024 年 第 2 轮第 10 顺位 (总 #40)",
    "build2k": "Rim Runner",
    "origin": "Phoenix, AZ"
  },
  "lukekennard": {
    "wingspan": "1.96m (6'5\")",
    "college": "Duke",
    "draft": "2017 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "Sharpshooter",
    "origin": "Franklin, OH"
  },
  "patspencer": {
    "wingspan": "2.01m (6'7\")",
    "college": "Northwestern",
    "draft": "2020 落选秀",
    "build2k": "High-Flying Sniper",
    "origin": "Davidsonville, MD"
  },
  "ryandunn": {
    "wingspan": "2.18m (7'2\")",
    "college": "Virginia",
    "draft": "2024 年 第 1 轮第 28 顺位 (总 #28)",
    "build2k": "Perimeter Lock",
    "origin": "Freeport, NY"
  },
  "maximeraynaud": {
    "wingspan": "2.16m (7'1\")",
    "college": "Stanford",
    "draft": "2025 年 第 2 轮第 12 顺位 (总 #42)",
    "build2k": "Mid-Paint Glass Cleaner",
    "origin": "Paris, France"
  },
  "deandrehunter": {
    "wingspan": "2.18m (7'2\")",
    "college": "Virginia",
    "draft": "2019 年 第 1 轮第 4 顺位 (总 #4)",
    "build2k": "2-Way Mid-Paint Pro",
    "origin": "Philadelphia, PA"
  },
  "bensimmons": {
    "wingspan": "2.13m (7'0\")",
    "college": "LSU",
    "draft": "2016 年 状元",
    "build2k": "2-Way Power-Slashing Cleaner",
    "origin": "Melbourne, Australia"
  },
  "preciousachiuwa": {
    "wingspan": "2.16m (7'1\")",
    "college": "Memphis",
    "draft": "2020 年 第 1 轮第 20 顺位 (总 #20)",
    "build2k": "Rim Wrecker",
    "origin": "Port Harcourt, Nigeria"
  },
  "niqueclifford": {
    "wingspan": "2.03m (6'8\")",
    "college": "Colorado State",
    "draft": "2025 年 第 1 轮第 24 顺位 (总 #24)",
    "build2k": "Shifty Sniper",
    "origin": "Colorado Springs, CO"
  },
  "dylancardwell": {
    "wingspan": "2.16m (7'1\")",
    "college": "Auburn",
    "build2k": "Paint-Protecting Riser"
  },
  "daeqwonplowden": {
    "wingspan": "2.03m (6'8\")",
    "college": "Bowling Green",
    "draft": "2022 落选秀",
    "build2k": "High-Flying Slasher",
    "origin": "Philadelphia, PA"
  },
  "derecklivelyii": {
    "wingspan": "2.31m (7'7\")",
    "college": "Duke",
    "build2k": "Rim-Protecting Finisher"
  },
  "najimarshall": {
    "wingspan": "2.16m (7'1\")",
    "college": "Xavier",
    "draft": "2020 落选秀",
    "build2k": "Crafty Connector",
    "origin": "Atlantic City, NJ"
  },
  "santialdama": {
    "wingspan": "2.11m (6'11\")",
    "college": "Loyola",
    "draft": "2021 年 第 1 轮第 30 顺位 (总 #30)",
    "build2k": "Stretch Four",
    "origin": "Las Palmas, Spain"
  },
  "marcussasser": {
    "wingspan": "2.01m (6'7\")",
    "college": "Houston",
    "draft": "2023 年 第 1 轮第 25 顺位 (总 #25)",
    "build2k": "Shifty Sniper",
    "origin": "Dallas, TX"
  },
  "morezjohnsonjr": {
    "wingspan": "2.24m (7'4\")",
    "college": "Michigan",
    "build2k": "Yamming Force of Nature"
  },
  "calebmartin": {
    "wingspan": "2.08m (6'10\")",
    "college": "Nevada",
    "draft": "2019 落选秀",
    "build2k": "2-Way Crafty Stretch",
    "origin": "Mocksville, NC"
  },
  "moussacisse": {
    "wingspan": "2.21m (7'3\")",
    "college": "Memphis",
    "draft": "2025 落选秀",
    "build2k": "Shot-Erasing Putback Pro",
    "origin": "Conakry, Guinea"
  },
  "marcussmart": {
    "wingspan": "2.06m (6'9\")",
    "college": "Oklahoma State",
    "draft": "2014 年 第 1 轮第 6 顺位 (总 #6)",
    "build2k": "Pressure Cooker",
    "origin": "Flower Mound, TX"
  },
  "tarieason": {
    "wingspan": "2.18m (7'2\")",
    "college": "LSU",
    "draft": "2022 年 第 1 轮第 17 顺位 (总 #17)",
    "build2k": "Physical Lock",
    "origin": "Los Angeles, CA"
  },
  "stevenadams": {
    "wingspan": "2.26m (7'5\")",
    "college": "Pittsburgh",
    "draft": "2013 年 第 1 轮第 12 顺位 (总 #12)",
    "build2k": "Punishing Paint Defender",
    "origin": "Rotorua, New Zealand"
  },
  "bogdanbogdanovic": {
    "wingspan": "2.11m (6'11\")",
    "college": "Serbia",
    "draft": "2014 年 第 1 轮第 27 顺位 (总 #27)",
    "build2k": "Physical 3PT Creator",
    "origin": "Belgrade, Serbia"
  },
  "jaeseantate": {
    "wingspan": "2.03m (6'8\")",
    "college": "Ohio State",
    "draft": "2018 落选秀",
    "build2k": "Below-the-Rim Bruiser",
    "origin": "Toledo, OH"
  },
  "oscartshiebwe": {
    "wingspan": "2.24m (7'4\")",
    "college": "Kentucky",
    "draft": "2023 落选秀",
    "build2k": "Tip-In Rim Runner",
    "origin": "Lubumbashi, Democratic Republic of the Congo"
  },
  "julianphillips": {
    "wingspan": "2.13m (7'0\")",
    "college": "Tennessee",
    "draft": "2023 年 第 2 轮第 5 顺位 (总 #35)",
    "build2k": "High-Flying Sniper",
    "origin": "Blythewood, SC"
  },
  "cedriccoward": {
    "wingspan": "2.18m (7'2\")",
    "college": "Washington State",
    "draft": "2025 年 第 1 轮第 11 顺位 (总 #11)",
    "build2k": "Finesse Finisher",
    "origin": "Fresno, California"
  },
  "tyjerome": {
    "wingspan": "1.93m (6'4\")",
    "college": "Virginia",
    "draft": "2019 年 第 1 轮第 24 顺位 (总 #24)",
    "build2k": "Perimeter Shot Hunter",
    "origin": "New York City, NY"
  },
  "ggjackson": {
    "wingspan": "2.13m (7'0\")",
    "college": "South Carolina",
    "build2k": "Slashing Middy Ace"
  },
  "isaiahstewart": {
    "wingspan": "2.24m (7'4\")",
    "college": "Washington",
    "draft": "2020 年 第 1 轮第 16 顺位 (总 #16)",
    "build2k": "2-Way Popper",
    "origin": "Rochester, NY"
  },
  "camspencer": {
    "wingspan": "1.96m (6'5\")",
    "college": "UConn",
    "draft": "2024 年 第 2 轮第 23 顺位 (总 #53)",
    "build2k": "Diming Sharpshooter",
    "origin": "Davidsonville, MD"
  },
  "scottypippenjr": {
    "wingspan": "1.96m (6'5\")",
    "college": "Vanderbilt",
    "build2k": "Ball-Hawking General"
  },
  "oliviermaxenceprosper": {
    "wingspan": "2.16m (7'1\")",
    "college": "Marquette",
    "draft": "2023 年 第 1 轮第 24 顺位 (总 #24)",
    "build2k": "Inside-Out Scorer",
    "origin": "Montreal, Canada"
  },
  "saddiqbey": {
    "wingspan": "2.11m (6'11\")",
    "college": "Villanova",
    "draft": "2020 年 第 1 轮第 19 顺位 (总 #19)",
    "build2k": "Post Bully Sniper",
    "origin": "Charlotte, NC"
  },
  "jeremiahfears": {
    "wingspan": "1.96m (6'5\")",
    "college": "Oklahoma",
    "draft": "2025 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Open-Lane Burner",
    "origin": "Joliet, IL"
  },
  "derikqueen": {
    "wingspan": "2.16m (7'1\")",
    "college": "Maryland",
    "draft": "2025 年 第 1 轮第 13 顺位 (总 #13)",
    "build2k": "Bruising Break Starter",
    "origin": "Baltimore, MD"
  },
  "jordanpoole": {
    "wingspan": "2.01m (6'7\")",
    "college": "Michigan",
    "draft": "2019 年 第 1 轮第 28 顺位 (总 #28)",
    "build2k": "Combo Guard",
    "origin": "Milwaukee, WI"
  },
  "karlomatkovic": {
    "wingspan": "2.18m (7'2\")",
    "college": "Bosnia and Herzegovina",
    "draft": "2022 年 第 2 轮第 22 顺位 (总 #52)",
    "build2k": "Shot-Erasing Stretch Riser",
    "origin": "Livno, Bosnia and Herzegovina"
  },
  "deandrejordan": {
    "wingspan": "2.29m (7'6\")",
    "college": "Texas A&M",
    "draft": "2008 年 第 2 轮第 5 顺位 (总 #35)",
    "build2k": "Physical Glass Guardian",
    "origin": "Houston, TX"
  },
  "brycemcgowens": {
    "wingspan": "2.06m (6'9\")",
    "college": "Nebraska",
    "draft": "2022 年 第 2 轮第 10 顺位 (总 #40)",
    "build2k": "Bouncy Sharpshooter",
    "origin": "Pendleton, SC"
  },
  "dylanharper": {
    "wingspan": "2.11m (6'11\")",
    "college": "Rutgers",
    "draft": "2025 年 榜眼",
    "build2k": "Off-the-Bounce Killer",
    "origin": "Franklin Lakes, NJ"
  },
  "deaaronfox": {
    "wingspan": "2.01m (6'7\")",
    "college": "Kentucky",
    "draft": "2017 年 第 1 轮第 5 顺位 (总 #5)",
    "build2k": "2-Way Mid-Paint Creator",
    "origin": "Katy, TX"
  },
  "tobiasharris": {
    "wingspan": "2.11m (6'11\")",
    "college": "Tennessee",
    "draft": "2011 年 第 1 轮第 19 顺位 (总 #19)",
    "build2k": "Offensive Engine",
    "origin": "Islip, NY"
  },
  "keldonjohnson": {
    "wingspan": "2.06m (6'9\")",
    "college": "Kentucky",
    "draft": "2019 年 第 1 轮第 29 顺位 (总 #29)",
    "build2k": "Sniping Layup Bully",
    "origin": "Chesterfield, VA"
  },
  "harrisonbarnes": {
    "wingspan": "2.11m (6'11\")",
    "college": "UNC",
    "draft": "2012 年 第 1 轮第 7 顺位 (总 #7)",
    "build2k": "Faceup Layup Pro",
    "origin": "Ames, IA"
  },
  "lukekornet": {
    "wingspan": "2.29m (7'6\")",
    "college": "Vanderbilt",
    "draft": "2017 落选秀",
    "build2k": "Shot-Axing Post Crasher",
    "origin": "Lantana, TX"
  },
  "carterbryant": {
    "wingspan": "2.13m (7'0\")",
    "college": "Arizona",
    "draft": "2025 年 第 1 轮第 14 顺位 (总 #14)",
    "build2k": "2-Way Wing Runner",
    "origin": "Riverside, CA"
  },
  "dangelorussell": {
    "wingspan": "2.08m (6'10\")",
    "college": "Ohio State",
    "draft": "2015 年 榜眼",
    "build2k": "Playmaking 3-Level Shot Creator",
    "origin": "Louisville, KY"
  }
};

export function getPlayerBioMeta(englishName?: string): PlayerBioMeta | null {
  if (!englishName) return null;
  const direct = PLAYER_BIO_META[normalizeMediaKey(englishName)];
  if (direct) return direct;
  const stripped = englishName.replace(/\b(jr\.?|sr\.?|ii|iii|iv)\b/gi, '').trim();
  return PLAYER_BIO_META[normalizeMediaKey(stripped)] ?? null;
}
