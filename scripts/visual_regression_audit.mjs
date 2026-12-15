#!/usr/bin/env node
/**
 * SimCast 3D 确定性像素级视觉回归与多画质档基准门禁脚本
 *
 * 用法：
 *   npm run audit:visual -- --url http://localhost:5173
 *   npm run audit:visual -- --url http://localhost:5173 --update-baselines
 *   npm run audit:visual -- --auto-server
 *
 * 强制校验全部声明指标：
 *   1. 0 条 console.error 与 0 条 Three.js PCFSoftShadowMap 弃用告警
 *   2. 影院模式 1280×720 下 3D 画布 CSS 尺寸：width >= 1180 && height >= 520
 *   3. 全 4 档画质（high / ultra / medium / low）× 3 机位（broadcast / 2k-cam / closeup）在固定回合固定时间点冻结截图：
 *      - avgLuminance ∈ [0.08, 0.62]
 *      - overexposedPixelPct <= 4.0%
 *      - subjectContrastRatio >= 1.12
 *      - Ultra 与 High 平均亮度差 <= 0.08（防止 Ultra 泛白/发灰回归）
 *   4. 特写机位门禁：centerOcclusionDetected === false、focusInSafeFrame === true、foregroundPlayerAreaPct <= 22%
 *   5. 实时采样 p95FrameTimeMs（--strict-perf 模式下要求 <= 16.7ms）
 *   6. 基准截图（baseline）落盘与逐像素差异图（*-diff.png）比对
 */

import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

function parseArgs(argv) {
  const args = {
    url: 'http://localhost:5173',
    out: 'tmp/simcast-visual-audit',
    baselines: 'tmp/simcast-visual-baselines',
    updateBaselines: false,
    autoServer: false,
    strictPerf: false,
    freezeSec: 1.2,
    maxDiffPct: 6.0,
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--url' && argv[i + 1]) args.url = argv[++i];
    else if (k === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (k === '--baselines' && argv[i + 1]) args.baselines = argv[++i];
    else if (k === '--freeze-sec' && argv[i + 1]) args.freezeSec = Number(argv[++i]);
    else if (k === '--max-diff-pct' && argv[i + 1]) args.maxDiffPct = Number(argv[++i]);
    else if (k === '--update-baselines') args.updateBaselines = true;
    else if (k === '--auto-server') args.autoServer = true;
    else if (k === '--strict-perf') args.strictPerf = true;
  }
  return args;
}

function detectChromeExecutable() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  return candidates.find((p) => existsSync(p));
}

