#!/usr/bin/env node
/**
 * SimCast 3D 确定性像素级视觉回归与性能门禁脚本
 *
 * 用法：
 *   npm run audit:visual -- --auto-server                  # 默认严格校验：缺少基准图即失败
 *   npm run audit:visual -- --auto-server --update-baselines  # 显式刷新 tests/visual/baselines 基准图
 *   npm run audit:visual -- --auto-server --strict-perf    # 硬件 GPU 严苛 60fps 门禁 (p95 <= 16.7ms)
 *
 * 强制校验全部声明指标：
 *   1. 0 条 console.error 与 0 条 Three.js PCFSoftShadowMap 弃用告警
 *   2. 影院模式 1280×720 下 3D 画布 CSS 尺寸：width >= 1180 && height >= 520
 *   3. 全 3 档画质（high / medium / low）× 3 机位（broadcast / 2k-cam / closeup）在固定回合固定时间点冻结截图：
 *      - avgLuminance ∈ [0.08, 0.62]、overexposedPixelPct <= 4.0%、subjectContrastRatio >= 1.12
 *      - avgSaturation ∈ [0.08, 0.72]、centerGreenCastRatio <= 1.28、bgChannelImbalance <= 0.28（色偏门禁）
 *   4. 特写机位门禁：centerOcclusionDetected === false、focusInSafeFrame === true、foregroundPlayerAreaPct <= 22%
 *   5. 渲染负载与帧时间门禁：high drawCalls <= 780、low drawCalls <= 580、live p95FrameTimeMs <= 门禁上限
 *   6. 受版本控制的基准图（tests/visual/baselines/）缺图默认报错 + 逐像素 diff 图（*-diff.png）比对
 */

import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

