import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Bell, Camera, ChevronDown, ChevronUp, Eye, EyeOff, Play, RotateCcw, Square } from 'lucide-react';
import {
  DualSessionTargetSnapshot,
  EngineFeedData,
  FlipVetoEvent,
  IctDmsRingSquadSnapshot,
  Meja6NewsIntelSnapshot,
  OcoEngineSnapshot,
  OfficeMood,
  RingSquadAgentId,
  RingSquadAgentStatus,
  ScoutRelayEvent,
  TradeRecord,
} from '../../types/terminal';
import { playExchangeBell } from '../../utils/soundEffects';
import type { AgentAnimMode, DeskMeta, DeskNumber } from '../PixelOfficeRoom';
import {
  FLOOR_RADIUS,
  SLATE_PALETTE,
  WallLcdMonitorId,
  drawTickerRingCanvas,
  drawWallMonitorCenterChart,
  drawWallMonitorFarLeftCommand,
  drawWallMonitorFarRightNews,
  drawWallMonitorLeftTrend,
  drawWallMonitorRightPnl,
  drawWorldClockBoardCanvas,
  pctToWorldX,
  pctToWorldZ,
} from './officeLayout';
import {
  BoardroomRig,
  DeskUnitRig,
  RobloxAvatarRig,
  WallMonitorRig,
  createBoardroomZone,
  createCurvedTradingDesk,
  createExecutiveOfficeZone,
  createReceptionAndEntranceZone,
  createRightWingZones,
  createRobloxAssetPool,
  createRobloxAvatar,
  createWallMonitorUnit,
} from './robloxAssets';
import {
  AVATAR_WORLD_SCALE,
  CircularTradingRingRig,
  DummyCrowdPoolRig,
  FloatingDeckRig,
  InterAgentCommArcRig,
  RING_CENTER_X,
  RING_CENTER_Z,
  RING_SQUAD_ANGLES_DEG,
  RingSquadPoolRig,
  WallStreetShowcaseRig,
  WallStreetSkylineRig,
  WorldClockAndBellRig,
  createCircularTradingRing,
  createDummyTraderCrowd,
  createFloatingDeckStructure,
  createInterAgentCommArc,
  createRingSquadAvatars,
  createWallStreetShowcaseLandmarks,
  createWallStreetSkyline,
  createWorldClockAndBellPodium,
} from './wallStreetFloorAssets';

export interface InterAgentCommEvent {
  id: number;
  fromDesk: DeskNumber;
  toDesk: DeskNumber;
  phase: 'CALL' | 'REPLY';
  promptText: string;
  replyText: string;
  accentHex: number;
  isHuddle?: boolean;
}

export interface Agent3DSyncState {
  deskId: DeskNumber;
  meta: DeskMeta;
  posX: number;
  posY: number;
  deskRotationY?: number;
  animMode: AgentAnimMode;
  facing: 1 | -1;
  seatFacing: 1 | -1;
  bubbleText: string | null;
  isThoughtBubble?: boolean;
  isCommActive?: boolean;
  isCommSpeaker?: boolean;
  commPartnerDeskId?: DeskNumber | null;
  isActive: boolean;
  isExecuting: boolean;
  isPanic: boolean;
  isFlipping: boolean;
  isJournalPulse: boolean;
  isMeetingSpeaker: boolean;
  isRoaming: boolean;
  isVetoSpeaker?: boolean;
  isVetoBlocked?: boolean;
  flipDirection?: 'BUY' | 'SELL' | null;
}

export type CameraPresetKey = 'ISOMETRIC' | 'RING' | 'WALL_MONITOR' | 'LEFT_WING' | 'TOP_PLAN';

interface CameraPreset {
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: Record<CameraPresetKey, CameraPreset> = {
  ISOMETRIC: {
    label: 'Floor Overview',
    pos: [0.0, 44.0, 72.0],
    target: [0, 3.5, -3.5],
  },
  RING: {
    label: 'Trading Ring',
    pos: [16.5, 19.5, 27.5],
    target: [0, 3.2, 1.0],
  },
  WALL_MONITOR: {
    label: 'Curved LCD',
    pos: [0.0, 11.5, 18.0],
    target: [0, 5.8, -32.0],
  },
  LEFT_WING: {
    label: 'AI & Rapat',
    pos: [-24.0, 22.0, 22.0],
    target: [-8.0, 2.4, -12.0],
  },
  TOP_PLAN: {
    label: 'Denah Atas',
    pos: [0, 88.0, 18.0],
    target: [0, 0, -1.0],
  },
};

export type TourSpeedPreset = 0.5 | 1 | 2;
const TOUR_SPEED_PRESETS: readonly TourSpeedPreset[] = [0.5, 1, 2];

interface TourStopSpec {
  label: string;
  durationSec: number;
  radius: number;
  height: number;
  startAngle: number;
  orbitSpeed: number;
  target?: [number, number, number];
  agentDeskId?: DeskNumber;
  ringAgentIdx?: 0 | 1 | 2 | 3 | 4 | 5;
}

// 29 Continuous Seamless Wall Street 3D Tour Stops (16 Iconic Scenes & Rotating Panoramas + 7 OCO Agents + 6 ICT-DMS Ring Squad Agents)
const TOUR_STOPS: readonly TourStopSpec[] = [
  // 16 Wall Street Scenes, Rotating Panoramas & Landmarks
  { label: 'Wall Street Grand Orbit 360°', durationSec: 7.2, radius: 66.0, height: 31.0, startAngle: 0.15, orbitSpeed: 0.26, target: [0, 4.0, 0] },
  { label: 'Charging Gold Bull Plaza', durationSec: 5.2, radius: 10.2, height: 5.0, startAngle: -0.45, orbitSpeed: 0.44, target: [0, 2.2, 15.8] },
  { label: 'Podium Bel Bursa & Jam Dunia', durationSec: 4.8, radius: 13.0, height: 6.5, startAngle: 0.25, orbitSpeed: -0.16, target: [0, 3.8, -26.8] },
  { label: 'Skyline & Floating Sky-Deck 360°', durationSec: 6.4, radius: 80.0, height: 25.5, startAngle: -0.95, orbitSpeed: 0.28, target: [0, 2.0, 0] },
  { label: 'LCD 1 · Command, Engine & Kill', durationSec: 4.4, radius: 18.2, height: 7.2, startAngle: 1.05, orbitSpeed: 0.08, target: [-31.6, 5.5, -12.6] },
  { label: 'LCD 2 · Meja OCO 1–7 & Bias 6-TF', durationSec: 4.4, radius: 18.2, height: 7.2, startAngle: 0.48, orbitSpeed: 0.08, target: [-19.8, 5.5, -27.6] },
  { label: 'LCD 3 · Live Chart XAUUSD', durationSec: 4.6, radius: 19.2, height: 7.4, startAngle: -0.14, orbitSpeed: 0.08, target: [0, 5.5, -34.0] },
  { label: 'LCD 4 · Live PnL & Buku Kas', durationSec: 4.4, radius: 18.2, height: 7.2, startAngle: -0.76, orbitSpeed: 0.08, target: [19.8, 5.5, -27.6] },
  { label: 'LCD 5 · News Tape & Volatilitas', durationSec: 4.4, radius: 18.2, height: 7.2, startAngle: -1.32, orbitSpeed: 0.08, target: [31.6, 5.5, -12.6] },
  { label: 'Trading Ring & LED Ticker 360°', durationSec: 6.2, radius: 21.5, height: 11.2, startAngle: 0.35, orbitSpeed: 0.36, target: [0, 4.4, 1.0] },
  { label: 'Exchange Kiosk Barat · NYSE', durationSec: 4.4, radius: 9.8, height: 5.4, startAngle: 0.55, orbitSpeed: 0.38, target: [-14.0, 2.8, -21.5] },
  { label: 'Exchange Kiosk Timur · NYSE', durationSec: 4.4, radius: 9.8, height: 5.4, startAngle: -0.55, orbitSpeed: -0.38, target: [14.0, 2.8, -21.5] },
  { label: 'Ruang Rapat 30s AI Brainstorm', durationSec: 4.6, radius: 14.2, height: 8.6, startAngle: 0.52, orbitSpeed: 0.22, target: [-21.5, 2.2, -7.5] },
  { label: 'Executive Lounge & Espresso', durationSec: 4.6, radius: 13.8, height: 8.2, startAngle: -0.52, orbitSpeed: -0.22, target: [21.5, 2.0, -9.5] },
  { label: 'Institutional Server Racks', durationSec: 4.4, radius: 11.8, height: 6.4, startAngle: -1.25, orbitSpeed: -0.2, target: [27.0, 2.4, 0.6] },
  { label: 'Wall Street Entrance Arch', durationSec: 4.6, radius: 15.2, height: 7.0, startAngle: 0.35, orbitSpeed: -0.22, target: [0, 3.8, 33.2] },
  // 7 Tim OCO Primary AI Agents (Dynamic Live Position Tracking + Continuous Orbit)
  { label: 'Agen OCO #1 · Market Maker', durationSec: 4.4, radius: 9.4, height: 5.4, startAngle: -0.85, orbitSpeed: 0.32, agentDeskId: 1 },
  { label: 'Agen OCO #2 · BUY Execution', durationSec: 4.4, radius: 9.4, height: 5.4, startAngle: -0.52, orbitSpeed: 0.32, agentDeskId: 2 },
  { label: 'Agen OCO #3 · SELL Trail', durationSec: 4.4, radius: 9.4, height: 5.4, startAngle: -0.2, orbitSpeed: 0.32, agentDeskId: 3 },
  { label: 'Agen OCO #4 · FLIP Scout', durationSec: 4.4, radius: 9.4, height: 5.4, startAngle: 0.2, orbitSpeed: 0.32, agentDeskId: 4 },
  { label: 'Agen OCO #5 · API & Risk', durationSec: 4.4, radius: 9.4, height: 5.4, startAngle: 0.52, orbitSpeed: 0.32, agentDeskId: 5 },
  { label: 'Agen OCO #6 · Jurnal & News', durationSec: 4.4, radius: 9.4, height: 5.4, startAngle: 0.85, orbitSpeed: 0.32, agentDeskId: 6 },
  { label: 'Agen OCO #7 · AI Indicator', durationSec: 5.0, radius: 10.8, height: 6.0, startAngle: 0.12, orbitSpeed: 0.34, agentDeskId: 7 },
  // 6 Tim ICT-DMS Ring Squad AI Agents (Individual Outward-Arc Spotlights)
  { label: 'Ring Squad A1 · ADX/DMS 6-TF', durationSec: 4.2, radius: 8.6, height: 5.0, startAngle: (RING_SQUAD_ANGLES_DEG[0] * Math.PI) / 180 - 0.3, orbitSpeed: 0.28, ringAgentIdx: 0 },
  { label: 'Ring Squad A2 · Liquidity Sweep', durationSec: 4.2, radius: 8.6, height: 5.0, startAngle: (RING_SQUAD_ANGLES_DEG[1] * Math.PI) / 180 - 0.3, orbitSpeed: 0.28, ringAgentIdx: 1 },
  { label: 'Ring Squad A3 · BOS / CHoCH', durationSec: 4.2, radius: 8.6, height: 5.0, startAngle: (RING_SQUAD_ANGLES_DEG[2] * Math.PI) / 180 - 0.3, orbitSpeed: 0.28, ringAgentIdx: 2 },
  { label: 'Ring Squad A4 · FVG & Order Block', durationSec: 4.2, radius: 8.6, height: 5.0, startAngle: (RING_SQUAD_ANGLES_DEG[3] * Math.PI) / 180 - 0.3, orbitSpeed: 0.28, ringAgentIdx: 3 },
  { label: 'Ring Squad A5 · Sniper Executor', durationSec: 4.2, radius: 8.6, height: 5.0, startAngle: (RING_SQUAD_ANGLES_DEG[4] * Math.PI) / 180 - 0.3, orbitSpeed: 0.28, ringAgentIdx: 4 },
  { label: 'Ring Squad A6 · Risk & Audit', durationSec: 4.2, radius: 8.6, height: 5.0, startAngle: (RING_SQUAD_ANGLES_DEG[5] * Math.PI) / 180 - 0.3, orbitSpeed: 0.28, ringAgentIdx: 5 },
];

export interface RobloxOfficeScene3DProps {
  desksMeta: DeskMeta[];
  deskHomeCoords: Record<DeskNumber, { homeX: number; homeY: number; rotY?: number }>;
  meetingCoords: Record<DeskNumber, { x: number; y: number; seatFacing: 1 | -1 }>;
  agents: Agent3DSyncState[];
  engine: OcoEngineSnapshot;
  feed?: EngineFeedData;
  trades: TradeRecord[];
  selectedDesk: DeskNumber | null;
  officeMood: OfficeMood;
  isMeetingActive: boolean;
  meetingRemainingSec: number;
  isMeetingLoss: boolean;
  isMeetingFinalSynthesis: boolean;
  activeMeetingSpeakerDesk: DeskNumber;
  activeScoutRelay: {
    event: ScoutRelayEvent;
    phase: 'M4_TO_M7' | 'M7_AUDIT' | 'M7_TO_M1' | 'RETURN';
  } | null;
  activeFlipVeto?: {
    event: FlipVetoEvent;
    phase: 'M4_PROPOSE' | 'M7_VETO_BLOCK';
  } | null;
  activeInterAgentComm?: InterAgentCommEvent | null;
  ringSquad?: IctDmsRingSquadSnapshot | null;
  sessionTargets?: DualSessionTargetSnapshot | null;
  killSwitchActive?: boolean;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  ocoLogCount?: number;
  ictLogCount?: number;
  exnessBalanceIdr?: number | null;
  onSelectDesk: (desk: DeskNumber) => void;
  onSelectRingAgent?: (agentId: RingSquadAgentId) => void;
  onOpenMeeting: () => void;
  onOpenMonitor: (tab: WallLcdMonitorId) => void;
  show3dLabels?: boolean;
  onToggle3dLabels?: () => void;
  isPaused?: boolean;
}

// Module-scope reusable scratch math objects (Zero GC inside render loop)
const _projVec = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _rayMouse = new THREE.Vector2();
const _beamStart = new THREE.Vector3();
const _beamEnd = new THREE.Vector3();
const _beamMid = new THREE.Vector3();
const _clampedTarget = { x: 0, z: 0 };
const _stepOut = { x: 0, z: 0 };

interface FloorCircleObstacle {
  x: number;
  z: number;
  r: number;
  ignoreForDeskId?: DeskNumber;
}

interface FloorBoxObstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const MAX_WALK_RADIUS = 32.6;

function resolvePointOutOfObstacles(
  px: number,
  pz: number,
  circles: FloorCircleObstacle[],
  boxes: FloorBoxObstacle[],
  ignoreDeskId: DeskNumber | null,
  extraPad = 0
): { x: number; z: number } {
  let x = px;
  let z = pz;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      if (ignoreDeskId !== null && c.ignoreForDeskId === ignoreDeskId) continue;
      const dx = x - c.x;
      const dz = z - c.z;
      const minR = c.r + extraPad;
      const dSq = dx * dx + dz * dz;
      if (dSq < minR * minR) {
        const d = Math.sqrt(dSq);
        if (d > 0.0001) {
          x = c.x + (dx / d) * minR;
          z = c.z + (dz / d) * minR;
        } else {
          x = c.x + minR;
        }
      }
    }
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const minX = b.minX - extraPad;
      const maxX = b.maxX + extraPad;
      const minZ = b.minZ - extraPad;
      const maxZ = b.maxZ + extraPad;
      if (x > minX && x < maxX && z > minZ && z < maxZ) {
        const dL = x - minX;
        const dR = maxX - x;
        const dT = z - minZ;
        const dB = maxZ - z;
        const m = Math.min(dL, dR, dT, dB);
        if (m === dL) x = minX;
        else if (m === dR) x = maxX;
        else if (m === dT) z = minZ;
        else z = maxZ;
      }
    }
    const rLen = Math.hypot(x, z);
    if (rLen > MAX_WALK_RADIUS) {
      x = (x / rLen) * MAX_WALK_RADIUS;
      z = (z / rLen) * MAX_WALK_RADIUS;
    }
  }
  _clampedTarget.x = x;
  _clampedTarget.z = z;
  return _clampedTarget;
}

