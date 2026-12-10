import * as THREE from 'three';
import type { FacialHairId } from './playerAppearanceDNA';

/**
 * 真实互联网开源 CC0 PBR 贴图包 + 高精度 CG 风格化人脸/球衣/肌理贴图生成器
 *
 * 外部扫描 PBR 贴图来源：Poly Haven (https://polyhaven.com, CC0 1.0 Public Domain)
 * 已离线压缩打包至 public/assets/textures/pbr/（总计 ~278 KB，零运行时外网跨域依赖）：
 * - cotton_jersey (jersey_nor.jpg / jersey_rough.jpg) -> NBA 球衣与短裤网眼织物法线/粗糙度
 * - bi_stretch    (knit_nor.jpg   / knit_rough.jpg)   -> 压缩护臂袖套、紧身裤、罗纹球袜与领口织纹
 * - leather_white (leather_nor.jpg / leather_rough.jpg) -> 签名篮球鞋皮革鞋面与真皮篮球颗粒法线
 */

export interface PbrTexturePack {
  jerseyNormal: THREE.Texture;
  jerseyRoughness: THREE.Texture;
  knitNormal: THREE.Texture;
  knitRoughness: THREE.Texture;
  leatherNormal: THREE.Texture;
  leatherRoughness: THREE.Texture;
}

const ASSET_BASE = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');

let cachedPbrPromise: Promise<PbrTexturePack | null> | null = null;

