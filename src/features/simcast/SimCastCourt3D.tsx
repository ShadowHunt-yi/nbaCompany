import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Camera } from 'lucide-react';
import type { DefenseScheme, Team } from '@/domain';
import type {
  SimOnCourtPlayer,
  SimPlayCall,
  SimPossessionEvent,
  SimTacticalBeatType,
} from '@/engine/simEngine';
import {
  CORNER_BREAK_X,
  CORNER_THREE_Z,
  COURT_LENGTH,
  COURT_WIDTH,
  courtToWorldX,
  courtToWorldZ,
  distanceToHoopMeters,
  FT_CIRCLE_RADIUS,
  FT_LINE_X,
  HALF_LENGTH,
  HALF_WIDTH,
  HOOP_X,
  HOOP_Y,
  PAINT_FLOATER_MAX_DIST,
  PAINT_HALF_WIDTH,
  RESTRICTED_AREA_RADIUS,
  RIM_FINISH_MAX_DIST,
  THREE_ARC_RADIUS,
  worldToCourtX,
  worldToCourtY,
} from '@/engine/courtGeometry';
import {
  audit3DReleaseEvent,
  auditPlayersBounds,
  type Render3DFrameSample,
  type Render3DPlayerFrame,
} from '@/engine/engineAuditLog';
import { getTeamLogoUrl } from '@/data/playerMedia';
import { resolveCanonicalBadgeId, TRAIT_CATALOG } from '@/data/cbaConstants';
import { BadgeEmblem2K } from '@/components/visuals/BadgeEmblem2K';
import {
  applyAthleteBuild,
  applyPoseToRig,
  applyTwoBoneArmIK,
  buildArticulatedRig,
  computeVelocityLockedStrideStep,
  createRigSpringState,
  createSharedRigGeometries,
  createZeroPose,
  enforceGroundedFootContact,
  evaluateBasketballPose,
  snapRigSpringState,
  stepRigSprings,
  type ArticulatedRig,
  type BasketballAction,
  type RigPose,
  type RigSpringState,
  type SharedRigGeometries,
} from './proceduralAnimEngine';
import {
  instantiateBenchChair,
  instantiateCameraRig,
  instantiateHead,
  instantiateHoopStanchion,
  instantiateJumbotronFrame,
  instantiateScorersTable,
  instantiateShorts,
  instantiateSneaker,
  loadScultaAssets,
} from './scultaAssetLoader';
import {
  resolveSignatureProfile,
  type PlayerSignatureProfile,
} from './signatureProfiles';

export type SimCameraMode = 'broadcast' | 'director' | '2k-cam' | 'tactical';

interface SimCastCourt3DProps {
  event: SimPossessionEvent;
  homeTeam: Team;
  awayTeam: Team;
  playing: boolean;
  /** 连续时间倍率：1.0 直播 / 2.0 流畅 / 4.0 快节奏 / 12.0 极速 */
  timeScale: number;
  awayGrade: string;
  homeGrade: string;
  /** 是否处于 2K27 即时慢镜回放模式 */
  replayMode?: boolean;
  /** 回放触发序号（递增即可重复重放同一回合） */
  replayNonce?: number;
  /** 退出回放返回直播回调 */
  onExitReplay?: () => void;
  /** 外部快捷键循环切换机位信号 */
  cameraCycleSignal?: number;
  /** 投篮入网 / 打铁 / 封盖 / 生断物理命中瞬间回调（用于同步翻比分、出解说、播音效） */
  onPlayImpact?: (eventIndex: number) => void;
  /** 犯规吹哨瞬间回调（在罚球准备前触发裁判哨音） */
  onFoulWhistle?: (eventIndex: number) => void;
  /** 第 1 罚命中/偏出瞬间回调（同步刷网/砸筐音效） */
  onFreeThrowShot?: (eventIndex: number, made: boolean) => void;
  /** 脚踝终结变向触发瞬间回调（同步球鞋地板急停摩擦声） */
  onAnkleBreak?: (eventIndex: number) => void;
  /** 当前回合是否已揭晓结果（用于避免徽章胶囊在投篮出手前剧透结果） */
  isRevealed?: boolean;
  /** 当前回合（含抢板/落球）平滑收尾后回调，无缝衔接下一回合 */
  onPossessionComplete?: (eventIndex: number) => void;
  /** 实时 24s/14s 进攻计时器整秒变化回调（仅整秒变更时触发，零高频 re-render） */
  onShotClockTick?: (seconds: number) => void;
  /** 双引擎可审计逐时刻空间采样回调（每 0.35s 及每次出手/上篮/扣篮/盖帽释放瞬间产出全部 10 人坐标、球坐标与偏差校验） */
  onAuditSample?: (sample: Render3DFrameSample) => void;
}

const PLAY_CALL_LABELS: Record<SimPlayCall, string> = {
  'fast-break': '转换快攻 · FAST BREAK',
  'second-chance': '前场二次进攻 · 2ND CHANCE',
  'pick-and-roll': '高位挡拆 · PICK & ROLL',
  'five-out-motion': '五外传切 · 5-OUT MOTION',
  'horns-set': '牛角战术 · HORNS SET',
  'iso-drive': '拉开单打 · ISO DRIVE',
  'post-up': '低位背打 · POST UP',
  'free-throws': '罚球线 · FREE THROWS',
};

const toWorldX = courtToWorldX;
const toWorldZ = courtToWorldZ;

function clampCourtX(x: number): number {
  return Math.max(-13.8, Math.min(13.8, x));
}

function clampCourtZ(z: number): number {
  return Math.max(-7.1, Math.min(7.1, z));
}

function getBasePossessionDuration(ev: SimPossessionEvent): number {
  if (ev.type === 'injury') return 2.1;
  // 犯规 + 两次独立罚球 + 末罚偏出抢板完整 4 拍演示，需要充裕时间让玩家看清犯规哨与两罚过程！
  if (ev.playCall === 'free-throws' || ev.type === 'free-throws') return 3.35;
  if (ev.playCall === 'second-chance' || ev.transitionType === 'after-oreb') return 2.25;
  if (ev.playCall === 'fast-break' || ev.transitionType === 'after-steal') return 2.45;
  let dur = 3.1;
  if ((ev.tacticalScript?.length ?? 0) >= 2) dur += 0.32;
  if (ev.type === 'three-miss' || ev.type === 'two-miss') dur += 0.25; // 给砸筐弹板与高高起跳抢板更充裕镜头！
  if (ev.type === 'dunk' || ev.isHighlight) dur += 0.22;
  return dur;
}

/**
 * 程序化枫木地板 PBR 粗糙度贴图（让场馆顶灯在油漆木纹上呈现真实镜面反光光泽，0 额外外部下载）
 */
function createCourtRoughnessTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5a5a5a';
  ctx.fillRect(0, 0, 512, 256);
  const plankH = 8;
  for (let y = 0; y < 256; y += plankH) {
    const row = Math.floor(y / plankH);
    for (let x = (row % 3) * 28; x < 512; x += 84) {
      const shade = 74 + ((row * 17 + x * 3) % 38);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(x, y, 82, plankH - 1);
    }
    ctx.fillStyle = '#929292';
    ctx.fillRect(0, y + plankH - 1, 512, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

/**
 * 动态绘制 NBA 球衣胸前+背后号码环绕贴图（缓存复用，每名球员背号真实印在 3D 球衣上！）
 */
function createJerseyTorsoTexture(
  primaryHex: string,
  secondaryHex: string,
  jersey: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 256, 128);

  // 球衣两侧撞色嵌条与领口金边
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(0, 0, 14, 128);
  ctx.fillRect(120, 0, 16, 128);
  ctx.fillRect(242, 0, 14, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(0, 0, 256, 10);
  ctx.fillRect(0, 118, 256, 10);

  // 胸前(U≈0.25) 与 背后(U≈0.75) 印上清晰球员背号
  const numStr = String(jersey);
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = 'rgba(5,7,11,0.72)';
  ctx.lineWidth = 4;
  ctx.font = '900 50px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText(numStr, 64, 68);
  ctx.fillText(numStr, 64, 68);
  ctx.strokeText(numStr, 192, 68);
  ctx.fillText(numStr, 192, 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * NBA 场边裁判经典灰黑竖条纹裁判服贴图（直接复用 Sculta athlete-torso.glb 柱面 UV！）
 */
function createRefereeShirtTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#0F172A';
  for (let x = 0; x < 256; x += 16) {
    ctx.fillRect(x, 0, 7, 128);
  }
  // 黑色衣领与腰部收口
  ctx.fillStyle = '#090D16';
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 114, 256, 14);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 球场聚光灯动态光斑贴图（柔和追踪当前持球核心 / Takeover 巨星脚下）
 */
function createSpotlightPoolTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 240, 185, 0.55)');
  grad.addColorStop(0.45, 'rgba(234, 179, 8, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 2048×1088 奢华 NBA 抛光木地板 + 异步中圈主队官方矢量队徽
 */
function createCourtCanvasTexture(
  homeTeam: Team,
  awayTeam: Team,
  isDisposed: () => boolean
): { texture: THREE.CanvasTexture; cancel: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1088;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0A0E17';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const plankH = 26;
  for (let y = 0; y < canvas.height; y += plankH) {
    const row = Math.floor(y / plankH);
    const baseL = row % 2 === 0 ? 15 : 13;
    ctx.fillStyle = `hsl(220, 22%, ${baseL}%)`;
    ctx.fillRect(0, y, canvas.width, plankH);

    for (let x = (row % 3) * 110; x < canvas.width; x += 320) {
      ctx.fillStyle =
        (row + Math.floor(x / 320)) % 2 === 0
          ? 'rgba(212, 175, 55, 0.032)'
          : 'rgba(255, 255, 255, 0.018)';
      ctx.fillRect(x, y, 220, plankH - 1);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(0, y + plankH - 1, canvas.width, 1);
  }

  const spot = ctx.createRadialGradient(
    canvas.width / 2,
    canvas.height / 2,
    80,
    canvas.width / 2,
    canvas.height / 2,
    980
  );
  spot.addColorStop(0, 'rgba(232, 196, 104, 0.14)');
  spot.addColorStop(0.65, 'rgba(212, 175, 55, 0.04)');
  spot.addColorStop(1, 'rgba(4, 6, 10, 0.45)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 严格按 courtGeometry.ts 世界坐标 -> 画布像素映射，确保 3D 地板所有三分线/油漆区/合理冲撞区与数学判定 100% 像素级重合！
  const planeW = COURT_LENGTH + 2.6;
  const planeH = COURT_WIDTH + 2.2;
  const pxPerMeterX = canvas.width / planeW;
  const pxPerMeterZ = canvas.height / planeH;
  const wxToPx = (wx: number) => ((wx + planeW / 2) / planeW) * canvas.width;
  const wzToPy = (wz: number) => ((wz + planeH / 2) / planeH) * canvas.height;

  const leftEdge = wxToPx(-HALF_LENGTH);
  const rightEdge = wxToPx(HALF_LENGTH);
  const topEdge = wzToPy(-HALF_WIDTH);
  const botEdge = wzToPy(HALF_WIDTH);
  const cw = rightEdge - leftEdge;
  const ch = botEdge - topEdge;

  ctx.strokeStyle = `${homeTeam.colors.primary}CC`;
  ctx.lineWidth = 16;
  ctx.strokeRect(leftEdge - 10, topEdge - 10, cw + 20, ch + 20);

  ctx.strokeStyle = 'rgba(229, 193, 88, 0.82)';
  ctx.lineWidth = 5;
  ctx.strokeRect(leftEdge, topEdge, cw, ch);

  ctx.beginPath();
  ctx.moveTo(wxToPx(0), topEdge);
  ctx.lineTo(wxToPx(0), botEdge);
  ctx.strokeStyle = 'rgba(229, 193, 88, 0.55)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(wxToPx(0), wzToPy(0), 1.83 * pxPerMeterX, 1.83 * pxPerMeterZ, 0, 0, Math.PI * 2);
  ctx.fillStyle = `${homeTeam.colors.primary}2E`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 193, 88, 0.85)';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(wxToPx(0), wzToPy(0), 1.35 * pxPerMeterX, 1.35 * pxPerMeterZ, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = 'rgba(244, 214, 128, 0.88)';
  ctx.font = '900 84px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(homeTeam.abbr, wxToPx(0), wzToPy(0) + 4);

  const drawHalfCourt = (isRight: boolean, tintHex: string) => {
    const sign = isRight ? 1 : -1;
    const basePx = wxToPx(sign * HALF_LENGTH);
    const ftPx = wxToPx(sign * FT_LINE_X);
    const hoopPx = wxToPx(sign * HOOP_X);
    const midPy = wzToPy(0);
    const paintTop = wzToPy(-PAINT_HALF_WIDTH);
    const paintBot = wzToPy(PAINT_HALF_WIDTH);
    const paintLeft = Math.min(basePx, ftPx);
    const paintW = Math.abs(basePx - ftPx);
    const paintH = paintBot - paintTop;

    ctx.fillStyle = `${tintHex}3D`;
    ctx.fillRect(paintLeft, paintTop, paintW, paintH);
    ctx.strokeStyle = 'rgba(245, 247, 250, 0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(paintLeft, paintTop, paintW, paintH);

    // 罚球圈（严格半径 FT_CIRCLE_RADIUS = 1.83m）
    ctx.beginPath();
    ctx.ellipse(
      ftPx,
      midPy,
      FT_CIRCLE_RADIUS * pxPerMeterX,
      FT_CIRCLE_RADIUS * pxPerMeterZ,
      0,
      0,
      Math.PI * 2
    );
    ctx.strokeStyle = 'rgba(245, 247, 250, 0.45)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // 合理冲撞区（严格半径 RESTRICTED_AREA_RADIUS = 1.25m）
    ctx.beginPath();
    ctx.ellipse(
      hoopPx,
      midPy,
      RESTRICTED_AREA_RADIUS * pxPerMeterX,
      RESTRICTED_AREA_RADIUS * pxPerMeterZ,
      0,
      isRight ? Math.PI * 0.5 : -Math.PI * 0.5,
      isRight ? Math.PI * 1.5 : Math.PI * 0.5
    );
    ctx.strokeStyle = 'rgba(229, 193, 88, 0.72)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // 精确 NBA 三分线（底角 ±6.70m 直线至 CORNER_BREAK_X ±9.907m，再平滑衔接 7.24m 圆弧！）
    const cornerTopPy = wzToPy(-CORNER_THREE_Z);
    const cornerBotPy = wzToPy(CORNER_THREE_Z);
    const cornerBreakPx = wxToPx(sign * CORNER_BREAK_X);
    const arcHalfAngle = Math.asin(Math.min(0.999, CORNER_THREE_Z / THREE_ARC_RADIUS));
    ctx.strokeStyle = 'rgba(245, 247, 250, 0.82)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(basePx, cornerTopPy);
    ctx.lineTo(cornerBreakPx, cornerTopPy);
    if (!isRight) {
      ctx.ellipse(
        hoopPx,
        midPy,
        THREE_ARC_RADIUS * pxPerMeterX,
        THREE_ARC_RADIUS * pxPerMeterZ,
        0,
        -arcHalfAngle,
        arcHalfAngle,
        false
      );
    } else {
      ctx.ellipse(
        hoopPx,
        midPy,
        THREE_ARC_RADIUS * pxPerMeterX,
        THREE_ARC_RADIUS * pxPerMeterZ,
        0,
        Math.PI + arcHalfAngle,
        Math.PI - arcHalfAngle,
        true
      );
    }
    ctx.lineTo(basePx, cornerBotPy);
    ctx.stroke();
  };

  drawHalfCourt(false, awayTeam.colors.primary);
  drawHalfCourt(true, homeTeam.colors.primary);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const logoUrl = getTeamLogoUrl(homeTeam.abbr);
  let pendingImg: HTMLImageElement | null = null;
  if (logoUrl && typeof Image !== 'undefined') {
    const img = new Image();
    pendingImg = img;
    img.decoding = 'async';
    img.onload = () => {
      pendingImg = null;
      if (isDisposed() || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2, 114, 0, Math.PI * 2);
      ctx.fillStyle = '#181E2B';
      ctx.fill();
      ctx.fillStyle = `${homeTeam.colors.primary}38`;
      ctx.fill();
      ctx.clip();
      ctx.globalAlpha = 0.92;
      const logoSize = 186;
      ctx.drawImage(
        img,
        canvas.width / 2 - logoSize / 2,
        canvas.height / 2 - logoSize / 2,
        logoSize,
        logoSize
      );
      ctx.restore();
      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2, 118, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(229, 193, 88, 0.88)';
      ctx.lineWidth = 5;
      ctx.stroke();
      tex.needsUpdate = true;
    };
    img.onerror = () => {
      pendingImg = null;
    };
    img.src = logoUrl;
  }

  return {
    texture: tex,
    cancel: () => {
      if (pendingImg) {
        pendingImg.onload = null;
        pendingImg.onerror = null;
        pendingImg.src = '';
        pendingImg = null;
      }
    },
  };
}

function createBasketballTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#D96B1B';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1B110B';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(256, 64);
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 128);
  ctx.moveTo(192, 0);
  ctx.lineTo(192, 128);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNumberSpriteTexture(
  label: string,
  accentHex: string,
  isActive: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 64);

  ctx.fillStyle = isActive ? 'rgba(212, 175, 55, 0.96)' : 'rgba(8, 12, 20, 0.84)';
  ctx.strokeStyle = isActive ? '#FEF08A' : accentHex;
  ctx.lineWidth = isActive ? 4 : 3;
  ctx.beginPath();
  ctx.roundRect(14, 10, 100, 44, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isActive ? '#05070B' : '#F8FAFC';
  ctx.font = '800 26px "Barlow Condensed", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface BroadcastCallout {
  text: string;
  tone: 'gold' | 'green' | 'red' | 'cyan' | 'orange' | 'purple';
}

const SKIN_TONES = [0xdcb995, 0xc6946b, 0x9c6844, 0x7b4e31, 0xe8c4a2];

type ArmIKMode = 'none' | 'right-ball' | 'left-ball' | 'both-ball' | 'right-rim';

interface PersistentPlayer3D {
  teamSide: 'home' | 'away';
  teamHex: string;
  secondaryHex: string;
  slotIndex: number;
  playerId: string;
  englishName: string;
  sigProfile: PlayerSignatureProfile;
  jersey: number;
  posLabel: string;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  rig: ArticulatedRig;
  springState: RigSpringState;
  targetPose: RigPose;
  curPose: RigPose;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  spriteMat: THREE.SpriteMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  targetPos: THREE.Vector3;
  facingYaw: number;
  stridePhase: number;
  dribblePhase: number;
  jumpY: number;
  prevJumpY: number;
  action: BasketballAction;
  actionPhase: number;
  ikMode: ArmIKMode;
  ikBlend: number;
  maxSpeed: number;
  lastLabelKey: string;
  lastJerseyTexKey: string;
  lastBuildKey: string;
}

function createPersistentPlayer(
  sharedGeos: SharedRigGeometries,
  teamSide: 'home' | 'away',
  slotIndex: number,
  primaryHex: string,
  secondaryHex: string
): PersistentPlayer3D {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const primaryColor = new THREE.Color(primaryHex);
  const secondaryColor = new THREE.Color(secondaryHex);

  // 地板投影阴影圆（紧贴地板，不随跳起升高）
  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 18),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  root.add(shadowMesh);

  // 永久绑定所属球队的脚下光环（绝不跨回合换色瞬移！）
  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.48, 24),
    new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.04;
  root.add(ringMesh);

  // 2K Takeover / 持球焦点外光环
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xf5c842,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const haloMesh = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.78, 28), haloMat);
  haloMesh.rotation.x = -Math.PI / 2;
  haloMesh.position.y = 0.05;
  root.add(haloMesh);

  // 17 关节层级人形骨架（骨盆 -> 脊柱 -> 头颈 / 双肩 -> 双肘 -> 双手世界挂点 / 双髋 -> 双膝 -> 双脚）
  const rig = buildArticulatedRig(
    sharedGeos,
    teamSide,
    slotIndex,
    primaryColor,
    secondaryColor,
    SKIN_TONES[slotIndex % SKIN_TONES.length]
  );
  bodyGroup.add(rig.pelvisPivot);

  // 悬浮球衣背号胶囊
  const spriteMat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(spriteMat);
  sprite.scale.set(1.26, 0.63, 1);
  sprite.position.y = 2.28;
  root.add(sprite);

  const initPosLabel = ['PG', 'SG', 'SF', 'PF', 'C'][slotIndex] ?? 'SF';
  return {
    teamSide,
    teamHex: primaryHex,
    secondaryHex,
    slotIndex,
    playerId: '',
    englishName: '',
    sigProfile: resolveSignatureProfile(undefined, initPosLabel),
    jersey: slotIndex + 1,
    posLabel: initPosLabel,
    root,
    bodyGroup,
    rig,
    springState: createRigSpringState(),
    targetPose: createZeroPose(),
    curPose: createZeroPose(),
    haloMesh,
    haloMat,
    spriteMat,
    pos: new THREE.Vector3(0, 0, 0),
    vel: new THREE.Vector3(0, 0, 0),
    targetPos: new THREE.Vector3(0, 0, 0),
    facingYaw: teamSide === 'home' ? Math.PI / 2 : -Math.PI / 2,
    stridePhase: slotIndex * 1.1,
    dribblePhase: slotIndex * 0.7,
    jumpY: 0,
    prevJumpY: 0,
    action: 'run',
    actionPhase: 0,
    ikMode: 'none',
    ikBlend: 0,
    maxSpeed: 8.8,
    lastLabelKey: '',
    lastJerseyTexKey: '',
    lastBuildKey: '',
  };
}

function buildHoopAssembly(side: -1 | 1): {
  group: THREE.Group;
  stanchionFallbackGroup: THREE.Group;
  rimPivot: THREE.Group;
  netMesh: THREE.Mesh;
  ledStripMat: THREE.MeshBasicMaterial;
  shotClockTex: THREE.CanvasTexture;
  updateShotClock: (sec: number) => void;
} {
  const group = new THREE.Group();
  const x = side * HOOP_X;

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x161c28,
    metalness: 0.72,
    roughness: 0.34,
  });
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.72,
    metalness: 0.08,
  });
  // NBA 防撞海绵底座 + 液压斜撑支架（程序化回退壳体；Sculta hoop-stanchion.glb 就绪后自动热替换并隐藏）
  const stanchionFallbackGroup = new THREE.Group();
  const basePad = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.5, 0.92), padMat);
  basePad.position.set(x + side * 1.6, 0.75, 0);
  stanchionFallbackGroup.add(basePad);

  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.65, 0.32), poleMat);
  pole.position.set(x + side * 1.38, 1.85, 0);
  stanchionFallbackGroup.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.2, 0.24), poleMat);
  arm.position.set(x + side * 0.86, 3.35, 0);
  stanchionFallbackGroup.add(arm);
  group.add(stanchionFallbackGroup);

  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 1.25, 2.05),
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.12,
    })
  );
  board.position.set(x + side * 0.42, 3.45, 0);
  group.add(board);

  // 篮板内框投篮方框（Shooter's Square）+ 金色外边框
  const boardFrameBox = new THREE.BoxGeometry(0.09, 1.26, 2.06);
  const boardFrame = new THREE.LineSegments(
    new THREE.EdgesGeometry(boardFrameBox),
    new THREE.LineBasicMaterial({ color: 0xe5c158, transparent: true, opacity: 0.82 })
  );
  boardFrameBox.dispose();
  boardFrame.position.copy(board.position);
  group.add(boardFrame);

  const innerBox = new THREE.BoxGeometry(0.095, 0.46, 0.62);
  const shooterSquare = new THREE.LineSegments(
    new THREE.EdgesGeometry(innerBox),
    new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.75 })
  );
  innerBox.dispose();
  shooterSquare.position.set(x + side * 0.42, 3.24, 0);
  group.add(shooterSquare);

  // 弹簧式减震篮筐总成（暴扣与打铁时真实向下弯折回弹！）
  const rimPivot = new THREE.Group();
  rimPivot.position.set(x + side * 0.36, HOOP_Y, 0);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.042, 12, 28),
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0x9a3412,
      emissiveIntensity: 0.5,
      metalness: 0.78,
      roughness: 0.24,
    })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.set(-side * 0.36, 0, 0);
  rimPivot.add(rim);

  const netMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.33, 0.2, 0.64, 14, 5, true),
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      wireframe: true,
      transparent: true,
      opacity: 0.78,
    })
  );
  netMesh.position.set(-side * 0.36, -0.33, 0);
  rimPivot.add(netMesh);
  group.add(rimPivot);

  // 篮板上沿 2K27 进攻计时/压哨红光灯带
  const ledStripMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.22,
  });
  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 2.08), ledStripMat);
  ledStrip.position.set(x + side * 0.42, 4.1, 0);
  group.add(ledStrip);

  // 篮架顶部 3D 实时 24 秒进攻计时器方盒！
  const scCanvas = document.createElement('canvas');
  scCanvas.width = 128;
  scCanvas.height = 96;
  const scCtx = scCanvas.getContext('2d')!;
  const shotClockTex = new THREE.CanvasTexture(scCanvas);
  shotClockTex.colorSpace = THREE.SRGBColorSpace;
  let lastSc = -1;
  const updateShotClock = (sec: number) => {
    const clamped = Math.max(0, Math.min(24, Math.round(sec)));
    if (clamped === lastSc) return;
    lastSc = clamped;
    scCtx.fillStyle = '#07090F';
    scCtx.fillRect(0, 0, 128, 96);
    scCtx.strokeStyle = clamped <= 4 ? '#EF4444' : '#E5C158';
    scCtx.lineWidth = 5;
    scCtx.strokeRect(4, 4, 120, 88);
    scCtx.fillStyle = clamped <= 4 ? '#FCA5A5' : '#FB923C';
    scCtx.font = '900 56px "Barlow Condensed", system-ui, sans-serif';
    scCtx.textAlign = 'center';
    scCtx.textBaseline = 'middle';
    scCtx.fillText(String(clamped).padStart(2, '0'), 64, 51);
    shotClockTex.needsUpdate = true;
  };
  updateShotClock(24);

  const scMat = new THREE.MeshBasicMaterial({ map: shotClockTex });
  const scCube = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.68), scMat);
  scCube.position.set(x + side * 0.56, 4.46, 0);
  group.add(scCube);

  return { group, stanchionFallbackGroup, rimPivot, netMesh, ledStripMat, shotClockTex, updateShotClock };
}

interface StadiumAtmosphere {
  group: THREE.Group;
  ledTex: THREE.CanvasTexture;
  jumbotronTex: THREE.CanvasTexture;
  scorersTableFallback: THREE.Mesh;
  benchSeatsFallback: THREE.Group;
  benchTorsoMeshes: THREE.Mesh[];
  benchTorsoFallbackGeo: THREE.BufferGeometry;
  benchHeadMeshes: THREE.Mesh[];
  benchHeadMat: THREE.MeshStandardMaterial;
  benchChairAnchors: Array<{ x: number; z: number; teamHex: string }>;
  jumboGroup: THREE.Group;
  jumboFallbackBox: THREE.Mesh;
  jumboScreenMat: THREE.MeshBasicMaterial;
  updateLedText: (msg: string, accentHex: string) => void;
  updateJumbotron: (awayScore: number, homeScore: number, qLabel: string, clockStr: string) => void;
  updateCrowd: (nowSec: number, energy: number, frameParity: number) => void;
}

