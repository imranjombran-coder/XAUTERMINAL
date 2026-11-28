import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DeskMeta, DeskNumber } from '../PixelOfficeRoom';
import {
  CURVED_LCD_RADIUS,
  FLOOR_RADIUS,
  SLATE_PALETTE,
  WallLcdMonitorId,
  createCurvedShellArcGeometry,
  createDeskMonitorTexture,
  createInwardCurvedArcGeometry,
  createRobloxFaceTexture,
  pctToWorldX,
  pctToWorldZ,
} from './officeLayout';

const AVATAR_WORLD_SCALE = 1.45;

function addCrispEdges(
  mesh: THREE.Mesh,
  lineMat: THREE.LineBasicMaterial,
  thresholdAngle = 24
): THREE.LineSegments {
  const edgeGeo = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
  const lines = new THREE.LineSegments(edgeGeo, lineMat);
  mesh.add(lines);
  return lines;
}

function mergePrepared(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) {
    throw new Error('Failed to merge office3d geometries');
  }
  return merged;
}

export interface RobloxAvatarRig {
  deskId: DeskNumber;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  head: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  beerMug: THREE.Group;
  rolePropLeft?: THREE.Object3D;
  rolePropRight?: THREE.Object3D;
  speakerRing: THREE.Mesh;
  hitMesh: THREE.Mesh;
  faceMatNormal: THREE.MeshStandardMaterial;
  faceMatPanic: THREE.MeshStandardMaterial;
  faceMatHappy: THREE.MeshStandardMaterial;
  headMesh: THREE.Mesh;
  faceMesh: THREE.Mesh;
  currentX: number;
  currentZ: number;
  currentYaw: number;
}

export interface DeskUnitRig {
  deskId: DeskNumber;
  group: THREE.Group;
  ledMesh: THREE.Mesh;
  ledMat: THREE.MeshStandardMaterial;
  sessionLedMat: THREE.MeshStandardMaterial;
  sessionHaloMat: THREE.MeshBasicMaterial;
  selectionRing: THREE.Mesh;
  hitMesh: THREE.Mesh;
}

export interface WallMonitorRig {
  group: THREE.Group;
  farLeftCanvas: HTMLCanvasElement;
  leftCanvas: HTMLCanvasElement;
  centerCanvas: HTMLCanvasElement;
  rightCanvas: HTMLCanvasElement;
  farRightCanvas: HTMLCanvasElement;
  farLeftTexture: THREE.CanvasTexture;
  leftTexture: THREE.CanvasTexture;
  centerTexture: THREE.CanvasTexture;
  rightTexture: THREE.CanvasTexture;
  farRightTexture: THREE.CanvasTexture;
  hitMeshes: Record<WallLcdMonitorId, THREE.Mesh>;
}

export interface BoardroomRig {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  holoRingOuter: THREE.Mesh;
  holoRingInner: THREE.Mesh;
  speakerBeam: THREE.Mesh;
  speakerBeamMat: THREE.MeshBasicMaterial;
  curbHighlightMat: THREE.MeshStandardMaterial;
}

/** Shared geometry, material & monitor texture pool per scene instance (massively lowers GPU memory & shader switches) */
export interface RobloxAssetPool {
  mats: {
    pot: THREE.MeshStandardMaterial;
    potRim: THREE.MeshStandardMaterial;
    soil: THREE.MeshStandardMaterial;
    leafLight: THREE.MeshStandardMaterial;
    leafDark: THREE.MeshStandardMaterial;
    chairFabric: THREE.MeshStandardMaterial;
    chairFrame: THREE.MeshStandardMaterial;
    chrome: THREE.MeshStandardMaterial;
    deskTop: THREE.MeshStandardMaterial;
    deskBody: THREE.MeshStandardMaterial;
    deskDrawer: THREE.MeshStandardMaterial;
    bezel: THREE.MeshStandardMaterial;
    curb: THREE.MeshStandardMaterial;
    glass: THREE.MeshStandardMaterial;
    woodTop: THREE.MeshStandardMaterial;
    woodBody: THREE.MeshStandardMaterial;
    pants: THREE.MeshStandardMaterial;
    shirt: THREE.MeshStandardMaterial;
    shoe: THREE.MeshStandardMaterial;
    mugGlass: THREE.MeshStandardMaterial;
    mugFoam: THREE.MeshStandardMaterial;
    invisibleHit: THREE.MeshBasicMaterial;
    navyLine: THREE.LineBasicMaterial;
    lightLine: THREE.LineBasicMaterial;
    monitorScreens: THREE.MeshStandardMaterial[];
  };
  geos: {
    plantPotMerged: THREE.BufferGeometry;
    plantStem: THREE.BoxGeometry;
    plantCrownMerged: THREE.BufferGeometry;
    chairFrameMerged: THREE.BufferGeometry;
    chairStem: THREE.CylinderGeometry;
    chairFabricMerged: THREE.BufferGeometry;
    deskCenterTop: THREE.BoxGeometry;
    deskWingTop: THREE.BoxGeometry;
    deskModesty: THREE.BoxGeometry;
    deskPedBox: THREE.BoxGeometry;
    deskDrawer: THREE.BoxGeometry;
    deskHandle: THREE.BoxGeometry;
    monStandBase: THREE.BoxGeometry;
    monStandNeck: THREE.BoxGeometry;
    monFrameWide: THREE.BoxGeometry;
    monFrameSide: THREE.BoxGeometry;
    monScreenWide: THREE.PlaneGeometry;
    monScreenSide: THREE.PlaneGeometry;
    kb: THREE.BoxGeometry;
    mouse: THREE.BoxGeometry;
    phone: THREE.BoxGeometry;
    ledBase: THREE.CylinderGeometry;
    ledSphere: THREE.SphereGeometry;
    sessionPodBase: THREE.CylinderGeometry;
    sessionPodOrb: THREE.SphereGeometry;
    sessionPodHalo: THREE.RingGeometry;
    avatarLeg: THREE.BoxGeometry;
    avatarShoe: THREE.BoxGeometry;
    avatarTorso: THREE.BoxGeometry;
    avatarShirt: THREE.BoxGeometry;
    avatarTieKnot: THREE.BoxGeometry;
    avatarTieBlade: THREE.BoxGeometry;
    avatarLapel: THREE.BoxGeometry;
    avatarSleeve: THREE.BoxGeometry;
    avatarCuff: THREE.BoxGeometry;
    avatarHand: THREE.BoxGeometry;
    avatarNeck: THREE.CylinderGeometry;
    avatarHead: THREE.BoxGeometry;
    avatarFacePlane: THREE.PlaneGeometry;
    avatarHairTop: THREE.BoxGeometry;
    avatarHairBack: THREE.BoxGeometry;
    avatarHit: THREE.CylinderGeometry;
  };
  dispose: () => void;
}