function loadRepeatTexture(
  loader: THREE.TextureLoader,
  url: string,
  repeatX: number,
  repeatY: number
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = 4;
        tex.userData.pbrShared = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

/**
 * 单次异步加载并全局缓存 6 张 CC0 Poly Haven PBR 法线与粗糙度贴图（SSR/Node 测试安全降级为 null）
 */
export function loadPbrTexturePack(): Promise<PbrTexturePack | null> {
  if (cachedPbrPromise) return cachedPbrPromise;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  const loader = new THREE.TextureLoader();
  const base = `${ASSET_BASE}assets/textures/pbr/`;
  cachedPbrPromise = Promise.all([
    loadRepeatTexture(loader, `${base}jersey_nor.jpg`, 3, 3),
    loadRepeatTexture(loader, `${base}jersey_rough.jpg`, 3, 3),
    loadRepeatTexture(loader, `${base}knit_nor.jpg`, 3, 3),
    loadRepeatTexture(loader, `${base}knit_rough.jpg`, 3, 3),
    loadRepeatTexture(loader, `${base}leather_nor.jpg`, 2, 2),
    loadRepeatTexture(loader, `${base}leather_rough.jpg`, 2, 2),
  ])
    .then(
      ([
        jerseyNormal,
        jerseyRoughness,
        knitNormal,
        knitRoughness,
        leatherNormal,
        leatherRoughness,
      ]) => ({
        jerseyNormal,
        jerseyRoughness,
        knitNormal,
        knitRoughness,
        leatherNormal,
        leatherRoughness,
      })
    )
    .catch(() => {
      cachedPbrPromise = null;
      return null;
    });
  return cachedPbrPromise;
}

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

function rgbCss(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a >= 1 ? `rgb(${cr},${cg},${cb})` : `rgba(${cr},${cg},${cb},${a.toFixed(3)})`;
}

/**
 * 生成 512×512 高精度 CG 风格化球员面部 Albedo 贴图（严格对齐 athlete-head.glb 柱面 UV！）
 *
 * UV 坐标对齐（与 scultaAssetLoader.buildCylindricalBodyUVs 一致）：
 * - u = 0.25 (x = 128px) -> 正脸鼻梁中线（+Z 前方）
 * - u = 0.00 / 0.50 (x = 0 / 256px) -> 左右双耳与鬓角（±X）
 * - u = 0.75 (x = 384px) -> 后脑勺与颈背（-Z）
 * - Canvas y = 0（v = 1.0）-> 头顶 crown (z = 0.354m)
 * - Canvas y = 512（v = 0.0）-> 下巴底端 chin (z = 0.000m)
 *   因此面部关键锚点：眉弓 y≈208, 眼眶 y≈243, 鼻尖/鼻翼 y≈298, 嘴唇 y≈374, 下颌阴影 y≈450！
 */
export function createCgFaceTexture(
  skinHex: number,
  hairHex: number,
  facialHair: FacialHairId,
  hasTaperHairline: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const [sr, sg, sb] = hexToRgb(skinHex);
  const [hr, hg, hb] = hexToRgb(hairHex);

  // 1. 基础肤色 + 上下微弱环境光梯度（前额暖亮、下颌颈影沉稳）
  const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
  baseGrad.addColorStop(0.0, rgbCss(sr * 1.05, sg * 1.03, sb * 1.01));
  baseGrad.addColorStop(0.45, rgbCss(sr, sg, sb));
  baseGrad.addColorStop(0.84, rgbCss(sr * 0.91, sg * 0.89, sb * 0.88));
  baseGrad.addColorStop(1.0, rgbCss(sr * 0.74, sg * 0.7, sb * 0.68));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 512);

  // 2. CG 颧骨与鼻梁暖色次表面微红晕 + 前额高光
  const faceX = 128; // u = 0.25 严格对准正脸
  const paintRadial = (
    cx: number,
    cy: number,
    r0: number,
    r1: number,
    color: string,
    scaleX = 1,
    scaleY = 1
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scaleX, scaleY);
    const g = ctx.createRadialGradient(0, 0, r0, 0, 0, r1);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // 前额与鼻梁高光（增强立体感）
  paintRadial(faceX, 178, 4, 48, rgbCss(sr + 26, sg + 20, sb + 14, 0.34), 1.35, 0.72);
  paintRadial(faceX, 266, 2, 24, rgbCss(sr + 22, sg + 18, sb + 12, 0.28), 0.55, 1.85);
  // 左右苹果肌暖色红润
  paintRadial(faceX - 42, 296, 4, 34, rgbCss(sr + 24, sg * 0.84, sb * 0.76, 0.22), 1.2, 0.9);
  paintRadial(faceX + 42, 296, 4, 34, rgbCss(sr + 24, sg * 0.84, sb * 0.76, 0.22), 1.2, 0.9);

  // 3. 眼眶深度 AO 阴影 + 眼睑折痕（承托 3D 雕塑眼球，呈现 CG 专注神情！）
  paintRadial(faceX - 30, 242, 4, 24, rgbCss(sr * 0.56, sg * 0.5, sb * 0.48, 0.52), 1.25, 0.82);
  paintRadial(faceX + 30, 242, 4, 24, rgbCss(sr * 0.56, sg * 0.5, sb * 0.48, 0.52), 1.25, 0.82);
  // 眉间川字专注微影 + 鼻翼两侧软阴影
  paintRadial(faceX, 224, 2, 16, rgbCss(sr * 0.62, sg * 0.56, sb * 0.52, 0.36), 0.9, 0.8);
  paintRadial(faceX - 14, 314, 2, 14, rgbCss(sr * 0.62, sg * 0.55, sb * 0.5, 0.38), 1.0, 0.7);
  paintRadial(faceX + 14, 314, 2, 14, rgbCss(sr * 0.62, sg * 0.55, sb * 0.5, 0.38), 1.0, 0.7);
  // 唇下颏沟阴影 + 颧骨下方削颊阴影（运动员雕塑硬朗轮廓）
  paintRadial(faceX, 404, 2, 20, rgbCss(sr * 0.62, sg * 0.56, sb * 0.52, 0.4), 1.4, 0.65);
  paintRadial(faceX - 64, 346, 4, 32, rgbCss(sr * 0.66, sg * 0.6, sb * 0.56, 0.28), 0.85, 1.3);
  paintRadial(faceX + 64, 346, 4, 32, rgbCss(sr * 0.66, sg * 0.6, sb * 0.56, 0.28), 0.85, 1.3);

  // 精致睫毛上眼线（环绕 3D 眼球）
  ctx.strokeStyle = rgbCss(hr * 0.6, hg * 0.55, hb * 0.5, 0.72);
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(faceX - 30, 244, 14, Math.PI * 1.12, Math.PI * 1.88);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(faceX + 30, 244, 14, Math.PI * 1.12, Math.PI * 1.88);
  ctx.stroke();

  // 唇线微暗折痕
  ctx.strokeStyle = rgbCss(sr * 0.52, sg * 0.36, sb * 0.32, 0.62);
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(faceX - 22, 376);
  ctx.quadraticCurveTo(faceX, 381, faceX + 22, 376);
  ctx.stroke();

  // 4. 鬓角渐变发际线与后脑勺短发过渡（非光头球员自动绘制如 Ch_Lucky 般干净利落的 NBA Taper Fade！）
  if (hasTaperHairline) {
    // 顶部发冠底色（防止发型边缘缝隙透肤色）
    const topGrad = ctx.createLinearGradient(0, 0, 0, 178);
    topGrad.addColorStop(0.0, rgbCss(hr, hg, hb, 0.96));
    topGrad.addColorStop(0.68, rgbCss(hr, hg, hb, 0.88));
    topGrad.addColorStop(1.0, rgbCss(hr, hg, hb, 0));
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, 512, 180);

    // 清晰的前额直线发际线 + 鬓角渐变（u≈0.02..0.11 与 0.39..0.48）
    const napeGrad = ctx.createLinearGradient(0, 110, 0, 345);
    napeGrad.addColorStop(0.0, rgbCss(hr, hg, hb, 0.92));
    napeGrad.addColorStop(0.55, rgbCss(hr, hg, hb, 0.45));
    napeGrad.addColorStop(1.0, rgbCss(hr, hg, hb, 0));
    ctx.fillStyle = napeGrad;
    // 后脑勺（x = 248..512）
    ctx.fillRect(248, 110, 264, 240);
    // 左侧鬓角（x = 0..46）与右侧鬓角（x = 210..256）
    ctx.fillRect(0, 128, 44, 165);
    ctx.fillRect(212, 128, 44, 165);
  }

  // 5. 面部胡须质感绘制（与 3D 雕塑胡须完美叠合，杜绝“贴纸感”断层！）
  if (facialHair !== 'none') {
    const beardAlpha =
      facialHair === 'stubble' ? 0.28 : facialHair === 'mustache' ? 0.65 : 0.72;
    ctx.fillStyle = rgbCss(hr, hg, hb, beardAlpha);
    if (facialHair === 'mustache' || facialHair === 'goatee' || facialHair === 'full-beard' || facialHair === 'bushy-beard') {
      // 上唇八字胡
      ctx.beginPath();
      ctx.ellipse(faceX, 355, 25, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (facialHair === 'goatee') {
      ctx.beginPath();
      ctx.ellipse(faceX, 412, 26, 26, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (facialHair === 'stubble' || facialHair === 'full-beard' || facialHair === 'bushy-beard') {
      paintRadial(
        faceX,
        406,
        12,
        74,
        rgbCss(hr, hg, hb, facialHair === 'stubble' ? 0.32 : 0.76),
        1.25,
        0.92
      );
    }
  }

  // 6. 极细腻皮肤毛孔微颗粒（确定性 PRNG，增加近景 CG 真实质感）
  let seed = (skinHex ^ 0x9e3779b9) >>> 0;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  ctx.fillStyle = rgbCss(sr * 0.72, sg * 0.68, sb * 0.64, 0.14);
  for (let i = 0; i < 900; i++) {
    const px = nextRand() * 512;
    const py = nextRand() * 512;
    ctx.fillRect(px, py, 1.4, 1.4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