/**
 * NBA 2K27 球馆氛围总成（高性能 InstancedMesh：564 名动态欢呼观众仅占 2 次 Draw Call + 3 面动态滚动 LED 灯带 + 4 道顶棚聚光光束）
 */
function buildStadiumAtmosphere(homeTeam: Team, awayTeam: Team): StadiumAtmosphere {
  const group = new THREE.Group();

  // 1. 阶梯式看台底座（远边线 + 左右底线，绝不遮挡前景机位！）
  const tierMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f19,
    roughness: 0.85,
    metalness: 0.1,
  });
  for (let row = 0; row < 6; row++) {
    const h = 0.52 + row * 0.56;
    const zPos = -9.55 - row * 1.05;
    const farTier = new THREE.Mesh(new THREE.BoxGeometry(36, 0.55, 1.02), tierMat);
    farTier.position.set(0, h - 0.32, zPos);
    group.add(farTier);
  }
  for (const side of [-1, 1] as const) {
    for (let row = 0; row < 5; row++) {
      const h = 0.52 + row * 0.56;
      const xPos = side * (16.4 + row * 1.02);
      const endTier = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.55, 18.6), tierMat);
      endTier.position.set(xPos, h - 0.32, -0.4);
      group.add(endTier);
    }
  }

  // 2. 564 名 InstancedMesh 球馆观众（随 Hawkes 势头与十佳球起伏人浪！）
  const seats: Array<{ x: number; y: number; z: number; phase: number; color: THREE.Color }> = [];
  const homeCol = new THREE.Color(homeTeam.colors.primary);
  const awayCol = new THREE.Color(awayTeam.colors.primary);
  const goldCol = new THREE.Color(0xd4af37);
  const darkColA = new THREE.Color(0x1f2937);
  const darkColB = new THREE.Color(0x334155);

  const pickFanColor = (seed: number) => {
    const r = (seed * 73 + 19) % 100;
    if (r < 48) return homeCol;
    if (r < 58) return awayCol;
    if (r < 66) return goldCol;
    return r % 2 === 0 ? darkColA : darkColB;
  };

  // 远侧边线 6 排 × 54 人 = 324 人
  for (let row = 0; row < 6; row++) {
    const y = 0.62 + row * 0.56;
    const z = -9.55 - row * 1.05;
    for (let col = 0; col < 54; col++) {
      const x = -16.8 + (col / 53) * 33.6 + ((row % 2) * 0.25 - 0.12);
      seats.push({ x, y, z, phase: col * 0.35 + row * 0.7, color: pickFanColor(row * 59 + col) });
    }
  }
  // 左右底线各 5 排 × 24 人 = 240 人
  for (const side of [-1, 1] as const) {
    for (let row = 0; row < 5; row++) {
      const y = 0.62 + row * 0.56;
      const x = side * (16.4 + row * 1.02);
      for (let col = 0; col < 24; col++) {
        const z = -8.4 + (col / 23) * 16.0;
        seats.push({
          x,
          y,
          z,
          phase: col * 0.42 + row * 0.9 + (side > 0 ? 1.5 : 0),
          color: pickFanColor((side > 0 ? 500 : 200) + row * 31 + col),
        });
      }
    }
  }

  const fanCount = seats.length;
  const baseX = new Float32Array(fanCount);
  const baseY = new Float32Array(fanCount);
  const baseZ = new Float32Array(fanCount);
  const basePhase = new Float32Array(fanCount);

  const bodyInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.21, 0.54, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.08 }),
    fanCount
  );
  const headInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.13, 6, 6),
    new THREE.MeshStandardMaterial({ color: 0xc9a888, roughness: 0.75 }),
    fanCount
  );

  const dummy = new THREE.Object3D();
  for (let i = 0; i < fanCount; i++) {
    const s = seats[i];
    baseX[i] = s.x;
    baseY[i] = s.y;
    baseZ[i] = s.z;
    basePhase[i] = s.phase;

    dummy.position.set(s.x, s.y, s.z);
    dummy.updateMatrix();
    bodyInst.setMatrixAt(i, dummy.matrix);
    bodyInst.setColorAt(i, s.color);

    dummy.position.set(s.x, s.y + 0.37, s.z);
    dummy.updateMatrix();
    headInst.setMatrixAt(i, dummy.matrix);
  }
  bodyInst.instanceMatrix.needsUpdate = true;
  if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
  headInst.instanceMatrix.needsUpdate = true;
  group.add(bodyInst, headInst);

  // 3. 球场 3 面动态滚动 LED 灯带（远侧技术台 + 左右底线，仅文案变更时重绘 Canvas，日常仅 UV 滚动）
  const ledCanvas = document.createElement('canvas');
  ledCanvas.width = 1024;
  ledCanvas.height = 64;
  const ledCtx = ledCanvas.getContext('2d')!;
  const ledTex = new THREE.CanvasTexture(ledCanvas);
  ledTex.wrapS = THREE.RepeatWrapping;
  ledTex.wrapT = THREE.ClampToEdgeWrapping;
  ledTex.repeat.set(2.2, 1);
  ledTex.colorSpace = THREE.SRGBColorSpace;

  let lastLedKey = '';
  const updateLedText = (msg: string, accentHex: string) => {
    const key = `${msg}|${accentHex}`;
    if (key === lastLedKey) return;
    lastLedKey = key;

    ledCtx.fillStyle = '#070A12';
    ledCtx.fillRect(0, 0, 1024, 64);
    ledCtx.fillStyle = `${accentHex}38`;
    ledCtx.fillRect(0, 0, 1024, 64);
    ledCtx.fillStyle = accentHex;
    ledCtx.fillRect(0, 0, 1024, 4);
    ledCtx.fillRect(0, 60, 1024, 4);

    ledCtx.fillStyle = '#F8FAFC';
    ledCtx.font = '800 28px "Barlow Condensed", system-ui, sans-serif';
    ledCtx.textAlign = 'center';
    ledCtx.textBaseline = 'middle';
    ledCtx.fillText(msg, 256, 33);
    ledCtx.fillText(msg, 768, 33);
    ledTex.needsUpdate = true;
  };
  updateLedText(`${homeTeam.abbr} vs ${awayTeam.abbr} · NBA 2K27 LIVE`, homeTeam.colors.primary);

  const ledMat = new THREE.MeshBasicMaterial({ map: ledTex });
  const farLed = new THREE.Mesh(new THREE.PlaneGeometry(28.5, 0.88), ledMat);
  farLed.position.set(0, 0.48, -8.52);
  group.add(farLed);

  const leftLed = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 0.8), ledMat);
  leftLed.rotation.y = Math.PI / 2;
  leftLed.position.set(-15.35, 0.45, 0);
  group.add(leftLed);

  const rightLed = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 0.8), ledMat);
  rightLed.rotation.y = -Math.PI / 2;
  rightLed.position.set(15.35, 0.45, 0);
  group.add(rightLed);

  // 4. 顶棚 4 道黄金时间柔和聚光体积光束（AdditiveBlending，零性能负担）
  const coneGeo = new THREE.ConeGeometry(5.6, 20, 18, 1, true);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffe8a3,
    transparent: true,
    opacity: 0.032,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamPositions: [number, number][] = [
    [-8.5, -2.5],
    [8.5, -2.5],
    [-4.2, 2.2],
    [4.2, 2.2],
  ];
  for (const [bx, bz] of beamPositions) {
    const beam = new THREE.Mesh(coneGeo, coneMat);
    beam.position.set(bx, 10.5, bz);
    group.add(beam);
  }

  // 5. 场边技术台 + 双方替补席长椅与坐席替补队员（为真实换人提供清晰空间来源！）
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x141926, roughness: 0.6, metalness: 0.25 });
  const scorersTable = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.78, 0.72), benchMat);
  scorersTable.position.set(0, 0.39, -8.15);
  group.add(scorersTable);

  const awayBenchMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(awayTeam.colors.primary), roughness: 0.55 });
  const homeBenchMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(homeTeam.colors.primary), roughness: 0.55 });
  const benchSeatsFallback = new THREE.Group();
  const awayBenchSeat = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.38, 0.56), benchMat);
  awayBenchSeat.position.set(-7.2, 0.19, -8.25);
  const homeBenchSeat = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.38, 0.56), benchMat);
  homeBenchSeat.position.set(7.2, 0.19, -8.25);
  benchSeatsFallback.add(awayBenchSeat, homeBenchSeat);
  group.add(benchSeatsFallback);

  // 双方各 5 名坐席替补球员轮廓（Sculta 加载后自动升级为 10 张折叠皮椅 + 10 具雕塑躯干 + 10 具头雕复用！）
  const benchTorsoGeo = new THREE.CylinderGeometry(0.16, 0.19, 0.56, 8);
  const benchHeadGeo = new THREE.SphereGeometry(0.13, 8, 8);
  const benchHeadMat = new THREE.MeshStandardMaterial({ color: 0xc8a382, roughness: 0.65 });
  const benchTorsoMeshes: THREE.Mesh[] = [];
  const benchHeadMeshes: THREE.Mesh[] = [];
  const benchChairAnchors: Array<{ x: number; z: number; teamHex: string }> = [];
  for (let b = 0; b < 5; b++) {
    const ax = -10.0 + b * 1.35;
    const at = new THREE.Mesh(benchTorsoGeo, awayBenchMat);
    at.position.set(ax, 0.68, -8.22);
    const ah = new THREE.Mesh(benchHeadGeo, benchHeadMat);
    ah.position.set(ax, 1.11, -8.22);
    group.add(at, ah);
    benchTorsoMeshes.push(at);
    benchHeadMeshes.push(ah);
    benchChairAnchors.push({ x: ax, z: -8.25, teamHex: awayTeam.colors.primary });

    const hx = 4.4 + b * 1.35;
    const ht = new THREE.Mesh(benchTorsoGeo, homeBenchMat);
    ht.position.set(hx, 0.68, -8.22);
    const hh = new THREE.Mesh(benchHeadGeo, benchHeadMat);
    hh.position.set(hx, 1.11, -8.22);
    group.add(ht, hh);
    benchTorsoMeshes.push(ht);
    benchHeadMeshes.push(hh);
    benchChairAnchors.push({ x: hx, z: -8.25, teamHex: homeTeam.colors.primary });
  }

  // 6. 球馆中央悬吊四面实时高清大屏（Jumbotron）
  const jumboCanvas = document.createElement('canvas');
  jumboCanvas.width = 512;
  jumboCanvas.height = 192;
  const jumboCtx = jumboCanvas.getContext('2d')!;
  const jumbotronTex = new THREE.CanvasTexture(jumboCanvas);
  jumbotronTex.colorSpace = THREE.SRGBColorSpace;
  let lastJumboKey = '';
  const updateJumbotron = (awayScore: number, homeScore: number, qLabel: string, clockStr: string) => {
    const k = `${awayScore}-${homeScore}-${qLabel}-${clockStr}`;
    if (k === lastJumboKey) return;
    lastJumboKey = k;
    jumboCtx.fillStyle = '#060911';
    jumboCtx.fillRect(0, 0, 512, 192);
    jumboCtx.fillStyle = awayTeam.colors.primary;
    jumboCtx.fillRect(0, 0, 170, 14);
    jumboCtx.fillStyle = homeTeam.colors.primary;
    jumboCtx.fillRect(342, 0, 170, 14);
    jumboCtx.strokeStyle = 'rgba(229,193,88,0.75)';
    jumboCtx.lineWidth = 4;
    jumboCtx.strokeRect(4, 4, 504, 184);

    jumboCtx.textAlign = 'center';
    jumboCtx.textBaseline = 'middle';
    jumboCtx.fillStyle = '#CBD5E1';
    jumboCtx.font = '800 30px "Barlow Condensed", system-ui, sans-serif';
    jumboCtx.fillText(awayTeam.abbr, 92, 54);
    jumboCtx.fillText(homeTeam.abbr, 420, 54);

    jumboCtx.fillStyle = '#F8FAFC';
    jumboCtx.font = '900 72px "Barlow Condensed", system-ui, sans-serif';
    jumboCtx.fillText(String(awayScore), 92, 126);
    jumboCtx.fillText(String(homeScore), 420, 126);

    jumboCtx.fillStyle = '#FACC15';
    jumboCtx.font = '800 32px "Barlow Condensed", system-ui, sans-serif';
    jumboCtx.fillText(qLabel, 256, 68);
    jumboCtx.fillStyle = '#E2E8F0';
    jumboCtx.font = '700 36px "Barlow Condensed", system-ui, sans-serif';
    jumboCtx.fillText(clockStr, 256, 122);
    jumbotronTex.needsUpdate = true;
  };
  updateJumbotron(0, 0, 'Q1', '12:00');

  const jumboGroup = new THREE.Group();
  jumboGroup.position.set(0, 9.6, -1.6);
  const jumboMat = new THREE.MeshBasicMaterial({ map: jumbotronTex });
  const jumboCapMat = new THREE.MeshStandardMaterial({ color: 0x0b0f19, metalness: 0.7, roughness: 0.35 });
  const jumboBox = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 2.1, 3.8),
    [jumboMat, jumboMat, jumboCapMat, jumboCapMat, jumboMat, jumboMat]
  );
  jumboGroup.add(jumboBox);
  group.add(jumboGroup);

  let wasExcited = false;
  const updateCrowd = (nowSec: number, energy: number, frameParity: number) => {
    // 仅在有势头/高光欢呼时以 ~30fps 节流更新观众席人浪；平稳期 0 矩阵上传！
    if (energy < 0.08) {
      if (wasExcited) {
        wasExcited = false;
        for (let i = 0; i < fanCount; i++) {
          dummy.position.set(baseX[i], baseY[i], baseZ[i]);
          dummy.updateMatrix();
          bodyInst.setMatrixAt(i, dummy.matrix);
          dummy.position.set(baseX[i], baseY[i] + 0.37, baseZ[i]);
          dummy.updateMatrix();
          headInst.setMatrixAt(i, dummy.matrix);
        }
        bodyInst.instanceMatrix.needsUpdate = true;
        headInst.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    if (frameParity % 2 !== 0) return;
    wasExcited = true;
    const amp = Math.min(0.36, 0.1 + energy * 0.26);
    for (let i = 0; i < fanCount; i++) {
      const hop = Math.abs(Math.sin(nowSec * 7.5 + basePhase[i])) * amp;
      dummy.position.set(baseX[i], baseY[i] + hop, baseZ[i]);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);
      dummy.position.set(baseX[i], baseY[i] + 0.37 + hop, baseZ[i]);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);
    }
    bodyInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    ledTex,
    jumbotronTex,
    scorersTableFallback: scorersTable,
    benchSeatsFallback,
    benchTorsoMeshes,
    benchTorsoFallbackGeo: benchTorsoGeo,
    benchHeadMeshes,
    benchHeadMat,
    benchChairAnchors,
    jumboGroup,
    jumboFallbackBox: jumboBox,
    jumboScreenMat: jumboMat,
    updateLedText,
    updateJumbotron,
    updateCrowd,
  };
}

/**
 * 同步在场 5 名真实球员身份至 5 个持久化球队实体：
 * 仍在场上的球员严格保留原实体坐标与速度（零瞬移/零换身），仅换人槽位平滑更新背号。
 */
function syncTeamEntities(
  entities: PersistentPlayer3D[],
  lineup: SimOnCourtPlayer[] | undefined,
  fallbackActorId: string,
  fallbackJersey: number,
  isOffense: boolean
) {
  if (!lineup || lineup.length === 0) {
    if (isOffense && !entities.some((e) => e.playerId === fallbackActorId)) {
      entities[0].playerId = fallbackActorId;
      entities[0].jersey = fallbackJersey;
      entities[0].root.visible = true;
    }
    return;
  }

  const desired = lineup.slice(0, 5);
  const desiredIds = new Set(desired.map((p) => p.id));
  const assignedIds = new Set<string>();

  // 1. 已在场上的球员保持原物理实体不变
  for (const ent of entities) {
    if (ent.playerId && desiredIds.has(ent.playerId)) {
      const info = desired.find((p) => p.id === ent.playerId)!;
      ent.jersey = info.jersey;
      ent.posLabel = info.pos;
      ent.englishName = info.englishName ?? '';
      ent.root.visible = true;
      assignedIds.add(ent.playerId);
    }
  }

  // 2. 新替补上场的球员填入空缺槽位；若极端阵容 <5 人，则隐藏多余槽位防止幽灵人残留
  const newcomers = desired.filter((p) => !assignedIds.has(p.id));
  let ni = 0;
  for (const ent of entities) {
    if (ent.playerId && assignedIds.has(ent.playerId)) continue;
    const nextP = newcomers[ni++];
    if (nextP) {
      ent.playerId = nextP.id;
      ent.jersey = nextP.jersey;
      ent.posLabel = nextP.pos;
      ent.englishName = nextP.englishName ?? '';
      ent.root.visible = true;
    } else {
      ent.playerId = '';
      ent.englishName = '';
      ent.root.visible = false;
    }
  }
}

/**
 * NBA 2KOL2 / NBA 2K27 级连续 3D 赛场演播引擎
 * - 10 名持久化球队实体（5 主队 + 5 客队），永不换色/永不瞬移，严格继承上一回合位置与速度
 * - Craig Reynolds 连续 Steering 转向避障物理 + 5 阶段因果回合状态机（发球/长传反击/二次进攻/高位挡拆/投篮弹道/抢板衔接）
 * - 物理命中同步回调（onPlayImpact）+ 无缝下一回合衔接（onPossessionComplete）
 */
