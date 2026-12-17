import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Team } from '@/domain';
import { shouldSampleInRafPixelMetrics } from '../visualAudit';
import { buildBroadcastLightingRig } from '../lightingAndPostFx';
import { SIM_QUALITY_PRESETS } from '../qualityTiers';
import { resolveTeamArenaTheme } from '../arenaThemes';
import { SoundEngine } from '@/audio/soundEngine';

function makeStubTeam(id: string, abbr: string, primary: string, secondary: string): Team {
  return {
    id,
    abbr,
    city: abbr,
    name: abbr,
    colors: { primary, secondary },
  } as unknown as Team;
}

function createMockAudioContext(opts?: { withCompressor?: boolean; withPanner?: boolean }) {
  const withCompressor = opts?.withCompressor ?? true;
  const withPanner = opts?.withPanner ?? true;
  const connections: Array<{ from: string; to: string }> = [];
  const createdPanners: Array<{ panValues: number[] }> = [];
  const oscFreqs: number[] = [];
  const srcRates: number[] = [];
  let createBufferCalls = 0;

  const makeParam = (record?: number[]) => ({
    value: 0,
    setValueAtTime: vi.fn((v: number) => {
      record?.push(v);
    }),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const makeNode = (tag: string) => ({
    __tag: tag,
    connect: vi.fn((dest: { __tag?: string }) => {
      connections.push({ from: tag, to: dest?.__tag ?? 'unknown' });
      return dest;
    }),
  });

  const ctx: Record<string, unknown> = {
    currentTime: 1.0,
    sampleRate: 44100,
    state: 'running',
    destination: { __tag: 'destination' },
    resume: vi.fn().mockResolvedValue(undefined),
    createGain: vi.fn(() => ({
      ...makeNode('gain'),
      gain: makeParam(),
    })),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      createBufferCalls += 1;
      const data = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: () => data,
      };
    }),
    createBufferSource: vi.fn(() => ({
      ...makeNode('bufferSource'),
      buffer: null,
      loop: false,
      playbackRate: makeParam(srcRates),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      ...makeNode('biquadFilter'),
      type: 'bandpass',
      frequency: makeParam(),
      Q: makeParam(),
    })),
    createOscillator: vi.fn(() => ({
      ...makeNode('oscillator'),
      type: 'sine',
      frequency: makeParam(oscFreqs),
      start: vi.fn(),
      stop: vi.fn(),
    })),
  };

  if (withCompressor) {
    ctx.createDynamicsCompressor = vi.fn(() => ({
      ...makeNode('compressor'),
      threshold: makeParam(),
      knee: makeParam(),
      ratio: makeParam(),
      attack: makeParam(),
      release: makeParam(),
    }));
  }

  if (withPanner) {
    ctx.createStereoPanner = vi.fn(() => {
      const panValues: number[] = [];
      createdPanners.push({ panValues });
      return {
        ...makeNode('stereoPanner'),
        pan: makeParam(panValues),
      };
    });
  }

  return {
    ctx,
    connections,
    createdPanners,
    oscFreqs,
    srcRates,
    getCreateBufferCalls: () => createBufferCalls,
  };
}