export function createRobloxAssetPool(): RobloxAssetPool {
  const monitorTextures = [
    createDeskMonitorTexture('#38bdf8', 0),
    createDeskMonitorTexture('#34d399', 1),
    createDeskMonitorTexture('#fbbf24', 2),
    createDeskMonitorTexture('#c084fc', 3),
  ];
  const monitorScreens = monitorTextures.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.55,
        roughness: 0.22,
      })
  );

  const mats = {
    pot: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.plantPot, roughness: 0.72, metalness: 0.05 }),
    potRim: new THREE.MeshStandardMaterial({ color: 0x80634d, roughness: 0.65, metalness: 0.05 }),
    soil: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.plantSoil, roughness: 0.95 }),
    leafLight: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.plantLeafLight, roughness: 0.58 }),
    leafDark: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.plantLeafDark, roughness: 0.68 }),
    chairFabric: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.chairFabric, roughness: 0.75, metalness: 0.08 }),
    chairFrame: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.chairFrame, roughness: 0.4, metalness: 0.45 }),
    chrome: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.metalChrome, roughness: 0.25, metalness: 0.8 }),
    deskTop: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.deskSurface, roughness: 0.45, metalness: 0.18 }),
    deskBody: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.deskBody, roughness: 0.58, metalness: 0.22 }),
    deskDrawer: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.deskDrawer, roughness: 0.45, metalness: 0.3 }),
    bezel: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.monitorBezel, roughness: 0.32, metalness: 0.55 }),
    curb: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.wallLowCurb, roughness: 0.55, metalness: 0.15 }),
    glass: new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.glassTint,
      transparent: true,
      opacity: 0.26,
      roughness: 0.1,
      metalness: 0.2,
      depthWrite: false,
    }),
    woodTop: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.execWood, roughness: 0.48, metalness: 0.08 }),
    woodBody: new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.execWoodDark, roughness: 0.62 }),
    pants: new THREE.MeshStandardMaterial({ color: 0x1e2533, roughness: 0.7, metalness: 0.05 }),
    shirt: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 }),
    shoe: new THREE.MeshStandardMaterial({ color: 0x141821, roughness: 0.3, metalness: 0.25 }),
    mugGlass: new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.1 }),
    mugFoam: new THREE.MeshStandardMaterial({ color: 0xfefce8, roughness: 0.85 }),
    invisibleHit: new THREE.MeshBasicMaterial({ visible: false }),
    navyLine: new THREE.LineBasicMaterial({ color: SLATE_PALETTE.lineNavy }),
    lightLine: new THREE.LineBasicMaterial({ color: SLATE_PALETTE.lineLight }),
    monitorScreens,
  };

  // Pre-merged static repeated geometries (cuts ~125 draw calls across 21 chairs & 10 plants!)
  const potA = new THREE.BoxGeometry(0.54, 0.52, 0.54);
  potA.translate(0, 0.26, 0);
  const potB = new THREE.BoxGeometry(0.62, 0.1, 0.62);
  potB.translate(0, 0.52, 0);
  const plantPotMerged = mergePrepared([potA, potB]);

  const crA = new THREE.BoxGeometry(0.68, 0.42, 0.68);
  crA.rotateY(0.25);
  crA.translate(0, 1.02, 0);
  const crB = new THREE.BoxGeometry(0.56, 0.36, 0.56);
  crB.rotateY(-0.35);
  crB.translate(0.05, 1.32, -0.04);
  const crC = new THREE.BoxGeometry(0.36, 0.26, 0.36);
  crC.rotateY(0.55);
  crC.translate(-0.04, 1.56, 0.04);
  const plantCrownMerged = mergePrepared([crA, crB, crC]);

  const cLegX = new THREE.BoxGeometry(0.68, 0.07, 0.1);
  cLegX.translate(0, 0.06, 0);
  const cLegZ = new THREE.BoxGeometry(0.1, 0.07, 0.68);
  cLegZ.translate(0, 0.06, 0);
  const cArmL = new THREE.BoxGeometry(0.08, 0.24, 0.44);
  cArmL.translate(-0.34, 0.68, -0.02);
  const cArmR = new THREE.BoxGeometry(0.08, 0.24, 0.44);
  cArmR.translate(0.34, 0.68, -0.02);
  const chairFrameMerged = mergePrepared([cLegX, cLegZ, cArmL, cArmR]);

  const cSeat = new THREE.BoxGeometry(0.64, 0.12, 0.62);
  cSeat.translate(0, 0.52, 0);
  const cBack = new THREE.BoxGeometry(0.6, 0.72, 0.12);
  cBack.translate(0, 0.9, -0.28);
  const chairFabricMerged = mergePrepared([cSeat, cBack]);

  const geos = {
    plantPotMerged,
    plantStem: new THREE.BoxGeometry(0.11, 0.5, 0.11),
    plantCrownMerged,
    chairFrameMerged,
    chairStem: new THREE.CylinderGeometry(0.055, 0.065, 0.44, 6),
    chairFabricMerged,
    deskCenterTop: new THREE.BoxGeometry(2.6, 0.1, 1.05),
    deskWingTop: new THREE.BoxGeometry(1.1, 0.1, 1.2),
    deskModesty: new THREE.BoxGeometry(2.7, 0.74, 0.14),
    deskPedBox: new THREE.BoxGeometry(0.76, 0.78, 0.88),
    deskDrawer: new THREE.BoxGeometry(0.64, 0.28, 0.05),
    deskHandle: new THREE.BoxGeometry(0.2, 0.04, 0.04),
    monStandBase: new THREE.BoxGeometry(0.28, 0.04, 0.22),
    monStandNeck: new THREE.BoxGeometry(0.08, 0.24, 0.07),
    monFrameWide: new THREE.BoxGeometry(0.94, 0.54, 0.06),
    monFrameSide: new THREE.BoxGeometry(0.82, 0.54, 0.06),
    monScreenWide: new THREE.PlaneGeometry(0.86, 0.46),
    monScreenSide: new THREE.PlaneGeometry(0.74, 0.46),
    kb: new THREE.BoxGeometry(0.74, 0.04, 0.24),
    mouse: new THREE.BoxGeometry(0.12, 0.035, 0.18),
    phone: new THREE.BoxGeometry(0.24, 0.08, 0.26),
    ledBase: new THREE.CylinderGeometry(0.11, 0.13, 0.08, 8),
    ledSphere: new THREE.SphereGeometry(0.11, 8, 6),
    sessionPodBase: new THREE.CylinderGeometry(0.115, 0.14, 0.055, 12),
    sessionPodOrb: new THREE.SphereGeometry(0.09, 12, 10),
    sessionPodHalo: new THREE.RingGeometry(0.095, 0.26, 16),
    avatarLeg: new THREE.BoxGeometry(0.32, 0.68, 0.34),
    avatarShoe: new THREE.BoxGeometry(0.33, 0.14, 0.4),
    avatarTorso: new THREE.BoxGeometry(0.76, 0.82, 0.42),
    avatarShirt: new THREE.BoxGeometry(0.24, 0.56, 0.04),
    avatarTieKnot: new THREE.BoxGeometry(0.11, 0.09, 0.06),
    avatarTieBlade: new THREE.BoxGeometry(0.085, 0.44, 0.05),
    avatarLapel: new THREE.BoxGeometry(0.12, 0.42, 0.05),
    avatarSleeve: new THREE.BoxGeometry(0.28, 0.62, 0.3),
    avatarCuff: new THREE.BoxGeometry(0.29, 0.07, 0.31),
    avatarHand: new THREE.BoxGeometry(0.25, 0.18, 0.25),
    avatarNeck: new THREE.CylinderGeometry(0.14, 0.15, 0.12, 6),
    avatarHead: new THREE.BoxGeometry(0.56, 0.56, 0.56),
    avatarFacePlane: new THREE.PlaneGeometry(0.52, 0.52),
    avatarHairTop: new THREE.BoxGeometry(0.61, 0.16, 0.61),
    avatarHairBack: new THREE.BoxGeometry(0.6, 0.38, 0.14),
    avatarHit: new THREE.CylinderGeometry(0.65, 0.65, 2.35, 6),
  };

  return {
    mats,
    geos,
    dispose: () => {
      monitorTextures.forEach((t) => t.dispose());
      Object.values(geos).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => {
        if (Array.isArray(m)) m.forEach((sm) => sm.dispose());
        else m.dispose();
      });
    },
  };
}

const SKIN_TONES: Record<DeskNumber, string> = {
  1: '#f4c7a1',
  2: '#eac096',
  3: '#d9a47c',
  4: '#f0c49d',
  5: '#c88f65',
  6: '#f6d0ae',
  7: '#e7ba92',
};

const HAIR_COLORS: Record<DeskNumber, number> = {
  1: 0x222938,
  2: 0x7c4a1e,
  3: 0x1b1f29,
  4: 0x4b3322,
  5: 0x181c24,
  6: 0xc99c52,
  7: 0x3b261c,
};

const SUIT_COLORS: Record<DeskNumber, number> = {
  1: 0x1d4ed8, // NYSE Floor Cobalt Jacket (#1 OCO Market Maker)
  2: 0xb45309, // Bull Gold-Amber Jacket (#2 BUY Execution)
  3: 0x6d28d9, // Institutional Violet Jacket (#3 SELL Short Desk)
  4: 0x047857, // Reversal Emerald Jacket (#4 FLIP Scout)
  5: 0x1e293b, // Head of Risk Charcoal Suit (#5 API & Risk)
  6: 0x0369a1, // News & Compliance Sky-Navy Jacket (#6 Jurnal)
  7: 0x991b1b, // Chief Strategist Crimson-Burgundy Jacket (#7 AI Indicator)
};

const TIE_COLORS: Record<DeskNumber, number> = {
  1: 0x38bdf8,
  2: 0xfbbf24,
  3: 0xc084fc,
  4: 0x34d399,
  5: 0x94a3b8,
  6: 0x7dd3fc,
  7: 0xf59e0b,
};

/** Composite Roblox-style Potted Plant using merged pool geometries (3 draw calls total) */
export function createRobloxPlant(pool: RobloxAssetPool, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const { geos, mats } = pool;

  const pot = new THREE.Mesh(geos.plantPotMerged, mats.pot);
  pot.receiveShadow = true;
  g.add(pot);

  const stem = new THREE.Mesh(geos.plantStem, mats.soil);
  stem.position.y = 0.78;
  g.add(stem);

  const crown = new THREE.Mesh(geos.plantCrownMerged, mats.leafLight);
  g.add(crown);

  g.scale.setScalar(scale);
  return g;
}

/** Composite Roblox-style Swivel Office Chair using merged pool geometries (3 draw calls total) */
export function createRobloxOfficeChair(pool: RobloxAssetPool, facingYaw = Math.PI): THREE.Group {
  const g = new THREE.Group();
  const { geos, mats } = pool;

  const frame = new THREE.Mesh(geos.chairFrameMerged, mats.chairFrame);
  g.add(frame);

  const stem = new THREE.Mesh(geos.chairStem, mats.chrome);
  stem.position.y = 0.28;
  g.add(stem);

  const fabric = new THREE.Mesh(geos.chairFabricMerged, mats.chairFabric);
  fabric.receiveShadow = true;
  g.add(fabric);

  g.rotation.y = facingYaw;
  return g;
}

