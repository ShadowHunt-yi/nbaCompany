import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Team } from '@/domain';
import type { TeamArenaTheme } from './arenaThemes';
import type { SimQualityPreset } from './qualityTiers';

/**
 * 广播级暗角 + 克制对比度/色温胶片调色 Shader（只微调氛围与前后景层次，绝不糊屏或过曝）
 */
const BroadcastGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignetteStrength: { value: 0.24 },
    uContrast: { value: 1.04 },
    uWarmth: { value: 0.018 },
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
    uniform float uWarmth;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // 轻微 S-Curve 广播对比度 + 顶棚暖光色温微调
      col = (col - 0.5) * uContrast + 0.5;
      col.r *= (1.0 + uWarmth);
      col.b *= (1.0 - uWarmth * 0.7);

      // 柔和光学暗角：聚焦中心球场，抑制边缘杂乱
      vec2 centered = (vUv - 0.5) * vec2(1.18, 1.0);
      float dist = dot(centered, centered);
      float vig = clamp(1.0 - dist * uVignetteStrength * 1.45, 0.58, 1.0);
      col *= vig;

      gl_FragColor = vec4(max(col, vec3(0.0)), texel.a);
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
 * 构建 3D 球馆广播级三点灯光 + 真实 PCF 软阴影 + PMREM 环境反射贴图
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

  // 压低环境底光，让主光与轮廓背光建立真正的前后景立体层次（告别“平光展厅”！）
  const hemiLight = new THREE.HemisphereLight(
    arenaTheme.hemiSkyHex,
    arenaTheme.hemiGroundHex,
    arenaTheme.hemiIntensity * (isTheater ? 0.68 : 0.76)
  );
  scene.add(hemiLight);

  // 主顶灯：开启紧凑覆盖球场的真实软阴影（PCFSoftShadowMap）
  const mainSpot = new THREE.DirectionalLight(
    arenaTheme.mainSpotHex,
    arenaTheme.mainSpotIntensity * 1.12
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
    mainSpot.shadow.radius = 2.6;
  }
  scene.add(mainSpot);

  // 轮廓背光：从远侧看台斜照，勾勒球员肩背高光，把人物从深色背景里“抠”出来
  const rimBackLight = new THREE.DirectionalLight(
    arenaTheme.rimBackHex,
    arenaTheme.rimBackIntensity * 1.18
  );
  rimBackLight.position.set(-4.5, 14.5, -17.5);
  scene.add(rimBackLight);

  // 两侧球馆低饱和队色氛围补光（比旧版更克制，避免把木地板染花）
  const rimLightL = new THREE.PointLight(new THREE.Color(awayTeam.colors.primary), 11, 26, 1.55);
  rimLightL.position.set(-12, 8.5, -4);
  scene.add(rimLightL);

  const rimLightR = new THREE.PointLight(new THREE.Color(homeTeam.colors.primary), 13, 26, 1.55);
  rimLightR.position.set(12, 8.5, -4);
  scene.add(rimLightR);

  // PMREM 环境反射贴图（驱动木地板 clearcoat、篮球皮革、金属篮筐与球员微高光）
  let envRenderTarget: THREE.WebGLRenderTarget | null = null;
  if (preset.enablePmremEnv) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const roomEnv = new RoomEnvironment();
      envRenderTarget = pmrem.fromScene(roomEnv, 0.045);
      scene.environment = envRenderTarget.texture;
      scene.environmentIntensity = preset.envMapIntensity;
      roomEnv.dispose();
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
 * 广播级选择性后处理管线：
 * - High / Ultra：RenderPass -> 高阈值选择性 UnrealBloomPass（只让 LED/篮筐高光/高光火花发亮）-> 胶片暗角调色 -> OutputPass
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
  let bloomPass: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;
  let activeEnabled = false;

  const disposeComposer = () => {
    if (composer) {
      composer.dispose();
      composer = null;
    }
    bloomPass = null;
    gradePass = null;
    activeEnabled = false;
  };

  const setupComposer = (preset: SimQualityPreset, w: number, h: number) => {
    disposeComposer();
    if (!preset.enablePostFx) return;
    try {
      const nextComposer = new EffectComposer(renderer);
      nextComposer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio));
      nextComposer.setSize(Math.max(1, w), Math.max(1, h));

      const renderPass = new RenderPass(scene, camera);
      nextComposer.addPass(renderPass);

      const nextBloom = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, w), Math.max(1, h)),
        preset.bloomStrength,
        preset.bloomRadius,
        preset.bloomThreshold
      );
      nextComposer.addPass(nextBloom);

      const nextGrade = new ShaderPass(BroadcastGradeShader);
      nextGrade.uniforms.uVignetteStrength.value = preset.enableVignette
        ? preset.vignetteStrength
        : 0;
      nextComposer.addPass(nextGrade);

      const outputPass = new OutputPass();
      nextComposer.addPass(outputPass);

      composer = nextComposer;
      bloomPass = nextBloom;
      gradePass = nextGrade;
      activeEnabled = true;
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
      if (!preset.enablePostFx) {
        disposeComposer();
        return;
      }
      if (!composer) {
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