describe('Phase 1 SimCast 3D Performance, PMREM Rebuild & Audio Engine Upgrades', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    if (typeof window !== 'undefined') {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    }
  });

  it('disables in-RAF gl.readPixels in normal production and enables it only in explicit audit mode', () => {
    // 生产默认态：任何帧序号（包括 45 帧模 2 与脏标记首帧）都绝不触发同步 readPixels
    expect(
      shouldSampleInRafPixelMetrics({
        auditMode: false,
        auditFrozen: false,
        externalPixels: false,
        needImmediateAudit: true,
        frameParity: 2,
        documentHidden: false,
      })
    ).toBe(false);
    expect(
      shouldSampleInRafPixelMetrics({
        auditMode: false,
        auditFrozen: false,
        externalPixels: false,
        needImmediateAudit: false,
        frameParity: 47,
        documentHidden: false,
      })
    ).toBe(false);

    // 显式审计模式：允许首帧/45 帧采样；若声明 externalPixels 或页面隐藏仍跳过
    expect(
      shouldSampleInRafPixelMetrics({
        auditMode: true,
        auditFrozen: false,
        externalPixels: false,
        needImmediateAudit: true,
        frameParity: 2,
        documentHidden: false,
      })
    ).toBe(true);
    expect(
      shouldSampleInRafPixelMetrics({
        auditMode: true,
        auditFrozen: false,
        externalPixels: false,
        needImmediateAudit: false,
        frameParity: 47,
        documentHidden: false,
      })
    ).toBe(true);
    expect(
      shouldSampleInRafPixelMetrics({
        auditMode: true,
        auditFrozen: false,
        externalPixels: false,
        needImmediateAudit: false,
        frameParity: 10,
        documentHidden: false,
      })
    ).toBe(false);
    expect(
      shouldSampleInRafPixelMetrics({
        auditMode: false,
        auditFrozen: true,
        externalPixels: false,
        needImmediateAudit: true,
        frameParity: 3,
        documentHidden: false,
      })
    ).toBe(true);
    expect(
      shouldSampleInRafPixelMetrics({
        auditMode: true,
        auditFrozen: true,
        externalPixels: true,
        needImmediateAudit: true,
        frameParity: 2,
        documentHidden: false,
      })
    ).toBe(false);
    expect(
      shouldSampleInRafPixelMetrics({
        auditMode: true,
        auditFrozen: false,
        externalPixels: false,
        needImmediateAudit: true,
        frameParity: 2,
        documentHidden: true,
      })
    ).toBe(false);
  });

  it('lazily builds and caches soft Arena PMREM envMap on low -> medium/high switch without dead equirectangular shader compile', () => {
    const fakeTexture = new THREE.Texture();
    const disposeRt = vi.fn();
    const fakeRt = {
      texture: fakeTexture,
      dispose: disposeRt,
    } as unknown as THREE.WebGLCubeRenderTarget;

    const fromSceneSpy = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockReturnValue(fakeRt);
    const compileEquirectSpy = vi
      .spyOn(THREE.PMREMGenerator.prototype, 'compileEquirectangularShader')
      .mockImplementation(() => {});
    const pmremDisposeSpy = vi
      .spyOn(THREE.PMREMGenerator.prototype, 'dispose')
      .mockImplementation(() => {});

    const fakeRenderer = {} as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene();
    const home = makeStubTeam('bos', 'BOS', '#007A33', '#BA9653');
    const away = makeStubTeam('lal', 'LAL', '#552583', '#FDB927');
    const theme = resolveTeamArenaTheme(home);

    // 1. 低画质初始化：跳过 PMREM，但已正确预设阴影相机视锥边界
    const rig = buildBroadcastLightingRig(
      fakeRenderer,
      scene,
      theme,
      home,
      away,
      SIM_QUALITY_PRESETS.low
    );
    expect(rig.envRenderTarget).toBeNull();
    expect(scene.environment).toBeNull();
    expect(fromSceneSpy).not.toHaveBeenCalled();
    expect(rig.mainSpot.shadow.camera.left).toBe(-18.5);
    expect(rig.mainSpot.shadow.camera.right).toBe(18.5);
    expect(rig.mainSpot.shadow.camera.far).toBe(48);

    // 2. 运行时升档至 medium/high：按需懒构建 PMREM 并挂载至 scene.environment，绝不调用冗余 equirectangular shader 编译
    const built = rig.ensurePmremEnv(SIM_QUALITY_PRESETS.high.envMapIntensity);
    expect(built).toBe(fakeRt);
    expect(rig.envRenderTarget).toBe(fakeRt);
    expect(scene.environment).toBe(fakeTexture);
    expect(scene.environmentIntensity).toBe(SIM_QUALITY_PRESETS.high.envMapIntensity);
    expect(fromSceneSpy).toHaveBeenCalledTimes(1);
    expect(compileEquirectSpy).not.toHaveBeenCalled();
    expect(pmremDisposeSpy).toHaveBeenCalledTimes(1);

    // 3. 再次切换档位复用缓存 RT，不重复创建 PMREM
    rig.ensurePmremEnv(SIM_QUALITY_PRESETS.medium.envMapIntensity);
    expect(fromSceneSpy).toHaveBeenCalledTimes(1);
    expect(scene.environmentIntensity).toBe(SIM_QUALITY_PRESETS.medium.envMapIntensity);

    // 4. 销毁释放 RT 且幂等
    rig.dispose();
    rig.dispose();
    expect(disposeRt).toHaveBeenCalledTimes(1);
    expect(rig.envRenderTarget).toBeNull();
    expect(scene.environment).toBeNull();
  });

  it('pre-bakes noise buffers once per AudioContext, wires master limiter, applies spatial pan & ±5% pitch jitter', () => {
    const mock = createMockAudioContext({ withCompressor: true, withPanner: true });
    const FakeAudioContext = function () {
      return mock.ctx;
    };
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });

    const engine = new SoundEngine();

    // 连续触发多种噪声类音效各 10 次 -> 整个 AudioContext 生命周期仅分配 2 个预烘焙缓冲（白噪声 + 粉红噪声）
    for (let i = 0; i < 10; i++) {
      engine.playSwish(-0.6);
      engine.playBlockSwat(0.75);
      engine.playStealPoke(0);
      engine.playCrowdRoar(0.85);
    }
    expect(mock.getCreateBufferCalls()).toBe(2);

    // 主总线经过 DynamicsCompressorNode 限幅器再输出到 destination
    expect(engine.getLimiterNode()).not.toBeNull();
    expect(
      mock.connections.some((c) => c.from === 'gain' && c.to === 'compressor')
    ).toBe(true);
    expect(
      mock.connections.some((c) => c.from === 'compressor' && c.to === 'destination')
    ).toBe(true);

    // 空间声像定位：pan=-0.6 / +0.75 创建 StereoPannerNode，pan=0 / undefined 跳过 panner
    expect(mock.createdPanners.length).toBe(20);
    expect(mock.createdPanners[0].panValues[0]).toBeCloseTo(-0.6, 4);
    expect(mock.createdPanners[1].panValues[0]).toBeCloseTo(0.75, 4);

    // ±5% 音高/播放率随机抖动
    expect(mock.srcRates.length).toBe(40);
    for (const rate of mock.srcRates) {
      expect(rate).toBeGreaterThanOrEqual(0.95);
      expect(rate).toBeLessThanOrEqual(1.05);
    }
    expect(new Set(mock.srcRates.map((r) => r.toFixed(4))).size).toBeGreaterThan(3);

    // 超范围 pan 自动夹紧至 [-1, 1]
    engine.playRimClank(2.5);
    engine.playRimDunk(-3.0);
    const lastTwoPans = mock.createdPanners.slice(-2).map((p) => p.panValues[0]);
    expect(lastTwoPans).toEqual([1, -1]);
  });

  it('gracefully degrades when AudioContext mock lacks StereoPannerNode and DynamicsCompressorNode', () => {
    const mock = createMockAudioContext({ withCompressor: false, withPanner: false });
    const FakeAudioContext = function () {
      return mock.ctx;
    };
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });

    const engine = new SoundEngine();
    expect(() => {
      engine.playSwish(0.8);
      engine.playRimDunk(-0.7);
      engine.playBlockSwat(0.5);
      engine.playStealPoke(-0.4);
      engine.playCrowdRoar(0.9, 0.2);
      engine.playDribbleBounce(0.08, -0.3);
      engine.playMomentumOrgan(0.1);
    }).not.toThrow();

    expect(engine.getLimiterNode()).toBeNull();
    expect(mock.getCreateBufferCalls()).toBe(2);
    expect(
      mock.connections.some((c) => c.from === 'gain' && c.to === 'destination')
    ).toBe(true);
  });
});