/** Composite 3D Roblox Wall Street Avatar (Articulated Arms/Legs, Formal Suit, Tie, Hair, Face, Party Mug) */
export function createRobloxAvatar(pool: RobloxAssetPool, meta: DeskMeta): RobloxAvatarRig {
  const { geos, mats } = pool;
  const root = new THREE.Group();
  root.scale.setScalar(AVATAR_WORLD_SCALE);
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const skinHex = SKIN_TONES[meta.id];
  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skinHex),
    roughness: 0.48,
    metalness: 0.02,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: SUIT_COLORS[meta.id],
    roughness: 0.62,
    metalness: 0.08,
  });
  const tieMat = new THREE.MeshStandardMaterial({
    color: TIE_COLORS[meta.id],
    roughness: 0.38,
    metalness: 0.12,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: HAIR_COLORS[meta.id],
    roughness: 0.65,
  });

  // Legs (pivot at hip y = 0.78)
  const makeLeg = (xOffset: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 0.78, 0);
    const leg = new THREE.Mesh(geos.avatarLeg, mats.pants);
    leg.position.y = -0.34;
    pivot.add(leg);
    const shoe = new THREE.Mesh(geos.avatarShoe, mats.shoe);
    shoe.position.set(0, -0.71, 0.03);
    pivot.add(shoe);
    return pivot;
  };
  const leftLegPivot = makeLeg(-0.18);
  const rightLegPivot = makeLeg(0.18);
  bodyGroup.add(leftLegPivot, rightLegPivot);

  // Torso (Wall Street tailored suit jacket + shirt V + 3D necktie + lapels)
  const torso = new THREE.Mesh(geos.avatarTorso, suitMat);
  torso.position.y = 1.19;
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  const shirtFront = new THREE.Mesh(geos.avatarShirt, mats.shirt);
  shirtFront.position.set(0, 1.3, 0.205);
  bodyGroup.add(shirtFront);

  const tieKnot = new THREE.Mesh(geos.avatarTieKnot, tieMat);
  tieKnot.position.set(0, 1.5, 0.22);
  bodyGroup.add(tieKnot);
  const tieBlade = new THREE.Mesh(geos.avatarTieBlade, tieMat);
  tieBlade.position.set(0, 1.24, 0.22);
  bodyGroup.add(tieBlade);

  const lapelL = new THREE.Mesh(geos.avatarLapel, suitMat);
  lapelL.position.set(-0.14, 1.34, 0.215);
  lapelL.rotation.z = -0.14;
  bodyGroup.add(lapelL);
  const lapelR = new THREE.Mesh(geos.avatarLapel, suitMat);
  lapelR.position.set(0.14, 1.34, 0.215);
  lapelR.rotation.z = 0.14;
  bodyGroup.add(lapelR);

  const pocketSquare = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.05, 0.05),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(meta.accentHex),
      emissive: new THREE.Color(meta.accentHex),
      emissiveIntensity: 0.35,
      roughness: 0.35,
    })
  );
  pocketSquare.position.set(0.22, 1.38, 0.215);
  bodyGroup.add(pocketSquare);

  // Wall Street Broker ID Badge & Lanyard clipped on left chest
  const lanyard = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.24, 0.03), mats.chrome);
  lanyard.position.set(-0.21, 1.44, 0.222);
  const badgeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: new THREE.Color(meta.accentHex),
    emissiveIntensity: 0.25,
    roughness: 0.28,
  });
  const idBadge = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.19, 0.035), badgeMat);
  idBadge.position.set(-0.21, 1.24, 0.23);
  bodyGroup.add(lanyard, idBadge);

  // Contrasting NYSE exchange jacket collar piping strip
  const vestPiping = new THREE.Mesh(
    new THREE.BoxGeometry(0.79, 0.07, 0.44),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(meta.accentHex),
      roughness: 0.45,
      metalness: 0.18,
    })
  );
  vestPiping.position.set(0, 0.85, 0);
  bodyGroup.add(vestPiping);

  // Arms (pivot at shoulder y = 1.52)
  const makeArm = (xOffset: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 1.52, 0);
    const sleeve = new THREE.Mesh(geos.avatarSleeve, suitMat);
    sleeve.position.y = -0.27;
    pivot.add(sleeve);
    const cuff = new THREE.Mesh(geos.avatarCuff, mats.shirt);
    cuff.position.y = -0.58;
    pivot.add(cuff);
    const hand = new THREE.Mesh(geos.avatarHand, skinMat);
    hand.position.y = -0.7;
    pivot.add(hand);
    return pivot;
  };
  const leftArmPivot = makeArm(-0.54);
  const rightArmPivot = makeArm(0.54);
  bodyGroup.add(leftArmPivot, rightArmPivot);

  // Role-Specific Wall Street Props mounted cleanly to agent hands
  let rolePropLeft: THREE.Object3D | undefined;
  let rolePropRight: THREE.Object3D | undefined;

  const makeTabletProp = (screenHex: number) => {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.4), mats.bezel);
    const scr = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.045, 0.34),
      new THREE.MeshStandardMaterial({
        color: screenHex,
        emissive: screenHex,
        emissiveIntensity: 0.55,
        roughness: 0.2,
      })
    );
    scr.position.y = 0.005;
    g.add(frame, scr);
    return g;
  };

  const makeHandsetProp = () => {
    const g = new THREE.Group();
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.09), mats.bezel);
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.12), mats.chairFrame);
    ear.position.set(0, 0.14, 0.03);
    const mic = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.12), mats.chairFrame);
    mic.position.set(0, -0.14, 0.03);
    g.add(grip, ear, mic);
    return g;
  };

  if (meta.id === 1) {
    // #1 OCO Market Maker: Glowing Blue Order Tablet
    const tab = makeTabletProp(0x38bdf8);
    tab.position.set(0.02, -0.74, 0.15);
    leftArmPivot.add(tab);
    rolePropLeft = tab;
  } else if (meta.id === 2) {
    // #2 BUY Execution: Golden Signal Pen / Baton in right hand
    const pen = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.34, 8),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.75 })
    );
    pen.rotation.x = Math.PI / 2;
    pen.position.set(0, -0.72, 0.16);
    rightArmPivot.add(pen);
    rolePropRight = pen;
  } else if (meta.id === 3) {
    // #3 SELL Short Specialist: Wall Street Floor Telephone Handset in left hand
    const handset = makeHandsetProp();
    handset.position.set(-0.04, -0.72, 0.12);
    leftArmPivot.add(handset);
    rolePropLeft = handset;
  } else if (meta.id === 4) {
    // #4 FLIP Reversal Scout: Emerald Reversal Signal Tablet in right hand
    const tab = makeTabletProp(0x34d399);
    tab.position.set(0, -0.74, 0.16);
    rightArmPivot.add(tab);
    rolePropRight = tab;
  } else if (meta.id === 5) {
    // #5 API & RISK Head: Risk Clipboard in left hand
    const clip = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.42), mats.woodBody);
    const paper = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.35), mats.shirt);
    paper.position.y = 0.004;
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.05), mats.chrome);
    clasp.position.set(0, 0.015, -0.17);
    clip.add(board, paper, clasp);
    clip.position.set(0.02, -0.74, 0.15);
    leftArmPivot.add(clip);
    rolePropLeft = clip;
  } else if (meta.id === 6) {
    // #6 JURNAL & NEWS: Hotline Phone Handset (left) + Trade Ledger Pad (right)
    const handset = makeHandsetProp();
    handset.position.set(-0.04, -0.72, 0.12);
    leftArmPivot.add(handset);
    rolePropLeft = handset;
    const pad = makeTabletProp(0x7dd3fc);
    pad.position.set(0, -0.74, 0.14);
    rightArmPivot.add(pad);
    rolePropRight = pad;
  } else if (meta.id === 7) {
    // #7 AI INDICATOR Chief Floor Strategist: Cyan Command Tablet
    const tab = makeTabletProp(0x22d3ee);
    tab.position.set(0.02, -0.74, 0.16);
    leftArmPivot.add(tab);
    rolePropLeft = tab;
  }

  // Beer Mug prop attached to right hand (visible only during PARTY mood)
  const beerMug = new THREE.Group();
  const mugGlass = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.26, 0.2), mats.mugGlass);
  const mugFoam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.22), mats.mugFoam);
  mugFoam.position.y = 0.15;
  beerMug.add(mugGlass, mugFoam);
  beerMug.position.set(0, -0.76, 0.16);
  beerMug.visible = false;
  rightArmPivot.add(beerMug);

  // Head group (classic Roblox rounded-block head + procedural face on +Z face)
  const head = new THREE.Group();
  head.position.y = 1.62;
  bodyGroup.add(head);

  const neck = new THREE.Mesh(geos.avatarNeck, skinMat);
  neck.position.y = 0.04;
  head.add(neck);

  const faceTexNormal = createRobloxFaceTexture(skinHex, 'NORMAL');
  const faceTexPanic = createRobloxFaceTexture(skinHex, 'PANIC');
  const faceTexHappy = createRobloxFaceTexture(skinHex, 'HAPPY');

  const faceMatNormal = new THREE.MeshStandardMaterial({ map: faceTexNormal, roughness: 0.45 });
  const faceMatPanic = new THREE.MeshStandardMaterial({ map: faceTexPanic, roughness: 0.45 });
  const faceMatHappy = new THREE.MeshStandardMaterial({ map: faceTexHappy, roughness: 0.45 });

  // Single-material head box + lightweight front face plane (2 draw calls instead of 6!)
  const headMesh = new THREE.Mesh(geos.avatarHead, skinMat);
  headMesh.position.y = 0.34;
  head.add(headMesh);

  const faceMesh = new THREE.Mesh(geos.avatarFacePlane, faceMatNormal);
  faceMesh.position.set(0, 0.34, 0.283);
  head.add(faceMesh);

  const hairTop = new THREE.Mesh(geos.avatarHairTop, hairMat);
  hairTop.position.set(0, 0.64, -0.01);
  head.add(hairTop);

  const hairBack = new THREE.Mesh(geos.avatarHairBack, hairMat);
  hairBack.position.set(0, 0.45, -0.26);
  head.add(hairBack);

  const hairBangs = new THREE.Mesh(
    new THREE.BoxGeometry(meta.id % 2 === 0 ? 0.42 : 0.56, 0.11, 0.12),
    hairMat
  );
  hairBangs.position.set(meta.id % 2 === 0 ? 0.09 : 0, 0.56, 0.27);
  head.add(hairBangs);

  // Wall Street Trader Headset for #2 BUY and #5 API & RISK
  if (meta.id === 2 || meta.id === 5) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.07), mats.bezel);
    band.position.set(0, 0.68, 0.02);
    const earCup = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.16), mats.bezel);
    earCup.position.set(0.31, 0.36, 0.02);
    const micBoom = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.26), mats.chrome);
    micBoom.position.set(0.24, 0.25, 0.18);
    head.add(band, earCup, micBoom);
  }

  // Director glasses / visor accent for Meja 7 AI Indicator
  if (meta.id === 7) {
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.55,
      roughness: 0.15,
      metalness: 0.8,
    });
    const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.06), visorMat);
    glasses.position.set(0, 0.38, 0.29);
    head.add(glasses);
  }

  // Speaker floor ring (visible when speaking in Ruang Rapat or active Inter-Agent Comm)
  const speakerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.58, 0.76, 20),
    new THREE.MeshBasicMaterial({
      color: meta.id === 7 ? 0x34d399 : 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
  );
  speakerRing.rotation.x = -Math.PI / 2;
  speakerRing.position.y = 0.03;
  speakerRing.visible = false;
  root.add(speakerRing);

  // Invisible click proxy cylinder for reliable Raycasting
  const hitMesh = new THREE.Mesh(geos.avatarHit, mats.invisibleHit);
  hitMesh.position.y = 1.18;
  hitMesh.userData = { kind: 'DESK', deskId: meta.id };
  root.add(hitMesh);

  return {
    deskId: meta.id,
    root,
    bodyGroup,
    head,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    beerMug,
    rolePropLeft,
    rolePropRight,
    speakerRing,
    hitMesh,
    faceMatNormal,
    faceMatPanic,
    faceMatHappy,
    headMesh,
    faceMesh,
    currentX: 0,
    currentZ: 0,
    currentYaw: Math.PI,
  };
}

