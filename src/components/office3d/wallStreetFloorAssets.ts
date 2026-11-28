import * as THREE from 'three';
import {
  CURVED_LCD_RADIUS,
  FLOOR_RADIUS,
  SLATE_PALETTE,
  createCurvedShellArcGeometry,
  createInwardCurvedArcGeometry,
  createRobloxFaceTexture,
  createSkyDomeTexture,
  createSlateFloorTexture,
  drawWorldClockBoardCanvas,
} from './officeLayout';
import { RobloxAssetPool, createRobloxOfficeChair } from './robloxAssets';

export const RING_CENTER_X = 0;
export const RING_CENTER_Z = 1.0;
export const AVATAR_WORLD_SCALE = 1.45;
export const RING_SQUAD_ANGLES_DEG = [42, 95, 138, 222, 265, 318] as const;

export interface FloatingDeckRig {
  group: THREE.Group;
  levitationGlowMat: THREE.MeshStandardMaterial;
  neonCoreMat: THREE.MeshStandardMaterial;
  neonHaloMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export interface WallStreetSkylineRig {
  group: THREE.Group;
  skyDome: THREE.Mesh;
  dispose: () => void;
}

export interface CircularTradingRingRig {
  group: THREE.Group;
  tickerCanvas: HTMLCanvasElement;
  tickerTexture: THREE.CanvasTexture;
  ledAccentMat: THREE.MeshStandardMaterial;
  ringNeonMat: THREE.MeshStandardMaterial;
  ringNeonHaloMat: THREE.MeshBasicMaterial;
  biasBeaconMat: THREE.MeshStandardMaterial;
  biasFloorDiskMat: THREE.MeshBasicMaterial;
  biasCenterHitMesh: THREE.Mesh;
  deskLampMats: THREE.MeshStandardMaterial[];
  sessionIndicatorMats: Array<{
    core: THREE.MeshStandardMaterial;
    halo: THREE.MeshBasicMaterial;
  }>;
  dispose: () => void;
}

export interface RingSquadAvatarRig {
  agentId: 1 | 2 | 3 | 4 | 5 | 6;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  head: THREE.Group;
  faceMesh: THREE.Mesh;
  faceMatNormal: THREE.MeshLambertMaterial;
  faceMatHappy: THREE.MeshLambertMaterial;
  faceMatAlert: THREE.MeshLambertMaterial;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  signalWand: THREE.Mesh;
  signalWandMat: THREE.MeshBasicMaterial;
  statusRing: THREE.Mesh;
  statusRingMat: THREE.MeshBasicMaterial;
  hitMesh: THREE.Mesh;
  homeX: number;
  homeZ: number;
  homeYaw: number;
  currentX: number;
  currentZ: number;
  currentYaw: number;
  walkPhase: number;
  walkBlend: number;
  phaseOffset: number;
}

export interface RingSquadPoolRig {
  group: THREE.Group;
  agents: RingSquadAvatarRig[];
  hitMeshes: THREE.Mesh[];
  dispose: () => void;
}

export interface WorldClockAndBellRig {
  group: THREE.Group;
  clockCanvas: HTMLCanvasElement;
  clockTexture: THREE.CanvasTexture;
  bellHitMesh: THREE.Mesh;
  malletPivot: THREE.Group;
  bellBody: THREE.Mesh;
  dispose: () => void;
}

export type DummyTraderRole = 'RING_CONSOLE' | 'FLOOR_RUNNER' | 'PHONE_SPECIALIST';

export interface DummyTraderRig {
  id: number;
  role: DummyTraderRole;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  head: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  homeX: number;
  homeZ: number;
  homeYaw: number;
  currentX: number;
  currentZ: number;
  currentYaw: number;
  waypoints?: Array<{ x: number; z: number }>;
  waypointIdx: number;
  pauseTimer: number;
  phaseOffset: number;
  speed: number;
  walkPhase: number;
  walkBlend: number;
  stuckTimer: number;
}

export interface DummyCrowdPoolRig {
  group: THREE.Group;
  traders: DummyTraderRig[];
  dispose: () => void;
}

export interface WallStreetShowcaseRig {
  group: THREE.Group;
  bullTurntable: THREE.Group;
  bullHaloRing: THREE.Mesh;
  kioskRings: THREE.Mesh[];
  compassRing: THREE.Mesh;
  dispose: () => void;
}

export interface InterAgentCommArcRig {
  group: THREE.Group;
  line: THREE.Line;
  lineMat: THREE.LineBasicMaterial;
  positionsAttr: THREE.BufferAttribute;
  orbs: THREE.Mesh[];
  orbMat: THREE.MeshBasicMaterial;
  setActive: (
    visible: boolean,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    colorHex: number,
    elapsed: number
  ) => void;
  dispose: () => void;
}

/** Attach bold architectural EdgesGeometry line outlines to any mesh */
export function attachCrispEdges(
  mesh: THREE.Mesh,
  lineMat: THREE.LineBasicMaterial,
  thresholdAngle = 22
): THREE.LineSegments {
  const edgeGeo = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
  const lines = new THREE.LineSegments(edgeGeo, lineMat);
  mesh.add(lines);
  return lines;
}

/**
 * 0A. Floating Circular Grand Trading Floor Sky-Deck (Radius 38m, Diameter 76m)
 *     with Concentric Architectural Navy Rings, Stepped Circular Keel & Glowing Levitation Halo
 */
export function createFloatingDeckStructure(
  _pool: RobloxAssetPool,
  anisotropy: number
): FloatingDeckRig {
  const group = new THREE.Group();
  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const localTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };

  const floorTex = createSlateFloorTexture(anisotropy);
  floorTex.repeat.set(9, 9);
  localTexs.push(floorTex);

  const navyLineMat = trackMat(new THREE.LineBasicMaterial({ color: SLATE_PALETTE.lineNavy }));
  const lightLineMat = trackMat(new THREE.LineBasicMaterial({ color: SLATE_PALETTE.lineLight }));

