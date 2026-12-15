import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Team } from '@/domain';
import type { TeamArenaTheme } from './arenaThemes';
import type { SimQualityPreset } from './qualityTiers';

/**
 * 广播级暗角 + 微调对比度 Shader（严格运行在 OutputPass 之后的 sRGB [0,1] 空间，绝不拉爆线性 HDR 亮度！）
 */
const BroadcastGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignetteStrength: { value: 0.16 },
    uContrast: { value: 1.025 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignetteStrength;
    uniform float uContrast;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // 在已 Tone-Mapped 的 sRGB 空间做极轻微中心锚定对比度微调，不抬高整体曝光
      col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);

      // 柔和光学暗角：仅压暗四角边缘，保持球场中心木地板与球员亮度完全忠实
      vec2 centered = (vUv - 0.5) * vec2(1.12, 1.0);
      float dist = dot(centered, centered);
      float vig = clamp(1.0 - dist * uVignetteStrength * 1.25, 0.72, 1.0);
      col *= vig;

      gl_FragColor = vec4(col, texel.a);
    }
  `,
};

export interface BroadcastLightingRig {
  hemiLight: THREE.HemisphereLight;
  mainSpot: THREE.DirectionalLight;
  rimBackLight: THREE.DirectionalLight;
  rimLightL: THREE.PointLight;
  rimLightR: THREE.PointLight;
  envRenderTarget: THREE.WebGLRenderTarget | null;
  dispose: () => void;
}

/**
 * 构建柔和 NBA 球馆专属 PMREM 环境穹顶（替代 Three.js 内置的刺眼高爆摄影棚 RoomEnvironment）：
 * - 暗色穹顶 + 柔和暖白顶棚灯带（低过曝风险，彻底消除木地板特写反光白斑！）
 * - 底部暖木色漫反射补光，让球员下巴与球衣阴影面过渡更自然
 */
function buildSoftArenaEnvScene(arenaTheme: TeamArenaTheme): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(arenaTheme.sceneBgHex);

  const ceilingLightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(arenaTheme.mainSpotHex).multiplyScalar(1.15),
  });
  // 4 条温和的球馆高顶灯槽（非刺眼白箱），提供干净细腻的金属/清漆反射轮廓
  const stripGeo = new THREE.PlaneGeometry(14, 2.2);
  const stripOffsets: Array<[number, number, number]> = [
    [-7, 14, -5],
    [7, 14, -5],
    [-7, 14, 5],
    [7, 14, 5],
  ];
  for (const [sx, sy, sz] of stripOffsets) {
    const strip = new THREE.Mesh(stripGeo, ceilingLightMat);
    strip.position.set(sx, sy, sz);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
  }

  // 四周低亮看台漫反射墙 + 暖色木地板地面反弹
  const wallMat = new THREE.MeshBasicMaterial({ color: 0x161b26, side: THREE.BackSide });
  const dome = new THREE.Mesh(new THREE.BoxGeometry(42, 28, 30), wallMat);
  dome.position.y = 7;
  envScene.add(dome);

  const bounceFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 22),
    new THREE.MeshBasicMaterial({ color: 0x3b2c1d })
  );
  bounceFloor.rotation.x = -Math.PI / 2;
  bounceFloor.position.y = -4;
  envScene.add(bounceFloor);

  return envScene;
}

/**
 * 构建 3D 球馆广播级三点灯光 + Three.js 0.187 PCFShadowMap 柔和阴影 + 柔和球馆 PMREM 环境反射贴图
 */
export function buildBroadcastLightingRig(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  arenaTheme: TeamArenaTheme,
  homeTeam: Team,
  awayTeam: Team,
  preset: SimQualityPreset
): BroadcastLightingRig {
  const isTheater = arenaTheme.lightingStyle === 'lights-out-theater';

  // 适度压低环境底光，保证明暗对比与色彩饱和度，杜绝高画质发白
  const hemiLight = new THREE.HemisphereLight(
    arenaTheme.hemiSkyHex,
    arenaTheme.hemiGroundHex,
    arenaTheme.hemiIntensity * (isTheater ? 0.62 : 0.68)
  );
  scene.add(hemiLight);

  // 主顶灯：使用 Three.js 0.187 标准 PCFShadowMap + shadow.radius 柔化边缘（0 弃用告警）
  const mainSpot = new THREE.DirectionalLight(
    arenaTheme.mainSpotHex,
    arenaTheme.mainSpotIntensity * 0.96
  );
  mainSpot.position.set(2.5, 22.5, 11.5);
  mainSpot.castShadow = preset.enableShadows;
  if (preset.enableShadows && preset.shadowMapSize > 0) {
    mainSpot.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    mainSpot.shadow.camera.near = 6;
    mainSpot.shadow.camera.far = 48;
    mainSpot.shadow.camera.left = -18.5;
    mainSpot.shadow.camera.right = 18.5;
    mainSpot.shadow.camera.top = 12.5;
    mainSpot.shadow.camera.bottom = -12.5;
    mainSpot.shadow.bias = -0.0005;
    mainSpot.shadow.normalBias = 0.025;
    mainSpot.shadow.radius = preset.shadowRadius;
  }
  scene.add(mainSpot);

  // 轮廓背光：从远侧看台斜照，勾勒球员肩背轮廓
  const rimBackLight = new THREE.DirectionalLight(
    arenaTheme.rimBackHex,
    arenaTheme.rimBackIntensity * 0.92
  );
  rimBackLight.position.set(-4.5, 14.5, -17.5);
  scene.add(rimBackLight);

  // 两侧球馆低饱和队色氛围补光（克制强度，避免冲淡地板和球衣颜色）
  const rimLightL = new THREE.PointLight(new THREE.Color(awayTeam.colors.primary), 8, 25, 1.6);
  rimLightL.position.set(-12, 8.5, -4);
  scene.add(rimLightL);

  const rimLightR = new THREE.PointLight(new THREE.Color(homeTeam.colors.primary), 10, 25, 1.6);
  rimLightR.position.set(12, 8.5, -4);
  scene.add(rimLightR);

  // 柔和球馆 PMREM 环境反射贴图（告别 RoomEnvironment 强白箱在特写地板上反射出刺眼过曝白斑！）
  let envRenderTarget: THREE.WebGLRenderTarget | null = null;
  if (preset.enablePmremEnv) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const arenaEnvScene = buildSoftArenaEnvScene(arenaTheme);
      envRenderTarget = pmrem.fromScene(arenaEnvScene, 0.06);
      scene.environment = envRenderTarget.texture;
      scene.environmentIntensity = preset.envMapIntensity;
      arenaEnvScene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      pmrem.dispose();
    } catch {
      envRenderTarget = null;
      scene.environment = null;
    }
  } else {
    scene.environment = null;
  }

  return {
    hemiLight,
    mainSpot,
    rimBackLight,
    rimLightL,
    rimLightR,
    envRenderTarget,
    dispose: () => {
      if (envRenderTarget) {
        envRenderTarget.dispose();
        envRenderTarget = null;
      }
      if (scene.environment) {
        scene.environment = null;
      }
      if (mainSpot.shadow.map) {
        mainSpot.shadow.map.dispose();
      }
    },
  };
}

export interface BroadcastPostFxPipeline {
  render: () => void;
  setSize: (w: number, h: number) => void;
  applyPreset: (preset: SimQualityPreset, w: number, h: number) => void;
  dispose: () => void;
}

/**
 * 广播级无过曝后处理管线：
 * - 使用 HalfFloatType 线性 HDR RenderTarget，避免 8-bit 截断与阈值失效
 * - High：RenderPass -> OutputPass (ACES + sRGB) -> 轻度暗角调色（无全屏 Bloom，色彩忠实零发白！）
 * - Ultra：RenderPass -> 高阈值局部 UnrealBloomPass (threshold >= 2.1, strength 0.08) -> OutputPass -> 轻度暗角调色
 * - Low / Medium：零开销直通 renderer.render(scene, camera)
 */
export function createBroadcastPostFx(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  initialWidth: number,
  initialHeight: number,
  initialPreset: SimQualityPreset
): BroadcastPostFxPipeline {
  let composer: EffectComposer | null = null;
  let hdrTarget: THREE.WebGLRenderTarget | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;
  let activeEnabled = false;
  let activeBloomFlag = false;

  const disposeComposer = () => {
    if (composer) {
      composer.dispose();
      composer = null;
    }
    if (hdrTarget) {
      hdrTarget.dispose();
      hdrTarget = null;
    }
    bloomPass = null;
    gradePass = null;
    activeEnabled = false;
    activeBloomFlag = false;
  };

  const setupComposer = (preset: SimQualityPreset, w: number, h: number) => {
    disposeComposer();
    // 仅当明确启用全屏后处理且开启 Bloom 时才构建 EffectComposer；
    // High/Ultra 的暗角通过零 GPU 成本的 CSS overlay 叠加，避免为轻微暗角付出整屏 HDR Pass 成本！
    if (!preset.enablePostFx || !preset.enableBloom || preset.bloomStrength <= 0.001) return;
    try {
      const safeW = Math.max(1, w);
      const safeH = Math.max(1, h);
      const dpr = Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio);
      // 线性 HDR HalfFloat 渲染目标，确保 >1.0 的高光仅在真正高阈值下触发 Bloom
      hdrTarget = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(safeW * dpr)),
        Math.max(1, Math.floor(safeH * dpr)),
        {
          type: THREE.HalfFloatType,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
        }
      );

      const nextComposer = new EffectComposer(renderer, hdrTarget);
      nextComposer.setPixelRatio(dpr);
      nextComposer.setSize(safeW, safeH);

      const renderPass = new RenderPass(scene, camera);
      nextComposer.addPass(renderPass);

      const wantBloom = preset.enableBloom && preset.bloomStrength > 0.001;
      if (wantBloom) {
        const nextBloom = new UnrealBloomPass(
          new THREE.Vector2(safeW, safeH),
          preset.bloomStrength,
          preset.bloomRadius,
          preset.bloomThreshold
        );
        nextComposer.addPass(nextBloom);
        bloomPass = nextBloom;
      }

      // 先完成 ACES Filmic ToneMapping + Linear->sRGB 输出转换
      const outputPass = new OutputPass();
      nextComposer.addPass(outputPass);

      // 再在 sRGB [0, 1] 空间叠加克制暗角与轻微对比度（避免在线性空间错误偏置导致画面发雾）
      if (preset.enableVignette && preset.vignetteStrength > 0.001) {
        const nextGrade = new ShaderPass(BroadcastGradeShader);
        nextGrade.uniforms.uVignetteStrength.value = preset.vignetteStrength;
        nextComposer.addPass(nextGrade);
        gradePass = nextGrade;
      }

      composer = nextComposer;
      activeEnabled = true;
      activeBloomFlag = wantBloom;
    } catch {
      disposeComposer();
    }
  };

  setupComposer(initialPreset, initialWidth, initialHeight);

  return {
    render: () => {
      if (activeEnabled && composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    },
    setSize: (w: number, h: number) => {
      if (composer) {
        composer.setSize(Math.max(1, w), Math.max(1, h));
      }
      if (bloomPass) {
        bloomPass.setSize(Math.max(1, w), Math.max(1, h));
      }
    },
    applyPreset: (preset: SimQualityPreset, w: number, h: number) => {
      const needComposer =
        preset.enablePostFx && preset.enableBloom && preset.bloomStrength > 0.001;
      if (!needComposer) {
        disposeComposer();
        return;
      }
      if (!composer || !activeBloomFlag) {
        setupComposer(preset, w, h);
        return;
      }
      composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio));
      composer.setSize(Math.max(1, w), Math.max(1, h));
      if (bloomPass) {
        bloomPass.strength = preset.bloomStrength;
        bloomPass.radius = preset.bloomRadius;
        bloomPass.threshold = preset.bloomThreshold;
      }
      if (gradePass) {
        gradePass.uniforms.uVignetteStrength.value = preset.enableVignette
          ? preset.vignetteStrength
          : 0;
      }
    },
    dispose: () => {
      disposeComposer();
    },
  };
}

/**
 * 软边接触遮蔽（Contact AO）贴图：中心深暗、边缘指数级羽化，彻底告别硬边黑圆盘假影！
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0, 'rgba(3, 5, 10, 0.86)');
  grad.addColorStop(0.32, 'rgba(4, 7, 13, 0.56)');
  grad.addColorStop(0.65, 'rgba(5, 8, 15, 0.20)');
  grad.addColorStop(1, 'rgba(5, 8, 15, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 将整个角色或道具树递归标记为投射软阴影（跳过半透明特效环与精灵）
 */
export function enableMeshShadows(root: THREE.Object3D, cast: boolean, receive = false): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat instanceof THREE.MeshBasicMaterial && mat.transparent) {
        obj.castShadow = false;
        return;
      }
      obj.castShadow = cast;
      obj.receiveShadow = receive;
    }
  });
}