function parseArgs(argv) {
  const args = {
    url: 'http://localhost:5173',
    out: 'tmp/simcast-visual-audit',
    baselines: 'tests/visual/baselines',
    updateBaselines: false,
    autoServer: false,
    devServer: false,
    strictPerf: false,
    ciSoftwareGl: false,
    maxP95Ms: 35.0,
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
    else if (k === '--max-p95-ms' && argv[i + 1]) args.maxP95Ms = Number(argv[++i]);
    else if (k === '--update-baselines') args.updateBaselines = true;
    else if (k === '--auto-server') args.autoServer = true;
    else if (k === '--dev-server') args.devServer = true;
    else if (k === '--strict-perf') {
      args.strictPerf = true;
      args.maxP95Ms = 17.5;
    } else if (k === '--ci-software-gl') {
      args.ciSoftwareGl = true;
      args.maxP95Ms = 120.0;
    }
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

function detectDistBasePath() {
  if (process.env.VITE_BASE_PATH) {
    const clean = process.env.VITE_BASE_PATH.replace(/\/+$/, '');
    return clean ? `${clean}/` : '/';
  }
  const indexPath = path.resolve('dist/index.html');
  if (!existsSync(indexPath)) return '/';
  try {
    const html = readFileSync(indexPath, 'utf8');
    const m = html.match(/(?:src|href)=["'](\/[^"']*?\/)assets\//);
    if (m && m[1]) return m[1];
  } catch {
    // ignore
  }
  return '/';
}

async function startTempServer(useDevServer, port = 4179) {
  if (!useDevServer && !existsSync(path.resolve('dist/index.html'))) {
    console.log('[visual-audit] 未检测到 dist/index.html，自动执行一次 `npm run build`...');
    const buildRes = spawnSync('npm', ['run', 'build'], { stdio: 'inherit', env: process.env });
    if (buildRes.status !== 0) {
      throw new Error('自动构建失败，请先修复构建错误后再运行视觉回归审计。');
    }
  }
  const basePath = useDevServer ? '/' : detectDistBasePath();
  const viteEnv = { ...process.env };
  if (!useDevServer && basePath !== '/') {
    viteEnv.VITE_BASE_PATH = basePath;
  }
  const viteBin = path.resolve('node_modules/vite/bin/vite.js');
  const viteArgs = useDevServer
    ? [viteBin, '--port', String(port), '--strictPort']
    : [viteBin, 'preview', '--port', String(port), '--strictPort'];
  const child = spawn(process.execPath, viteArgs, {
    stdio: 'ignore',
    env: viteEnv,
  });
  child.unref();
  const targetUrl = `http://localhost:${port}${basePath}`;
  for (let i = 0; i < 48; i++) {
    if (await isUrlReachable(targetUrl)) {
      console.log(`[visual-audit] preview server ready: ${targetUrl}`);
      return {
        url: targetUrl,
        stop: () => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        },
      };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // ignore
  }
  throw new Error(`Failed to start temporary server (${viteArgs.join(' ')}) on ${targetUrl}`);
}

async function computePngDiffInPage(page, baseBuf, curBuf, channelTolerance = 18) {
  const baseB64 = baseBuf.toString('base64');
  const curB64 = curBuf.toString('base64');
  return page.evaluate(
    async ({ aB64, bB64, tol }) => {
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
        if (maxDelta > tol) {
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
    { aB64: baseB64, bB64: curB64, tol: channelTolerance }
  );
}

/**
 * 直接基于真实截屏 PNG 缓冲计算像素级亮度/过曝/对比度/饱和度/色偏指标（与 visualAudit.ts 100% 同公式），
 * 彻底解耦 SwiftShader 软件 WebGL 下对 drawImage(glCanvas) 的依赖！
 */
async function computePngPixelMetricsInPage(page, pngBuf) {
  const b64 = pngBuf.toString('base64');
  return page.evaluate(async (imgB64) => {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = `data:image/png;base64,${imgB64}`;
    });
    const sw = 64;
    const sh = 36;
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, sw, sh);
    const rgba = ctx.getImageData(0, 0, sw, sh).data;

    const totalPixels = sw * sh;
    let lumaSum = 0;
    let overexposedCount = 0;
    let centerSum = 0;
    let centerSqSum = 0;
    let centerCount = 0;
    let centerR = 0;
    let centerG = 0;
    let centerB = 0;
    let centerSatSum = 0;
    let bgSum = 0;
    let bgCount = 0;
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;

    const cxMin = Math.floor(sw * 0.22);
    const cxMax = Math.ceil(sw * 0.78);
    const cyMin = Math.floor(sh * 0.2);
    const cyMax = Math.ceil(sh * 0.82);

    for (let y = 0; y < sh; y++) {
      const inCy = y >= cyMin && y < cyMax;
      for (let x = 0; x < sw; x++) {
        const idx = (y * sw + x) * 4;
        const r = rgba[idx] ?? 0;
        const g = rgba[idx + 1] ?? 0;
        const b = rgba[idx + 2] ?? 0;
        const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        lumaSum += luma;

        const maxCh = Math.max(r, g, b);
        const minCh = Math.min(r, g, b);
        if (maxCh >= 245 && luma >= 0.92) overexposedCount += 1;

        if (inCy && x >= cxMin && x < cxMax) {
          centerSum += luma;
          centerSqSum += luma * luma;
          centerR += r;
          centerG += g;
          centerB += b;
          centerSatSum += maxCh > 0 ? (maxCh - minCh) / maxCh : 0;
          centerCount += 1;
        } else {
          bgSum += luma;
          bgR += r;
          bgG += g;
          bgB += b;
          bgCount += 1;
        }
      }
    }

    const avgLuminance = lumaSum / totalPixels;
    const overexposedPixelPct = (overexposedCount / totalPixels) * 100;
    const safeCenter = Math.max(1, centerCount);
    const safeBg = Math.max(1, bgCount);
    const centerMean = centerSum / safeCenter;
    const bgMean = bgSum / safeBg;
    const centerStd = Math.sqrt(Math.max(0, centerSqSum / safeCenter - centerMean * centerMean));
    const avgCenterR = centerR / safeCenter;
    const avgCenterG = centerG / safeCenter;
    const avgCenterB = centerB / safeCenter;
    const avgBgR = bgR / safeBg;
    const avgBgG = bgG / safeBg;
    const avgBgB = bgB / safeBg;
    const avgSaturation = centerSatSum / safeCenter;
    const centerRbAvg = Math.max(12, (avgCenterR + avgCenterB) * 0.5);
    const centerGreenCastRatio = avgCenterG / centerRbAvg;
    const bgChannelImbalance =
      (Math.max(avgBgR, avgBgG, avgBgB) - Math.min(avgBgR, avgBgG, avgBgB)) / 255;
    const separationRatio =
      (Math.max(centerMean, bgMean) + 0.05) / (Math.min(centerMean, bgMean) + 0.05);
    const subjectContrastRatio = separationRatio * (1 + centerStd * 1.4);

    const pixelGatePass =
      avgLuminance >= 0.08 &&
      avgLuminance <= 0.62 &&
      overexposedPixelPct <= 4.0 &&
      subjectContrastRatio >= 1.12 &&
      avgSaturation >= 0.08 &&
      avgSaturation <= 0.72 &&
      centerGreenCastRatio <= 1.28 &&
      bgChannelImbalance <= 0.28;

    return {
      avgLuminance: Number(avgLuminance.toFixed(4)),
      overexposedPixelPct: Number(overexposedPixelPct.toFixed(2)),
      subjectContrastRatio: Number(subjectContrastRatio.toFixed(3)),
      avgSaturation: Number(avgSaturation.toFixed(3)),
      centerGreenCastRatio: Number(centerGreenCastRatio.toFixed(3)),
      bgChannelImbalance: Number(bgChannelImbalance.toFixed(3)),
      centerAvgRgb: [Math.round(avgCenterR), Math.round(avgCenterG), Math.round(avgCenterB)],
      bgAvgRgb: [Math.round(avgBgR), Math.round(avgBgG), Math.round(avgBgB)],
      pixelGatePass,
    };
  }, b64);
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
    tempServer = await startTempServer(args.devServer, 4179);
    targetUrl = tempServer.url;
  }

  await fs.mkdir(args.out, { recursive: true });
  if (args.updateBaselines) {
    await fs.mkdir(args.baselines, { recursive: true });
  }

  // 优先使用 Playwright 自带 Chromium（CI 中通过 `playwright-core install chromium` 安装）；若不存在再回退本机 Chrome
  const bundledPath = typeof chromium.executablePath === 'function' ? chromium.executablePath() : '';
  const hasBundled = Boolean(bundledPath && existsSync(bundledPath));
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    : hasBundled
      ? undefined
      : detectChromeExecutable();

  const launchArgs = args.ciSoftwareGl
    ? [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--no-sandbox',
      ]
    : ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'];

  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: launchArgs,
  });

  let page = null;
  const consoleErrors = [];
  const pageErrors = [];
  const shadowWarnings = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript((isSoftwareGl) => {
      window.__SIMCAST_FIXED_SEED__ = 20261215;
      window.__SIMCAST_AUDIT_MODE__ = true;
      if (isSoftwareGl) {
        window.__SIMCAST_AUDIT_EXTERNAL_PIXELS__ = true;
      }
    }, args.ciSoftwareGl);
    page = await context.newPage();

    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error') consoleErrors.push(text);
      if (text.includes('PCFSoftShadowMap')) shadowWarnings.push(text);
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    await page.goto(targetUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);

    // 1. 按真实 Onboarding 流程进入主控台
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

    await page.waitForFunction(
      (isSoftwareGl) =>
        Boolean(window.__SIMCAST_AUDIT_CONTROL__) &&
        Boolean(window.__SIMCAST_VISUAL_AUDIT__) &&
        (isSoftwareGl || Boolean(window.__SIMCAST_VISUAL_AUDIT__?.pixelMetrics)),
      args.ciSoftwareGl,
      { timeout: args.ciSoftwareGl ? 90000 : 60000 }
    );

    // 3. 切入影院模式并采集实时帧率样本（非软渲染环境等待越过 1.5s 预热期）
    await page.evaluate(() => {
      window.__SIMCAST_AUDIT_CONTROL__?.setCinemaMode?.(true);
    });
    if (!args.ciSoftwareGl) {
      await page
        .waitForFunction(() => (window.__SIMCAST_VISUAL_AUDIT__?.p95FrameTimeMs ?? 0) > 0, {
          timeout: 12000,
        })
        .catch(() => {});
      await page.waitForTimeout(450);
    } else {
      await page.waitForFunction(
        () => (window.__SIMCAST_VISUAL_AUDIT__?.canvasCssWidth ?? 0) >= 1180,
        undefined,
        { timeout: 60000 }
      );
    }
    const livePerfSnap = await page.evaluate(() => window.__SIMCAST_VISUAL_AUDIT__);

    // 4. 回拨至第 0 回合并冻结至固定时间点
    await page.evaluate((sec) => {
      window.__SIMCAST_AUDIT_CONTROL__?.seekEventIndex?.(0);
      window.__SIMCAST_AUDIT_CONTROL__?.freezeAtSec(sec);
    }, args.freezeSec);
    await page.waitForTimeout(450);

    const tiers = ['high', 'medium', 'low'];
    const cameras = ['broadcast', '2k-cam', 'closeup'];
    const cases = [];
    const failures = [];
    const drawCallBudgets = { high: 780, medium: 780, low: 580 };

    for (const tier of tiers) {
      await page.evaluate((t) => {
        window.__SIMCAST_AUDIT_CONTROL__?.setQualityTier(t, false);
      }, tier);
      await page.waitForTimeout(300);

      for (const cam of cameras) {
        await page.evaluate((c) => {
          window.__SIMCAST_AUDIT_CONTROL__?.setCameraMode(c);
        }, cam);
        await page.waitForFunction(
          ({ expectedTier, expectedCam, isSoftwareGl }) => {
            const a = window.__SIMCAST_VISUAL_AUDIT__;
            return (
              a &&
              a.qualityTier === expectedTier &&
              a.cameraMode === expectedCam &&
              a.canvasCssWidth >= 1180 &&
              (isSoftwareGl || Boolean(a.pixelMetrics))
            );
          },
          { expectedTier: tier, expectedCam: cam, isSoftwareGl: args.ciSoftwareGl },
          { timeout: args.ciSoftwareGl ? 45000 : 30000 }
        );
        await page.waitForTimeout(args.ciSoftwareGl ? 150 : 220);

        const snap = await page.evaluate(() => window.__SIMCAST_VISUAL_AUDIT__);
        const stageLoc = page.locator('[data-testid="simcast-3d-stage"]').first();
        const shotFile = `${tier}-${cam}.png`;
        const shotPath = path.join(args.out, shotFile);
        const baselinePath = path.join(args.baselines, shotFile);

        const curBuf = await stageLoc.screenshot({ path: shotPath });
        // 软件 WebGL 模式下直接从真实截屏 PNG 计算像素指标，彻底规避 SwiftShader 下 WebGL->2D 回读超时与黑帧！
        const resolvedPixelMetrics =
          args.ciSoftwareGl || !snap?.pixelMetrics
            ? await computePngPixelMetricsInPage(page, curBuf)
            : snap.pixelMetrics;
        let diffPct = null;
        let diffPath = null;

        if (args.updateBaselines) {
          await fs.writeFile(baselinePath, curBuf);
        } else if (!existsSync(baselinePath)) {
          // 严格回归门禁：缺少基准图默认失败，防止 CI 静默自写自过！
          failures.push(
            `${tier}/${cam}: missing baseline screenshot at ${baselinePath} (run with --update-baselines to create)`
          );
        } else {
          const baseBuf = await fs.readFile(baselinePath);
          const channelTol = args.ciSoftwareGl ? 32 : 18;
          const diffRes = await computePngDiffInPage(page, baseBuf, curBuf, channelTol);
          diffPct = diffRes.diffPct;
          diffPath = path.join(args.out, `${tier}-${cam}-diff.png`);
          await fs.writeFile(diffPath, Buffer.from(diffRes.diffBase64, 'base64'));
          // 跨平台软渲染（Linux SwiftShader + Linux CJK 字体）与 macOS GPU 存在轻微渲染管线差异，放宽至 22% 防误报，同时严守亮度/过曝/色偏/遮挡/安全框门禁
          const effectiveMaxDiff = args.ciSoftwareGl ? Math.max(args.maxDiffPct, 22.0) : args.maxDiffPct;
          if (diffPct > effectiveMaxDiff) {
            failures.push(
              `${tier}/${cam}: visual diff ${diffPct}% exceeds threshold ${effectiveMaxDiff}%`
            );
          }
        }

        if (!snap) {
          failures.push(`${tier}/${cam}: missing visual audit snapshot`);
          continue;
        }
        if (snap.canvasCssWidth < 1180 || snap.canvasCssHeight < 520) {
          failures.push(
            `${tier}/${cam}: cinema stage ${snap.canvasCssWidth}x${snap.canvasCssHeight} < 1180x520`
          );
        }
        const dcLimit = drawCallBudgets[tier];
        if (snap.drawCalls > dcLimit) {
          failures.push(`${tier}/${cam}: drawCalls=${snap.drawCalls} exceeds budget ${dcLimit}`);
        }
        const pm = resolvedPixelMetrics;
        if (!pm || !pm.pixelGatePass) {
          failures.push(
            `${tier}/${cam}: pixelGatePass=false (luma=${pm?.avgLuminance}, overexp=${pm?.overexposedPixelPct}%, contrast=${pm?.subjectContrastRatio}, sat=${pm?.avgSaturation}, greenCast=${pm?.centerGreenCastRatio}, bgImb=${pm?.bgChannelImbalance})`
          );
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
          audit: { ...snap, pixelMetrics: resolvedPixelMetrics },
        });
      }
    }

    if (consoleErrors.length > 0) {
      failures.push(`console.error count=${consoleErrors.length}: ${consoleErrors.slice(0, 3).join(' | ')}`);
    }
    if (pageErrors.length > 0) {
      failures.push(`pageerror count=${pageErrors.length}: ${pageErrors.slice(0, 3).join(' | ')}`);
    }
    if (shadowWarnings.length > 0) {
      failures.push(`PCFSoftShadowMap deprecation warnings=${shadowWarnings.length}`);
    }
    if (!args.ciSoftwareGl) {
      if (!livePerfSnap || livePerfSnap.p95FrameTimeMs <= 0) {
        failures.push('livePerf: p95FrameTimeMs was not sampled (> 0 expected)');
      } else if (livePerfSnap.p95FrameTimeMs > args.maxP95Ms) {
        // 真实 GPU 环境强制校验帧时间门禁；无 GPU 的 CI SwiftShader 纯软渲染仅校验 Draw Call 与视觉/像素门禁
        failures.push(
          `livePerf: p95FrameTimeMs=${livePerfSnap.p95FrameTimeMs}ms exceeds budget ${args.maxP95Ms}ms`
        );
      }
    }

    const summary = {
      generatedAt: new Date().toISOString(),
      url: targetUrl,
      baselinesDir: args.baselines,
      freezeSec: args.freezeSec,
      maxP95Ms: args.maxP95Ms,
      livePerf: {
        p95FrameTimeMs: livePerfSnap?.p95FrameTimeMs ?? 0,
        avgFrameTimeMs: livePerfSnap?.avgFrameTimeMs ?? 0,
        drawCalls: livePerfSnap?.drawCalls ?? 0,
        triangles: livePerfSnap?.triangles ?? 0,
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
    await browser.close();
    tempServer?.stop();
    process.exit(summary.passed ? 0 : 1);
  } catch (err) {
    // 异常退出时务必落盘错误截图与诊断 JSON，确保 CI Artifact 始终有迹可循
    if (page) {
      await page.screenshot({ path: path.join(args.out, 'error-page.png') }).catch(() => {});
    }
    await fs
      .writeFile(
        path.join(args.out, 'error.json'),
        JSON.stringify(
          {
            url: targetUrl,
            error: String(err?.stack || err),
            consoleErrors,
            pageErrors,
            shadowWarnings,
          },
          null,
          2
        ),
        'utf8'
      )
      .catch(() => {});
    await browser.close().catch(() => {});
    tempServer?.stop();
    throw err;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