  // 1. Main Matte-Doff Obsidian Black Circular Architectural Deck Slab (R = 38.0m)
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.84,
      metalness: 0.08,
    })
  );
  const deckSlab = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(FLOOR_RADIUS, FLOOR_RADIUS, 0.85, 64)),
    floorMat
  );
  deckSlab.position.y = -0.425;
  deckSlab.receiveShadow = true;
  group.add(deckSlab);

  // 2. Deep Midnight-Obsidian Circular Outer Structural Fascia & Channel Materials
  const navyStructMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.navyDeep,
      roughness: 0.56,
      metalness: 0.34,
    })
  );
  const navyMidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.navyMid,
      roughness: 0.52,
      metalness: 0.28,
    })
  );
  const darkCopingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0c1322,
      roughness: 0.58,
      metalness: 0.32,
    })
  );

  // Layered Electric Navy-Blue Neon Materials (Core Emissive + Bright Trim + Soft Additive Halo)
  const neonCoreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.neonNavyCore,
      emissive: SLATE_PALETTE.neonNavyEmissive,
      emissiveIntensity: 1.95,
      roughness: 0.18,
      metalness: 0.12,
    })
  );
  const neonBrightCoreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.neonNavyBright,
      emissive: SLATE_PALETTE.neonNavyCore,
      emissiveIntensity: 2.1,
      roughness: 0.16,
      metalness: 0.1,
    })
  );
  const neonHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: SLATE_PALETTE.neonNavyHalo,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  const outerFascia = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(FLOOR_RADIUS + 1.05, FLOOR_RADIUS + 0.65, 1.25, 64)),
    navyStructMat
  );
  outerFascia.position.y = -0.78;
  outerFascia.receiveShadow = true;
  group.add(outerFascia);

  // Matte Obsidian-Navy Circular Edge Coping Rim flush at deck top
  const outerCopingRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(FLOOR_RADIUS - 0.4, FLOOR_RADIUS + 1.02, 64)),
    darkCopingMat
  );
  outerCopingRing.rotation.x = -Math.PI / 2;
  outerCopingRing.position.y = 0.018;
  group.add(outerCopingRing);

  // Outer Floor Perimeter Double Navy-Blue Neon Rim + Soft Additive Glow Band
  const perimeterChannel = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(FLOOR_RADIUS - 1.15, FLOOR_RADIUS - 0.55, 72)),
    navyStructMat
  );
  perimeterChannel.rotation.x = -Math.PI / 2;
  perimeterChannel.position.y = 0.024;
  group.add(perimeterChannel);

  const perimeterNeonInner = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(FLOOR_RADIUS - 0.85, 0.085, 8, 96)),
    neonCoreMat
  );
  perimeterNeonInner.rotation.x = Math.PI / 2;
  perimeterNeonInner.position.y = 0.056;
  group.add(perimeterNeonInner);

  const perimeterNeonOuter = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(FLOOR_RADIUS + 0.14, 0.07, 8, 96)),
    neonBrightCoreMat
  );
  perimeterNeonOuter.rotation.x = Math.PI / 2;
  perimeterNeonOuter.position.y = 0.05;
  group.add(perimeterNeonOuter);

  const perimeterHalo = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(FLOOR_RADIUS - 1.48, FLOOR_RADIUS - 0.22, 96)),
    neonHaloMat
  );
  perimeterHalo.rotation.x = -Math.PI / 2;
  perimeterHalo.position.y = 0.036;
  group.add(perimeterHalo);

  // Concentric Navy-Blue Neon Corridor Promenade Rings (Inner Ring Walkway & Outer Promenade)
  const corridorRingCenters = [
    { rIn: 27.8, rOut: 28.25, rMid: 28.025, tube: 0.068, haloHalf: 0.5 },
    { rIn: 13.4, rOut: 13.75, rMid: 13.575, tube: 0.068, haloHalf: 0.46 },
  ];
  corridorRingCenters.forEach(({ rIn, rOut, rMid, tube, haloHalf }) => {
    const channel = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(rIn, rOut, 72)),
      navyStructMat
    );
    channel.rotation.x = -Math.PI / 2;
    channel.position.y = 0.024;
    group.add(channel);

    const neonTube = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(rMid, tube, 8, 84)),
      neonCoreMat
    );
    neonTube.rotation.x = Math.PI / 2;
    neonTube.position.y = 0.052;
    group.add(neonTube);

    const haloStrip = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(rMid - haloHalf, rMid + haloHalf, 84)),
      neonHaloMat
    );
    haloStrip.rotation.x = -Math.PI / 2;
    haloStrip.position.y = 0.034;
    group.add(haloStrip);
  });

  // 8 Radial Corridor Spokes (Inner Ring Corridor -> Outer Promenade) with Navy-Blue Neon Strip + Halo
  const spokeLen = 27.8 - 13.75;
  const spokeMidR = 13.75 + spokeLen * 0.5;
  const radialChannelGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.024, spokeLen));
  const radialNeonGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.032, spokeLen));
  const radialHaloGeo = trackGeo(new THREE.PlaneGeometry(0.72, spokeLen));
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);

    const channel = new THREE.Mesh(radialChannelGeo, navyStructMat);
    channel.position.set(sinA * spokeMidR, 0.016, cosA * spokeMidR);
    channel.rotation.y = ang;
    group.add(channel);

    const neonBar = new THREE.Mesh(radialNeonGeo, neonCoreMat);
    neonBar.position.set(sinA * spokeMidR, 0.044, cosA * spokeMidR);
    neonBar.rotation.y = ang;
    group.add(neonBar);

    const halo = new THREE.Mesh(radialHaloGeo, neonHaloMat);
    halo.position.set(sinA * spokeMidR, 0.033, cosA * spokeMidR);
    halo.rotation.order = 'YXZ';
    halo.rotation.y = ang;
    halo.rotation.x = -Math.PI / 2;
    group.add(halo);
  }

  // 4 Cardinal Outer Corridor Extensions connecting Outer Promenade (28.25m) to Outer Floor Rim
  const outerSpokeLen = FLOOR_RADIUS - 1.15 - 28.25;
  const outerSpokeMidR = 28.25 + outerSpokeLen * 0.5;
  const outerChannelGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.024, outerSpokeLen));
  const outerNeonGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.032, outerSpokeLen));
  const outerHaloGeo = trackGeo(new THREE.PlaneGeometry(0.72, outerSpokeLen));
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);

    const ch = new THREE.Mesh(outerChannelGeo, navyStructMat);
    ch.position.set(sinA * outerSpokeMidR, 0.016, cosA * outerSpokeMidR);
    ch.rotation.y = ang;
    group.add(ch);

    const bar = new THREE.Mesh(outerNeonGeo, neonCoreMat);
    bar.position.set(sinA * outerSpokeMidR, 0.044, cosA * outerSpokeMidR);
    bar.rotation.y = ang;
    group.add(bar);

    const h = new THREE.Mesh(outerHaloGeo, neonHaloMat);
    h.position.set(sinA * outerSpokeMidR, 0.033, cosA * outerSpokeMidR);
    h.rotation.order = 'YXZ';
    h.rotation.y = ang;
    h.rotation.x = -Math.PI / 2;
    group.add(h);
  }

  // 3. Stepped Inverted Circular Floating Underside Keel
  const keelTier1 = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(31.5, 28.5, 2.2, 48)),
    navyMidMat
  );
  keelTier1.position.y = -2.45;
  group.add(keelTier1);

  const keelTier2 = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(21.5, 17.0, 2.0, 40)),
    navyStructMat
  );
  keelTier2.position.y = -4.55;
  group.add(keelTier2);

  // 8 Underside Radial Steel Support Ribs
  const ribGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.65, FLOOR_RADIUS * 1.92));
  for (let r = 0; r < 4; r++) {
    const rib = new THREE.Mesh(ribGeo, darkCopingMat);
    rib.position.y = -1.65;
    rib.rotation.y = (r * Math.PI) / 4;
    group.add(rib);
  }

  // Glowing Electric Navy-Blue Circular Levitation Rim Halo wrapping beneath the floating deck
  const levitationGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.neonNavyCore,
      emissive: SLATE_PALETTE.neonNavyEmissive,
      emissiveIntensity: 1.7,
      roughness: 0.18,
    })
  );
  const levitationHalo = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(FLOOR_RADIUS + 0.95, 0.18, 8, 72)),
    levitationGlowMat
  );
  levitationHalo.rotation.x = Math.PI / 2;
  levitationHalo.position.y = -1.42;
  group.add(levitationHalo);

  // Crisp glowing navy outline rings on the outer edge
  const deckTopEdge = new THREE.LineLoop(
    trackGeo(
      new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 64 }, (_, i) => {
          const a = (i / 64) * Math.PI * 2;
          return new THREE.Vector3(Math.sin(a) * FLOOR_RADIUS, 0.032, Math.cos(a) * FLOOR_RADIUS);
        })
      )
    ),
    lightLineMat
  );
  const fasciaBotEdge = new THREE.LineLoop(
    trackGeo(
      new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 64 }, (_, i) => {
          const a = (i / 64) * Math.PI * 2;
          return new THREE.Vector3(
            Math.sin(a) * (FLOOR_RADIUS + 0.72),
            -1.4,
            Math.cos(a) * (FLOOR_RADIUS + 0.72)
          );
        })
      )
    ),
    navyLineMat
  );
  group.add(deckTopEdge, fasciaBotEdge);

  return {
    group,
    levitationGlowMat,
    neonCoreMat,
    neonHaloMat,
    dispose: () => {
      localTexs.forEach((t) => t.dispose());
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}

/**
 * 0B. Ultra-Light 360° Plain Soft-Toned Architectural Skyline (InstancedMesh + Single Merged Edge Batch = 2 Draw Calls!)
 *     Clean matte white, off-white, soft cool grey, dove grey & pale mist architectural blocks with zero texture/PBR drag.
 */
export function createWallStreetSkyline(_anisotropy: number): WallStreetSkylineRig {
  const group = new THREE.Group();
  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const localTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };

  // Soft airy sky dome (low segment count for minimal GPU cost)
  const skyTex = createSkyDomeTexture();
  localTexs.push(skyTex);
  const skyDome = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(320, 20, 12)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      })
    )
  );
  group.add(skyDome);

  // Sleek dark-night architectural skyscraper palette (deep midnight obsidian & dark navy glass)
  const softBuildingPalette = [
    0x0c1424, // Midnight Slate Tower
    0x101c33, // Deep Navy Glass
    0x0a111f, // Obsidian Spire
    0x14223d, // Royal Night Glass
    0x0e182c, // Dark Steel Blue
    0x162644, // Illuminated Midnight Facade
    0x0d1629, // Deep Twilight Navy
  ];

  interface TowerSpec {
    x: number;
    z: number;
    w: number;
    d: number;
    topY: number;
    toneIdx: number;
    hasSetback?: boolean;
  }

  const towers: TowerSpec[] = [
    // Northern Skyline Backdrop (behind Grand Video Wall)
    { x: -108, z: -88, w: 22, d: 22, topY: 96, toneIdx: 3, hasSetback: true },
    { x: -78, z: -72, w: 18, d: 18, topY: 74, toneIdx: 0, hasSetback: true },
    { x: -52, z: -64, w: 16, d: 16, topY: 58, toneIdx: 2, hasSetback: true },
    { x: -28, z: -74, w: 20, d: 18, topY: 112, toneIdx: 4, hasSetback: true },
    { x: 0, z: -86, w: 24, d: 22, topY: 128, toneIdx: 1, hasSetback: true },
    { x: 28, z: -74, w: 20, d: 18, topY: 108, toneIdx: 3, hasSetback: true },
    { x: 54, z: -66, w: 17, d: 17, topY: 64, toneIdx: 5, hasSetback: true },
    { x: 80, z: -74, w: 20, d: 20, topY: 88, toneIdx: 2 },
    { x: 110, z: -90, w: 22, d: 22, topY: 92, toneIdx: 4, hasSetback: true },
    { x: -42, z: -108, w: 26, d: 24, topY: 136, toneIdx: 6, hasSetback: true },
    { x: 44, z: -110, w: 25, d: 24, topY: 132, toneIdx: 0, hasSetback: true },

    // West Flank Towers (Left of floating trading floor)
    { x: -72, z: -36, w: 18, d: 18, topY: 78, toneIdx: 1, hasSetback: true },
    { x: -86, z: -12, w: 22, d: 20, topY: 104, toneIdx: 0, hasSetback: true },
    { x: -68, z: 12, w: 16, d: 16, topY: 54, toneIdx: 3 },
    { x: -88, z: 34, w: 21, d: 20, topY: 86, toneIdx: 5, hasSetback: true },
    { x: -116, z: -22, w: 24, d: 24, topY: 118, toneIdx: 4 },
    { x: -114, z: 22, w: 22, d: 22, topY: 96, toneIdx: 2, hasSetback: true },
    { x: -74, z: 62, w: 18, d: 18, topY: 66, toneIdx: 6 },

    // East Flank Towers (Right of floating trading floor)
    { x: 72, z: -36, w: 18, d: 18, topY: 82, toneIdx: 2, hasSetback: true },
    { x: 86, z: -10, w: 22, d: 20, topY: 110, toneIdx: 0, hasSetback: true },
    { x: 68, z: 14, w: 16, d: 16, topY: 56, toneIdx: 5 },
    { x: 88, z: 36, w: 21, d: 20, topY: 88, toneIdx: 3, hasSetback: true },
    { x: 116, z: -20, w: 24, d: 24, topY: 122, toneIdx: 1 },
    { x: 114, z: 24, w: 22, d: 22, topY: 92, toneIdx: 4, hasSetback: true },
    { x: 74, z: 62, w: 18, d: 18, topY: 64, toneIdx: 6 },

    // Southern Distant Skyline (kept well behind camera so view is unobstructed)
    { x: -92, z: 96, w: 22, d: 22, topY: 80, toneIdx: 3, hasSetback: true },
    { x: -56, z: 112, w: 20, d: 20, topY: 70, toneIdx: 1 },
    { x: -20, z: 124, w: 22, d: 20, topY: 62, toneIdx: 0 },
    { x: 22, z: 124, w: 22, d: 20, topY: 66, toneIdx: 2 },
    { x: 58, z: 112, w: 20, d: 20, topY: 74, toneIdx: 5 },
    { x: 94, z: 96, w: 22, d: 22, topY: 82, toneIdx: 4, hasSetback: true },

    // Lower Canyon Towers below floating deck level (gives depth & altitude)
    { x: -64, z: -50, w: 14, d: 14, topY: 16, toneIdx: 2 },
    { x: 64, z: -50, w: 14, d: 14, topY: 18, toneIdx: 1 },
    { x: -62, z: 42, w: 14, d: 14, topY: 8, toneIdx: 4 },
    { x: 62, z: 42, w: 14, d: 14, topY: 10, toneIdx: 0 },
    { x: -32, z: 74, w: 15, d: 15, topY: -6, toneIdx: 3 },
    { x: 32, z: 74, w: 15, d: 15, topY: -8, toneIdx: 5 },
    { x: 0, z: 86, w: 16, d: 16, topY: -10, toneIdx: 6 },
  ];

  const baseBottomY = -125;

  interface BoxInstanceDef {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    colorHex: number;
  }

  const boxes: BoxInstanceDef[] = [];
  for (let i = 0; i < towers.length; i++) {
    const tw = towers[i];
    const totalH = tw.topY - baseBottomY;
    const baseHex = softBuildingPalette[tw.toneIdx % softBuildingPalette.length];
    const mainH = tw.hasSetback ? totalH * 0.8 : totalH;
    boxes.push({
      x: tw.x,
      y: baseBottomY + mainH * 0.5,
      z: tw.z,
      sx: tw.w,
      sy: mainH,
      sz: tw.d,
      colorHex: baseHex,
    });
    if (tw.hasSetback) {
      const upperH = Math.max(10, totalH * 0.2);
      const upperHex = softBuildingPalette[(tw.toneIdx + 1) % softBuildingPalette.length];
      boxes.push({
        x: tw.x,
        y: baseBottomY + mainH + upperH * 0.5,
        z: tw.z,
        sx: tw.w * 0.72,
        sy: upperH,
        sz: tw.d * 0.72,
        colorHex: upperHex,
      });
    }
  }

  // 1 Draw Call for ALL plain soft-colored buildings via InstancedMesh + lightweight MeshLambertMaterial
  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const buildingMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xffffff,
    })
  );
  const instancedBuildings = new THREE.InstancedMesh(unitBoxGeo, buildingMat, boxes.length);
  instancedBuildings.castShadow = false;
  instancedBuildings.receiveShadow = false;

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // 1 Draw Call for subtle crisp architectural outlines across all plain towers (12 edges = 24 vertices per box)
  const edgePositions = new Float32Array(boxes.length * 24 * 3);
  let ePtr = 0;
  const pushEdge = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    edgePositions[ePtr++] = x1;
    edgePositions[ePtr++] = y1;
    edgePositions[ePtr++] = z1;
    edgePositions[ePtr++] = x2;
    edgePositions[ePtr++] = y2;
    edgePositions[ePtr++] = z2;
  };

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    dummy.position.set(b.x, b.y, b.z);
    dummy.scale.set(b.sx, b.sy, b.sz);
    dummy.updateMatrix();
    instancedBuildings.setMatrixAt(i, dummy.matrix);
    tmpColor.setHex(b.colorHex);
    instancedBuildings.setColorAt(i, tmpColor);

    const x0 = b.x - b.sx * 0.5;
    const x1 = b.x + b.sx * 0.5;
    const y0 = b.y - b.sy * 0.5;
    const y1 = b.y + b.sy * 0.5;
    const z0 = b.z - b.sz * 0.5;
    const z1 = b.z + b.sz * 0.5;

    // 4 vertical edges
    pushEdge(x0, y0, z0, x0, y1, z0);
    pushEdge(x1, y0, z0, x1, y1, z0);
    pushEdge(x1, y0, z1, x1, y1, z1);
    pushEdge(x0, y0, z1, x0, y1, z1);
    // 4 top roof edges
    pushEdge(x0, y1, z0, x1, y1, z0);
    pushEdge(x1, y1, z0, x1, y1, z1);
    pushEdge(x1, y1, z1, x0, y1, z1);
    pushEdge(x0, y1, z1, x0, y1, z0);
    // 4 bottom edges
    pushEdge(x0, y0, z0, x1, y0, z0);
    pushEdge(x1, y0, z0, x1, y0, z1);
    pushEdge(x1, y0, z1, x0, y0, z1);
    pushEdge(x0, y0, z1, x0, y0, z0);
  }
  instancedBuildings.instanceMatrix.needsUpdate = true;
  if (instancedBuildings.instanceColor) {
    instancedBuildings.instanceColor.needsUpdate = true;
  }
  instancedBuildings.computeBoundingSphere();
  group.add(instancedBuildings);

  const mergedEdgesGeo = trackGeo(new THREE.BufferGeometry());
  mergedEdgesGeo.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3));
  const softEdgeMat = trackMat(
    new THREE.LineBasicMaterial({
      color: SLATE_PALETTE.neonNavyCore,
      transparent: true,
      opacity: 0.42,
    })
  );
  const mergedEdges = new THREE.LineSegments(mergedEdgesGeo, softEdgeMat);
  group.add(mergedEdges);

  return {
    group,
    skyDome,
    dispose: () => {
      localTexs.forEach((t) => t.dispose());
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}

/**
 * 1. Scaled-Up Central Circular Wall Street Trading Ring + 16-Screen Giant Monitor Tower + 360° Scrolling LED Ticker Halo
 */
export function createCircularTradingRing(
  pool: RobloxAssetPool,
  anisotropy: number
): CircularTradingRingRig {
  const { geos, mats } = pool;
  const group = new THREE.Group();
  group.position.set(RING_CENTER_X, 0, RING_CENTER_Z);

  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };

  const navyLineMat = trackMat(new THREE.LineBasicMaterial({ color: SLATE_PALETTE.lineNavy }));
  const lightLineMat = trackMat(new THREE.LineBasicMaterial({ color: SLATE_PALETTE.lineLight }));

  // Grand Floor Architectural Medallion (Matte Obsidian Black framed by Electric Navy-Blue Neon Rings)
  const medallionGeo = trackGeo(new THREE.CylinderGeometry(10.6, 10.8, 0.08, 48));
  const medallionMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.floorMedallion,
      roughness: 0.84,
      metalness: 0.08,
    })
  );
  const medallion = new THREE.Mesh(medallionGeo, medallionMat);
  medallion.position.y = 0.04;
  medallion.receiveShadow = true;
  group.add(medallion);

  // Dark Navy Architectural Channels + Glowing Electric Navy-Blue Neon Rings & Additive Halos
  const navyRingMat = trackMat(
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.navyDeep, roughness: 0.54, metalness: 0.32 })
  );
  const ringNeonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.neonNavyBright,
      emissive: SLATE_PALETTE.neonNavyEmissive,
      emissiveIntensity: 2.05,
      roughness: 0.16,
      metalness: 0.1,
    })
  );
  const ringNeonHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: SLATE_PALETTE.neonNavyCore,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  const outerNavRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(10.18, 10.66, 64)), navyRingMat);
  outerNavRing.rotation.x = -Math.PI / 2;
  outerNavRing.position.y = 0.088;
  group.add(outerNavRing);

  const outerNeonRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(10.42, 0.072, 8, 72)),
    ringNeonMat
  );
  outerNeonRing.rotation.x = Math.PI / 2;
  outerNeonRing.position.y = 0.108;
  group.add(outerNeonRing);

  const outerNeonHalo = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(9.88, 10.96, 72)),
    ringNeonHaloMat
  );
  outerNeonHalo.rotation.x = -Math.PI / 2;
  outerNeonHalo.position.y = 0.094;
  group.add(outerNeonHalo);

  const innerAccentRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(8.18, 8.44, 64)),
    navyRingMat
  );
  innerAccentRing.rotation.x = -Math.PI / 2;
  innerAccentRing.position.y = 0.088;
  group.add(innerAccentRing);

  const innerNeonRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(8.31, 0.056, 8, 64)),
    ringNeonMat
  );
  innerNeonRing.rotation.x = Math.PI / 2;
  innerNeonRing.position.y = 0.105;
  group.add(innerNeonRing);

  const innerNeonHalo = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(7.9, 8.72, 64)),
    ringNeonHaloMat
  );
  innerNeonHalo.rotation.x = -Math.PI / 2;
  innerNeonHalo.position.y = 0.094;
  group.add(innerNeonHalo);

  // Subtle Navy-Blue Neon Foot-Skirt Rim hugging the base of the Central Circular Counter
  const counterBaseNeon = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(7.42, 0.05, 8, 64)),
    ringNeonMat
  );
  counterBaseNeon.rotation.x = Math.PI / 2;
  counterBaseNeon.position.y = 0.112;
  group.add(counterBaseNeon);

  // Giant Circular Trading Counter (outer R=7.6m, inner pit R=4.6m, height 1.48m — Navy body + Light Grey top!)
  const counterProfile = [
    new THREE.Vector2(4.6, 0.08),
    new THREE.Vector2(7.35, 0.08),
    new THREE.Vector2(7.35, 0.24),
    new THREE.Vector2(7.52, 0.24),
    new THREE.Vector2(7.52, 1.32),
    new THREE.Vector2(7.75, 1.36),
    new THREE.Vector2(7.75, 1.5),
    new THREE.Vector2(4.5, 1.5),
    new THREE.Vector2(4.5, 1.36),
    new THREE.Vector2(4.6, 1.32),
    new THREE.Vector2(4.6, 0.08),
  ];
  const counterGeo = trackGeo(new THREE.LatheGeometry(counterProfile, 32));
  const counterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.navyMid,
      roughness: 0.48,
      metalness: 0.3,
    })
  );
  const counterBody = new THREE.Mesh(counterGeo, counterMat);
  counterBody.castShadow = true;
  counterBody.receiveShadow = true;
  attachCrispEdges(counterBody, lightLineMat, 32);
  group.add(counterBody);

  // Crisp Light-Grey Counter Worktop
  const worktopGeo = trackGeo(new THREE.RingGeometry(4.55, 7.68, 32));
  const worktopMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.lightGrey,
      roughness: 0.38,
      metalness: 0.16,
    })
  );
  const worktop = new THREE.Mesh(worktopGeo, worktopMat);
  worktop.rotation.x = -Math.PI / 2;
  worktop.position.y = 1.51;
  worktop.receiveShadow = true;
  group.add(worktop);

  // Glowing Cobalt-Cyan LED Ring Strip hugging the outer rim
  const ledAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.92,
      roughness: 0.22,
    })
  );
  const counterLedRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(7.6, 0.07, 8, 36)),
    ledAccentMat
  );
  counterLedRing.rotation.x = Math.PI / 2;
  counterLedRing.position.y = 1.3;
  group.add(counterLedRing);

  // Inner Specialist Pit & Center ADX/DMS Bias Visual Indicator (Green = BUY, Red = SELL, Grey = NEUTRAL)
  const pitPad = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(4.52, 4.52, 0.12, 24)),
    trackMat(new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.navyDeep, roughness: 0.58, metalness: 0.25 }))
  );
  pitPad.position.y = 0.08;
  pitPad.receiveShadow = true;
  group.add(pitPad);

  const biasBeaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      emissive: 0x475569,
      emissiveIntensity: 0.9,
      roughness: 0.24,
      metalness: 0.2,
    })
  );
  const biasFloorDiskMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  // Glowing floor disk + elevated halo ring inside the Trading Ring pit
  const biasFloorDisk = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(4.28, 28)),
    biasFloorDiskMat
  );
  biasFloorDisk.rotation.x = -Math.PI / 2;
  biasFloorDisk.position.y = 0.155;
  group.add(biasFloorDisk);

  const biasPitRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(4.32, 0.14, 8, 36)),
    biasBeaconMat
  );
  biasPitRing.rotation.x = Math.PI / 2;
  biasPitRing.position.y = 0.22;
  group.add(biasPitRing);

  const coreBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.85, 2.15, 1.75, 18)),
    navyRingMat
  );
  coreBase.position.y = 0.92;
  group.add(coreBase);

  // Glowing ADX/DMS Bias Beacon Collar wrapping the central Ring column
  const biasCoreCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.02, 2.02, 0.34, 24)),
    biasBeaconMat
  );
  biasCoreCollar.position.y = 1.92;
  group.add(biasCoreCollar);

  const biasCenterHitMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(4.4, 4.4, 2.8, 16)),
    mats.invisibleHit
  );
  biasCenterHitMesh.position.y = 1.4;
  biasCenterHitMesh.userData = { kind: 'RING_AGENT', ringAgentId: 1 };
  group.add(biasCenterHitMesh);

  const coreColumn = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.15, 1.35, 8.2, 16)),
    mats.chrome
  );
  coreColumn.position.y = 5.4;
  coreColumn.castShadow = true;
  group.add(coreColumn);

  // Structural Navy Trusses holding 2 Tiers of Giant Screens
  const trussMat = trackMat(
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.navyDeep, roughness: 0.35, metalness: 0.65 })
  );
  [3.45, 5.35].forEach((ty, tIdx) => {
    const rad = tIdx === 0 ? 3.05 : 3.35;
    const truss = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(rad, 0.11, 6, 24)), trussMat);
    truss.rotation.x = Math.PI / 2;
    truss.position.y = ty;
    group.add(truss);

    for (let s = 0; s < 4; s++) {
      const ang = (s * Math.PI) / 2 + Math.PI / 4;
      const strut = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.18, rad)), mats.chrome);
      strut.position.set(Math.sin(ang) * (rad * 0.5), ty, Math.cos(ang) * (rad * 0.5));
      strut.rotation.y = ang;
      group.add(strut);
    }
  });

  // 16-Screen 2-Tier Giant Circular Monitor Tower (2 tiers × 8 angled screens facing 360°)
  const towerFrameGeo = trackGeo(new THREE.BoxGeometry(2.25, 1.32, 0.14));
  const towerScreenGeo = trackGeo(new THREE.PlaneGeometry(2.05, 1.12));

  for (let tier = 0; tier < 2; tier++) {
    const yPos = tier === 0 ? 3.45 : 5.35;
    const radius = tier === 0 ? 3.22 : 3.55;
    const tiltX = tier === 0 ? -0.08 : 0.14;
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2 + tier * (Math.PI / 8);
      const monHolder = new THREE.Group();
      monHolder.position.set(Math.sin(angle) * radius, yPos, Math.cos(angle) * radius);
      monHolder.rotation.y = angle;
      monHolder.rotation.x = tiltX;

      const frame = new THREE.Mesh(towerFrameGeo, mats.bezel);
      monHolder.add(frame);

      const screenMat = mats.monitorScreens[(i + tier * 2) % mats.monitorScreens.length];
      const screen = new THREE.Mesh(towerScreenGeo, screenMat);
      screen.position.z = 0.08;
      monHolder.add(screen);

      group.add(monHolder);
    }
  }

  // 6 Ring Workstation Clusters + Individual Signal Desk Lamps + Session Status Indicator Pods for ICT-DMS Ring Squad
  const lampStandGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.085, 0.24, 8));
  const lampGlobeGeo = trackGeo(new THREE.SphereGeometry(0.145, 10, 8));
  const sessionBaseGeo = trackGeo(new THREE.CylinderGeometry(0.072, 0.088, 0.042, 12));
  const sessionOrbGeo = trackGeo(new THREE.SphereGeometry(0.062, 10, 8));
  const sessionHaloGeo = trackGeo(new THREE.RingGeometry(0.065, 0.175, 16));
  const deskLampMats: THREE.MeshStandardMaterial[] = [];
  const sessionIndicatorMats: Array<{
    core: THREE.MeshStandardMaterial;
    halo: THREE.MeshBasicMaterial;
  }> = [];

  RING_SQUAD_ANGLES_DEG.forEach((deg) => {
    const rad = (deg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);

    const ws = new THREE.Group();
    ws.position.set(sinA * 6.75, 1.52, cosA * 6.75);
    ws.rotation.y = rad + Math.PI;
    ws.scale.setScalar(1.55);
    const kb = new THREE.Mesh(geos.kb, mats.bezel);
    kb.position.set(0, 0.02, -0.1);
    const phone = new THREE.Mesh(geos.phone, mats.bezel);
    phone.position.set(-0.52, 0.04, 0.02);

    // Responsive Desk Indicator Lamp for each ICT-DMS Ring Squad Agent
    const lampMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x64748b,
        emissive: 0x475569,
        emissiveIntensity: 0.5,
        roughness: 0.25,
      })
    );
    deskLampMats.push(lampMat);
    const lampStand = new THREE.Mesh(lampStandGeo, mats.chrome);
    lampStand.position.set(0.56, 0.12, -0.02);
    const lampGlobe = new THREE.Mesh(lampGlobeGeo, lampMat);
    lampGlobe.position.set(0.56, 0.28, -0.02);

    // Small Dedicated Session Status Indicator Pod (Navy Neon = Active Session, Deep Crimson = Session Lock)
    const sCoreMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: SLATE_PALETTE.neonNavyBright,
        emissive: SLATE_PALETTE.neonNavyEmissive,
        emissiveIntensity: 2.0,
        roughness: 0.16,
        metalness: 0.12,
      })
    );
    const sHaloMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: SLATE_PALETTE.neonNavyCore,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    sessionIndicatorMats.push({ core: sCoreMat, halo: sHaloMat });
    const sBase = new THREE.Mesh(sessionBaseGeo, mats.bezel);
    sBase.position.set(-0.46, 0.021, -0.25);
    const sOrb = new THREE.Mesh(sessionOrbGeo, sCoreMat);
    sOrb.position.set(-0.46, 0.088, -0.25);
    const sHalo = new THREE.Mesh(sessionHaloGeo, sHaloMat);
    sHalo.rotation.x = -Math.PI / 2;
    sHalo.position.set(-0.46, 0.012, -0.25);

    ws.add(kb, phone, lampStand, lampGlobe, sBase, sOrb, sHalo);
    group.add(ws);

    const chair = createRobloxOfficeChair(pool, rad + Math.PI);
    chair.scale.setScalar(AVATAR_WORLD_SCALE);
    chair.position.set(sinA * 8.85, 0, cosA * 8.85);
    group.add(chair);
  });

  // Massive Hovering 360° Scrolling LED Ticker Halo above the Monitor Tower (R = 8.2m, Y = 8.25m)
  const tickerCanvas = document.createElement('canvas');
  tickerCanvas.width = 2048;
  tickerCanvas.height = 128;
  const tickerTexture = new THREE.CanvasTexture(tickerCanvas);
  tickerTexture.colorSpace = THREE.SRGBColorSpace;
  tickerTexture.wrapS = THREE.RepeatWrapping;
  tickerTexture.wrapT = THREE.ClampToEdgeWrapping;
  tickerTexture.anisotropy = anisotropy;

  const tickerMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: tickerTexture,
      side: THREE.DoubleSide,
    })
  );
  const tickerRadius = 8.15;
  const tickerY = 8.25;
  const tickerCyl = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(tickerRadius, tickerRadius, 1.32, 36, 1, true)),
    tickerMat
  );
  tickerCyl.position.y = tickerY;
  group.add(tickerCyl);

  const rimTop = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(tickerRadius, 0.12, 6, 36)),
    trussMat
  );
  rimTop.rotation.x = Math.PI / 2;
  rimTop.position.y = tickerY + 0.68;
  const rimBot = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(tickerRadius, 0.12, 6, 36)),
    trussMat
  );
  rimBot.rotation.x = Math.PI / 2;
  rimBot.position.y = tickerY - 0.68;
  group.add(rimTop, rimBot);

  const crownCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.75, 1.45, 0.55, 16)),
    trussMat
  );
  crownCap.position.y = tickerY + 0.85;
  group.add(crownCap);

  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.16, tickerRadius - 1.0));
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const spoke = new THREE.Mesh(spokeGeo, mats.chrome);
    spoke.position.set(
      Math.sin(ang) * (tickerRadius * 0.5 + 0.35),
      tickerY + 0.72,
      Math.cos(ang) * (tickerRadius * 0.5 + 0.35)
    );
    spoke.rotation.y = ang;
    group.add(spoke);
  }

  return {
    group,
    tickerCanvas,
    tickerTexture,
    ledAccentMat,
    ringNeonMat,
    ringNeonHaloMat,
    biasBeaconMat,
    biasFloorDiskMat,
    biasCenterHitMesh,
    deskLampMats,
    sessionIndicatorMats,
    dispose: () => {
      tickerTexture.dispose();
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}

/**
 * 2. Giant 4-Zone World Exchange Clock Board + Grand Navy/Light-Grey Brass Opening Bell Podium
 */
export function createWorldClockAndBellPodium(
  pool: RobloxAssetPool,
  anisotropy: number
): WorldClockAndBellRig {
  const { mats } = pool;
  const group = new THREE.Group();

  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };

  const lightLineMat = trackMat(new THREE.LineBasicMaterial({ color: SLATE_PALETTE.lineLight }));
  const navyLineMat = trackMat(new THREE.LineBasicMaterial({ color: SLATE_PALETTE.lineNavy }));

  // A. Giant Curved 4-Zone World Clock Board following the front ½-circle LCD arc (above center bay)
  const clockCanvas = document.createElement('canvas');
  clockCanvas.width = 1024;
  clockCanvas.height = 224;
  drawWorldClockBoardCanvas(clockCanvas, '');

  const clockTexture = new THREE.CanvasTexture(clockCanvas);
  clockTexture.colorSpace = THREE.SRGBColorSpace;
  clockTexture.anisotropy = anisotropy;

  const clockFrame = new THREE.Mesh(
    trackGeo(
      createCurvedShellArcGeometry(
        CURVED_LCD_RADIUS + 0.1,
        CURVED_LCD_RADIUS + 0.72,
        3.1,
        -24,
        24,
        28,
        9.95
      )
    ),
    mats.bezel
  );
  clockFrame.castShadow = true;
  group.add(clockFrame);

  const clockMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: clockTexture,
      emissiveMap: clockTexture,
      emissive: 0xffffff,
      emissiveIntensity: 0.84,
      roughness: 0.2,
    })
  );
  const clockScreen = new THREE.Mesh(
    trackGeo(createInwardCurvedArcGeometry(CURVED_LCD_RADIUS - 0.04, 2.68, -23.2, 23.2, 28, 11.5)),
    clockMat
  );
  group.add(clockScreen);

  // B. Grand Wall Street Opening Bell Podium centered in front of the Curved ½-Circle LCD Wall
  const podiumGroup = new THREE.Group();
  podiumGroup.position.set(0, 0, -26.8);
  podiumGroup.scale.setScalar(1.85);

  const navyMarbleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.navyDeep, roughness: 0.35, metalness: 0.28 })
  );
  const lightMarbleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.lightGrey, roughness: 0.36, metalness: 0.18 })
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe5b84b, roughness: 0.18, metalness: 0.92 })
  );

  const step1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 0.16, 1.95)), navyMarbleMat);
  step1.position.y = 0.08;
  step1.receiveShadow = true;
  const step2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.1, 0.16, 1.48)), lightMarbleMat);
  step2.position.y = 0.24;
  step2.receiveShadow = true;
  podiumGroup.add(step1, step2);

  const postGeo = trackGeo(new THREE.CylinderGeometry(0.038, 0.042, 0.78, 8));
  [-1.32, 1.32].forEach((px) => {
    const post = new THREE.Mesh(postGeo, brassMat);
    post.position.set(px, 0.7, 0.6);
    podiumGroup.add(post);
  });
  const frontRail = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 2.7, 8)),
    brassMat
  );
  frontRail.rotation.z = Math.PI / 2;
  frontRail.position.set(0, 1.06, 0.6);
  podiumGroup.add(frontRail);

  const lecternBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.2, 1.02, 0.72)), navyMarbleMat);
  lecternBase.position.set(0, 0.82, 0.05);
  attachCrispEdges(lecternBase, lightLineMat, 25);
  const lecternTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.32, 0.09, 0.82)), lightMarbleMat);
  lecternTop.position.set(0, 1.35, 0.05);
  const brassPlaque = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.86, 0.24, 0.03)), brassMat);
  brassPlaque.position.set(0, 0.98, 0.42);
  podiumGroup.add(lecternBase, lecternTop, brassPlaque);

  const archLeft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.64, 8)), brassMat);
  archLeft.position.set(-0.35, 1.7, 0.05);
  const archRight = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.64, 8)), brassMat);
  archRight.position.set(0.35, 1.7, 0.05);
  const archTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.78, 0.08, 0.09)), brassMat);
  archTop.position.set(0, 2.02, 0.05);
  podiumGroup.add(archLeft, archRight, archTop);

  const bellPoints = [
    new THREE.Vector2(0.01, 0.34),
    new THREE.Vector2(0.07, 0.32),
    new THREE.Vector2(0.11, 0.22),
    new THREE.Vector2(0.15, 0.1),
    new THREE.Vector2(0.22, 0.02),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.2, 0.0),
  ];
  const bellGeo = trackGeo(new THREE.LatheGeometry(bellPoints, 16));
  const bellBody = new THREE.Mesh(bellGeo, brassMat);
  bellBody.position.set(0, 1.62, 0.05);
  podiumGroup.add(bellBody);

  const malletPivot = new THREE.Group();
  malletPivot.position.set(0.36, 1.66, 0.05);
  const malletHandle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 0.3, 8)), navyMarbleMat);
  malletHandle.rotation.z = Math.PI / 2;
  malletHandle.position.set(-0.15, 0, 0);
  const malletHead = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.048, 0.11, 12)), brassMat);
  malletHead.position.set(-0.28, 0, 0);
  malletPivot.add(malletHandle, malletHead);
  podiumGroup.add(malletPivot);

  const bellHitMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.8, 2.4, 2.1)),
    mats.invisibleHit
  );
  bellHitMesh.position.set(0, 1.2, 0.05);
  bellHitMesh.userData = { kind: 'BELL' };
  podiumGroup.add(bellHitMesh);

  group.add(podiumGroup);

  return {
    group,
    clockCanvas,
    clockTexture,
    bellHitMesh,
    malletPivot,
    bellBody,
    dispose: () => {
      clockTexture.dispose();
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}

/**
 * 3. 16 Pooled Roblox Wall Street Dummy Floor Traders scaled cleanly for the 2.5x Grand Floating Floor
 */
export function createDummyTraderCrowd(pool: RobloxAssetPool): DummyCrowdPoolRig {
  const { geos, mats } = pool;
  const group = new THREE.Group();
  const traders: DummyTraderRig[] = [];

  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const localTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };

  const idBadgeGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.18, 0.03));
  const tabletGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.035, 0.4));
  const handsetGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.34, 0.09));
  const dummyLegGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.78, 0.35));
  const dummyShadowGeo = trackGeo(new THREE.CircleGeometry(0.48, 12));

  // Lightweight MeshLambertMaterial for 16 crowd traders (zero PBR/PMREM shader overhead!)
  const jacketHexes = [
    0x1d4ed8, // NYSE Cobalt
    0x0f2c59, // Deep Navy
    0xb45309, // Floor Gold
    0x0f766e, // Institutional Teal
    0x9f1239, // Bond Burgundy
    0x1e40af, // Royal Blue
  ];
  const jacketMats = jacketHexes.map((hex) =>
    trackMat(new THREE.MeshLambertMaterial({ color: hex }))
  );

  const skinHexes = ['#f4c7a1', '#e4b48a', '#c98e63', '#f5d2b3', '#b87d52'];
  const skinMats = skinHexes.map((hex) =>
    trackMat(new THREE.MeshLambertMaterial({ color: new THREE.Color(hex) }))
  );
  const faceMats = skinHexes.map((hex) => {
    const tex = createRobloxFaceTexture(hex, 'NORMAL');
    localTexs.push(tex);
    return trackMat(new THREE.MeshLambertMaterial({ map: tex }));
  });

  const hairColors = [0x1c212b, 0x4b3322, 0x7c4a1e, 0x94a3b8, 0x2d241e];
  const hairMats = hairColors.map((hex) =>
    trackMat(new THREE.MeshLambertMaterial({ color: hex }))
  );

  const tieColors = [0xef4444, 0xf59e0b, 0x38bdf8, 0x10b981, 0xa78bfa];
  const tieMats = tieColors.map((hex) =>
    trackMat(new THREE.MeshLambertMaterial({ color: hex }))
  );

  const dummyPantsMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x1e2533 }));
  const dummyShirtMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xf1f5f9 }));
  const badgeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));
  const tabletMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  const handsetMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x0b1629 }));
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x09162d,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    })
  );

  const buildDummyRig = (
    id: number,
    role: DummyTraderRole,
    homeX: number,
    homeZ: number,
    homeYaw: number,
    waypoints?: Array<{ x: number; z: number }>
  ): DummyTraderRig => {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);
    root.scale.setScalar(AVATAR_WORLD_SCALE);

    // Lightweight baked contact shadow disc (zero dynamic shadow-map cost for crowd!)
    const shadowDisc = new THREE.Mesh(dummyShadowGeo, contactShadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.03;
    root.add(shadowDisc);

    const jacketMat = jacketMats[id % jacketMats.length];
    const skinMat = skinMats[id % skinMats.length];
    const faceMat = faceMats[id % faceMats.length];
    const hairMat = hairMats[id % hairMats.length];
    const tieMat = tieMats[id % tieMats.length];

    const heightScale = 0.96 + ((id * 7) % 5) * 0.02;
    bodyGroup.scale.set(0.96, heightScale, 0.96);

    const makeLeg = (xOff: number) => {
      const p = new THREE.Group();
      p.position.set(xOff, 0.78, 0);
      const leg = new THREE.Mesh(dummyLegGeo, dummyPantsMat);
      leg.position.y = -0.39;
      p.add(leg);
      return p;
    };
    const leftLegPivot = makeLeg(-0.18);
    const rightLegPivot = makeLeg(0.18);
    bodyGroup.add(leftLegPivot, rightLegPivot);

    const torso = new THREE.Mesh(geos.avatarTorso, jacketMat);
    torso.position.y = 1.19;
    bodyGroup.add(torso);

    const shirt = new THREE.Mesh(geos.avatarShirt, dummyShirtMat);
    shirt.position.set(0, 1.3, 0.22);
    bodyGroup.add(shirt);

    const tie = new THREE.Mesh(geos.avatarTieBlade, tieMat);
    tie.position.set(0, 1.24, 0.235);
    bodyGroup.add(tie);

    const idBadge = new THREE.Mesh(idBadgeGeo, badgeMat);
    idBadge.position.set(-0.2, 1.24, 0.235);
    bodyGroup.add(idBadge);

    const makeArm = (xOff: number) => {
      const p = new THREE.Group();
      p.position.set(xOff, 1.52, 0);
      const sleeve = new THREE.Mesh(geos.avatarSleeve, jacketMat);
      sleeve.position.y = -0.27;
      const hand = new THREE.Mesh(geos.avatarHand, skinMat);
      hand.position.y = -0.67;
      p.add(sleeve, hand);
      return p;
    };
    const leftArmPivot = makeArm(-0.54);
    const rightArmPivot = makeArm(0.54);
    bodyGroup.add(leftArmPivot, rightArmPivot);

    if (role === 'FLOOR_RUNNER') {
      const tablet = new THREE.Mesh(tabletGeo, tabletMat);
      tablet.position.set(0, -0.71, 0.14);
      leftArmPivot.add(tablet);
    } else if (role === 'PHONE_SPECIALIST') {
      const phone = new THREE.Mesh(handsetGeo, handsetMat);
      phone.position.set(0.05, -0.66, 0.12);
      rightArmPivot.add(phone);
    } else if (id % 2 === 0) {
      const phone = new THREE.Mesh(handsetGeo, handsetMat);
      phone.position.set(-0.04, -0.66, 0.1);
      leftArmPivot.add(phone);
    }

    const head = new THREE.Group();
    head.position.y = 1.62;
    // Single-material head box + front face plane (2 draw calls instead of 6!)
    const headMesh = new THREE.Mesh(geos.avatarHead, skinMat);
    headMesh.position.y = 0.34;
    const faceMesh = new THREE.Mesh(geos.avatarFacePlane, faceMat);
    faceMesh.position.set(0, 0.34, 0.283);
    const hairTop = new THREE.Mesh(geos.avatarHairTop, hairMat);
    hairTop.position.set(0, 0.64, -0.01);
    head.add(headMesh, faceMesh, hairTop);
    bodyGroup.add(head);

    root.position.set(homeX, 0, homeZ);
    root.rotation.y = homeYaw;
    group.add(root);

    return {
      id,
      role,
      root,
      bodyGroup,
      head,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      homeX,
      homeZ,
      homeYaw,
      currentX: homeX,
      currentZ: homeZ,
      currentYaw: homeYaw,
      waypoints,
      waypointIdx: 0,
      pauseTimer: (id % 3) * 0.9,
      phaseOffset: id * 1.13,
      speed: 4.2 + (id % 4) * 0.65,
      walkPhase: 0,
      walkBlend: 0,
      stuckTimer: 0,
    };
  };

  let nextId = 0;

  // Group A (6 Ring seats) is exclusively occupied by the 6 live ICT-DMS Ring Squad agents!
  // Group B: 6 Floor Runners patrolling 100% obstacle-free Wall Street boulevards inside the Circular Sky-Deck
  const makeCircularLoop = (radius: number, centerZ: number, startDeg: number, count: number, cw = true) =>
    Array.from({ length: count }, (_, idx) => {
      const deg = startDeg + (cw ? 1 : -1) * (idx / count) * 360;
      const rad = (deg * Math.PI) / 180;
      return {
        x: Number((Math.sin(rad) * radius).toFixed(2)),
        z: Number((centerZ + Math.cos(rad) * radius).toFixed(2)),
      };
    });

  const runnerLoops: Array<Array<{ x: number; z: number }>> = [
    // Inner circular promenade hugging outside the Ring Squad chairs (R=11.45m, completely clear of Ring R=10.1, Bull z=15.8, & Meja 7)
    makeCircularLoop(11.45, RING_CENTER_Z, 25, 16, true),
    makeCircularLoop(11.45, RING_CENTER_Z, 205, 16, false),
    // North Forecourt Horseshoe Promenade (curves smoothly around North side of Meja 7 & inside Bell/Kiosks without crossing center Ring)
    [
      { x: -11.5, z: -13.5 },
      { x: -8.6, z: -21.8 },
      { x: 0.0, z: -23.0 },
      { x: 8.6, z: -21.8 },
      { x: 11.5, z: -13.5 },
      { x: 8.6, z: -21.8 },
      { x: 0.0, z: -23.0 },
      { x: -8.6, z: -21.8 },
    ],
    // Outer Rear Grand Promenade curving cleanly behind Meja 1..6 arc (R ≈ 29.8m)
    [
      { x: -27.2, z: 11.8 },
      { x: -20.5, z: 23.2 },
      { x: -10.5, z: 28.4 },
      { x: 0.0, z: 29.8 },
      { x: 10.5, z: 28.4 },
      { x: 20.5, z: 23.2 },
      { x: 27.2, z: 11.8 },
      { x: 20.5, z: 23.2 },
      { x: 10.5, z: 28.4 },
      { x: 0.0, z: 29.8 },
      { x: -10.5, z: 28.4 },
      { x: -20.5, z: 23.2 },
    ],
    // West Boulevard Corridor (stays cleanly in the open lane between Ring, Boardroom, Bull Plaza, and Meja 1–2)
    [
      { x: -12.6, z: 2.5 },
      { x: -12.4, z: 9.2 },
      { x: -9.8, z: 14.5 },
      { x: -6.2, z: 16.2 },
      { x: -9.8, z: 14.5 },
      { x: -12.4, z: 9.2 },
    ],
    // East Boulevard Corridor (stays cleanly in the open lane between Ring, Lounge/Servers, Bull Plaza, and Meja 5–6)
    [
      { x: 12.6, z: 2.5 },
      { x: 12.4, z: 9.2 },
      { x: 9.8, z: 14.5 },
      { x: 6.2, z: 16.2 },
      { x: 9.8, z: 14.5 },
      { x: 12.4, z: 9.2 },
    ],
  ];

  runnerLoops.forEach((wps) => {
    const start = wps[0];
    traders.push(buildDummyRig(nextId++, 'FLOOR_RUNNER', start.x, start.z, 0, wps));
  });

  // Group C: 4 Phone & Curved-LCD Specialists positioned in completely clear alcoves
  const specialists: Array<{ x: number; z: number; yaw: number }> = [
    { x: -9.2, z: -25.2, yaw: Math.PI * 0.88 },
    { x: 9.2, z: -25.2, yaw: -Math.PI * 0.88 },
    { x: -8.8, z: 31.4, yaw: Math.PI * 0.92 },
    { x: 8.8, z: 31.4, yaw: -Math.PI * 0.92 },
  ];
  specialists.forEach((sp) => {
    traders.push(buildDummyRig(nextId++, 'PHONE_SPECIALIST', sp.x, sp.z, sp.yaw));
  });

  return {
    group,
    traders,
    dispose: () => {
      localTexs.forEach((t) => t.dispose());
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}

/**
 * 4. Reusable Zero-GC 3D Inter-Agent Communication Arc scaled for 2.5x Grand Trading Floor
 */
export function createInterAgentCommArc(): InterAgentCommArcRig {
  const group = new THREE.Group();
  const SEGMENTS = 28;
  const posArr = new Float32Array((SEGMENTS + 1) * 3);
  const lineGeo = new THREE.BufferGeometry();
  const positionsAttr = new THREE.BufferAttribute(posArr, 3);
  lineGeo.setAttribute('position', positionsAttr);

  const lineMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
  });
  const line = new THREE.Line(lineGeo, lineMat);
  line.frustumCulled = false;
  group.add(line);

  const orbGeo = new THREE.SphereGeometry(0.24, 10, 8);
  const orbMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.95,
  });
  const orbs: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const orb = new THREE.Mesh(orbGeo, orbMat);
    orb.visible = false;
    group.add(orb);
    orbs.push(orb);
  }
  group.visible = false;

  const setActive = (
    visible: boolean,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    colorHex: number,
    elapsed: number
  ) => {
    group.visible = visible;
    if (!visible) return;

    lineMat.color.setHex(colorHex);
    orbMat.color.setHex(colorHex);

    const dist = Math.hypot(x2 - x1, z2 - z1);
    const arcHeight = Math.min(11.5, 4.6 + dist * 0.18);
    const mx = (x1 + x2) * 0.5;
    const mz = (z1 + z2) * 0.5;
    const yStart = 3.1;
    const yEnd = 3.1;

    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      const inv = 1 - t;
      const px = inv * inv * x1 + 2 * inv * t * mx + t * t * x2;
      const py = inv * inv * yStart + 2 * inv * t * arcHeight + t * t * yEnd;
      const pz = inv * inv * z1 + 2 * inv * t * mz + t * t * z2;
      positionsAttr.setXYZ(i, px, py, pz);
    }
    positionsAttr.needsUpdate = true;

    for (let i = 0; i < orbs.length; i++) {
      const orb = orbs[i];
      orb.visible = true;
      const t = (elapsed * 0.85 + i / orbs.length) % 1;
      const inv = 1 - t;
      const px = inv * inv * x1 + 2 * inv * t * mx + t * t * x2;
      const py = inv * inv * yStart + 2 * inv * t * arcHeight + t * t * yEnd;
      const pz = inv * inv * z1 + 2 * inv * t * mz + t * t * z2;
      orb.position.set(px, py, pz);
      const s = 0.78 + Math.sin(t * Math.PI) * 0.55;
      orb.scale.setScalar(s);
    }
  };

  return {
    group,
    line,
    lineMat,
    positionsAttr,
    orbs,
    orbMat,
    setActive,
    dispose: () => {
      lineGeo.dispose();
      lineMat.dispose();
      orbGeo.dispose();
      orbMat.dispose();
    },
  };
}

