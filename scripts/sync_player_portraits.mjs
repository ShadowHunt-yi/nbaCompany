#!/usr/bin/env node
/**
 * 球员高清透明大头照批量补齐与升级脚本（仅用于离线拉取公开数据源）
 * 数据源优先级：
 *   1. NBA 官方 CDN（260x190 透明 PNG）：https://cdn.nba.com/headshots/nba/latest/260x190/{nbaId}.png
 *   2. ESPN 公开运动员检索 + Headshot Combiner（NBA + NCAA 260x190 透明 PNG）
 *   3. Wikimedia / Basketball-Reference（仅限上古历史名宿前两源缺图时兜底）
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PLAYERS_DIR = path.join(ROOT, 'public', 'assets', 'players');
const INDEX_PATH = path.join(ROOT, 'src', 'data', 'generated', 'nba_all_players_index.json');
const MEDIA_PATH = path.join(ROOT, 'src', 'data', 'playerMedia.ts');

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function stripSuffix(s) {
  return String(s || '')
    .replace(/\b(jr\.?|sr\.?|ii|iii|iv|v)\b/gi, '')
    .trim();
}

function md5(buf) {
  return crypto.createHash('md5').update(buf).digest('hex');
}

function isValidImageBuffer(buf) {
  if (!buf || buf.length < 3200) return false;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  return isPng || isJpg;
}

function isPngBuffer(buf) {
  return Boolean(buf && buf.length >= 3200 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47);
}

async function fetchBuffer(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': UA,
        Accept: 'image/png,image/jpeg,application/json,*/*',
      },
      redirect: 'follow',
    });
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 读取 5,198 名 NBA 全历史球员官方 ID 索引
const allIndex = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
const nbaIdByNorm = new Map();
const nbaIdByStrip = new Map();
for (const row of allIndex) {
  const k = norm(row.fullName);
  if (!nbaIdByNorm.has(k) || row.isActive) nbaIdByNorm.set(k, row.id);
  const k2 = norm(stripSuffix(row.fullName));
  if (!nbaIdByStrip.has(k2) || row.isActive) nbaIdByStrip.set(k2, row.id);
}

// 手动校准昵称/别名/确定 ID
const MANUAL_NBA_IDS = {
  ronhollandii: 1641842,
  ronholland: 1641842,
  ronaldholland: 1641842,
  ronaldhollandii: 1641842,
  carltoncarrington: 1642267,
  bubcarrington: 1642267,
  alexandresarr: 1642259,
  alexsarr: 1642259,
  nicolasclaxton: 1629651,
  nicclaxton: 1629651,
  kevinlove: 201567,
  pattymills: 201988,
  torreycraig: 1628470,
  patrickewing: 121,
  jasonkidd: 467,
  alexenglish: 76673,
  lennywilkens: 78530,
  darnellhillman: 77028,
  chrisford: 76733,
  johnlucasii: 77419,
  jamesdonaldson: 76583,
  eddiejohnson: 698,
  craigporterjr: 1641854,
  daronholmesii: 1641747,
  terrenceshannonjr: 1630545,
  treyjemisoniii: 1641998,
  jabarismithjr: 1631095,
  treymurphyiii: 1630530,
  robertwilliamsiii: 1629057,
  derecklivelyii: 1641726,
  bobbyportis: 1626171,
  bobbyportisjr: 1626171,
  lonniewalkeriv: 1629022,
  marvinbagleyiii: 1628963,
  garypaytonii: 1627780,
  garytrentjr: 1629018,
  timhardawayjr: 203501,
  derrickjonesjr: 1627884,
  kevinporterjr: 1629645,
  michaelporterjr: 1629008,
  kellyoubrejr: 1626162,
  jaimejaquezjr: 1631170,
  jarenjacksonjr: 1628991,
  wendellcarterjr: 1628976,
  ronharperjr: 1631199,
  scottypippenjr: 1630590,
  pellelarsson: 1641796,
  tristandasilva: 1641783,
  simonefontecchio: 1631323,
  jordanwalsh: 1641775,
};

// 读当前 playerMedia.ts 的 LOCAL_PLAYER_FACES，找出全部 .jpg 条目
const mediaTxt = fs.readFileSync(MEDIA_PATH, 'utf8');
const currentFaces = JSON.parse(
  mediaTxt.match(/const LOCAL_PLAYER_FACES: Record<string, string> = (\{[\s\S]*?\});/)[1]
);