/** Composite 3D Wall Street Satellite Trading Station (Meja 1..6) scaled for the 80m x 60m Floating Deck */
export function createCurvedTradingDesk(
  pool: RobloxAssetPool,
  meta: DeskMeta,
  homePctX: number,
  homePctY: number,
  plantOnLeft: boolean,
  rotationY = 0
): DeskUnitRig {
  const { geos, mats } = pool;
  const group = new THREE.Group();
  const wx = pctToWorldX(homePctX);
  const wz = pctToWorldZ(homePctY);
  // Pivot around chair center so rotating the satellite bay keeps the agent aligned on their chair!
  group.position.set(wx, 0, wz);
  group.rotation.y = rotationY;

  const deskZOff = -1.65;
  const deskScale = 1.42;

  const deskSub = new THREE.Group();
  deskSub.position.set(0, 0, deskZOff);
  deskSub.scale.set(deskScale, deskScale, deskScale);
  group.add(deskSub);

  const centerTop = new THREE.Mesh(geos.deskCenterTop, mats.deskTop);
  centerTop.position.set(0, 0.84, 0);
  centerTop.castShadow = true;
  centerTop.receiveShadow = true;
  addCrispEdges(centerTop, mats.navyLine);
  deskSub.add(centerTop);

  const leftWingTop = new THREE.Mesh(geos.deskWingTop, mats.deskTop);
  leftWingTop.position.set(-1.42, 0.84, 0.34);
  leftWingTop.rotation.y = 0.3;
  leftWingTop.receiveShadow = true;
  deskSub.add(leftWingTop);

  const rightWingTop = new THREE.Mesh(geos.deskWingTop, mats.deskTop);
  rightWingTop.position.set(1.42, 0.84, 0.34);
  rightWingTop.rotation.y = -0.3;
  rightWingTop.receiveShadow = true;
  deskSub.add(rightWingTop);

  const frontModesty = new THREE.Mesh(geos.deskModesty, mats.deskBody);
  frontModesty.position.set(0, 0.42, -0.44);
  frontModesty.receiveShadow = true;
  deskSub.add(frontModesty);

  const makePedestal = (x: number, rotY: number) => {
    const ped = new THREE.Group();
    ped.position.set(x, 0, 0.44);
    ped.rotation.y = rotY;
    const box = new THREE.Mesh(geos.deskPedBox, mats.deskBody);
    box.position.y = 0.39;
    box.receiveShadow = true;
    ped.add(box);
    for (let d = 0; d < 2; d++) {
      const drw = new THREE.Mesh(geos.deskDrawer, mats.deskDrawer);
      drw.position.set(0, 0.22 + d * 0.34, 0.44);
      ped.add(drw);
      const handle = new THREE.Mesh(geos.deskHandle, mats.chrome);
      handle.position.set(0, 0.22 + d * 0.34, 0.475);
      ped.add(handle);
    }
    return ped;
  };
  deskSub.add(makePedestal(-1.48, 0.3), makePedestal(1.48, -0.3));

  const accentStrip = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.07, 0.07),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(meta.accentHex),
      emissive: new THREE.Color(meta.accentHex),
      emissiveIntensity: 0.65,
      roughness: 0.28,
    })
  );
  accentStrip.position.set(0, 0.84, -0.53);
  deskSub.add(accentStrip);

  const monitorConfigs = [
    { x: -1.16, z: -0.02, rotY: 0.42, wide: false },
    { x: 0.0, z: -0.25, rotY: 0, wide: true },
    { x: 1.16, z: -0.02, rotY: -0.42, wide: false },
  ];
  monitorConfigs.forEach((cfg, idx) => {
    const monGroup = new THREE.Group();
    monGroup.position.set(cfg.x, 0.89, cfg.z);
    monGroup.rotation.y = cfg.rotY;

    const standBase = new THREE.Mesh(geos.monStandBase, mats.chrome);
    standBase.position.y = 0.02;
    monGroup.add(standBase);
    const standNeck = new THREE.Mesh(geos.monStandNeck, mats.chrome);
    standNeck.position.set(0, 0.14, -0.04);
    monGroup.add(standNeck);

    const frame = new THREE.Mesh(cfg.wide ? geos.monFrameWide : geos.monFrameSide, mats.bezel);
    frame.position.set(0, 0.44, 0);
    monGroup.add(frame);

    const screenMat = mats.monitorScreens[(meta.id + idx) % mats.monitorScreens.length];
    const screen = new THREE.Mesh(cfg.wide ? geos.monScreenWide : geos.monScreenSide, screenMat);
    screen.position.set(0, 0.44, 0.035);
    monGroup.add(screen);

    deskSub.add(monGroup);
  });

  const kb = new THREE.Mesh(geos.kb, mats.bezel);
  kb.position.set(-0.08, 0.91, 0.24);
  deskSub.add(kb);
  const mouse = new THREE.Mesh(geos.mouse, mats.bezel);
  mouse.position.set(0.42, 0.91, 0.24);
  deskSub.add(mouse);
  const phone = new THREE.Mesh(geos.phone, mats.bezel);
  phone.position.set(-1.12, 0.93, 0.48);
  phone.rotation.y = 0.35;
  deskSub.add(phone);

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 0.95,
    roughness: 0.2,
  });
  const ledBase = new THREE.Mesh(geos.ledBase, mats.chrome);
  ledBase.position.set(0, 0.93, -0.38);
  deskSub.add(ledBase);
  const ledMesh = new THREE.Mesh(geos.ledSphere, ledMat);
  ledMesh.position.set(0, 1.06, -0.38);
  deskSub.add(ledMesh);

  // Small Dedicated Session Status Indicator Pod (Navy Neon = Active Session, Deep Crimson = Session Lock)
  const sessionLedMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.neonNavyBright,
    emissive: SLATE_PALETTE.neonNavyEmissive,
    emissiveIntensity: 2.0,
    roughness: 0.16,
    metalness: 0.12,
  });
  const sessionHaloMat = new THREE.MeshBasicMaterial({
    color: SLATE_PALETTE.neonNavyCore,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const sessionPodBase = new THREE.Mesh(geos.sessionPodBase, mats.bezel);
  sessionPodBase.position.set(0.92, 0.915, 0.14);
  const sessionPodOrb = new THREE.Mesh(geos.sessionPodOrb, sessionLedMat);
  sessionPodOrb.position.set(0.92, 1.005, 0.14);
  const sessionPodHalo = new THREE.Mesh(geos.sessionPodHalo, sessionHaloMat);
  sessionPodHalo.rotation.x = -Math.PI / 2;
  sessionPodHalo.position.set(0.92, 0.905, 0.14);
  deskSub.add(sessionPodBase, sessionPodOrb, sessionPodHalo);

  const chair = createRobloxOfficeChair(pool, Math.PI);
  chair.scale.setScalar(AVATAR_WORLD_SCALE);
  chair.position.set(0, 0, 0);
  group.add(chair);

  // Decorative corner plant on outer flank
  const plant = createRobloxPlant(pool, 1.25);
  plant.position.set(plantOnLeft ? -3.3 : 3.3, 0, -0.85);
  group.add(plant);

  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(2.85, 3.18, 28),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    })
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.set(0, 0.05, -0.7);
  group.add(selectionRing);

  const hitMesh = new THREE.Mesh(new THREE.BoxGeometry(5.8, 3.2, 4.0), mats.invisibleHit);
  hitMesh.position.set(0, 1.6, -0.85);
  hitMesh.userData = { kind: 'DESK', deskId: meta.id };
  group.add(hitMesh);

  return {
    deskId: meta.id,
    group,
    ledMesh,
    ledMat,
    sessionLedMat,
    sessionHaloMat,
    selectionRing,
    hitMesh,
  };
}