/** Zero-GC 2D predictive tangential obstacle-avoidance & hard collision resolution */
function stepCharacterWithAvoidance(
  curX: number,
  curZ: number,
  rawTargetX: number,
  rawTargetZ: number,
  maxStep: number,
  charSeed: number,
  ignoreDeskId: DeskNumber | null,
  circles: FloorCircleObstacle[],
  boxes: FloorBoxObstacle[]
): { x: number; z: number } {
  const goal = resolvePointOutOfObstacles(rawTargetX, rawTargetZ, circles, boxes, ignoreDeskId, 0.08);
  const gx = goal.x;
  const gz = goal.z;

  const toGoalX = gx - curX;
  const toGoalZ = gz - curZ;
  const distToGoal = Math.hypot(toGoalX, toGoalZ);

  if (distToGoal < 0.035) {
    _stepOut.x = curX;
    _stepOut.z = curZ;
    return _stepOut;
  }

  const baseDirX = toGoalX / distToGoal;
  const baseDirZ = toGoalZ / distToGoal;
  let steerX = baseDirX;
  let steerZ = baseDirZ;

  // Predictive tangential avoidance around circles (Trading Ring, Bull Plaza, Desks, Kiosks, Podium, Racks)
  for (let i = 0; i < circles.length; i++) {
    const c = circles[i];
    if (ignoreDeskId !== null && c.ignoreForDeskId === ignoreDeskId) continue;
    const toObsX = c.x - curX;
    const toObsZ = c.z - curZ;
    const obsDist = Math.hypot(toObsX, toObsZ);
    const feelR = c.r + 1.85;
    if (obsDist < feelR && obsDist > 0.001) {
      const toward = (toObsX * baseDirX + toObsZ * baseDirZ) / obsDist;
      if (toward > 0.05) {
        const urgency = Math.max(0, 1 - (obsDist - c.r) / 1.85);
        const nx = -toObsX / obsDist;
        const nz = -toObsZ / obsDist;
        // Pick deterministic tangent side toward the goal
        const cross = baseDirX * toObsZ - baseDirZ * toObsX;
        const side = Math.abs(cross) > 0.15 ? (cross >= 0 ? 1 : -1) : charSeed % 2 === 0 ? 1 : -1;
        const tanX = -nz * side;
        const tanZ = nx * side;
        steerX += (nx * 0.85 + tanX * 1.95) * urgency;
        steerZ += (nz * 0.85 + tanZ * 1.95) * urgency;
      }
    }
  }

  // Predictive tangential avoidance around AABB walls, conference table & counters
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const nearX = Math.max(b.minX, Math.min(curX, b.maxX));
    const nearZ = Math.max(b.minZ, Math.min(curZ, b.maxZ));
    const awayX = curX - nearX;
    const awayZ = curZ - nearZ;
    const bDist = Math.hypot(awayX, awayZ);
    if (bDist < 1.55 && bDist > 0.001) {
      const nx = awayX / bDist;
      const nz = awayZ / bDist;
      const into = -(nx * baseDirX + nz * baseDirZ);
      if (into > 0.05) {
        const urgency = (1.55 - bDist) / 1.55;
        // Slide tangent along wall toward goal
        const tx1 = -nz;
        const tz1 = nx;
        const dot1 = tx1 * baseDirX + tz1 * baseDirZ;
        const slideSign = Math.abs(dot1) > 0.08 ? (dot1 >= 0 ? 1 : -1) : charSeed % 2 === 0 ? 1 : -1;
        steerX += (nx * 0.75 + tx1 * slideSign * 1.85) * urgency;
        steerZ += (nz * 0.75 + tz1 * slideSign * 1.85) * urgency;
      }
    }
  }

  const steerLen = Math.hypot(steerX, steerZ);
  if (steerLen > 0.001) {
    steerX /= steerLen;
    steerZ /= steerLen;
  } else {
    steerX = baseDirX;
    steerZ = baseDirZ;
  }

  const stepLen = Math.min(distToGoal, maxStep);
  const resolved = resolvePointOutOfObstacles(
    curX + steerX * stepLen,
    curZ + steerZ * stepLen,
    circles,
    boxes,
    ignoreDeskId,
    0.02
  );
  _stepOut.x = resolved.x;
  _stepOut.z = resolved.z;
  return _stepOut;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