export const SimCastCourt3D: React.FC<SimCastCourt3DProps> = ({
  event,
  homeTeam,
  awayTeam,
  playing,
  timeScale,
  awayGrade,
  homeGrade,
  replayMode = false,
  replayNonce = 0,
  onExitReplay,
  cameraCycleSignal = 0,
  onPlayImpact,
  onFoulWhistle,
  onFreeThrowShot,
  onAnkleBreak,
  isRevealed = true,
  onPossessionComplete,
  onShotClockTick,
  onAuditSample,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [cameraMode, setCameraMode] = useState<SimCameraMode>('broadcast');
  const [webglFailed, setWebglFailed] = useState(false);
  const [slowMoBadge, setSlowMoBadge] = useState(false);
  const [callout, setCallout] = useState<BroadcastCallout | null>(null);
  const [liveBeatLabel, setLiveBeatLabel] = useState<string | null>(null);

  // 响应外部快捷键（C）循环切换机位
  const prevCycleSigRef = useRef(cameraCycleSignal);
  useEffect(() => {
    if (cameraCycleSignal !== prevCycleSigRef.current) {
      prevCycleSigRef.current = cameraCycleSignal;
      const order: SimCameraMode[] = ['broadcast', 'director', '2k-cam', 'tactical'];
      setCameraMode((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }
  }, [cameraCycleSignal]);

  const eventRef = useRef(event);
  const playingRef = useRef(playing);
  const timeScaleRef = useRef(timeScale);
  const camModeRef = useRef<SimCameraMode>(cameraMode);
  const replayModeRef = useRef(replayMode);
  const replayNonceRef = useRef(replayNonce);
  const onImpactRef = useRef(onPlayImpact);
  const onFoulWhistleRef = useRef(onFoulWhistle);
  const onFreeThrowShotRef = useRef(onFreeThrowShot);
  const onAnkleBreakRef = useRef(onAnkleBreak);
  const onCompleteRef = useRef(onPossessionComplete);
  const onShotClockRef = useRef(onShotClockTick);
  const onAuditSampleRef = useRef(onAuditSample);

  eventRef.current = event;
  playingRef.current = playing;
  timeScaleRef.current = timeScale;
  camModeRef.current = cameraMode;
  replayModeRef.current = replayMode;
  replayNonceRef.current = replayNonce;
  onImpactRef.current = onPlayImpact;
  onFoulWhistleRef.current = onFoulWhistle;
  onFreeThrowShotRef.current = onFreeThrowShot;
  onAnkleBreakRef.current = onAnkleBreak;
  onCompleteRef.current = onPossessionComplete;
  onShotClockRef.current = onShotClockTick;
  onAuditSampleRef.current = onAuditSample;

  const fallbackImpactEventRef = useRef<SimPossessionEvent | null>(null);
  const fallbackProgressRef = useRef<{ ev: SimPossessionEvent | null; nonce: number; ratio: number }>({
    ev: null,
    nonce: -1,
    ratio: 0,
  });

  // WebGL 降级模式下依然保持节拍回调推进（支持即时回放重播、防切倍速双触发 onPlayImpact，并同步 24s/14s 进攻时钟）
  useEffect(() => {
    if (!webglFailed) return;
    setSlowMoBadge(false);
    const isFreshTrigger =
      fallbackProgressRef.current.ev !== event || fallbackProgressRef.current.nonce !== replayNonce;
    if (isFreshTrigger) {
      fallbackProgressRef.current = { ev: event, nonce: replayNonce, ratio: 0 };
      if (replayMode) fallbackImpactEventRef.current = null;
      onShotClockRef.current?.(event.shotClockStart ?? 24);
    }
    if (!playing) return;

    const baseMs = getBasePossessionDuration(event) * 1000;
    const scaledMs = Math.max(140, baseMs / Math.max(0.5, timeScale));
    const startRatio = fallbackProgressRef.current.ratio;
    const startedAt = performance.now();

    let impactTimer: number | null = null;
    if ((replayMode || fallbackImpactEventRef.current !== event) && startRatio < 0.8) {
      impactTimer = window.setTimeout(() => {
        fallbackImpactEventRef.current = event;
        onShotClockRef.current?.(event.shotClockRemaining ?? 6);
        onImpactRef.current?.(event.index);
      }, Math.max(10, Math.round(scaledMs * (0.8 - startRatio))));
    }

    const completeTimer = window.setTimeout(() => {
      if (replayMode || fallbackImpactEventRef.current !== event) {
        fallbackImpactEventRef.current = event;
        onShotClockRef.current?.(event.shotClockRemaining ?? 6);
        onImpactRef.current?.(event.index);
      }
      fallbackProgressRef.current = { ev: event, nonce: replayNonce, ratio: 1 };
      onCompleteRef.current?.(event.index);
    }, Math.max(20, Math.round(scaledMs * (1 - startRatio))));

    return () => {
      const elapsedRatio = (performance.now() - startedAt) / scaledMs;
      fallbackProgressRef.current = {
        ev: event,
        nonce: replayNonce,
        ratio: Math.min(0.99, startRatio + Math.max(0, elapsedRatio)),
      };
      if (impactTimer !== null) window.clearTimeout(impactTimer);
      window.clearTimeout(completeTimer);
    };
  }, [webglFailed, playing, event, timeScale, replayMode, replayNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const w = container.clientWidth || 640;
    const h = container.clientHeight || 360;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(w, h, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    let disposed = false;
    let rafId = 0;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (!disposed) {
        disposed = true;
        cancelAnimationFrame(rafId);
        rafId = 0;
        setWebglFailed(true);
      }
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070a12);
    scene.fog = new THREE.FogExp2(0x070a12, 0.0155);

    const camera = new THREE.PerspectiveCamera(42, w / Math.max(1, h), 0.1, 120);
    camera.position.set(0, 14.2, 19.2);
    const camLookTarget = new THREE.Vector3(0, 1.2, 0);
    const camDesiredPos = new THREE.Vector3(0, 14.2, 19.2);
    const camDesiredLook = new THREE.Vector3(0, 1.2, 0);

    // NBA 2K27 广播级三点灯光系统（顶棚暖金主光 + 冷蓝轮廓逆光 + 主客队侧缘氛围点光，凸显 Sculta 金属/肌肉倒角立体感）
    scene.add(new THREE.HemisphereLight(0xe2ecff, 0x0b1020, 0.72));
    const mainSpot = new THREE.DirectionalLight(0xfff4d6, 1.62);
    mainSpot.position.set(2, 23, 12);
    scene.add(mainSpot);

    const rimBackLight = new THREE.DirectionalLight(0x93c5fd, 0.76);
    rimBackLight.position.set(-4, 15, -18);
    scene.add(rimBackLight);

    const rimLightL = new THREE.PointLight(new THREE.Color(awayTeam.colors.primary), 20, 28, 1.45);
    rimLightL.position.set(-12, 8.5, -4);
    scene.add(rimLightL);

    const rimLightR = new THREE.PointLight(new THREE.Color(homeTeam.colors.primary), 20, 28, 1.45);
    rimLightR.position.set(12, 8.5, -4);
    scene.add(rimLightR);

    const { texture: courtTex, cancel: cancelCourtLogo } = createCourtCanvasTexture(
      homeTeam,
      awayTeam,
      () => disposed
    );
    const courtRoughTex = createCourtRoughnessTexture();
    const courtMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT_LENGTH + 2.6, COURT_WIDTH + 2.2),
      new THREE.MeshStandardMaterial({
        map: courtTex,
        roughnessMap: courtRoughTex,
        roughness: 0.36,
        metalness: 0.14,
      })
    );
    courtMesh.rotation.x = -Math.PI / 2;
    scene.add(courtMesh);

    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(64, 42),
      new THREE.MeshBasicMaterial({ color: 0x05070d })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.04;
    scene.add(apron);

    const leftHoop = buildHoopAssembly(-1);
    const rightHoop = buildHoopAssembly(1);
    scene.add(leftHoop.group, rightHoop.group);

    // NBA 2K27 球馆看台、动态观众席、滚动 LED 灯带与顶棚聚光光束
    const stadium = buildStadiumAtmosphere(homeTeam, awayTeam);
    scene.add(stadium.group);

    // 10 名持久化球队实体（共享 17 关节骨骼几何体，5 主队 + 5 客队永不换色瞬移！）
    const sharedRigGeos = createSharedRigGeometries();
    const homeEntities = Array.from({ length: 5 }, (_, idx) =>
      createPersistentPlayer(sharedRigGeos, 'home', idx, homeTeam.colors.primary, homeTeam.colors.secondary)
    );
    const awayEntities = Array.from({ length: 5 }, (_, idx) =>
      createPersistentPlayer(sharedRigGeos, 'away', idx, awayTeam.colors.primary, awayTeam.colors.secondary)
    );
    const allEntities: PersistentPlayer3D[] = [...homeEntities, ...awayEntities];
    allEntities.forEach((ent) => scene.add(ent.root));

    // 场边 3D 主裁判（零新增 GLB：100% 复用共享骨骼与 Sculta 躯干/头雕/球鞋，巡边吹哨与三分举手示意！）
    const refShirtTex = createRefereeShirtTexture();
    const refRoot = new THREE.Group();
    const refBodyGroup = new THREE.Group();
    refRoot.add(refBodyGroup);
    const refRig = buildArticulatedRig(
      sharedRigGeos,
      'away',
      99,
      new THREE.Color('#1e293b'),
      new THREE.Color('#0f172a'),
      0xdcb995
    );
    refRig.headbandMesh.visible = false;
    refRig.torsoMat.map = refShirtTex;
    refRig.torsoMat.emissiveIntensity = 0.04;
    refRig.torsoMat.needsUpdate = true;
    refBodyGroup.add(refRig.pelvisPivot);
    refBodyGroup.scale.setScalar(0.95);
    refRoot.position.set(0, 0, -7.82);
    scene.add(refRoot);
    const refSpring = createRigSpringState();
    const refTargetPose = createZeroPose();
    const refCurPose = createZeroPose();
    let refX = 0;
    let refVx = 0;
    let refFacingYaw = 0;
    let refStridePhase = 0;

    // 地板动态焦点聚光光斑（柔和追踪持球核心 / 2K27 Takeover 烈焰球星，零每帧 GC）
    const spotlightTex = createSpotlightPoolTexture();
    const spotlightMat = new THREE.MeshBasicMaterial({
      map: spotlightTex,
      color: 0xfde68a,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const spotlightPool = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), spotlightMat);
    spotlightPool.rotation.x = -Math.PI / 2;
    spotlightPool.position.set(0, 0.025, 0);
    scene.add(spotlightPool);

    // 异步无感热替换 8 套 Sculta 分模块水密 GLB 资产（单次加载、全场几何体零拷贝复用：球鞋 20x、躯干 20x、头雕 20x、座椅 10x、摄像机 4x、篮架 2x、技术台 1x、大屏 1x）
    void loadScultaAssets().then((pack) => {
      if (disposed || !pack) return;

      // 1. 液压防撞篮架 2x 镜像复用（左右半场共用 1 份 GPU 几何缓冲！）
      leftHoop.stanchionFallbackGroup.visible = false;
      rightHoop.stanchionFallbackGroup.visible = false;
      leftHoop.group.add(instantiateHoopStanchion(pack, -1, HOOP_X));
      rightHoop.group.add(instantiateHoopStanchion(pack, 1, HOOP_X));

      // 2. 场上 10 名球员：雕塑 V 型倒三角肌肉躯干 + 雕琢头雕 + 20 只高帮篮球鞋复用！
      const homePrimaryCol = new THREE.Color(homeTeam.colors.primary);
      const homeSecondaryCol = new THREE.Color(homeTeam.colors.secondary);
      const awayPrimaryCol = new THREE.Color(awayTeam.colors.primary);
      const awaySecondaryCol = new THREE.Color(awayTeam.colors.secondary);
      for (const ent of allEntities) {
        ent.rig.torsoMesh.geometry = pack.torsoGeometry;
        ent.rig.torsoMesh.position.set(0, 0, 0);
        ent.rig.torsoMesh.rotation.set(0, Math.PI, 0);

        ent.rig.headSlot.children.forEach((c) => {
          c.visible = false;
        });
        ent.rig.headSlot.add(instantiateHead(pack, ent.rig.skinMat));
        ent.rig.headbandMesh.scale.set(0.92, 0.92, 1);

        const upperCol = ent.teamSide === 'home' ? homeSecondaryCol : awayPrimaryCol;
        const accentCol = ent.teamSide === 'home' ? homePrimaryCol : awaySecondaryCol;
        ent.rig.leftShoeSlot.children.forEach((c) => {
          c.visible = false;
        });
        ent.rig.rightShoeSlot.children.forEach((c) => {
          c.visible = false;
        });
        ent.rig.leftShoeSlot.add(instantiateSneaker(pack, upperCol, accentCol));
        ent.rig.rightShoeSlot.add(instantiateSneaker(pack, upperCol, accentCol));

        const shortsCol = (ent.teamSide === 'home' ? homePrimaryCol : awayPrimaryCol)
          .clone()
          .multiplyScalar(0.62);
        const shortsTrim = ent.teamSide === 'home' ? homeSecondaryCol : awaySecondaryCol;
        const sculptedShorts = instantiateShorts(pack, shortsCol, shortsTrim);
        if (sculptedShorts) {
          ent.rig.shortsSlot.children.forEach((c) => {
            c.visible = false;
          });
          ent.rig.shortsSlot.add(sculptedShorts);
        }
      }

      // 2b. 场边主裁判同步热替换共享 Sculta 躯干(21x)、头雕(21x)与黑金裁判鞋(22x)！
      refRig.torsoMesh.geometry = pack.torsoGeometry;
      refRig.torsoMesh.position.set(0, 0, 0);
      refRig.torsoMesh.rotation.set(0, Math.PI, 0);
      refRig.headSlot.children.forEach((c) => {
        c.visible = false;
      });
      refRig.headSlot.add(instantiateHead(pack, refRig.skinMat));
      const refShoeDark = new THREE.Color('#0f172a');
      const refShoeTrim = new THREE.Color('#334155');
      refRig.leftShoeSlot.children.forEach((c) => {
        c.visible = false;
      });
      refRig.rightShoeSlot.children.forEach((c) => {
        c.visible = false;
      });
      refRig.leftShoeSlot.add(instantiateSneaker(pack, refShoeDark, refShoeTrim));
      refRig.rightShoeSlot.add(instantiateSneaker(pack, refShoeDark, refShoeTrim));

      // 3. 场边 10 张折叠皮椅 + 10 名坐席替补雕塑躯干与头雕复用（20x 躯干 + 20x 头雕 + 10x 座椅！）
      stadium.benchSeatsFallback.visible = false;
      for (const anchor of stadium.benchChairAnchors) {
        const chair = instantiateBenchChair(pack, anchor.teamHex);
        chair.position.set(anchor.x, 0, anchor.z);
        chair.rotation.y = Math.PI; // 靠背在后(-Z)，坐垫朝球场(+Z)
        stadium.group.add(chair);
      }
      for (const bTorso of stadium.benchTorsoMeshes) {
        bTorso.geometry = pack.torsoGeometry;
        bTorso.position.y = 0.48;
        bTorso.rotation.y = Math.PI;
        bTorso.scale.set(0.74, 0.84, 0.74);
      }
      for (const bHead of stadium.benchHeadMeshes) {
        bHead.visible = false;
        const sculptedHead = instantiateHead(pack, stadium.benchHeadMat);
        sculptedHead.position.set(bHead.position.x, 0.99, bHead.position.z);
        sculptedHead.scale.set(0.84, 0.78, 0.82);
        stadium.group.add(sculptedHead);
      }

      // 4. 场边技术台（含 3 台实例化转播监视器）+ 四角底线 4x 电影转播机位复用！
      stadium.scorersTableFallback.visible = false;
      const scorersDesk = instantiateScorersTable(pack, homeTeam.colors.secondary);
      scorersDesk.position.set(0, 0, -8.18);
      scorersDesk.rotation.y = Math.PI; // 金色 LED 面板朝球场(+Z)，3 台监视器面朝技术台后方裁判席
      stadium.group.add(scorersDesk);

      const camCorners: Array<{ x: number; z: number; aimX: number; aimZ: number }> = [
        { x: -14.85, z: -5.85, aimX: -7.5, aimZ: 0 },
        { x: 14.85, z: -5.85, aimX: 7.5, aimZ: 0 },
        { x: -14.85, z: 5.85, aimX: -7.5, aimZ: 0 },
        { x: 14.85, z: 5.85, aimX: 7.5, aimZ: 0 },
      ];
      for (const cc of camCorners) {
        const camRig = instantiateCameraRig(pack);
        camRig.position.set(cc.x, 0, cc.z);
        // Sculta +Y 镜头 -> glTF -Z，旋转 atan2(-dx, -dz) 让电影长焦镜头精准瞄向半场篮筐区域！
        camRig.rotation.y = Math.atan2(-(cc.aimX - cc.x), -(cc.aimZ - cc.z));
        stadium.group.add(camRig);
      }

      // 5. 球馆中央悬吊八角金边 Jumbotron 框架 + 四面实时记分屏无缝贴合！
      stadium.jumboFallbackBox.visible = false;
      stadium.jumboGroup.add(instantiateJumbotronFrame(pack));
      const screenGeo = new THREE.PlaneGeometry(4.55, 1.88);
      const screenFaces: Array<{ pos: [number, number, number]; ry: number }> = [
        { pos: [0, 0, 2.57], ry: 0 },
        { pos: [0, 0, -2.57], ry: Math.PI },
        { pos: [2.57, 0, 0], ry: Math.PI / 2 },
        { pos: [-2.57, 0, 0], ry: -Math.PI / 2 },
      ];
      for (const sf of screenFaces) {
        const panel = new THREE.Mesh(screenGeo, stadium.jumboScreenMat);
        panel.position.set(sf.pos[0], sf.pos[1], sf.pos[2]);
        panel.rotation.y = sf.ry;
        stadium.jumboGroup.add(panel);
      }
    });

    // 3D 篮球 + 阴影
    const ballTex = createBasketballTexture();
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 20, 20),
      new THREE.MeshStandardMaterial({
        map: ballTex,
        roughness: 0.42,
        metalness: 0.08,
        emissive: 0x451a03,
        emissiveIntensity: 0.25,
      })
    );
    scene.add(ballMesh);

    const ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.28, 16),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    ballShadow.rotation.x = -Math.PI / 2;
    ballShadow.position.y = 0.03;
    scene.add(ballShadow);

    // 投篮发光弧线
    const ARC_POINTS = 28;
    const arcPositions = new Float32Array(ARC_POINTS * 3);
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
    const arcMat = new THREE.LineBasicMaterial({
      color: 0x3fd085,
      transparent: true,
      opacity: 0,
    });
    const arcLine = new THREE.Line(arcGeo, arcMat);
    scene.add(arcLine);

    // 地面冲击波与粒子特效
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xf5c842,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shockRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.72, 36), shockMat);
    shockRing.rotation.x = -Math.PI / 2;
    shockRing.position.y = 0.064;
    scene.add(shockRing);

    // 2K PlayVision 战术掩护环 / 犯规警示脉冲环 / 篮板落点争抢环
    const screenRingMat = new THREE.MeshBasicMaterial({
      color: 0xe5c158,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const screenRing = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.76, 28), screenRingMat);
    screenRing.rotation.x = -Math.PI / 2;
    screenRing.position.y = 0.055;
    scene.add(screenRing);

    // 2K PlayVision 3D 地板虚线战术传导/切入引导线（预分配 2 顶点 + 预分配 lineDistance 缓冲，真正零每帧 GC！）
    const playLinePos = new Float32Array(6);
    const playLineDist = new Float32Array(2);
    const playLineDistAttr = new THREE.BufferAttribute(playLineDist, 1);
    const playLineGeo = new THREE.BufferGeometry();
    playLineGeo.setAttribute('position', new THREE.BufferAttribute(playLinePos, 3));
    playLineGeo.setAttribute('lineDistance', playLineDistAttr);
    const playLineMat = new THREE.LineDashedMaterial({
      color: 0xfacc15,
      dashSize: 0.48,
      gapSize: 0.28,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const playLine = new THREE.Line(playLineGeo, playLineMat);
    scene.add(playLine);

    const foulRingMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const foulRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.92, 32), foulRingMat);
    foulRing.rotation.x = -Math.PI / 2;
    foulRing.position.y = 0.065;
    scene.add(foulRing);

    const reboundRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const reboundRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.86, 32), reboundRingMat);
    reboundRing.rotation.x = -Math.PI / 2;
    reboundRing.position.y = 0.062;
    scene.add(reboundRing);

    // 盖帽瞬间 3D 凌厉扇飞气浪月牙特效（Block Air-Slash Crescent）
    const blockSlashMat = new THREE.MeshBasicMaterial({
      color: 0xfca5a5,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const blockSlashMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.96, 24, 1, 0, Math.PI * 1.15),
      blockSlashMat
    );
    scene.add(blockSlashMesh);
    let blockSlashLife = 0;

    const SPARK_COUNT = 28;
    const sparkPos = new Float32Array(SPARK_COUNT * 3);
    const sparkVel: THREE.Vector3[] = Array.from({ length: SPARK_COUNT }, () => new THREE.Vector3());
    let sparkLife = 0;
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xfde047,
      size: 0.2,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    scene.add(sparkPoints);

    const triggerSparkBurst = (origin: THREE.Vector3, colorHex: number, power = 1) => {
      sparkMat.color.setHex(colorHex);
      sparkLife = 1.0;
      for (let i = 0; i < SPARK_COUNT; i++) {
        sparkPos[i * 3] = origin.x;
        sparkPos[i * 3 + 1] = origin.y;
        sparkPos[i * 3 + 2] = origin.z;
        const angle = (i / SPARK_COUNT) * Math.PI * 2 + (i % 3) * 0.2;
        const speed = (2.1 + ((i * 19) % 10) * 0.34) * power;
        sparkVel[i].set(
          Math.cos(angle) * speed,
          (2.3 + ((i * 13) % 7) * 0.42) * power,
          Math.sin(angle) * speed
        );
      }
      sparkGeo.attributes.position.needsUpdate = true;
    };

    const labelTexCache = new Map<string, THREE.CanvasTexture>();
    const getCachedLabelTex = (label: string, accentHex: string, active: boolean) => {
      const key = `${label}|${accentHex}|${active ? 1 : 0}`;
      let tex = labelTexCache.get(key);
      if (!tex) {
        tex = createNumberSpriteTexture(label, accentHex, active);
        labelTexCache.set(key, tex);
      }
      return tex;
    };

    const jerseyTexCache = new Map<string, THREE.CanvasTexture>();
    const getCachedJerseyTex = (primaryHex: string, secondaryHex: string, jersey: number) => {
      const key = `${primaryHex}|${secondaryHex}|${jersey}`;
      let tex = jerseyTexCache.get(key);
      if (!tex) {
        tex = createJerseyTorsoTexture(primaryHex, secondaryHex, jersey);
        jerseyTexCache.set(key, tex);
      }
      return tex;
    };

    // ===================== 连续物理回合计划数据结构 =====================
    interface ResolvedTacticalBeat {
      type: SimTacticalBeatType;
      fromEnt: PersistentPlayer3D;
      toEnt: PersistentPlayer3D;
      helperEnt: PersistentPlayer3D | null;
      fromPos: THREE.Vector3;
      toPos: THREE.Vector3;
      label: string;
    }

    interface PossessionPlan {
      ev: SimPossessionEvent;
      offenseIsHome: boolean;
      offSign: 1 | -1;
      playCall: SimPlayCall;
      defenseScheme: DefenseScheme;
      resolvedBeats: ResolvedTacticalBeat[];
      durationSec: number;
      isSecondChance: boolean;
      isFastBreak: boolean;
      isFreeThrow: boolean;
      isMake: boolean;
      isShotPlay: boolean;
      isDunk: boolean;
      isLayup: boolean;
      isRimFinish: boolean;
      isRimMiss: boolean;
      isMidBlock: boolean;
      isBlock: boolean;
      isSteal: boolean;
      isTurnover: boolean;
      isInjury: boolean;

      // 每回合确定性招牌动作变体（结合球星签名包，零帧间随机抖动）
      dunkAction: 'dunk-tomahawk' | 'dunk-twohand' | 'dunk-windmill';
      layupAction: 'layup-scoop' | 'layup-eurostep' | 'layup-reverse';
      dribbleAction: 'dribble-crossover' | 'dribble-between-legs' | 'dribble-hesi' | 'dribble-spin';
      shotAction: 'shoot-jumper' | 'shoot-stepback' | 'shoot-fadeaway' | 'shoot-floater' | 'shoot-hook';
      hasAnkleBreaker: boolean;

      // 关键角色实体引用（始终指向持久化的 home/away 实体）
      inbounder: PersistentPlayer3D;
      handler: PersistentPlayer3D;
      actor: PersistentPlayer3D;
      screener: PersistentPlayer3D;
      primaryDef: PersistentPlayer3D;
      screenerDef: PersistentPlayer3D;
      rimProtector: PersistentPlayer3D;
      rebounder: PersistentPlayer3D;

      // 关键空间锚点
      hoopPos: THREE.Vector3;
      prevBallStartPos: THREE.Vector3;
      inboundSpot: THREE.Vector3;
      handlerReceiveSpot: THREE.Vector3;
      handlerTopSpot: THREE.Vector3;
      screenSpot: THREE.Vector3;
      actorSetSpot: THREE.Vector3;
      actorGatherSpot: THREE.Vector3;
      actorFinishSpot: THREE.Vector3;
      reboundLandPos: THREE.Vector3;
      shotReleasePos: THREE.Vector3;
      shotReleaseCaptured: boolean;
      releaseAuditEmitted: boolean;

      // 其余攻防站位目标
      offHalfCourtSpots: THREE.Vector3[];
      defHalfCourtSpots: THREE.Vector3[];
    }

    const persistentBallPos = new THREE.Vector3(0, 1.2, 0);
    let currentPlan: PossessionPlan | null = null;
    let lastEventObj: SimPossessionEvent | null = null;
    let lastReplayNonce = replayNonceRef.current;
    let phaseElapsedSec = 0;
    let impactFired = false;
    let completeFired = false;
    let foulWhistleFired = false;
    let ft1Fired = false;
    let reboundBannerFired = false;
    let ankleBreakFired = false;
    let leftNetSwish = 0;
    let rightNetSwish = 0;
    let leftRimFlex = 0;
    let rightRimFlex = 0;
    let shakePower = 0;

    // 预分配每帧零 GC 复用的临时向量
    const scratchDesired = new THREE.Vector3();
    const scratchSteer = new THREE.Vector3();
    const scratchSep = new THREE.Vector3();
    const scratchDiff = new THREE.Vector3();
    const scratchCtrl = new THREE.Vector3();
    const scratchArcTmp = new THREE.Vector3();
    const scratchPassFrom = new THREE.Vector3();
    const scratchPassTo = new THREE.Vector3();
    const scratchStealOrigin = new THREE.Vector3();
    const scratchBlkOrigin = new THREE.Vector3();
    const scratchHandR = new THREE.Vector3();
    const scratchHandL = new THREE.Vector3();
    const scratchHandMid = new THREE.Vector3();

    const findEntityById = (
      pool: PersistentPlayer3D[],
      id: string | undefined,
      fallbackIdx: number
    ): PersistentPlayer3D => {
      if (id) {
        const hit = pool.find((e) => e.playerId === id);
        if (hit) return hit;
      }
      return pool[Math.max(0, Math.min(pool.length - 1, fallbackIdx))];
    };

    const buildPossessionPlan = (ev: SimPossessionEvent, hardSnapPositions: boolean): PossessionPlan => {
      const offenseIsHome = ev.offenseTeamId === homeTeam.id;
      const offSign: 1 | -1 = offenseIsHome ? 1 : -1;

      syncTeamEntities(homeEntities, ev.homeOnCourt, ev.actorId, ev.actorJersey, offenseIsHome);
      syncTeamEntities(awayEntities, ev.awayOnCourt, ev.actorId, ev.actorJersey, !offenseIsHome);

      const offPool = offenseIsHome ? homeEntities : awayEntities;
      const defPool = offenseIsHome ? awayEntities : homeEntities;

      const actor = findEntityById(offPool, ev.actorId, 0);
      const handler = findEntityById(offPool, ev.assistPlayerId ?? ev.ballHandlerId, 0);
      const screener =
        offPool.find(
          (e) => e.playerId === ev.screenerId && e !== actor && e !== handler
        ) ??
        offPool.find((e) => e !== actor && e !== handler && (e.posLabel === 'C' || e.posLabel === 'PF')) ??
        offPool.find((e) => e !== actor && e !== handler) ??
        offPool[4];

      // 发球/长传触发人：若上回合抢板/生断/盖帽者在换人窗口下场，则回退至离球最近的非控球手，绝不瞬移球！
      const triggerHit = ev.transitionTriggerPlayerId
        ? offPool.find((e) => e.playerId === ev.transitionTriggerPlayerId)
        : undefined;
      const nearestNonHandler = offPool
        .filter((e) => e !== handler && e.root.visible)
        .sort(
          (a, b) =>
            a.pos.distanceToSquared(persistentBallPos) - b.pos.distanceToSquared(persistentBallPos)
        )[0];
      const inbounder =
        triggerHit ??
        (ev.transitionTriggerPlayerId
          ? (nearestNonHandler ?? offPool[4])
          : (offPool.find((e) => e !== handler && (e.posLabel === 'C' || e.posLabel === 'PF')) ??
            nearestNonHandler ??
            offPool[4]));

      const primaryDef = findEntityById(defPool, ev.defenderId, 0);
      const rimProtector =
        (ev.blockPlayerId ? defPool.find((e) => e.playerId === ev.blockPlayerId) : undefined) ??
        defPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ??
        defPool[4];
      const screenerDef =
        defPool.find((e) => e !== primaryDef && (e === rimProtector || e.posLabel === 'C' || e.posLabel === 'PF')) ??
        defPool.find((e) => e !== primaryDef) ??
        rimProtector;
      const defenseScheme: DefenseScheme = ev.defenseScheme ?? 'drop-coverage';

      const rebounder =
        ev.reboundPlayerId
          ? (allEntities.find((e) => e.playerId === ev.reboundPlayerId) ?? rimProtector)
          : rimProtector;

      const playCall: SimPlayCall =
        ev.playCall ??
        (ev.type === 'free-throws'
          ? 'free-throws'
          : ev.transitionType === 'after-oreb'
            ? 'second-chance'
            : ev.transitionType === 'after-steal'
              ? 'fast-break'
              : 'horns-set');

      const isSecondChance = playCall === 'second-chance' || ev.transitionType === 'after-oreb';
      const isFastBreak = playCall === 'fast-break' || ev.transitionType === 'after-steal';
      const isFreeThrow = playCall === 'free-throws' || ev.type === 'free-throws';
      const isDunk = ev.type === 'dunk';
      const isLayup = ev.type === 'layup-make';
      const isBlock = ev.type === 'block';
      const isSteal = ev.type === 'steal';
      const isTurnover = ev.type === 'turnover';
      const isInjury = ev.type === 'injury';
      const isRimMiss = ev.type === 'two-miss' && Boolean(ev.isRimAttempt);
      const isRimBlock = isBlock && (ev.isRimAttempt ?? ev.shotStyle !== 'pullup');
      const isMidBlock = isBlock && !isRimBlock;
      const isRimFinish = isDunk || isLayup || isRimMiss || isRimBlock;
      const isMake = ev.points > 0 && !isSteal && !isTurnover;
      const isShotPlay =
        ev.type === 'three-make' ||
        ev.type === 'three-miss' ||
        ev.type === 'mid-make' ||
        (ev.type === 'two-miss' && !isRimMiss) ||
        ev.type === 'free-throws';

      const hoopPos = new THREE.Vector3(offSign * HOOP_X, HOOP_Y, 0);
      const wx = toWorldX(ev.courtX);
      const wz = toWorldZ(ev.courtY);

      const simStartX = ev.startCourtX !== undefined ? toWorldX(ev.startCourtX) : undefined;
      const simStartZ = ev.startCourtY !== undefined ? toWorldZ(ev.startCourtY) : undefined;
      const simOutletX = ev.outletCourtX !== undefined ? toWorldX(ev.outletCourtX) : undefined;
      const simOutletZ = ev.outletCourtY !== undefined ? toWorldZ(ev.outletCourtY) : undefined;
      const simEndX = ev.endCourtX !== undefined ? toWorldX(ev.endCourtX) : undefined;
      const simEndZ = ev.endCourtY !== undefined ? toWorldZ(ev.endCourtY) : undefined;

      // 1. 先确定权威发球/抢断/抢板起点与严格前向推进的接应点（彻底杜绝前场抢断/前场板往后场回传！）
      const defBaselineX = -offSign * 13.4;
      const inboundSpot =
        ev.transitionType === 'after-make'
          ? new THREE.Vector3(defBaselineX, 0, simStartZ ?? (persistentBallPos.z >= 0 ? 1.1 : -1.1))
          : ev.transitionType === 'after-dreb' ||
              ev.transitionType === 'after-block' ||
              ev.transitionType === 'after-steal' ||
              isSecondChance
            ? hardSnapPositions && simStartX !== undefined && simStartZ !== undefined
              ? new THREE.Vector3(simStartX, 0, simStartZ)
              : inbounder.pos.clone()
            : new THREE.Vector3(simStartX ?? -offSign * 1.5, 0, simStartZ ?? -6.5);

      const clampForwardX = (minProg: number, maxProg: number, candidateX: number): number => {
        const prog = offSign * candidateX;
        return offSign * Math.max(minProg, Math.min(maxProg, prog));
      };

      let handlerReceiveSpot: THREE.Vector3;
      if (inbounder === handler) {
        // 抢断者一条龙推进 / 前场板补篮强起：零回传，直接原地向前加速！
        handlerReceiveSpot = inboundSpot.clone();
      } else if (isSecondChance) {
        // 前场进攻篮板分球：严格留在进攻前场（offSign * x >= 2.2），绝不越过中线回传后场违例！
        const targetX = simOutletX ?? offSign * 6.2;
        handlerReceiveSpot = new THREE.Vector3(
          clampForwardX(2.2, HOOP_X - 1.6, targetX),
          0,
          clampCourtZ(simOutletZ ?? (wz >= 0 ? -2.6 : 2.6))
        );
      } else if (ev.transitionType === 'after-make') {
        handlerReceiveSpot = new THREE.Vector3(
          simOutletX ?? -offSign * 9.8,
          0,
          clampCourtZ(simOutletZ ?? (inboundSpot.z > 0 ? -1.4 : 1.4))
        );
      } else {
        // 生断快攻 / 防守板 / 盖帽出球：几何硬约束接球点必须严格比传球人更靠近进攻篮筐（永不前场往后场传！）
        const inboundProg = offSign * inboundSpot.x;
        const minAheadProg = Math.min(HOOP_X - 2.0, inboundProg + 2.0);
        const fallbackX = isFastBreak ? inboundSpot.x + offSign * 4.5 : -offSign * 5.2;
        handlerReceiveSpot = new THREE.Vector3(
          clampForwardX(minAheadProg, HOOP_X - 1.6, simOutletX ?? fallbackX),
          0,
          clampCourtZ(simOutletZ ?? (wz >= 0 ? -2.4 : 2.4))
        );
      }

      const actorFinishSpot = isFreeThrow
        ? new THREE.Vector3(offSign * FT_LINE_X, 0, 0)
        : isRimFinish
          ? (() => {
              // 严格尊重模拟引擎产出的篮下终点坐标，仅当距篮筐 > 1.85m 时向篮下合理冲撞区收敛
              const d = distanceToHoopMeters(wx, wz, offenseIsHome);
              if (d <= 1.85) {
                return new THREE.Vector3(clampCourtX(wx), 0, clampCourtZ(wz));
              }
              return new THREE.Vector3(
                offSign * (HOOP_X - 1.08),
                0,
                Math.max(-1.45, Math.min(1.45, wz * 0.35))
              );
            })()
          : new THREE.Vector3(clampCourtX(wx), 0, clampCourtZ(wz));

      // 篮下终结突破合球点（严格位于油漆区禁区内距篮筐 2.05m，杜绝在三分线外起跳上篮！）
      const actorGatherSpot = isRimFinish
        ? new THREE.Vector3(
            clampCourtX(offSign * (HOOP_X - 2.05)),
            0,
            clampCourtZ(actorFinishSpot.z * 0.9 + (actorFinishSpot.z >= 0 ? 0.35 : -0.35))
          )
        : actorFinishSpot.clone();

      // 弧顶控球落位：若持球人已借快攻/前场抢断/前场板冲过弧顶，绝不倒退回拉！
      const handlerRecvProg = offSign * handlerReceiveSpot.x;
      const topProg =
        isSecondChance || (isFastBreak && handlerRecvProg > 3.2)
          ? Math.min(HOOP_X - 2.2, Math.max(3.9, handlerRecvProg + 1.2))
          : 3.9;
      const handlerTopSpot = new THREE.Vector3(
        offSign * topProg,
        0,
        wz >= 0 ? -2.2 : 2.2
      );

      // 进攻发起接球/起手站位（突破从外线加速杀入禁区，快攻/前场板保持单调前冲绝不倒退！）
      const actorSetSpot = isFreeThrow
        ? new THREE.Vector3(offSign * (FT_LINE_X - 0.3), 0, 0)
        : isRimFinish
          ? (() => {
              const curProg = isFastBreak || isSecondChance ? Math.max(5.8, offSign * actor.pos.x) : 5.8;
              const startProg = Math.min(HOOP_X - 3.2, curProg);
              return new THREE.Vector3(
                clampCourtX(offSign * startProg),
                0,
                clampCourtZ(wz >= 0 ? Math.min(4.6, wz + 1.4) : Math.max(-4.6, wz - 1.4))
              );
            })()
          : new THREE.Vector3(
              clampCourtX(wx - offSign * 1.35),
              0,
              clampCourtZ(wz * 0.85 + (wz >= 0 ? -0.55 : 0.55))
            );

      const screenSpot = new THREE.Vector3(
        offSign * Math.min(HOOP_X - 3.6, Math.max(5.2, topProg + 1.2)),
        0,
        wz >= 0 ? -1.1 : 1.1
      );

      // 5 人阵地战标准空间落位（根据 playCall 差异化排布；罚球站位采用严格顺序计数器，杜绝两人重叠！）
      const sideSign = wz >= 0 ? 1 : -1;
      let ftNonActorIdx = 0;
      const offHalfCourtSpots = offPool.map((ent, idx) => {
        if (isFreeThrow) {
          if (ent === actor) return actorFinishSpot.clone();
          const ftSlots = [
            new THREE.Vector3(offSign * 9.6, 0, -2.5),
            new THREE.Vector3(offSign * 9.6, 0, 2.5),
            new THREE.Vector3(offSign * 4.5, 0, -3.2),
            new THREE.Vector3(offSign * 4.5, 0, 3.2),
          ];
          return ftSlots[ftNonActorIdx++ % ftSlots.length];
        }
        if (ent === actor) return actorSetSpot.clone();
        if (ent === handler) return handlerTopSpot.clone();
        if (ent === screener && (playCall === 'pick-and-roll' || playCall === 'horns-set')) {
          return screenSpot.clone();
        }
        if (playCall === 'post-up') {
          const postSpacing = [
            new THREE.Vector3(offSign * 4.2, 0, -4.6),
            new THREE.Vector3(offSign * 11.4, 0, -6.2 * sideSign),
            new THREE.Vector3(offSign * 6.0, 0, 4.9 * sideSign),
            new THREE.Vector3(offSign * 9.8, 0, -2.4 * sideSign),
            new THREE.Vector3(offSign * 4.0, 0, 0.8),
          ];
          return postSpacing[idx];
        }
        // 默认 5-Out / Horns 空间站位（双底角 + 弧顶 + 两翼 + 篮下顺下威胁）
        const defaultSpacing = [
          new THREE.Vector3(offSign * 3.8, 0, 0),
          new THREE.Vector3(offSign * 6.6, 0, -5.4 * sideSign),
          new THREE.Vector3(offSign * 11.5, 0, -6.3 * sideSign),
          new THREE.Vector3(offSign * 11.5, 0, 6.3 * sideSign),
          new THREE.Vector3(offSign * 9.2, 0, -2.1 * sideSign),
        ];
        return defaultSpacing[idx];
      });

      // 防守 5 人真实防守体系布阵（2-3 联防 / 收缩禁区 / 沉退护筐 / 人盯人紧逼！）
      const zoneSlots: THREE.Vector3[] = [
        new THREE.Vector3(offSign * (HOOP_X - 5.9), 0, -2.5),
        new THREE.Vector3(offSign * (HOOP_X - 5.9), 0, 2.5),
        new THREE.Vector3(offSign * (HOOP_X - 2.6), 0, -4.3),
        new THREE.Vector3(offSign * (HOOP_X - 2.6), 0, 4.3),
        new THREE.Vector3(offSign * (HOOP_X - 1.9), 0, 0),
      ];
      const defHalfCourtSpots = defPool.map((ent, idx) => {
        if (isFreeThrow) {
          const defFtSlots = [
            new THREE.Vector3(offSign * 10.8, 0, -2.4),
            new THREE.Vector3(offSign * 10.8, 0, 2.4),
            new THREE.Vector3(offSign * 8.6, 0, -2.4),
            new THREE.Vector3(offSign * 8.6, 0, 2.4),
            new THREE.Vector3(offSign * 4.2, 0, 0),
          ];
          return defFtSlots[idx % defFtSlots.length];
        }
        if (defenseScheme === 'zone-2-3') {
          return zoneSlots[idx % zoneSlots.length].clone();
        }
        const matchOff = ent === primaryDef ? actor : offPool[idx];
        const matchIdx = offPool.indexOf(matchOff);
        const oSpot = offHalfCourtSpots[matchIdx >= 0 ? matchIdx : idx];
        if (ent === rimProtector && ent !== primaryDef) {
          const dropDist = defenseScheme === 'drop-coverage' || defenseScheme === 'pack-paint' ? 1.85 : 2.35;
          return new THREE.Vector3(
            offSign * (HOOP_X - dropDist),
            0,
            clampCourtZ(oSpot.z * 0.22)
          );
        }
        // 标准防守站位：收缩禁区时无球防守人内收 1.65 米，形成清晰肉眼可辨的协防铁桶阵
        const toHoopX = hoopPos.x - oSpot.x;
        const toHoopZ = hoopPos.z - oSpot.z;
        const len = Math.hypot(toHoopX, toHoopZ) || 1;
        const gap =
          ent === primaryDef
            ? 1.12
            : defenseScheme === 'pack-paint'
              ? 2.85
              : 1.48;
        return new THREE.Vector3(
          clampCourtX(oSpot.x + (toHoopX / len) * gap),
          0,
          clampCourtZ(oSpot.z + (toHoopZ / len) * gap)
        );
      });

      // 真实篮板落点（严格绑定模拟引擎产出的 endCourtX/Y，确保本回合抢板点 === 下回合出球起点！）
      const rebAngle = ((ev.index * 53) % 100) / 100 * 2.2 - 1.1;
      const rebDist = 2.0 + ((ev.index * 17) % 10) * 0.16;
      const reboundLandPos =
        simEndX !== undefined && simEndZ !== undefined && (Boolean(ev.reboundPlayerId) || isBlock)
          ? new THREE.Vector3(clampCourtX(simEndX), 0, clampCourtZ(simEndZ))
          : new THREE.Vector3(
              clampCourtX(hoopPos.x - offSign * Math.cos(rebAngle) * rebDist),
              0,
              clampCourtZ(Math.sin(rebAngle) * rebDist)
            );

      // 仅首次进场、换节或手动大幅跳转时直接落位；连续回合绝对保留上一帧真实坐标与速度！
      if (hardSnapPositions) {
        offPool.forEach((ent, idx) => {
          const sp = offHalfCourtSpots[idx];
          ent.pos.set(clampCourtX(sp.x - offSign * 3.8), 0, sp.z);
          ent.vel.set(0, 0, 0);
          ent.jumpY = 0;
          ent.prevJumpY = 0;
          snapRigSpringState(ent.springState, ent.curPose);
          ent.root.position.set(ent.pos.x, 0, ent.pos.z);
        });
        defPool.forEach((ent, idx) => {
          const sp = defHalfCourtSpots[idx];
          ent.pos.set(clampCourtX(sp.x - offSign * 2.4), 0, sp.z);
          ent.vel.set(0, 0, 0);
          ent.jumpY = 0;
          ent.prevJumpY = 0;
          snapRigSpringState(ent.springState, ent.curPose);
          ent.root.position.set(ent.pos.x, 0, ent.pos.z);
        });
        persistentBallPos.set(handler.pos.x, 1.1, handler.pos.z);
      }

      // 若本回合有真实换人发生，让新登场的替补球员从场边技术台（z = -7.3）冲刺入场，肉眼可见换人过程！
      if (!hardSnapPositions && ev.substitutions && ev.substitutions.length > 0) {
        const subInIds = new Set(ev.substitutions.map((s) => s.inPlayer.id));
        for (const ent of allEntities) {
          if (ent.playerId && subInIds.has(ent.playerId)) {
            const benchX = ent.teamSide === 'home' ? 2.2 : -2.2;
            ent.pos.set(benchX + (ent.slotIndex - 2) * 0.45, 0, -7.1);
            ent.vel.set(0, 0, 5.5);
            ent.root.position.set(ent.pos.x, 0, ent.pos.z);
          }
        }
      }

      // 刷新 10 名球员球衣印号、头顶号牌、球星真实体型/肩宽/臂展（同步 2-Bone IK 臂长）与肤色/发带区分！
      allEntities.forEach((ent) => {
        const isFeatured = ent === actor;
        const lbl = `#${ent.jersey}`;
        const key = `${lbl}|${ent.teamHex}|${isFeatured ? 1 : 0}`;
        if (ent.lastLabelKey !== key) {
          ent.lastLabelKey = key;
          ent.spriteMat.map = getCachedLabelTex(lbl, ent.teamHex, isFeatured);
          ent.spriteMat.needsUpdate = true;
        }
        const jKey = `${ent.teamHex}|${ent.secondaryHex}|${ent.jersey}`;
        if (ent.lastJerseyTexKey !== jKey) {
          ent.lastJerseyTexKey = jKey;
          ent.rig.torsoMat.map = getCachedJerseyTex(ent.teamHex, ent.secondaryHex, ent.jersey);
          ent.rig.torsoMat.needsUpdate = true;
        }
        const sig = resolveSignatureProfile(ent.englishName, ent.posLabel, ent.playerId);
        ent.sigProfile = sig;
        const buildKey = `${sig.id}|${sig.heightScale}|${sig.torsoWidth}|${sig.wingspanScale}`;
        if (ent.lastBuildKey !== buildKey) {
          ent.lastBuildKey = buildKey;
          applyAthleteBuild(ent.rig, ent.bodyGroup, sig.heightScale, sig.torsoWidth, sig.wingspanScale);
        }
        if (ent.playerId) {
          let hash = 0;
          for (let ci = 0; ci < ent.playerId.length; ci++) {
            hash = (hash * 31 + ent.playerId.charCodeAt(ci)) | 0;
          }
          ent.rig.skinMat.color.setHex(SKIN_TONES[Math.abs(hash) % SKIN_TONES.length]);
          ent.rig.headbandMesh.visible = Math.abs(hash) % 3 === 0;
        }
      });

      // 预解析回合内多拍战术脚本为持久化实体与世界坐标（60fps 渲染循环内零查找、零 GC！）
      const resolvedBeats: ResolvedTacticalBeat[] =
        !isFreeThrow && !isInjury && ev.tacticalScript && ev.tacticalScript.length > 0
          ? ev.tacticalScript.map((b) => ({
              type: b.type,
              fromEnt: findEntityById(offPool, b.fromPlayerId, 0),
              toEnt: findEntityById(offPool, b.toPlayerId, 0),
              helperEnt: b.helperPlayerId ? findEntityById(offPool, b.helperPlayerId, 4) : null,
              fromPos: new THREE.Vector3(clampCourtX(toWorldX(b.fromX)), 0, clampCourtZ(toWorldZ(b.fromY))),
              toPos: new THREE.Vector3(clampCourtX(toWorldX(b.toX)), 0, clampCourtZ(toWorldZ(b.toY))),
              label: b.label,
            }))
          : [];
      // 半场阵地进攻时让推进终点严丝合缝对齐第 1 拍战术发起点，杜绝阶段切换时任何折返！
      if (resolvedBeats.length > 0 && !isFastBreak && !isSecondChance && !isFreeThrow) {
        handlerTopSpot.copy(resolvedBeats[0].fromPos);
      }

      // 优先采用球星签名动作包（Superstar Signature DNA），未命中再结合 shotStyle 与位置回退！
      const styleTag = ev.shotStyle;
      const actorSig = actor.sigProfile;
      const dunkVariants: ReadonlyArray<'dunk-tomahawk' | 'dunk-twohand' | 'dunk-windmill'> =
        styleTag === 'alley-oop'
          ? ['dunk-windmill', 'dunk-tomahawk', 'dunk-twohand']
          : actor.posLabel === 'C' || actor.posLabel === 'PF'
            ? ['dunk-twohand', 'dunk-tomahawk', 'dunk-twohand']
            : ['dunk-tomahawk', 'dunk-windmill', 'dunk-twohand'];
      const dunkAction = actorSig.isSuperstar
        ? actorSig.preferredDunk
        : dunkVariants[ev.index % dunkVariants.length];

      const layupAction: 'layup-scoop' | 'layup-eurostep' | 'layup-reverse' =
        styleTag === 'eurostep'
          ? 'layup-eurostep'
          : actorSig.isSuperstar
            ? actorSig.preferredLayup
            : ev.index % 3 === 0
              ? 'layup-reverse'
              : 'layup-scoop';

      const dribbleVariants: ReadonlyArray<
        'dribble-crossover' | 'dribble-between-legs' | 'dribble-hesi' | 'dribble-spin'
      > = ['dribble-crossover', 'dribble-between-legs', 'dribble-hesi', 'dribble-spin'];
      const dribbleAction = actorSig.isSuperstar
        ? actorSig.preferredDribble
        : dribbleVariants[ev.index % dribbleVariants.length];

      const isThreeAttempt = ev.type === 'three-make' || ev.type === 'three-miss';
      const simShotDist = ev.shotDistMeters ?? distanceToHoopMeters(actorFinishSpot.x, actorFinishSpot.z, offenseIsHome);
      const canUsePaintPreferred = !isThreeAttempt && simShotDist <= PAINT_FLOATER_MAX_DIST;
      const shotAction: 'shoot-jumper' | 'shoot-stepback' | 'shoot-fadeaway' | 'shoot-floater' | 'shoot-hook' =
        styleTag === 'fadeaway'
          ? 'shoot-fadeaway'
          : styleTag === 'stepback'
            ? 'shoot-stepback'
            : styleTag === 'floater'
              ? 'shoot-floater'
              : styleTag === 'post-hook'
                ? 'shoot-hook'
                : actorSig.isSuperstar
                  ? canUsePaintPreferred
                    ? actorSig.preferredShot
                    : actorSig.preferredShot === 'shoot-stepback' || actorSig.preferredShot === 'shoot-fadeaway'
                      ? actorSig.preferredShot
                      : 'shoot-jumper'
                  : 'shoot-jumper';

      const hasAnkleBreaker =
        handler === actor &&
        !ev.assistPlayerId &&
        (dribbleAction === 'dribble-crossover' || dribbleAction === 'dribble-spin' || dribbleAction === 'dribble-hesi') &&
        (isMake || ev.isHighlight);

      return {
        ev,
        offenseIsHome,
        offSign,
        playCall,
        defenseScheme,
        resolvedBeats,
        durationSec: getBasePossessionDuration(ev),
        isSecondChance,
        isFastBreak,
        isFreeThrow,
        isMake,
        isShotPlay,
        isDunk,
        isLayup,
        isRimFinish,
        isRimMiss,
        isMidBlock,
        isBlock,
        isSteal,
        isTurnover,
        isInjury,
        dunkAction,
        layupAction,
        dribbleAction,
        shotAction,
        hasAnkleBreaker,
        inbounder,
        handler,
        actor,
        screener,
        primaryDef,
        screenerDef,
        rimProtector,
        rebounder,
        hoopPos,
        prevBallStartPos: persistentBallPos.clone(),
        inboundSpot,
        handlerReceiveSpot,
        handlerTopSpot,
        screenSpot,
        actorSetSpot,
        actorGatherSpot,
        actorFinishSpot,
        reboundLandPos,
        shotReleasePos: new THREE.Vector3(),
        shotReleaseCaptured: false,
        releaseAuditEmitted: false,
        offHalfCourtSpots,
        defHalfCourtSpots,
      };
    };

    const setBallArc = (
      from: THREE.Vector3,
      to: THREE.Vector3,
      u: number,
      peakLift: number,
      out: THREE.Vector3
    ) => {
      const cu = Math.max(0, Math.min(1, u));
      out.set(
        THREE.MathUtils.lerp(from.x, to.x, cu),
        THREE.MathUtils.lerp(from.y, to.y, cu) + Math.sin(cu * Math.PI) * peakLift,
        THREE.MathUtils.lerp(from.z, to.z, cu)
      );
    };

    // 锁相运球球路：与 17 关节手臂的 dribblePhase 严格同步（支持体前 V 字变向、胯下切球、拜佛停顿与 360° 转身护球！）
    const setBallDribble = (
      carrier: PersistentPlayer3D,
      _phaseTime: number,
      offSign: number,
      mode: BasketballAction = 'dribble-run'
    ) => {
      const forwardX = Math.sin(carrier.facingYaw);
      const forwardZ = Math.cos(carrier.facingYaw);
      const rightX = Math.cos(carrier.facingYaw);
      const rightZ = -Math.sin(carrier.facingYaw);
      const dp = carrier.dribblePhase;

      if (mode === 'dribble-spin') {
        // 360° 转身过人：球紧贴旋转中的右手护球挂点！
        carrier.rig.rightHandSocket.getWorldPosition(scratchHandR);
        ballMesh.position.copy(scratchHandR);
        return;
      }

      if (mode === 'dribble-crossover' || mode === 'dribble-between-legs') {
        // 真 V 字左右换手运球：球在身前左右手之间急促反弹，手掌通过 2-Bone IK 精准触球！
        const sideWave = Math.sin(dp * 0.5); // -1 左手，+1 右手
        const bounce = Math.abs(sideWave) * (mode === 'dribble-between-legs' ? 0.48 : 0.62);
        const fwdDist = mode === 'dribble-between-legs' ? 0.14 : 0.42;
        const latDist = sideWave * 0.36;
        ballMesh.position.set(
          carrier.pos.x + forwardX * fwdDist + rightX * latDist,
          0.25 + bounce,
          carrier.pos.z + forwardZ * fwdDist + rightZ * latDist
        );
        carrier.ikMode = sideWave >= 0 ? 'right-ball' : 'left-ball';
        carrier.ikBlend = Math.abs(sideWave) > 0.35 ? 0.55 : 0.25;
        return;
      }

      if (mode === 'dribble-hesi') {
        // 拜佛悬停运球：球随手短暂高悬胸前诱骗防守人起跳，随即疾落加速
        const hang = 0.55 + Math.sin(dp * 0.65) * 0.42;
        ballMesh.position.set(
          carrier.pos.x + forwardX * 0.38 + rightX * 0.26,
          0.32 + Math.max(0, hang) * 0.72,
          carrier.pos.z + forwardZ * 0.38 + rightZ * 0.26
        );
        carrier.ikMode = 'right-ball';
        carrier.ikBlend = 0.52;
        return;
      }

      const bounce = (0.5 + 0.5 * Math.sin(dp)) * 0.72;
      ballMesh.position.set(
        carrier.pos.x + forwardX * 0.34 + rightX * 0.29 + offSign * 0.05,
        0.25 + bounce,
        carrier.pos.z + forwardZ * 0.34 + rightZ * 0.29
      );
      carrier.ikMode = 'right-ball';
      carrier.ikBlend = 0.48;
    };

    const stepSteering = (dtStep: number) => {
      for (let i = 0; i < allEntities.length; i++) {
        const ent = allEntities[i];
        scratchDesired.subVectors(ent.targetPos, ent.pos);
        scratchDesired.y = 0;
        const dist = scratchDesired.length();

        if (dist > 0.04) {
          // Arrive 减速曲线：接近目标平滑制动，绝不僵硬急停
          const speed = dist < 1.9 ? ent.maxSpeed * (dist / 1.9) : ent.maxSpeed;
          scratchDesired.multiplyScalar(speed / dist);
        } else {
          scratchDesired.set(0, 0, 0);
        }

        // 成对排斥力（Separation）：球员自然绕开掩护与队友，永不重叠穿模（零距离死区自动微幅对称破僵）
        scratchSep.set(0, 0, 0);
        for (let j = 0; j < allEntities.length; j++) {
          if (i === j) continue;
          const other = allEntities[j];
          if (!other.root.visible) continue;
          scratchDiff.subVectors(ent.pos, other.pos);
          scratchDiff.y = 0;
          const d = scratchDiff.length();
          if (d > 0.001 && d < 1.05) {
            const push = ((1.05 - d) / 1.05) * 6.5;
            scratchSep.addScaledVector(scratchDiff, push / d);
          } else if (d <= 0.001) {
            const sign = i < j ? 1 : -1;
            scratchSep.x += sign * 0.45;
            scratchSep.z += sign * 0.35;
          }
        }
        scratchDesired.add(scratchSep);

        scratchSteer.subVectors(scratchDesired, ent.vel);
        const maxAccel = 34 * dtStep;
        const steerLen = scratchSteer.length();
        if (steerLen > maxAccel) {
          scratchSteer.multiplyScalar(maxAccel / steerLen);
        }
        ent.vel.add(scratchSteer);
        const curSpeed = ent.vel.length();
        if (curSpeed > ent.maxSpeed * 1.15) {
          ent.vel.multiplyScalar((ent.maxSpeed * 1.15) / curSpeed);
        }

        ent.pos.x = clampCourtX(ent.pos.x + ent.vel.x * dtStep);
        ent.pos.z = clampCourtZ(ent.pos.z + ent.vel.z * dtStep);

        // 速度锁定步频推进 + 朝向平滑插值（严格消除快慢跑滑步）
        if (curSpeed > 0.65) {
          ent.stridePhase += computeVelocityLockedStrideStep(
            curSpeed,
            ent.sigProfile.heightScale,
            dtStep
          );
          const moveYaw = Math.atan2(ent.vel.x, ent.vel.z);
          let deltaYaw = moveYaw - ent.facingYaw;
          while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
          while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
          ent.facingYaw += deltaYaw * Math.min(1, dtStep * 10);
        } else {
          // 站定或半场落位时自然面向篮球！
          const lookYaw = Math.atan2(
            ballMesh.position.x - ent.pos.x,
            ballMesh.position.z - ent.pos.z
          );
          let deltaYaw = lookYaw - ent.facingYaw;
          while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
          while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
          ent.facingYaw += deltaYaw * Math.min(1, dtStep * 7.5);
        }
      }
    };

    // Pass 2：17 关节程序化 FK 骨骼 + 临界阻尼弹簧惯性过渡 + 落地屈膝冲量 + 同步世界挂点矩阵！
    const stepAllRigFK = (dtSec: number, nowSec: number, plan: PossessionPlan, effScale: number, isFrozen: boolean) => {
      const springHL = Math.max(0.025, 0.068 / Math.sqrt(Math.max(1, effScale)));
      for (const ent of allEntities) {
        const speed = isFrozen ? 0 : ent.vel.length();
        // 连续推进锁相运球相位（暂停冻结帧时完全停表！）
        if (!isFrozen) {
          ent.dribblePhase += dtSec * Math.min(24, 11.5 * Math.max(1, Math.min(2.2, effScale)));
        }

        // 物理落地冲量（Inertialization Landing Squash）：每次跳起落地瞬间向骨盆与双膝注入真实缓冲速度！
        if (ent.prevJumpY > 0.16 && ent.jumpY <= 0.02) {
          const impactMag = Math.min(2.2, ent.prevJumpY * 1.15);
          ent.springState.pelvisY.v -= 2.1 * impactMag;
          ent.springState.lKneeX.v += 5.2 * impactMag;
          ent.springState.rKneeX.v += 5.2 * impactMag;
          ent.springState.spinePitch.v += 1.6 * impactMag;
        }
        ent.prevJumpY = ent.jumpY;

        evaluateBasketballPose(
          {
            action: ent.action,
            phase: ent.actionPhase,
            speed,
            stridePhase: ent.stridePhase,
            nowSec,
            dribblePhase: ent.dribblePhase,
            jumpY: ent.jumpY,
            slotIndex: ent.slotIndex,
          },
          ent.targetPose
        );

        stepRigSprings(ent.springState, ent.targetPose, ent.curPose, springHL, dtSec);
        applyPoseToRig(ent.rig, ent.curPose);

        ent.root.position.set(ent.pos.x, 0, ent.pos.z);
        ent.bodyGroup.position.y = ent.jumpY;
        ent.bodyGroup.rotation.set(0, ent.facingYaw, 0);
        // 接地脚锁贴地校准（Grounded Foot-Contact Lock）：保证落地撑地鞋底零穿地、零悬空！
        enforceGroundedFootContact(ent.rig, ent.bodyGroup, ent.jumpY);
        ent.root.updateMatrixWorld(true);

        // 2K27 Active Takeover 烈焰光环 > 当前主角脉冲光环
        const inTakeover = plan.ev.activeTakeovers?.some((tk) => tk.playerId === ent.playerId);
        if (inTakeover) {
          const pulse = 1.08 + Math.sin(nowSec * 13) * 0.18;
          ent.haloMesh.scale.set(pulse, pulse, 1);
          ent.haloMat.opacity = 0.92;
          ent.haloMat.color.setHex(0xf43f5e);
        } else if (ent === plan.actor) {
          const pulse = 1 + Math.sin(nowSec * 8) * 0.14;
          ent.haloMesh.scale.set(pulse, pulse, 1);
          ent.haloMat.opacity = 0.8;
          ent.haloMat.color.setHex(
            plan.ev.triggeredBadges.some((b) => b.tier === 'legend')
              ? 0xf43f5e
              : plan.ev.triggeredBadges.some((b) => b.tier === 'hof')
                ? 0xc084fc
                : 0xf5c842
          );
        } else {
          ent.haloMat.opacity = 0;
        }
      }
    };

    // Pass 4：解析式二骨手臂 IK（Analytic 2-Bone IK），让封盖/抢板/运球手掌实时贴合 3D 篮球坐标！
    const applyPostBallIK = (plan: PossessionPlan) => {
      for (const ent of allEntities) {
        if (ent.ikMode === 'none' || ent.ikBlend <= 0.01) continue;
        if (ent.ikMode === 'right-ball') {
          applyTwoBoneArmIK(ent.rig, 'right', ballMesh.position, ent.ikBlend);
        } else if (ent.ikMode === 'left-ball') {
          applyTwoBoneArmIK(ent.rig, 'left', ballMesh.position, ent.ikBlend);
        } else if (ent.ikMode === 'both-ball') {
          applyTwoBoneArmIK(ent.rig, 'left', ballMesh.position, ent.ikBlend);
          applyTwoBoneArmIK(ent.rig, 'right', ballMesh.position, ent.ikBlend);
        } else if (ent.ikMode === 'right-rim') {
          applyTwoBoneArmIK(ent.rig, 'right', plan.hoopPos, ent.ikBlend);
        }
      }
    };

    // 初始化首回合
    currentPlan = buildPossessionPlan(eventRef.current, true);
    lastEventObj = eventRef.current;

    const handleResize = () => {
      if (disposed || !container || !renderer) return;
      const rw = container.clientWidth || 640;
      const rh = container.clientHeight || 360;
      camera.aspect = rw / Math.max(1, rh);
      camera.updateProjectionMatrix();
      renderer.setSize(rw, rh, false);
    };
    const resizeObs =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    resizeObs?.observe(container);
    window.addEventListener('resize', handleResize);

    let lastTs = performance.now();
    let frameParity = 0;
    let crowdBurstEnergy = 0;
    let lastReportedShotClock = -1;
    let lastReportedBeatKey = '';
    let slowMoActiveRef = false;
    let auditSampleSeq = 0;
    let lastAuditSimSec = -1;

    const emitAuditSample = (
      plan: PossessionPlan,
      phase: Render3DFrameSample['phase'],
      tNorm: number,
      withReleaseAudit: boolean
    ) => {
      const cb = onAuditSampleRef.current;
      if (!cb) return;
      const evCur = plan.ev;
      const players: Render3DPlayerFrame[] = allEntities.map((ent) => {
        const isOff = ent.teamSide === (plan.offenseIsHome ? 'home' : 'away');
        const distHoop = isOff
          ? distanceToHoopMeters(ent.pos.x, ent.pos.z, plan.offenseIsHome)
          : distanceToHoopMeters(ent.pos.x, ent.pos.z, !plan.offenseIsHome);
        return {
          id: ent.playerId || `${ent.teamSide}-${ent.slotIndex}`,
          name: ent.englishName || `#${ent.jersey}`,
          teamSide: ent.teamSide,
          jersey: ent.jersey,
          pos: ent.posLabel,
          x: Number(ent.pos.x.toFixed(2)),
          y: Number(ent.jumpY.toFixed(2)),
          z: Number(ent.pos.z.toFixed(2)),
          courtX: worldToCourtX(ent.pos.x),
          courtY: worldToCourtY(ent.pos.z),
          speed: Number(ent.vel.length().toFixed(2)),
          action: ent.action,
          ikMode: ent.ikMode,
          distToHoop: Number(distHoop.toFixed(2)),
        };
      });
      const boundsAnomalies = auditPlayersBounds(evCur.index, evCur.quarter, evCur.clockStr, players);
      const releaseAudit = withReleaseAudit
        ? audit3DReleaseEvent(
            evCur,
            homeTeam.id,
            plan.actor.pos.x,
            plan.actor.pos.z,
            plan.actor.action,
            plan.isRimFinish
          )
        : undefined;
      cb({
        sampleId: ++auditSampleSeq,
        timestampMs: Math.round(performance.now()),
        eventIndex: evCur.index,
        quarter: evCur.quarter,
        clockStr: evCur.clockStr,
        phase,
        tNorm: Number(tNorm.toFixed(3)),
        ball: {
          x: Number(ballMesh.position.x.toFixed(2)),
          y: Number(ballMesh.position.y.toFixed(2)),
          z: Number(ballMesh.position.z.toFixed(2)),
          courtX: worldToCourtX(ballMesh.position.x),
          courtY: worldToCourtY(ballMesh.position.z),
        },
        players,
        releaseAudit,
        boundsAnomalies,
      });
    };

    const animate = (now: number) => {
      if (disposed || !renderer) return;
      if (document.hidden) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(animate);
      frameParity++;

      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const ev = eventRef.current;

      // 检测回合切换（含即时回放重播触发）：连续下一回合严格继承上一帧位置与球位置，绝不瞬移！
      const replayTriggered = replayNonceRef.current !== lastReplayNonce;
      if (!currentPlan || ev !== lastEventObj || replayTriggered) {
        const isConsecutive =
          !replayTriggered &&
          !replayModeRef.current &&
          currentPlan !== null &&
          lastEventObj !== null &&
          ev.index === lastEventObj.index + 1 &&
          ev.quarter === currentPlan.ev.quarter;
        lastEventObj = ev;
        lastReplayNonce = replayNonceRef.current;
        phaseElapsedSec = 0;
        lastAuditSimSec = -1;
        impactFired = false;
        completeFired = false;
        foulWhistleFired = false;
        ft1Fired = false;
        reboundBannerFired = false;
        ankleBreakFired = false;
        lastReportedBeatKey = '';
        setLiveBeatLabel(null);
        // 切换/进入回放时清空上一回合瞬态特效，杜绝大帽气浪/犯规环/篮筐震动跨回合串场！
        if (!isConsecutive) {
          leftRimFlex = 0;
          rightRimFlex = 0;
          leftNetSwish = 0;
          rightNetSwish = 0;
          shakePower = 0;
          blockSlashLife = 0;
          blockSlashMat.opacity = 0;
          sparkLife = 0;
          sparkMat.opacity = 0;
          shockMat.opacity = 0;
          foulRingMat.opacity = 0;
          reboundRingMat.opacity = 0;
          screenRingMat.opacity = 0;
          arcMat.opacity = 0;
          playLineMat.opacity = 0;
        }
        currentPlan = buildPossessionPlan(ev, !isConsecutive);
        lastReportedShotClock = ev.shotClockStart ?? 24;
        onShotClockRef.current?.(lastReportedShotClock);
        leftHoop.updateShotClock(lastReportedShotClock);
        rightHoop.updateShotClock(lastReportedShotClock);

        // 更新场馆中央大屏实时比分与节次（终场回放退出时不倒退回 preScore！）
        const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
        const showFinalJumbotron = !playingRef.current && !replayModeRef.current;
        stadium.updateJumbotron(
          showFinalJumbotron ? ev.awayScore : (ev.preAwayScore ?? ev.awayScore),
          showFinalJumbotron ? ev.homeScore : (ev.preHomeScore ?? ev.homeScore),
          qLbl,
          ev.clockStr
        );

        // 若本回合有真实换人，顶部即刻弹出醒目「🔄 换人调整」胶囊提示；否则清空上一回合弹窗
        if (ev.substitutions && ev.substitutions.length > 0) {
          const firstSub = ev.substitutions[0];
          const subTm = firstSub.teamId === homeTeam.id ? homeTeam.abbr : awayTeam.abbr;
          const extra = ev.substitutions.length > 1 ? ` 等${ev.substitutions.length}人` : '';
          setCallout({
            text: `🔄 ${subTm} 换人：${firstSub.outPlayer.name.split('·').pop()} 下 ⇄ ${firstSub.inPlayer.name.split('·').pop()} 上${extra}`,
            tone: 'purple',
          });
        } else {
          setCallout(null);
        }

        // 根据势头攻击波 / Takeover / 防守态势更新球馆 LED 灯带文案
        const runPts = ev.runPoints ?? 0;
        const runTm = ev.runTeamId === homeTeam.id ? homeTeam : awayTeam;
        const hasTakeover = (ev.activeTakeovers?.length ?? 0) > 0;
        if (runPts >= 7 && ev.runTeamId) {
          stadium.updateLedText(
            `🔥 ${runTm.abbr} ${runPts}-0 RUN · MAKE SOME NOISE!`,
            runTm.colors.primary
          );
        } else if (hasTakeover && ev.activeTakeovers?.[0]) {
          const tk = ev.activeTakeovers[0];
          const tkTm = tk.teamId === homeTeam.id ? homeTeam : awayTeam;
          stadium.updateLedText(`🔥 TAKEOVER · ${tk.label} ACTIVE!`, tkTm.colors.primary);
        } else if (ev.offenseTeamId !== homeTeam.id) {
          stadium.updateLedText(`⚡ DEFENSE!  ·  ${homeTeam.abbr} ARENA  ·  DEFENSE!`, homeTeam.colors.primary);
        } else {
          stadium.updateLedText(`${homeTeam.abbr} vs ${awayTeam.abbr}  ·  NBA 2K27 SIMCAST LIVE`, homeTeam.colors.primary);
        }
      }

      const plan = currentPlan;
      const baseScale = Math.max(0.5, timeScaleRef.current);
      // 2K27 影院级十佳球子弹慢镜（仅 1x/2x 观赛态在暴扣/大帽/绝杀起跳瞬间触发 0.42x 慢镜！）
      const tPreview = phaseElapsedSec / Math.max(0.25, plan.durationSec);
      const tImpactPreview = plan.isFreeThrow
        ? 0.84
        : plan.isSteal || plan.isTurnover
          ? 0.62
          : plan.isBlock
            ? 0.72
            : !plan.isMake
              ? 0.7
              : 0.78;
      const shouldSlowMo =
        playingRef.current &&
        baseScale <= 2.05 &&
        (plan.isDunk || plan.isBlock || (plan.ev.isHighlight && plan.isMake)) &&
        tPreview >= tImpactPreview - 0.11 &&
        tPreview <= tImpactPreview + 0.04;
      if (shouldSlowMo !== slowMoActiveRef) {
        slowMoActiveRef = shouldSlowMo;
        setSlowMoBadge(shouldSlowMo);
      }

      const effScale = shouldSlowMo ? baseScale * 0.42 : baseScale;
      const dtSim = playingRef.current ? dtSec * effScale : 0;

      if (playingRef.current) {
        phaseElapsedSec = Math.min(plan.durationSec, phaseElapsedSec + dtSim);
      } else if (phaseElapsedSec < plan.durationSec * 0.45) {
        // 暂停时依然平滑走到半场预览落位
        phaseElapsedSec = Math.min(plan.durationSec * 0.45, phaseElapsedSec + dtSec * 0.85);
      }

      const t = Math.max(0, Math.min(1, phaseElapsedSec / Math.max(0.25, plan.durationSec)));
      // 实时推算并推送 24s / 14s 进攻计时器整秒（仅播报进行中且跳秒时通知 UI，暂停态绝不偷跑读秒！）
      const scStart = ev.shotClockStart ?? 24;
      const scEnd = ev.shotClockRemaining ?? 6;
      const liveShotClock = Math.max(
        1,
        Math.round(THREE.MathUtils.lerp(scStart, scEnd, Math.min(1, t / Math.max(0.1, tImpactPreview))))
      );
      if (playingRef.current && liveShotClock !== lastReportedShotClock) {
        lastReportedShotClock = liveShotClock;
        onShotClockRef.current?.(liveShotClock);
        leftHoop.updateShotClock(liveShotClock);
        rightHoop.updateShotClock(liveShotClock);
      }

      // 篮板上沿红光灯带在读秒 <= 4s 或高光命中时亮起！
      const ledUrgent = liveShotClock <= 4 || (impactFired && plan.isMake);
      leftHoop.ledStripMat.opacity = !plan.offenseIsHome && ledUrgent ? 0.92 : 0.16;
      rightHoop.ledStripMat.opacity = plan.offenseIsHome && ledUrgent ? 0.92 : 0.16;

      // 滚动球馆 LED 灯带纹理 & 驱动观众席欢呼人浪
      stadium.ledTex.offset.x += dtSec * (crowdBurstEnergy > 0.2 ? 0.24 : 0.11);
      crowdBurstEnergy = Math.max(0, crowdBurstEnergy - dtSec * 0.42);
      const momEnergy = Math.max(0, (Math.abs(ev.momentum ?? 0) - 24) / 76);
      if (impactFired && (plan.isDunk || (plan.isMake && (ev.points === 3 || ev.isHighlight)))) {
        crowdBurstEnergy = Math.max(crowdBurstEnergy, plan.isDunk ? 1.0 : 0.72);
        if (plan.isDunk) {
          stadium.updateLedText(`💥 POSTER DUNK · ${ev.actorName}!`, plan.offenseIsHome ? homeTeam.colors.primary : awayTeam.colors.primary);
        } else if (ev.points === 3) {
          stadium.updateLedText(`🎯 THREE POINTER · ${ev.actorName}!`, plan.offenseIsHome ? homeTeam.colors.primary : awayTeam.colors.primary);
        }
      }
      stadium.updateCrowd(now * 0.001, Math.max(momEnergy, crowdBurstEnergy), frameParity);
      const offSign = plan.offSign;
      const offPool = plan.offenseIsHome ? homeEntities : awayEntities;
      const defPool = plan.offenseIsHome ? awayEntities : homeEntities;

      // 每帧先重置跳跃、17 关节动作槽位与 IK 混合状态
      for (const ent of allEntities) {
        ent.jumpY = 0;
        ent.action = 'run';
        ent.actionPhase = 0;
        ent.ikMode = 'none';
        ent.ikBlend = 0;
      }

      // ===================== 5 阶段因果回合编排 =====================
      // 打铁回合提早出手命中点(0.70)，留足 30% 慢镜级弹筐+卡位+高跃抢板镜头！
      const hasMultiBeat = plan.resolvedBeats.length >= 2;
      const tInboundEnd = plan.isSecondChance ? 0.08 : plan.isFastBreak ? 0.13 : plan.isFreeThrow ? 0.24 : 0.15;
      const tBringUpEnd = plan.isSecondChance
        ? 0.22
        : plan.isFastBreak
          ? 0.42
          : plan.isFreeThrow
            ? 0.42
            : hasMultiBeat
              ? 0.34
              : 0.4;
      const tPlayEnd = plan.isSecondChance
        ? 0.5
        : plan.isFastBreak
          ? 0.62
          : plan.isFreeThrow
            ? 0.48
            : hasMultiBeat
              ? plan.isMake
                ? 0.62
                : 0.59
              : 0.58;
      const tImpact = tImpactPreview;

      let showArc = false;
      let showPlayLine = false;
      const style = ev.shotStyle;
      const isAlleyOop = style === 'alley-oop';
      const isEuroStep = style === 'eurostep' || plan.layupAction === 'layup-eurostep';
      const isStepback = style === 'stepback' || plan.shotAction === 'shoot-stepback';
      const isFadeaway = style === 'fadeaway' || plan.shotAction === 'shoot-fadeaway';
      const isFloater = style === 'floater' || plan.shotAction === 'shoot-floater';
      const isPostHook = style === 'post-hook' || plan.shotAction === 'shoot-hook';

      // 1. 规划本帧 10 名球员的 Steering 目标点与多拍动作状态
      const baseSpeed = plan.isFastBreak ? 11.4 : 9.2;
      const sprintBoost = Math.min(1.6, 1 + Math.max(0, effScale - 2) * 0.06);

      if (plan.isFreeThrow) {
        // 真实 NBA 犯规+两罚 4 拍编排：
        // 0.00-0.24 突破造身体接触 -> 0.24-0.42 响哨犯规警示环+举手示意+罚球落位 -> 0.42-0.66 第1罚 -> 0.66-1.00 第2罚+末罚偏出抢板！
        const ft2Result = ev.ftResults ? ev.ftResults[1] : (ev.reboundPlayerId ? 0 : 1);
        if (t < 0.24) {
          // 第 1 拍：持球变向突破杀入禁区造成身体接触！
          const uDrive = t / 0.24;
          const contactX = offSign * (HOOP_X - 2.6);
          const contactZ = clampCourtZ(plan.actorSetSpot.z * 0.35);
          plan.actor.targetPos.set(
            THREE.MathUtils.lerp(offSign * 4.5, contactX, uDrive),
            0,
            THREE.MathUtils.lerp(plan.actorSetSpot.z, contactZ, uDrive)
          );
          plan.actor.maxSpeed = 11.4;
          plan.actor.action = uDrive > 0.55 ? 'layup-scoop' : 'dribble-run';
          plan.actor.actionPhase = uDrive;
          plan.primaryDef.targetPos.set(contactX + offSign * 0.55, 0, contactZ);
          plan.primaryDef.maxSpeed = 11.0;
          plan.primaryDef.action = 'defense-slide';
          offPool.forEach((ent, i) => {
            if (ent !== plan.actor) {
              ent.targetPos.copy(plan.offHalfCourtSpots[i]);
              ent.maxSpeed = 8.4;
            }
          });
          defPool.forEach((ent, i) => {
            if (ent !== plan.primaryDef) {
              ent.targetPos.copy(plan.defHalfCourtSpots[i]);
              ent.maxSpeed = 8.4;
            }
          });
        } else {
          // 吹哨后：全员迅速落位标准罚球队列；第 2 罚偏出后 0.84-1.00 卡位抢板！
          offPool.forEach((ent, i) => {
            ent.targetPos.copy(plan.offHalfCourtSpots[i]);
            ent.maxSpeed = 9.2;
          });
          defPool.forEach((ent, i) => {
            ent.targetPos.copy(plan.defHalfCourtSpots[i]);
            ent.maxSpeed = 9.2;
          });
          if (t < 0.42) {
            plan.primaryDef.action = 'foul-call';
            plan.actor.action = 'dribble-run';
          }
          // 第 1 罚出手三段动作 (0.45 - 0.60)
          if (t >= 0.45 && t < 0.6) {
            const uFt1 = (t - 0.45) / 0.15;
            plan.actor.jumpY = uFt1 > 0.25 && uFt1 < 0.7 ? Math.sin(((uFt1 - 0.25) / 0.45) * Math.PI) * 0.14 : 0;
            plan.actor.action = 'shoot-ft';
            plan.actor.actionPhase = uFt1;
          }
          // 第 2 罚出手三段动作 (0.69 - 0.84) + 篮下双内线提前卡位（Box-Out）！
          if (t >= 0.69 && t < 0.84) {
            const uFt2 = (t - 0.69) / 0.15;
            plan.actor.jumpY = uFt2 > 0.25 && uFt2 < 0.7 ? Math.sin(((uFt2 - 0.25) / 0.45) * Math.PI) * 0.16 : 0;
            plan.actor.action = 'shoot-ft';
            plan.actor.actionPhase = uFt2;
            plan.rebounder.action = 'rebound-boxout';
          }
          // 若第 2 罚偏出（ft2Result === 0），0.84-1.00 真实禁区卡位 -> 高跃双臂 IK 摘板 -> 落地护球！
          if (ft2Result === 0 && t >= 0.82) {
            const uReb = Math.min(1, Math.max(0, (t - 0.84) / 0.16));
            plan.rebounder.targetPos.copy(plan.reboundLandPos);
            plan.rebounder.maxSpeed = 12.2;
            if (t >= 0.84) {
              if (uReb < 0.72) {
                const uAir = uReb / 0.72;
                plan.rebounder.jumpY = Math.sin(uAir * Math.PI) * 1.32;
                plan.rebounder.action = 'rebound-snatch';
                plan.rebounder.actionPhase = uAir;
                plan.rebounder.ikMode = 'both-ball';
                plan.rebounder.ikBlend = 0.88;
              } else {
                plan.rebounder.action = 'rebound-chin';
                plan.rebounder.actionPhase = (uReb - 0.72) / 0.28;
              }
            }
            const rivalCrasher =
              (offPool.includes(plan.rebounder) ? defPool : offPool).find(
                (e) => e !== plan.actor && (e.posLabel === 'C' || e.posLabel === 'PF')
              ) ?? defPool[0];
            if (rivalCrasher && rivalCrasher !== plan.rebounder) {
              rivalCrasher.targetPos.set(plan.reboundLandPos.x - offSign * 0.6, 0, plan.reboundLandPos.z + 0.55);
              rivalCrasher.maxSpeed = 10.4;
              if (t >= 0.85 && uReb < 0.74) {
                const uRiv = Math.min(1, uReb / 0.74);
                rivalCrasher.jumpY = Math.sin(uRiv * Math.PI) * 0.84;
                rivalCrasher.action = 'rebound-snatch';
                rivalCrasher.actionPhase = uRiv;
                rivalCrasher.ikMode = 'both-ball';
                rivalCrasher.ikBlend = 0.62;
              } else {
                rivalCrasher.action = 'rebound-boxout';
              }
            }
          }
        }
      } else if (t < tInboundEnd) {
        // 阶段 0：底线发球 / 抢板出球 / 转换起动
        const uIn = t / Math.max(0.01, tInboundEnd);
        offPool.forEach((ent, i) => {
          if (ent === plan.inbounder) {
            if (ent === plan.handler) {
              // 抢断一条龙 / 前场板补强起：绝不在回合交界刹车停顿，直接全速向前推进！
              ent.targetPos.lerpVectors(plan.inboundSpot, plan.handlerTopSpot, uIn * 0.35);
              ent.maxSpeed = baseSpeed * 1.15;
              ent.action = 'dribble-run';
            } else {
              ent.targetPos.copy(plan.inboundSpot);
              ent.maxSpeed = 9.5;
              ent.action = 'pass-chest';
            }
          } else if (ent === plan.handler) {
            ent.targetPos.copy(plan.handlerReceiveSpot);
            ent.maxSpeed = baseSpeed;
            ent.action = uIn >= 0.38 ? 'pass-chest' : 'run';
          } else {
            const halfSpot = plan.offHalfCourtSpots[i];
            ent.targetPos.set(
              THREE.MathUtils.lerp(ent.pos.x, halfSpot.x, 0.45),
              0,
              halfSpot.z
            );
            ent.maxSpeed = baseSpeed * 0.95;
          }
        });
        defPool.forEach((ent, i) => {
          ent.targetPos.copy(plan.defHalfCourtSpots[i]);
          ent.maxSpeed = baseSpeed * 0.98;
        });
      } else if (t < tBringUpEnd) {
        // 阶段 1：控球推进过半场 & 阵地落位
        const uBring = (t - tInboundEnd) / Math.max(0.01, tBringUpEnd - tInboundEnd);
        offPool.forEach((ent, i) => {
          if (ent === plan.handler) {
            ent.targetPos.lerpVectors(plan.handlerReceiveSpot, plan.handlerTopSpot, uBring);
            ent.maxSpeed = baseSpeed * 1.12;
            ent.action = 'dribble-run';
          } else if (ent === plan.screener && (plan.playCall === 'pick-and-roll' || plan.playCall === 'horns-set')) {
            ent.targetPos.copy(plan.screenSpot);
            ent.maxSpeed = baseSpeed;
          } else {
            ent.targetPos.copy(plan.offHalfCourtSpots[i]);
            ent.maxSpeed = baseSpeed;
          }
        });
        defPool.forEach((ent, i) => {
          ent.targetPos.copy(plan.defHalfCourtSpots[i]);
          ent.maxSpeed = baseSpeed * 1.02;
        });
      } else if (t < tPlayEnd) {
        // 阶段 2：回合内多拍战术脚本驱动（挡拆换防/沉退/延误夹击 + 强弱侧转移 + 无球掩护 + 快攻三线多打少 + 球星招牌过人！）
        const uPlay = (t - tBringUpEnd) / Math.max(0.01, tPlayEnd - tBringUpEnd);
        const beats = plan.resolvedBeats;
        const beatCount = beats.length;
        const activeBeat =
          beatCount > 0 ? beats[Math.min(beatCount - 1, Math.floor(uPlay * beatCount))] : null;
        const activeBeatIdx = beatCount > 0 ? Math.min(beatCount - 1, Math.floor(uPlay * beatCount)) : -1;
        const uBeat = beatCount > 0 ? Math.max(0, Math.min(1, uPlay * beatCount - activeBeatIdx)) : uPlay;

        if (activeBeat) {
          const bKey = `${ev.index}:${activeBeatIdx}`;
          if (bKey !== lastReportedBeatKey) {
            lastReportedBeatKey = bKey;
            setLiveBeatLabel(activeBeat.label);
          }
        }

        const doingIsoCombo =
          activeBeat
            ? activeBeat.fromEnt === plan.actor && activeBeat.toEnt === plan.actor && activeBeat.type !== 'screen-switch'
            : plan.handler === plan.actor && !plan.ev.assistPlayerId;

        // 1) 进攻 5 人逐拍跑位与传切动作
        offPool.forEach((ent, i) => {
          ent.maxSpeed = baseSpeed * 1.08;
          if (activeBeat) {
            if (activeBeat.type === 'screen-switch') {
              if (ent === activeBeat.fromEnt) {
                ent.targetPos.lerpVectors(activeBeat.fromPos, activeBeat.toPos, uBeat);
                ent.maxSpeed = 11.2;
                ent.action = uBeat > 0.2 ? plan.dribbleAction : 'dribble-run';
                ent.actionPhase = uBeat;
              } else if (ent === activeBeat.helperEnt) {
                if (uBeat < 0.62) {
                  ent.targetPos.set(
                    clampCourtX(activeBeat.fromPos.x + offSign * 0.9),
                    0,
                    clampCourtZ(activeBeat.fromPos.z + (activeBeat.toPos.z >= activeBeat.fromPos.z ? 0.55 : -0.55))
                  );
                  ent.action = 'screen-set';
                  screenRing.position.set(ent.pos.x, 0.055, ent.pos.z);
                  screenRingMat.opacity = 0.72;
                } else {
                  // 挡拆后顺下直插篮下牵制护框人
                  ent.targetPos.set(offSign * (HOOP_X - 2.3), 0, activeBeat.toPos.z * 0.35);
                  ent.maxSpeed = 10.6;
                }
              } else if (ent === plan.actor) {
                ent.targetPos.lerpVectors(plan.actorSetSpot, plan.actorFinishSpot, 0.35);
              } else {
                ent.targetPos.copy(plan.offHalfCourtSpots[i]);
              }
            } else if (activeBeat.type === 'swing-pass') {
              if (ent === activeBeat.fromEnt) {
                ent.targetPos.copy(activeBeat.fromPos);
                ent.action = uBeat >= 0.36 ? 'pass-chest' : 'dribble-run';
                ent.actionPhase = Math.max(0, (uBeat - 0.36) / 0.64);
              } else if (ent === activeBeat.toEnt) {
                ent.targetPos.copy(activeBeat.toPos);
                ent.action = uBeat >= 0.4 ? 'pass-chest' : 'run';
              } else if (ent === plan.actor) {
                // 射手在弱侧潜伏，准备下一拍借无球掩护兜出！
                ent.targetPos.copy(plan.actorSetSpot);
              } else {
                ent.targetPos.copy(plan.offHalfCourtSpots[i]);
              }
            } else if (activeBeat.type === 'pin-down') {
              if (ent === activeBeat.fromEnt) {
                ent.targetPos.copy(activeBeat.fromPos);
                ent.action = uBeat >= 0.4 ? (isAlleyOop ? 'pass-lob' : 'pass-chest') : 'dribble-run';
                ent.actionPhase = Math.max(0, (uBeat - 0.4) / 0.6);
              } else if (ent === activeBeat.helperEnt) {
                ent.targetPos.lerpVectors(plan.actorSetSpot, activeBeat.toPos, 0.42);
                ent.action = 'screen-set';
                screenRing.position.set(ent.pos.x, 0.055, ent.pos.z);
                screenRingMat.opacity = 0.68;
              } else if (ent === activeBeat.toEnt) {
                ent.targetPos.lerpVectors(plan.actorSetSpot, plan.actorFinishSpot, Math.min(1, uBeat * 1.08));
                ent.maxSpeed = 11.4;
                if (uBeat >= 0.55) {
                  const canOop =
                    isAlleyOop &&
                    distanceToHoopMeters(ent.pos.x, ent.pos.z, plan.offenseIsHome) <= RIM_FINISH_MAX_DIST;
                  ent.action = canOop ? plan.dunkAction : 'pass-chest';
                }
              } else {
                ent.targetPos.copy(plan.offHalfCourtSpots[i]);
              }
            } else if (activeBeat.type === 'fastbreak-split') {
              if (ent === activeBeat.fromEnt && ent !== activeBeat.toEnt) {
                ent.targetPos.lerpVectors(activeBeat.fromPos, activeBeat.toPos, Math.min(0.65, uBeat * 0.72));
                ent.maxSpeed = 12.2;
                ent.action = uBeat >= 0.44 ? (isAlleyOop || plan.isDunk ? 'pass-lob' : 'pass-chest') : 'dribble-run';
                ent.actionPhase = Math.max(0, (uBeat - 0.44) / 0.56);
              } else if (ent === activeBeat.toEnt) {
                const prog = plan.isRimFinish || plan.isRimMiss ? uBeat * 0.68 : Math.min(1, uBeat * 1.05);
                ent.targetPos.lerpVectors(activeBeat.fromPos, plan.actorFinishSpot, prog);
                ent.targetPos.z = clampCourtZ(THREE.MathUtils.lerp(plan.actorSetSpot.z, plan.actorFinishSpot.z, prog));
                ent.maxSpeed = 12.4;
                if (ent === activeBeat.fromEnt) {
                  ent.action = uBeat > 0.25 ? plan.dribbleAction : 'dribble-run';
                } else if (uBeat >= 0.52) {
                  const canOop =
                    isAlleyOop &&
                    distanceToHoopMeters(ent.pos.x, ent.pos.z, plan.offenseIsHome) <= RIM_FINISH_MAX_DIST;
                  ent.action = canOop ? plan.dunkAction : 'pass-chest';
                }
              } else if (ent === activeBeat.helperEnt) {
                // 另一翼快下牵制弱侧防守（经典三线快攻）
                const oppFlankZ = plan.actorFinishSpot.z >= 0 ? -4.8 : 4.8;
                ent.targetPos.set(clampCourtX(offSign * (HOOP_X - 3.6)), 0, oppFlankZ);
                ent.maxSpeed = 11.6;
              } else {
                ent.targetPos.copy(plan.offHalfCourtSpots[i]);
              }
            } else if (activeBeat.type === 'post-entry') {
              if (ent === activeBeat.fromEnt && ent !== activeBeat.toEnt) {
                ent.targetPos.copy(activeBeat.fromPos);
                ent.action = uBeat >= 0.44 ? 'pass-chest' : 'dribble-run';
                ent.actionPhase = Math.max(0, (uBeat - 0.44) / 0.56);
              } else if (ent === activeBeat.toEnt) {
                ent.targetPos.copy(plan.actorFinishSpot);
                // 低位张手卡位要球，接球后立刻背身蓄力
                ent.action = uBeat < 0.72 ? 'rebound-boxout' : 'dribble-spin';
                ent.actionPhase = uBeat;
              } else {
                ent.targetPos.copy(plan.offHalfCourtSpots[i]);
              }
            } else {
              // drive-kick / 挡拆突分 / 单挑强突
              if (ent === activeBeat.fromEnt && ent !== activeBeat.toEnt) {
                const driveX = THREE.MathUtils.lerp(activeBeat.fromPos.x, offSign * (HOOP_X - 2.6), Math.min(0.65, uBeat * 0.78));
                ent.targetPos.set(clampCourtX(driveX), 0, activeBeat.fromPos.z * (1 - uBeat * 0.35));
                ent.maxSpeed = 11.4;
                ent.action =
                  uBeat < 0.46
                    ? uBeat > 0.16
                      ? plan.dribbleAction
                      : 'dribble-run'
                    : isAlleyOop || (plan.isDunk && plan.ev.assistPlayerId)
                      ? 'pass-lob'
                      : 'pass-chest';
                ent.actionPhase = uBeat;
              } else if (ent === activeBeat.toEnt) {
                if (doingIsoCombo) {
                  const jukeZ = Math.sin(uBeat * Math.PI * 2) * (plan.dribbleAction === 'dribble-crossover' ? 0.98 : 0.66);
                  const prog = plan.isRimFinish || plan.isRimMiss ? uBeat * 0.62 : Math.min(1, uBeat * 1.08);
                  ent.targetPos.set(
                    THREE.MathUtils.lerp(plan.actorSetSpot.x, plan.actorFinishSpot.x, prog),
                    0,
                    clampCourtZ(THREE.MathUtils.lerp(plan.actorSetSpot.z, plan.actorFinishSpot.z, prog) + jukeZ)
                  );
                  ent.maxSpeed = 11.5;
                  ent.action = uBeat > 0.14 ? plan.dribbleAction : 'dribble-run';
                  ent.actionPhase = Math.max(0, (uBeat - 0.14) / 0.86);
                } else {
                  const prog = plan.isRimFinish || plan.isRimMiss ? uBeat * 0.6 : Math.min(1, uBeat * 1.12);
                  ent.targetPos.lerpVectors(plan.actorSetSpot, plan.actorFinishSpot, prog);
                  ent.maxSpeed = 11.2;
                  if (uBeat >= 0.5) {
                    const canOop =
                      isAlleyOop &&
                      distanceToHoopMeters(ent.pos.x, ent.pos.z, plan.offenseIsHome) <= RIM_FINISH_MAX_DIST;
                    ent.action = canOop ? plan.dunkAction : 'pass-chest';
                  }
                }
              } else {
                const sp = plan.offHalfCourtSpots[i];
                ent.targetPos.set(
                  sp.x + Math.sin(now * 0.002 + i) * 0.35,
                  0,
                  clampCourtZ(sp.z + Math.cos(now * 0.002 + i * 1.3) * 0.45)
                );
              }
            }
          } else {
            // 无脚本兜底：沿用经典阵地走位
            const sp = plan.offHalfCourtSpots[i];
            ent.targetPos.copy(sp);
          }
        });

        // 2) PlayVision 3D 地板虚线战术引导（真正零每帧 GC：原地更新预分配 lineDistance 缓冲）
        if (activeBeat) {
          const lineFrom = activeBeat.fromEnt.pos;
          const lineTo = activeBeat.fromEnt !== activeBeat.toEnt ? activeBeat.toEnt.pos : activeBeat.toPos;
          const distSq = lineFrom.distanceToSquared(lineTo);
          if (distSq > 1.2) {
            showPlayLine = true;
            playLinePos[0] = lineFrom.x;
            playLinePos[1] = 0.058;
            playLinePos[2] = lineFrom.z;
            playLinePos[3] = lineTo.x;
            playLinePos[4] = 0.058;
            playLinePos[5] = lineTo.z;
            playLineGeo.attributes.position.needsUpdate = true;
            playLineDist[0] = 0;
            playLineDist[1] = Math.sqrt(distSq);
            playLineDistAttr.needsUpdate = true;
            playLineMat.color.setHex(
              activeBeat.type === 'fastbreak-split'
                ? 0x38bdf8
                : activeBeat.type === 'screen-switch'
                  ? 0xf59e0b
                  : 0xfacc15
            );
            playLineMat.opacity = 0.74;
          }
        }

        // 3) 防守 5 人实时战术反应（无限换防 / 延误夹击 / 沉退护筐 / 2-3联防整体横移 / 收缩禁区）
        const isPnRBeat = activeBeat?.type === 'screen-switch';
        const ballCarrierForDef = activeBeat ? activeBeat.fromEnt : plan.actor;
        defPool.forEach((ent, i) => {
          ent.maxSpeed = baseSpeed * 1.06;
          if (plan.defenseScheme === 'zone-2-3') {
            const baseZone = plan.defHalfCourtSpots[i];
            const shiftZ = clampCourtZ(baseZone.z + ballCarrierForDef.pos.z * 0.32);
            ent.targetPos.set(baseZone.x, 0, shiftZ);
            ent.action = 'defense-slide';
            return;
          }

          if (isPnRBeat && plan.defenseScheme === 'switch-everything' && uBeat > 0.38) {
            // 无限换防：掩护防守人果断换防持球人，原主防人顺势换防顺下内线！
            if (ent === plan.screenerDef) {
              ent.targetPos.set(
                clampCourtX(ballCarrierForDef.pos.x + offSign * 0.95),
                0,
                ballCarrierForDef.pos.z
              );
              ent.maxSpeed = 11.4;
              ent.action = 'defense-slide';
              return;
            }
            if (ent === plan.primaryDef && activeBeat?.helperEnt) {
              ent.targetPos.set(
                clampCourtX(activeBeat.helperEnt.pos.x + offSign * 0.9),
                0,
                activeBeat.helperEnt.pos.z
              );
              ent.action = 'defense-slide';
              return;
            }
          } else if (isPnRBeat && plan.defenseScheme === 'blitz-pnr') {
            // 延误夹击：双人高压包夹持球人！
            if (ent === plan.primaryDef || ent === plan.screenerDef) {
              const sideOff = ent === plan.primaryDef ? -0.65 : 0.65;
              ent.targetPos.set(
                clampCourtX(ballCarrierForDef.pos.x + offSign * 0.82),
                0,
                clampCourtZ(ballCarrierForDef.pos.z + sideOff)
              );
              ent.maxSpeed = 11.6;
              ent.action = 'defense-slide';
              return;
            }
          }

          if (ent === plan.primaryDef) {
            const dx = plan.hoopPos.x - plan.actor.pos.x;
            const dz = plan.hoopPos.z - plan.actor.pos.z;
            const dl = Math.hypot(dx, dz) || 1;
            const ankleBroken = plan.hasAnkleBreaker && uPlay > 0.42 && uPlay < 0.92;
            if (ankleBroken) {
              if (!ankleBreakFired) {
                ankleBreakFired = true;
                onAnkleBreakRef.current?.(ev.index);
                shockRing.position.set(ent.pos.x, 0.06, ent.pos.z);
                shockMat.color.setHex(0x38bdf8);
                shockMat.opacity = 0.72;
                shockRing.scale.set(0.35, 0.35, 1);
                const dName = (ev.defenderName ?? '防守人').split('·').pop();
                const starPrefix = plan.actor.sigProfile.signatureTag
                  ? `🌟 ${plan.actor.sigProfile.signatureTag} · `
                  : '';
                setCallout({
                  text:
                    plan.dribbleAction === 'dribble-spin'
                      ? `${starPrefix}🌀 360° 陀螺转身甩开 ${dName}`
                      : `${starPrefix}⚡ 脚踝终结晃飞 ${dName} 重心`,
                  tone: 'cyan',
                });
              }
              const stumbleSide = plan.actor.pos.z >= 0 ? -1 : 1;
              ent.targetPos.set(
                clampCourtX(plan.actor.pos.x + (dx / dl) * 1.55),
                0,
                clampCourtZ(plan.actor.pos.z + stumbleSide * 1.35)
              );
              ent.maxSpeed = 6.2;
              ent.action = 'stumble';
              ent.actionPhase = (uPlay - 0.42) / 0.5;
            } else {
              ent.targetPos.set(
                clampCourtX(plan.actor.pos.x + (dx / dl) * 1.05),
                0,
                clampCourtZ(plan.actor.pos.z + (dz / dl) * 1.05)
              );
              ent.action = 'defense-slide';
            }
          } else if (ent === plan.rimProtector) {
            const dropDepth =
              plan.defenseScheme === 'drop-coverage' || plan.defenseScheme === 'pack-paint' ? 1.65 : 2.15;
            ent.targetPos.set(offSign * (HOOP_X - dropDepth), 0, plan.actor.pos.z * 0.25);
            ent.action = 'defense-slide';
          } else {
            ent.targetPos.copy(plan.defHalfCourtSpots[i]);
          }
        });
      } else {
        // 阶段 3 & 4：精细多拍暴扣 / 欧洲步拉杆上篮 / 排球大帽 / 投篮卡位双臂 IK 抢板 / 生断反击！
        const uAct = (t - tPlayEnd) / Math.max(0.01, 1 - tPlayEnd);
        if (plan.isSteal || plan.isTurnover) {
          if (t < tImpact) {
            plan.actor.targetPos.copy(plan.actorFinishSpot);
            plan.actor.action = 'dribble-run';
            plan.primaryDef.targetPos.copy(plan.actor.pos);
            plan.primaryDef.maxSpeed = 11.4;
            plan.primaryDef.action = 'defense-slide';
            plan.primaryDef.ikMode = 'right-ball';
            plan.primaryDef.ikBlend = 0.72;
          } else {
            const stealer = findEntityById(defPool, plan.ev.stealPlayerId, 0);
            // 抢断后直接冲向模拟引擎给出的权威 endCourtX/Y（与下一回合 startCourtX/Y 严丝合缝咬合！）
            const stealRunX =
              plan.ev.endCourtX !== undefined
                ? clampCourtX(toWorldX(plan.ev.endCourtX))
                : clampCourtX(stealer.pos.x - offSign * 3.8);
            const stealRunZ =
              plan.ev.endCourtY !== undefined
                ? clampCourtZ(toWorldZ(plan.ev.endCourtY))
                : stealer.pos.z * 0.72;
            stealer.targetPos.set(stealRunX, 0, stealRunZ);
            stealer.maxSpeed = 11.8;
            stealer.action = 'dribble-run';
            plan.actor.targetPos.set(clampCourtX(stealRunX + offSign * 1.8), 0, stealRunZ);
            plan.actor.maxSpeed = 9.5;
            if (t < tImpact + 0.14) {
              plan.actor.action = 'stumble';
              plan.actor.actionPhase = (t - tImpact) / 0.14;
            }
          }
        } else if (plan.isRimFinish) {
          const rivalPool = offPool.includes(plan.rebounder) ? defPool : offPool;
          const rivalBig =
            rivalPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? rivalPool[4];

          if (t < tImpact) {
            const uDrive = (t - tPlayEnd) / Math.max(0.01, tImpact - tPlayEnd);
            // 帧率与倍速无关的运动学硬包络（1x–12x 任意倍速下均保证 uDrive=0.44 前杀入油漆区 ≤2.3m，uDrive=0.74 出手点 ≤1.45m！）
            if (uDrive < 0.44) {
              const uApproach = uDrive / 0.44;
              plan.actor.targetPos.copy(plan.actorGatherSpot);
              const pullFactor = Math.min(0.85, 0.3 + uApproach * 0.55);
              plan.actor.pos.x = THREE.MathUtils.lerp(plan.actor.pos.x, plan.actorGatherSpot.x, pullFactor);
              plan.actor.pos.z = THREE.MathUtils.lerp(plan.actor.pos.z, plan.actorGatherSpot.z, pullFactor);
            } else {
              const uFinish = (uDrive - 0.44) / 0.56;
              if ((plan.isLayup || plan.isRimMiss) && isEuroStep) {
                const euroSway = uFinish < 0.48 ? Math.sin((uFinish / 0.48) * Math.PI * 1.5) * 0.75 : 0;
                plan.actor.targetPos.set(
                  plan.actorFinishSpot.x,
                  0,
                  clampCourtZ(plan.actorFinishSpot.z + euroSway)
                );
              } else {
                plan.actor.targetPos.copy(plan.actorFinishSpot);
              }
              const finishPull = Math.min(0.92, 0.45 + uFinish * 0.5);
              plan.actor.pos.x = THREE.MathUtils.lerp(plan.actor.pos.x, plan.actor.targetPos.x, finishPull);
              plan.actor.pos.z = THREE.MathUtils.lerp(plan.actor.pos.z, plan.actor.targetPos.z, finishPull);
            }
            // 硬距离包络校验：防止 12x 极速跳帧导致球员还停在三分线外就进入起跳拍
            const envelopeMaxDist = THREE.MathUtils.lerp(4.6, 1.4, Math.min(1, uDrive / 0.72));
            const curHoopDist = distanceToHoopMeters(plan.actor.pos.x, plan.actor.pos.z, plan.offenseIsHome);
            if (curHoopDist > envelopeMaxDist) {
              const frac = envelopeMaxDist / Math.max(0.01, curHoopDist);
              plan.actor.pos.x = THREE.MathUtils.lerp(plan.actorFinishSpot.x, plan.actor.pos.x, frac * 0.65);
              plan.actor.pos.z = THREE.MathUtils.lerp(plan.actorFinishSpot.z, plan.actor.pos.z, frac * 0.65);
            }
            plan.actor.maxSpeed = 13.5;

            const actorDistToHoop = distanceToHoopMeters(
              plan.actor.pos.x,
              plan.actor.pos.z,
              plan.offenseIsHome
            );
            // 铁律门禁：仅当球员已真实杀入篮下终结半径（≤ 2.55m）且进入合球起跳拍后，才允许播放上篮/扣篮动作与离地起跳！
            const insideFinishRadius = actorDistToHoop <= RIM_FINISH_MAX_DIST && uDrive >= 0.38;

            if (!insideFinishRadius) {
              plan.actor.jumpY = 0;
              plan.actor.action = uDrive > 0.16 ? plan.dribbleAction : 'dribble-run';
              plan.actor.actionPhase = uDrive / 0.38;
            } else if (plan.isDunk) {
              const uAir = Math.max(0, (uDrive - 0.38) / 0.62);
              const leapHeight = isAlleyOop ? 2.22 : plan.dunkAction === 'dunk-windmill' ? 2.12 : 2.02;
              plan.actor.jumpY = Math.sin(uAir * Math.PI * 0.88) * leapHeight;
              plan.actor.action = plan.dunkAction;
              plan.actor.actionPhase = 0.2 + uAir * 0.68;
            } else {
              const uAir = Math.max(0, (uDrive - 0.38) / 0.62);
              const leapHeight = plan.isBlock ? 1.38 : 1.44;
              plan.actor.jumpY = Math.sin(uAir * Math.PI * 0.88) * leapHeight;
              plan.actor.action = plan.isBlock ? 'layup-scoop' : plan.layupAction;
              plan.actor.actionPhase = 0.24 + uAir * 0.64;
            }

            if (plan.isBlock) {
              plan.rimProtector.targetPos.set(
                plan.hoopPos.x - offSign * 0.92,
                0,
                plan.actor.pos.z * 0.42
              );
              plan.rimProtector.maxSpeed = 12.5;
              if (uDrive < 0.38) {
                plan.rimProtector.action = 'block-load';
                plan.rimProtector.actionPhase = uDrive / 0.38;
              } else {
                const uBlk = (uDrive - 0.38) / 0.62;
                plan.rimProtector.jumpY = Math.sin(uBlk * Math.PI * 0.85) * 2.18;
                plan.rimProtector.action = 'block-swat';
                plan.rimProtector.actionPhase = uBlk * 0.72;
                plan.rimProtector.ikMode = 'right-ball';
                plan.rimProtector.ikBlend = Math.min(0.92, uBlk * 1.25);
              }
            } else {
              plan.primaryDef.action = insideFinishRadius ? 'block-swat' : 'defense-slide';
              plan.primaryDef.actionPhase = insideFinishRadius
                ? Math.max(0, (uDrive - 0.38) / 0.62) * 0.48
                : 0;
              if (insideFinishRadius && uDrive > 0.48) {
                plan.primaryDef.jumpY = Math.sin(((uDrive - 0.48) / 0.52) * Math.PI) * 1.12;
              }
            }
          } else if (plan.isBlock) {
            const uBlkPost = (t - tImpact) / Math.max(0.01, 1 - tImpact);
            plan.rimProtector.jumpY = uBlkPost < 0.25 ? (1 - uBlkPost / 0.25) * 0.95 : 0;
            plan.rimProtector.action = uBlkPost < 0.16 ? 'block-swat' : 'block-land';
            plan.rimProtector.actionPhase = uBlkPost < 0.16 ? 0.75 + uBlkPost * 1.5 : (uBlkPost - 0.16) / 0.84;

            if (uBlkPost < 0.45) {
              plan.actor.action = 'stumble';
              plan.actor.actionPhase = uBlkPost / 0.45;
            }

            plan.rebounder.targetPos.copy(plan.reboundLandPos);
            plan.rebounder.maxSpeed = 12.0;
            if (uBlkPost < 0.68) {
              const uPick = uBlkPost / 0.68;
              plan.rebounder.jumpY = Math.sin(uPick * Math.PI) * 0.95;
              plan.rebounder.action = 'rebound-snatch';
              plan.rebounder.actionPhase = uPick;
              plan.rebounder.ikMode = 'both-ball';
              plan.rebounder.ikBlend = 0.85;
            } else {
              plan.rebounder.action = 'rebound-chin';
              plan.rebounder.actionPhase = (uBlkPost - 0.68) / 0.32;
            }
          } else if (plan.isRimMiss) {
            // 篮下上篮偏出打铁：双大个高跃拼抢篮板！
            const uReb = (t - tImpact) / Math.max(0.01, 1 - tImpact);
            plan.rebounder.targetPos.copy(plan.reboundLandPos);
            plan.rebounder.maxSpeed = 12.4;
            if (uReb < 0.68) {
              const uAir = uReb / 0.68;
              plan.rebounder.jumpY = Math.sin(uAir * Math.PI) * 1.48;
              plan.rebounder.action = 'rebound-snatch';
              plan.rebounder.actionPhase = uAir;
              plan.rebounder.ikMode = 'both-ball';
              plan.rebounder.ikBlend = Math.min(0.95, 0.4 + uAir * 0.75);
            } else {
              plan.rebounder.action = 'rebound-chin';
              plan.rebounder.actionPhase = (uReb - 0.68) / 0.32;
            }
            if (rivalBig && rivalBig !== plan.rebounder) {
              rivalBig.targetPos.set(
                clampCourtX(plan.reboundLandPos.x - offSign * 0.65),
                0,
                clampCourtZ(plan.reboundLandPos.z + (plan.reboundLandPos.z >= 0 ? -0.65 : 0.65))
              );
              rivalBig.maxSpeed = 11.0;
              rivalBig.action = uReb < 0.66 ? 'rebound-snatch' : 'rebound-boxout';
            }
          } else {
            // 暴扣/上篮命中下落 -> 落地缓冲 -> 庆祝 + 对方底线发球
            const postT = (t - tImpact) / Math.max(0.01, 1 - tImpact);
            if (plan.isDunk) {
              if (postT < 0.35) {
                plan.actor.jumpY = (1 - postT / 0.35) * 0.85;
                plan.actor.action = plan.dunkAction;
                plan.actor.actionPhase = 0.86 + (postT / 0.35) * 0.14;
              } else if (postT < 0.85) {
                plan.actor.action = 'celebrate';
                plan.actor.actionPhase = (postT - 0.35) / 0.5;
              }
            } else if (postT < 0.32) {
              plan.actor.jumpY = (1 - postT / 0.32) * 0.45;
              plan.actor.action = plan.layupAction;
              plan.actor.actionPhase = 0.84 + (postT / 0.32) * 0.16;
            }
            const nextInbounder = defPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? defPool[4];
            nextInbounder.targetPos.set(offSign * 13.1, 0, 0.9);
            nextInbounder.maxSpeed = 8.8;
          }
        } else if (plan.isMidBlock) {
          // 中距离跳投被封盖：严格在模拟引擎真实中投位置起跳与封盖，绝不瞬移至篮下！
          if (t < tImpact) {
            const uMid = (t - tPlayEnd) / Math.max(0.01, tImpact - tPlayEnd);
            plan.actor.targetPos.copy(plan.actorFinishSpot);
            plan.actor.pos.x = THREE.MathUtils.lerp(plan.actor.pos.x, plan.actorFinishSpot.x, 0.45);
            plan.actor.pos.z = THREE.MathUtils.lerp(plan.actor.pos.z, plan.actorFinishSpot.z, 0.45);
            plan.actor.action = plan.shotAction;
            plan.actor.actionPhase = uMid;
            plan.actor.jumpY = uMid > 0.25 ? Math.sin(((uMid - 0.25) / 0.75) * Math.PI * 0.85) * 0.92 : 0;

            plan.rimProtector.targetPos.set(
              clampCourtX(plan.actor.pos.x + offSign * 0.78),
              0,
              plan.actor.pos.z
            );
            plan.rimProtector.pos.x = THREE.MathUtils.lerp(plan.rimProtector.pos.x, plan.actor.pos.x + offSign * 0.78, 0.38);
            plan.rimProtector.pos.z = THREE.MathUtils.lerp(plan.rimProtector.pos.z, plan.actor.pos.z, 0.38);
            plan.rimProtector.action = uMid > 0.3 ? 'block-swat' : 'block-load';
            plan.rimProtector.jumpY = uMid > 0.3 ? Math.sin(((uMid - 0.3) / 0.7) * Math.PI * 0.88) * 1.45 : 0;
            plan.rimProtector.ikMode = 'right-ball';
            plan.rimProtector.ikBlend = uMid > 0.3 ? 0.88 : 0.2;
          } else {
            const uBlkPost = (t - tImpact) / Math.max(0.01, 1 - tImpact);
            plan.rimProtector.action = uBlkPost < 0.2 ? 'block-swat' : 'block-land';
            plan.rebounder.targetPos.copy(plan.reboundLandPos);
            plan.rebounder.maxSpeed = 12.0;
            plan.rebounder.action = uBlkPost < 0.68 ? 'rebound-snatch' : 'rebound-chin';
          }
        } else if (plan.isShotPlay) {
          const uFlight = Math.max(0, Math.min(1, (t - tPlayEnd) / Math.max(0.01, tImpact - tPlayEnd)));
          const rivalPool = offPool.includes(plan.rebounder) ? defPool : offPool;
          const rivalBig =
            rivalPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? rivalPool[4];

          if (t < tImpact) {
            if (isStepback || isFadeaway) {
              const hopBack = Math.min(1, uFlight * 2.2) * (isStepback ? 0.85 : 0.55);
              plan.actor.targetPos.set(
                clampCourtX(plan.actorFinishSpot.x - offSign * hopBack),
                0,
                plan.actorFinishSpot.z
              );
            } else {
              plan.actor.targetPos.copy(plan.actorFinishSpot);
            }
            // 起跳合球瞬间（uFlight < 0.20）精确收敛至模拟引擎真实投篮落点，确保三分严格在弧外、Sim↔3D 零漂移！
            if (!plan.shotReleaseCaptured) {
              const alignAlpha = uFlight >= 0.16 ? 1.0 : Math.min(0.88, 0.48 + uFlight * 2.5);
              plan.actor.pos.x = THREE.MathUtils.lerp(plan.actor.pos.x, plan.actor.targetPos.x, alignAlpha);
              plan.actor.pos.z = THREE.MathUtils.lerp(plan.actor.pos.z, plan.actor.targetPos.z, alignAlpha);
            }
            const releaseWindow = plan.actor.sigProfile.fastRelease ? 0.5 : 0.62;
            if (uFlight < releaseWindow) {
              const uJump = uFlight / releaseWindow;
              plan.actor.jumpY = uJump > 0.16 && uJump < 0.82
                ? Math.sin(((uJump - 0.16) / 0.66) * Math.PI) * (isFadeaway ? 0.98 : 0.84)
                : 0;
              plan.actor.action = plan.shotAction;
              plan.actor.actionPhase = uJump;
            }
            plan.primaryDef.targetPos.set(
              clampCourtX(plan.actor.pos.x + offSign * 0.95),
              0,
              plan.actor.pos.z
            );
            if (uFlight < 0.58) {
              const uDef = uFlight / 0.58;
              plan.primaryDef.jumpY = Math.sin(uDef * Math.PI) * 0.78;
              plan.primaryDef.action = 'block-swat';
              plan.primaryDef.actionPhase = uDef * 0.45;
            }
            // 球飞行在空中时，篮下双大个提前进入低重心「卡位顶人（Box-Out Seal）」！
            plan.rebounder.targetPos.copy(plan.reboundLandPos);
            plan.rebounder.maxSpeed = 10.8;
            if (uFlight > 0.35) plan.rebounder.action = 'rebound-boxout';
            if (rivalBig && rivalBig !== plan.rebounder) {
              rivalBig.targetPos.set(
                clampCourtX(plan.reboundLandPos.x - offSign * 0.68),
                0,
                clampCourtZ(plan.reboundLandPos.z + (plan.reboundLandPos.z >= 0 ? -0.68 : 0.68))
              );
              rivalBig.maxSpeed = 10.4;
              if (uFlight > 0.35) rivalBig.action = 'rebound-boxout';
            }
          } else if (!plan.isMake) {
            // 30% 充裕打铁抢板大戏：双大个高跃空中对抗 + 双臂 2-Bone IK 精准夹球 + 落地撑肘下巴护球！
            const uReb = (t - tImpact) / Math.max(0.01, 1 - tImpact);
            plan.rebounder.targetPos.copy(plan.reboundLandPos);
            plan.rebounder.maxSpeed = 12.4;
            if (uReb < 0.68) {
              const uAir = uReb / 0.68;
              plan.rebounder.jumpY = Math.sin(uAir * Math.PI) * 1.48;
              plan.rebounder.action = 'rebound-snatch';
              plan.rebounder.actionPhase = uAir;
              plan.rebounder.ikMode = 'both-ball';
              plan.rebounder.ikBlend = Math.min(0.95, 0.4 + uAir * 0.75);
            } else {
              plan.rebounder.action = 'rebound-chin';
              plan.rebounder.actionPhase = (uReb - 0.68) / 0.32;
            }

            if (rivalBig && rivalBig !== plan.rebounder) {
              rivalBig.targetPos.set(
                clampCourtX(plan.reboundLandPos.x - offSign * 0.65),
                0,
                clampCourtZ(plan.reboundLandPos.z + (plan.reboundLandPos.z >= 0 ? -0.65 : 0.65))
              );
              rivalBig.maxSpeed = 11.0;
              if (uReb > 0.06 && uReb < 0.66) {
                const uRiv = (uReb - 0.06) / 0.6;
                rivalBig.jumpY = Math.sin(uRiv * Math.PI) * 0.96;
                rivalBig.action = 'rebound-snatch';
                rivalBig.actionPhase = uRiv;
                rivalBig.ikMode = 'both-ball';
                rivalBig.ikBlend = 0.68;
              } else {
                rivalBig.action = 'rebound-boxout';
              }
            }
          } else {
            if (t < tImpact + 0.16 && (ev.points === 3 || ev.isHighlight)) {
              plan.actor.action = 'celebrate';
            }
            const nextInbounder = defPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? defPool[4];
            nextInbounder.targetPos.set(offSign * 13.1, 0, 0.8);
            nextInbounder.maxSpeed = 8.6;
          }
        } else if (uAct > 0) {
          plan.actor.targetPos.copy(plan.actorFinishSpot);
        }
      }

      // 2. 连续物理 Steering 子步积分（暂停且已完成半场预览后真正定格，不再漂移！）
      const isPausedFrozen = !playingRef.current && phaseElapsedSec >= plan.durationSec * 0.45;
      const simStepTotal = playingRef.current ? dtSim : isPausedFrozen ? 0 : dtSec * 0.7;
      if (simStepTotal > 0) {
        const subSteps = Math.max(1, Math.min(6, Math.ceil(simStepTotal / 0.024)));
        const subDt = simStepTotal / subSteps;
        for (let s = 0; s < subSteps; s++) {
          for (const ent of allEntities) {
            ent.maxSpeed = Math.max(7.2, ent.maxSpeed) * sprintBoost;
          }
          stepSteering(subDt);
          for (const ent of allEntities) {
            ent.maxSpeed /= sprintBoost;
          }
        }
      }

      // Pass 2：先步进 17 关节弹簧骨骼与手部世界挂点（让扣篮/上篮/转身/护球时篮球 100% 粘合真实手掌！）
      stepAllRigFK(dtSec, now * 0.001, plan, effScale, isPausedFrozen);

      // 3. 连续篮球运动学（手掌挂点精准驱动，零瞬移！）
      if (plan.isInjury) {
        ballMesh.position.set(plan.actor.pos.x + offSign * 0.5, 0.25, plan.actor.pos.z + 0.4);
        if (t >= 0.5 && !impactFired) {
          impactFired = true;
          onImpactRef.current?.(ev.index);
        }
      } else if (plan.isFreeThrow) {
        const ft1Result = ev.ftResults ? ev.ftResults[0] : (ev.points >= 2 ? 1 : ev.points === 1 ? 1 : 0);
        const ft2Result = ev.ftResults ? ev.ftResults[1] : (ev.reboundPlayerId ? 0 : ev.points >= 1 ? 1 : 0);
        const defInBonus = plan.offenseIsHome ? ev.homeInBonus : ev.awayInBonus;
        if (t < 0.24) {
          setBallDribble(plan.actor, phaseElapsedSec, offSign, 'dribble-run');
        } else if (t < 0.48) {
          if (!foulWhistleFired) {
            foulWhistleFired = true;
            onFoulWhistleRef.current?.(ev.index);
            foulRing.position.set(plan.primaryDef.pos.x, 0.065, plan.primaryDef.pos.z);
            foulRing.scale.set(0.65, 0.65, 1);
            foulRingMat.opacity = 0.95;
            triggerSparkBurst(
              scratchStealOrigin.set(plan.primaryDef.pos.x, 1.35, plan.primaryDef.pos.z),
              0xef4444,
              0.8
            );
            const fName = (ev.foulPlayerName ?? ev.defenderName ?? '防守人').split('·').pop();
            const fTag = ev.fouledOutPlayerId
              ? `🚨 6犯毕业！${fName} 领满犯规离场 · 两罚`
              : `🚨 吹哨犯规！${fName} 第${ev.foulCountAfter ?? 1}犯${defInBonus ? '（BONUS）' : ''} · 站上罚球线`;
            setCallout({ text: fTag, tone: 'red' });
          }
          setBallDribble(plan.actor, phaseElapsedSec, offSign, 'dribble-run');
        } else if (t < 0.61) {
          showArc = true;
          const fT1 = (t - 0.48) / 0.13;
          plan.actor.rig.rightHandSocket.getWorldPosition(scratchPassFrom);
          scratchPassFrom.y = Math.max(1.95, scratchPassFrom.y);
          scratchCtrl.set((scratchPassFrom.x + plan.hoopPos.x) / 2, 4.65, 0);
          const inv = 1 - fT1;
          ballMesh.position.set(
            inv * inv * scratchPassFrom.x + 2 * inv * fT1 * scratchCtrl.x + fT1 * fT1 * plan.hoopPos.x,
            inv * inv * scratchPassFrom.y + 2 * inv * fT1 * scratchCtrl.y + fT1 * fT1 * plan.hoopPos.y,
            inv * inv * scratchPassFrom.z + 2 * inv * fT1 * scratchCtrl.z + fT1 * fT1 * plan.hoopPos.z
          );
          ballMesh.rotation.z -= offSign * dtSec * 12;
          for (let i = 0; i < ARC_POINTS; i++) {
            const u = (i / (ARC_POINTS - 1)) * fT1;
            const iu = 1 - u;
            arcPositions[i * 3] = iu * iu * scratchPassFrom.x + 2 * iu * u * scratchCtrl.x + u * u * plan.hoopPos.x;
            arcPositions[i * 3 + 1] = iu * iu * scratchPassFrom.y + 2 * iu * u * scratchCtrl.y + u * u * plan.hoopPos.y;
            arcPositions[i * 3 + 2] = iu * iu * scratchPassFrom.z + 2 * iu * u * scratchCtrl.z + u * u * plan.hoopPos.z;
          }
          arcGeo.attributes.position.needsUpdate = true;
          arcMat.color.setHex(0xe5c158);
          arcMat.opacity = 0.72;
        } else if (t < 0.72) {
          if (!ft1Fired) {
            ft1Fired = true;
            onFreeThrowShotRef.current?.(ev.index, ft1Result === 1);
            if (ft1Result === 1) {
              if (plan.offenseIsHome) rightNetSwish = 1.0;
              else leftNetSwish = 1.0;
              triggerSparkBurst(plan.hoopPos, 0x3fd085, 0.7);
              setCallout({ text: `✓ 第 1 罚空心命中！（+1 分）`, tone: 'green' });
            } else {
              if (plan.offenseIsHome) rightRimFlex = 0.7;
              else leftRimFlex = 0.7;
              triggerSparkBurst(plan.hoopPos, 0xf06060, 0.55);
              setCallout({ text: `✕ 第 1 罚砸筐偏出！准备第 2 罚`, tone: 'orange' });
            }
          }
          const uPrep2 = (t - 0.61) / 0.11;
          if (uPrep2 < 0.45) {
            ballMesh.position.set(
              plan.hoopPos.x,
              THREE.MathUtils.lerp(HOOP_Y, 0.8, uPrep2 / 0.45),
              plan.hoopPos.z
            );
          } else {
            setBallDribble(plan.actor, phaseElapsedSec, offSign, 'dribble-run');
          }
        } else if (t < tImpact) {
          showArc = true;
          const fT2 = (t - 0.72) / Math.max(0.01, tImpact - 0.72);
          plan.actor.rig.rightHandSocket.getWorldPosition(scratchPassFrom);
          scratchPassFrom.y = Math.max(1.95, scratchPassFrom.y);
          scratchCtrl.set((scratchPassFrom.x + plan.hoopPos.x) / 2, 4.65, 0);
          const inv = 1 - fT2;
          ballMesh.position.set(
            inv * inv * scratchPassFrom.x + 2 * inv * fT2 * scratchCtrl.x + fT2 * fT2 * plan.hoopPos.x,
            inv * inv * scratchPassFrom.y + 2 * inv * fT2 * scratchCtrl.y + fT2 * fT2 * plan.hoopPos.y,
            inv * inv * scratchPassFrom.z + 2 * inv * fT2 * scratchCtrl.z + fT2 * fT2 * plan.hoopPos.z
          );
          ballMesh.rotation.z -= offSign * dtSec * 12;
          for (let i = 0; i < ARC_POINTS; i++) {
            const u = (i / (ARC_POINTS - 1)) * fT2;
            const iu = 1 - u;
            arcPositions[i * 3] = iu * iu * scratchPassFrom.x + 2 * iu * u * scratchCtrl.x + u * u * plan.hoopPos.x;
            arcPositions[i * 3 + 1] = iu * iu * scratchPassFrom.y + 2 * iu * u * scratchCtrl.y + u * u * plan.hoopPos.y;
            arcPositions[i * 3 + 2] = iu * iu * scratchPassFrom.z + 2 * iu * u * scratchCtrl.z + u * u * plan.hoopPos.z;
          }
          arcGeo.attributes.position.needsUpdate = true;
          arcMat.color.setHex(0xe5c158);
          arcMat.opacity = 0.75;
        } else {
          if (!impactFired) {
            impactFired = true;
            onImpactRef.current?.(ev.index);
            const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
            stadium.updateJumbotron(ev.awayScore, ev.homeScore, qLbl, ev.clockStr);
            if (ft2Result === 1) {
              if (plan.offenseIsHome) rightNetSwish = 1.0;
              else leftNetSwish = 1.0;
              triggerSparkBurst(plan.hoopPos, 0xfacc15, 0.85);
              setCallout({
                text: ev.points === 2 ? `✓ 两罚全中（+2 分）` : `✓ 第 2 罚命中（两罚一中）`,
                tone: 'gold',
              });
            } else {
              if (plan.offenseIsHome) rightRimFlex = 0.85;
              else leftRimFlex = 0.85;
              triggerSparkBurst(plan.hoopPos, 0xf06060, 0.65);
              reboundRing.position.set(plan.reboundLandPos.x, 0.062, plan.reboundLandPos.z);
              reboundRing.scale.set(0.6, 0.6, 1);
              reboundRingMat.color.setHex(ev.reboundType === 'offensive' ? 0xf97316 : 0x38bdf8);
              reboundRingMat.opacity = 0.92;
              const rName = (ev.rebounderName ?? '内线').split('·').pop();
              setCallout({
                text:
                  ev.reboundType === 'offensive'
                    ? `🔥 第 2 罚偏出！${rName} 冲抢前场板（14s）`
                    : `💪 第 2 罚偏出！${rName} 高跃保护后场篮板`,
                tone: ev.reboundType === 'offensive' ? 'orange' : 'cyan',
              });
            }
          }
          const postT = (t - tImpact) / Math.max(0.01, 1 - tImpact);
          if (ft2Result === 0 && plan.ev.reboundPlayerId) {
            plan.rebounder.rig.leftHandSocket.getWorldPosition(scratchHandL);
            plan.rebounder.rig.rightHandSocket.getWorldPosition(scratchHandR);
            scratchHandMid.addVectors(scratchHandL, scratchHandR).multiplyScalar(0.5);
            const grabT = Math.min(1, postT / 0.72);
            if (grabT < 1) {
              scratchPassFrom.set(plan.hoopPos.x, HOOP_Y, plan.hoopPos.z);
              setBallArc(scratchPassFrom, scratchHandMid, grabT, 1.45, ballMesh.position);
            } else {
              ballMesh.position.copy(scratchHandMid);
            }
          } else {
            ballMesh.position.set(
              plan.hoopPos.x,
              THREE.MathUtils.lerp(HOOP_Y, 0.3, Math.min(1, postT * 1.4)),
              plan.hoopPos.z
            );
          }
        }
      } else if (t < tInboundEnd) {
        const uIn = t / Math.max(0.01, tInboundEnd);
        if (plan.inbounder === plan.handler) {
          setBallDribble(plan.handler, phaseElapsedSec, offSign, 'dribble-run');
        } else if (uIn < 0.38) {
          const uPick = uIn / 0.38;
          plan.inbounder.rig.rightHandSocket.getWorldPosition(scratchPassTo);
          setBallArc(plan.prevBallStartPos, scratchPassTo, uPick, 0.35, ballMesh.position);
        } else {
          const uPass = (uIn - 0.38) / 0.62;
          plan.inbounder.rig.rightHandSocket.getWorldPosition(scratchPassFrom);
          plan.handler.rig.rightHandSocket.getWorldPosition(scratchPassTo);
          setBallArc(scratchPassFrom, scratchPassTo, uPass, plan.isFastBreak ? 1.35 : 0.65, ballMesh.position);
        }
      } else if (t < tBringUpEnd) {
        setBallDribble(plan.handler, phaseElapsedSec, offSign, 'dribble-run');
      } else if (t < tPlayEnd) {
        const uPlay = (t - tBringUpEnd) / Math.max(0.01, tPlayEnd - tBringUpEnd);
        const beats = plan.resolvedBeats;
        if (beats.length > 0) {
          const bIdx = Math.min(beats.length - 1, Math.floor(uPlay * beats.length));
          const uBeat = Math.max(0, Math.min(1, uPlay * beats.length - bIdx));
          const beat = beats[bIdx];
          if (beat.type === 'screen-switch' || beat.fromEnt === beat.toEnt) {
            setBallDribble(
              beat.fromEnt,
              phaseElapsedSec,
              offSign,
              uBeat > 0.16 ? plan.dribbleAction : 'dribble-run'
            );
          } else {
            const passStart = beat.type === 'swing-pass' ? 0.36 : 0.44;
            const passEnd = beat.type === 'swing-pass' ? 0.86 : 0.94;
            if (uBeat < passStart) {
              setBallDribble(
                beat.fromEnt,
                phaseElapsedSec,
                offSign,
                uBeat > 0.15 ? plan.dribbleAction : 'dribble-run'
              );
            } else if (uBeat < passEnd) {
              const uPass = (uBeat - passStart) / Math.max(0.01, passEnd - passStart);
              beat.fromEnt.rig.rightHandSocket.getWorldPosition(scratchPassFrom);
              beat.toEnt.rig.rightHandSocket.getWorldPosition(scratchPassTo);
              const isLob =
                bIdx === beats.length - 1 &&
                (isAlleyOop || (plan.isDunk && Boolean(plan.ev.assistPlayerId)));
              const lift = isLob ? 2.95 : beat.type === 'fastbreak-split' ? 1.25 : 0.72;
              setBallArc(scratchPassFrom, scratchPassTo, uPass, lift, ballMesh.position);
            } else {
              beat.toEnt.rig.rightHandSocket.getWorldPosition(scratchHandR);
              ballMesh.position.copy(scratchHandR);
            }
          }
        } else if (plan.handler !== plan.actor) {
          if (uPlay < 0.52) {
            setBallDribble(
              plan.handler,
              phaseElapsedSec,
              offSign,
              uPlay > 0.2 ? plan.dribbleAction : 'dribble-run'
            );
          } else {
            const uPass = (uPlay - 0.52) / 0.48;
            plan.handler.rig.rightHandSocket.getWorldPosition(scratchPassFrom);
            plan.actor.rig.rightHandSocket.getWorldPosition(scratchPassTo);
            const lift = isAlleyOop ? 3.2 : plan.isDunk && plan.ev.assistPlayerId ? 2.4 : 0.78;
            setBallArc(scratchPassFrom, scratchPassTo, uPass, lift, ballMesh.position);
          }
        } else {
          setBallDribble(
            plan.actor,
            phaseElapsedSec,
            offSign,
            uPlay > 0.16 ? plan.dribbleAction : 'dribble-run'
          );
        }
      } else if (plan.isSteal || plan.isTurnover) {
        const stealer = findEntityById(defPool, plan.ev.stealPlayerId, 0);
        if (t < tImpact) {
          setBallDribble(plan.actor, phaseElapsedSec, offSign, 'dribble-run');
        } else {
          if (!impactFired) {
            impactFired = true;
            onImpactRef.current?.(ev.index);
            scratchStealOrigin.set(plan.actor.pos.x, 1.15, plan.actor.pos.z);
            triggerSparkBurst(scratchStealOrigin, 0x38bdf8, 0.95);
            setCallout({
              text: plan.isSteal
                ? `⚡ 生断反击！${(ev.defenderName ?? '防守人').split('·').pop()} 抢断推快攻`
                : `⚠️ 进攻失误 · 球权转换`,
              tone: plan.isSteal ? 'cyan' : 'orange',
            });
          }
          setBallDribble(stealer, phaseElapsedSec, -offSign, 'dribble-run');
        }
      } else if (plan.isDunk || plan.isLayup || plan.isRimMiss) {
        if (t < tImpact) {
          const uDrive = (t - tPlayEnd) / Math.max(0.01, tImpact - tPlayEnd);
          plan.actor.rig.rightHandSocket.getWorldPosition(scratchHandR);
          if (uDrive < 0.38) {
            // 突破运球杀入油漆区阶段，球随运球手起伏而非提前悬浮飞向篮筐！
            setBallDribble(plan.actor, phaseElapsedSec, offSign, plan.dribbleAction);
          } else if (plan.isDunk && plan.dunkAction === 'dunk-twohand') {
            plan.actor.rig.leftHandSocket.getWorldPosition(scratchHandL);
            scratchHandMid.addVectors(scratchHandL, scratchHandR).multiplyScalar(0.5);
            const snapRim = uDrive > 0.78 ? (uDrive - 0.78) / 0.22 : 0;
            ballMesh.position.lerpVectors(scratchHandMid, plan.hoopPos, snapRim);
            if (!plan.releaseAuditEmitted && uDrive >= 0.74) {
              plan.releaseAuditEmitted = true;
              emitAuditSample(plan, 'release', t, true);
            }
          } else if (plan.isDunk) {
            const snapRim = uDrive > 0.78 ? (uDrive - 0.78) / 0.22 : 0;
            ballMesh.position.lerpVectors(scratchHandR, plan.hoopPos, snapRim);
            if (!plan.releaseAuditEmitted && uDrive >= 0.74) {
              plan.releaseAuditEmitted = true;
              emitAuditSample(plan, 'release', t, true);
            }
          } else {
            // 精细上篮（命中或偏出）：0.38-0.76 禁区内合球高挑；0.76-1.00 指尖擦板入筐/砸筐！
            if (uDrive < 0.76) {
              ballMesh.position.copy(scratchHandR);
            } else {
              if (!plan.releaseAuditEmitted) {
                plan.releaseAuditEmitted = true;
                emitAuditSample(plan, 'release', t, true);
              }
              const uRoll = (uDrive - 0.76) / 0.24;
              setBallArc(scratchHandR, plan.hoopPos, uRoll, 0.56, ballMesh.position);
              ballMesh.rotation.z -= offSign * dtSec * 15;
            }
          }
        } else if (plan.isRimMiss) {
          if (!impactFired) {
            impactFired = true;
            onImpactRef.current?.(ev.index);
            const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
            stadium.updateJumbotron(ev.awayScore, ev.homeScore, qLbl, ev.clockStr);
            if (plan.offenseIsHome) rightRimFlex = 0.85;
            else leftRimFlex = 0.85;
            triggerSparkBurst(plan.hoopPos, 0xf06060, 0.65);
            reboundRing.position.set(plan.reboundLandPos.x, 0.062, plan.reboundLandPos.z);
            reboundRing.scale.set(0.55, 0.55, 1);
            reboundRingMat.color.setHex(ev.reboundType === 'offensive' ? 0xf97316 : 0x38bdf8);
            reboundRingMat.opacity = 0.92;
          }
          const postT = (t - tImpact) / Math.max(0.01, 1 - tImpact);
          plan.rebounder.rig.leftHandSocket.getWorldPosition(scratchHandL);
          plan.rebounder.rig.rightHandSocket.getWorldPosition(scratchHandR);
          scratchHandMid.addVectors(scratchHandL, scratchHandR).multiplyScalar(0.5);
          const grabT = Math.min(1, postT / 0.68);
          if (grabT < 1) {
            scratchPassFrom.set(plan.hoopPos.x, HOOP_Y, plan.hoopPos.z);
            setBallArc(scratchPassFrom, scratchHandMid, grabT, 1.5, ballMesh.position);
            ballMesh.rotation.x += dtSec * 12;
          } else {
            if (!reboundBannerFired) {
              reboundBannerFired = true;
              const rName = (ev.rebounderName ?? '内线').split('·').pop();
              const isOrb = ev.reboundType === 'offensive';
              setCallout({
                text: isOrb
                  ? `🔥 前场进攻篮板！${rName} 强硬补抢（14s）`
                  : `🛡️ 防守篮板！${rName} 护球推转换`,
                tone: isOrb ? 'orange' : 'cyan',
              });
            }
            ballMesh.position.copy(scratchHandMid);
          }
        } else {
          if (!impactFired) {
            impactFired = true;
            onImpactRef.current?.(ev.index);
            const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
            stadium.updateJumbotron(ev.awayScore, ev.homeScore, qLbl, ev.clockStr);
            if (plan.offenseIsHome) {
              rightNetSwish = 1.0;
              if (plan.isDunk) rightRimFlex = 1.0;
            } else {
              leftNetSwish = 1.0;
              if (plan.isDunk) leftRimFlex = 1.0;
            }
            if (plan.isDunk) shakePower = 0.48;
            triggerSparkBurst(plan.hoopPos, plan.isDunk ? 0xfacc15 : 0x3fd085, plan.isDunk ? 1.45 : 0.92);
            shockRing.position.set(plan.hoopPos.x, 0.06, plan.hoopPos.z);
            shockMat.color.setHex(plan.isDunk ? 0xfacc15 : 0x3fd085);
            shockMat.opacity = 0.85;
            shockRing.scale.set(0.6, 0.6, 1);
            const aName = ev.actorName.split('·').pop();
            const sigRim = plan.actor.sigProfile.isSuperstar ? plan.actor.sigProfile.rimCallout : undefined;
            setCallout({
              text: sigRim && !isAlleyOop && style !== 'putback'
                ? `🌟 招牌绝技 · ${sigRim}！+2`
                : isAlleyOop
                  ? `💥 空接炸筐！${aName} +2`
                  : style === 'putback'
                    ? `💥 补扣暴击！${aName} +2`
                    : plan.isDunk
                      ? plan.dunkAction === 'dunk-windmill'
                        ? `💥 360° 大风车暴扣！${aName} +2`
                        : plan.dunkAction === 'dunk-twohand'
                          ? `💥 双手霸王砸筐！${aName} +2`
                          : `💥 战斧隔人劈扣！${aName} +2`
                      : plan.layupAction === 'layup-eurostep'
                        ? `✨ 蛇形欧洲步上篮！${aName} +2`
                        : plan.layupAction === 'layup-reverse'
                          ? `✨ 梦幻拉杆反篮！${aName} +2`
                          : `✨ 柔和指尖挑篮！${aName} +2`,
              tone: plan.isDunk ? 'gold' : 'green',
            });
          }
          const dropT = (t - tImpact) / Math.max(0.01, 1 - tImpact);
          const bounceY =
            dropT < 0.65
              ? THREE.MathUtils.lerp(HOOP_Y, 0.26, dropT / 0.65)
              : 0.26 + Math.sin(((dropT - 0.65) / 0.35) * Math.PI) * 0.45;
          ballMesh.position.set(
            plan.hoopPos.x + offSign * dropT * 0.45,
            bounceY,
            plan.hoopPos.z + dropT * 0.35
          );
        }
      } else if (plan.isBlock) {
        if (t < tImpact) {
          // 球全程处于进攻球员右手挂点上举攻框/跳投，封盖者通过 2-Bone IK 精准迎击！
          plan.actor.rig.rightHandSocket.getWorldPosition(scratchHandR);
          ballMesh.position.copy(scratchHandR);
          const uDriveBlk = (t - tPlayEnd) / Math.max(0.01, tImpact - tPlayEnd);
          if (!plan.releaseAuditEmitted && uDriveBlk >= 0.75) {
            plan.releaseAuditEmitted = true;
            emitAuditSample(plan, 'release', t, true);
          }
        } else {
          if (!impactFired) {
            impactFired = true;
            onImpactRef.current?.(ev.index);
            shakePower = 0.36;
            plan.actor.rig.rightHandSocket.getWorldPosition(scratchBlkOrigin);
            scratchBlkOrigin.y = Math.max(2.35, scratchBlkOrigin.y);
            triggerSparkBurst(scratchBlkOrigin, 0xf87171, 1.35);
            // 点亮 3D 凌厉扇飞月牙气浪特效！
            blockSlashMesh.position.copy(scratchBlkOrigin);
            blockSlashMesh.rotation.set(0.35, plan.rimProtector.facingYaw, -0.6);
            blockSlashMesh.scale.set(0.65, 0.65, 0.65);
            blockSlashLife = 1.0;

            shockRing.position.set(scratchBlkOrigin.x, 0.06, scratchBlkOrigin.z);
            shockMat.color.setHex(0xf87171);
            shockMat.opacity = 0.85;
            shockRing.scale.set(0.55, 0.55, 1);
            const blockerSig = plan.rimProtector.sigProfile.isSuperstar
              ? plan.rimProtector.sigProfile.signatureTag
              : undefined;
            setCallout({
              text: blockerSig
                ? `🌟 ${blockerSig} · 排球钉板血帽！`
                : `🚫 排球大帽扇飞！${(ev.defenderName ?? '护框手').split('·').pop()} 钉板血帽`,
              tone: 'red',
            });
          }
          const swatT = (t - tImpact) / Math.max(0.01, 1 - tImpact);
          plan.rebounder.rig.leftHandSocket.getWorldPosition(scratchHandL);
          plan.rebounder.rig.rightHandSocket.getWorldPosition(scratchHandR);
          scratchHandMid.addVectors(scratchHandL, scratchHandR).multiplyScalar(0.5);
          if (swatT < 0.68) {
            setBallArc(scratchBlkOrigin, scratchHandMid, swatT / 0.68, 1.2, ballMesh.position);
            ballMesh.rotation.z += offSign * dtSec * 22;
          } else {
            ballMesh.position.copy(scratchHandMid);
          }
        }
      } else if (plan.isShotPlay) {
        if (t < tImpact) {
          const uRawFlight = (t - tPlayEnd) / Math.max(0.01, tImpact - tPlayEnd);
          if (uRawFlight < 0.18 && !plan.shotReleaseCaptured) {
            // 起跳合球举球拍：球留在右手掌挂点，随射手于精确投篮点拔起！
            plan.actor.rig.rightHandSocket.getWorldPosition(scratchHandR);
            ballMesh.position.copy(scratchHandR);
          } else {
            showArc = true;
            if (!plan.shotReleaseCaptured) {
              plan.shotReleaseCaptured = true;
              plan.actor.rig.rightHandSocket.getWorldPosition(plan.shotReleasePos);
              plan.shotReleasePos.y = Math.max(2.15, plan.shotReleasePos.y);
              if (!plan.releaseAuditEmitted) {
                plan.releaseAuditEmitted = true;
                emitAuditSample(plan, 'release', t, true);
              }
            }
            const fT = Math.max(0, Math.min(1, (uRawFlight - 0.18) / 0.82));
            const dist = plan.shotReleasePos.distanceTo(plan.hoopPos);
            const apexY = Math.min(7.5, (isFloater ? 5.25 : 4.28) + dist * 0.22);
            scratchCtrl.set(
              (plan.shotReleasePos.x + plan.hoopPos.x) / 2,
              apexY,
              (plan.shotReleasePos.z + plan.hoopPos.z) / 2
            );
            const evalArc = (u: number, out: THREE.Vector3) => {
              const inv = 1 - u;
              out.set(
                inv * inv * plan.shotReleasePos.x + 2 * inv * u * scratchCtrl.x + u * u * plan.hoopPos.x,
                inv * inv * plan.shotReleasePos.y + 2 * inv * u * scratchCtrl.y + u * u * plan.hoopPos.y,
                inv * inv * plan.shotReleasePos.z + 2 * inv * u * scratchCtrl.z + u * u * plan.hoopPos.z
              );
            };
            evalArc(fT, ballMesh.position);
            ballMesh.rotation.z -= offSign * dtSec * 14;
            ballMesh.rotation.x += dtSec * 8;

            for (let i = 0; i < ARC_POINTS; i++) {
              const u = (i / (ARC_POINTS - 1)) * fT;
              evalArc(u, scratchArcTmp);
              arcPositions[i * 3] = scratchArcTmp.x;
              arcPositions[i * 3 + 1] = scratchArcTmp.y;
              arcPositions[i * 3 + 2] = scratchArcTmp.z;
            }
            arcGeo.attributes.position.needsUpdate = true;
            const actorOnFire = plan.ev.activeTakeovers?.some((tk) => tk.playerId === plan.actor.playerId);
            arcMat.color.setHex(actorOnFire ? 0xf97316 : 0xe5c158);
            arcMat.opacity = actorOnFire ? 0.92 : 0.78;
          }
        } else {
          if (!impactFired) {
            impactFired = true;
            onImpactRef.current?.(ev.index);
            const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
            stadium.updateJumbotron(ev.awayScore, ev.homeScore, qLbl, ev.clockStr);
            if (plan.isMake) {
              if (plan.offenseIsHome) rightNetSwish = 1.0;
              else leftNetSwish = 1.0;
              triggerSparkBurst(
                plan.hoopPos,
                ev.points === 3 ? 0x3fd085 : 0xfacc15,
                ev.points === 3 ? 1.2 : 0.85
              );
              shockRing.position.set(plan.hoopPos.x, 0.06, plan.hoopPos.z);
              shockMat.color.setHex(ev.points === 3 ? 0x3fd085 : 0xfacc15);
              shockMat.opacity = 0.72;
              shockRing.scale.set(0.45, 0.45, 1);
              const aName = ev.actorName.split('·').pop();
              const sigShot = plan.actor.sigProfile.isSuperstar ? plan.actor.sigProfile.shotCallout : undefined;
              setCallout({
                text:
                  sigShot
                    ? `🌟 招牌绝技 · ${sigShot}！+${ev.points}`
                    : ev.points === 3
                      ? isStepback
                        ? `🎯 后撤步三分！${aName} +3`
                        : `🎯 穿针引线三分！${aName} +3`
                      : isFadeaway
                        ? `💫 翻身后仰跳投！${aName} +2`
                        : isFloater
                          ? `✨ 高弧抛投命中！${aName} +2`
                          : isPostHook
                            ? `✨ 经典天勾命中！${aName} +2`
                            : `✓ 急停中投命中！${aName} +2`,
                tone: ev.points === 3 ? 'green' : 'gold',
              });
            } else {
              if (plan.offenseIsHome) rightRimFlex = 0.85;
              else leftRimFlex = 0.85;
              triggerSparkBurst(plan.hoopPos, 0xf06060, 0.65);
              reboundRing.position.set(plan.reboundLandPos.x, 0.062, plan.reboundLandPos.z);
              reboundRing.scale.set(0.55, 0.55, 1);
              reboundRingMat.color.setHex(ev.reboundType === 'offensive' ? 0xf97316 : 0x38bdf8);
              reboundRingMat.opacity = 0.92;
            }
          }
          const postT = (t - tImpact) / Math.max(0.01, 1 - tImpact);
          if (plan.isMake) {
            const bounceY =
              postT < 0.65
                ? THREE.MathUtils.lerp(HOOP_Y, 0.26, postT / 0.65)
                : 0.26 + Math.sin(((postT - 0.65) / 0.35) * Math.PI) * 0.42;
            ballMesh.position.set(
              plan.hoopPos.x + offSign * postT * 0.4,
              bounceY,
              plan.hoopPos.z + postT * 0.35
            );
          } else {
            // 砸筐高弹 -> 0.68 处被高跃的 rebounder 双手在空中抓实 -> 落地「下巴护球」撑肘保护！
            plan.rebounder.rig.leftHandSocket.getWorldPosition(scratchHandL);
            plan.rebounder.rig.rightHandSocket.getWorldPosition(scratchHandR);
            scratchHandMid.addVectors(scratchHandL, scratchHandR).multiplyScalar(0.5);
            const grabT = Math.min(1, postT / 0.68);
            if (grabT < 1) {
              scratchPassFrom.set(plan.hoopPos.x, HOOP_Y, plan.hoopPos.z);
              setBallArc(scratchPassFrom, scratchHandMid, grabT, 1.65, ballMesh.position);
              ballMesh.rotation.x += dtSec * 12;
            } else {
              if (!reboundBannerFired) {
                reboundBannerFired = true;
                const rName = (ev.rebounderName ?? '内线').split('·').pop();
                const isOrb = ev.reboundType === 'offensive';
                setCallout({
                  text: isOrb
                    ? `🔥 前场进攻篮板！${rName} 强硬摘板（14s）`
                    : `🛡️ 防守篮板！${rName} 护球推转换`,
                  tone: isOrb ? 'orange' : 'cyan',
                });
                shockRing.position.set(plan.rebounder.pos.x, 0.06, plan.rebounder.pos.z);
                shockMat.color.setHex(isOrb ? 0xf97316 : 0x38bdf8);
                shockMat.opacity = 0.72;
                shockRing.scale.set(0.45, 0.45, 1);
              }
              ballMesh.position.copy(scratchHandMid);
            }
          }
        }
      }

      // 实时持久化篮球世界坐标，供下一回合 Phase 0 无缝衔接！
      persistentBallPos.copy(ballMesh.position);

      if (!showArc) {
        arcMat.opacity = Math.max(0, arcMat.opacity - dtSec * 3.8);
      }
      if (!showPlayLine) {
        playLineMat.opacity = Math.max(0, playLineMat.opacity - dtSec * 4.2);
      }

      ballShadow.position.set(ballMesh.position.x, 0.03, ballMesh.position.z);
      const shadowScale = Math.max(0.35, 1 - ballMesh.position.y * 0.09);
      ballShadow.scale.set(shadowScale, shadowScale, 1);

      // 4. Pass 4：后置二骨手臂 IK（让封盖、双臂空中抢板、运球拍球手掌实时贴合 3D 篮球！）
      applyPostBallIK(plan);

      // 4b. 更新场边 3D 主裁判巡边、吹哨犯规手势与三分命中双臂高举示意！
      const refTargetX = THREE.MathUtils.clamp(ballMesh.position.x * 0.72, -10.5, 10.5);
      const refCallingFoul = plan.isFreeThrow && t >= 0.24 && t < 0.46;
      const refSignalingThree = plan.ev.type === 'three-make' && impactFired;
      const refDx = refCallingFoul ? 0 : refTargetX - refX;
      const desiredRefVx = Math.abs(refDx) > 0.2 ? Math.sign(refDx) * Math.min(5.8, Math.abs(refDx) * 3.2) : 0;
      refVx += (desiredRefVx - refVx) * Math.min(1, dtSec * 8);
      refX = THREE.MathUtils.clamp(refX + refVx * dtSec, -11.2, 11.2);
      const refSpeed = Math.abs(refVx);
      if (refSpeed > 0.4) refStridePhase += refSpeed * dtSec * 2.1;
      const refLookYaw = Math.atan2(ballMesh.position.x - refX, ballMesh.position.z - -7.38);
      let refDeltaYaw = refLookYaw - refFacingYaw;
      while (refDeltaYaw > Math.PI) refDeltaYaw -= Math.PI * 2;
      while (refDeltaYaw < -Math.PI) refDeltaYaw += Math.PI * 2;
      refFacingYaw += refDeltaYaw * Math.min(1, dtSec * 8);
      const refAction: BasketballAction = refCallingFoul
        ? 'foul-call'
        : refSignalingThree
          ? 'celebrate'
          : refSpeed > 0.55
            ? 'run'
            : 'idle';
      evaluateBasketballPose(
        {
          action: refAction,
          phase: refCallingFoul ? (t - 0.24) / 0.22 : 0.5,
          speed: refSpeed,
          stridePhase: refStridePhase,
          nowSec: now * 0.001,
          dribblePhase: 0,
          jumpY: 0,
          slotIndex: 7,
        },
        refTargetPose
      );
      stepRigSprings(refSpring, refTargetPose, refCurPose, 0.065, dtSec);
      applyPoseToRig(refRig, refCurPose);
      refRoot.position.set(refX, 0, -7.82);
      refBodyGroup.rotation.set(0, refFacingYaw, 0);

      // 4c. 动态地面聚光焦点追踪当前进攻主角（Takeover 时切换炽烈金红光斑！）
      const spotLerp = 1 - Math.exp(-dtSec * 7.5);
      const focusEnt = t < tBringUpEnd ? plan.handler : plan.actor;
      spotlightPool.position.x = THREE.MathUtils.lerp(spotlightPool.position.x, focusEnt.pos.x, spotLerp);
      spotlightPool.position.z = THREE.MathUtils.lerp(spotlightPool.position.z, focusEnt.pos.z, spotLerp);
      const focusInTakeover = plan.ev.activeTakeovers?.some((tk) => tk.playerId === focusEnt.playerId);
      spotlightMat.color.setHex(
        replayModeRef.current ? 0x38bdf8 : focusInTakeover ? 0xfb7185 : 0xfde68a
      );
      spotlightMat.opacity = replayModeRef.current ? 0.52 : focusInTakeover ? 0.62 : 0.36;

      if (blockSlashLife > 0) {
        blockSlashLife = Math.max(0, blockSlashLife - dtSec * 3.2);
        blockSlashMat.opacity = blockSlashLife * 0.92;
        blockSlashMesh.scale.addScalar(dtSec * 2.8);
        blockSlashMesh.rotation.z += dtSec * 12;
      } else {
        blockSlashMat.opacity = 0;
      }

      // 5. 弹簧篮筐弯折回弹、篮网刷网、战术/犯规/篮板地面警示环与冲击波粒子
      if (leftRimFlex > 0) {
        leftRimFlex = Math.max(0, leftRimFlex - dtSec * 2.4);
        leftHoop.rimPivot.rotation.z = -Math.sin(leftRimFlex * Math.PI * 3.5) * leftRimFlex * 0.24;
      } else {
        leftHoop.rimPivot.rotation.z = 0;
      }
      if (rightRimFlex > 0) {
        rightRimFlex = Math.max(0, rightRimFlex - dtSec * 2.4);
        rightHoop.rimPivot.rotation.z = Math.sin(rightRimFlex * Math.PI * 3.5) * rightRimFlex * 0.24;
      } else {
        rightHoop.rimPivot.rotation.z = 0;
      }

      if (leftNetSwish > 0) {
        leftNetSwish = Math.max(0, leftNetSwish - dtSec * 2.2);
        const wave = Math.sin(leftNetSwish * Math.PI * 3) * leftNetSwish * 0.28;
        leftHoop.netMesh.scale.set(1 + Math.abs(wave), 1 - wave * 0.35, 1 + Math.abs(wave));
      } else {
        leftHoop.netMesh.scale.set(1, 1, 1);
      }
      if (rightNetSwish > 0) {
        rightNetSwish = Math.max(0, rightNetSwish - dtSec * 2.2);
        const wave = Math.sin(rightNetSwish * Math.PI * 3) * rightNetSwish * 0.28;
        rightHoop.netMesh.scale.set(1 + Math.abs(wave), 1 - wave * 0.35, 1 + Math.abs(wave));
      } else {
        rightHoop.netMesh.scale.set(1, 1, 1);
      }

      if (screenRingMat.opacity > 0.01) {
        screenRingMat.opacity = Math.max(0, screenRingMat.opacity - dtSec * 2.2);
      }
      if (foulRingMat.opacity > 0.01) {
        foulRing.scale.addScalar(dtSec * 2.6);
        foulRingMat.opacity = Math.max(0, foulRingMat.opacity - dtSec * 1.15);
      }
      if (reboundRingMat.opacity > 0.01) {
        reboundRing.scale.addScalar(dtSec * 1.9);
        reboundRingMat.opacity = Math.max(0, reboundRingMat.opacity - dtSec * 1.25);
      }

      if (shockMat.opacity > 0.01) {
        shockRing.scale.addScalar(dtSec * 6.5);
        shockMat.opacity = Math.max(0, shockMat.opacity - dtSec * 1.9);
      }
      if (sparkLife > 0) {
        sparkLife = Math.max(0, sparkLife - dtSec * 1.75);
        sparkMat.opacity = sparkLife;
        for (let i = 0; i < SPARK_COUNT; i++) {
          sparkVel[i].y -= 8.8 * dtSec;
          sparkPos[i * 3] += sparkVel[i].x * dtSec;
          sparkPos[i * 3 + 1] = Math.max(0.08, sparkPos[i * 3 + 1] + sparkVel[i].y * dtSec);
          sparkPos[i * 3 + 2] += sparkVel[i].z * dtSec;
        }
        sparkGeo.attributes.position.needsUpdate = true;
      }

      // 6. 2KOL2 / 2K27 丝滑电视摇臂运镜 + 导演自动低机位高光切镜（严格尊重用户所选机位！）
      const focusX = ballMesh.position.x * 0.58 + offSign * 1.6;
      const focusZ = ballMesh.position.z * 0.28;
      const zoomBoost = plan.isDunk && t > 0.65 ? 2.1 : ev.isHighlight && t > 0.68 ? 1.1 : 0;
      const effectiveCamMode: SimCameraMode = camModeRef.current;

      if (effectiveCamMode === 'director') {
        const inClimax =
          t > tPlayEnd - 0.04 && (plan.isDunk || plan.isBlock || ev.isHighlight || replayModeRef.current);
        if (inClimax) {
          // 导演自动机位：暴扣/血帽/绝杀/即时回放时丝滑俯冲至底线低角度英雄特写！
          const sideZ = plan.actor.pos.z >= 0 ? 7.8 : -7.8;
          camDesiredPos.set(
            offSign * (HOOP_X - 4.8),
            5.4,
            sideZ
          );
          camDesiredLook.set(
            THREE.MathUtils.lerp(ballMesh.position.x, plan.hoopPos.x, 0.45),
            2.1,
            THREE.MathUtils.lerp(ballMesh.position.z, plan.hoopPos.z, 0.45)
          );
        } else {
          camDesiredPos.set(focusX * 0.68, 11.9 - zoomBoost * 0.4, 16.4 - zoomBoost);
          camDesiredLook.set(focusX * 0.78, 1.45, focusZ * 0.45);
        }
      } else if (effectiveCamMode === 'broadcast') {
        camDesiredPos.set(focusX * 0.62, 12.8 - zoomBoost * 0.4, 17.8 - zoomBoost);
        camDesiredLook.set(focusX * 0.72, 1.35, focusZ * 0.42);
      } else if (effectiveCamMode === '2k-cam') {
        camDesiredPos.set(-offSign * 14.8, 11.4 - zoomBoost * 0.3, focusZ * 0.55);
        camDesiredLook.set(offSign * 7.6, 1.55, focusZ * 0.35);
      } else {
        camDesiredPos.set(focusX * 0.22, 22.8, 5.0);
        camDesiredLook.set(focusX * 0.22, 0, 0);
      }

      const camSmooth = 1 - Math.exp(-dtSec * 3.8);
      camera.position.lerp(camDesiredPos, camSmooth);
      camLookTarget.lerp(camDesiredLook, 1 - Math.exp(-dtSec * 4.8));

      if (shakePower > 0.005) {
        shakePower = Math.max(0, shakePower - dtSec * 1.4);
        camera.position.x += (Math.random() - 0.5) * shakePower;
        camera.position.y += (Math.random() - 0.5) * shakePower;
      }

      camera.lookAt(camLookTarget);
      renderer.render(scene, camera);

      // 6.5 双引擎逐时刻空间位置周期采样（每 0.35s 产出一次全 10 人坐标 + 球坐标，零高频开销）
      if (
        playingRef.current &&
        onAuditSampleRef.current &&
        (lastAuditSimSec < 0 || phaseElapsedSec - lastAuditSimSec >= 0.35)
      ) {
        lastAuditSimSec = phaseElapsedSec;
        const curPhase: Render3DFrameSample['phase'] =
          t < tInboundEnd
            ? 'inbound'
            : t < tBringUpEnd
              ? 'bringup'
              : t < tPlayEnd
                ? 'play'
                : t < tImpact
                  ? 'drive-or-shot'
                  : 'post';
        emitAuditSample(plan, curPhase, t, false);
      }

      // 7. 回合自然完成：零停顿通知外部平滑推进至下一回合！
      if (playingRef.current && phaseElapsedSec >= plan.durationSec && !completeFired) {
        completeFired = true;
        if (!impactFired) {
          impactFired = true;
          onImpactRef.current?.(ev.index);
        }
        onCompleteRef.current?.(ev.index);
      }
    };

    const handleVisibility = () => {
      if (!document.hidden && !disposed && rafId === 0) {
        lastTs = performance.now();
        rafId = requestAnimationFrame(animate);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelCourtLogo();
      setSlowMoBadge(false);
      setCallout(null);
      setLiveBeatLabel(null);
      cancelAnimationFrame(rafId);
      renderer?.domElement.removeEventListener('webglcontextlost', handleContextLost, false);
      document.removeEventListener('visibilitychange', handleVisibility);
      resizeObs?.disconnect();
      window.removeEventListener('resize', handleResize);
      labelTexCache.forEach((tx) => tx.dispose());
      labelTexCache.clear();
      jerseyTexCache.forEach((tx) => tx.dispose());
      jerseyTexCache.clear();
      courtTex.dispose();
      courtRoughTex.dispose();
      ballTex.dispose();
      refShirtTex.dispose();
      spotlightTex.dispose();
      leftHoop.shotClockTex.dispose();
      rightHoop.shotClockTex.dispose();
      stadium.ledTex.dispose();
      stadium.jumbotronTex.dispose();
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          obj.dispose();
        }
        const m = obj as unknown as {
          geometry?: THREE.BufferGeometry;
          material?: THREE.Material | THREE.Material[];
        };
        if (
          m.geometry &&
          !m.geometry.userData?.scultaShared &&
          !disposedGeos.has(m.geometry)
        ) {
          disposedGeos.add(m.geometry);
          m.geometry.dispose();
        }
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (!disposedMats.has(mat)) {
              disposedMats.add(mat);
              mat.dispose();
            }
          }
        }
      });
      // 确保被 Sculta GLB 热替换后脱离场景树的回退共享几何体同样零泄漏释放
      for (const g of Object.values(sharedRigGeos)) {
        if (!disposedGeos.has(g)) {
          disposedGeos.add(g);
          g.dispose();
        }
      }
      if (!disposedGeos.has(stadium.benchTorsoFallbackGeo)) {
        disposedGeos.add(stadium.benchTorsoFallbackGeo);
        stadium.benchTorsoFallbackGeo.dispose();
      }
      renderer?.domElement.remove();
      renderer?.dispose();
    };
  }, [
    homeTeam.id,
    awayTeam.id,
    homeTeam.abbr,
    homeTeam.colors.primary,
    homeTeam.colors.secondary,
    awayTeam.colors.primary,
    awayTeam.colors.secondary,
  ]);

  const CAMERA_LABELS: Array<{ id: SimCameraMode; label: string }> = [
    { id: 'broadcast', label: '2K 广播' },
    { id: 'director', label: '导演切镜' },
    { id: '2k-cam', label: '底线 2K' },
    { id: 'tactical', label: '战术俯视' },
  ];

  const activePlayLabel = event.playCall ? PLAY_CALL_LABELS[event.playCall] : null;

  return (
    <div className="relative w-full aspect-[16/9] bg-[#070A12] overflow-hidden">
      {!webglFailed ? (
        <div ref={mountRef} className="w-full h-full" />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#0B0F19] text-xs text-[var(--text-secondary)]">
          当前环境未启用 WebGL，已切换文字实况播报模式
        </div>
      )}

      {/* 左上角：实时 3D 战术演播标识 + 双方体系评级 */}
      <div className="absolute top-2.5 left-3 flex flex-wrap items-center gap-1.5 pointer-events-none">
        <div className="px-2 py-0.5 rounded bg-[#070A12]/82 border border-[var(--border-gold)]/45 text-[10px] font-mono-code text-[var(--accent-gold-hover)] flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full animate-pulse ${
              replayMode ? 'bg-[#38BDF8]' : 'bg-[#3FD085]'
            }`}
          />
          <span>{replayMode ? 'INSTANT REPLAY' : '3D LIVE'}</span>
          <span className="text-white/30">|</span>
          <span>
            {awayTeam.abbr} {awayGrade} · {homeTeam.abbr} {homeGrade}
          </span>
        </div>
        {replayMode && onExitReplay && (
          <button
            type="button"
            onClick={onExitReplay}
            className="pointer-events-auto px-2 py-0.5 rounded bg-[#0C4A6E]/90 hover:bg-[#075985] border border-[#38BDF8]/70 text-[10px] font-semibold text-[#E0F2FE] cursor-pointer transition-colors"
          >
            ↺ 退出回放 · 返回直播
          </button>
        )}
        {activePlayLabel && (
          <div className="px-2 py-0.5 rounded bg-[#070A12]/80 border border-white/15 text-[10px] font-mono-code text-[var(--text-primary)]">
            {activePlayLabel}
          </div>
        )}
        {liveBeatLabel && (
          <div className="px-2 py-0.5 rounded bg-[#713F12]/85 border border-[#FACC15]/55 text-[10px] font-medium text-[#FEF08A]">
            ▸ {liveBeatLabel}
          </div>
        )}
      </div>

      {/* 顶部中央：2K27 影院高光慢镜标识 + 犯规/罚球/篮板/换人实时动作播报横幅 */}
      <div className="absolute top-2.5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none max-w-[68%]">
        {slowMoBadge && (
          <div className="px-2.5 py-0.5 rounded-full bg-[#991B1B]/90 border border-[#F43F5E] text-[10px] font-mono-code font-bold tracking-wider text-[#FECACA] shadow-[0_0_16px_rgba(244,63,94,0.45)] animate-pulse">
            ⚡ 2K27 HIGHLIGHT SLOW-MO
          </div>
        )}
        {callout && (
          <div
            className={`px-3 py-1 rounded-full text-[11px] font-semibold border backdrop-blur-md shadow-lg truncate ${
              callout.tone === 'red'
                ? 'bg-[#7F1D1D]/92 border-[#F87171]/80 text-[#FEE2E2]'
                : callout.tone === 'orange'
                  ? 'bg-[#7C2D12]/92 border-[#FB923C]/80 text-[#FFEDD5]'
                  : callout.tone === 'cyan'
                    ? 'bg-[#0C4A6E]/92 border-[#38BDF8]/80 text-[#E0F2FE]'
                    : callout.tone === 'green'
                      ? 'bg-[#064E3B]/92 border-[#34D399]/80 text-[#D1FAE5]'
                      : callout.tone === 'purple'
                        ? 'bg-[#4C1D95]/92 border-[#C084FC]/80 text-[#F3E8FF]'
                        : 'bg-[#713F12]/92 border-[#FACC15]/80 text-[#FEF08A]'
            }`}
          >
            {callout.text}
          </div>
        )}
      </div>

      {/* 右上角：3D 转播机位一键切换 */}
      {!webglFailed && (
        <div className="absolute top-2.5 right-3 flex items-center gap-1 bg-[#070A12]/82 border border-white/15 rounded-lg p-0.5 backdrop-blur-md">
          <Camera className="w-3 h-3 text-[var(--accent-gold)] ml-1.5 mr-0.5" />
          {CAMERA_LABELS.map((cm) => (
            <button
              key={cm.id}
              type="button"
              onClick={() => setCameraMode(cm.id)}
              className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                cameraMode === cm.id
                  ? 'bg-[var(--accent-gold)] text-[#05070B] font-bold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cm.label}
            </button>
          ))}
        </div>
      )}

      {/* 左下角：当前触发的 NBA 2K27 金属盾徽胶囊（等投篮命中/碰撞揭晓后再弹出，杜绝提前剧透） */}
      {isRevealed && event.triggeredBadges.length > 0 && (
        <div className="absolute bottom-2.5 left-3 flex flex-wrap gap-1.5 pointer-events-none">
          {event.triggeredBadges.map((b) => {
            const canonical = TRAIT_CATALOG[resolveCanonicalBadgeId(b.id)];
            const cat = canonical?.category ?? 'shooting';
            return (
              <span
                key={`${event.index}-${b.id}`}
                className={`inline-flex items-center gap-1 text-[10px] pl-1 pr-2 py-0.5 rounded-full font-semibold border backdrop-blur-md shadow-md ${
                  b.tier === 'legend'
                    ? 'bg-[#7F1D1D]/92 text-[#FEF2F2] border-[#FB7185]'
                    : b.tier === 'hof'
                      ? 'bg-[#581C87]/92 text-[#F3E8FF] border-[#C084FC]'
                      : b.tier === 'gold'
                        ? 'bg-[#713F12]/92 text-[#FEF9C3] border-[#FACC15]'
                        : b.tier === 'silver'
                          ? 'bg-[#1E293B]/92 text-[#F1F5F9] border-[#94A3B8]'
                          : 'bg-[#431407]/92 text-[#FFEDD5] border-[#D97706]'
                }`}
              >
                <BadgeEmblem2K badgeId={b.id} category={cat} tier={b.tier} size="xs" />
                <span>{b.name}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};