/**
 * 5. ICT-DMS Ring Squad (6 Clickable Animated Specialist Agents seated around the Trading Ring)
 *    Replaces the 6 former Ring dummy traders with zero net increase in GPU draw calls.
 */
export function createRingSquadAvatars(pool: RobloxAssetPool): RingSquadPoolRig {
  const { geos, mats } = pool;
  const group = new THREE.Group();
  const agents: RingSquadAvatarRig[] = [];
  const hitMeshes: THREE.Mesh[] = [];

  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const localTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };

  const legGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.78, 0.35));
  const badgeGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.2, 0.03));
  const tabletGeo = trackGeo(new THREE.BoxGeometry(0.3, 0.04, 0.38));
  const wandGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.44, 0.11));
  const shadowGeo = trackGeo(new THREE.CircleGeometry(0.54, 14));
  const statusRingGeo = trackGeo(new THREE.RingGeometry(0.68, 0.88, 22));
  const hitBoxGeo = trackGeo(new THREE.BoxGeometry(1.35, 2.55, 1.35));

  const pantsMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x0f172a }));
  const shirtMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
  const badgeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  const tabletMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x0ea5e9 }));
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x09162d,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    })
  );

  // 6 Distinctive Wall Street ICT-DMS Squad Profiles (Agent 1..6)
  const specs: Array<{
    agentId: 1 | 2 | 3 | 4 | 5 | 6;
    jacketHex: number;
    tieHex: number;
    skinHex: string;
    hairHex: number;
  }> = [
    { agentId: 1, jacketHex: 0x065f46, tieHex: 0xfbbf24, skinHex: '#f4c7a1', hairHex: 0x1e293b }, // A1 DMS Bias Lead
    { agentId: 2, jacketHex: 0x1d4ed8, tieHex: 0x38bdf8, skinHex: '#e4b48a', hairHex: 0x3b2618 }, // A2 Sweep/MSS
    { agentId: 3, jacketHex: 0xb45309, tieHex: 0xfef08a, skinHex: '#f5d2b3', hairHex: 0x261d17 }, // A3 Order Block
    { agentId: 4, jacketHex: 0x0f766e, tieHex: 0x67e8f9, skinHex: '#c98e63', hairHex: 0x111827 }, // A4 FVG Sniper
    { agentId: 5, jacketHex: 0x4338ca, tieHex: 0xf59e0b, skinHex: '#ecc09a', hairHex: 0x5c3a21 }, // A5 OTE & Killzone
    { agentId: 6, jacketHex: 0x881337, tieHex: 0xf8fafc, skinHex: '#d8a074', hairHex: 0x475569 }, // A6 Risk & Auditor
  ];

  specs.forEach((spec, idx) => {
    const deg = RING_SQUAD_ANGLES_DEG[idx];
    const rad = (deg * Math.PI) / 180;
    const homeX = RING_CENTER_X + Math.sin(rad) * 8.85;
    const homeZ = RING_CENTER_Z + Math.cos(rad) * 8.85;
    const homeYaw = rad + Math.PI;

    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);
    root.scale.setScalar(AVATAR_WORLD_SCALE);

    const shadowDisc = new THREE.Mesh(shadowGeo, contactShadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.03;
    root.add(shadowDisc);

    const statusRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const statusRing = new THREE.Mesh(statusRingGeo, statusRingMat);
    statusRing.rotation.x = -Math.PI / 2;
    statusRing.position.y = 0.045;
    root.add(statusRing);

    const jacketMat = trackMat(new THREE.MeshLambertMaterial({ color: spec.jacketHex }));
    const tieMat = trackMat(new THREE.MeshLambertMaterial({ color: spec.tieHex }));
    const skinMat = trackMat(new THREE.MeshLambertMaterial({ color: new THREE.Color(spec.skinHex) }));
    const hairMat = trackMat(new THREE.MeshLambertMaterial({ color: spec.hairHex }));

    const faceTexNormal = createRobloxFaceTexture(spec.skinHex, 'NORMAL');
    const faceTexHappy = createRobloxFaceTexture(spec.skinHex, 'HAPPY');
    const faceTexAlert = createRobloxFaceTexture(spec.skinHex, 'PANIC');
    localTexs.push(faceTexNormal, faceTexHappy, faceTexAlert);

    const faceMatNormal = trackMat(new THREE.MeshLambertMaterial({ map: faceTexNormal }));
    const faceMatHappy = trackMat(new THREE.MeshLambertMaterial({ map: faceTexHappy }));
    const faceMatAlert = trackMat(new THREE.MeshLambertMaterial({ map: faceTexAlert }));

    const makeLeg = (xOff: number) => {
      const p = new THREE.Group();
      p.position.set(xOff, 0.78, 0);
      const leg = new THREE.Mesh(legGeo, pantsMat);
      leg.position.y = -0.39;
      p.add(leg);
      return p;
    };
    const leftLegPivot = makeLeg(-0.18);
    const rightLegPivot = makeLeg(0.18);
    bodyGroup.add(leftLegPivot, rightLegPivot);

    const torso = new THREE.Mesh(geos.avatarTorso, jacketMat);
    torso.position.y = 1.19;
    bodyGroup.add(torso);

    const shirt = new THREE.Mesh(geos.avatarShirt, shirtMat);
    shirt.position.set(0, 1.3, 0.22);
    bodyGroup.add(shirt);

    const tie = new THREE.Mesh(geos.avatarTieBlade, tieMat);
    tie.position.set(0, 1.24, 0.235);
    bodyGroup.add(tie);

    const badge = new THREE.Mesh(badgeGeo, badgeMat);
    badge.position.set(-0.22, 1.26, 0.238);
    bodyGroup.add(badge);

    const makeArm = (xOff: number) => {
      const p = new THREE.Group();
      p.position.set(xOff, 1.52, 0);
      const sleeve = new THREE.Mesh(geos.avatarSleeve, jacketMat);
      sleeve.position.y = -0.27;
      const hand = new THREE.Mesh(geos.avatarHand, skinMat);
      hand.position.y = -0.67;
      p.add(sleeve, hand);
      return p;
    };
    const leftArmPivot = makeArm(-0.54);
    const rightArmPivot = makeArm(0.54);
    bodyGroup.add(leftArmPivot, rightArmPivot);

    // Left hand holds M15 ICT analysis tablet; Right hand holds glowing signal baton (visible on setup/audit)
    const tablet = new THREE.Mesh(tabletGeo, tabletMat);
    tablet.position.set(0, -0.7, 0.14);
    leftArmPivot.add(tablet);

    const signalWandMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    const signalWand = new THREE.Mesh(wandGeo, signalWandMat);
    signalWand.position.set(0, -0.84, 0.12);
    signalWand.visible = false;
    rightArmPivot.add(signalWand);

    const head = new THREE.Group();
    head.position.y = 1.62;
    const headMesh = new THREE.Mesh(geos.avatarHead, skinMat);
    headMesh.position.y = 0.34;
    const faceMesh = new THREE.Mesh(geos.avatarFacePlane, faceMatNormal);
    faceMesh.position.set(0, 0.34, 0.283);
    const hairTop = new THREE.Mesh(geos.avatarHairTop, hairMat);
    hairTop.position.set(0, 0.64, -0.01);
    head.add(headMesh, faceMesh, hairTop);
    bodyGroup.add(head);

    const hitMesh = new THREE.Mesh(hitBoxGeo, mats.invisibleHit);
    hitMesh.position.y = 1.28;
    hitMesh.userData = { kind: 'RING_AGENT', ringAgentId: spec.agentId };
    root.add(hitMesh);
    hitMeshes.push(hitMesh);

    root.position.set(homeX, 0, homeZ);
    root.rotation.y = homeYaw;
    group.add(root);

    agents.push({
      agentId: spec.agentId,
      root,
      bodyGroup,
      head,
      faceMesh,
      faceMatNormal,
      faceMatHappy,
      faceMatAlert,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      signalWand,
      signalWandMat,
      statusRing,
      statusRingMat,
      hitMesh,
      homeX,
      homeZ,
      homeYaw,
      currentX: homeX,
      currentZ: homeZ,
      currentYaw: homeYaw,
      walkPhase: 0,
      walkBlend: 0,
      phaseOffset: spec.agentId * 1.07,
    });
  });

  return {
    group,
    agents,
    hitMeshes,
    dispose: () => {
      localTexs.forEach((t) => t.dispose());
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}

/**
 * 6. Iconic Wall Street Showcase Landmarks (Composite Multi-Part Procedural Models, Zero 404s):
 *    - Rotating Golden Charging Bull Sculpture & Marble Pedestal Plaza at (0, +15.8)
 *    - Dual North Wall Street Brass Market Kiosks with Rotating Holo Ticker Rings at (±14.0, -21.5)
 *    - Grand Southern Wall Street Brass Entrance Arch at (0, +33.2)
 */
export function createWallStreetShowcaseLandmarks(): WallStreetShowcaseRig {
  const group = new THREE.Group();
  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const localTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };

  // PBR Materials with rich roughness & metalness contrast
  const goldBullMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe7b643,
      roughness: 0.18,
      metalness: 0.94,
      clearcoat: 0.55,
      clearcoatRoughness: 0.16,
    })
  );
  const darkBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb88628,
      roughness: 0.28,
      metalness: 0.88,
    })
  );
  const marbleBaseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6edf6,
      roughness: 0.58,
      metalness: 0.08,
    })
  );
  const navyStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.navyDeep,
      roughness: 0.44,
      metalness: 0.28,
    })
  );
  const cyanHoloMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.95,
      roughness: 0.2,
      metalness: 0.3,
    })
  );
  const goldGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    })
  );

  // =========================================================================
  // A. WALL STREET CHARGING GOLD BULL PLAZA at (0, 0, +15.8)
  // =========================================================================
  const bullPlaza = new THREE.Group();
  bullPlaza.position.set(0, 0, 15.8);

  // Tiered Marble & Navy Octagonal Pedestal (bottom-center grounded at y = 0)
  const step1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.85, 3.05, 0.22, 16)), navyStoneMat);
  step1.position.y = 0.11;
  step1.receiveShadow = true;
  const step2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.35, 2.55, 0.36, 16)), marbleBaseMat);
  step2.position.y = 0.4;
  step2.receiveShadow = true;
  const plinthCore = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.92, 2.08, 0.72, 16)), navyStoneMat);
  plinthCore.position.y = 0.94;
  plinthCore.castShadow = true;
  plinthCore.receiveShadow = true;
  const plinthCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.05, 1.98, 0.16, 16)), darkBrassMat);
  plinthCap.position.y = 1.38;
  bullPlaza.add(step1, step2, plinthCore, plinthCap);

  // Rotating luminous golden floor halo ring
  const bullHaloRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.96, 0.055, 8, 32)),
    goldGlowMat
  );
  bullHaloRing.rotation.x = Math.PI / 2;
  bullHaloRing.position.y = 0.08;
  bullPlaza.add(bullHaloRing);

  // Revolving Brass Compass Ring inlaid at floor level
  const compassRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(3.15, 3.32, 32)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd9a841,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
  );
  compassRing.rotation.x = -Math.PI / 2;
  compassRing.position.y = 0.03;
  bullPlaza.add(compassRing);

  // Composite Sculpted Charging Bull on Rotating Turntable (12 articulated sculptural parts)
  const bullTurntable = new THREE.Group();
  bullTurntable.position.y = 1.46;

  const bullGroup = new THREE.Group();
  // Muscular ribcage / shoulders (primary silhouette)
  const chest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 1.05, 1.38)), goldBullMat);
  chest.position.set(0, 1.24, 0.38);
  chest.rotation.x = 0.14;
  chest.castShadow = true;
  // Muscular hump above shoulders
  const hump = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.64, 14, 10)), goldBullMat);
  hump.scale.set(0.92, 0.82, 1.15);
  hump.position.set(0, 1.68, 0.45);
  // Hindquarters & flank
  const rear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.96, 0.88, 1.18)), goldBullMat);
  rear.position.set(0, 1.16, -0.68);
  rear.rotation.x = -0.08;
  rear.castShadow = true;
  // Lowered aggressive charging neck & head
  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.56, 0.72, 10)), goldBullMat);
  neck.position.set(0, 1.24, 1.16);
  neck.rotation.x = Math.PI * 0.42;
  const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.62, 0.84)), goldBullMat);
  head.position.set(0, 1.02, 1.56);
  head.rotation.x = 0.36;
  head.rotation.y = 0.18;
  head.castShadow = true;
  const snout = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.44, 0.34, 0.36)), darkBrassMat);
  snout.position.set(0.06, 0.82, 1.98);
  snout.rotation.x = 0.32;

  // Curved Twin Golden Horns (left & right)
  const hornGeo = trackGeo(new THREE.TorusGeometry(0.38, 0.068, 8, 14, Math.PI * 0.85));
  const hornL = new THREE.Mesh(hornGeo, goldBullMat);
  hornL.position.set(-0.34, 1.32, 1.56);
  hornL.rotation.set(0.35, -0.4, 0.65);
  const hornR = new THREE.Mesh(hornGeo, goldBullMat);
  hornR.position.set(0.42, 1.32, 1.52);
  hornR.rotation.set(0.35, 0.4 + Math.PI, -0.65);

  // 4 Planted Charging Legs (front braced, back driving forward)
  const legGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.12, 0.96, 8));
  const legFL = new THREE.Mesh(legGeo, goldBullMat);
  legFL.position.set(-0.42, 0.48, 0.72);
  legFL.rotation.x = -0.22;
  const legFR = new THREE.Mesh(legGeo, goldBullMat);
  legFR.position.set(0.42, 0.46, 0.52);
  legFR.rotation.x = 0.25;
  const legBL = new THREE.Mesh(legGeo, goldBullMat);
  legBL.position.set(-0.36, 0.48, -0.96);
  legBL.rotation.x = 0.28;
  const legBR = new THREE.Mesh(legGeo, goldBullMat);
  legBR.position.set(0.36, 0.48, -0.74);
  legBR.rotation.x = -0.18;

  // Dynamic sweeping tail
  const tailCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 1.34, -1.24),
    new THREE.Vector3(0.28, 1.62, -1.68),
    new THREE.Vector3(0.48, 1.18, -1.78)
  );
  const tail = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(tailCurve, 10, 0.055, 6, false)), goldBullMat);

  bullGroup.add(chest, hump, rear, neck, head, snout, hornL, hornR, legFL, legFR, legBL, legBR, tail);
  bullTurntable.add(bullGroup);
  bullPlaza.add(bullTurntable);

  // Engraved Plaque Canvas Texture on front of plinth
  const plaqueCanvas = document.createElement('canvas');
  plaqueCanvas.width = 512;
  plaqueCanvas.height = 128;
  const pCtx = plaqueCanvas.getContext('2d');
  if (pCtx) {
    pCtx.fillStyle = '#0b1c38';
    pCtx.fillRect(0, 0, 512, 128);
    pCtx.strokeStyle = '#e7b643';
    pCtx.lineWidth = 6;
    pCtx.strokeRect(6, 6, 500, 116);
    pCtx.fillStyle = '#f8e08e';
    pCtx.font = 'bold 34px ui-monospace, monospace';
    pCtx.textAlign = 'center';
    pCtx.fillText('WALL STREET · XAUUSD', 256, 56);
    pCtx.fillStyle = '#38bdf8';
    pCtx.font = 'bold 24px ui-monospace, monospace';
    pCtx.fillText('CHARGING BULL PLAZA', 256, 98);
  }
  const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
  plaqueTex.colorSpace = THREE.SRGBColorSpace;
  localTexs.push(plaqueTex);
  const plaqueMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.75, 0.44)),
    trackMat(new THREE.MeshBasicMaterial({ map: plaqueTex }))
  );
  plaqueMesh.position.set(0, 0.94, 2.06);
  bullPlaza.add(plaqueMesh);
  group.add(bullPlaza);

  // =========================================================================
  // B. DUAL WALL STREET BRASS MARKET KIOSKS WITH ROTATING HOLO RINGS
  //    Placed cleanly in NW (-14.0, -21.5) and NE (+14.0, -21.5) forecourt
  // =========================================================================
  const kioskRings: THREE.Mesh[] = [];
  const kioskScreenCanvas = document.createElement('canvas');
  kioskScreenCanvas.width = 256;
  kioskScreenCanvas.height = 384;
  const kCtx = kioskScreenCanvas.getContext('2d');
  if (kCtx) {
    kCtx.fillStyle = '#071326';
    kCtx.fillRect(0, 0, 256, 384);
    kCtx.strokeStyle = '#38bdf8';
    kCtx.lineWidth = 4;
    kCtx.strokeRect(8, 8, 240, 368);
    kCtx.fillStyle = '#fbbf24';
    kCtx.font = 'bold 26px ui-monospace, monospace';
    kCtx.textAlign = 'center';
    kCtx.fillText('NYSE · XAU', 128, 52);
    kCtx.fillStyle = '#34d399';
    kCtx.font = 'bold 20px ui-monospace, monospace';
    kCtx.fillText('6-TF ADX SYNC', 128, 92);
    // Decorative stylized candlestick bars
    const heights = [36, 58, 42, 76, 64, 94, 82, 110];
    heights.forEach((h, i) => {
      kCtx.fillStyle = i % 3 === 1 ? '#f43f5e' : '#10b981';
      kCtx.fillRect(24 + i * 26, 260 - h, 16, h);
    });
    kCtx.fillStyle = '#94a3b8';
    kCtx.font = 'bold 16px ui-monospace, monospace';
    kCtx.fillText('OCO · ICT RING', 128, 326);
    kCtx.fillStyle = '#38bdf8';
    kCtx.fillText('LIVE FLOOR', 128, 354);
  }
  const kioskScreenTex = new THREE.CanvasTexture(kioskScreenCanvas);
  kioskScreenTex.colorSpace = THREE.SRGBColorSpace;
  localTexs.push(kioskScreenTex);
  const kioskScreenMat = trackMat(new THREE.MeshBasicMaterial({ map: kioskScreenTex }));

  const kioskBaseGeo = trackGeo(new THREE.CylinderGeometry(1.38, 1.56, 0.36, 12));
  const kioskColGeo = trackGeo(new THREE.CylinderGeometry(0.72, 0.82, 3.6, 12));
  const kioskCapGeo = trackGeo(new THREE.CylinderGeometry(1.18, 0.86, 0.42, 12));
  const kioskFinialGeo = trackGeo(new THREE.OctahedronGeometry(0.42, 0));
  const kioskHoloRingGeo = trackGeo(new THREE.TorusGeometry(1.32, 0.055, 8, 28));
  const kioskPanelGeo = trackGeo(new THREE.PlaneGeometry(1.12, 1.68));

  [
    { x: -14.0, z: -21.5, yaw: 0.45 },
    { x: 14.0, z: -21.5, yaw: -0.45 },
  ].forEach((kp) => {
    const kiosk = new THREE.Group();
    kiosk.position.set(kp.x, 0, kp.z);
    kiosk.rotation.y = kp.yaw;

    const kBase = new THREE.Mesh(kioskBaseGeo, marbleBaseMat);
    kBase.position.y = 0.18;
    kBase.receiveShadow = true;
    const kCol = new THREE.Mesh(kioskColGeo, navyStoneMat);
    kCol.position.y = 2.16;
    kCol.castShadow = true;
    const kCap = new THREE.Mesh(kioskCapGeo, darkBrassMat);
    kCap.position.y = 4.16;
    const kFinial = new THREE.Mesh(kioskFinialGeo, goldBullMat);
    kFinial.position.y = 4.95;

    // 2 Facing Data Screens (Front & Back)
    const scrF = new THREE.Mesh(kioskPanelGeo, kioskScreenMat);
    scrF.position.set(0, 2.35, 0.84);
    const scrB = new THREE.Mesh(kioskPanelGeo, kioskScreenMat);
    scrB.position.set(0, 2.35, -0.84);
    scrB.rotation.y = Math.PI;

    // Rotating tilted holographic market ring orbiting top of kiosk
    const holoRing = new THREE.Mesh(kioskHoloRingGeo, cyanHoloMat);
    holoRing.position.y = 4.88;
    holoRing.rotation.x = Math.PI * 0.42;
    kioskRings.push(holoRing);

    kiosk.add(kBase, kCol, kCap, kFinial, scrF, scrB, holoRing);
    group.add(kiosk);
  });

  // =========================================================================
  // C. GRAND SOUTHERN WALL STREET BRASS ENTRANCE ARCH at (0, 0, +33.2)
  // =========================================================================
  const archGroup = new THREE.Group();
  archGroup.position.set(0, 0, 33.2);

  const archColBaseGeo = trackGeo(new THREE.BoxGeometry(1.45, 0.55, 1.45));
  const archColShaftGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.54, 5.2, 12));
  const archColCapGeo = trackGeo(new THREE.BoxGeometry(1.38, 0.42, 1.38));

  [-5.2, 5.2].forEach((ax) => {
    const colBase = new THREE.Mesh(archColBaseGeo, marbleBaseMat);
    colBase.position.set(ax, 0.275, 0);
    const colShaft = new THREE.Mesh(archColShaftGeo, navyStoneMat);
    colShaft.position.set(ax, 3.15, 0);
    colShaft.castShadow = true;
    const colCap = new THREE.Mesh(archColCapGeo, darkBrassMat);
    colCap.position.set(ax, 5.92, 0);
    archGroup.add(colBase, colShaft, colCap);
  });

  const archBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.2, 0.92, 1.15)), navyStoneMat);
  archBeam.position.set(0, 6.56, 0);
  const archCrown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.6, 0.22, 1.32)), goldBullMat);
  archCrown.position.set(0, 7.12, 0);
  const archTrimBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.4, 0.14, 1.24)), darkBrassMat);
  archTrimBot.position.set(0, 6.06, 0);

  const archSignCanvas = document.createElement('canvas');
  archSignCanvas.width = 1024;
  archSignCanvas.height = 128;
  const aCtx = archSignCanvas.getContext('2d');
  if (aCtx) {
    aCtx.fillStyle = '#091832';
    aCtx.fillRect(0, 0, 1024, 128);
    aCtx.strokeStyle = '#e7b643';
    aCtx.lineWidth = 6;
    aCtx.strokeRect(6, 6, 1012, 116);
    aCtx.fillStyle = '#f8e08e';
    aCtx.font = 'bold 46px ui-monospace, monospace';
    aCtx.textAlign = 'center';
    aCtx.fillText('WALL STREET · XAUUSD QUANT EXCHANGE', 512, 80);
  }
  const archSignTex = new THREE.CanvasTexture(archSignCanvas);
  archSignTex.colorSpace = THREE.SRGBColorSpace;
  localTexs.push(archSignTex);
  const archSignMat = trackMat(new THREE.MeshBasicMaterial({ map: archSignTex }));

  const archSignIn = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(10.8, 0.78)), archSignMat);
  archSignIn.position.set(0, 6.56, -0.59);
  archSignIn.rotation.y = Math.PI;
  const archSignOut = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(10.8, 0.78)), archSignMat);
  archSignOut.position.set(0, 6.56, 0.59);

  archGroup.add(archBeam, archCrown, archTrimBot, archSignIn, archSignOut);
  group.add(archGroup);

  return {
    group,
    bullTurntable,
    bullHaloRing,
    kioskRings,
    compassRing,
    dispose: () => {
      localTexs.forEach((t) => t.dispose());
      localGeos.forEach((g) => g.dispose());
      localMats.forEach((m) => m.dispose());
    },
  };
}


