import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Team } from '@/domain';
import {
  COURT_LENGTH,
  COURT_WIDTH,
  THREE_ARC_RADIUS,
} from '@/engine/courtGeometry';
import {
  buildHoopAssembly,
  buildStadiumAtmosphere,
} from '../simcastSceneBuilders';
import {
  createBasketballNetTexture,
  createCourtCanvasTexture,
  createCourtRoughnessTexture,
} from '../simcastTextures';

interface RecordedEllipseCall {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

interface MockCanvas2D {
  width: number;
  height: number;
  ops: string[];
  ellipses: RecordedEllipseCall[];
  getContext: (kind: string) => Record<string, unknown> | null;
}

function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

function createMockCanvas(): MockCanvas2D {
  const ops: string[] = [];
  const ellipses: RecordedEllipseCall[] = [];
  const gradientStub = {
    addColorStop: () => {},
  };
  const ctx: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    save: () => ops.push('save'),
    restore: () => ops.push('restore'),
    translate: () => ops.push('translate'),
    rotate: () => ops.push('rotate'),
    clip: () => ops.push('clip'),
    setLineDash: () => ops.push('setLineDash'),
    beginPath: () => ops.push('beginPath'),
    closePath: () => ops.push('closePath'),
    clearRect: () => ops.push('clearRect'),
    fillRect: () => ops.push('fillRect'),
    strokeRect: () => ops.push('strokeRect'),
    moveTo: () => ops.push('moveTo'),
    lineTo: () => ops.push('lineTo'),
    quadraticCurveTo: () => ops.push('quadraticCurveTo'),
    arc: () => ops.push('arc'),
    ellipse: (x: number, y: number, rx: number, ry: number) => {
      ops.push('ellipse');
      ellipses.push({ x, y, rx, ry });
    },
    roundRect: () => ops.push('roundRect'),
    fill: () => ops.push('fill'),
    stroke: () => ops.push('stroke'),
    fillText: () => ops.push('fillText'),
    strokeText: () => ops.push('strokeText'),
    drawImage: () => ops.push('drawImage'),
    createLinearGradient: () => gradientStub,
    createRadialGradient: () => gradientStub,
  };

  return {
    width: 0,
    height: 0,
    ops,
    ellipses,
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
  };
}

function makeMockTeam(overrides: Partial<Team> = {}): Team {
  return {
    id: 'LAL',
    abbr: 'LAL',
    name: '湖人',
    englishName: 'Los Angeles Lakers',
    city: 'Los Angeles',
    conference: 'West',
    division: 'Pacific',
    arena: 'Crypto.com Arena',
    colors: { primary: '#552583', secondary: '#FDB927', softTint: 'rgba(85,37,131,0.16)' },
    roster: [],
    championshipYears: [2000, 2001, 2002, 2009, 2010, 2020],
    retiredJerseys: [{ jersey: 24, playerName: '科比', englishName: 'Kobe Bryant' }],
    ...overrides,
  } as unknown as Team;
}

