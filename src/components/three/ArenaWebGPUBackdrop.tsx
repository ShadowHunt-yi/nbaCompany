import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export type SceneStage =
  | 'curtain'
  | 'select-universe'
  | 'select-team'
  | 'briefing'
  | 'hud-ambient';

interface ArenaWebGPUBackdropProps {
  accentHex: string;
  stage: SceneStage;
  paused?: boolean;
  onEngineReady?: (backend: 'WebGPU' | 'WebGL2') => void;
}

/**
 * Bienville Capital 灵感 × NBA 2K27 球馆奢华 3D 场景
 * - 优先检测并初始化 Three.js WebGPURenderer（支持 navigator.gpu 时启用原生 WebGPU 渲染管线）
 * - 浏览器不支持 WebGPU 时无缝降级至高抗锯齿 ACESFilmic WebGL2 管线
 * - 性能守护：全屏弹窗（如 3D SimCast）/ 切后台标签页自动挂起 RAF（0% GPU 争抢）；HUD 态自动限帧 30fps + 1.5x DPR
 */
export const ArenaWebGPUBackdrop: React.FC<ArenaWebGPUBackdropProps> = ({
  accentHex,
  stage,
  paused = false,
  onEngineReady,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const targetColorRef = useRef(new THREE.Color(accentHex));
  const stageRef = useRef<SceneStage>(stage);
  const pausedRef = useRef<boolean>(paused);
  const resumeLoopRef = useRef<(() => void) | null>(null);
  const [backendLabel, setBackendLabel] = useState<'WebGPU' | 'WebGL2' | null>(null);

  useEffect(() => {
    targetColorRef.current.set(accentHex);
  }, [accentHex]);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    pausedRef.current = paused;
    if (!paused) {
      resumeLoopRef.current?.();
    }
  }, [paused]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;
    let cleanupVis: (() => void) | null = null;
    let renderer: {
      render: (scene: THREE.Scene, camera: THREE.Camera) => void;
      setSize: (w: number, h: number, updateStyle?: boolean) => void;
      setPixelRatio: (dpr: number) => void;
      dispose: () => void;
      domElement: HTMLCanvasElement;
    } | null = null;

    // 1. 构建场景、相机与大气雾效
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x05070b, 0.075);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(44, width / Math.max(1, height), 0.1, 100);
    camera.position.set(0, 0.4, 8.6);

    // 2. 灯光系统：暖香槟金主光 + 球队色动态补光 + 冷银轮廓背光
    const ambient = new THREE.AmbientLight(0x1b2234, 1.4);
    scene.add(ambient);

    const goldKeyLight = new THREE.PointLight(0xe5c158, 36, 30, 1.4);
    goldKeyLight.position.set(4.5, 4.2, 5.5);
    scene.add(goldKeyLight);

    const teamRimLight = new THREE.PointLight(new THREE.Color(accentHex), 34, 28, 1.4);
    teamRimLight.position.set(-5.2, 2.2, 4.0);
    scene.add(teamRimLight);

    const coolBackLight = new THREE.DirectionalLight(0x7aa6ff, 0.95);
    coolBackLight.position.set(0, 6, -6);
    scene.add(coolBackLight);

    // 3. 雕塑级黑曜石鎏金篮球总成（Centerpiece）
    const sculptureGroup = new THREE.Group();
    scene.add(sculptureGroup);

    // 核心黑曜石微磨砂球体
    const coreGeo = new THREE.IcosahedronGeometry(1.58, 4);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x0b0f18,
      metalness: 0.78,
      roughness: 0.28,
      emissive: 0x0c0e14,
      emissiveIntensity: 0.4,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    sculptureGroup.add(coreMesh);

    // 鎏金经纬线网格（极克制的建筑雕塑感）
    const wireGeo = new THREE.IcosahedronGeometry(1.62, 2);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xd4af37,
      wireframe: true,
      transparent: true,
      opacity: 0.16,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    sculptureGroup.add(wireMesh);

    // 篮球标志性正交金色缝线环
    const seamMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      metalness: 0.94,
      roughness: 0.2,
      emissive: 0x6b5312,
      emissiveIntensity: 0.35,
    });
    const seam1 = new THREE.Mesh(new THREE.TorusGeometry(1.615, 0.018, 14, 96), seamMat);
    const seam2 = new THREE.Mesh(new THREE.TorusGeometry(1.615, 0.018, 14, 96), seamMat);
    seam2.rotation.y = Math.PI / 2;
    const seam3 = new THREE.Mesh(new THREE.TorusGeometry(1.615, 0.014, 14, 96), seamMat);
    seam3.rotation.x = Math.PI / 2;
    sculptureGroup.add(seam1, seam2, seam3);

    // 三层慢速旋转的冠军星环（Bienville 精密几何美感）
    const orbitRingMat = new THREE.MeshStandardMaterial({
      color: 0xe7c666,
      metalness: 0.92,
      roughness: 0.22,
      transparent: true,
      opacity: 0.65,
    });
    const orbitTeamMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex),
      metalness: 0.85,
      roughness: 0.25,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 0.4,
      transparent: true,
      opacity: 0.62,
    });

    const ringA = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.012, 12, 128), orbitRingMat);
    ringA.rotation.set(1.18, 0.3, 0);
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(2.85, 0.009, 12, 128), orbitTeamMat);
    ringB.rotation.set(0.95, -0.65, 0.4);
    const ringC = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.007, 12, 128), orbitRingMat);
    ringC.rotation.set(1.42, 0.22, -0.3);
    sculptureGroup.add(ringA, ringB, ringC);

    // 4. 透视极简暗金球场网格地板
    const floorGroup = new THREE.Group();
    floorGroup.position.y = -2.65;
    scene.add(floorGroup);

    const grid = new THREE.GridHelper(28, 28, 0xd4af37, 0x1c2333);
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMaterials.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.18;
    });
    floorGroup.add(grid);

    // 球场中圈光环
    const centerCourtRing = new THREE.Mesh(
      new THREE.RingGeometry(1.9, 1.95, 72),
      new THREE.MeshBasicMaterial({
        color: 0xd4af37,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.26,
      })
    );
    centerCourtRing.rotation.x = -Math.PI / 2;
    centerCourtRing.position.y = 0.02;
    floorGroup.add(centerCourtRing);

    // 5. 1,600 粒 GPU 球馆金色尘埃星云
    const particleCount = 1600;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const goldColor = new THREE.Color(0xe5c158);
    const slateColor = new THREE.Color(0x6e85b7);

    for (let i = 0; i < particleCount; i++) {
      const radius = 2.6 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.5) * 9.5;
      positions[i * 3] = Math.cos(theta) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * radius - 2.0;

      const mix = Math.random() > 0.35 ? goldColor : slateColor;
      colors[i * 3] = mix.r;
      colors[i * 3 + 1] = mix.g;
      colors[i * 3 + 2] = mix.b;
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const particleMat = new THREE.PointsMaterial({
      size: 0.042,
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    // 鼠标微视差追踪
    const pointer = { x: 0, y: 0, smoothX: 0, smoothY: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      pointer.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointer.y = -(e.clientY / Math.max(1, window.innerHeight)) * 2 + 1;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!container || !renderer) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    window.addEventListener('resize', handleResize);

    // 6. 优先探测真实 WebGPU 适配器后再异步加载 WebGPURenderer（避免无 GPU 适配器时下载 745kB 模块并产生降级告警）
    const initRenderer = async () => {
      let mode: 'WebGPU' | 'WebGL2' = 'WebGL2';
      let hasGpuAdapter = false;
      if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
        try {
          const navGpu = (navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
          const adapter = navGpu?.requestAdapter ? await navGpu.requestAdapter() : null;
          hasGpuAdapter = Boolean(adapter);
        } catch {
          hasGpuAdapter = false;
        }
      }

      if (hasGpuAdapter && !disposed) {
        type GpuRendererLike = {
          init: () => Promise<unknown>;
          dispose: () => void;
          setPixelRatio: (dpr: number) => void;
          setSize: (w: number, h: number, updateStyle?: boolean) => void;
          render: (scene: THREE.Scene, camera: THREE.Camera) => void;
          toneMapping: THREE.ToneMapping;
          toneMappingExposure: number;
          domElement: HTMLCanvasElement;
        };
        let gpuRenderer: GpuRendererLike | null = null;
        try {
          const webgpuMod = await import('three/webgpu');
          if (disposed) return;
          gpuRenderer = new webgpuMod.WebGPURenderer({
            antialias: true,
            alpha: true,
          }) as unknown as GpuRendererLike;
          await gpuRenderer.init();
          if (disposed) {
            gpuRenderer.dispose();
            return;
          }
          const liveW = container.clientWidth || window.innerWidth;
          const liveH = container.clientHeight || window.innerHeight;
          camera.aspect = liveW / Math.max(1, liveH);
          camera.updateProjectionMatrix();
          gpuRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
          gpuRenderer.setSize(liveW, liveH, false);
          gpuRenderer.toneMapping = THREE.ACESFilmicToneMapping;
          gpuRenderer.toneMappingExposure = 1.15;
          renderer = gpuRenderer;
          mode = 'WebGPU';
        } catch {
          try {
            (gpuRenderer as GpuRendererLike | null)?.dispose();
          } catch {
            // ignore disposal error on failed WebGPU init
          }
          // 降级至 WebGL2
        }
      }

      if (!renderer && !disposed) {
        try {
          const glRenderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
          });
          const liveW = container.clientWidth || window.innerWidth;
          const liveH = container.clientHeight || window.innerHeight;
          camera.aspect = liveW / Math.max(1, liveH);
          camera.updateProjectionMatrix();
          glRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
          glRenderer.setSize(liveW, liveH, false);
          glRenderer.toneMapping = THREE.ACESFilmicToneMapping;
          glRenderer.toneMappingExposure = 1.15;
          renderer = glRenderer;
          mode = 'WebGL2';
        } catch {
          // 浏览器禁用 WebGL 或显卡上下文耗尽时静默降级至 CSS 渐变球馆光效，绝不抛出未捕获异常！
          return;
        }
      }

      if (!renderer || disposed) return;

      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      setBackendLabel(mode);
      onEngineReady?.(mode);

      let elapsed = 0;
      let lastFrameTs = performance.now();
      let lastRenderTs = 0;
      const currentTeamColor = new THREE.Color(accentHex);

      const animate = (now: number) => {
        if (disposed || !renderer) return;
        if (pausedRef.current || document.hidden) {
          rafId = 0;
          return;
        }
        rafId = requestAnimationFrame(animate);

        // HUD 暗场背景态自动 30fps 限帧（视觉无差，GPU/功耗直降 ~70%）
        const st = stageRef.current;
        if (st === 'hud-ambient' && now - lastRenderTs < 32) {
          return;
        }
        lastRenderTs = now;

        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000));
        lastFrameTs = now;
        elapsed += dt;

        pointer.smoothX += (pointer.x - pointer.smoothX) * 0.045;
        pointer.smoothY += (pointer.y - pointer.smoothY) * 0.045;

        // 平滑插值球队主题光色
        currentTeamColor.lerp(targetColorRef.current, 0.05);
        teamRimLight.color.copy(currentTeamColor);
        orbitTeamMat.color.copy(currentTeamColor);
        orbitTeamMat.emissive.copy(currentTeamColor);

        // 根据当前所处界面阶段平滑运镜（Bienville 电影式镜头调度）
        const targetSculpX =
          st === 'curtain'
            ? 2.15
            : st === 'select-universe'
              ? 2.85
              : st === 'select-team'
                ? 3.35
                : st === 'briefing'
                  ? 0
                  : 4.2;
        const targetSculpY = st === 'hud-ambient' ? 0.6 : 0.05;
        const targetCamZ =
          st === 'curtain'
            ? 7.9
            : st === 'select-universe'
              ? 8.8
              : st === 'select-team'
                ? 9.4
                : st === 'briefing'
                  ? 8.6
                  : 11.2;

        sculptureGroup.position.x += (targetSculpX - sculptureGroup.position.x) * 0.04;
        sculptureGroup.position.y +=
          (targetSculpY + Math.sin(elapsed * 0.7) * 0.14 - sculptureGroup.position.y) * 0.05;

        camera.position.x += (pointer.smoothX * 0.65 - camera.position.x) * 0.04;
        camera.position.y += (0.35 + pointer.smoothY * 0.35 - camera.position.y) * 0.04;
        camera.position.z += (targetCamZ - camera.position.z) * 0.04;
        camera.lookAt(sculptureGroup.position.x * 0.35, 0, 0);

        // 雕塑自转与星环精密角速度
        coreMesh.rotation.y = elapsed * 0.18;
        coreMesh.rotation.x = Math.sin(elapsed * 0.25) * 0.16;
        wireMesh.rotation.y = -elapsed * 0.12;
        seam1.rotation.y = elapsed * 0.18;
        seam2.rotation.y = Math.PI / 2 + elapsed * 0.18;
        seam3.rotation.z = elapsed * 0.15;

        ringA.rotation.z = elapsed * 0.14;
        ringB.rotation.z = -elapsed * 0.19;
        ringC.rotation.z = elapsed * 0.09;

        particles.rotation.y = elapsed * 0.025;
        particles.position.y = Math.sin(elapsed * 0.2) * 0.18;

        try {
          renderer.render(scene, camera);
        } catch {
          cancelAnimationFrame(rafId);
          rafId = 0;
          return;
        }
      };

      const startIfActive = () => {
        if (disposed || !renderer || pausedRef.current || document.hidden || rafId !== 0) return;
        lastFrameTs = performance.now();
        rafId = requestAnimationFrame(animate);
      };
      resumeLoopRef.current = startIfActive;

      const handleVisibility = () => {
        if (!document.hidden) startIfActive();
      };
      document.addEventListener('visibilitychange', handleVisibility);
      cleanupVis = () => {
        document.removeEventListener('visibilitychange', handleVisibility);
      };

      startIfActive();
    };

    void initRenderer();

    return () => {
      disposed = true;
      resumeLoopRef.current = null;
      cleanupVis?.();
      cleanupVis = null;
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      // 完整遍历场景树释放全部 GPU Geometry 与 Material，彻底消除 StrictMode / 卸载显存泄漏！
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        const maybeMesh = obj as unknown as {
          geometry?: THREE.BufferGeometry;
          material?: THREE.Material | THREE.Material[];
        };
        if (maybeMesh.geometry && !disposedGeos.has(maybeMesh.geometry)) {
          disposedGeos.add(maybeMesh.geometry);
          maybeMesh.geometry.dispose();
        }
        if (maybeMesh.material) {
          const mats = Array.isArray(maybeMesh.material) ? maybeMesh.material : [maybeMesh.material];
          for (const m of mats) {
            if (!disposedMats.has(m)) {
              disposedMats.add(m);
              m.dispose();
            }
          }
        }
      });
      renderer?.domElement.remove();
      renderer?.dispose();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
      {/* 动态暗角与球队主色径向气氛光晕 */}
      <div
        className="absolute inset-0 transition-all duration-700"
        style={{
          background: `radial-gradient(circle at 75% 38%, color-mix(in srgb, ${accentHex} 18%, transparent) 0%, rgba(5,7,11,0) 56%), radial-gradient(circle at 18% 82%, rgba(212,175,55,0.09) 0%, rgba(5,7,11,0) 48%)`,
        }}
      />
      <div ref={containerRef} className="absolute inset-0" />
      {/* HUD 模式下轻微压暗画布保持高文字对比度 */}
      {stage === 'hud-ambient' && (
        <div className="absolute inset-0 bg-[#05070B]/65 transition-opacity duration-700" />
      )}
      {backendLabel && stage !== 'hud-ambient' && (
        <div className="absolute bottom-12 right-6 text-[10px] font-mono-code tracking-widest uppercase text-[var(--text-muted)]/70 flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-gold)] animate-pulse-gold" />
          <span>3D ENGINE · {backendLabel}</span>
        </div>
      )}
    </div>
  );
};