const RobloxOfficeScene3DInner: React.FC<RobloxOfficeScene3DProps> = (props) => {
  const {
    agents,
    isMeetingActive,
    meetingRemainingSec,
    officeMood,
    onSelectDesk,
    onOpenMeeting,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const latestPropsRef = useRef<RobloxOfficeScene3DProps>(props);
  latestPropsRef.current = props;

  const labelElRefs = useRef<Partial<Record<DeskNumber, HTMLButtonElement | null>>>({});
  const ringLabelElRefs = useRef<Partial<Record<RingSquadAgentId, HTMLButtonElement | null>>>({});
  const ringBiasElRef = useRef<HTMLButtonElement | null>(null);
  const zoneElRefs = useRef<{
    boardroom: HTMLButtonElement | null;
    lounge: HTMLDivElement | null;
    audit: HTMLButtonElement | null;
    bell: HTMLButtonElement | null;
  }>({ boardroom: null, lounge: null, audit: null, bell: null });

  const [activePreset, setActivePreset] = useState<CameraPresetKey>('ISOMETRIC');
  const [dockOpen, setDockOpen] = useState<boolean>(true);
  const [localShow3dLabels, setLocalShow3dLabels] = useState<boolean>(true);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hoveredTargetLabel, setHoveredTargetLabel] = useState<string | null>(null);
  const [bellBannerText, setBellBannerText] = useState<string | null>(null);
  const [isTourPlaying, setIsTourPlaying] = useState<boolean>(false);
  const [tourSpeed, setTourSpeed] = useState<TourSpeedPreset>(1);
  const [activeTourStopIdx, setActiveTourStopIdx] = useState<number>(0);

  const effectiveShow3dLabels = props.show3dLabels ?? localShow3dLabels;
  const handleToggle3dLabels = () => {
    if (props.onToggle3dLabels) {
      props.onToggle3dLabels();
    } else {
      setLocalShow3dLabels((v) => !v);
    }
  };

  const cameraTransitionRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
  }>({
    active: false,
    pos: CAMERA_PRESETS.ISOMETRIC.pos,
    target: CAMERA_PRESETS.ISOMETRIC.target,
  });

  const tourPlayingRef = useRef<boolean>(false);
  const tourSpeedRef = useRef<TourSpeedPreset>(1);
  const tourStateRef = useRef<{ stopIdx: number; stopElapsed: number }>({
    stopIdx: 0,
    stopElapsed: 0,
  });

  const wallMonitorRigRef = useRef<WallMonitorRig | null>(null);
  const tradingRingRigRef = useRef<CircularTradingRingRig | null>(null);
  const bellRingRemainingRef = useRef<number>(0);
  const bellBannerTimerRef = useRef<number>(0);
  const resumeLoopRef = useRef<(() => void) | null>(null);

  const stop3dTour = () => {
    tourPlayingRef.current = false;
    setIsTourPlaying(false);
  };

  const toggle3dTour = () => {
    if (tourPlayingRef.current) {
      stop3dTour();
    } else {
      cameraTransitionRef.current.active = false;
      tourStateRef.current.stopIdx = 0;
      tourStateRef.current.stopElapsed = 0;
      tourPlayingRef.current = true;
      setActiveTourStopIdx(0);
      setIsTourPlaying(true);
    }
  };

  const handleSelectTourSpeed = (preset: TourSpeedPreset) => {
    tourSpeedRef.current = preset;
    setTourSpeed(preset);
  };

  const triggerCameraPreset = (key: CameraPresetKey) => {
    if (tourPlayingRef.current) {
      stop3dTour();
    }
    setActivePreset(key);
    const p = CAMERA_PRESETS[key];
    cameraTransitionRef.current = {
      active: true,
      pos: p.pos,
      target: p.target,
    };
  };

  const triggerOpeningBell = () => {
    playExchangeBell();
    bellRingRemainingRef.current = 1.85;
    setBellBannerText('OPENING BELL WALL STREET DIBUNYIKAN · LANTAI BURSA XAUUSD AKTIF');
    window.clearTimeout(bellBannerTimerRef.current);
    bellBannerTimerRef.current = window.setTimeout(() => {
      setBellBannerText(null);
    }, 2600);
  };

  useEffect(() => {
    return () => {
      window.clearTimeout(bellBannerTimerRef.current);
    };
  }, []);

  // Resume render loop cleanly whenever modals close
  useEffect(() => {
    if (!props.isPaused) {
      resumeLoopRef.current?.();
    }
  }, [props.isPaused]);

  // Refresh all 5 live Wall Monitor canvases + 360° Scrolling LED Ticker Ring canvas on live data change
  useEffect(() => {
    if (props.isPaused) return;
    const payload = {
      engine: props.engine,
      feed: props.feed,
      trades: props.trades,
      killSwitchActive: props.killSwitchActive,
      newsIntel: props.newsIntel,
      ocoLogCount: props.ocoLogCount,
      ictLogCount: props.ictLogCount,
      exnessBalanceIdr: props.exnessBalanceIdr,
    };

    const rig = wallMonitorRigRef.current;
    if (rig) {
      drawWallMonitorFarLeftCommand(rig.farLeftCanvas, payload);
      drawWallMonitorLeftTrend(rig.leftCanvas, payload);
      drawWallMonitorCenterChart(rig.centerCanvas, payload);
      drawWallMonitorRightPnl(rig.rightCanvas, payload);
      drawWallMonitorFarRightNews(rig.farRightCanvas, payload);
      rig.farLeftTexture.needsUpdate = true;
      rig.leftTexture.needsUpdate = true;
      rig.centerTexture.needsUpdate = true;
      rig.rightTexture.needsUpdate = true;
      rig.farRightTexture.needsUpdate = true;
    }

    const ringRig = tradingRingRigRef.current;
    if (ringRig) {
      drawTickerRingCanvas(ringRig.tickerCanvas, payload);
      ringRig.tickerTexture.needsUpdate = true;
    }
  }, [
    props.isPaused,
    props.engine.bid,
    props.engine.ask,
    props.engine.adx14,
    props.engine.effectiveBias,
    props.engine.dmsBias,
    props.engine.isRunning,
    props.engine.isWeekendWita,
    props.engine.activeDesk,
    props.engine.activeSession,
    props.engine.lotSize,
    props.engine.openPositions.length,
    props.engine.pendingOrders.length,
    props.engine.atrVolatilitySynergy?.atrM15,
    props.engine.atrVolatilitySynergy?.volatilityRegime,
    props.feed?.xauusd,
    props.feed?.xauusdChange,
    props.trades.length,
    props.killSwitchActive,
    props.newsIntel?.fetchedAt,
    props.ocoLogCount,
    props.ictLogCount,
    props.exnessBalanceIdr,
  ]);

  // Mount Three.js scene ONCE
  useEffect(() => {
    const mount = canvasMountRef.current;
    const container = containerRef.current;
    if (!mount || !container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL tidak tersedia pada perangkat ini.');
      return;
    }

    const initW = Math.max(320, container.clientWidth);
    const initH = Math.max(240, container.clientHeight);
    renderer.setSize(initW, initH);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.25));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglError('Konteks WebGL 3D terputus sementara — memulihkan...');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(SLATE_PALETTE.bgSky);
    scene.fog = new THREE.Fog(SLATE_PALETTE.fogColor, 130, 360);

    // Studio environment reflections (PMREM + RoomEnvironment) on every device
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, initW / initH, 0.5, 680);
    camera.position.set(...CAMERA_PRESETS.ISOMETRIC.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.ISOMETRIC.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.screenSpacePanning = false;
    controls.minDistance = 6.5;
    controls.maxDistance = 145;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.update();

    const onControlsStart = () => {
      cameraTransitionRef.current.active = false;
      if (tourPlayingRef.current) {
        tourPlayingRef.current = false;
        setIsTourPlaying(false);
      }
    };
    controls.addEventListener('start', onControlsStart);

    // Elegant Dark-Night 3-Point Architectural Lighting (keeps agents & desks crisp while navy neon pops)
    const hemiLight = new THREE.HemisphereLight(0x527cc2, 0x070d1a, 0.78);
    hemiLight.position.set(0, 68, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xeaf2ff, 1.18);
    keyLight.position.set(38, 62, 42);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 12;
    keyLight.shadow.camera.far = 160;
    keyLight.shadow.camera.left = -44;
    keyLight.shadow.camera.right = 44;
    keyLight.shadow.camera.top = 36;
    keyLight.shadow.camera.bottom = -36;
    keyLight.shadow.bias = -0.0006;
    keyLight.shadow.normalBias = 0.03;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2563eb, 0.92);
    rimLight.position.set(-40, 36, -34);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const pool = createRobloxAssetPool();
    const clickableMeshes: THREE.Object3D[] = [];

    // 0A. Surrounding 360° Towering Wall Street Financial District Skyscrapers & Sky Dome
    const skylineRig: WallStreetSkylineRig = createWallStreetSkyline(maxAniso);
    scene.add(skylineRig.group);

    // 0B. Floating 2.5x Grand Trading Floor Deck (80m x 60m) with Navy Structural Keel & Levitation Rim
    const floatingDeckRig: FloatingDeckRig = createFloatingDeckStructure(pool, maxAniso);
    scene.add(floatingDeckRig.group);

    // Subtle ADX H4 Heat-Glow Overlay Plane (low opacity preserves matte black floor contrast)
    const heatGlowMat = new THREE.MeshBasicMaterial({
      color: 0x1d4ed8,
      transparent: true,
      opacity: 0.03,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const heatGlowPlane = new THREE.Mesh(
      new THREE.CircleGeometry(FLOOR_RADIUS - 1.2, 64),
      heatGlowMat
    );
    heatGlowPlane.rotation.x = -Math.PI / 2;
    heatGlowPlane.position.y = 0.04;
    scene.add(heatGlowPlane);

    // 1. Grand Wall Street Multi-Screen Curved ½-Circle LCD Wall (5 clickable live bays)
    const wallMonitorRig = createWallMonitorUnit(pool, maxAniso);
    scene.add(wallMonitorRig.group);
    wallMonitorRigRef.current = wallMonitorRig;
    clickableMeshes.push(
      wallMonitorRig.hitMeshes.COMMAND,
      wallMonitorRig.hitMeshes.DESKS,
      wallMonitorRig.hitMeshes.CHART,
      wallMonitorRig.hitMeshes.PNL,
      wallMonitorRig.hitMeshes.NEWS
    );

    // 2. Central Circular Trading Ring + 16-Screen Monitor Tower + 360° Scrolling LED Ticker Halo + Center Bias Indicator
    const tradingRingRig: CircularTradingRingRig = createCircularTradingRing(pool, maxAniso);
    scene.add(tradingRingRig.group);
    tradingRingRigRef.current = tradingRingRig;
    clickableMeshes.push(tradingRingRig.biasCenterHitMesh);

    // 3. 4-Zone World Exchange Clock Board + Interactive Brass Opening Bell Podium
    const clockAndBellRig: WorldClockAndBellRig = createWorldClockAndBellPodium(pool, maxAniso);
    scene.add(clockAndBellRig.group);
    clickableMeshes.push(clockAndBellRig.bellHitMesh);

    // Initial live texture draw for all 5 Curved LCD Wall bays + 360° LED Ticker Ring
    const initPayload = {
      engine: latestPropsRef.current.engine,
      feed: latestPropsRef.current.feed,
      trades: latestPropsRef.current.trades,
      killSwitchActive: latestPropsRef.current.killSwitchActive,
      newsIntel: latestPropsRef.current.newsIntel,
      ocoLogCount: latestPropsRef.current.ocoLogCount,
      ictLogCount: latestPropsRef.current.ictLogCount,
      exnessBalanceIdr: latestPropsRef.current.exnessBalanceIdr,
    };
    drawWallMonitorFarLeftCommand(wallMonitorRig.farLeftCanvas, initPayload);
    drawWallMonitorLeftTrend(wallMonitorRig.leftCanvas, initPayload);
    drawWallMonitorCenterChart(wallMonitorRig.centerCanvas, initPayload);
    drawWallMonitorRightPnl(wallMonitorRig.rightCanvas, initPayload);
    drawWallMonitorFarRightNews(wallMonitorRig.farRightCanvas, initPayload);
    wallMonitorRig.farLeftTexture.needsUpdate = true;
    wallMonitorRig.leftTexture.needsUpdate = true;
    wallMonitorRig.centerTexture.needsUpdate = true;
    wallMonitorRig.rightTexture.needsUpdate = true;
    wallMonitorRig.farRightTexture.needsUpdate = true;

    drawTickerRingCanvas(tradingRingRig.tickerCanvas, initPayload);
    tradingRingRig.tickerTexture.needsUpdate = true;

    // 4. Top-Left Ruang Rapat (Boardroom 30s AI Brainstorming)
    const boardroomRig: BoardroomRig = createBoardroomZone(pool, latestPropsRef.current.meetingCoords);
    scene.add(boardroomRig.group);
    clickableMeshes.push(boardroomRig.hitMesh);

    // 5. Satellite 7 Primary AI Agent Desks (#1..#6 around Ring + #7 Executive AI Suite) & Avatars
    const deskRigs = new Map<DeskNumber, DeskUnitRig>();
    const avatarRigs = new Map<DeskNumber, RobloxAvatarRig>();

    latestPropsRef.current.desksMeta.forEach((meta) => {
      const home = latestPropsRef.current.deskHomeCoords[meta.id];
      const rotY = home.rotY ?? 0;
      const deskRig =
        meta.id === 7
          ? createExecutiveOfficeZone(pool, meta, home.homeX, home.homeY)
          : createCurvedTradingDesk(pool, meta, home.homeX, home.homeY, meta.id % 2 === 1, rotY);
      scene.add(deskRig.group);
      deskRigs.set(meta.id, deskRig);
      clickableMeshes.push(deskRig.hitMesh);

      const avatarRig = createRobloxAvatar(pool, meta);
      const initX = pctToWorldX(home.homeX);
      const initZ = pctToWorldZ(home.homeY);
      avatarRig.currentX = initX;
      avatarRig.currentZ = initZ;
      avatarRig.currentYaw = meta.id === 7 ? Math.PI : Math.PI + rotY;
      avatarRig.root.position.set(initX, 0, initZ);
      avatarRig.root.rotation.y = avatarRig.currentYaw;
      scene.add(avatarRig.root);
      avatarRigs.set(meta.id, avatarRig);
      clickableMeshes.push(avatarRig.hitMesh);
    });

    // 6. 10 Pooled Wall Street Dummy Floor Traders (6 Runners + 4 Phone Specialists)
    const dummyCrowdRig: DummyCrowdPoolRig = createDummyTraderCrowd(pool);
    scene.add(dummyCrowdRig.group);

    // 6B. 6 Clickable Animated ICT-DMS Ring Squad Agents seated around the Trading Ring (replacing 6 former Ring dummies)
    const ringSquadRig: RingSquadPoolRig = createRingSquadAvatars(pool);
    scene.add(ringSquadRig.group);
    ringSquadRig.hitMeshes.forEach((m) => clickableMeshes.push(m));

    // 7. Right Wing (Espresso/Cooldown Lounge + Archive + Institutional Server Racks)
    const rightWing = createRightWingZones(pool);
    scene.add(rightWing);

    // 8. Front Entrance Balustrade, Brass Stanchions & Marble Porch
    const frontZone = createReceptionAndEntranceZone(pool);
    scene.add(frontZone);

    // 8B. Wall Street Iconic Showcase Landmarks (Rotating Charging Gold Bull Plaza, Dual Market Kiosks, Brass Entrance Arch)
    const showcaseRig: WallStreetShowcaseRig = createWallStreetShowcaseLandmarks();
    scene.add(showcaseRig.group);

    // 8C. Static 2D Obstacle Map for Zero-Collision Character Navigation (OCO Agents + Floor Runners)
    const floorCircleObstacles: FloorCircleObstacle[] = [
      // Central Trading Ring + 6 Ring Squad chairs
      { x: RING_CENTER_X, z: RING_CENTER_Z, r: 10.15 },
      // Charging Gold Bull Plaza at (0, +15.8)
      { x: 0, z: 15.8, r: 3.45 },
      // Brass Opening Bell Podium at (0, -26.8)
      { x: 0, z: -26.8, r: 2.85 },
      // Dual Wall Street Market Kiosks
      { x: -14.0, z: -21.5, r: 2.05 },
      { x: 14.0, z: -21.5, r: 2.05 },
      // East Lounge Round Table
      { x: 21.52, z: -8.28, r: 2.45 },
      // Institutional Server Racks
      { x: 26.8, z: -2.2, r: 1.75 },
      { x: 27.6, z: 0.6, r: 1.75 },
      { x: 26.9, z: 3.4, r: 1.75 },
      // Southern Entrance Arch Columns
      { x: -5.2, z: 33.2, r: 1.3 },
      { x: 5.2, z: 33.2, r: 1.3 },
      // Curved LCD Potted Plants
      { x: Math.sin((-21 * Math.PI) / 180) * 31.8, z: -Math.cos((-21 * Math.PI) / 180) * 31.8, r: 1.4 },
      { x: Math.sin((21 * Math.PI) / 180) * 31.8, z: -Math.cos((21 * Math.PI) / 180) * 31.8, r: 1.4 },
      // Meja 7 Executive Command Console (chair sits at z=-15.6; console extends north around z=-17.7)
      { x: 0, z: -17.7, r: 3.1, ignoreForDeskId: 7 },
    ];

    // Add Satellite Desk Consoles M1..M6 dynamically from deskHomeCoords
    ([1, 2, 3, 4, 5, 6] as DeskNumber[]).forEach((deskId) => {
      const home = latestPropsRef.current.deskHomeCoords[deskId];
      if (!home) return;
      const wx = pctToWorldX(home.homeX);
      const wz = pctToWorldZ(home.homeY);
      const rotY = home.rotY ?? 0;
      floorCircleObstacles.push({
        x: wx - 1.85 * Math.sin(rotY),
        z: wz - 1.85 * Math.cos(rotY),
        r: 2.65,
        ignoreForDeskId: deskId,
      });
    });

    // Dedicated obstacle map for Ring Agent 1 QnA walk: keeps Trading Ring physical counter (r=7.95)
    // while allowing smooth exit/entry from Agent 1's own chair at R=8.85 without bounce-back.
    const ringAgent1CircleObstacles: FloorCircleObstacle[] = floorCircleObstacles.map((c, idx) =>
      idx === 0 ? { x: c.x, z: c.z, r: 7.95 } : c
    );

    const floorBoxObstacles: FloorBoxObstacle[] = [
      // West Boardroom Conference Table (clear of all 7 meeting chairs)
      { minX: -23.95, maxX: -19.09, minZ: -11.35, maxZ: -2.65 },
      // West Boardroom Glass Partition Screen
      { minX: -16.35, maxX: -15.05, minZ: -12.6, maxZ: -2.4 },
      // West Boardroom North Credenza & Wall TV
      { minX: -24.6, maxX: -18.4, minZ: -14.3, maxZ: -12.65 },
      // East Lounge Glass Partition Screen
      { minX: 15.45, maxX: 16.6, minZ: -13.9, maxZ: -5.1 },
      // East Lounge Espresso Counter
      { minX: 17.95, maxX: 25.1, minZ: -14.8, maxZ: -12.6 },
    ];

    const agentMotionMap = new Map<DeskNumber, { walkPhase: number; walkBlend: number }>();
    latestPropsRef.current.desksMeta.forEach((m) => {
      agentMotionMap.set(m.id, { walkPhase: m.id * 0.92, walkBlend: 0 });
    });

    // 9. Reusable Zero-GC 3D Inter-Agent Communication Arc
    const commArcRig: InterAgentCommArcRig = createInterAgentCommArc();
    scene.add(commArcRig.group);

    // 10. 3D Chained Scout Relay Energy Arcs (Meja 4 -> Meja 7 AI Indicator -> Meja 1 OCO)
    const makeArcMesh = (x1: number, z1: number, x2: number, z2: number, colorHex: number) => {
      const p1 = new THREE.Vector3(x1, 3.2, z1);
      const p2 = new THREE.Vector3(x2, 3.2, z2);
      const mid = new THREE.Vector3((x1 + x2) * 0.5, 8.6, (z1 + z2) * 0.5);
      const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
      const geo = new THREE.TubeGeometry(curve, 24, 0.16, 8, false);
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.88,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, mat };
    };

    const m4Home = latestPropsRef.current.deskHomeCoords[4];
    const m7Home = latestPropsRef.current.deskHomeCoords[7];
    const m1Home = latestPropsRef.current.deskHomeCoords[1];
    const relayLeg1 = makeArcMesh(
      pctToWorldX(m4Home.homeX),
      pctToWorldZ(m4Home.homeY),
      pctToWorldX(m7Home.homeX),
      pctToWorldZ(m7Home.homeY),
      0x34d399
    );
    const relayLeg2 = makeArcMesh(
      pctToWorldX(m7Home.homeX),
      pctToWorldZ(m7Home.homeY),
      pctToWorldX(m1Home.homeX),
      pctToWorldZ(m1Home.homeY),
      0x22d3ee
    );

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycaster for crisp click & hover interaction (distinguishes orbit drag vs click)
    const raycaster = new THREE.Raycaster();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverTs = 0;

    const getHitTarget = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _rayMouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _rayMouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_rayMouse, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      return hits.length > 0 ? hits[0].object : null;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 6) return;
      const hit = getHitTarget(e.clientX, e.clientY);
      if (!hit) return;
      const ud = hit.userData;
      const lp = latestPropsRef.current;
      if (ud.kind === 'DESK' && ud.deskId) {
        if (lp.isMeetingActive) lp.onOpenMeeting();
        else lp.onSelectDesk(ud.deskId as DeskNumber);
      } else if (ud.kind === 'RING_AGENT' && ud.ringAgentId) {
        lp.onSelectRingAgent?.(ud.ringAgentId as RingSquadAgentId);
      } else if (ud.kind === 'MEETING') {
        lp.onOpenMeeting();
      } else if (ud.kind === 'MONITOR' && ud.tab) {
        lp.onOpenMonitor(ud.tab as WallLcdMonitorId);
      } else if (ud.kind === 'BELL') {
        triggerOpeningBell();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTs < 65) return;
      lastHoverTs = now;
      const hit = getHitTarget(e.clientX, e.clientY);
      if (!hit) {
        renderer.domElement.style.cursor = 'grab';
        setHoveredTargetLabel(null);
        return;
      }
      renderer.domElement.style.cursor = 'pointer';
      const ud = hit.userData;
      if (ud.kind === 'DESK' && ud.deskId) {
        const m = latestPropsRef.current.desksMeta.find((d) => d.id === ud.deskId);
        setHoveredTargetLabel(m ? `${m.tag} — Klik untuk kontrol meja` : `Meja #${ud.deskId}`);
      } else if (ud.kind === 'RING_AGENT' && ud.ringAgentId) {
        const ra = latestPropsRef.current.ringSquad?.agents?.find((a) => a.id === ud.ringAgentId);
        setHoveredTargetLabel(
          ra
            ? `ICT-DMS Ring Squad · ${ra.name} (${ra.role}) [${ra.status}] — Klik untuk Modal Squad`
            : `ICT-DMS Ring Squad · Agent #${ud.ringAgentId} — Klik untuk Modal Squad`
        );
      } else if (ud.kind === 'MEETING') {
        setHoveredTargetLabel('Ruang Rapat 30s — Klik untuk Notulen & Brainstorming');
      } else if (ud.kind === 'BELL') {
        setHoveredTargetLabel('Podium Bel Bursa Wall Street — Klik untuk membunyikan bel!');
      } else if (ud.kind === 'MONITOR') {
        const labelMap: Record<WallLcdMonitorId, string> = {
          COMMAND: 'LCD 1 · Kontrol Engine, Kill Switch & CCTV — Klik untuk perbesar',
          DESKS: 'LCD 2 · Meja OCO 1–7 & Bias 6-TF — Klik untuk perbesar',
          CHART: 'LCD 3 · Chart TradingView XAUUSD — Klik untuk perbesar',
          PNL: 'LCD 4 · Live PnL, Jurnal & Buku Kas — Klik untuk perbesar',
          NEWS: 'LCD 5 · News Tape ForexFactory & Volatilitas — Klik untuk perbesar',
        };
        setHoveredTargetLabel(labelMap[ud.tab as WallLcdMonitorId] || 'Layar LCD 3D — Klik untuk perbesar');
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    let viewW = initW;
    let viewH = initH;
    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      viewW = Math.max(320, container.clientWidth);
      viewH = Math.max(240, container.clientHeight);
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
      renderer.setSize(viewW, viewH);
    });
    resizeObserver.observe(container);

    let lastFrameMs = performance.now();
    let elapsedSec = 0;
    let frameId = 0;
    let disposed = false;
    let loopRunning = false;
    let lastClockRedrawSec = -1;
    let lastObservedRingBiasAt = '';
    let biasShiftReactionRemaining = 0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl && 'fenceSync' in gl ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (gl) gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync && gl) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl?.SIGNALED;
        if (state === gl?.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync && gl) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const badgeCache = new WeakMap<HTMLElement, { x: number; y: number; visible: boolean }>();

    const projectDomBadge = (el: HTMLElement | null, wx: number, wy: number, wz: number) => {
      if (!el) return;
      _projVec.set(wx, wy, wz).project(camera);
      const visible = _projVec.z >= -1 && _projVec.z <= 1;
      const prev = badgeCache.get(el);
      if (!visible) {
        if (!prev || prev.visible) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          badgeCache.set(el, { x: -9999, y: -9999, visible: false });
        }
        return;
      }
      const sx = (_projVec.x * 0.5 + 0.5) * viewW;
      const sy = (-_projVec.y * 0.5 + 0.5) * viewH;
      if (prev && prev.visible && Math.abs(prev.x - sx) < 0.5 && Math.abs(prev.y - sy) < 0.5) {
        return;
      }
      if (!prev || !prev.visible) {
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
      }
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      badgeCache.set(el, { x: sx, y: sy, visible: true });
    };

    const tick = () => {
      if (disposed || document.hidden || latestPropsRef.current.isPaused) {
        loopRunning = false;
        return;
      }
      const nowMs = performance.now();
      const dt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;
      elapsedSec += dt;
      const elapsed = elapsedSec;
      const lp = latestPropsRef.current;

      // 1. Continuous 29-Stop Wall Street 3D Auto-Tour OR Smooth Camera Preset Interpolation
      if (tourPlayingRef.current) {
        const speed = tourSpeedRef.current;
        const ts = tourStateRef.current;
        let stop = TOUR_STOPS[ts.stopIdx];
        ts.stopElapsed += dt * speed;
        if (ts.stopElapsed >= stop.durationSec) {
          ts.stopElapsed -= stop.durationSec;
          ts.stopIdx = (ts.stopIdx + 1) % TOUR_STOPS.length;
          stop = TOUR_STOPS[ts.stopIdx];
          setActiveTourStopIdx(ts.stopIdx);
        }

        // Resolve live focus target (static Wall Street landmark, moving OCO Agent, or Ring Squad Agent)
        let tx = 0;
        let ty = 3.0;
        let tz = 0;
        if (stop.agentDeskId !== undefined) {
          const aRig = avatarRigs.get(stop.agentDeskId);
          if (aRig) {
            tx = aRig.currentX;
            ty = 2.25;
            tz = aRig.currentZ;
          }
        } else if (stop.ringAgentIdx !== undefined) {
          const rRig = ringSquadRig.agents[stop.ringAgentIdx];
          if (rRig) {
            tx = rRig.currentX;
            ty = 2.15;
            tz = rRig.currentZ;
          }
        } else if (stop.target) {
          tx = stop.target[0];
          ty = stop.target[1];
          tz = stop.target[2];
        }

        const orbitAngle = stop.startAngle + ts.stopElapsed * stop.orbitSpeed;
        const bobY = Math.sin(ts.stopElapsed * 0.85) * 0.45;
        _camGoalTarget.set(tx, ty, tz);
        _camGoalPos.set(
          tx + Math.sin(orbitAngle) * stop.radius,
          stop.height + bobY,
          tz + Math.cos(orbitAngle) * stop.radius
        );

        const tourLambda = 2.6 * Math.pow(speed, 0.72);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, tourLambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, tourLambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, tourLambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, tourLambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, tourLambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, tourLambda, dt);
      } else if (cameraTransitionRef.current.active) {
        _camGoalPos.set(...cameraTransitionRef.current.pos);
        _camGoalTarget.set(...cameraTransitionRef.current.target);
        const lambda = 5.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, lambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, lambda, dt);
        if (
          camera.position.distanceTo(_camGoalPos) < 0.08 &&
          controls.target.distanceTo(_camGoalTarget) < 0.05
        ) {
          cameraTransitionRef.current.active = false;
        }
      }
      controls.update();

      // 1B. Rotating Wall Street Landmarks (Charging Gold Bull Turntable, Brass Compass Ring & Dual Kiosk Holo Rings)
      showcaseRig.bullTurntable.rotation.y += dt * 0.42;
      showcaseRig.compassRing.rotation.z -= dt * 0.25;
      for (let k = 0; k < showcaseRig.kioskRings.length; k++) {
        showcaseRig.kioskRings[k].rotation.z += dt * (k % 2 === 0 ? 0.95 : -0.95);
      }

      // 2. 360° Scrolling LED Ticker Halo + Central ADX/DMS Bias Visual Indicator (Green=BUY, Red=SELL, Grey=NEUTRAL)
      const scrollSpeed = lp.engine.isRunning ? 0.068 : 0.038;
      tradingRingRig.tickerTexture.offset.x = (tradingRingRig.tickerTexture.offset.x + dt * scrollSpeed) % 1;
      const ringBias = lp.ringSquad?.bias ?? (lp.engine.effectiveBias === 'BULLISH' ? 'BUY' : lp.engine.effectiveBias === 'BEARISH' ? 'SELL' : 'NEUTRAL');
      const ringBiasHex =
        ringBias === 'BUY'
          ? 0x10b981
          : ringBias === 'SELL'
          ? 0xf43f5e
          : 0x64748b;
      tradingRingRig.ledAccentMat.color.setHex(ringBiasHex);
      tradingRingRig.ledAccentMat.emissive.setHex(ringBiasHex);
      tradingRingRig.ledAccentMat.emissiveIntensity = 0.72 + Math.sin(elapsed * 3.2) * 0.18;

      tradingRingRig.biasBeaconMat.color.setHex(ringBiasHex);
      tradingRingRig.biasBeaconMat.emissive.setHex(ringBiasHex);
      tradingRingRig.biasBeaconMat.emissiveIntensity =
        ringBias === 'NEUTRAL' ? 0.45 : 0.95 + Math.sin(elapsed * 4.2) * 0.25;
      tradingRingRig.biasFloorDiskMat.color.setHex(ringBiasHex);
      tradingRingRig.biasFloorDiskMat.opacity =
        ringBias === 'NEUTRAL' ? 0.12 : 0.24 + Math.sin(elapsed * 3.6) * 0.06;

      if (lp.ringSquad?.biasChangedAt && lp.ringSquad.biasChangedAt !== lastObservedRingBiasAt) {
        if (lastObservedRingBiasAt !== '') {
          biasShiftReactionRemaining = 2.8;
        }
        lastObservedRingBiasAt = lp.ringSquad.biasChangedAt;
      }
      if (biasShiftReactionRemaining > 0) {
        biasShiftReactionRemaining = Math.max(0, biasShiftReactionRemaining - dt);
      }

      // Subtle nocturnal breathing pulse across deck perimeter, corridor & center ring navy-blue neon
      const neonBreath = Math.sin(elapsed * 2.1);
      floatingDeckRig.levitationGlowMat.emissiveIntensity = 1.65 + neonBreath * 0.28;
      floatingDeckRig.neonCoreMat.emissiveIntensity = 1.9 + neonBreath * 0.26;
      floatingDeckRig.neonHaloMat.opacity = 0.32 + neonBreath * 0.06;
      tradingRingRig.ringNeonMat.emissiveIntensity = 2.0 + Math.sin(elapsed * 2.4 + 0.8) * 0.26;
      tradingRingRig.ringNeonHaloMat.opacity = 0.34 + Math.sin(elapsed * 2.4 + 0.8) * 0.06;

      // 3. 4-Zone World Exchange Clock Board (redraw strictly 1x per second)
      const nowSec = Math.floor(Date.now() / 1000);
      if (nowSec !== lastClockRedrawSec) {
        lastClockRedrawSec = nowSec;
        drawWorldClockBoardCanvas(clockAndBellRig.clockCanvas, lp.engine.activeSession || '');
        clockAndBellRig.clockTexture.needsUpdate = true;
      }

      // 4. Brass Opening Bell Mallet Strike & Resonance Animation
      if (bellRingRemainingRef.current > 0) {
        bellRingRemainingRef.current = Math.max(0, bellRingRemainingRef.current - dt);
        const r = bellRingRemainingRef.current;
        clockAndBellRig.malletPivot.rotation.z = Math.sin(r * 24) * 0.42;
        clockAndBellRig.bellBody.rotation.z = Math.sin(r * 34) * 0.09 * Math.min(1, r);
      } else {
        clockAndBellRig.malletPivot.rotation.z = THREE.MathUtils.damp(
          clockAndBellRig.malletPivot.rotation.z,
          -0.22,
          8,
          dt
        );
        clockAndBellRig.bellBody.rotation.z = THREE.MathUtils.damp(
          clockAndBellRig.bellBody.rotation.z,
          0,
          8,
          dt
        );
      }

      // 5. Subtle ADX H4 Heat-Glow Tint on Open Floor (calibrated low for dark matte-black floor)
      const adxClamped = Math.max(12, Math.min(40, lp.engine.adx14 || 20));
      const adxRatio = (adxClamped - 12) / 28;
      if (adxRatio < 0.35) {
        heatGlowMat.color.setHex(0x1d4ed8);
        heatGlowMat.opacity = 0.024;
      } else if (adxRatio < 0.68) {
        heatGlowMat.color.setHex(0xf59e0b);
        heatGlowMat.opacity = 0.028;
      } else {
        heatGlowMat.color.setHex(0xf97316);
        heatGlowMat.opacity = 0.042;
      }

      // 6. Boardroom 30s Meeting Visuals
      boardroomRig.holoRingOuter.visible = lp.isMeetingActive;
      boardroomRig.holoRingInner.visible = lp.isMeetingActive;
      boardroomRig.speakerBeam.visible = lp.isMeetingActive;
      if (lp.isMeetingActive) {
        boardroomRig.holoRingOuter.rotation.z = elapsed * 0.9;
        boardroomRig.holoRingInner.rotation.z = -elapsed * 1.4;
        const meetingColor = lp.isMeetingFinalSynthesis
          ? 0x34d399
          : lp.isMeetingLoss
          ? 0xfbbf24
          : 0x22d3ee;
        boardroomRig.speakerBeamMat.color.setHex(meetingColor);
        boardroomRig.curbHighlightMat.emissive.setHex(meetingColor);
        boardroomRig.curbHighlightMat.emissiveIntensity = 0.25 + Math.sin(elapsed * 4) * 0.12;

        const sp = lp.meetingCoords[lp.activeMeetingSpeakerDesk];
        if (sp) {
          _beamStart.set(pctToWorldX(sp.x), 1.78, pctToWorldZ(sp.y));
          _beamEnd.set(pctToWorldX(23.1), 1.78, pctToWorldZ(38.3));
          _beamMid.copy(_beamStart).add(_beamEnd).multiplyScalar(0.5);
          const len = Math.max(0.1, _beamStart.distanceTo(_beamEnd));
          boardroomRig.speakerBeam.position.copy(_beamMid);
          boardroomRig.speakerBeam.scale.set(1, 1, len);
          boardroomRig.speakerBeam.lookAt(_beamEnd);
        }
      } else {
        boardroomRig.curbHighlightMat.emissive.setHex(0x000000);
        boardroomRig.curbHighlightMat.emissiveIntensity = 0;
      }

      // 7. Scout Relay 3D Energy Arcs (Meja 4 -> Meja 7 -> Meja 1)
      if (lp.activeScoutRelay) {
        const ph = lp.activeScoutRelay.phase;
        relayLeg1.mesh.visible = true;
        relayLeg2.mesh.visible = true;
        relayLeg1.mat.color.setHex(
          lp.activeScoutRelay.event.overridesTopDown6Tf ? 0xfbbf24 : 0x34d399
        );
        relayLeg1.mat.opacity =
          ph === 'M4_TO_M7' || ph === 'M7_AUDIT' ? 0.72 + Math.sin(elapsed * 8) * 0.22 : 0.28;
        relayLeg2.mat.color.setHex(
          lp.activeScoutRelay.event.direction === 'BUY' ? 0x34d399 : 0xfb7185
        );
        relayLeg2.mat.opacity =
          ph === 'M7_TO_M1' || ph === 'RETURN' ? 0.72 + Math.sin(elapsed * 8) * 0.22 : 0.28;
      } else {
        relayLeg1.mesh.visible = false;
        relayLeg2.mesh.visible = false;
      }

      // 8. Update All 7 Satellite Desks & 7 Primary AI Agents (Wall Street Personality + Mutual Comm Look-At)
      for (let i = 0; i < lp.agents.length; i++) {
        const ag = lp.agents[i];
        const rig = avatarRigs.get(ag.deskId);
        const deskRig = deskRigs.get(ag.deskId);

        if (deskRig) {
          const selMat = deskRig.selectionRing.material as THREE.MeshBasicMaterial;
          if (ag.isVetoBlocked) {
            selMat.color.setHex(0xe11d48);
            selMat.opacity = 0.62 + Math.sin(elapsed * 10) * 0.24;
          } else if (ag.isVetoSpeaker) {
            selMat.color.setHex(0xf59e0b);
            selMat.opacity = 0.58 + Math.sin(elapsed * 8) * 0.2;
          } else if (lp.selectedDesk === ag.deskId) {
            selMat.color.setHex(0xfbbf24);
            selMat.opacity = 0.72;
          } else if (ag.isExecuting) {
            selMat.color.setHex(0x22d3ee);
            selMat.opacity = 0.48 + Math.sin(elapsed * 5) * 0.16;
          } else if (ag.isCommActive) {
            selMat.color.setHex(0x38bdf8);
            selMat.opacity = 0.34 + Math.sin(elapsed * 4.5) * 0.12;
          } else {
            selMat.opacity = 0;
          }

          if (ag.isVetoBlocked) {
            deskRig.ledMat.color.setHex(0xf43f5e);
            deskRig.ledMat.emissive.setHex(0xe11d48);
            deskRig.ledMat.emissiveIntensity = 1.2 + Math.sin(elapsed * 12) * 0.4;
          } else if (ag.isVetoSpeaker) {
            deskRig.ledMat.color.setHex(0xf59e0b);
            deskRig.ledMat.emissive.setHex(0xd97706);
            deskRig.ledMat.emissiveIntensity = 1.05 + Math.sin(elapsed * 9) * 0.3;
          } else if (lp.isMeetingActive) {
            deskRig.ledMat.color.setHex(0xfbbf24);
            deskRig.ledMat.emissive.setHex(0xd97706);
            deskRig.ledMat.emissiveIntensity = 0.7 + Math.sin(elapsed * 5) * 0.3;
          } else if (ag.isExecuting) {
            deskRig.ledMat.color.setHex(0x22d3ee);
            deskRig.ledMat.emissive.setHex(0x06b6d4);
            deskRig.ledMat.emissiveIntensity = 1.05 + Math.sin(elapsed * 7) * 0.35;
          } else {
            deskRig.ledMat.color.setHex(0x34d399);
            deskRig.ledMat.emissive.setHex(0x10b981);
            deskRig.ledMat.emissiveIntensity = 0.8;
          }

          // Dedicated Small Session Status Indicator Pod per Desk:
          // Electric Navy-Blue Neon = Active Trading Session | Deep Crimson (Merah Padam) = Target/Loss Session Lock
          const isOcoLocked = Boolean(lp.sessionTargets?.oco?.locked);
          const isIctLocked = Boolean(lp.sessionTargets?.ict?.locked);
          const isDeskSessionLocked = ag.deskId === 7 ? isOcoLocked || isIctLocked : isOcoLocked;
          const isTradingSessionActive = Boolean(lp.engine.isRunning || lp.engine.activeSession);

          if (isDeskSessionLocked) {
            const emberPulse = Math.sin(elapsed * 2.2 + ag.deskId * 0.4);
            deskRig.sessionLedMat.color.setHex(0x991b1b);
            deskRig.sessionLedMat.emissive.setHex(0x7f1d1d);
            deskRig.sessionLedMat.emissiveIntensity = 0.72 + emberPulse * 0.18;
            deskRig.sessionHaloMat.color.setHex(0x991b1b);
            deskRig.sessionHaloMat.opacity = 0.24 + emberPulse * 0.06;
          } else if (isTradingSessionActive) {
            const neonPulse = Math.sin(elapsed * 3.0 + ag.deskId * 0.5);
            deskRig.sessionLedMat.color.setHex(SLATE_PALETTE.neonNavyBright);
            deskRig.sessionLedMat.emissive.setHex(SLATE_PALETTE.neonNavyEmissive);
            deskRig.sessionLedMat.emissiveIntensity = 2.05 + neonPulse * 0.28;
            deskRig.sessionHaloMat.color.setHex(SLATE_PALETTE.neonNavyCore);
            deskRig.sessionHaloMat.opacity = 0.44 + neonPulse * 0.09;
          } else {
            deskRig.sessionLedMat.color.setHex(0x1e293b);
            deskRig.sessionLedMat.emissive.setHex(0x0f172a);
            deskRig.sessionLedMat.emissiveIntensity = 0.18;
            deskRig.sessionHaloMat.color.setHex(0x1e293b);
            deskRig.sessionHaloMat.opacity = 0.06;
          }
        }

        if (!rig) continue;

        const targetX = pctToWorldX(ag.posX);
        const targetZ = pctToWorldZ(ag.posY);
        const prevX = rig.currentX;
        const prevZ = rig.currentZ;

        const maxAgentSpeed = lp.officeMood !== 'NEUTRAL' ? 11.2 : 8.4;
        const stepped = stepCharacterWithAvoidance(
          prevX,
          prevZ,
          targetX,
          targetZ,
          maxAgentSpeed * dt,
          ag.deskId,
          ag.deskId,
          floorCircleObstacles,
          floorBoxObstacles
        );

        let nextX = stepped.x;
        let nextZ = stepped.z;

        // Gentle inter-agent separation while moving so agents never clip through each other
        const rawMoved = Math.hypot(nextX - prevX, nextZ - prevZ);
        if (rawMoved > 0.004) {
          for (let j = 0; j < lp.agents.length; j++) {
            const other = lp.agents[j];
            if (other.deskId === ag.deskId) continue;
            const oRig = avatarRigs.get(other.deskId);
            if (!oRig) continue;
            const sepX = nextX - oRig.currentX;
            const sepZ = nextZ - oRig.currentZ;
            const sepD = Math.hypot(sepX, sepZ);
            if (sepD > 0.001 && sepD < 1.38) {
              const push = (1.38 - sepD) * 0.45;
              nextX += (sepX / sepD) * push;
              nextZ += (sepZ / sepD) * push;
            }
          }
          const finalSafe = resolvePointOutOfObstacles(
            nextX,
            nextZ,
            floorCircleObstacles,
            floorBoxObstacles,
            ag.deskId,
            0.02
          );
          nextX = finalSafe.x;
          nextZ = finalSafe.z;
        }

        rig.currentX = nextX;
        rig.currentZ = nextZ;
        rig.root.position.set(rig.currentX, 0, rig.currentZ);

        const actualDx = rig.currentX - prevX;
        const actualDz = rig.currentZ - prevZ;
        const actualMoved = Math.hypot(actualDx, actualDz);
        const actualSpeed = actualMoved / Math.max(0.001, dt);

        const motion = agentMotionMap.get(ag.deskId);
        if (motion) {
          if (actualMoved > 0.002) {
            motion.walkPhase += actualMoved * 1.48;
          }
          const targetBlend = actualSpeed > 0.34 ? Math.min(1, actualSpeed / 3.4) : 0;
          motion.walkBlend = THREE.MathUtils.damp(motion.walkBlend, targetBlend, 11, dt);
        }
        const walkBlend = motion?.walkBlend ?? 0;
        const walkPhase = motion?.walkPhase ?? ag.deskId * 0.92;
        // Strictly driven by actual ground displacement — ZERO walking in place!
        const actuallyWalking = walkBlend > 0.08 && actualSpeed > 0.25;

        // Determine Target Facing Yaw (includes Mutual Look-At when communicating with another AI Agent!)
        const homeSpec = lp.deskHomeCoords[ag.deskId];
        const homeRotY = homeSpec?.rotY ?? 0;
        let targetYaw = ag.deskId === 7 ? Math.PI : Math.PI + homeRotY;

        if (actuallyWalking && actualSpeed > 0.25) {
          targetYaw = Math.atan2(actualDx, actualDz);
        } else if (ag.animMode === 'MEETING_SEATED') {
          targetYaw = ag.deskId === 7 ? 0 : ag.seatFacing === 1 ? Math.PI / 2 : -Math.PI / 2;
        } else if (lp.officeMood === 'PARTY' || ag.isPanic || ag.isFlipping) {
          targetYaw = 0;
        } else if ((ag.isVetoSpeaker || ag.isVetoBlocked) && ag.commPartnerDeskId) {
          const partnerRig = avatarRigs.get(ag.commPartnerDeskId);
          if (partnerRig) {
            targetYaw = Math.atan2(
              partnerRig.currentX - rig.currentX,
              partnerRig.currentZ - rig.currentZ
            );
          }
        } else if (ag.isCommActive && ag.commPartnerDeskId) {
          const partnerRig = avatarRigs.get(ag.commPartnerDeskId);
          if (partnerRig) {
            targetYaw = Math.atan2(
              partnerRig.currentX - rig.currentX,
              partnerRig.currentZ - rig.currentZ
            );
          }
        } else if (ag.isRoaming) {
          targetYaw = ag.seatFacing === -1 ? -Math.PI / 2 : Math.PI / 2;
        }

        const yawDiff = shortestAngleDelta(rig.currentYaw, targetYaw);
        rig.currentYaw += yawDiff * Math.min(1, dt * 7.5);
        rig.root.rotation.y = rig.currentYaw;

        // Face expression swap (zero-cost single-material plane swap)
        const nextFaceMat =
          ag.isPanic || ag.isVetoBlocked
            ? rig.faceMatPanic
            : lp.officeMood === 'PARTY' || ag.isFlipping
            ? rig.faceMatHappy
            : rig.faceMatNormal;
        if (rig.faceMesh.material !== nextFaceMat) {
          rig.faceMesh.material = nextFaceMat;
        }

        // Party beer mug vs Role-specific Wall Street props
        const isParty = lp.officeMood === 'PARTY';
        rig.beerMug.visible = isParty;
        if (rig.rolePropLeft) rig.rolePropLeft.visible = !isParty;
        if (rig.rolePropRight) rig.rolePropRight.visible = !isParty;

        // Speaker Ring visible during Meeting Speaker, VETO Speaker, OR Active Inter-Agent Comm Speaker
        const showRing = ag.isMeetingSpeaker || Boolean(ag.isCommSpeaker) || Boolean(ag.isVetoSpeaker);
        rig.speakerRing.visible = showRing;
        if (showRing) {
          const ringMat = rig.speakerRing.material as THREE.MeshBasicMaterial;
          ringMat.color.setHex(ag.isVetoSpeaker ? 0xf43f5e : 0x38bdf8);
          const pulseScale = 1 + Math.sin(elapsed * 5.5) * 0.12;
          rig.speakerRing.scale.set(pulseScale, pulseScale, 1);
        }

        const phaseOffset = ag.deskId * 0.92;
        const t = elapsed + phaseOffset;

        // Reset articulated limbs cleanly
        rig.bodyGroup.position.set(0, 0, 0);
        rig.bodyGroup.rotation.set(0, 0, 0);
        rig.head.rotation.set(0, 0, 0);
        rig.leftArmPivot.rotation.set(0, 0, 0);
        rig.rightArmPivot.rotation.set(0, 0, 0);
        rig.leftLegPivot.rotation.set(0, 0, 0);
        rig.rightLegPivot.rotation.set(0, 0, 0);

        if (actuallyWalking) {
          const swing = Math.sin(walkPhase) * 0.66 * walkBlend;
          rig.leftLegPivot.rotation.x = swing;
          rig.rightLegPivot.rotation.x = -swing;
          rig.leftArmPivot.rotation.x = -swing * 0.72;
          rig.rightArmPivot.rotation.x = swing * 0.72;
          rig.bodyGroup.position.y = Math.abs(Math.sin(walkPhase)) * 0.1 * walkBlend;
          rig.bodyGroup.rotation.z = Math.sin(walkPhase) * 0.038 * walkBlend;
        } else if (ag.animMode === 'PARTY_JUMP') {
          const hop = Math.abs(Math.sin(elapsed * 7.5 + phaseOffset));
          rig.bodyGroup.position.y = hop * 0.45;
          rig.rightArmPivot.rotation.x = -2.35 + Math.sin(elapsed * 8 + phaseOffset) * 0.25;
          rig.leftArmPivot.rotation.x = -2.1 - Math.sin(elapsed * 8 + phaseOffset) * 0.2;
          rig.leftArmPivot.rotation.z = -0.25;
          rig.rightArmPivot.rotation.z = 0.25;
          rig.leftLegPivot.rotation.x = hop * 0.25;
          rig.rightLegPivot.rotation.x = -hop * 0.25;
        } else if (ag.animMode === 'FLIP_JUMP') {
          const hop = Math.abs(Math.sin(elapsed * 9.5 + phaseOffset));
          rig.bodyGroup.position.y = hop * 0.52;
          rig.leftArmPivot.rotation.x = -2.45;
          rig.rightArmPivot.rotation.x = -2.45;
          rig.bodyGroup.rotation.y = Math.sin(elapsed * 6) * 0.28;
        } else if (ag.animMode === 'PANIC') {
          rig.bodyGroup.position.x = Math.sin(elapsed * 32) * 0.06;
          rig.leftArmPivot.rotation.x = -2.7 + Math.sin(elapsed * 18) * 0.2;
          rig.rightArmPivot.rotation.x = -2.7 - Math.sin(elapsed * 18) * 0.2;
          rig.head.rotation.y = Math.sin(elapsed * 16) * 0.3;
        } else if (ag.animMode === 'MEETING_SEATED') {
          rig.bodyGroup.position.y = -0.22;
          rig.leftLegPivot.rotation.x = -Math.PI * 0.46;
          rig.rightLegPivot.rotation.x = -Math.PI * 0.46;
          if (ag.isMeetingSpeaker) {
            rig.rightArmPivot.rotation.x = -1.25 + Math.sin(elapsed * 6.5) * 0.35;
            rig.leftArmPivot.rotation.x = -0.9 + Math.cos(elapsed * 5.2) * 0.22;
            rig.head.rotation.x = Math.sin(elapsed * 5) * 0.1;
          } else {
            rig.leftArmPivot.rotation.x = -0.75;
            rig.rightArmPivot.rotation.x = -0.75;
            rig.head.rotation.y = Math.sin(t * 1.1) * 0.15;
          }
        } else if (ag.isVetoSpeaker) {
          // Meja 7 AI Indicator Authoritative VETO X-Cross / Palm-Stop Rejection Gesture
          rig.bodyGroup.position.y = Math.sin(elapsed * 6.5) * 0.04;
          rig.leftArmPivot.rotation.x = -1.92 + Math.sin(elapsed * 9) * 0.16;
          rig.leftArmPivot.rotation.z = -0.52;
          rig.rightArmPivot.rotation.x = -1.92 - Math.sin(elapsed * 9) * 0.16;
          rig.rightArmPivot.rotation.z = 0.52;
          rig.head.rotation.y = Math.sin(elapsed * 11) * 0.28;
          rig.head.rotation.x = -0.08;
        } else if (ag.isVetoBlocked) {
          // Meja 4 FLIP Defensive Step-Back & Acknowledge VETO Pose
          rig.bodyGroup.position.y = -0.14;
          rig.leftLegPivot.rotation.x = -Math.PI * 0.28;
          rig.rightLegPivot.rotation.x = -Math.PI * 0.28;
          rig.leftArmPivot.rotation.x = -1.18 + Math.sin(elapsed * 5) * 0.08;
          rig.leftArmPivot.rotation.z = -0.18;
          rig.rightArmPivot.rotation.x = -1.18 - Math.sin(elapsed * 5) * 0.08;
          rig.rightArmPivot.rotation.z = 0.18;
          rig.head.rotation.x = 0.16;
          rig.head.rotation.y = Math.sin(elapsed * 4) * 0.12;
        } else if (ag.isCommActive) {
          // Active Wall Street Inter-Agent Communication Pose (Seated at Desk OR Standing in Ring-Edge Huddle!)
          const isHuddle = Boolean(lp.activeInterAgentComm?.isHuddle);
          if (!isHuddle) {
            rig.bodyGroup.position.y = -0.2;
            rig.leftLegPivot.rotation.x = -Math.PI * 0.44;
            rig.rightLegPivot.rotation.x = -Math.PI * 0.44;
          } else {
            rig.bodyGroup.position.y = Math.sin(elapsed * 3.8 + phaseOffset) * 0.03;
          }

          if (ag.isCommSpeaker) {
            // Expressive Wall Street talking hand gestures customized by role
            if (ag.deskId === 1) {
              // #1 OCO: Open-outcry bid/ask hand gesture + order tablet raised
              rig.leftArmPivot.rotation.x = -1.15;
              rig.rightArmPivot.rotation.x = -1.85 + Math.sin(elapsed * 8.5) * 0.35;
              rig.rightArmPivot.rotation.z = 0.22;
            } else if (ag.deskId === 2) {
              // #2 BUY: Confident bull pump & point
              rig.rightArmPivot.rotation.x = -2.1 + Math.sin(elapsed * 7.5) * 0.32;
              rig.leftArmPivot.rotation.x = -0.85;
            } else if (ag.deskId === 3 || ag.deskId === 6) {
              // #3 SELL / #6 JURNAL: Floor handset to ear + gesturing right hand
              rig.leftArmPivot.rotation.x = -2.25;
              rig.leftArmPivot.rotation.z = 0.36;
              rig.rightArmPivot.rotation.x = -1.35 + Math.sin(elapsed * 7) * 0.34;
            } else if (ag.deskId === 4) {
              // #4 FLIP: Energetic reversal tablet wave
              rig.rightArmPivot.rotation.x = -1.95 + Math.sin(elapsed * 9) * 0.36;
              rig.leftArmPivot.rotation.x = -1.35 + Math.cos(elapsed * 8) * 0.26;
            } else if (ag.deskId === 5) {
              // #5 RISK: Clipboard held steady + authoritative palm-hold / chop
              rig.leftArmPivot.rotation.x = -1.15;
              rig.rightArmPivot.rotation.x = -1.55 + Math.sin(elapsed * 6.5) * 0.26;
            } else {
              // #7 AI INDICATOR: Chief Floor Strategist two-hand commander briefing
              rig.leftArmPivot.rotation.x = -1.25 + Math.cos(elapsed * 6) * 0.2;
              rig.rightArmPivot.rotation.x = -1.6 + Math.sin(elapsed * 7) * 0.36;
              rig.rightArmPivot.rotation.z = 0.2;
            }
            rig.head.rotation.x = Math.sin(elapsed * 6) * 0.1;
          } else {
            // Attentive Listener Pose: holding role prop + responsive nods
            rig.leftArmPivot.rotation.x = -0.95;
            rig.rightArmPivot.rotation.x = -0.75 + Math.sin(elapsed * 3) * 0.08;
            rig.head.rotation.x = Math.sin(elapsed * 4.2) * 0.12;
          }
        } else if (ag.animMode === 'TYPING') {
          // Wall Street Trader Active Desk Personality (Role-Specific!)
          rig.bodyGroup.position.y = -0.22;
          rig.leftLegPivot.rotation.x = -Math.PI * 0.46;
          rig.rightLegPivot.rotation.x = -Math.PI * 0.46;

          const gestureCycle = Math.sin(elapsed * 0.85 + phaseOffset);
          if (ag.deskId === 1) {
            // #1 OCO Market Maker: rapid order entry + periodic open-outcry bid/ask wave
            if (ag.isExecuting || gestureCycle > 0.62) {
              rig.leftArmPivot.rotation.x = -1.25;
              rig.rightArmPivot.rotation.x = -2.05 + Math.sin(elapsed * 8.5) * 0.28;
              rig.rightArmPivot.rotation.z = 0.2;
              rig.head.rotation.x = -0.15;
            } else {
              rig.leftArmPivot.rotation.x = -1.15 + Math.sin(elapsed * 14) * 0.14;
              rig.rightArmPivot.rotation.x = -1.15 + Math.cos(elapsed * 14) * 0.14;
              rig.head.rotation.y = Math.sin(t * 1.8) * 0.26;
            }
          } else if (ag.deskId === 2) {
            // #2 BUY Execution: Bull fist-pump when executing BUY or trending bullish!
            if (ag.isExecuting || lp.engine.effectiveBias === 'BULLISH' && gestureCycle > 0.55) {
              rig.rightArmPivot.rotation.x = -2.28 + Math.sin(elapsed * 7.5) * 0.26;
              rig.rightArmPivot.rotation.z = 0.18;
              rig.leftArmPivot.rotation.x = -1.15;
              rig.bodyGroup.rotation.x = 0.06;
            } else {
              rig.leftArmPivot.rotation.x = -1.15 + Math.sin(elapsed * 12.5 + phaseOffset) * 0.14;
              rig.rightArmPivot.rotation.x = -1.15 + Math.cos(elapsed * 12.5 + phaseOffset) * 0.14;
              rig.head.rotation.y = Math.sin(t * 1.5) * 0.22;
            }
          } else if (ag.deskId === 3) {
            // #3 SELL Short Specialist: Floor handset to ear + bear palm-down pressure chop
            if (ag.isExecuting || gestureCycle > 0.38) {
              rig.leftArmPivot.rotation.x = -2.3;
              rig.leftArmPivot.rotation.z = 0.36;
              rig.rightArmPivot.rotation.x = -1.15 + Math.sin(elapsed * 7.8) * 0.28;
              rig.head.rotation.z = -0.08;
            } else {
              rig.leftArmPivot.rotation.x = -1.1 + Math.sin(elapsed * 12) * 0.13;
              rig.rightArmPivot.rotation.x = -1.1 + Math.cos(elapsed * 12) * 0.13;
              rig.head.rotation.y = Math.sin(t * 1.4) * 0.24;
            }
          } else if (ag.deskId === 4) {
            // #4 FLIP Reversal Scout: energetic scan & double-hand flip wave
            if (ag.isExecuting || gestureCycle > 0.45) {
              rig.rightArmPivot.rotation.x = -1.9 + Math.sin(elapsed * 9.5) * 0.32;
              rig.leftArmPivot.rotation.x = -1.55 + Math.cos(elapsed * 9.5) * 0.26;
              rig.head.rotation.y = Math.sin(elapsed * 2.8) * 0.34;
            } else {
              rig.leftArmPivot.rotation.x = -1.2 + Math.sin(elapsed * 15) * 0.15;
              rig.rightArmPivot.rotation.x = -1.2 + Math.cos(elapsed * 15) * 0.15;
              rig.head.rotation.y = Math.sin(t * 2.1) * 0.28;
            }
          } else if (ag.deskId === 5) {
            // #5 API & RISK Head: Clipboard check + firm palm-hold discipline gesture
            if ((lp.engine.adx14 ?? 0) < 20 || gestureCycle > 0.5) {
              rig.leftArmPivot.rotation.x = -1.18;
              rig.rightArmPivot.rotation.x = -1.58 + Math.sin(elapsed * 5.2) * 0.14;
              rig.head.rotation.x = 0.08 + Math.sin(t * 2.2) * 0.06;
            } else {
              rig.leftArmPivot.rotation.x = -1.12 + Math.sin(elapsed * 11) * 0.12;
              rig.rightArmPivot.rotation.x = -1.12 + Math.cos(elapsed * 11) * 0.12;
              rig.head.rotation.y = Math.sin(t * 1.2) * 0.2;
            }
          } else if (ag.deskId === 6) {
            // #6 JURNAL & NEWS: Hotline phone call + glancing up at World Exchange Clock Board
            if (ag.isJournalPulse || gestureCycle > 0.42) {
              rig.leftArmPivot.rotation.x = -2.28;
              rig.leftArmPivot.rotation.z = 0.35;
              rig.rightArmPivot.rotation.x = -1.08 + Math.sin(elapsed * 8) * 0.14;
              rig.head.rotation.x = -0.16; // glance up at clocks & news wall
            } else {
              rig.leftArmPivot.rotation.x = -1.12 + Math.sin(elapsed * 12) * 0.12;
              rig.rightArmPivot.rotation.x = -1.12 + Math.cos(elapsed * 12) * 0.12;
              rig.head.rotation.y = Math.sin(t * 1.4) * 0.22;
            }
          } else {
            // #7 AI INDICATOR: Chief Floor Strategist command tablet & briefing sweeps
            rig.leftArmPivot.rotation.x = -1.18;
            rig.rightArmPivot.rotation.x = -1.32 + Math.sin(elapsed * 4.8) * 0.26;
            rig.rightArmPivot.rotation.z = 0.12 + Math.cos(elapsed * 3.4) * 0.1;
            rig.head.rotation.y = Math.sin(t * 1.3) * 0.28;
          }
        } else {
          // IDLE (seated if lounging or at desk, with subtle live Wall Street alertness)
          const seatedIdle = !ag.isRoaming || ag.posX > 70 || ag.posX < 30;
          if (seatedIdle) {
            rig.bodyGroup.position.y = -0.22;
            rig.leftLegPivot.rotation.x = -Math.PI * 0.46;
            rig.rightLegPivot.rotation.x = -Math.PI * 0.46;
            rig.leftArmPivot.rotation.x = -0.78;
            rig.rightArmPivot.rotation.x = -0.68 + Math.sin(t * 1.6) * 0.08;
          } else {
            rig.bodyGroup.position.y = Math.sin(t * 2.4) * 0.03;
          }
          rig.head.rotation.y = Math.sin(t * 1.0) * 0.2;
        }

        // Project 2D floating DOM badge & bubble directly above avatar head (scaled for AVATAR_WORLD_SCALE!)
        const badgeHeight = (rig.bodyGroup.position.y + 2.45) * AVATAR_WORLD_SCALE;
        projectDomBadge(labelElRefs.current[ag.deskId] ?? null, rig.currentX, badgeHeight, rig.currentZ);
      }

      // 9. Update 3D Communication / FLIP VETO Rejection Arc (Zero GC!)
      const veto = lp.activeFlipVeto;
      const comm = lp.activeInterAgentComm;
      if (veto && !lp.isMeetingActive && lp.officeMood === 'NEUTRAL') {
        const senderId: DeskNumber = veto.phase === 'M4_PROPOSE' ? 4 : 7;
        const receiverId: DeskNumber = veto.phase === 'M4_PROPOSE' ? 7 : 4;
        const senderRig = avatarRigs.get(senderId);
        const receiverRig = avatarRigs.get(receiverId);
        if (senderRig && receiverRig) {
          commArcRig.setActive(
            true,
            senderRig.currentX,
            senderRig.currentZ,
            receiverRig.currentX,
            receiverRig.currentZ,
            veto.phase === 'M4_PROPOSE' ? 0xf59e0b : 0xf43f5e,
            elapsed
          );
        } else {
          commArcRig.setActive(false, 0, 0, 0, 0, 0xf43f5e, elapsed);
        }
      } else if (comm && !lp.isMeetingActive && lp.officeMood === 'NEUTRAL' && !lp.activeScoutRelay) {
        const senderId = comm.phase === 'CALL' ? comm.fromDesk : comm.toDesk;
        const receiverId = comm.phase === 'CALL' ? comm.toDesk : comm.fromDesk;
        const senderRig = avatarRigs.get(senderId);
        const receiverRig = avatarRigs.get(receiverId);
        if (senderRig && receiverRig) {
          commArcRig.setActive(
            true,
            senderRig.currentX,
            senderRig.currentZ,
            receiverRig.currentX,
            receiverRig.currentZ,
            comm.accentHex,
            elapsed
          );
        } else {
          commArcRig.setActive(false, 0, 0, 0, 0, 0x38bdf8, elapsed);
        }
      } else {
        commArcRig.setActive(false, 0, 0, 0, 0, 0x38bdf8, elapsed);
      }

      // 10. Animate 16 Pooled Wall Street Dummy Floor Traders (Zero GC!)
      const crowdPace = lp.engine.isRunning ? 1.32 : 0.92;
      const dummies = dummyCrowdRig.traders;
      for (let d = 0; d < dummies.length; d++) {
        const tr = dummies[d];
        const ph = tr.phaseOffset;
        const td = elapsed * crowdPace + ph;

        tr.bodyGroup.position.set(0, 0, 0);
        tr.bodyGroup.rotation.set(0, 0, 0);
        tr.head.rotation.set(0, 0, 0);
        tr.leftArmPivot.rotation.set(0, 0, 0);
        tr.rightArmPivot.rotation.set(0, 0, 0);
        tr.leftLegPivot.rotation.set(0, 0, 0);
        tr.rightLegPivot.rotation.set(0, 0, 0);

        if (tr.role === 'RING_CONSOLE') {
          // Seated around the Circular Trading Ring typing, signaling bid/ask, & watching 16-screen tower
          tr.bodyGroup.position.y = -0.22;
          tr.leftLegPivot.rotation.x = -Math.PI * 0.46;
          tr.rightLegPivot.rotation.x = -Math.PI * 0.46;

          const burst = Math.sin(td * 0.72);
          if (burst > 0.58) {
            // Wall Street open-outcry hand signal up toward ring tower / floor
            tr.rightArmPivot.rotation.x = -2.15 + Math.sin(td * 7.5) * 0.28;
            tr.rightArmPivot.rotation.z = 0.22;
            tr.leftArmPivot.rotation.x = tr.id % 2 === 0 ? -2.2 : -1.1;
            tr.leftArmPivot.rotation.z = tr.id % 2 === 0 ? 0.34 : 0;
            tr.head.rotation.x = -0.18;
          } else {
            tr.leftArmPivot.rotation.x = -1.15 + Math.sin(td * 11.5) * 0.14;
            tr.rightArmPivot.rotation.x = -1.15 + Math.cos(td * 11.5) * 0.14;
            tr.head.rotation.y = Math.sin(td * 1.5) * 0.24;
            tr.head.rotation.x = -0.06 + Math.sin(td * 2.0) * 0.06;
          }
        } else if (tr.role === 'PHONE_SPECIALIST') {
          // Standing near Video Wall / Southern Floor on hotline telephone & making lively gestures
          tr.bodyGroup.position.y = Math.sin(td * 2.2) * 0.025;
          tr.rightArmPivot.rotation.x = -2.28;
          tr.rightArmPivot.rotation.z = -0.34;
          tr.leftArmPivot.rotation.x = -1.18 + Math.sin(td * 4.8) * 0.42;
          tr.leftArmPivot.rotation.z = -0.18;
          tr.head.rotation.x = -0.18 + Math.sin(td * 2.2) * 0.08;
          tr.head.rotation.y = Math.sin(td * 1.1) * 0.25;
        } else if (tr.waypoints && tr.waypoints.length > 0) {
          // FLOOR_RUNNER patrolling clear Wall Street corridors with zero collisions & zero walk-in-place
          if (tr.pauseTimer > 0) {
            tr.pauseTimer = Math.max(0, tr.pauseTimer - dt);
            tr.walkBlend = THREE.MathUtils.damp(tr.walkBlend, 0, 12, dt);
            tr.leftArmPivot.rotation.x = -1.15; // holding order tablet up
            tr.rightArmPivot.rotation.x = -1.35 + Math.sin(td * 6.0) * 0.34;
            tr.head.rotation.y = Math.sin(td * 2.4) * 0.28;
          } else {
            const wp = tr.waypoints[tr.waypointIdx];
            const distToWp = Math.hypot(wp.x - tr.currentX, wp.z - tr.currentZ);
            if (distToWp < 0.62) {
              tr.waypointIdx = (tr.waypointIdx + 1) % tr.waypoints.length;
              tr.stuckTimer = 0;
              // Brief floor pause at every second waypoint
              if (tr.waypointIdx % 2 === 0) {
                tr.pauseTimer = 1.4 + ((tr.id * 37) % 10) * 0.15;
              }
            } else {
              const prevX = tr.currentX;
              const prevZ = tr.currentZ;
              const maxStep = tr.speed * crowdPace * dt;
              const stepped = stepCharacterWithAvoidance(
                prevX,
                prevZ,
                wp.x,
                wp.z,
                maxStep,
                tr.id + 100,
                null,
                floorCircleObstacles,
                floorBoxObstacles
              );

              let nextX = stepped.x;
              let nextZ = stepped.z;

              // Gentle separation from other floor runners & stationary/moving OCO agents
              for (let o = 0; o < dummies.length; o++) {
                if (o === d) continue;
                const od = dummies[o];
                const sx = nextX - od.currentX;
                const sz = nextZ - od.currentZ;
                const sd = Math.hypot(sx, sz);
                if (sd > 0.001 && sd < 1.4) {
                  const push = (1.4 - sd) * 0.5;
                  nextX += (sx / sd) * push;
                  nextZ += (sz / sd) * push;
                }
              }
              avatarRigs.forEach((oRig) => {
                const sx = nextX - oRig.currentX;
                const sz = nextZ - oRig.currentZ;
                const sd = Math.hypot(sx, sz);
                if (sd > 0.001 && sd < 1.45) {
                  const push = (1.45 - sd) * 0.6;
                  nextX += (sx / sd) * push;
                  nextZ += (sz / sd) * push;
                }
              });

              const safePos = resolvePointOutOfObstacles(
                nextX,
                nextZ,
                floorCircleObstacles,
                floorBoxObstacles,
                null,
                0.03
              );
              tr.currentX = safePos.x;
              tr.currentZ = safePos.z;
              tr.root.position.set(tr.currentX, 0, tr.currentZ);

              const movedDx = tr.currentX - prevX;
              const movedDz = tr.currentZ - prevZ;
              const movedDist = Math.hypot(movedDx, movedDz);
              const actualSpeed = movedDist / Math.max(0.001, dt);

              if (actualSpeed < 0.25 && distToWp > 0.7) {
                tr.stuckTimer += dt;
                if (tr.stuckTimer > 1.0) {
                  tr.waypointIdx = (tr.waypointIdx + 1) % tr.waypoints.length;
                  tr.stuckTimer = 0;
                }
              } else {
                tr.stuckTimer = 0;
              }

              if (movedDist > 0.002) {
                tr.walkPhase += movedDist * 1.38;
                const desiredYaw = Math.atan2(movedDx, movedDz);
                tr.currentYaw += shortestAngleDelta(tr.currentYaw, desiredYaw) * Math.min(1, dt * 8.5);
                tr.root.rotation.y = tr.currentYaw;
              }

              const targetBlend = actualSpeed > 0.28 ? Math.min(1, actualSpeed / 2.5) : 0;
              tr.walkBlend = THREE.MathUtils.damp(tr.walkBlend, targetBlend, 11, dt);

              if (tr.walkBlend > 0.05) {
                const stride = Math.sin(tr.walkPhase) * 0.62 * tr.walkBlend;
                tr.leftLegPivot.rotation.x = stride;
                tr.rightLegPivot.rotation.x = -stride;
                tr.leftArmPivot.rotation.x = -0.95; // cradling order tablet cleanly while walking
                tr.rightArmPivot.rotation.x = stride * 0.72;
                tr.bodyGroup.position.y = Math.abs(Math.sin(tr.walkPhase)) * 0.09 * tr.walkBlend;
              } else {
                // Clean standing pose whenever momentarily paused — never walking in place
                tr.leftArmPivot.rotation.x = -1.05;
                tr.rightArmPivot.rotation.x = -0.25;
                tr.head.rotation.y = Math.sin(td * 1.4) * 0.2;
              }
            }
          }
        }
      }

      // 10B. Animate 6 ICT-DMS Ring Squad Characters + Agent 1 90s QnA Walk to Meja 7 + 6 Individual Desk Lamps (Zero GC!)
      const ringAgentsData = lp.ringSquad?.agents;
      const ringQna = lp.ringSquad?.qnaSession;
      const ringQnaActive = Boolean(ringQna?.active);
      const ringRigs = ringSquadRig.agents;
      for (let r = 0; r < ringRigs.length; r++) {
        const rr = ringRigs[r];
        const snap = ringAgentsData?.[r];
        const status: RingSquadAgentStatus = snap?.status ?? 'SCANNING';
        const td = elapsed + rr.phaseOffset;

        // Desk Indicator Lamp color & glow per real-time agent status
        const lampMat = tradingRingRig.deskLampMats[r];
        let lampHex = 0x64748b;
        let lampIntensity = 0.38;
        if (status === 'SIGNAL_READY') {
          lampHex = 0xf59e0b;
          lampIntensity = 1.25 + Math.sin(elapsed * 7.5 + r) * 0.35;
        } else if (status === 'APPROVED') {
          lampHex = 0x10b981;
          lampIntensity = 1.35 + Math.sin(elapsed * 6.0) * 0.25;
        } else if (status === 'REJECTED') {
          lampHex = 0xf43f5e;
          lampIntensity = 1.45 + Math.sin(elapsed * 12.0) * 0.45;
        } else if (status === 'IN_TRADE') {
          lampHex = 0x22d3ee;
          lampIntensity = 1.25 + Math.sin(elapsed * 5.2) * 0.25;
        } else if (status === 'REVIEWING') {
          lampHex = 0x818cf8;
          lampIntensity = 1.2 + Math.sin(elapsed * 5.8) * 0.3;
        }
        if (lampMat) {
          lampMat.color.setHex(lampHex);
          lampMat.emissive.setHex(lampHex);
          lampMat.emissiveIntensity = lampIntensity;
        }

        // Small Dedicated Session Status Indicator Pod for each ICT-DMS Ring Squad Desk
        const ringSessionPod = tradingRingRig.sessionIndicatorMats[r];
        if (ringSessionPod) {
          const isIctLocked = Boolean(lp.sessionTargets?.ict?.locked);
          const isRingSessionActive = Boolean(lp.engine.isRunning || lp.engine.activeSession);
          if (isIctLocked) {
            const emberPulse = Math.sin(elapsed * 2.2 + r * 0.45);
            ringSessionPod.core.color.setHex(0x991b1b);
            ringSessionPod.core.emissive.setHex(0x7f1d1d);
            ringSessionPod.core.emissiveIntensity = 0.72 + emberPulse * 0.18;
            ringSessionPod.halo.color.setHex(0x991b1b);
            ringSessionPod.halo.opacity = 0.24 + emberPulse * 0.06;
          } else if (isRingSessionActive) {
            const neonPulse = Math.sin(elapsed * 3.0 + r * 0.55);
            ringSessionPod.core.color.setHex(SLATE_PALETTE.neonNavyBright);
            ringSessionPod.core.emissive.setHex(SLATE_PALETTE.neonNavyEmissive);
            ringSessionPod.core.emissiveIntensity = 2.05 + neonPulse * 0.28;
            ringSessionPod.halo.color.setHex(SLATE_PALETTE.neonNavyCore);
            ringSessionPod.halo.opacity = 0.44 + neonPulse * 0.09;
          } else {
            ringSessionPod.core.color.setHex(0x1e293b);
            ringSessionPod.core.emissive.setHex(0x0f172a);
            ringSessionPod.core.emissiveIntensity = 0.18;
            ringSessionPod.halo.color.setHex(0x1e293b);
            ringSessionPod.halo.opacity = 0.06;
          }
        }

        // Floor status ring & signal wand visibility
        if (status === 'SCANNING') {
          rr.statusRingMat.opacity = 0;
        } else {
          rr.statusRingMat.color.setHex(lampHex);
          rr.statusRingMat.opacity = 0.45 + Math.sin(elapsed * 5.5 + r) * 0.16;
        }

        const showWand = status === 'SIGNAL_READY' || status === 'APPROVED' || status === 'IN_TRADE';
        rr.signalWand.visible = showWand;
        if (showWand) {
          rr.signalWandMat.color.setHex(lampHex);
        }

        // Face expression swap (zero draw-call overhead)
        const desiredFace =
          status === 'REJECTED'
            ? rr.faceMatAlert
            : status === 'APPROVED' || status === 'IN_TRADE'
            ? rr.faceMatHappy
            : rr.faceMatNormal;
        if (rr.faceMesh.material !== desiredFace) {
          rr.faceMesh.material = desiredFace;
        }

        // Agent 1 Special 90s QnA Walk to Meja 7 (AI Indicator) & Safe Return to Trading Ring
        if (r === 0) {
          const goalX = ringQnaActive ? 3.25 : rr.homeX;
          const goalZ = ringQnaActive ? -14.2 : rr.homeZ;
          const distToGoal = Math.hypot(goalX - rr.currentX, goalZ - rr.currentZ);
          const isMobilePhase = ringQnaActive || distToGoal > 0.14;

          if (isMobilePhase) {
            const stepped = stepCharacterWithAvoidance(
              rr.currentX,
              rr.currentZ,
              goalX,
              goalZ,
              6.2 * dt,
              101,
              null,
              ringAgent1CircleObstacles,
              floorBoxObstacles
            );
            const dx = stepped.x - rr.currentX;
            const dz = stepped.z - rr.currentZ;
            const movedDist = Math.hypot(dx, dz);
            rr.currentX = stepped.x;
            rr.currentZ = stepped.z;
            rr.root.position.set(rr.currentX, 0, rr.currentZ);

            const actuallyMoving = movedDist > 0.008 && distToGoal > 0.18;
            rr.walkBlend = THREE.MathUtils.damp(rr.walkBlend, actuallyMoving ? 1 : 0, 10, dt);

            if (actuallyMoving) {
              rr.walkPhase += movedDist * 2.55;
              const moveYaw = Math.atan2(dx, dz);
              const yawDiff = Math.atan2(
                Math.sin(moveYaw - rr.currentYaw),
                Math.cos(moveYaw - rr.currentYaw)
              );
              rr.currentYaw += yawDiff * Math.min(1, dt * 8.5);
            } else if (ringQnaActive) {
              // Face Meja 7 (AI Indikator at 0, -15.6) while conducting 90s QnA
              const faceM7Yaw = Math.atan2(0 - rr.currentX, -15.6 - rr.currentZ);
              const yawDiff = Math.atan2(
                Math.sin(faceM7Yaw - rr.currentYaw),
                Math.cos(faceM7Yaw - rr.currentYaw)
              );
              rr.currentYaw += yawDiff * Math.min(1, dt * 7.0);
            }
            rr.root.rotation.y = rr.currentYaw;

            // Standing / Walking / QnA Briefing articulated posture (zero walk-in-place)
            const stride = Math.sin(rr.walkPhase) * 0.68 * rr.walkBlend;
            const bounce = Math.abs(Math.sin(rr.walkPhase)) * 0.08 * rr.walkBlend;
            rr.bodyGroup.position.set(0, bounce, 0);
            rr.bodyGroup.rotation.set(0.05 * rr.walkBlend, 0, 0);
            rr.leftLegPivot.rotation.set(stride, 0, 0);
            rr.rightLegPivot.rotation.set(-stride, 0, 0);
            rr.head.rotation.set(0, 0, 0);
            rr.leftArmPivot.rotation.set(0, 0, 0);
            rr.rightArmPivot.rotation.set(0, 0, 0);

            if (rr.walkBlend > 0.18) {
              rr.leftArmPivot.rotation.x = -stride * 0.85;
              rr.rightArmPivot.rotation.x = stride * 0.85;
              rr.head.rotation.y = Math.sin(rr.walkPhase * 0.5) * 0.08 * rr.walkBlend;
            } else if (ringQnaActive) {
              // Standing QnA dialogue pose at Meja 7
              const a1Speaking = ringQna?.speaker === 'AGENT_1';
              if (a1Speaking) {
                rr.leftArmPivot.rotation.x = -1.18;
                rr.rightArmPivot.rotation.x = -1.35 + Math.sin(elapsed * 6.2) * 0.28;
                rr.rightArmPivot.rotation.z = 0.22;
                rr.head.rotation.x = -0.06 + Math.sin(elapsed * 4.2) * 0.08;
                rr.head.rotation.y = Math.sin(elapsed * 2.1) * 0.14;
              } else {
                // Listening attentively to AI Indikator reply
                rr.leftArmPivot.rotation.x = -1.1;
                rr.rightArmPivot.rotation.x = -0.32;
                rr.head.rotation.x = -0.04 + Math.sin(elapsed * 2.8) * 0.1;
                rr.head.rotation.y = Math.sin(elapsed * 1.4) * 0.08;
              }
            }

            const mobileBadgeY = (rr.bodyGroup.position.y + 2.52) * AVATAR_WORLD_SCALE;
            projectDomBadge(
              ringLabelElRefs.current[rr.agentId] ?? null,
              rr.currentX,
              mobileBadgeY,
              rr.currentZ
            );
            continue;
          } else {
            // Smoothly settled back into Ring seat
            rr.currentX = rr.homeX;
            rr.currentZ = rr.homeZ;
            rr.currentYaw = rr.homeYaw;
            rr.walkBlend = 0;
            rr.root.position.set(rr.homeX, 0, rr.homeZ);
            rr.root.rotation.y = rr.homeYaw;
          }
        }

        // Reset articulated limbs to seated Trading Ring posture
        rr.bodyGroup.position.set(0, -0.22, 0);
        rr.bodyGroup.rotation.set(0, 0, 0);
        rr.head.rotation.set(0, 0, 0);
        rr.leftArmPivot.rotation.set(0, 0, 0);
        rr.rightArmPivot.rotation.set(0, 0, 0);
        rr.leftLegPivot.rotation.set(-Math.PI * 0.46, 0, 0);
        rr.rightLegPivot.rotation.set(-Math.PI * 0.46, 0, 0);

        if (biasShiftReactionRemaining > 0) {
          // Synchronized turn & alert reaction toward center ADX/DMS bias beacon!
          rr.bodyGroup.position.y = -0.16 + Math.sin(elapsed * 8 + r) * 0.04;
          rr.head.rotation.y = Math.sin(biasShiftReactionRemaining * 5.0 + r * 0.5) * 0.36;
          rr.head.rotation.x = -0.14;
          rr.rightArmPivot.rotation.x = -1.75 + Math.sin(elapsed * 7 + r) * 0.22;
          rr.leftArmPivot.rotation.x = -1.1;
        } else if (status === 'REJECTED') {
          // Authoritative VETO / Rejection X-cross or stop-palm & head-shake gesture
          rr.bodyGroup.position.y = -0.16;
          rr.leftArmPivot.rotation.x = -1.85 + Math.sin(elapsed * 8) * 0.12;
          rr.leftArmPivot.rotation.z = -0.45;
          rr.rightArmPivot.rotation.x = -1.85 - Math.sin(elapsed * 8) * 0.12;
          rr.rightArmPivot.rotation.z = 0.45;
          rr.head.rotation.y = Math.sin(elapsed * 10.5) * 0.28;
        } else if (status === 'REVIEWING') {
          // Post-Trade Audit / Review: inspecting tablet & briefing squad/AI Indicator
          rr.bodyGroup.position.y = -0.2;
          rr.leftArmPivot.rotation.x = -1.25;
          rr.rightArmPivot.rotation.x = -1.45 + Math.sin(elapsed * 5.5) * 0.28;
          rr.rightArmPivot.rotation.z = 0.18;
          rr.head.rotation.x = 0.14 + Math.sin(elapsed * 4.5) * 0.08;
          rr.head.rotation.y = Math.sin(elapsed * 2.2) * 0.26;
        } else if (status === 'SIGNAL_READY' || status === 'APPROVED') {
          // ICT Setup Aligned: Raise right arm with illuminated signal baton toward center Ring!
          rr.bodyGroup.position.y = -0.16 + Math.sin(elapsed * 5 + r) * 0.03;
          rr.rightArmPivot.rotation.x = -2.42 + Math.sin(elapsed * 6.5 + r) * 0.18;
          rr.rightArmPivot.rotation.z = 0.2;
          rr.leftArmPivot.rotation.x = -1.15;
          rr.head.rotation.x = -0.12;
          rr.head.rotation.y = Math.sin(td * 1.8) * 0.18;
        } else if (status === 'IN_TRADE') {
          // Active Parallel Exness Live Trade: focused active monitoring
          rr.leftArmPivot.rotation.x = -1.15 + Math.sin(td * 9) * 0.1;
          rr.rightArmPivot.rotation.x = -1.65 + Math.sin(td * 4.5) * 0.22;
          rr.head.rotation.x = -0.1;
          rr.head.rotation.y = Math.sin(td * 1.6) * 0.22;
        } else {
          // SCANNING M15 charts cleanly at Ring desk
          rr.leftArmPivot.rotation.x = -1.12 + Math.sin(td * 9.5) * 0.12;
          rr.rightArmPivot.rotation.x = -1.12 + Math.cos(td * 9.5) * 0.12;
          rr.head.rotation.y = Math.sin(td * 1.35) * 0.24;
          rr.head.rotation.x = -0.04 + Math.sin(td * 1.8) * 0.05;
        }

        // Project 2D HUD badge + real-time status + comment bubble above each Ring character
        const ringBadgeY = (rr.bodyGroup.position.y + 2.48) * AVATAR_WORLD_SCALE;
        projectDomBadge(
          ringLabelElRefs.current[rr.agentId] ?? null,
          rr.currentX,
          ringBadgeY,
          rr.currentZ
        );
      }

      // 11. Project crisp spatial zone badges mapped to Circular Floating Sky-Deck landmarks
      projectDomBadge(ringBiasElRef.current, RING_CENTER_X, 2.55, RING_CENTER_Z);
      projectDomBadge(zoneElRefs.current.boardroom, pctToWorldX(23.1), 4.6, pctToWorldZ(37.5));
      projectDomBadge(zoneElRefs.current.audit, 0, 4.7, pctToWorldZ(24.0) - 2.2);
      projectDomBadge(zoneElRefs.current.lounge, pctToWorldX(76.9), 4.2, pctToWorldZ(34.2));
      projectDomBadge(zoneElRefs.current.bell, 0, 4.9, -26.8);

      renderer.render(scene, camera);

      if (disposed || document.hidden || latestPropsRef.current.isPaused) {
        loopRunning = false;
        return;
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const ensureLoopRunning = () => {
      if (disposed || loopRunning || document.hidden || latestPropsRef.current.isPaused) return;
      loopRunning = true;
      lastFrameMs = performance.now();
      if (isSoftwareGl) {
        frameId = window.setTimeout(tick, 16);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    resumeLoopRef.current = ensureLoopRunning;

    const onVisibilityChange = () => {
      if (!document.hidden) {
        ensureLoopRunning();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    ensureLoopRunning();

    return () => {
      disposed = true;
      loopRunning = false;
      resumeLoopRef.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      // Deduplicated GPU resource disposal
      const uniqueGeos = new Set<THREE.BufferGeometry>();
      const uniqueMats = new Set<THREE.Material>();
      const uniqueTexs = new Set<THREE.Texture>();

      const collectMat = (mat: THREE.Material | null | undefined) => {
        if (!mat) return;
        uniqueMats.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        if (std.map) uniqueTexs.add(std.map);
        if (std.emissiveMap) uniqueTexs.add(std.emissiveMap);
        if (std.roughnessMap) uniqueTexs.add(std.roughnessMap);
        if (std.metalnessMap) uniqueTexs.add(std.metalnessMap);
        if (std.normalMap) uniqueTexs.add(std.normalMap);
        if (std.aoMap) uniqueTexs.add(std.aoMap);
      };

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments || (obj as THREE.Line).isLine) {
          const m = obj as THREE.Mesh;
          if (m.geometry) uniqueGeos.add(m.geometry);
          if (Array.isArray(m.material)) {
            m.material.forEach(collectMat);
          } else {
            collectMat(m.material);
          }
        }
      });

      avatarRigs.forEach((rig) => {
        collectMat(rig.faceMatNormal);
        collectMat(rig.faceMatPanic);
        collectMat(rig.faceMatHappy);
      });
      uniqueTexs.add(wallMonitorRig.farLeftTexture);
      uniqueTexs.add(wallMonitorRig.leftTexture);
      uniqueTexs.add(wallMonitorRig.centerTexture);
      uniqueTexs.add(wallMonitorRig.rightTexture);
      uniqueTexs.add(wallMonitorRig.farRightTexture);

      floatingDeckRig.dispose();
      skylineRig.dispose();
      tradingRingRig.dispose();
      clockAndBellRig.dispose();
      dummyCrowdRig.dispose();
      ringSquadRig.dispose();
      showcaseRig.dispose();
      commArcRig.dispose();

      uniqueTexs.forEach((t) => t.dispose());
      uniqueMats.forEach((m) => m.dispose());
      uniqueGeos.forEach((g) => g.dispose());
      pool.dispose();
      envRT.dispose();
      renderer.dispose();
      wallMonitorRigRef.current = null;
      tradingRingRigRef.current = null;
    };
  }, []);

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden select-none bg-[#050a16]">
      {/* Dedicated isolated WebGL canvas mount container */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/90 text-slate-100 font-mono text-sm p-6 text-center">
          <div className="max-w-md space-y-2 border border-slate-700 bg-slate-950 p-4 rounded">
            <div className="font-bold text-amber-300">Mode 3D WebGL</div>
            <p className="text-xs text-slate-300">{webglError}</p>
          </div>
        </div>
      )}

      {/* Opening Bell Feedback Banner */}
      {bellBannerText && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-1.5 bg-[#1b1506]/95 border border-amber-400 text-amber-200 font-mono text-[11px] font-extrabold rounded-[3px] shadow-lg whitespace-nowrap">
          <Bell className="w-3.5 h-3.5 text-amber-300" />
          <span>{bellBannerText}</span>
        </div>
      )}

      {/* Streamlined 3D-Anchored Station Markers & Agent Badges (toggleable via Label 3D) */}
      <div
        aria-hidden={!effectiveShow3dLabels}
        className={`pointer-events-none absolute inset-0 z-20 overflow-hidden transition-opacity duration-200 ${
          effectiveShow3dLabels ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <button
          ref={(el) => {
            zoneElRefs.current.boardroom = el;
          }}
          type="button"
          onClick={onOpenMeeting}
          style={{ left: 0, top: 0, opacity: 0 }}
          className={`absolute px-1.5 py-0.5 border font-mono text-[9.5px] font-bold tracking-wide shadow cursor-pointer whitespace-nowrap transition-colors ${
            !effectiveShow3dLabels ? 'pointer-events-none!' : ''
          } ${
            isMeetingActive
              ? 'bg-cyan-300 text-slate-950 border-slate-900'
              : 'bg-slate-900/88 text-cyan-200 border-cyan-500/60 hover:bg-slate-800'
          }`}
        >
          {isMeetingActive ? `RAPAT (${meetingRemainingSec}s)` : 'RAPAT'}
        </button>

        <button
          ref={(el) => {
            zoneElRefs.current.audit = el;
          }}
          type="button"
          onClick={() => onSelectDesk(7)}
          style={{ left: 0, top: 0, opacity: 0 }}
          className={`absolute px-1.5 py-0.5 bg-slate-900/88 hover:bg-slate-800 text-amber-200 border border-amber-400/60 font-mono text-[9.5px] font-bold tracking-wide shadow cursor-pointer whitespace-nowrap ${
            !effectiveShow3dLabels ? 'pointer-events-none!' : ''
          }`}
        >
          AI COMMAND
        </button>

        <button
          ref={(el) => {
            zoneElRefs.current.bell = el;
          }}
          type="button"
          onClick={triggerOpeningBell}
          style={{ left: 0, top: 0, opacity: 0 }}
          className={`absolute flex items-center gap-1 px-1.5 py-0.5 bg-[#1c1607]/90 hover:bg-[#2c220a] text-amber-300 border border-amber-400/65 font-mono text-[9px] font-bold tracking-wide shadow cursor-pointer whitespace-nowrap ${
            !effectiveShow3dLabels ? 'pointer-events-none!' : ''
          }`}
        >
          <Bell className="w-2.5 h-2.5 text-amber-300" />
          <span>BEL</span>
        </button>

        <div
          ref={(el) => {
            zoneElRefs.current.lounge = el;
          }}
          style={{ left: 0, top: 0, opacity: 0 }}
          className="pointer-events-none absolute px-1.5 py-0.5 bg-slate-800/82 text-slate-200 border border-slate-500/60 font-mono text-[9.5px] font-semibold tracking-wide shadow whitespace-nowrap"
        >
          LOUNGE
        </div>

        {/* Compact 3D-Projected Nameplates & Active Event Bubbles for the 7 Primary AI Agents */}
        {agents.map((ag) => {
          const isAi = ag.deskId === 7;
          const label = isAi ? '#7 AI IND' : `#${ag.deskId} ${ag.meta.shortTag.split(' ')[1]}`;
          const activeQna = props.ringSquad?.qnaSession;
          const isAiQnaSpeaking = Boolean(
            isAi && activeQna?.active && activeQna.speaker === 'AI_INDICATOR'
          );
          const effectiveBubbleText = isAiQnaSpeaking
            ? `[QnA A1 ${activeQna?.remainingSec ?? 0}s] ${activeQna?.aiIndicatorLine}`
            : ag.bubbleText;
          const isStandbyWatching = Boolean(
            props.sessionTargets?.oco?.locked && !isAi && ag.bubbleText === 'Standby / Market Watching 👀'
          );
          const showDeskBubble = Boolean(
            isAiQnaSpeaking ||
              isStandbyWatching ||
              (ag.bubbleText &&
                (!ag.isThoughtBubble ||
                  ag.isActive ||
                  ag.isExecuting ||
                  ag.isCommSpeaker ||
                  ag.isVetoSpeaker ||
                  ag.isVetoBlocked ||
                  ag.isMeetingSpeaker ||
                  ag.isPanic ||
                  ag.isFlipping ||
                  ag.isJournalPulse ||
                  officeMood !== 'NEUTRAL'))
          );

          return (
            <button
              key={`agent3d-label-${ag.deskId}`}
              ref={(el) => {
                labelElRefs.current[ag.deskId] = el;
              }}
              type="button"
              onClick={() => (isMeetingActive ? onOpenMeeting() : onSelectDesk(ag.deskId))}
              title={`${ag.meta.tag} — ${ag.meta.subtitle}`}
              style={{ left: 0, top: 0, opacity: 0 }}
              className={`absolute flex flex-col items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                !effectiveShow3dLabels ? 'pointer-events-none!' : ''
              }`}
            >
              {showDeskBubble && (
                <div
                  className={`mb-0.5 px-1.5 py-[1px] border font-mono text-[9px] font-bold leading-snug rounded-[2px] shadow max-w-[185px] truncate ${
                    isStandbyWatching
                      ? 'bg-amber-950/95 text-amber-200 border-amber-400'
                      : isAiQnaSpeaking
                      ? 'bg-cyan-950/95 text-cyan-200 border-cyan-400'
                      : officeMood === 'PARTY'
                      ? 'bg-amber-300 text-slate-950 border-amber-900'
                      : ag.isMeetingSpeaker || isMeetingActive
                      ? 'bg-cyan-300 text-slate-950 border-slate-900'
                      : ag.isPanic || ag.isVetoBlocked
                      ? 'bg-rose-700 text-white border-white'
                      : ag.isFlipping
                      ? 'bg-amber-400 text-slate-950 border-slate-900'
                      : ag.isJournalPulse
                      ? 'bg-teal-300 text-slate-950 border-slate-900'
                      : ag.isCommSpeaker
                      ? 'bg-sky-200 text-slate-950 border-sky-600'
                      : ag.isRoaming
                      ? 'bg-white text-slate-900 border-slate-700'
                      : ag.isActive
                      ? 'bg-amber-100 text-slate-950 border-slate-800'
                      : 'bg-slate-900/90 text-slate-100 border-slate-600'
                  }`}
                >
                  {effectiveBubbleText}
                </div>
              )}

              <span
                className={`px-1.5 py-[1px] border rounded-[2px] font-mono text-[9.5px] font-extrabold text-white leading-tight shadow whitespace-nowrap ${
                  isAiQnaSpeaking || ag.isMeetingSpeaker || ag.isCommSpeaker
                    ? 'border-cyan-300 ring-1 ring-cyan-300'
                    : ag.isExecuting
                    ? 'border-cyan-300'
                    : 'border-slate-950'
                }`}
                style={{ backgroundColor: ag.meta.shirtColor }}
              >
                {label}
              </span>
            </button>
          );
        })}

        {/* Center Trading Ring Intraday M15 · RR 1:2 & QnA Status Badge */}
        {props.ringSquad && (
          <button
            ref={ringBiasElRef}
            type="button"
            onClick={() => props.onSelectRingAgent?.(1)}
            style={{ left: 0, top: 0, opacity: 0 }}
            title="ICT-DMS Ring Squad Intraday M15 · Klik untuk buka Modal Squad"
            className={`absolute flex items-center gap-1 px-2 py-0.5 border font-mono text-[9.5px] font-extrabold tracking-wide shadow cursor-pointer whitespace-nowrap rounded-[2px] tabular-nums ${
              !effectiveShow3dLabels ? 'pointer-events-none!' : ''
            } ${
              props.ringSquad.bias === 'BUY'
                ? 'bg-emerald-950/95 text-emerald-200 border-emerald-400'
                : props.ringSquad.bias === 'SELL'
                ? 'bg-rose-950/95 text-rose-200 border-rose-400'
                : 'bg-slate-900/95 text-slate-300 border-slate-500'
            }`}
          >
            <span>M15 {props.ringSquad.bias}</span>
            <span className="opacity-65">·</span>
            <span>RR 1:2</span>
            <span className="opacity-65">·</span>
            <span>ADX {props.ringSquad.adxM15.toFixed(1)}</span>
            {props.ringSquad.qnaSession?.active && (
              <>
                <span className="opacity-65">·</span>
                <span className="text-amber-300">QnA {props.ringSquad.qnaSession.remainingSec}s</span>
              </>
            )}
            {props.sessionTargets?.ict?.locked ? (
              <>
                <span className="opacity-65">·</span>
                <span className="text-amber-300">STANDBY 👀</span>
              </>
            ) : props.ringSquad.enabled ? (
              <>
                <span className="opacity-65">·</span>
                <span className="text-cyan-300">LIVE</span>
              </>
            ) : null}
          </button>
        )}

        {/* Streamlined Non-Overlapping Labels for the 6 ICT-DMS Ring Squad Agents */}
        {(props.ringSquad?.agents ?? []).map((ra) => {
          const isIctLocked = Boolean(props.sessionTargets?.ict?.locked);
          const isA1QnaActive = Boolean(
            !isIctLocked && ra.id === 1 && props.ringSquad?.qnaSession?.active
          );
          const isA1QnaSpeaking = Boolean(
            isA1QnaActive && props.ringSquad?.qnaSession?.speaker === 'AGENT_1'
          );
          const statusStyle = isIctLocked
            ? 'bg-amber-950/95 text-amber-200 border-amber-400'
            : ra.status === 'APPROVED'
              ? 'bg-emerald-500 text-slate-950 border-emerald-200'
              : ra.status === 'SIGNAL_READY'
              ? 'bg-amber-400 text-slate-950 border-amber-200'
              : ra.status === 'REJECTED'
              ? 'bg-rose-600 text-white border-rose-200'
              : ra.status === 'IN_TRADE'
              ? 'bg-cyan-400 text-slate-950 border-cyan-100'
              : ra.status === 'REVIEWING'
              ? 'bg-indigo-500 text-white border-indigo-200'
              : 'bg-slate-800/95 text-slate-300 border-slate-600';

          const compactStatus = isIctLocked
            ? 'WATCH'
            : isA1QnaActive
            ? `QnA ${props.ringSquad?.qnaSession?.remainingSec ?? 0}s`
            : ra.status === 'SIGNAL_READY'
              ? 'READY'
              : ra.status === 'APPROVED'
              ? 'OK'
              : ra.status === 'REJECTED'
              ? 'VETO'
              : ra.status === 'IN_TRADE'
              ? 'TRADE'
              : ra.status === 'REVIEWING'
              ? 'AUDIT'
              : 'SCAN';

          // Display comment bubble above head on active decision/signal/review/QnA or Session Lock Standby
          const showRingComment = Boolean(
            isIctLocked ||
              isA1QnaActive ||
              (ra.commentBubble && (ra.status !== 'SCANNING' || ra.id === 6))
          );
          const bubbleLabel = isIctLocked
            ? 'Standby / Market Watching 👀'
            : isA1QnaActive
            ? isA1QnaSpeaking
              ? `[QnA ${props.ringSquad?.qnaSession?.remainingSec ?? 0}s] ${props.ringSquad?.qnaSession?.agent1Line}`
              : `Mendengar M7 (${props.ringSquad?.qnaSession?.remainingSec ?? 0}s)...`
            : ra.commentBubble;

          return (
            <button
              key={`ring-agent-label-${ra.id}`}
              ref={(el) => {
                ringLabelElRefs.current[ra.id] = el;
              }}
              type="button"
              onClick={() => props.onSelectRingAgent?.(ra.id)}
              title={`${ra.name} — ${ra.role} (${ra.status})`}
              style={{ left: 0, top: 0, opacity: 0 }}
              className={`absolute flex flex-col items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                !effectiveShow3dLabels ? 'pointer-events-none!' : ''
              }`}
            >
              {showRingComment && bubbleLabel && (
                <div
                  className={`mb-0.5 px-1.5 py-[1px] border font-mono text-[8.5px] font-bold leading-snug rounded-[2px] shadow max-w-[175px] truncate ${
                    isA1QnaSpeaking
                      ? 'bg-amber-300 text-slate-950 border-amber-900'
                      : isA1QnaActive
                      ? 'bg-indigo-950/95 text-indigo-200 border-indigo-400'
                      : ra.status === 'REJECTED'
                      ? 'bg-rose-700 text-white border-rose-200'
                      : ra.status === 'REVIEWING'
                      ? 'bg-indigo-900/95 text-indigo-100 border-indigo-300'
                      : ra.status === 'APPROVED' || ra.status === 'IN_TRADE'
                      ? 'bg-emerald-950/95 text-emerald-200 border-emerald-400'
                      : 'bg-amber-300 text-slate-950 border-amber-900'
                  }`}
                >
                  {bubbleLabel}
                </div>
              )}

              <div className="flex items-center gap-1 px-1.5 py-[1px] bg-[#0f172a]/92 border border-slate-600/90 rounded-[2px] shadow whitespace-nowrap font-mono text-[9px]">
                <span className="font-extrabold text-sky-300">{ra.code}</span>
                <span className={`px-1 py-[0.5px] border rounded-[2px] text-[8px] font-extrabold leading-none ${statusStyle}`}>
                  {compactStatus}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Subtle Hover Tooltip (Top-Left, non-blocking) */}
      {hoveredTargetLabel && (
        <div className="pointer-events-none absolute top-2.5 left-3 z-30 px-2.5 py-1 bg-[#18202c]/95 border border-[#394659] text-slate-100 font-mono text-[11px] font-semibold rounded-[3px] shadow">
          {hoveredTargetLabel}
        </div>
      )}

      {/* Collapsible Bottom-Center 3D Camera Control Dock (Solid dark surface — zero backdrop-blur over WebGL) */}
      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center">
        {isTourPlaying && (
          <div className="mb-1 px-2.5 py-0.5 bg-[#0e1726]/95 border border-emerald-400/75 text-emerald-200 font-mono text-[10px] font-bold rounded-[3px] shadow whitespace-nowrap">
            TOUR {activeTourStopIdx + 1}/{TOUR_STOPS.length} · {TOUR_STOPS[activeTourStopIdx]?.label} · {tourSpeed}x
          </div>
        )}

        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="flex items-center gap-1 px-2.5 py-0.5 bg-[#18202c]/95 hover:bg-[#252e3c] text-slate-200 border border-[#394659] border-b-0 rounded-t-[3px] font-mono text-[10px] font-semibold cursor-pointer whitespace-nowrap"
        >
          <Camera className="w-3 h-3 text-sky-400" />
          <span>Kamera 3D</span>
          {dockOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-1 px-2 py-1 bg-[#11161f]/95 border border-[#394659] rounded-[3px] shadow-lg font-mono text-[10px]">
            {(Object.keys(CAMERA_PRESETS) as CameraPresetKey[]).map((key) => {
              const isSelected = !isTourPlaying && activePreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => triggerCameraPreset(key)}
                  className={`px-2 py-0.5 rounded-[2px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'bg-sky-400 text-slate-950'
                      : 'bg-[#1d2635] text-slate-200 hover:bg-[#2a364a]'
                  }`}
                >
                  {CAMERA_PRESETS[key].label}
                </button>
              );
            })}

            {/* Play 3D Tour Toggle + 0.5x / 1x / 2x Speed Presets */}
            <div className="flex items-center gap-0.5 pl-0.5 border-l border-[#394659]">
              <button
                type="button"
                onClick={toggle3dTour}
                title={
                  isTourPlaying
                    ? 'Hentikan Tur 3D Otomatis'
                    : 'Putar Tur 3D Wall Street otomatis menyusuri 29 scene & seluruh agen AI tanpa jeda'
                }
                className={`flex items-center gap-1 px-2 py-0.5 rounded-[2px] border font-bold cursor-pointer whitespace-nowrap transition-colors ${
                  isTourPlaying
                    ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 border-emerald-200'
                    : 'bg-emerald-950/90 hover:bg-emerald-900 text-emerald-200 border-emerald-500/60'
                }`}
              >
                {isTourPlaying ? (
                  <Square className="w-2.5 h-2.5 fill-current" />
                ) : (
                  <Play className="w-2.5 h-2.5 fill-current" />
                )}
                <span>{isTourPlaying ? 'Stop Tour' : 'Play 3D Tour'}</span>
              </button>

              <div
                className="flex items-center bg-[#0d1420] border border-[#394659] rounded-[2px] p-[1px]"
                role="group"
                aria-label="Kecepatan 3D Tour"
              >
                {TOUR_SPEED_PRESETS.map((spd) => {
                  const active = tourSpeed === spd;
                  return (
                    <button
                      key={`tour-speed-${spd}`}
                      type="button"
                      onClick={() => handleSelectTourSpeed(spd)}
                      title={`Kecepatan 3D Tour ${spd}x`}
                      className={`px-1.5 py-[1px] rounded-[1px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-amber-400 text-slate-950'
                          : 'text-slate-300 hover:bg-[#233046]'
                      }`}
                    >
                      {spd}x
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggle3dLabels}
              title={effectiveShow3dLabels ? 'Sembunyikan Label Agen & Zona 3D' : 'Tampilkan Label Agen & Zona 3D'}
              className={`flex items-center gap-1 px-2 py-0.5 rounded-[2px] border font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                effectiveShow3dLabels
                  ? 'bg-cyan-950/80 hover:bg-cyan-900/80 text-cyan-200 border-cyan-500/50'
                  : 'bg-[#1d2635] hover:bg-[#2a364a] text-slate-400 border-slate-700'
              }`}
            >
              {effectiveShow3dLabels ? (
                <Eye className="w-3 h-3 text-cyan-300" />
              ) : (
                <EyeOff className="w-3 h-3 text-slate-400" />
              )}
              <span>Label</span>
            </button>
            <button
              type="button"
              onClick={() => triggerCameraPreset('ISOMETRIC')}
              title="Reset Kamera 3D"
              className="flex items-center gap-1 px-2 py-0.5 rounded-[2px] bg-[#1d2635] hover:bg-[#2a364a] text-slate-300 font-semibold cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span className="hidden sm:inline">Reset</span>
            </button>
            <button
              type="button"
              onClick={triggerOpeningBell}
              title="Bunyikan Bel Bursa Wall Street"
              className="flex items-center gap-1 px-2 py-0.5 rounded-[2px] bg-amber-900/60 hover:bg-amber-800/80 text-amber-200 border border-amber-500/40 font-semibold cursor-pointer whitespace-nowrap"
            >
              <Bell className="w-3 h-3 text-amber-300" />
              <span className="hidden sm:inline">Bel</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const RobloxOfficeScene3D = React.memo(RobloxOfficeScene3DInner);