/** Grand Curved ½-Circle (180°) Front LCD Video Wall wrapping the northern arc of the Circular Trading Floor */
export function createWallMonitorUnit(pool: RobloxAssetPool, anisotropy: number): WallMonitorRig {
  const { mats } = pool;
  const group = new THREE.Group();

  const wallMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.wallBack,
    roughness: 0.56,
    metalness: 0.2,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.lightGrey,
    roughness: 0.4,
    metalness: 0.25,
  });
  const darkColMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.navyDeep,
    roughness: 0.44,
    metalness: 0.34,
  });

  // 1. Sweeping 174° Half-Circle Institutional Navy Architectural Wall Shell (R = 34.8..36.0m, H = 14.0m)
  const shellRIn = CURVED_LCD_RADIUS + 0.65;
  const shellROut = CURVED_LCD_RADIUS + 1.85;
  const curvedWall = new THREE.Mesh(
    createCurvedShellArcGeometry(shellRIn, shellROut, 14.0, -87, 87, 56, 0),
    wallMat
  );
  curvedWall.castShadow = true;
  curvedWall.receiveShadow = true;
  group.add(curvedWall);

  // Curved Light-Grey Cornice Cap & Baseboard framing the ½-Circle LCD Wall
  const topCap = new THREE.Mesh(
    createCurvedShellArcGeometry(shellRIn - 0.35, shellROut + 0.25, 0.55, -88, 88, 56, 14.0),
    trimMat
  );
  group.add(topCap);

  const baseBoard = new THREE.Mesh(
    createCurvedShellArcGeometry(shellRIn - 0.32, shellROut + 0.15, 0.72, -88, 88, 56, 0),
    trimMat
  );
  group.add(baseBoard);

  // 2. Curved Bezel Backing Band spanning the 5 LCD Monitor Bays (-84° to +84°, Y = 1.6..9.4m)
  const bezelArc = new THREE.Mesh(
    createCurvedShellArcGeometry(
      CURVED_LCD_RADIUS + 0.08,
      shellRIn + 0.05,
      7.8,
      -84,
      84,
      54,
      1.6
    ),
    mats.bezel
  );
  group.add(bezelArc);

  // 6 Radial Architectural Columns dividing & framing the curved ½-circle LCD bays
  const colGeo = new THREE.BoxGeometry(1.35, 14.1, 1.55);
  const colCapGeo = new THREE.BoxGeometry(1.7, 0.52, 1.85);
  const colBaseGeo = new THREE.BoxGeometry(1.65, 0.65, 1.8);
  const colAnglesDeg = [-87, -51, -21, 21, 51, 87];
  const colR = shellRIn - 0.08;
  colAnglesDeg.forEach((deg) => {
    const rad = (deg * Math.PI) / 180;
    const cx = Math.sin(rad) * colR;
    const cz = -Math.cos(rad) * colR;
    const colGroup = new THREE.Group();
    colGroup.position.set(cx, 0, cz);
    colGroup.rotation.y = -rad;

    const col = new THREE.Mesh(colGeo, darkColMat);
    col.position.y = 7.05;
    addCrispEdges(col, mats.lightLine);
    const cap = new THREE.Mesh(colCapGeo, trimMat);
    cap.position.y = 14.0;
    const base = new THREE.Mesh(colBaseGeo, trimMat);
    base.position.y = 0.33;
    colGroup.add(col, cap, base);
    group.add(colGroup);
  });

  // Glowing Cyan Under-Screen Curved LED Arc Ribbon
  const ledStripMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.95,
    roughness: 0.2,
  });
  const ledArc = new THREE.Mesh(
    createCurvedShellArcGeometry(
      CURVED_LCD_RADIUS - 0.08,
      CURVED_LCD_RADIUS + 0.16,
      0.22,
      -85,
      85,
      54,
      1.22
    ),
    ledStripMat
  );
  group.add(ledArc);

  // 3. Five Clickable Live Curved LCD Bays wrapping the 180° Front Amphitheater Wall
  // Far-Left: COMMAND (Engine/Kill/CCTV), Mid-Left: DESKS (Meja OCO 1-7 & 6-TF), Center: CHART, Mid-Right: PNL, Far-Right: NEWS
  const makeCurvedLiveBay = (
    cw: number,
    ch: number,
    startDeg: number,
    endDeg: number,
    segs: number,
    tab: WallLcdMonitorId
  ) => {
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;

    const mat = new THREE.MeshStandardMaterial({
      map: texture,
      emissiveMap: texture,
      emissive: 0xffffff,
      emissiveIntensity: 0.82,
      roughness: 0.2,
      metalness: 0.05,
    });
    const screenGeo = createInwardCurvedArcGeometry(
      CURVED_LCD_RADIUS - 0.05,
      7.05,
      startDeg,
      endDeg,
      segs,
      5.5
    );
    const screen = new THREE.Mesh(screenGeo, mat);
    screen.userData = { kind: 'MONITOR', tab };
    group.add(screen);
    return { canvas, texture, hitMesh: screen };
  };

  const farLeftBay = makeCurvedLiveBay(440, 440, -83.5, -53.2, 22, 'COMMAND');
  const leftBay = makeCurvedLiveBay(420, 440, -48.5, -23.0, 20, 'DESKS');
  const centerBay = makeCurvedLiveBay(840, 440, -19.2, 19.2, 28, 'CHART');
  const rightBay = makeCurvedLiveBay(460, 440, 23.0, 48.5, 20, 'PNL');
  const farRightBay = makeCurvedLiveBay(440, 440, 53.2, 83.5, 22, 'NEWS');

  // Potted architectural greenery flanking the curved columns
  [-21, 21].forEach((deg) => {
    const rad = (deg * Math.PI) / 180;
    const plant = createRobloxPlant(pool, 1.75);
    plant.position.set(Math.sin(rad) * 31.8, 0, -Math.cos(rad) * 31.8);
    group.add(plant);
  });

  return {
    group,
    farLeftCanvas: farLeftBay.canvas,
    leftCanvas: leftBay.canvas,
    centerCanvas: centerBay.canvas,
    rightCanvas: rightBay.canvas,
    farRightCanvas: farRightBay.canvas,
    farLeftTexture: farLeftBay.texture,
    leftTexture: leftBay.texture,
    centerTexture: centerBay.texture,
    rightTexture: rightBay.texture,
    farRightTexture: farRightBay.texture,
    hitMeshes: {
      COMMAND: farLeftBay.hitMesh,
      DESKS: leftBay.hitMesh,
      CHART: centerBay.hitMesh,
      PNL: rightBay.hitMesh,
      NEWS: farRightBay.hitMesh,
    },
  };
}