describe('Phase 3 SimCast GPU Crowd Shader, Diamond-Weave Net & POT Court Textures', () => {
  const origDocument = globalThis.document;
  beforeEach(() => {
    (globalThis as unknown as { document: unknown }).document = {
      createElement: (tag: string) => {
        if (tag === 'canvas') {
          return createMockCanvas();
        }
        return {};
      },
    };
  });

  afterEach(() => {
    (globalThis as unknown as { document: unknown }).document = origDocument;
  });

  it('offloads 564-fan crowd bounce to GPU vertex shader uniforms with 0 instanceMatrix uploads per frame', () => {
    const home = makeMockTeam({ id: 'LAL', abbr: 'LAL' });
    const away = makeMockTeam({
      id: 'BOS',
      abbr: 'BOS',
      name: '凯尔特人',
      englishName: 'Boston Celtics',
      colors: { primary: '#007A33', secondary: '#BA9653', softTint: 'rgba(0,122,51,0.16)' },
    });

    const stadium = buildStadiumAtmosphere(home, away);

    // Collect all crowd InstancedMesh nodes (3 body silhouette variants + head + hair = 5)
    const crowdInsts: THREE.InstancedMesh[] = [];
    stadium.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) crowdInsts.push(obj);
    });
    expect(crowdInsts.length).toBe(5);

    const uniqueCrowdMats = Array.from(
      new Set(crowdInsts.map((m) => m.material as THREE.MeshStandardMaterial))
    );
    expect(uniqueCrowdMats.length).toBe(3);

    // Verify every crowd material uses onBeforeCompile + shared uniforms + stable program cache key
    const compiledShaders: Array<{
      uniforms: Record<string, { value: number }>;
      vertexShader: string;
    }> = [];
    for (const mat of uniqueCrowdMats) {
      expect(mat.customProgramCacheKey()).toBe('simcast-crowd-bounce-v1');
      expect(mat.userData.crowdUniforms).toBeDefined();

      const mockShader = {
        uniforms: {} as Record<string, { value: number }>,
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      mat.onBeforeCompile(
        mockShader as unknown as THREE.WebGLProgramParametersWithUniforms,
        {} as unknown as THREE.WebGLRenderer
      );
      compiledShaders.push(mockShader);

      expect(mockShader.uniforms.uCrowdTime).toBeDefined();
      expect(mockShader.uniforms.uCrowdEnergy).toBeDefined();
      expect(mockShader.vertexShader).toContain('uniform float uCrowdTime;');
      expect(mockShader.vertexShader).toContain('uniform float uCrowdEnergy;');
      expect(mockShader.vertexShader).toContain('dot(instanceMatrix[3].xz, vec2(1.73, 2.91))');
      expect(mockShader.vertexShader).toContain(
        'abs(sin(uCrowdTime * 6.5 + crowdPhase)) * (0.04 + uCrowdEnergy * 0.14)'
      );
      expect(mockShader.vertexShader).toContain('transformed.y += crowdBounce;');
    }

    // All 3 crowd materials share the exact same uniform objects
    expect(compiledShaders[0].uniforms.uCrowdTime).toBe(compiledShaders[1].uniforms.uCrowdTime);
    expect(compiledShaders[1].uniforms.uCrowdTime).toBe(compiledShaders[2].uniforms.uCrowdTime);
    expect(compiledShaders[0].uniforms.uCrowdEnergy).toBe(compiledShaders[2].uniforms.uCrowdEnergy);

    // Record instanceMatrix versions after initial static build
    const initialVersions = crowdInsts.map((m) => m.instanceMatrix.version);

    // Drive updateCrowd across quiet + high-energy frames, with and without frameParity
    stadium.updateCrowd(1.25, 0.02, 0);
    expect(compiledShaders[0].uniforms.uCrowdTime.value).toBeCloseTo(1.25, 6);
    expect(compiledShaders[0].uniforms.uCrowdEnergy.value).toBeCloseTo(0.02, 6);

    for (let f = 0; f < 60; f++) {
      stadium.updateCrowd(2.0 + f * 0.016, 0.85, f);
    }
    stadium.updateCrowd(4.5, 0.42);
    expect(compiledShaders[0].uniforms.uCrowdTime.value).toBeCloseTo(4.5, 6);
    expect(compiledShaders[0].uniforms.uCrowdEnergy.value).toBeCloseTo(0.42, 6);

    // Strictly 0 CPU matrix builds & 0 instanceMatrix GPU uploads across all frames!
    const afterVersions = crowdInsts.map((m) => m.instanceMatrix.version);
    expect(afterVersions).toEqual(initialVersions);

    stadium.ledTex.dispose();
    stadium.jumbotronTex.dispose();
    stadium.rafterTextures.forEach((t) => t.dispose());
  });

  it('normalizes court color texture to power-of-two 2048x1024 and preserves exact NBA ellipse geometry', () => {
    const home = makeMockTeam({ id: 'BOS', abbr: 'BOS' });
    const away = makeMockTeam({ id: 'LAL', abbr: 'LAL' });

    const { texture, cancel } = createCourtCanvasTexture(home, away, () => false);
    const canvas = texture.image as unknown as MockCanvas2D;

    expect(canvas.width).toBe(2048);
    expect(canvas.height).toBe(1024);
    expect(isPowerOfTwo(canvas.width)).toBe(true);
    expect(isPowerOfTwo(canvas.height)).toBe(true);
    expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(texture.anisotropy).toBe(8);

    // Verify center circle and 3PT arc ellipses use exact 2048x1024 meters-to-pixels scaling
    const pxPerMeterX = 2048 / (COURT_LENGTH + 2.6);
    const pxPerMeterZ = 1024 / (COURT_WIDTH + 2.2);

    const centerCircle = canvas.ellipses.find(
      (e) =>
        Math.abs(e.x - 1024) < 0.01 &&
        Math.abs(e.y - 512) < 0.01 &&
        Math.abs(e.rx - 1.83 * pxPerMeterX) < 0.1
    );
    expect(centerCircle).toBeDefined();
    expect(centerCircle!.ry).toBeCloseTo(1.83 * pxPerMeterZ, 2);

    const threeArc = canvas.ellipses.find(
      (e) =>
        Math.abs(e.rx - THREE_ARC_RADIUS * pxPerMeterX) < 0.1 &&
        Math.abs(e.ry - THREE_ARC_RADIUS * pxPerMeterZ) < 0.1
    );
    expect(threeArc).toBeDefined();

    // Verify all court roughness textures remain power-of-two (512x256)
    for (const pattern of ['two-tone-maple', 'parquet', 'herringbone', 'honeycomb'] as const) {
      const roughTex = createCourtRoughnessTexture(pattern);
      const rCanvas = roughTex.image as unknown as MockCanvas2D;
      expect(rCanvas.width).toBe(512);
      expect(rCanvas.height).toBe(256);
      expect(isPowerOfTwo(rCanvas.width)).toBe(true);
      expect(isPowerOfTwo(rCanvas.height)).toBe(true);
      roughTex.dispose();
    }

    cancel();
    texture.dispose();
  });

  it('creates a 256x256 transparent diamond-weave net texture and wires non-wireframe net into buildHoopAssembly with disposal', () => {
    const standaloneTex = createBasketballNetTexture();
    const standaloneCanvas = standaloneTex.image as unknown as MockCanvas2D;

    expect(standaloneCanvas.width).toBe(256);
    expect(standaloneCanvas.height).toBe(256);
    expect(isPowerOfTwo(standaloneCanvas.width)).toBe(true);
    expect(isPowerOfTwo(standaloneCanvas.height)).toBe(true);
    expect(standaloneTex.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(standaloneTex.wrapS).toBe(THREE.RepeatWrapping);
    expect(standaloneTex.wrapT).toBe(THREE.ClampToEdgeWrapping);
    // Disable mipmap alpha collapse so the diamond net stays crisp at broadcast/2K distance
    expect(standaloneTex.generateMipmaps).toBe(false);
    expect(standaloneTex.minFilter).toBe(THREE.LinearFilter);
    // Transparent clear + rim loops + diagonal criss-cross cords + diamond knots
    expect(standaloneCanvas.ops).toContain('clearRect');
    expect(standaloneCanvas.ops).toContain('quadraticCurveTo');
    expect(standaloneCanvas.ops).toContain('moveTo');
    expect(standaloneCanvas.ops).toContain('lineTo');
    expect(standaloneCanvas.ops).toContain('arc');
    standaloneTex.dispose();

    const hoop = buildHoopAssembly(1);
    const netGeo = hoop.netMesh.geometry as THREE.CylinderGeometry;
    const netMat = hoop.netMesh.material as THREE.MeshStandardMaterial;

    expect(netGeo).toBeInstanceOf(THREE.CylinderGeometry);
    // Matches rim torus radius (0.34) flush with authentic NBA drop
    expect(netGeo.parameters.radiusTop).toBeCloseTo(0.33, 4);
    expect(netGeo.parameters.radiusBottom).toBeCloseTo(0.195, 4);
    expect(netGeo.parameters.height).toBeCloseTo(0.58, 4);
    expect(netGeo.parameters.radialSegments).toBe(16);
    expect(netGeo.parameters.heightSegments).toBe(4);
    expect(netGeo.parameters.openEnded).toBe(true);

    expect(netMat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(netMat.wireframe).toBe(false);
    expect(netMat.map).toBe(hoop.netTex);
    expect(netMat.transparent).toBe(true);
    expect(netMat.alphaTest).toBeCloseTo(0.08, 4);
    expect(netMat.side).toBe(THREE.DoubleSide);
    expect(netMat.roughness).toBeCloseTo(0.9, 4);
    expect(netMat.emissiveIntensity).toBeGreaterThanOrEqual(0.45);

    // Preserves swish ripple scale interface used by SimCastCourt3D
    hoop.netMesh.scale.set(1.12, 0.92, 1.12);
    expect(hoop.netMesh.scale.x).toBeCloseTo(1.12, 4);
    expect(hoop.netMesh.scale.y).toBeCloseTo(0.92, 4);

    // Disposing material automatically disposes the procedural net texture (zero GPU leak)
    const disposeSpy = vi.spyOn(hoop.netTex, 'dispose');
    netMat.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);

    hoop.shotClockTex.dispose();
    netGeo.dispose();
  });
});