/**
 * 构建需要升级或补齐的目标清单
 * slug: 目标 PNG 文件名（不含 .png）
 * keys: 写入 LOCAL_PLAYER_FACES 的全部归一化 key
 * queryName: 英文检索名
 * replaceJpg?: 若升级成功则清理的旧 .jpg 文件名
 */
const targetMap = new Map();
function addTarget(slug, queryName, keys, replaceJpg = null, nbaIdOverride = null) {
  const existing = targetMap.get(slug);
  if (existing) {
    for (const k of keys) existing.keys.add(k);
    if (replaceJpg) existing.replaceJpg = replaceJpg;
    if (nbaIdOverride) existing.nbaIdOverride = nbaIdOverride;
    return;
  }
  targetMap.set(slug, {
    slug,
    queryName,
    keys: new Set(keys),
    replaceJpg,
    nbaIdOverride,
  });
}

// 1. 全部 54 个本地 .jpg（2K 游戏截图）升级为透明高清 PNG
for (const [k, f] of Object.entries(currentFaces)) {
  if (!f.endsWith('.jpg')) continue;
  const slug = f.replace(/\.jpg$/i, '');
  const queryName = slug
    .split('-')
    .map((w) => (['jr', 'ii', 'iii', 'iv', 'aj', 'lj', 'pj', 'kj', 'tj', 'cj', 'vj', 'og'].includes(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
  addTarget(slug, queryName, [k], f);
}

// 修正几个英文检索名方便 ESPN / NBA 精准命中
const QUERY_NAME_OVERRIDES = {
  'luka-doncic': 'Luka Doncic',
  'giannis-antetokounmpo': 'Giannis Antetokounmpo',
  'nikola-jovic': 'Nikola Jovic',
  'jabari-smith': 'Jabari Smith Jr.',
  'alexandre-sarr': 'Alex Sarr',
  'bub-carrington': 'Bub Carrington',
  'ronald-holland': 'Ron Holland II',
  'trey-murphy': 'Trey Murphy III',
  'nicolas-claxton': 'Nic Claxton',
  'trey-jemison': 'Trey Jemison III',
  'craig-porter': 'Craig Porter Jr.',
  'daron-holmes': 'DaRon Holmes II',
  'terrence-shannon': 'Terrence Shannon Jr.',
  'bobby-portis': 'Bobby Portis',
  'lj-cryer': 'LJ Cryer',
  'aj-dybantsa': 'AJ Dybantsa',
};
for (const [slug, qName] of Object.entries(QUERY_NAME_OVERRIDES)) {
  if (targetMap.has(slug)) targetMap.get(slug).queryName = qName;
}

// 2. 缺失本地图的 4 位 NBA 75 大名宿
addTarget('legend-patrickewing', 'Patrick Ewing', ['patrickewing'], null, 121);
addTarget('legend-jasonkidd', 'Jason Kidd', ['jasonkidd'], null, 467);
addTarget('legend-alexenglish', 'Alex English', ['alexenglish'], null, 76673);
addTarget('legend-lennywilkens', 'Lenny Wilkens', ['lennywilkens'], null, 78530);

// 3. 缺失本地图的 3 位现代买断老将
addTarget('patty-mills', 'Patty Mills', ['pattymills'], null, 201988);
addTarget('kevin-love', 'Kevin Love', ['kevinlove'], null, 201567);
addTarget('torrey-craig', 'Torrey Craig', ['torreycraig'], null, 1628470);

// 4. 缺失本地图的 5 位历史自由球员老将
addTarget('darnell-hillman', 'Darnell Hillman', ['darnellhillman'], null, 77028);
addTarget('chris-ford', 'Chris Ford', ['chrisford'], null, 76733);
addTarget('john-lucas-ii', 'John Lucas', ['johnlucasii', 'johnlucas'], null, 77419);
addTarget('james-donaldson', 'James Donaldson', ['jamesdonaldson'], null, 76583);
addTarget('eddie-johnson', 'Eddie Johnson', ['eddiejohnson'], null, 698);

// 5. 缺失本地图的 8 位 2027 届顶级选秀新秀（尝试 ESPN NCAA + 公开档案检索）
const PROSPECTS_2027 = [
  ['tyran-stokes', 'Tyran Stokes'],
  ['cameron-williams', 'Cameron Williams'],
  ['brandon-mccoy-jr', 'Brandon McCoy Jr.'],
  ['jordan-smith-jr', 'Jordan Smith Jr.'],
  ['caleb-holt', 'Caleb Holt'],
  ['marcus-spears-jr', 'Marcus Spears Jr.'],
  ['luka-milicic', 'Luka Milicic'],
  ['dylan-mingo', 'Dylan Mingo'],
];
for (const [slug, qName] of PROSPECTS_2027) {
  addTarget(slug, qName, [norm(qName)], null, null);
}

// 辅助函数：探测已知空白剪影哈希（防止误存 NBA/ESPN 默认灰头占位图）
async function collectSilhouetteHashes() {
  const hashes = new Set();
  const probeUrls = [
    'https://cdn.nba.com/headshots/nba/latest/260x190/fallback.png',
    'https://cdn.nba.com/headshots/nba/latest/260x190/99999999.png',
    'https://cdn.nba.com/headshots/nba/latest/260x190/1643499.png',
  ];
  for (const u of probeUrls) {
    const b = await fetchBuffer(u, 6000);
    if (b && b.length > 0) hashes.add(md5(b));
  }
  return hashes;
}

// ESPN 公开搜索接口（同时检索 NBA 与 NCAA 男篮球员，按精确姓名匹配拿官方透明 PNG）
async function searchEspnHeadshot(queryName) {
  const q = encodeURIComponent(queryName);
  const url = `https://site.web.api.espn.com/apis/common/v3/search?query=${q}&limit=10&type=player`;
  const data = await fetchJson(url, 10000);
  if (!data || !Array.isArray(data.items)) return null;

  const targetK = norm(queryName);
  const targetStrip = norm(stripSuffix(queryName));

  // 优先匹配篮球运动员（nba / mens-college-basketball）
  const basketballItems = data.items.filter(
    (it) =>
      it.sport === 'basketball' ||
      it.league === 'nba' ||
      it.league === 'mens-college-basketball'
  );

  for (const it of basketballItems) {
    const dn = it.displayName || it.name || '';
    const dk = norm(dn);
    const dkStrip = norm(stripSuffix(dn));
    if (dk !== targetK && dkStrip !== targetStrip) continue;
    const espnId = it.id;
    const leaguePath =
      it.league === 'mens-college-basketball' ? 'mens-college-basketball' : 'nba';
    const candidateUrls = [];
    if (it.headshot?.href) {
      candidateUrls.push(
        `https://a.espncdn.com/combiner/i?img=${encodeURIComponent(it.headshot.href.replace(/^https?:\/\/a\.espncdn\.com/, ''))}&w=260&h=190&scale=crop`
      );
      candidateUrls.push(it.headshot.href);
    }
    if (espnId) {
      candidateUrls.push(
        `https://a.espncdn.com/combiner/i?img=/i/headshots/${leaguePath}/players/full/${espnId}.png&w=260&h=190&scale=crop`
      );
      candidateUrls.push(
        `https://a.espncdn.com/i/headshots/${leaguePath}/players/full/${espnId}.png`
      );
    }
    for (const imgUrl of candidateUrls) {
      const buf = await fetchBuffer(imgUrl, 10000);
      if (buf && isPngBuffer(buf) && buf.length >= 5000) {
        return { buf, source: `espn-${leaguePath}:${espnId}`, ext: 'png' };
      }
    }
  }
  return null;
}

// 历史名宿与复古自由球员的 ESPN / Basketball-Reference / Wikipedia 兜底索引（NBA 官方 CDN 对部分退役名宿与主帅缺失透明图）
const RETIRED_FALLBACK_SOURCES = {
  'legend-patrickewing': { espnNbaId: 238, bbrefId: 'ewingpa01', wiki: 'Patrick_Ewing' },
  'legend-jasonkidd': { espnNbaId: 429, bbrefId: 'kiddja01', wiki: 'Jason_Kidd' },
  'legend-alexenglish': { espnNbaId: 3692, bbrefId: 'englial01', wiki: 'Alex_English' },
  'legend-lennywilkens': { espnNbaId: 4145, bbrefId: 'wilkele01', wiki: 'Lenny_Wilkens' },
  'darnell-hillman': { bbrefId: 'hillmda01', wiki: 'Darnell_Hillman' },
  'chris-ford': { bbrefId: 'fordch01', wiki: 'Chris_Ford' },
  'john-lucas-ii': { bbrefId: 'lucasjo01', wiki: 'John_Lucas_II' },
  'james-donaldson': { bbrefId: 'donalja01', wiki: 'James_Donaldson_(basketball)' },
  'eddie-johnson': { espnNbaId: 384, bbrefId: 'johnsed03', wiki: 'Eddie_Johnson_(basketball,_born_1959)' },
};

async function fetchRetiredFallback(slug, silhouetteHashes) {
  const cfg = RETIRED_FALLBACK_SOURCES[slug];
  if (!cfg) return null;

  // 1. ESPN NBA Headshot 透明 PNG
  if (cfg.espnNbaId) {
    const urls = [
      `https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/${cfg.espnNbaId}.png&w=260&h=190&scale=crop`,
      `https://a.espncdn.com/i/headshots/nba/players/full/${cfg.espnNbaId}.png`,
    ];
    for (const u of urls) {
      const buf = await fetchBuffer(u, 10000);
      if (buf && isPngBuffer(buf) && !silhouetteHashes.has(md5(buf)) && buf.length >= 4500) {
        return { buf, ext: 'png', source: `espn-nba-id:${cfg.espnNbaId}` };
      }
    }
  }

  // 2. Basketball-Reference 官方档案大头照
  if (cfg.bbrefId) {
    const bbUrl = `https://www.basketball-reference.com/req/202106291/images/headshots/${cfg.bbrefId}.jpg`;
    const buf = await fetchBuffer(bbUrl, 10000);
    if (buf && isValidImageBuffer(buf) && !silhouetteHashes.has(md5(buf))) {
      return { buf, ext: isPngBuffer(buf) ? 'png' : 'jpg', source: `bbref:${cfg.bbrefId}` };
    }
  }

  // 3. Wikipedia REST Summary 公开肖像缩略图
  if (cfg.wiki) {
    const summary = await fetchJson(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cfg.wiki)}`,
      10000
    );
    const thumb = summary?.thumbnail?.source;
    if (thumb) {
      const buf = await fetchBuffer(thumb, 10000);
      if (buf && isValidImageBuffer(buf) && !silhouetteHashes.has(md5(buf))) {
        return { buf, ext: isPngBuffer(buf) ? 'png' : 'jpg', source: `wiki:${cfg.wiki}` };
      }
    }
  }

  return null;
}

// 并发池控制（温和 6 并发，友好对待公共 CDN）
async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: concurrency }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  console.log(`🎯 准备拉取/升级 ${targetMap.size} 名球员的高清透明头像...`);
  const silhouetteHashes = await collectSilhouetteHashes();
  console.log(`🛡 已登记 ${silhouetteHashes.size} 个占位剪影指纹（自动防呆拦截）`);

  const targets = [...targetMap.values()];
  const results = await runPool(targets, 6, async (t) => {
    const existingPng = `${t.slug}.png`;
    if (!t.replaceJpg && fs.existsSync(path.join(PLAYERS_DIR, existingPng))) {
      return {
        ...t,
        ok: true,
        outFile: existingPng,
        source: 'cached-local',
        bytes: fs.statSync(path.join(PLAYERS_DIR, existingPng)).size,
        nbaId: t.nbaIdOverride || null,
      };
    }
    const keysArr = [...t.keys];
    let nbaId = t.nbaIdOverride || null;
    if (!nbaId) {
      for (const k of keysArr) {
        if (MANUAL_NBA_IDS[k]) {
          nbaId = MANUAL_NBA_IDS[k];
          break;
        }
      }
    }
    if (!nbaId) {
      const qk = norm(t.queryName);
      const qkStrip = norm(stripSuffix(t.queryName));
      nbaId =
        MANUAL_NBA_IDS[qk] ||
        nbaIdByNorm.get(qk) ||
        nbaIdByStrip.get(qkStrip) ||
        null;
    }

    // 1. 尝试 NBA 官方 CDN (260x190 透明 PNG)
    if (nbaId) {
      const nbaUrl = `https://cdn.nba.com/headshots/nba/latest/260x190/${nbaId}.png`;
      const buf = await fetchBuffer(nbaUrl, 10000);
      if (buf && isPngBuffer(buf) && !silhouetteHashes.has(md5(buf)) && buf.length >= 4500) {
        const outFile = `${t.slug}.png`;
        fs.writeFileSync(path.join(PLAYERS_DIR, outFile), buf);
        return { ...t, ok: true, outFile, source: `nba-cdn:${nbaId}`, bytes: buf.length, nbaId };
      }
    }

    // 2. 尝试 ESPN NBA / NCAA 官方透明 PNG
    const espnHit = await searchEspnHeadshot(t.queryName);
    if (espnHit && !silhouetteHashes.has(md5(espnHit.buf))) {
      const outFile = `${t.slug}.${espnHit.ext}`;
      fs.writeFileSync(path.join(PLAYERS_DIR, outFile), espnHit.buf);
      return { ...t, ok: true, outFile, source: espnHit.source, bytes: espnHit.buf.length, nbaId };
    }

    // 3. 历史名宿/复古自由球员多源兜底（ESPN 固定 ID → Basketball-Reference → Wikipedia）
    const retiredHit = await fetchRetiredFallback(t.slug, silhouetteHashes);
    if (retiredHit) {
      const outFile = `${t.slug}.${retiredHit.ext}`;
      fs.writeFileSync(path.join(PLAYERS_DIR, outFile), retiredHit.buf);
      return { ...t, ok: true, outFile, source: retiredHit.source, bytes: retiredHit.buf.length, nbaId };
    }

    return { ...t, ok: false, outFile: null, source: 'none', bytes: 0, nbaId };
  });

  // 检查有没有任何新拉取文件彼此 MD5 重复（防止某个源返回隐藏的统一默认图！）
  const hashCounts = new Map();
  for (const r of results) {
    if (!r.ok) continue;
    const buf = fs.readFileSync(path.join(PLAYERS_DIR, r.outFile));
    const h = md5(buf);
    r.hash = h;
    hashCounts.set(h, (hashCounts.get(h) || 0) + 1);
  }
  for (const r of results) {
    if (r.ok && hashCounts.get(r.hash) > 1) {
      console.warn(`⚠️ 检测到重复占位图哈希 ${r.hash}，撤销写入: ${r.outFile}`);
      fs.unlinkSync(path.join(PLAYERS_DIR, r.outFile));
      r.ok = false;
      r.source = 'duplicate-placeholder-rejected';
    }
  }

  // 成功升级为 PNG 的旧 .jpg 截图自动清理，并同步更新 playerMedia.ts
  let updatedFaces = { ...currentFaces };
  let upgradedJpgCount = 0;
  let newlyAddedCount = 0;

  for (const r of results) {
    if (!r.ok) continue;
    if (r.replaceJpg) {
      upgradedJpgCount++;
      const oldJpgPath = path.join(PLAYERS_DIR, r.replaceJpg);
      if (fs.existsSync(oldJpgPath)) {
        fs.unlinkSync(oldJpgPath);
      }
      // 将所有指向该旧 .jpg 的 key 全部切到新 .png
      for (const [k, f] of Object.entries(updatedFaces)) {
        if (f === r.replaceJpg) updatedFaces[k] = r.outFile;
      }
    } else {
      newlyAddedCount++;
    }
    for (const k of r.keys) {
      updatedFaces[k] = r.outFile;
    }
  }

  // 把新的 LOCAL_PLAYER_FACES 写回 playerMedia.ts
  const nextFacesJson = JSON.stringify(updatedFaces, null, 2);
  const nextMediaTxt = mediaTxt.replace(
    /const LOCAL_PLAYER_FACES: Record<string, string> = \{[\s\S]*?\};/,
    `const LOCAL_PLAYER_FACES: Record<string, string> = ${nextFacesJson};`
  );
  fs.writeFileSync(MEDIA_PATH, nextMediaTxt, 'utf8');

  const succeeded = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok);

  console.log('\n================ 头像同步汇总 ================');
  console.log(`✅ 成功拉取透明高清 PNG: ${succeeded.length}/${results.length}`);
  console.log(`   - 替换低质 2K .jpg 截图: ${upgradedJpgCount} 张`);
  console.log(`   - 补齐原缺失头像: ${newlyAddedCount} 张`);
  console.log(`⚠️ 暂未命中透明 PNG: ${failed.length} 人`);
  if (failed.length > 0) {
    console.log(
      failed.map((f) => `   - ${f.queryName} (${f.slug}, nbaId=${f.nbaId ?? 'none'}, ${f.source})`).join('\n')
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