/** West-Quadrant Compact Ruang Rapat (Boardroom 30s) nested neatly inside the Circular Trading Floor */
export function createBoardroomZone(
  pool: RobloxAssetPool,
  meetingCoords: Record<DeskNumber, { x: number; y: number; seatFacing: 1 | -1 }>
): BoardroomRig {
  const { mats } = pool;
  const group = new THREE.Group();

  const centerX = pctToWorldX(23.1); // -21.52
  const centerZ = pctToWorldZ(37.5); // -7.50

  // Matte obsidian architectural conference pad grounded cleanly inside West Quadrant + navy neon rim
  const rug = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.35, 0.06, 32),
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.floorBoardroom, roughness: 0.85, metalness: 0.08 })
  );
  rug.position.set(centerX, 0.03, centerZ);
  rug.receiveShadow = true;
  group.add(rug);

  const boardroomNeonRim = new THREE.Mesh(
    new THREE.TorusGeometry(7.28, 0.055, 8, 48),
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.neonNavyCore,
      emissive: SLATE_PALETTE.neonNavyEmissive,
      emissiveIntensity: 1.75,
      roughness: 0.2,
    })
  );
  boardroomNeonRim.rotation.x = Math.PI / 2;
  boardroomNeonRim.position.set(centerX, 0.068, centerZ);
  group.add(boardroomNeonRim);

  const curbHighlightMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.wallLowCurb,
    roughness: 0.48,
    metalness: 0.24,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });

  // Low glass acoustic screen facing inward toward the Trading Ring (cleanly separates Boardroom without blocking sightlines)
  const divX = centerX + 5.8;
  const curbRight = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.65, 9.6), curbHighlightMat);
  curbRight.position.set(divX, 0.325, centerZ);
  addCrispEdges(curbRight, mats.lightLine);
  const glassRight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.85, 9.2), mats.glass);
  glassRight.position.set(divX, 1.58, centerZ);
  const railRight = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 9.6), mats.deskTop);
  railRight.position.set(divX, 2.55, centerZ);
  addCrispEdges(railRight, mats.navyLine);
  group.add(curbRight, glassRight, railRight);

  // Compact Wall-Mounted Strategy Display at North side of Boardroom
  const credenza = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 1.25, 1.2),
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.lightGrey, roughness: 0.42, metalness: 0.16 })
  );
  credenza.position.set(centerX, 0.625, centerZ - 5.9);
  credenza.castShadow = true;
  credenza.receiveShadow = true;
  addCrispEdges(credenza, mats.navyLine);
  group.add(credenza);

  const tvFrame = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.65, 0.22), mats.bezel);
  tvFrame.position.set(centerX, 2.95, centerZ - 6.1);
  tvFrame.castShadow = true;
  addCrispEdges(tvFrame, mats.lightLine);
  group.add(tvFrame);

  const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.3), mats.monitorScreens[0]);
  tvScreen.position.set(centerX, 2.95, centerZ - 5.97);
  group.add(tvScreen);

  const plant = createRobloxPlant(pool, 1.45);
  plant.position.set(centerX - 4.8, 0, centerZ - 4.4);
  group.add(plant);

  // Conference Table centered cleanly in the West Boardroom
  const tableX = centerX;
  const tableZ = centerZ + 0.5;
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.2, 8.2), mats.deskTop);
  tableTop.position.set(tableX, 1.38, tableZ);
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  addCrispEdges(tableTop, mats.navyLine);
  group.add(tableTop);

  const tablePedGeo = new THREE.BoxGeometry(1.8, 1.28, 1.3);
  const tablePed1 = new THREE.Mesh(tablePedGeo, mats.deskBody);
  tablePed1.position.set(tableX, 0.64, tableZ - 2.3);
  addCrispEdges(tablePed1, mats.lightLine);
  const tablePed2 = new THREE.Mesh(tablePedGeo, mats.deskBody);
  tablePed2.position.set(tableX, 0.64, tableZ + 2.3);
  addCrispEdges(tablePed2, mats.lightLine);
  group.add(tablePed1, tablePed2);

  const hub = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 1.3), mats.bezel);
  hub.position.set(tableX, 1.54, tableZ);
  addCrispEdges(hub, mats.lightLine);
  group.add(hub);

  ([1, 2, 3, 4, 5, 6, 7] as DeskNumber[]).forEach((id) => {
    const mc = meetingCoords[id];
    const yaw = id === 7 ? 0 : mc.seatFacing === 1 ? Math.PI / 2 : -Math.PI / 2;
    const chair = createRobloxOfficeChair(pool, yaw);
    chair.scale.setScalar(AVATAR_WORLD_SCALE);
    chair.position.set(pctToWorldX(mc.x), 0, pctToWorldZ(mc.y));
    group.add(chair);
  });

  const holoRingOuter = new THREE.Mesh(
    new THREE.RingGeometry(1.55, 1.88, 28),
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
  );
  holoRingOuter.rotation.x = -Math.PI / 2;
  holoRingOuter.position.set(tableX, 1.6, tableZ);
  holoRingOuter.visible = false;
  group.add(holoRingOuter);

  const holoRingInner = new THREE.Mesh(
    new THREE.RingGeometry(0.8, 1.02, 24),
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
  );
  holoRingInner.rotation.x = -Math.PI / 2;
  holoRingInner.position.set(tableX, 1.64, tableZ);
  holoRingInner.visible = false;
  group.add(holoRingInner);

  const speakerBeamMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.88,
  });
  const speakerBeam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 1), speakerBeamMat);
  speakerBeam.position.set(tableX, 1.78, tableZ);
  speakerBeam.visible = false;
  group.add(speakerBeam);

  const hitMesh = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.2, 3.4, 20), mats.invisibleHit);
  hitMesh.position.set(centerX, 1.7, centerZ);
  hitMesh.userData = { kind: 'MEETING' };
  group.add(hitMesh);

  return {
    group,
    hitMesh,
    holoRingOuter,
    holoRingInner,
    speakerBeam,
    speakerBeamMat,
    curbHighlightMat,
  };
}