async function isUrlReachable(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

async function startTempServer(port = 4179) {
  const child = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], {
    stdio: 'pipe',
    env: process.env,
  });
  const targetUrl = `http://localhost:${port}`;
  for (let i = 0; i < 40; i++) {
    if (await isUrlReachable(targetUrl)) {
      return { url: targetUrl, stop: () => child.kill('SIGTERM') };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill('SIGTERM');
  throw new Error(`Failed to start temporary preview server on ${targetUrl}`);
}

async function computePngDiffInPage(page, baseBuf, curBuf) {
  const baseB64 = baseBuf.toString('base64');
  const curB64 = curBuf.toString('base64');
  return page.evaluate(
    async ({ aB64, bB64 }) => {
      const loadImg = (b64) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = `data:image/png;base64,${b64}`;
        });
      const [imgA, imgB] = await Promise.all([loadImg(aB64), loadImg(bB64)]);
      const w = Math.min(imgA.width, imgB.width);
      const h = Math.min(imgA.height, imgB.height);
      const cA = document.createElement('canvas');
      const cB = document.createElement('canvas');
      const cDiff = document.createElement('canvas');
      cA.width = cB.width = cDiff.width = w;
      cA.height = cB.height = cDiff.height = h;
      const ctxA = cA.getContext('2d');
      const ctxB = cB.getContext('2d');
      const ctxD = cDiff.getContext('2d');
      ctxA.drawImage(imgA, 0, 0, w, h);
      ctxB.drawImage(imgB, 0, 0, w, h);
      const dA = ctxA.getImageData(0, 0, w, h).data;
      const dB = ctxB.getImageData(0, 0, w, h).data;
      const out = ctxD.createImageData(w, h);
      let diffPixels = 0;
      const total = w * h;
      for (let i = 0; i < total; i++) {
        const p = i * 4;
        const dr = Math.abs(dA[p] - dB[p]);
        const dg = Math.abs(dA[p + 1] - dB[p + 1]);
        const db = Math.abs(dA[p + 2] - dB[p + 2]);
        const maxDelta = Math.max(dr, dg, db);
        if (maxDelta > 18) {
          diffPixels += 1;
          out.data[p] = 255;
          out.data[p + 1] = 48;
          out.data[p + 2] = 88;
          out.data[p + 3] = 255;
        } else {
          out.data[p] = Math.round(dB[p] * 0.35);
          out.data[p + 1] = Math.round(dB[p + 1] * 0.35);
          out.data[p + 2] = Math.round(dB[p + 2] * 0.35);
          out.data[p + 3] = 255;
        }
      }
      ctxD.putImageData(out, 0, 0);
      const diffDataUrl = cDiff.toDataURL('image/png');
      return {
        diffPct: Number(((diffPixels / Math.max(1, total)) * 100).toFixed(2)),
        diffBase64: diffDataUrl.replace(/^data:image\/png;base64,/, ''),
      };
    },
    { aB64: baseB64, bB64: curB64 }
  );
}

