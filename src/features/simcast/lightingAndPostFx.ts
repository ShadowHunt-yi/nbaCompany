import * as THREE from 'three';
import type { Team } from '@/domain';
import type { TeamArenaTheme } from './arenaThemes';
import type { SimQualityPreset } from './qualityTiers';
import type { ArticulatedRig } from './proceduralAnimEngine';

export interface BroadcastLightingRig {
  hemiLight: THREE.HemisphereLight;
  mainSpot: THREE.DirectionalLight;
  rimBackLight: THREE.DirectionalLight;
  rimLightL: THREE.PointLight;
  rimLightR: THREE.PointLight;
  envRenderTarget: THREE.WebGLRenderTarget | null;
  ensurePmremEnv: (envMapIntensity: number) => THREE.WebGLRenderTarget | null;
  dispose: () => void;
}

/**
 * 构建柔和 NBA 球馆专属 PMREM 环境穹顶（替代刺眼高爆摄影棚 RoomEnvironment）：
 * - 暗色穹顶 + 柔和暖白顶棚灯带（零木地板镜面过曝白斑）
 * - 底部暖木色漫反射补光，让球员下巴与球衣阴影面过渡更自然
 */
function buildSoftArenaEnvScene(arenaTheme: TeamArenaTheme): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(arenaTheme.sceneBgHex);

  const ceilingLightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(arenaTheme.mainSpotHex).multiplyScalar(1.15),
  });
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

  const hemiLight = new THREE.HemisphereLight(
    arenaTheme.hemiSkyHex,
    arenaTheme.hemiGroundHex,
    arenaTheme.hemiIntensity * (isTheater ? 0.62 : 0.68)
  );
  scene.add(hemiLight);

  const mainSpot = new THREE.DirectionalLight(
    arenaTheme.mainSpotHex,
    arenaTheme.mainSpotIntensity * 0.96
  );
  mainSpot.position.set(2.5, 22.5, 11.5);
  mainSpot.castShadow = preset.enableShadows;
  // 始终配置阴影相机视锥与偏移参数（无 GPU 显存分配），确保从 low 升档至 medium/high 时阴影裁剪框立即可用
  mainSpot.shadow.camera.near = 6;
  mainSpot.shadow.camera.far = 48;
  mainSpot.shadow.camera.left = -18.5;
  mainSpot.shadow.camera.right = 18.5;
  mainSpot.shadow.camera.top = 12.5;
  mainSpot.shadow.camera.bottom = -12.5;
  mainSpot.shadow.bias = -0.0005;
  mainSpot.shadow.normalBias = 0.025;
  if (preset.enableShadows && preset.shadowMapSize > 0) {
    mainSpot.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    mainSpot.shadow.radius = preset.shadowRadius;
  }
  scene.add(mainSpot);

  const rimBackLight = new THREE.DirectionalLight(
    arenaTheme.rimBackHex,
    arenaTheme.rimBackIntensity * 0.92
  );
  rimBackLight.position.set(-4.5, 14.5, -17.5);
  scene.add(rimBackLight);

  const rimLightL = new THREE.PointLight(new THREE.Color(awayTeam.colors.primary), 8, 25, 1.6);
  rimLightL.position.set(-12, 8.5, -4);
  scene.add(rimLightL);

  const rimLightR = new THREE.PointLight(new THREE.Color(homeTeam.colors.primary), 10, 25, 1.6);
  rimLightR.position.set(12, 8.5, -4);
  scene.add(rimLightR);

  let envRenderTarget: THREE.WebGLRenderTarget | null = null;

  const rig: BroadcastLightingRig = {
    hemiLight,
    mainSpot,
    rimBackLight,
    rimLightL,
    rimLightR,
    envRenderTarget: null,
    ensurePmremEnv: (envMapIntensity: number): THREE.WebGLRenderTarget | null => {
      if (!envRenderTarget) {
        try {
          const pmrem = new THREE.PMREMGenerator(renderer);
          const arenaEnvScene = buildSoftArenaEnvScene(arenaTheme);
          envRenderTarget = pmrem.fromScene(arenaEnvScene, 0.06);
          const disposedGeos = new Set<THREE.BufferGeometry>();
          const disposedMats = new Set<THREE.Material>();
          arenaEnvScene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              if (!disposedGeos.has(obj.geometry)) {
                disposedGeos.add(obj.geometry);
                obj.geometry.dispose();
              }
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) {
                if (!disposedMats.has(m)) {
                  disposedMats.add(m);
                  m.dispose();
                }
              }
            }
          });
          pmrem.dispose();
        } catch {
          envRenderTarget = null;
          rig.envRenderTarget = null;
          scene.environment = null;
          return null;
        }
      }
      rig.envRenderTarget = envRenderTarget;
      scene.environment = envRenderTarget.texture;
      scene.environmentIntensity = envMapIntensity;
      return envRenderTarget;
    },
    dispose: () => {
      if (envRenderTarget) {
        envRenderTarget.dispose();
        envRenderTarget = null;
      }
      rig.envRenderTarget = null;
      if (scene.environment) {
        scene.environment = null;
      }
      if (mainSpot.shadow.map) {
        mainSpot.shadow.map.dispose();
        mainSpot.shadow.map = null;
      }
    },
  };

  if (preset.enablePmremEnv) {
    rig.ensurePmremEnv(preset.envMapIntensity);
  } else {
    scene.environment = null;
  }

  return rig;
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
 * 跳过微小面部细节、手指、配饰与滚边，仅让主剪影网格投射软阴影，将阴影 Pass Draw Call 降低 > 65%！
 */
const SKIP_SHADOW_MESH_PATTERN =
  /(eye|iris|brow|lip|mouth|tooth|lash|finger|trim|lace|accent|sole|headband|goggle|collar|beard|hair|mustache|strip)/i;

export function enablePrimaryRigShadows(rig: ArticulatedRig, cast: boolean): void {
  // 先清除整具骨架上的旧 castShadow 标记（防止被隐藏的回退几何体或微小配件残留）
  rig.pelvisPivot.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });
  if (!cast) return;

  // 仅对决定地面投影轮廓的主要肢体槽位启用阴影（躯干/球裤/头颅主体/大臂/大腿/小腿）
  const primarySlots: readonly THREE.Object3D[] = [
    rig.torsoSlot,
    rig.shortsSlot,
    rig.headSlot,
    rig.leftUpperArmSlot,
    rig.rightUpperArmSlot,
    rig.leftThighSlot,
    rig.rightThighSlot,
    rig.leftCalfSlot,
    rig.rightCalfSlot,
  ];

  for (const slot of primarySlots) {
    slot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (!obj.visible) return;
      if (obj.name && SKIP_SHADOW_MESH_PATTERN.test(obj.name)) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat instanceof THREE.MeshBasicMaterial && mat.transparent) return;
      if (mat?.name && SKIP_SHADOW_MESH_PATTERN.test(mat.name)) return;
      obj.castShadow = true;
    });
  }
}

/**
 * 对静态大件道具（如篮架立柱/底座）选择性启用阴影投射，跳过玻璃板与微小装饰件
 */
export function enablePropShadows(root: THREE.Object3D, cast: boolean): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!obj.visible || (mat && 'transparent' in mat && mat.transparent)) {
      obj.castShadow = false;
      return;
    }
    obj.castShadow = cast;
    obj.receiveShadow = false;
  });
}