/** Front Circular AI Indicator Command Station (Meja 7) facing the Curved ½-Circle LCD Wall */
export function createExecutiveOfficeZone(
  pool: RobloxAssetPool,
  meta: DeskMeta,
  homePctX: number,
  homePctY: number
): DeskUnitRig {
  const { geos, mats } = pool;
  const group = new THREE.Group();
  const wx = pctToWorldX(homePctX); // 0
  const wz = pctToWorldZ(homePctY); // -15.6

  // Elevated Circular Command Dais grounding Meja 7 prominently at the Front Command Position
  const daisBase = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 5.95, 0.14, 36),
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.navyDeep, roughness: 0.42, metalness: 0.35 })
  );
  daisBase.position.set(wx, 0.07, wz - 0.85);
  daisBase.receiveShadow = true;
  group.add(daisBase);

  const daisTop = new THREE.Mesh(
    new THREE.CylinderGeometry(5.2, 5.2, 0.08, 36),
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.floorExecutive, roughness: 0.82, metalness: 0.1 })
  );
  daisTop.position.set(wx, 0.16, wz - 0.85);
  daisTop.receiveShadow = true;
  group.add(daisTop);

  // Glowing electric navy-blue command neon ring encircling the AI Indicator dais
  const commandAccentRing = new THREE.Mesh(
    new THREE.TorusGeometry(5.55, 0.085, 8, 48),
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.neonNavyBright,
      emissive: SLATE_PALETTE.neonNavyEmissive,
      emissiveIntensity: 1.9,
      roughness: 0.18,
    })
  );
  commandAccentRing.rotation.x = Math.PI / 2;
  commandAccentRing.position.set(wx, 0.15, wz - 0.85);
  group.add(commandAccentRing);

  // Curved Executive Command Console positioned directly ahead of the AI Chief (facing -Z toward the 180° Curved LCD)
  const deskZ = wz - 2.1;
  const mainDeskTop = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.22, 1.85), mats.deskTop);
  mainDeskTop.position.set(wx, 1.44, deskZ);
  mainDeskTop.castShadow = true;
  mainDeskTop.receiveShadow = true;
  addCrispEdges(mainDeskTop, mats.navyLine);
  group.add(mainDeskTop);

  const leftWing = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.22, 1.55), mats.deskTop);
  leftWing.position.set(wx - 3.35, 1.44, deskZ + 0.65);
  leftWing.rotation.y = 0.42;
  leftWing.receiveShadow = true;
  addCrispEdges(leftWing, mats.navyLine);
  const rightWing = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.22, 1.55), mats.deskTop);
  rightWing.position.set(wx + 3.35, 1.44, deskZ + 0.65);
  rightWing.rotation.y = -0.42;
  rightWing.receiveShadow = true;
  addCrispEdges(rightWing, mats.navyLine);
  group.add(leftWing, rightWing);

  const deskBase = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.24, 1.5), mats.woodBody);
  deskBase.position.set(wx, 0.74, deskZ);
  addCrispEdges(deskBase, mats.lightLine);
  const wingBaseL = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.24, 1.25), mats.woodBody);
  wingBaseL.position.set(wx - 3.3, 0.74, deskZ + 0.65);
  wingBaseL.rotation.y = 0.42;
  const wingBaseR = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.24, 1.25), mats.woodBody);
  wingBaseR.position.set(wx + 3.3, 0.74, deskZ + 0.65);
  wingBaseR.rotation.y = -0.42;
  group.add(deskBase, wingBaseL, wingBaseR);

  // Triple Wide AI Command Monitors angled toward the AI Chief
  [
    { ox: -2.15, oz: 0.25, rotY: 0.36 },
    { ox: 0.0, oz: -0.22, rotY: 0 },
    { ox: 2.15, oz: 0.25, rotY: -0.36 },
  ].forEach((cfg, idx) => {
    const mon = new THREE.Group();
    mon.position.set(wx + cfg.ox, 1.56, deskZ + cfg.oz);
    mon.rotation.y = cfg.rotY;
    mon.scale.setScalar(1.52);
    const frame = new THREE.Mesh(geos.monFrameWide, mats.bezel);
    frame.position.y = 0.42;
    mon.add(frame);
    const scr = new THREE.Mesh(
      geos.monScreenWide,
      mats.monitorScreens[(idx + 1) % mats.monitorScreens.length]
    );
    scr.position.set(0, 0.42, 0.035);
    mon.add(scr);
    group.add(mon);
  });

  // Executive Swivel Chair facing the Curved ½-Circle Front LCD (yaw = Math.PI)
  const chair = createRobloxOfficeChair(pool, Math.PI);
  chair.scale.setScalar(AVATAR_WORLD_SCALE);
  chair.position.set(wx, 0.16, wz);
  group.add(chair);

  // Flanking potted plants framing the Front AI Command Station
  const plantL = createRobloxPlant(pool, 1.35);
  plantL.position.set(wx - 5.1, 0, wz - 2.3);
  const plantR = createRobloxPlant(pool, 1.35);
  plantR.position.set(wx + 5.1, 0, wz - 2.3);
  group.add(plantL, plantR);

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.05,
    roughness: 0.2,
  });
  const ledMesh = new THREE.Mesh(geos.ledSphere, ledMat);
  ledMesh.scale.setScalar(1.65);
  ledMesh.position.set(wx, 1.92, deskZ - 0.65);
  group.add(ledMesh);

  // Small Dedicated Session Status Indicator Pod on Executive Command Console (Desk #7)
  const sessionLedMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.neonNavyBright,
    emissive: SLATE_PALETTE.neonNavyEmissive,
    emissiveIntensity: 2.0,
    roughness: 0.16,
    metalness: 0.12,
  });
  const sessionHaloMat = new THREE.MeshBasicMaterial({
    color: SLATE_PALETTE.neonNavyCore,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const execSessionPod = new THREE.Group();
  execSessionPod.position.set(wx + 1.95, 1.56, deskZ + 0.44);
  execSessionPod.scale.setScalar(1.55);
  const execPodBase = new THREE.Mesh(geos.sessionPodBase, mats.bezel);
  execPodBase.position.y = 0.028;
  const execPodOrb = new THREE.Mesh(geos.sessionPodOrb, sessionLedMat);
  execPodOrb.position.y = 0.118;
  const execPodHalo = new THREE.Mesh(geos.sessionPodHalo, sessionHaloMat);
  execPodHalo.rotation.x = -Math.PI / 2;
  execPodHalo.position.y = 0.014;
  execSessionPod.add(execPodBase, execPodOrb, execPodHalo);
  group.add(execSessionPod);

  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(5.7, 6.2, 36),
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    })
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.set(wx, 0.06, wz - 0.85);
  group.add(selectionRing);

  const hitMesh = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 5.8, 3.6, 20), mats.invisibleHit);
  hitMesh.position.set(wx, 1.8, wz - 0.85);
  hitMesh.userData = { kind: 'DESK', deskId: meta.id };
  group.add(hitMesh);

  return {
    deskId: meta.id,
    group,
    ledMesh,
    ledMat,
    sessionLedMat,
    sessionHaloMat,
    selectionRing,
    hitMesh,
  };
}

/** East-Quadrant Cooldown/Ngopi Lounge & Institutional Server Bay nested cleanly inside the Circular Trading Floor */
export function createRightWingZones(pool: RobloxAssetPool): THREE.Group {
  const { mats } = pool;
  const group = new THREE.Group();

  const centerX = pctToWorldX(76.9); // +21.52
  const centerZ = pctToWorldZ(34.2); // -9.48

  // 1. Matte Obsidian Circular Cooldown & Espresso Lounge Zone + Navy Neon Rim
  const pantryFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(6.8, 6.95, 0.06, 32),
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.floorPantry, roughness: 0.85, metalness: 0.08 })
  );
  pantryFloor.position.set(centerX, 0.03, centerZ);
  pantryFloor.receiveShadow = true;
  group.add(pantryFloor);

  const pantryNeonRim = new THREE.Mesh(
    new THREE.TorusGeometry(6.88, 0.055, 8, 48),
    new THREE.MeshStandardMaterial({
      color: SLATE_PALETTE.neonNavyCore,
      emissive: SLATE_PALETTE.neonNavyEmissive,
      emissiveIntensity: 1.75,
      roughness: 0.2,
    })
  );
  pantryNeonRim.rotation.x = Math.PI / 2;
  pantryNeonRim.position.set(centerX, 0.068, centerZ);
  group.add(pantryNeonRim);

  // Subtle glass screen separating East Lounge from inner Trading Ring promenade
  const divX = centerX - 5.5;
  const pantryCurb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.65, 8.4), mats.curb);
  pantryCurb.position.set(divX, 0.325, centerZ);
  addCrispEdges(pantryCurb, mats.lightLine);
  const pantryGlass = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.85, 8.0), mats.glass);
  pantryGlass.position.set(divX, 1.58, centerZ);
  const pantryRail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 8.4), mats.deskTop);
  pantryRail.position.set(divX, 2.55, centerZ);
  addCrispEdges(pantryRail, mats.navyLine);
  group.add(pantryCurb, pantryGlass, pantryRail);

  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1.35, 1.65), mats.deskBody);
  counterBase.position.set(centerX, 0.675, centerZ - 4.2);
  counterBase.castShadow = true;
  counterBase.receiveShadow = true;
  addCrispEdges(counterBase, mats.lightLine);
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(6.65, 0.16, 1.85), mats.deskTop);
  counterTop.position.set(centerX, 1.43, centerZ - 4.2);
  addCrispEdges(counterTop, mats.navyLine);
  group.add(counterBase, counterTop);

  const espresso = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.28, 1.1), mats.chairFrame);
  espresso.position.set(centerX - 1.8, 2.15, centerZ - 4.2);
  const coffee = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.95, 0.8), mats.deskBody);
  coffee.position.set(centerX + 0.1, 1.98, centerZ - 4.2);
  const bowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.38, 0.32, 8),
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45 })
  );
  bowl.position.set(centerX + 1.9, 1.66, centerZ - 4.2);
  group.add(espresso, coffee, bowl);

  const loungeTop = new THREE.Mesh(
    new THREE.CylinderGeometry(2.15, 2.15, 0.18, 24),
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.loungeWood, roughness: 0.48 })
  );
  loungeTop.position.set(centerX, 1.36, centerZ + 1.2);
  loungeTop.receiveShadow = true;
  const loungePed = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 1.28, 14), mats.deskBody);
  loungePed.position.set(centerX, 0.64, centerZ + 1.2);
  const loungeMiniPlant = createRobloxPlant(pool, 0.8);
  loungeMiniPlant.position.set(centerX, 1.46, centerZ + 1.2);
  group.add(loungeTop, loungePed, loungeMiniPlant);

  const loungeSeats = [
    { x: 76.9, y: 29.8, yaw: 0 },
    { x: 73.2, y: 36.2, yaw: Math.PI / 2 },
    { x: 80.6, y: 36.2, yaw: -Math.PI / 2 },
    { x: 76.9, y: 42.2, yaw: Math.PI },
  ];
  loungeSeats.forEach((s) => {
    const ch = createRobloxOfficeChair(pool, s.yaw);
    ch.scale.setScalar(AVATAR_WORLD_SCALE);
    ch.position.set(pctToWorldX(s.x), 0, pctToWorldZ(s.y));
    group.add(ch);
  });

  // 2. Institutional Server Racks curved neatly along the East outer arc (R ≈ 28.5m, well inside R = 34m)
  const serverMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.serverBody,
    roughness: 0.42,
    metalness: 0.48,
  });
  const serverBodyGeo = new THREE.BoxGeometry(1.9, 3.9, 2.0);
  const cyanLedParts: THREE.BufferGeometry[] = [];
  const greenLedParts: THREE.BufferGeometry[] = [];
  for (let u = 0; u < 6; u++) {
    const bar = new THREE.BoxGeometry(1.12, 0.09, 0.08);
    bar.translate(0, 0.68 + u * 0.54, 1.03);
    if (u % 2 === 0) cyanLedParts.push(bar);
    else greenLedParts.push(bar);
  }
  const serverLedCyanGeo = mergePrepared(cyanLedParts);
  const serverLedGreenGeo = mergePrepared(greenLedParts);
  const serverLedCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const serverLedGreen = new THREE.MeshBasicMaterial({ color: 0x34d399 });

  const rackSpecs = [
    { x: 26.8, z: -2.2, yaw: -Math.PI * 0.46 },
    { x: 27.6, z: 0.6, yaw: -Math.PI * 0.52 },
    { x: 26.9, z: 3.4, yaw: -Math.PI * 0.58 },
  ];
  rackSpecs.forEach((rs) => {
    const rack = new THREE.Group();
    rack.position.set(rs.x, 0, rs.z);
    rack.rotation.y = rs.yaw;
    const body = new THREE.Mesh(serverBodyGeo, serverMat);
    body.position.y = 1.95;
    body.receiveShadow = true;
    addCrispEdges(body, mats.lightLine);
    rack.add(body);
    rack.add(new THREE.Mesh(serverLedCyanGeo, serverLedCyan));
    rack.add(new THREE.Mesh(serverLedGreenGeo, serverLedGreen));
    group.add(rack);
  });

  const pantryPlant = createRobloxPlant(pool, 1.55);
  pantryPlant.position.set(centerX + 4.8, 0, centerZ - 4.0);
  group.add(pantryPlant);

  return group;
}