async function main() {
  const args = parseArgs(process.argv);
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    try {
      ({ chromium } = await import('playwright'));
    } catch {
      console.error(
        '[visual-audit] 未检测到 playwright-core / playwright，请先执行 `npm install`。'
      );
      process.exit(2);
    }
  }

  let tempServer = null;
  let targetUrl = args.url;
  if (args.autoServer || !(await isUrlReachable(targetUrl))) {
    tempServer = await startTempServer(4179);
    targetUrl = tempServer.url;
  }

  await fs.mkdir(args.out, { recursive: true });
  await fs.mkdir(args.baselines, { recursive: true });

  const executablePath = detectChromeExecutable();
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    // 注入确定性种子（仅作用于视觉回归脚本，保证多次运行进入完全一致的比赛与回合，从而能做可复现像素比对！）
    await context.addInitScript(() => {
      window.__SIMCAST_FIXED_SEED__ = 20261215;
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const shadowWarnings = [];
    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error') consoleErrors.push(text);
      if (text.includes('PCFSoftShadowMap')) shadowWarnings.push(text);
    });

    await page.goto(targetUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);

    // 1. 按真实 Onboarding 流程进入主控台（支持 data-testid 精准定位）
    const startBtn = page
      .locator('[data-testid="onboarding-start-new"], button:has-text("开启全新王朝")')
      .first();
    if (await startBtn.isVisible().catch(() => false)) {
      await startBtn.click();
      await page
        .locator('[data-testid="onboarding-next-team"], button:has-text("下一步：选择执教豪门")')
        .first()
        .click();
      await page
        .locator('[data-testid="onboarding-next-briefing"], button:has-text("下一步")')
        .first()
        .click();
      await page
        .locator('[data-testid="onboarding-launch-dynasty"], button:has-text("签署合同")')
        .first()
        .click();
    }

    // 2. 启动真实 2K 虚拟播报（SimCast 3D）
    const launchSimBtn = page
      .locator('[data-testid="launch-simcast-btn"], button:has-text("2K 虚拟播报")')
      .first();
    await launchSimBtn.waitFor({ state: 'visible', timeout: 20000 });
    await launchSimBtn.click();

    // 等待 3D 舞台与审计控制句柄就绪
    await page.waitForFunction(
      () =>
        Boolean(window.__SIMCAST_AUDIT_CONTROL__) &&
        Boolean(window.__SIMCAST_VISUAL_AUDIT__?.pixelMetrics),
      { timeout: 35000 }
    );

    // 3. 切入影院模式并在实时播放态采集足够越过预热期的帧率性能样本（p95FrameTimeMs > 0）
    await page.evaluate(() => {
      window.__SIMCAST_AUDIT_CONTROL__?.setCinemaMode?.(true);
    });
    await page.waitForFunction(
      () => (window.__SIMCAST_VISUAL_AUDIT__?.p95FrameTimeMs ?? 0) > 0,
      { timeout: 12000 }
    ).catch(() => {});
    await page.waitForTimeout(500);
    const livePerfSnap = await page.evaluate(() => window.__SIMCAST_VISUAL_AUDIT__);

    // 4. 回拨至第 0 回合并冻结到固定时间点（确保跨次运行 100% 同一回合、同一帧、可重复像素回归！）
    await page.evaluate((sec) => {
      window.__SIMCAST_AUDIT_CONTROL__?.seekEventIndex?.(0);
      window.__SIMCAST_AUDIT_CONTROL__?.freezeAtSec(sec);
    }, args.freezeSec);
    await page.waitForTimeout(450);

    const tiers = ['high', 'ultra', 'medium', 'low'];
    const cameras = ['broadcast', '2k-cam', 'closeup'];
    const cases = [];
    const failures = [];

    const lumaByTierCamera = new Map();

    for (const tier of tiers) {
      await page.evaluate((t) => {
        window.__SIMCAST_AUDIT_CONTROL__?.setQualityTier(t, false);
      }, tier);
      await page.waitForTimeout(300);

      for (const cam of cameras) {
        await page.evaluate((c) => {
          window.__SIMCAST_AUDIT_CONTROL__?.setCameraMode(c);
        }, cam);
        // 等待像素采样刷新
        await page.waitForFunction(
          ({ expectedTier, expectedCam }) => {
            const a = window.__SIMCAST_VISUAL_AUDIT__;
            return (
              a &&
              a.qualityTier === expectedTier &&
              a.cameraMode === expectedCam &&
              Boolean(a.pixelMetrics)
            );
          },
          { expectedTier: tier, expectedCam: cam },
          { timeout: 10000 }
        );
        await page.waitForTimeout(260);

        const snap = await page.evaluate(() => window.__SIMCAST_VISUAL_AUDIT__);
        const stageLoc = page.locator('[data-testid="simcast-3d-stage"]').first();
        const shotFile = `${tier}-${cam}.png`;
        const shotPath = path.join(args.out, shotFile);
        const baselinePath = path.join(args.baselines, shotFile);

        const curBuf = await stageLoc.screenshot({ path: shotPath });
        let diffPct = null;
        let diffPath = null;

        if (args.updateBaselines || !existsSync(baselinePath)) {
          await fs.writeFile(baselinePath, curBuf);
        } else {
          const baseBuf = await fs.readFile(baselinePath);
          const diffRes = await computePngDiffInPage(page, baseBuf, curBuf);
          diffPct = diffRes.diffPct;
          diffPath = path.join(args.out, `${tier}-${cam}-diff.png`);
          await fs.writeFile(diffPath, Buffer.from(diffRes.diffBase64, 'base64'));
          if (diffPct > args.maxDiffPct) {
            failures.push(
              `${tier}/${cam}: visual diff ${diffPct}% exceeds threshold ${args.maxDiffPct}%`
            );
          }
        }

        // 逐项校验声明门禁
        if (!snap) {
          failures.push(`${tier}/${cam}: missing visual audit snapshot`);
          continue;
        }
        if (snap.canvasCssWidth < 1180 || snap.canvasCssHeight < 520) {
          failures.push(
            `${tier}/${cam}: cinema stage ${snap.canvasCssWidth}x${snap.canvasCssHeight} < 1180x520`
          );
        }
        const pm = snap.pixelMetrics;
        if (!pm || !pm.pixelGatePass) {
          failures.push(
            `${tier}/${cam}: pixelGatePass=false (luma=${pm?.avgLuminance}, overexposed=${pm?.overexposedPixelPct}%, contrast=${pm?.subjectContrastRatio})`
          );
        } else {
          lumaByTierCamera.set(`${tier}:${cam}`, pm.avgLuminance);
        }
        if (cam === 'closeup') {
          if (snap.centerOcclusionDetected) {
            failures.push(`${tier}/closeup: centerOcclusionDetected=true`);
          }
          if (!snap.focusInSafeFrame) {
            failures.push(
              `${tier}/closeup: focusInSafeFrame=false (hRatio=${snap.focusScreenHeightRatio}, headroom=${snap.focusHeadroomRatio})`
            );
          }
          if (snap.foregroundPlayerAreaPct > 22) {
            failures.push(
              `${tier}/closeup: foregroundPlayerAreaPct=${snap.foregroundPlayerAreaPct}% > 22%`
            );
          }
        }

        cases.push({
          tier,
          camera: cam,
          screenshot: shotPath,
          baseline: baselinePath,
          diffImage: diffPath,
          diffPct,
          audit: snap,
        });
      }
    }

    // 校验 Ultra 绝不会比 High 泛白/发灰（亮度漂移 <= 0.08）
    for (const cam of cameras) {
      const highLuma = lumaByTierCamera.get(`high:${cam}`);
      const ultraLuma = lumaByTierCamera.get(`ultra:${cam}`);
      if (highLuma !== undefined && ultraLuma !== undefined) {
        const delta = Math.abs(ultraLuma - highLuma);
        if (delta > 0.08) {
          failures.push(
            `ultra/${cam}: luminance drift vs high is ${delta.toFixed(3)} (> 0.08; high=${highLuma}, ultra=${ultraLuma})`
          );
        }
      }
    }

    if (consoleErrors.length > 0) {
      failures.push(`console.error count=${consoleErrors.length}: ${consoleErrors.slice(0, 3).join(' | ')}`);
    }
    if (shadowWarnings.length > 0) {
      failures.push(`PCFSoftShadowMap deprecation warnings=${shadowWarnings.length}`);
    }
    if (!livePerfSnap || livePerfSnap.p95FrameTimeMs <= 0) {
      failures.push('livePerf: p95FrameTimeMs was not sampled (> 0 expected)');
    }
    if (args.strictPerf && livePerfSnap && livePerfSnap.p95FrameTimeMs > 16.7) {
      failures.push(`strictPerf: live p95FrameTimeMs=${livePerfSnap.p95FrameTimeMs} > 16.7ms`);
    }

    const summary = {
      generatedAt: new Date().toISOString(),
      url: targetUrl,
      freezeSec: args.freezeSec,
      livePerf: {
        p95FrameTimeMs: livePerfSnap?.p95FrameTimeMs ?? 0,
        avgFrameTimeMs: livePerfSnap?.avgFrameTimeMs ?? 0,
        canvasCssWidth: livePerfSnap?.canvasCssWidth ?? 0,
        canvasCssHeight: livePerfSnap?.canvasCssHeight ?? 0,
      },
      consoleErrors,
      shadowWarnings,
      failures,
      passed: failures.length === 0,
      cases,
    };

    await fs.writeFile(path.join(args.out, 'report.json'), JSON.stringify(summary, null, 2), 'utf8');
    console.log(
      JSON.stringify(
        {
          passed: summary.passed,
          cases: cases.length,
          livePerf: summary.livePerf,
          failures,
        },
        null,
        2
      )
    );
    if (!summary.passed) process.exit(1);
  } finally {
    await browser.close();
    tempServer?.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
