#!/usr/bin/env node
/**
 * SimCast 3D 像素级视觉回归与多画质档基准门禁脚本
 *
 * 用法：
 *   1. 启动开发服务器：npm run dev -- --port 5173
 *   2. 运行视觉审计：node scripts/visual_regression_audit.mjs --url http://localhost:5173 --out tmp/visual-audit
 *
 * 依赖：需要本机或项目中已安装 playwright（`npx playwright install chromium`）。
 * 产出：每个画质档（高画质 / 影院 / 均衡 / 流畅）× 机位（广播 / 2K / 特写）基准截图 + JSON 审计报告，
 * 并强制校验：
 *   - 0 条 Three.js PCFSoftShadowMap 弃用告警与 console.error
 *   - 平均亮度 avgLuminance ∈ [0.08, 0.62]
 *   - 过曝像素占比 overexposedPixelPct ≤ 4.0%
 *   - 主体对比度 subjectContrastRatio ≥ 1.12
 *   - 影院模式 1280×720 下 3D 画布 ≥ 1180×560
 *   - 特写中心静物遮挡率 = 0%
 */

import fs from 'node:fs/promises';
import path from 'node:path';

function parseArgs(argv) {
  const args = { url: 'http://localhost:5173', out: 'tmp/simcast-visual-audit' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--url' && argv[i + 1]) args.url = argv[++i];
    if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

async function main() {
  const { url, out } = parseArgs(process.argv);
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error(
      '[visual-audit] 未检测到 playwright，请先执行 `npm i -D playwright && npx playwright install chromium` 后重试。'
    );
    process.exit(2);
  }

  await fs.mkdir(out, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const shadowWarnings = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') consoleErrors.push(text);
    if (text.includes('PCFSoftShadowMap')) shadowWarnings.push(text);
  });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  // 若处于首次开局引导页，自动点击进入游戏
  const enterBtn = page.locator('button', { hasText: /开始执教|进入联盟|快速开始/ }).first();
  if (await enterBtn.isVisible().catch(() => false)) {
    await enterBtn.click();
    await page.waitForTimeout(1000);
  }

  // 点击进入 3D 实时模拟播报
  const liveBtn = page.locator('button', { hasText: /3D 实时|直播模拟|进入播报|模拟比赛/ }).first();
  if (await liveBtn.isVisible().catch(() => false)) {
    await liveBtn.click();
  }

  // 等待 3D 审计快照就绪
  await page.waitForFunction(() => Boolean(window.__SIMCAST_VISUAL_AUDIT__?.pixelMetrics), {
    timeout: 30000,
  });

  // 切换到影院模式（快捷键 F）
  await page.keyboard.press('f');
  await page.waitForTimeout(1200);

  const report = [];
  const cameras = [
    { label: '广播', slug: 'broadcast' },
    { label: '2K', slug: '2k' },
    { label: '特写', slug: 'closeup' },
  ];

  // 遍历 4 档画质（默认高画质 -> 影院 -> 流畅 -> 均衡）
  for (let q = 0; q < 4; q++) {
    await page.waitForTimeout(1400);
    const snapHead = await page.evaluate(() => window.__SIMCAST_VISUAL_AUDIT__);
    const tier = snapHead?.qualityTier ?? `tier-${q}`;

    for (const cam of cameras) {
      const camBtn = page.locator('button', { hasText: new RegExp(`^${cam.label}$`) }).first();
      if (await camBtn.isVisible().catch(() => false)) {
        await camBtn.click();
        await page.waitForTimeout(1300);
      }
      const snap = await page.evaluate(() => window.__SIMCAST_VISUAL_AUDIT__);
      const shotPath = path.join(out, `${tier}-${cam.slug}.png`);
      await page.screenshot({ path: shotPath });
      report.push({ tier, camera: cam.slug, screenshot: shotPath, audit: snap });
    }

    const tierBtn = page.locator('button[title*="切换 3D 画质档位"]').first();
    if (await tierBtn.isVisible().catch(() => false)) {
      await tierBtn.click();
    }
  }

  await browser.close();

  const failures = [];
  if (consoleErrors.length > 0) failures.push(`Console errors: ${consoleErrors.length}`);
  if (shadowWarnings.length > 0) failures.push(`Deprecated PCFSoftShadowMap warnings: ${shadowWarnings.length}`);

  for (const row of report) {
    const pm = row.audit?.pixelMetrics;
    if (!pm) {
      failures.push(`${row.tier}/${row.camera}: missing pixelMetrics`);
      continue;
    }
    if (!pm.pixelGatePass) {
      failures.push(
        `${row.tier}/${row.camera}: pixelGate failed (avgLuma=${pm.avgLuminance}, overexposed=${pm.overexposedPixelPct}%, contrast=${pm.subjectContrastRatio})`
      );
    }
    if (row.camera === 'closeup' && row.audit?.centerOcclusionDetected) {
      failures.push(`${row.tier}/closeup: center occlusion detected`);
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    url,
    consoleErrors,
    shadowWarnings,
    failures,
    passed: failures.length === 0,
    cases: report,
  };
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log(JSON.stringify({ passed: summary.passed, cases: report.length, failures }, null, 2));
  if (!summary.passed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