/** Curved Southern Circular Glass Balustrade, Radial Pillars, Brass Stanchions & Cantilevered Sky-Balcony Entrance */
export function createReceptionAndEntranceZone(pool: RobloxAssetPool): THREE.Group {
  const { mats } = pool;
  const group = new THREE.Group();

  const railR = FLOOR_RADIUS - 0.85; // 37.15m

  // 1. Sleek NYSE Brass Entrance Stanchions framing the southern arrival promenade
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a841,
    roughness: 0.22,
    metalness: 0.9,
  });
  const stBase = new THREE.CylinderGeometry(0.3, 0.36, 0.1, 8);
  stBase.translate(0, 0.05, 0);
  const stPost = new THREE.CylinderGeometry(0.06, 0.06, 1.42, 8);
  stPost.translate(0, 0.76, 0);
  const stKnob = new THREE.SphereGeometry(0.1, 8, 6);
  stKnob.translate(0, 1.52, 0);
  const stanchionMergedGeo = mergePrepared([stBase, stPost, stKnob]);
  [-7.2, -3.6, 3.6, 7.2].forEach((sx) => {
    const stanchion = new THREE.Mesh(stanchionMergedGeo, brassMat);
    stanchion.position.set(sx, 0, 32.8);
    group.add(stanchion);
  });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x0f2445, roughness: 0.65 });
  const ropeGeo = new THREE.CylinderGeometry(0.045, 0.045, 3.5, 6);
  [-5.4, 5.4].forEach((rx) => {
    const rope = new THREE.Mesh(ropeGeo, ropeMat);
    rope.rotation.z = Math.PI / 2;
    rope.position.set(rx, 1.25, 32.8);
    group.add(rope);
  });

  // 2. Curved Southern Glass Balustrade wrapping the rear half-circle (West +92° -> South +180° -> East +268°)
  const pillarMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.pillarStone,
    roughness: 0.52,
    metalness: 0.14,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.pillarCap,
    roughness: 0.42,
    metalness: 0.28,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: SLATE_PALETTE.navyDeep,
    roughness: 0.48,
    metalness: 0.26,
  });

  // Helper: angles measured from +Z (South = 0°, West = -90°, East = +90°)
  // Note createCurvedShellArcGeometry uses 0° = -Z, so South arc = [92°, 168°] & [192°, 268°]
  const arcSpans: Array<[number, number]> = [
    [92, 169],
    [191, 268],
  ];
  arcSpans.forEach(([aStart, aEnd]) => {
    const curb = new THREE.Mesh(
      createCurvedShellArcGeometry(railR - 0.35, railR + 0.35, 0.62, aStart, aEnd, 24, 0),
      curbMat
    );
    const glass = new THREE.Mesh(
      createCurvedShellArcGeometry(railR - 0.08, railR + 0.08, 1.65, aStart, aEnd, 24, 0.62),
      mats.glass
    );
    const rail = new THREE.Mesh(
      createCurvedShellArcGeometry(railR - 0.18, railR + 0.18, 0.16, aStart, aEnd, 24, 2.27),
      pillarMat
    );
    group.add(curb, glass, rail);
  });

  // Radial Architectural Stone Pillars along the southern curved perimeter
  const pillarGeo = new THREE.BoxGeometry(1.75, 2.95, 1.75);
  const capGeo = new THREE.BoxGeometry(2.05, 0.3, 2.05);
  const pillarAnglesFromNorth = [92, 118, 144, 169, 191, 216, 242, 268];
  pillarAnglesFromNorth.forEach((deg) => {
    const rad = (deg * Math.PI) / 180;
    const px = Math.sin(rad) * railR;
    const pz = -Math.cos(rad) * railR;
    const pGroup = new THREE.Group();
    pGroup.position.set(px, 0, pz);
    pGroup.rotation.y = -rad;

    const p = new THREE.Mesh(pillarGeo, pillarMat);
    p.position.y = 1.475;
    p.receiveShadow = true;
    addCrispEdges(p, mats.navyLine);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = 3.08;
    pGroup.add(p, cap);
    group.add(pGroup);
  });

  // Southern Glass Portal Doors at the Circular Apex (Z = +railR)
  const doorBase = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.16, 1.0), curbMat);
  doorBase.position.set(0, 0.08, railR);
  group.add(doorBase);

  const doorGeo = new THREE.BoxGeometry(4.4, 2.6, 0.18);
  const doorL = new THREE.Mesh(doorGeo, mats.glass);
  doorL.position.set(-2.4, 1.44, railR);
  const doorR = new THREE.Mesh(doorGeo, mats.glass);
  doorR.position.set(2.4, 1.44, railR);
  const handleGeo = new THREE.BoxGeometry(0.16, 0.85, 0.32);
  const hL = new THREE.Mesh(handleGeo, mats.chrome);
  hL.position.set(-0.55, 1.5, railR);
  const hR = new THREE.Mesh(handleGeo, mats.chrome);
  hR.position.set(0.55, 1.5, railR);
  group.add(doorL, doorR, hL, hR);

  // Curved Floating Cantilevered Sky-Balcony Terrace extending from the southern entrance (Matte Black)
  const porch = new THREE.Mesh(
    createCurvedShellArcGeometry(FLOOR_RADIUS - 0.5, FLOOR_RADIUS + 5.6, 0.55, 160, 200, 18, -0.5),
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.floorPorch, roughness: 0.84, metalness: 0.08 })
  );
  porch.receiveShadow = true;
  group.add(porch);

  const porchUnderside = new THREE.Mesh(
    createCurvedShellArcGeometry(FLOOR_RADIUS - 0.5, FLOOR_RADIUS + 5.0, 0.85, 161, 199, 18, -1.35),
    curbMat
  );
  group.add(porchUnderside);

  const balconyGlassF = new THREE.Mesh(
    createCurvedShellArcGeometry(FLOOR_RADIUS + 5.38, FLOOR_RADIUS + 5.54, 1.35, 160.5, 199.5, 18, 0.05),
    mats.glass
  );
  const balconyRailF = new THREE.Mesh(
    createCurvedShellArcGeometry(FLOOR_RADIUS + 5.3, FLOOR_RADIUS + 5.62, 0.14, 160.5, 199.5, 18, 1.4),
    pillarMat
  );
  group.add(balconyGlassF, balconyRailF);

  const welcomeMat = new THREE.Mesh(
    new THREE.BoxGeometry(8.0, 0.08, 3.2),
    new THREE.MeshStandardMaterial({ color: SLATE_PALETTE.navyDeep, roughness: 0.85 })
  );
  welcomeMat.position.set(0, 0.09, FLOOR_RADIUS + 2.4);
  group.add(welcomeMat);

  const porchPlantL = createRobloxPlant(pool, 1.75);
  porchPlantL.position.set(-9.6, 0.05, FLOOR_RADIUS + 1.8);
  const porchPlantR = createRobloxPlant(pool, 1.75);
  porchPlantR.position.set(9.6, 0.05, FLOOR_RADIUS + 1.8);
  group.add(porchPlantL, porchPlantR);

  return group;
}
