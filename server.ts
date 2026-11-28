import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import {
  FF_AUTO_REFRESH_TTL_MS,
  getLiveMeja6NewsIntelSnapshot,
  resolveActiveNewsOcoSteering,
  syncForexFactoryAndAnalyze,
  type LiveXauMarketContextForNews,
} from './src/server/forexFactoryNews.ts';
import {
  getLiveMeja6PsychIntelSnapshot,
  shouldAutoSyncExternalPsychLevels,
  syncExternalPsychLevelsIntel,
  type LiveXauContextForPsychIntel,
} from './src/server/externalPsychLevels.ts';
import {
  evaluateAndRunRingSquad,
  getLatestRingSquadSnapshot,
  isRingSquadBrokerDeal,
  isRingSquadBrokerPosition,
  setRingSquadEnabled,
} from './src/server/ictDmsRingSquad.ts';
import type {
  ActiveMacroMicroBiasAlignment,
  ActiveMacroMicroBiasSnapshot,
  AiAuditorDualTeamApprovalSnapshot,
  AiAuditorTeamApprovalStatus,
  AiAuditorTeamEntryDecision,
  AuditorAntiDeadlockSnapshot,
  IctDmsRingSquadSnapshot,
  RingSquadAntiDeadlockGuardSnapshot,
} from './src/types/terminal.ts';
import {
  convertBrokerAmountToIdr as convertSessionDealAmountToIdr,
  evaluateTeamSessionTarget,
  getDualSessionTargetSnapshot,
  manualUnlockTeamSession,
  reconcileSessionFromExnessLogs,
  recordTeamClosedTradePnlIdr,
  recordTeamStayAwakeTick,
  restoreDualSessionTargetSnapshot,
  STAY_AWAKE_STATUS_LABEL,
  syncSessionTargetRollover,
  updateTeamSessionTargetConfig,
} from './src/server/sessionTargetGuard.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '2mb' }));

interface OhlcBar {
  open: number;
  high: number;
  low: number;
  close: number;
  timeSec?: number;
}

// Fast caches to keep polling lightweight
let cachedFxRate: { expiresAt: number; usdIdr: number } = {
  expiresAt: 0,
  usdIdr: 15850,
};

type DmsBias = 'BULLISH' | 'BEARISH' | 'CHOPPY';
type TradingSessionKey = 'Asia' | 'London' | 'NewYork';
type OcoOrderMode = 'STOP' | 'LIMIT';
type AllSessionOrderModes = Record<TradingSessionKey, OcoOrderMode>;
type AdxOperator = 'GTE' | 'LTE';
type AllSessionAdxOperators = Record<TradingSessionKey, AdxOperator>;
type BiasMandate = 'AUTO_6TF' | 'BULLISH_ONLY' | 'BEARISH_ONLY' | 'HOLD';
type AllSessionBiasMandates = Record<TradingSessionKey, BiasMandate>;
type EffectiveDirectionalBias = 'BULLISH' | 'BEARISH' | 'HOLD';
type PriorityLeg = 'STOP' | 'LIMIT' | 'BALANCED';
type AuditorModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

type TopDownTimeframeKey = 'H4' | 'H1' | 'M30' | 'M15' | 'M5' | 'M1';
type MomentumPhase = 'EXPANSION' | 'PULLBACK' | 'TRANSITION' | 'CHOPPY';
type FlipAllowedDirection = 'BOTH' | 'BUY_ONLY' | 'SELL_ONLY' | 'NONE';

interface TimeframeIndicatorSnapshot {
  tf: TopDownTimeframeKey;
  layer: 'MACRO' | 'MID' | 'MICRO';
  adx: number;
  adxPrev: number;
  adxSlope: number;
  plusDi: number;
  minusDi: number;
  diDiff: number;
  dmsBias: DmsBias;
  adxTarget: number;
  diffTarget: number;
  adxPassed: boolean;
  diffPassed: boolean;
  tfPassed: boolean;
  weight: number;
  earnedScore: number;
  sourceLabel?: string;
}

interface TopDownMomentumSummary {
  timeframes: TimeframeIndicatorSnapshot[];
  totalScore: number;
  minScoreRequired: number;
  macroScore: number;
  midScore: number;
  microScore: number;
  macroGatePassed: boolean;
  microGatePassed: boolean;
  consensusBias: DmsBias;
  alignedCount: number;
  bullishCount: number;
  bearishCount: number;
  momentumPhase: MomentumPhase;
  phaseLabelId: string;
  flipAllowedDirection: FlipAllowedDirection;
  flipGuardReason: string;
  adxBlended6Tf: number;
  diDiffWeighted6Tf: number;
  biasMandate: BiasMandate;
  effectiveBias: EffectiveDirectionalBias;
  biasAlignmentStatus: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  priorityLeg: PriorityLeg;
  ocoBracketPairLabel: string;
  sessionBiasFilter?: AiSessionBiasFilterSnapshot;
  macroMicroBias?: ActiveMacroMicroBiasSnapshot;
  earlyIgnitionActive?: boolean;
  earlyIgnitionReason?: string;
  autoAdaptedFromMandate?: BiasMandate | null;
}

interface CrossDeskSessionPerf {
  total: number;
  wins: number;
  be: number;
  losses: number;
  winRatePct: number;
  netPnlIdr: number;
  avgWinIdr?: number;
  avgLossIdr?: number;
  profitFactor: number;
}

interface CrossDeskLearningProfile {
  updatedAt: string;
  totalClosedTrades: number;
  wins: number;
  be: number;
  losses: number;
  winRatePct: number;
  overallWinRatePct: number;
  profitFactor: number;
  netPnlIdr: number;
  expectancyIdr: number;
  bySession: Record<TradingSessionKey, CrossDeskSessionPerf>;
  sessionPerf: Record<TradingSessionKey, CrossDeskSessionPerf>;
  bySide: {
    BUY: CrossDeskSessionPerf;
    SELL: CrossDeskSessionPerf;
  };
  buyStats: { total: number; wins: number; losses: number; netPnlIdr: number };
  sellStats: { total: number; wins: number; losses: number; netPnlIdr: number };
  byEngine: {
    OCO: CrossDeskSessionPerf;
    FLIP: CrossDeskSessionPerf;
  };
  ocoStats: { total: number; wins: number; losses: number; netPnlIdr: number };
  flipStats: { total: number; wins: number; losses: number; netPnlIdr: number };
  bestSession: TradingSessionKey | null;
  weakestSession: TradingSessionKey | null;
  adaptiveGuidance: string;
  dominantWinEdge: string;
  dominantLossPattern: string;
  deskGuidance: {
    meja1: string;
    meja2: string;
    meja3: string;
    meja4: string;
    meja5: string;
    meja6: string;
  };
}

interface SessionOcoParams {
  adxH4: number;
  adxH1: number;
  adxM30: number;
  adxM15: number;
  adxM5: number;
  adxM1: number;
  diffH4: number;
  diffH1: number;
  diffM30: number;
  diffM15: number;
  diffM5: number;
  diffM1: number;
  minScore: number;
  atrMult: number;
}

interface AllSessionOcoParams {
  Asia: SessionOcoParams;
  London: SessionOcoParams;
  NewYork: SessionOcoParams;
}

const FACTORY_SESSION_PARAM: SessionOcoParams = {
  adxH4: 33,
  adxH1: 25,
  adxM30: 22,
  adxM15: 15,
  adxM5: 18,
  adxM1: 18,
  diffH4: 3.0,
  diffH1: 2.5,
  diffM30: 2.0,
  diffM15: 1.5,
  diffM5: 1.5,
  diffM1: 1.5,
  minScore: 62,
  atrMult: 1.0,
};

const DEFAULT_SESSION_ORDER_MODES: AllSessionOrderModes = {
  Asia: 'STOP',
  London: 'STOP',
  NewYork: 'STOP',
};

const DEFAULT_SESSION_ADX_OPERATORS: AllSessionAdxOperators = {
  Asia: 'GTE',
  London: 'GTE',
  NewYork: 'GTE',
};

const DEFAULT_SESSION_BIAS_MANDATES: AllSessionBiasMandates = {
  Asia: 'AUTO_6TF',
  London: 'AUTO_6TF',
  NewYork: 'AUTO_6TF',
};

function passesAdxComparison(
  liveValue: number,
  threshold: number,
  op: AdxOperator = 'GTE'
): boolean {
  return op === 'LTE' ? liveValue <= threshold : liveValue >= threshold;
}

function formatAdxOp(op?: AdxOperator): '>=' | '<=' {
  return op === 'LTE' ? '<=' : '>=';
}

function formatAdxOpFail(op?: AdxOperator): '<' | '>' {
  return op === 'LTE' ? '>' : '<';
}

function computeAdaptiveM1SlUsd(adxM1: number): {
  slUsd: number;
  tierLabel: string;
} {
  const safeM1 = Number.isFinite(adxM1) && adxM1 > 0 ? adxM1 : 18.5;
  if (safeM1 >= 35) {
    return { slUsd: 7.5, tierLabel: 'M1 Ekspansi Kuat (>=35)' };
  }
  if (safeM1 >= 28) {
    return { slUsd: 6.5, tierLabel: 'M1 Tren Kuat (28-34.9)' };
  }
  if (safeM1 >= 23) {
    return { slUsd: 5.0, tierLabel: 'M1 Momentum Solid (23-27.9)' };
  }
  if (safeM1 >= 18) {
    return { slUsd: 4.0, tierLabel: 'M1 Moderat (18-22.9)' };
  }
  return { slUsd: 3.0, tierLabel: 'M1 Lemah / Sideways (<18)' };
}

type AuditorActionType = 'UPDATE_RULES' | 'COOLDOWN';

type AuditorAdjustmentVerdict = 'INITIAL' | 'IMPROVED' | 'REPEATED_MISTAKE' | 'NEUTRAL';

interface AuditorLessonRecord {
  id: string;
  auditedAt: string;
  session: TradingSessionKey;
  winCount: number;
  beCount: number;
  lossCount: number;
  ocoLossCount: number;
  flipLossCount: number;
  netPnlIdr: number;
  dominantErrorPattern: string;
  mistakeAnalysis: string;
  learnedRule: string;
  prevAdjustmentVerdict: AuditorAdjustmentVerdict;
  appliedAdjustments: string;
}

type TeamDeskId = 'MEJA_1' | 'MEJA_2' | 'MEJA_3' | 'MEJA_4' | 'MEJA_5' | 'MEJA_6';
type TeamLessonDeskScope = TeamDeskId | 'ALL';
type DeskCautionMode = 'NORMAL' | 'DEFENSIVE' | 'PAUSE_SIDE';
type PreFillStrictness = 'STANDARD' | 'STRICT' | 'RELAXED';
type TeamLessonStatus = 'ACTIVE' | 'VERIFIED_FIXED' | 'NEEDS_REVISION';
type TeamLessonSeverity = 'HIGH' | 'MEDIUM' | 'LOW';
type RetroEvalVerdict = 'EFFECTIVE' | 'NEUTRAL' | 'INEFFECTIVE';

type SwingAnchorSource =
  | 'ZONE_RBS'
  | 'ZONE_SBR'
  | 'ZONE_RBR'
  | 'ZONE_DBD'
  | 'ZONE_DBR'
  | 'ZONE_RBD'
  | 'PROTECTED_HL'
  | 'PROTECTED_LH'
  | 'SWING_HH'
  | 'SWING_LL'
  | 'SWING_M5'
  | 'SWING_M15'
  | 'SWING_M1'
  | 'ATR_FALLBACK';
type PrecisionGrade = 'OPTIMAL' | 'HIGH' | 'DEFENSIVE';
type DynamicTrailRegime = 'EXPANSION_WIDE' | 'BALANCED' | 'EXHAUSTION_TIGHT';

type StructureTimeframeKey = 'H1' | 'M15' | 'M5' | 'M1';
type SwingPivotLabel = 'HH' | 'HL' | 'LH' | 'LL' | 'EQH' | 'EQL';
type TrendStructureState = 'BOS_BULL' | 'BOS_BEAR' | 'CHOCH_BULL' | 'CHOCH_BEAR' | 'RANGE';
type SwingSequenceState = 'HH_HL' | 'LH_LL' | 'MIXED';
type StructureZoneKind = 'RBS' | 'SBR' | 'RBR' | 'DBD' | 'RBD' | 'DBR';
type StructureZoneStatus = 'FRESH' | 'TESTED' | 'BROKEN';
type StructureAnchorPriority = 'ZONE_FIRST' | 'SWING_FIRST' | 'CONFLUENCE_ONLY';
type StructureConfluenceStatus =
  | 'STRONG_CONFLUENCE'
  | 'PARTIAL_CONFLUENCE'
  | 'COUNTER_ZONE_WARNING'
  | 'NEUTRAL';

interface SwingStructurePivot {
  label: SwingPivotLabel;
  kind: 'HIGH' | 'LOW';
  price: number;
  barsAgo: number;
  adxAtPivot: number;
  diDiffAtPivot: number;
}

interface TimeframeStructureSnapshot {
  tf: StructureTimeframeKey;
  trendStructure: TrendStructureState;
  swingSequence: SwingSequenceState;
  recentPivots: SwingStructurePivot[];
  sequenceLabel: string;
  lastSwingHigh?: SwingStructurePivot | null;
  lastSwingLow?: SwingStructurePivot | null;
  protectedLevelPrice?: number | null;
  protectedLevelLabel?: 'HL' | 'LH' | null;
  lastBosPrice?: number | null;
  lastChochPrice?: number | null;
  adx14: number;
  diDiff: number;
}

interface MarketStructureZone {
  id: string;
  kind: StructureZoneKind;
  side: 'DEMAND' | 'SUPPLY';
  timeframe: StructureTimeframeKey;
  zoneLow: number;
  zoneHigh: number;
  midPrice: number;
  distanceUsd: number;
  status: StructureZoneStatus;
  adxAtBreak: number;
  diDiffAtBreak: number;
  strengthScore: number;
  barsAgo: number;
}

interface MarketStructureSnapshot {
  timeframes: Record<StructureTimeframeKey, TimeframeStructureSnapshot>;
  zones: MarketStructureZone[];
  nearestDemandZone: MarketStructureZone | null;
  nearestSupplyZone: MarketStructureZone | null;
  structureBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confluenceStatus: StructureConfluenceStatus;
  opposingZoneBlocking: boolean;
  opposingZoneLabel?: string;
  activeAnchorZoneLabel?: string;
  summaryLabel: string;
}

interface StructuralPrecisionSnapshot {
  atrM1: number;
  atrM5: number;
  atrM15: number;
  swingHighOffsetM1: number;
  swingLowOffsetM1: number;
  swingHighOffsetM5: number;
  swingLowOffsetM5: number;
  swingHighOffsetM15: number;
  swingLowOffsetM15: number;
  nearestLiquidityTargetUsd: number;
  limitAnchorSource: SwingAnchorSource;
  stopAnchorSource: SwingAnchorSource;
  recommendedLimitDistUsd: number;
  recommendedStopDistUsd: number;
  wickBufferUsd: number;
  precisionGrade: PrecisionGrade;
  summaryLabel: string;
}

interface ActiveProfitRuntimeSnapshot {
  trailRegime: DynamicTrailRegime;
  effectiveTrailStepUsd: number;
  smartBeThresholdUsd: number;
  partialTpStatus: 'IDLE' | 'READY' | 'EXECUTED_50PCT' | 'SINGLE_TICKET_001';
  partialTpTargetDistUsd: number;
  reanchorCountCycle: number;
  lastReanchorReason: string;
  beTrailGate?: PatientBeTrailGateSnapshot;
}

type BeTrailAuthorityMode = 'PATIENT_HOLD' | 'BALANCED' | 'PROTECT_FAST';
type AdaptiveLotAuthorityMode = 'AUTO_COMPOUND' | 'CONSERVATIVE' | 'BOOST_A_PLUS';
type SetupQualityGrade = 'A+' | 'A' | 'B' | 'DEFENSIVE';

type SessionBiasFilterMode = 'AI_ADAPTIVE' | 'STRICT_STRUCTURE' | 'MANUAL_PASSTHROUGH';

type SessionMomentumRegimeKey =
  | 'ASIA_BASE_RETEST'
  | 'LONDON_BREAKOUT_BOS'
  | 'LONDON_NY_OVERLAP_EXPANSION'
  | 'NEWYORK_CONTINUATION_REVERSAL';

interface AiSessionBiasFilterSnapshot {
  enabled: boolean;
  mode: SessionBiasFilterMode;
  detectedSession: TradingSessionKey;
  dstAdjustedLabel: string;
  isLondonNyOverlap: boolean;
  isAsiaLondonOverlap: boolean;
  regimeKey: SessionMomentumRegimeKey;
  regimeLabel: string;
  rawBiasMandate: BiasMandate;
  filteredBiasMandate: BiasMandate;
  prioritizedStructures: string[];
  prioritizedLeg: PriorityLeg;
  minScoreDelta: number;
  effectiveMinScore: number;
  structureMatchScore: number;
  structureMatched: boolean;
  filterAction:
    | 'ALLOW_PRIORITIZED'
    | 'BOOST_PRIORITY'
    | 'RESTRICT_TO_STRUCTURE'
    | 'HOLD_OFF_STRUCTURE'
    | 'PASSTHROUGH';
  overrideReason: string;
}

interface GlobalSessionClockSnapshot {
  activeSession: TradingSessionKey;
  isLondonNyOverlap: boolean;
  isAsiaLondonOverlap: boolean;
  londonDstActive: boolean;
  londonTzAbbr: 'BST' | 'GMT';
  newYorkDstActive: boolean;
  newYorkTzAbbr: 'EDT' | 'EST';
  tokyoTimeLabel: string;
  londonTimeLabel: string;
  newYorkTimeLabel: string;
  witaTimeLabel: string;
  sessionWindowsWita: Record<TradingSessionKey, string>;
  seasonSummary: string;
}

interface CompoundingPlanConfig {
  targetCapitalIdr: number;
  startingCapitalIdr: number;
  lotPerMillionIdr: number;
  maxRiskPercentPerTrade: number;
  enforceRiskCap: boolean;
  aPlusBoostEnabled: boolean;
  maxAPlusMultiplier: number;
  manualLotOverride: number;
  updatedAt: string;
}

interface AdaptiveLotAuditSnapshot {
  equityIdr: number;
  manualBaseBalanceIdr?: number;
  scaleStepUnitIdr?: number;
  scaleStepLevel?: number;
  nextScaleTargetIdr?: number;
  capitalSource?: 'EXNESS_LIVE' | 'FALLBACK_PLAN';
  rawExnessBalance?: number | null;
  rawExnessCurrency?: string;
  targetCapitalIdr?: number;
  targetProgressPct?: number;
  targetReached?: boolean;
  compoundingStageLabel?: string;
  adaptiveBaseLot: number;
  riskCappedLot: number;
  setupGrade: SetupQualityGrade;
  aiLotMultiplier: number;
  finalLot: number;
  effectiveSlUsd: number;
  estimatedRiskUsd: number;
  estimatedRiskIdr: number;
  estimatedRiskPct: number;
  riskCapApplied: boolean;
  flexibleAPlusRiskCapUsed?: boolean;
  aPlusBoostApplied: boolean;
  aiAuditorApproved?: boolean;
  aiAuditorVerdict?: string;
  reason: string;
}

type PullbackReversalPhase =
  | 'TREND_CONTINUATION'
  | 'PULLBACK_RELOAD'
  | 'EXHAUSTION_WARNING'
  | 'REVERSAL_CONFIRMED';

type TakeProfitAction =
  | 'HOLD_RUNNER'
  | 'TIGHTEN_TRAIL'
  | 'PARTIAL_50_AND_TIGHTEN'
  | 'REVERSAL_ALERT';

interface PullbackReversalSnapshot {
  phase: PullbackReversalPhase;
  takeProfitAction: TakeProfitAction;
  exhaustionScore: number;
  reversalDirection: 'BULLISH' | 'BEARISH' | 'NONE';
  adxPeakDetected: boolean;
  diCrossoverActive: boolean;
  diCompressionActive: boolean;
  diDiffVelocityM15?: number;
  protectedLevelBreached?: boolean;
  healthyReloadProtected?: boolean;
  triggerTimeframe: 'M1' | 'M5' | 'M15' | 'H1';
  adxM1Slope: number;
  adxM5Slope: number;
  adxM15Slope: number;
  diDiffM1: number;
  diDiffM5: number;
  summaryLabel: string;
  directiveForDesks: string;
}

type LiquiditySweepType = 'NONE' | 'BULLISH_SSL_SWEEP' | 'BEARISH_BSL_SWEEP';

interface LiquiditySweepSnapshot {
  sweepType: LiquiditySweepType;
  sweepTimeframe: StructureTimeframeKey | 'NONE';
  sweptLevelPrice: number | null;
  levelKind: 'SWING_HIGH_BSL' | 'SWING_LOW_SSL' | 'EQH_BSL' | 'EQL_SSL' | 'NONE';
  wickDepthUsd: number;
  wickAtrRatio: number;
  rejectionRatio?: number;
  isTwoBarReclaim?: boolean;
  zoneConfluence?: boolean;
  adxDmsConfirmed: boolean;
  adxDmsReason: string;
  confidenceScore: number;
  barsAgo: number;
  opposesEffectiveBias: boolean;
  summaryLabel: string;
  directiveForDesks: string;
}

interface DownTopFlipStep {
  tf: TopDownTimeframeKey;
  orderIndex: number;
  adx: number;
  adxSlope: number;
  plusDi: number;
  minusDi: number;
  diDiff: number;
  dmsBias: DmsBias;
  weight: number;
  earnedScore: number;
  ignitionPassed: boolean;
}

type ProactiveFlipScoutVerdict =
  | 'APPROVED_OVERRIDE_OCO'
  | 'APPROVED_COMMAND_OCO'
  | 'HELD_OPEN_POSITION'
  | 'HELD_SAME_DIRECTION'
  | 'HELD_MEETING_OR_COOLDOWN'
  | 'REJECTED_PAUSE_SIDE'
  | 'REJECTED_DANGEROUS_FLIP'
  | 'STANDBY';

type VolatilityRegimeKey =
  | 'DEAD_CALM'
  | 'NORMAL_HEALTHY'
  | 'EXPANDING_TREND'
  | 'EXTREME_SPIKE';

type AtrSynergyPosture =
  | 'SYNERGY_OPTIMAL'
  | 'SYNERGY_ADAPTIVE_WIDE'
  | 'SYNERGY_CAUTION'
  | 'BLOCK_EXTREME_SPIKE'
  | 'BLOCK_DEAD_MARKET';

type SessionRuleProfileKey = 'Asia' | 'London' | 'NewYork' | 'Overlap';

interface SessionAtrVolatilityRule {
  sessionKey: SessionRuleProfileKey;
  label: string;
  witaWindow: string;
  minSafeAtrM15: number;
  baselineAtrM15: number;
  maxSafeAtrM15: number;
  hardSpikeAtrM15: number;
  maxSpikeRatio: number;
  maxSpreadUsd: number;
  ocoDistanceMult: number;
  slScaleMult: number;
  flipVetoThreshold: number;
  autoGeneratedRuleText: string;
  isActiveNow: boolean;
}

type Meja5AtrGuardTier = 'NORMAL' | 'WASPADA' | 'BLOKIR';

interface Meja5AtrSessionRow {
  sessionKey: SessionRuleProfileKey;
  label: string;
  witaWindow: string;
  baseCeilingUsd: number;
  killzoneMultiplier: number;
  calibratedCeilingUsd: number;
  waspadaThresholdUsd: number;
  isActiveNow: boolean;
}

interface Meja5OcoEntryAdjustment {
  action: 'STANDARD' | 'ADJUST_WIDEN' | 'BLOCK_ENTRY';
  extraOcoMult: number;
  extraSlMult: number;
  flipVetoDelta: number;
  summary: string;
}

interface Meja5RingSquadAdjustment {
  action: 'STANDARD' | 'TIGHTEN_OTE_SCORE' | 'VETO_ENTRY';
  extraMinConfluenceScore: number;
  requireOteZone: boolean;
  summary: string;
}

interface Meja5AdaptiveAtrGuardSnapshot {
  guardTier: Meja5AtrGuardTier;
  guardLabel: string;
  liveAtrM15: number;
  rollingBaselineAtrM15: number;
  rollingWindowBars: number;
  rollingRatio: number;
  sessionKey: SessionRuleProfileKey;
  sessionLabel: string;
  killzoneActive: boolean;
  killzoneLabel: string;
  sessionBaseCeilingUsd: number;
  killzoneMultiplier: number;
  rollingCalibrationMultiplier: number;
  manualAnchorAtrMax: number;
  adaptiveCeilingUsd: number;
  waspadaThresholdUsd: number;
  utilizationPct: number;
  reportId: string;
  reportedToAiAt: string;
  reportSummary: string;
  aiAckSummary: string;
  ocoAdjustment: Meja5OcoEntryAdjustment;
  ringSquadAdjustment: Meja5RingSquadAdjustment;
  sessionTable: Meja5AtrSessionRow[];
  shortTermCalmed?: boolean;
  effectiveSpreadUsd?: number;
  observedBrokerSpreadUsd?: number;
  sessionMaxSpreadUsd?: number;
  atrToleranceApplied?: boolean;
  toleranceNote?: string;
}

interface AtrVolatilitySynergySnapshot {
  activeProfileKey: SessionRuleProfileKey;
  activeProfileLabel: string;
  atrM1: number;
  atrM5: number;
  atrM15: number;
  atrH1: number;
  atrVsSessionBaseline: number;
  recentMaxSpikeRatio: number;
  recentAvgRangeUsd: number;
  spikeBarCount: number;
  liveSpreadUsd: number;
  volatilityRegime: VolatilityRegimeKey;
  volatilityRegimeLabel: string;
  synergyPosture: AtrSynergyPosture;
  synergyLabel: string;
  adxMomentumPhase: MomentumPhase;
  adxBlended6Tf: number;
  appliedOcoMult: number;
  appliedSlMult: number;
  blocksNewEntry: boolean;
  blockReason: string;
  tacticalAdvice: string;
  activeRule: SessionAtrVolatilityRule;
  sessionRules: Record<SessionRuleProfileKey, SessionAtrVolatilityRule>;
  meja5AtrGuard?: Meja5AdaptiveAtrGuardSnapshot;
  syncedAt: string;
}

interface FlipVetoPillarBreakdown {
  atrVolatilityRisk: number;
  counterAdxDmsRisk: number;
  sessionRisk: number;
}

interface FlipVetoAssessment {
  isVetoed: boolean;
  dangerScore: number;
  vetoThreshold: number;
  hardVetoTriggered: boolean;
  hardVetoCode:
    | 'NONE'
    | 'EXTREME_ATR_SPIKE'
    | 'DEAD_MARKET_ATR'
    | 'COUNTER_STRONG_ADX_EXPANSION'
    | 'SESSION_WHIPSAW_RISK';
  pillars: FlipVetoPillarBreakdown;
  reasons: string[];
  shortHeadline: string;
  proposedDirection: 'BUY' | 'SELL' | 'NONE';
  evaluatedAt: string;
}

interface FlipVetoEvent {
  id: string;
  timestamp: string;
  proposedDirection: 'BUY' | 'SELL';
  proactiveMode: 'REVERSAL' | 'PULLBACK';
  sessionProfile: SessionRuleProfileKey;
  dangerScore: number;
  vetoThreshold: number;
  hardVetoCode: FlipVetoAssessment['hardVetoCode'];
  pillars: FlipVetoPillarBreakdown;
  reasons: string[];
  shortHeadline: string;
  meja4Proposal: string;
  meja7VetoSpeech: string;
  meja4Ack: string;
  atrM15: number;
  spikeRatio: number;
}

interface ProactiveFlipScoutSnapshot {
  proactiveMode: 'REVERSAL' | 'PULLBACK' | 'STANDBY';
  proactiveTriggered: boolean;
  targetDirection: 'BUY' | 'SELL' | 'NONE';
  targetBias: EffectiveDirectionalBias;
  topDownBiasBeforeOverride: EffectiveDirectionalBias;
  overridesTopDown6Tf: boolean;
  auditorVerdict: ProactiveFlipScoutVerdict;
  auditorReason: string;
  triggerEvidence: string;
  vetoAssessment?: FlipVetoAssessment;
}

interface ScoutRelayEvent {
  id: string;
  timestamp: string;
  mode: 'REVERSAL' | 'PULLBACK';
  direction: 'BUY' | 'SELL';
  overridesTopDown6Tf: boolean;
  topDownBiasBeforeOverride: EffectiveDirectionalBias;
  replacedPendingCount: number;
  triggerSummary: string;
  meja4Report: string;
  auditorCommand: string;
  meja1Ack: string;
}

interface DownTopFlipSnapshot {
  steps: DownTopFlipStep[];
  downTopScore: number;
  minRequiredScore: number;
  downTopBias: DmsBias;
  macroReferenceBias?: DmsBias;
  counterTargetBias?: DmsBias;
  flipQualificationPath?: 'FULL_REVERSAL' | 'DEEP_PULLBACK' | 'NONE';
  alignedLowerTfCount: number;
  microIgnitionActive?: boolean;
  opposingWallPenalty?: number;
  structureTrigger: 'BOTH' | 'CHOCH_MSS' | 'LIQUIDITY_SWEEP' | 'EXHAUSTION_PULLBACK' | 'NONE';
  structureTriggerDetail: string;
  flipAllowedDirection: 'BUY_ONLY' | 'SELL_ONLY' | 'NONE';
  flipReady: boolean;
  summaryLabel: string;
  reason: string;
  proactiveScout?: ProactiveFlipScoutSnapshot;
}

type AiIndicatorTacticalPosture =
  | 'ATTACK_A_PLUS'
  | 'PRECISION_ENTRY'
  | 'PROTECT_PROFIT'
  | 'FLIP_STANDBY'
  | 'DEFENSIVE_HOLD';

interface AiIndicatorPillarScores {
  topDown: number;
  structure: number;
  sessionMatch: number;
  momentumHealth: number;
  sweepAlignment: number;
  flipReadiness: number;
}

interface AiIndicatorSharpBrief {
  convictionScore: number;
  tacticalPosture: AiIndicatorTacticalPosture;
  postureLabel: string;
  pillarScores: AiIndicatorPillarScores;
  diDiffVelocityM15: number;
  protectedLevelBreached: boolean;
  invalidationPrice: number | null;
  invalidationLabel: string;
  primaryEdge: string;
  primaryRisk: string;
  deskOrders: DeskDirectivesMap;
}

interface LiveExnessCapitalSnapshot {
  rawBalance: number | null;
  rawEquity: number | null;
  currency: string;
  liveBalanceIdr: number;
  liveEquityIdr: number;
  usdIdrRate: number;
  source: 'EXNESS_LIVE' | 'FALLBACK_PLAN';
  syncedAt: string;
}

interface MeetingAgentInput {
  deskId: 1 | 2 | 3 | 4 | 5 | 6;
  deskName: string;
  roleLabel: string;
  feedback: string;
  proposedFix: string;
}

interface MeetingRoomSessionState {
  id: string;
  active: boolean;
  startedAt: number;
  endsAt: number;
  durationSec: number;
  remainingSec: number;
  triggerStatus: 'BE' | 'LOSS';
  triggerLabel: string;
  triggerDirection: 'BUY' | 'SELL';
  triggerPnlFormatted: string;
  mistakeSummary: string;
  participantInputs: MeetingAgentInput[];
  aiSynthesis: string;
  appliedCorrections: string[];
  pendingFlipDirection: 'BUY' | 'SELL' | null;
  completedAt?: number;
}

interface DeskComplianceItem {
  deskId: TeamDeskId;
  deskLabel: string;
  activeCommand: string;
  executionStatus: 'ENFORCED' | 'PAUSED_MEETING' | 'GUARDED' | 'STANDBY';
  evidence: string;
}

interface DeskCommandComplianceMatrix {
  generatedAt: string;
  allCompliant: boolean;
  headline: string;
  items: DeskComplianceItem[];
}

interface PatientBeTrailGateSnapshot {
  allowed: boolean;
  holdElapsedSec: number;
  requiredHoldSec: number;
  adxM1: number;
  diDiffM1: number;
  authorityMode: BeTrailAuthorityMode;
  windfallBypass: boolean;
  statusReason: string;
}

interface TeamDeskParameters {
  meja1Oco: {
    limitLegMult: number;
    stopLegMult: number;
    swingSnapEnabled: boolean;
    wickBufferUsd: number;
    reanchorThresholdUsd: number;
    structureAnchorPriority: StructureAnchorPriority;
    structureZoneBufferUsd: number;
    requireStructureConfluence: boolean;
    sessionBiasFilterMode: SessionBiasFilterMode;
  };
  meja2Buy: {
    slScaleMult: number;
    stepTrailUsd: number;
    beLockBufferUsd: number;
    beTriggerAtrMult: number;
    trailLockFactor: number;
    cutLossDelaySec: number;
    cautionMode: DeskCautionMode;
    partialTpEnabled: boolean;
    partialTpRMult: number;
    dynamicAdxTrailEnabled: boolean;
    expansionTrailMult: number;
    exhaustionTrailMult: number;
    minBeHoldSec: number;
    beHoldMinAdx: number;
    beHoldMinDiDiff: number;
    beTrailAuthorityMode: BeTrailAuthorityMode;
  };
  meja3Sell: {
    slScaleMult: number;
    stepTrailUsd: number;
    beLockBufferUsd: number;
    beTriggerAtrMult: number;
    trailLockFactor: number;
    cutLossDelaySec: number;
    cautionMode: DeskCautionMode;
    partialTpEnabled: boolean;
    partialTpRMult: number;
    dynamicAdxTrailEnabled: boolean;
    expansionTrailMult: number;
    exhaustionTrailMult: number;
    minBeHoldSec: number;
    beHoldMinAdx: number;
    beHoldMinDiDiff: number;
    beTrailAuthorityMode: BeTrailAuthorityMode;
  };
  meja4Flip: {
    flipEnabled: boolean;
    minReversalScore: number;
    flipSlScaleMult: number;
    maxConsecutiveFlips: number;
  };
  meja5Risk: {
    maxSpreadUsd: number;
    lotRiskMultiplier: number;
    volatilityGuardAtrMax: number;
    aPlusLotMultiplier: number;
    setupQualityMinScore: number;
    adaptiveLotAuthority: AdaptiveLotAuthorityMode;
  };
  meja6Cleaner: {
    pendingExpiryMinutes: number;
    reanalyzeDelaySec: number;
    preFillCancelStrictness: PreFillStrictness;
  };
}

interface DeskDirectivesMap {
  meja1: string;
  meja2: string;
  meja3: string;
  meja4: string;
  meja5: string;
  meja6: string;
}

type SlRiskDiagnosisCode =
  | 'HEALTHY'
  | 'SL_MINUS_TOO_TIGHT'
  | 'SL_MINUS_HEAVY_LOSS'
  | 'BE_TOO_EARLY'
  | 'SL_PLUS_LEAKING_PROFIT'
  | 'INSUFFICIENT_DATA';

interface SlRiskSideForensics {
  side: 'BUY' | 'SELL';
  totalTrades: number;
  slPlusWinCount: number;
  slBeCount: number;
  slMinusLossCount: number;
  quickSlMinusCount: number;
  avgWinPnlIdr: number;
  avgLossPnlIdr: number;
  maxWinPnlIdr: number;
  maxLossPnlIdr: number;
  profitToLossRatio: number;
  bePrematureRatePct: number;
  avgRunnerCapturePct: number;
  diagnosis: SlRiskDiagnosisCode;
  diagnosisSummary: string;
}

interface SlRiskForensicsSummary {
  buy: SlRiskSideForensics;
  sell: SlRiskSideForensics;
  combinedWinCount: number;
  combinedBeCount: number;
  combinedLossCount: number;
  updatedAt: string;
}

interface SlRiskDeskDirective {
  slMinusDirective: string;
  slBeDirective: string;
  slPlusDirective: string;
  rationale: string;
}

interface SlRiskDirectivesMap {
  meja2Buy: SlRiskDeskDirective;
  meja3Sell: SlRiskDeskDirective;
}

interface TeamLessonRecord {
  id: string;
  deskId: TeamLessonDeskScope;
  session: TradingSessionKey | 'ALL';
  mistakePattern: string;
  rootCause: string;
  correctiveRule: string;
  severity: TeamLessonSeverity;
  occurrences: number;
  status: TeamLessonStatus;
  createdAt: string;
  lastVerifiedAt: string;
}

interface RetroEvalMetricWindow {
  winRatePct: number;
  lossCount: number;
  netPnlIdr: number;
  expiredPendingCount: number;
  spreadBlockCount: number;
}

interface DirectiveRetroEvaluation {
  id: string;
  evaluatedAt: string;
  previousDirectiveId: string;
  verdict: RetroEvalVerdict;
  beforeMetrics: RetroEvalMetricWindow;
  afterMetrics: RetroEvalMetricWindow;
  improvedDesks: TeamDeskId[];
  worsenedDesks: TeamDeskId[];
  summary: string;
}

interface TeamOpsCounters {
  ocoPlaced: number;
  rollbackCount: number;
  biasConflictBlocks: number;
  reanchorCount: number;
  swingSnapPlaced: number;
  buyCutLossMinusCount: number;
  sellCutLossMinusCount: number;
  buyPartialTpCount: number;
  sellPartialTpCount: number;
  buyRunnerCaptureSum: number;
  buyRunnerCaptureCount: number;
  sellRunnerCaptureSum: number;
  sellRunnerCaptureCount: number;
  flipExecutedOps: number;
  flipBlockedNoReversal: number;
  flipVetoedByAi: number;
  consecutiveFlipCount: number;
  spreadBlockCount: number;
  maxObservedSpreadUsd: number;
  spreadSampleSum: number;
  spreadSampleCount: number;
  brokerErrorCount: number;
  expiredPendingCount: number;
  preFillCancelCount: number;
  reanalyzeCycles: number;
  updatedAt: string;
}

interface TeamMistakeTelemetry {
  meja1: {
    ocoPlaced: number;
    rollbackCount: number;
    biasConflictBlocks: number;
    quickLossUnder3m: number;
    ocoLossCount: number;
    ocoWinCount: number;
    reanchorCount: number;
    swingSnapPlaced: number;
  };
  meja2: {
    totalTrades: number;
    winCount: number;
    beCount: number;
    lossCount: number;
    winRatePct: number;
    cutLossMinusCount: number;
    netPnlIdr: number;
    partialTpCount: number;
    avgRunnerCapturePct: number;
  };
  meja3: {
    totalTrades: number;
    winCount: number;
    beCount: number;
    lossCount: number;
    winRatePct: number;
    cutLossMinusCount: number;
    netPnlIdr: number;
    partialTpCount: number;
    avgRunnerCapturePct: number;
  };
  meja4: {
    flipExecuted: number;
    flipWinCount: number;
    flipLossCount: number;
    flipBlockedNoReversal: number;
    flipVetoedByAi: number;
    consecutiveFlipCount: number;
    netPnlIdr: number;
  };
  meja5: {
    spreadBlockCount: number;
    maxObservedSpreadUsd: number;
    avgObservedSpreadUsd: number;
    brokerErrorCount: number;
    currentLossStreak: number;
  };
  meja6: {
    expiredPendingCount: number;
    preFillCancelCount: number;
    reanalyzeCycles: number;
  };
  slRiskForensics?: SlRiskForensicsSummary;
  updatedAt: string;
}

interface DirectiveBaselineSnapshot {
  directiveId: string;
  capturedAt: string;
  metrics: RetroEvalMetricWindow;
  deskLossCounts: Record<TeamDeskId, number>;
}

const DEFAULT_TEAM_DESK_PARAMS: TeamDeskParameters = {
  meja1Oco: {
    limitLegMult: 1.0,
    stopLegMult: 1.0,
    swingSnapEnabled: true,
    wickBufferUsd: 0.3,
    reanchorThresholdUsd: 0.65,
    structureAnchorPriority: 'ZONE_FIRST',
    structureZoneBufferUsd: 0.2,
    requireStructureConfluence: false,
    sessionBiasFilterMode: 'AI_ADAPTIVE',
  },
  meja2Buy: {
    slScaleMult: 1.0,
    stepTrailUsd: 1.5,
    beLockBufferUsd: 0.0,
    beTriggerAtrMult: 0.45,
    trailLockFactor: 0.4,
    cutLossDelaySec: 180,
    cautionMode: 'NORMAL',
    partialTpEnabled: true,
    partialTpRMult: 1.2,
    dynamicAdxTrailEnabled: true,
    expansionTrailMult: 1.45,
    exhaustionTrailMult: 0.55,
    minBeHoldSec: 90,
    beHoldMinAdx: 24.0,
    beHoldMinDiDiff: 4.0,
    beTrailAuthorityMode: 'PATIENT_HOLD',
  },
  meja3Sell: {
    slScaleMult: 1.0,
    stepTrailUsd: 1.5,
    beLockBufferUsd: 0.0,
    beTriggerAtrMult: 0.45,
    trailLockFactor: 0.4,
    cutLossDelaySec: 180,
    cautionMode: 'NORMAL',
    partialTpEnabled: true,
    partialTpRMult: 1.2,
    dynamicAdxTrailEnabled: true,
    expansionTrailMult: 1.45,
    exhaustionTrailMult: 0.55,
    minBeHoldSec: 90,
    beHoldMinAdx: 24.0,
    beHoldMinDiDiff: 4.0,
    beTrailAuthorityMode: 'PATIENT_HOLD',
  },
  meja4Flip: {
    flipEnabled: true,
    minReversalScore: 56,
    flipSlScaleMult: 1.0,
    maxConsecutiveFlips: 2,
  },
  meja5Risk: {
    maxSpreadUsd: 0.8,
    lotRiskMultiplier: 1.0,
    volatilityGuardAtrMax: 0,
    aPlusLotMultiplier: 1.5,
    setupQualityMinScore: 80,
    adaptiveLotAuthority: 'AUTO_COMPOUND',
  },
  meja6Cleaner: {
    pendingExpiryMinutes: 4,
    reanalyzeDelaySec: 20,
    preFillCancelStrictness: 'STANDARD',
  },
};

const DEFAULT_SERVER_COMPOUNDING_PLAN: CompoundingPlanConfig = {
  targetCapitalIdr: 1_000_000_000,
  startingCapitalIdr: 500_000,
  lotPerMillionIdr: 0.02,
  maxRiskPercentPerTrade: 15,
  enforceRiskCap: true,
  aPlusBoostEnabled: true,
  maxAPlusMultiplier: 2.0,
  manualLotOverride: 0,
  updatedAt: '',
};

const DEFAULT_DESK_DIRECTIVES: DeskDirectivesMap = {
  meja1: 'Pasang OCO searah bias 6-TF (atau Override AI Auditor dari FLIP) + struktur HH/HL/LH/LL & zona SBR/RBS/RBR.',
  meja2: 'BUY disiplin: SL Adaptif M1, Sabar BE/Trail (waktu+ADX+DI_Diff), Partial TP 50%.',
  meja3: 'SELL disiplin: SL Adaptif M1, Sabar BE/Trail (waktu+ADX+DI_Diff), Partial TP 50%.',
  meja4: 'Down-Top M1→H4 + CHoCH/BOS MSS, Sweep, atau Exhaustion Pullback: ikuti momentum M1–M15 murni -> validasi Meja 7 AI Indikator -> Meja 1 OCO / Active FLIP Switch.',
  meja5: 'Hitung Lot Adaptif Compounding berbasis Saldo Exness Live, Risk Cap & AI Boost Setup A+ maks 2.0x.',
  meja6:
    'Tarik berita Forex Factory (CNY/GBP/USD Medium & High) tiap 15m -> lapor AI Indicator, bersihkan pending 4M, & sinkronkan deal Exness.',
};

function createEmptyTeamOpsCounters(): TeamOpsCounters {
  return {
    ocoPlaced: 0,
    rollbackCount: 0,
    biasConflictBlocks: 0,
    reanchorCount: 0,
    swingSnapPlaced: 0,
    buyCutLossMinusCount: 0,
    sellCutLossMinusCount: 0,
    buyPartialTpCount: 0,
    sellPartialTpCount: 0,
    buyRunnerCaptureSum: 0,
    buyRunnerCaptureCount: 0,
    sellRunnerCaptureSum: 0,
    sellRunnerCaptureCount: 0,
    flipExecutedOps: 0,
    flipBlockedNoReversal: 0,
    flipVetoedByAi: 0,
    consecutiveFlipCount: 0,
    spreadBlockCount: 0,
    maxObservedSpreadUsd: 0,
    spreadSampleSum: 0,
    spreadSampleCount: 0,
    brokerErrorCount: 0,
    expiredPendingCount: 0,
    preFillCancelCount: 0,
    reanalyzeCycles: 0,
    updatedAt: '',
  };
}

interface AuditorDirectiveState {
  id: string;
  action: AuditorActionType;
  cooldownMinutes: number;
  cooldownUntil: number;
  issuedAt: number;
  reasoning: string;
  ocoMessage: string;
  flipMessage: string;
  deskDirectives?: DeskDirectivesMap;
  slRiskDirectives?: SlRiskDirectivesMap;
  teamDeskParams?: TeamDeskParameters;
  affectedDesks?: TeamDeskId[];
  retroEvaluation?: DirectiveRetroEvaluation;
  orderModes?: AllSessionOrderModes;
  adxOperators?: AllSessionAdxOperators;
  biasMandates?: AllSessionBiasMandates;
  mistakeAnalysis?: string;
  learnedRule?: string;
  prevAdjustmentVerdict?: AuditorAdjustmentVerdict;
  lessonEntry?: AuditorLessonRecord;
  sessionParams: AllSessionOcoParams;
}

const DEFAULT_SL_RISK_DIRECTIVES: SlRiskDirectivesMap = {
  meja2Buy: {
    slMinusDirective: 'SL- adaptif M1 x1.00 ($2.50–$9.00/oz) · cut-loss otomatis 180s bila minus.',
    slBeDirective: 'Smart BE aktif di 0.45x ATR M1 (+buffer $0.00) setelah Gerbang Sabar 90s.',
    slPlusDirective: 'Trailing SL+ Step $1.50 (kunci 40%) · longgar saat ekspansi, rapat saat jenuh.',
    rationale: 'Baseline awal Meja 2 BUY menunggu sampel data profit & loss terbaru.',
  },
  meja3Sell: {
    slMinusDirective: 'SL- adaptif M1 x1.00 ($2.50–$9.00/oz) · cut-loss otomatis 180s bila minus.',
    slBeDirective: 'Smart BE aktif di 0.45x ATR M1 (+buffer $0.00) setelah Gerbang Sabar 90s.',
    slPlusDirective: 'Trailing SL+ Step $1.50 (kunci 40%) · longgar saat ekspansi, rapat saat jenuh.',
    rationale: 'Baseline awal Meja 3 SELL menunggu sampel data profit & loss terbaru.',
  },
};

function sanitizeServerSlRiskDirectives(
  raw: unknown,
  fallback: SlRiskDirectivesMap = DEFAULT_SL_RISK_DIRECTIVES
): SlRiskDirectivesMap {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, any>;
  const normSide = (sideRaw: any, fb: SlRiskDeskDirective): SlRiskDeskDirective => {
    const s = sideRaw && typeof sideRaw === 'object' ? sideRaw : {};
    const pick = (v: unknown, d: string, maxLen = 150) =>
      typeof v === 'string' && v.trim() ? v.trim().slice(0, maxLen) : d;
    return {
      slMinusDirective: pick(s.slMinusDirective, fb.slMinusDirective),
      slBeDirective: pick(s.slBeDirective, fb.slBeDirective),
      slPlusDirective: pick(s.slPlusDirective, fb.slPlusDirective),
      rationale: pick(s.rationale, fb.rationale, 180),
    };
  };
  return {
    meja2Buy: normSide(src.meja2Buy, fallback.meja2Buy),
    meja3Sell: normSide(src.meja3Sell, fallback.meja3Sell),
  };
}

let latestSyncedSessionParams: AllSessionOcoParams = {
  Asia: { ...FACTORY_SESSION_PARAM },
  London: { ...FACTORY_SESSION_PARAM },
  NewYork: { ...FACTORY_SESSION_PARAM },
};

let latestSyncedOrderModes: AllSessionOrderModes = {
  ...DEFAULT_SESSION_ORDER_MODES,
};

let latestSyncedAdxOperators: AllSessionAdxOperators = {
  ...DEFAULT_SESSION_ADX_OPERATORS,
};

let latestSyncedBiasMandates: AllSessionBiasMandates = {
  ...DEFAULT_SESSION_BIAS_MANDATES,
};

let latestSyncedTeamDeskParams: TeamDeskParameters = JSON.parse(
  JSON.stringify(DEFAULT_TEAM_DESK_PARAMS)
);
let latestSyncedDeskDirectives: DeskDirectivesMap = { ...DEFAULT_DESK_DIRECTIVES };
let latestSyncedSlRiskDirectives: SlRiskDirectivesMap = sanitizeServerSlRiskDirectives(DEFAULT_SL_RISK_DIRECTIVES);
let latestSyncedCompoundingPlan: CompoundingPlanConfig = { ...DEFAULT_SERVER_COMPOUNDING_PLAN };
let teamLongTermLessons: TeamLessonRecord[] = [];
let directiveRetroEvaluations: DirectiveRetroEvaluation[] = [];
let teamOpsCounters: TeamOpsCounters = createEmptyTeamOpsCounters();
let lastDirectiveBaseline: DirectiveBaselineSnapshot | null = null;

let latestAuditorDirective: AuditorDirectiveState | null = null;
let latestSyncedAuditorCooldownUntil = 0;
let latestSyncedUpdatedAt = 0;
let auditorLessonMemory: AuditorLessonRecord[] = [];
let latestCrossDeskLearning: CrossDeskLearningProfile | null = null;

function isValidTeamDeskIdServer(raw: unknown): raw is TeamDeskId {
  return (
    raw === 'MEJA_1' ||
    raw === 'MEJA_2' ||
    raw === 'MEJA_3' ||
    raw === 'MEJA_4' ||
    raw === 'MEJA_5' ||
    raw === 'MEJA_6'
  );
}

function clampServerNumber(raw: unknown, fallback: number, min: number, max: number, decimals = 2): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const c = Math.max(min, Math.min(max, n));
  const f = Math.pow(10, decimals);
  return Math.round(c * f) / f;
}

function sanitizeServerTeamDeskParams(
  raw: unknown,
  fallback: TeamDeskParameters = DEFAULT_TEAM_DESK_PARAMS
): TeamDeskParameters {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, any>;
  const m1 = src.meja1Oco && typeof src.meja1Oco === 'object' ? src.meja1Oco : {};
  const m2 = src.meja2Buy && typeof src.meja2Buy === 'object' ? src.meja2Buy : {};
  const m3 = src.meja3Sell && typeof src.meja3Sell === 'object' ? src.meja3Sell : {};
  const m4 = src.meja4Flip && typeof src.meja4Flip === 'object' ? src.meja4Flip : {};
  const m5 = src.meja5Risk && typeof src.meja5Risk === 'object' ? src.meja5Risk : {};
  const m6 = src.meja6Cleaner && typeof src.meja6Cleaner === 'object' ? src.meja6Cleaner : {};
  const normCaution = (v: unknown, fb: DeskCautionMode): DeskCautionMode => {
    const s = String(v || '').trim().toUpperCase();
    return s === 'DEFENSIVE' || s === 'PAUSE_SIDE' || s === 'NORMAL' ? s : fb;
  };
  const normStrict = (v: unknown, fb: PreFillStrictness): PreFillStrictness => {
    const s = String(v || '').trim().toUpperCase();
    return s === 'STRICT' || s === 'RELAXED' || s === 'STANDARD' ? s : fb;
  };
  const normBeTrailMode = (v: unknown, fb: BeTrailAuthorityMode): BeTrailAuthorityMode => {
    const s = String(v || '').trim().toUpperCase();
    return s === 'PATIENT_HOLD' || s === 'BALANCED' || s === 'PROTECT_FAST' ? s : fb;
  };
  const normLotAuthority = (
    v: unknown,
    fb: AdaptiveLotAuthorityMode
  ): AdaptiveLotAuthorityMode => {
    const s = String(v || '').trim().toUpperCase();
    return s === 'AUTO_COMPOUND' || s === 'CONSERVATIVE' || s === 'BOOST_A_PLUS' ? s : fb;
  };
  const normStructurePriority = (
    v: unknown,
    fb: StructureAnchorPriority
  ): StructureAnchorPriority => {
    const s = String(v || '').trim().toUpperCase();
    return s === 'ZONE_FIRST' || s === 'SWING_FIRST' || s === 'CONFLUENCE_ONLY' ? s : fb;
  };
  const rawAtrGuard = Number(m5.volatilityGuardAtrMax);
  const safeAtrGuard =
    Number.isFinite(rawAtrGuard) && rawAtrGuard > 0
      ? clampServerNumber(rawAtrGuard, 0, 6.0, 20.0, 1)
      : 0;

  return {
    meja1Oco: {
      limitLegMult: clampServerNumber(m1.limitLegMult, fallback.meja1Oco.limitLegMult, 0.6, 1.5, 2),
      stopLegMult: clampServerNumber(m1.stopLegMult, fallback.meja1Oco.stopLegMult, 0.6, 1.5, 2),
      swingSnapEnabled:
        typeof m1.swingSnapEnabled === 'boolean'
          ? m1.swingSnapEnabled
          : fallback.meja1Oco.swingSnapEnabled,
      wickBufferUsd: clampServerNumber(m1.wickBufferUsd, fallback.meja1Oco.wickBufferUsd, 0.15, 0.8, 2),
      reanchorThresholdUsd: clampServerNumber(
        m1.reanchorThresholdUsd,
        fallback.meja1Oco.reanchorThresholdUsd,
        0.4,
        1.5,
        2
      ),
      structureAnchorPriority: normStructurePriority(
        m1.structureAnchorPriority,
        fallback.meja1Oco.structureAnchorPriority
      ),
      structureZoneBufferUsd: clampServerNumber(
        m1.structureZoneBufferUsd,
        fallback.meja1Oco.structureZoneBufferUsd,
        0.1,
        0.6,
        2
      ),
      requireStructureConfluence:
        typeof m1.requireStructureConfluence === 'boolean'
          ? m1.requireStructureConfluence
          : fallback.meja1Oco.requireStructureConfluence,
      sessionBiasFilterMode: (() => {
        const s = String(m1.sessionBiasFilterMode || '').trim().toUpperCase();
        if (s === 'AI_ADAPTIVE' || s === 'STRICT_STRUCTURE' || s === 'MANUAL_PASSTHROUGH') {
          return s as SessionBiasFilterMode;
        }
        return fallback.meja1Oco.sessionBiasFilterMode ?? 'AI_ADAPTIVE';
      })(),
    },
    meja2Buy: {
      slScaleMult: clampServerNumber(m2.slScaleMult, fallback.meja2Buy.slScaleMult, 0.7, 1.4, 2),
      stepTrailUsd: clampServerNumber(m2.stepTrailUsd, fallback.meja2Buy.stepTrailUsd, 0.8, 3.0, 2),
      beLockBufferUsd: clampServerNumber(
        m2.beLockBufferUsd,
        fallback.meja2Buy.beLockBufferUsd,
        0.0,
        0.8,
        2
      ),
      beTriggerAtrMult: clampServerNumber(
        m2.beTriggerAtrMult,
        fallback.meja2Buy.beTriggerAtrMult ?? 0.45,
        0.3,
        0.9,
        2
      ),
      trailLockFactor: clampServerNumber(
        m2.trailLockFactor,
        fallback.meja2Buy.trailLockFactor ?? 0.4,
        0.25,
        0.65,
        2
      ),
      cutLossDelaySec: Math.round(
        clampServerNumber(m2.cutLossDelaySec, fallback.meja2Buy.cutLossDelaySec, 90, 300, 0)
      ),
      cautionMode: normCaution(m2.cautionMode, fallback.meja2Buy.cautionMode),
      partialTpEnabled:
        typeof m2.partialTpEnabled === 'boolean'
          ? m2.partialTpEnabled
          : fallback.meja2Buy.partialTpEnabled,
      partialTpRMult: clampServerNumber(m2.partialTpRMult, fallback.meja2Buy.partialTpRMult, 0.8, 2.0, 2),
      dynamicAdxTrailEnabled:
        typeof m2.dynamicAdxTrailEnabled === 'boolean'
          ? m2.dynamicAdxTrailEnabled
          : fallback.meja2Buy.dynamicAdxTrailEnabled,
      expansionTrailMult: clampServerNumber(
        m2.expansionTrailMult,
        fallback.meja2Buy.expansionTrailMult,
        1.1,
        2.0,
        2
      ),
      exhaustionTrailMult: clampServerNumber(
        m2.exhaustionTrailMult,
        fallback.meja2Buy.exhaustionTrailMult,
        0.35,
        0.8,
        2
      ),
      minBeHoldSec: Math.round(
        clampServerNumber(m2.minBeHoldSec, fallback.meja2Buy.minBeHoldSec, 30, 300, 0)
      ),
      beHoldMinAdx: clampServerNumber(m2.beHoldMinAdx, fallback.meja2Buy.beHoldMinAdx, 18, 35, 1),
      beHoldMinDiDiff: clampServerNumber(
        m2.beHoldMinDiDiff,
        fallback.meja2Buy.beHoldMinDiDiff,
        2.0,
        8.0,
        1
      ),
      beTrailAuthorityMode: normBeTrailMode(
        m2.beTrailAuthorityMode,
        fallback.meja2Buy.beTrailAuthorityMode
      ),
    },
    meja3Sell: {
      slScaleMult: clampServerNumber(m3.slScaleMult, fallback.meja3Sell.slScaleMult, 0.7, 1.4, 2),
      stepTrailUsd: clampServerNumber(m3.stepTrailUsd, fallback.meja3Sell.stepTrailUsd, 0.8, 3.0, 2),
      beLockBufferUsd: clampServerNumber(
        m3.beLockBufferUsd,
        fallback.meja3Sell.beLockBufferUsd,
        0.0,
        0.8,
        2
      ),
      beTriggerAtrMult: clampServerNumber(
        m3.beTriggerAtrMult,
        fallback.meja3Sell.beTriggerAtrMult ?? 0.45,
        0.3,
        0.9,
        2
      ),
      trailLockFactor: clampServerNumber(
        m3.trailLockFactor,
        fallback.meja3Sell.trailLockFactor ?? 0.4,
        0.25,
        0.65,
        2
      ),
      cutLossDelaySec: Math.round(
        clampServerNumber(m3.cutLossDelaySec, fallback.meja3Sell.cutLossDelaySec, 90, 300, 0)
      ),
      cautionMode: normCaution(m3.cautionMode, fallback.meja3Sell.cautionMode),
      partialTpEnabled:
        typeof m3.partialTpEnabled === 'boolean'
          ? m3.partialTpEnabled
          : fallback.meja3Sell.partialTpEnabled,
      partialTpRMult: clampServerNumber(m3.partialTpRMult, fallback.meja3Sell.partialTpRMult, 0.8, 2.0, 2),
      dynamicAdxTrailEnabled:
        typeof m3.dynamicAdxTrailEnabled === 'boolean'
          ? m3.dynamicAdxTrailEnabled
          : fallback.meja3Sell.dynamicAdxTrailEnabled,
      expansionTrailMult: clampServerNumber(
        m3.expansionTrailMult,
        fallback.meja3Sell.expansionTrailMult,
        1.1,
        2.0,
        2
      ),
      exhaustionTrailMult: clampServerNumber(
        m3.exhaustionTrailMult,
        fallback.meja3Sell.exhaustionTrailMult,
        0.35,
        0.8,
        2
      ),
      minBeHoldSec: Math.round(
        clampServerNumber(m3.minBeHoldSec, fallback.meja3Sell.minBeHoldSec, 30, 300, 0)
      ),
      beHoldMinAdx: clampServerNumber(m3.beHoldMinAdx, fallback.meja3Sell.beHoldMinAdx, 18, 35, 1),
      beHoldMinDiDiff: clampServerNumber(
        m3.beHoldMinDiDiff,
        fallback.meja3Sell.beHoldMinDiDiff,
        2.0,
        8.0,
        1
      ),
      beTrailAuthorityMode: normBeTrailMode(
        m3.beTrailAuthorityMode,
        fallback.meja3Sell.beTrailAuthorityMode
      ),
    },
    meja4Flip: {
      flipEnabled:
        typeof m4.flipEnabled === 'boolean' ? m4.flipEnabled : fallback.meja4Flip.flipEnabled,
      minReversalScore: Math.round(
        clampServerNumber(m4.minReversalScore, fallback.meja4Flip.minReversalScore, 55, 62, 0)
      ),
      flipSlScaleMult: clampServerNumber(
        m4.flipSlScaleMult,
        fallback.meja4Flip.flipSlScaleMult,
        0.8,
        1.25,
        2
      ),
      maxConsecutiveFlips: Math.round(
        clampServerNumber(m4.maxConsecutiveFlips, fallback.meja4Flip.maxConsecutiveFlips, 1, 3, 0)
      ),
    },
    meja5Risk: {
      maxSpreadUsd: clampServerNumber(m5.maxSpreadUsd, fallback.meja5Risk.maxSpreadUsd, 0.35, 1.5, 2),
      // Terkunci 1.00x agar perhitungan Base Modal Manual Scale x3 tidak pernah menyusut secara tidak sengaja
      lotRiskMultiplier: 1.0,
      volatilityGuardAtrMax: safeAtrGuard,
      aPlusLotMultiplier: clampServerNumber(
        m5.aPlusLotMultiplier,
        fallback.meja5Risk.aPlusLotMultiplier,
        1.0,
        2.0,
        2
      ),
      setupQualityMinScore: Math.round(
        clampServerNumber(
          m5.setupQualityMinScore,
          fallback.meja5Risk.setupQualityMinScore,
          75,
          92,
          0
        )
      ),
      adaptiveLotAuthority: normLotAuthority(
        m5.adaptiveLotAuthority,
        fallback.meja5Risk.adaptiveLotAuthority
      ),
    },
    meja6Cleaner: {
      pendingExpiryMinutes: Math.round(
        clampServerNumber(
          m6.pendingExpiryMinutes,
          fallback.meja6Cleaner.pendingExpiryMinutes,
          3,
          10,
          0
        )
      ),
      reanalyzeDelaySec: Math.round(
        clampServerNumber(m6.reanalyzeDelaySec, fallback.meja6Cleaner.reanalyzeDelaySec, 15, 120, 0)
      ),
      preFillCancelStrictness: normStrict(
        m6.preFillCancelStrictness,
        fallback.meja6Cleaner.preFillCancelStrictness
      ),
    },
  };
}

function sanitizeServerCompoundingPlan(
  raw: unknown,
  fallback: CompoundingPlanConfig = DEFAULT_SERVER_COMPOUNDING_PLAN
): CompoundingPlanConfig {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, any>;
  return {
    targetCapitalIdr: Math.round(
      clampServerNumber(src.targetCapitalIdr, fallback.targetCapitalIdr, 1_000_000, 100_000_000_000, 0)
    ),
    startingCapitalIdr: Math.round(
      clampServerNumber(src.startingCapitalIdr, fallback.startingCapitalIdr, 50_000, 10_000_000_000, 0)
    ),
    lotPerMillionIdr: clampServerNumber(src.lotPerMillionIdr, fallback.lotPerMillionIdr, 0.005, 0.2, 3),
    maxRiskPercentPerTrade: clampServerNumber(
      src.maxRiskPercentPerTrade,
      fallback.maxRiskPercentPerTrade,
      1,
      50,
      1
    ),
    enforceRiskCap:
      typeof src.enforceRiskCap === 'boolean' ? src.enforceRiskCap : fallback.enforceRiskCap,
    aPlusBoostEnabled:
      typeof src.aPlusBoostEnabled === 'boolean' ? src.aPlusBoostEnabled : fallback.aPlusBoostEnabled,
    maxAPlusMultiplier: clampServerNumber(
      src.maxAPlusMultiplier,
      fallback.maxAPlusMultiplier,
      1.0,
      2.0,
      2
    ),
    manualLotOverride: clampServerNumber(src.manualLotOverride, fallback.manualLotOverride, 0, 100, 2),
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt.slice(0, 64) : fallback.updatedAt,
  };
}

function sanitizeServerDeskDirectives(
  raw: unknown,
  fallback: DeskDirectivesMap = DEFAULT_DESK_DIRECTIVES
): DeskDirectivesMap {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown, fb: string) =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, 140) : fb;
  return {
    meja1: pick(src.meja1, fallback.meja1),
    meja2: pick(src.meja2, fallback.meja2),
    meja3: pick(src.meja3, fallback.meja3),
    meja4: pick(src.meja4, fallback.meja4),
    meja5: pick(src.meja5, fallback.meja5),
    meja6: pick(src.meja6, fallback.meja6),
  };
}

function sanitizeServerTeamLesson(raw: unknown): TeamLessonRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 64) : '';
  const mistakePattern =
    typeof o.mistakePattern === 'string' ? o.mistakePattern.trim().slice(0, 140) : '';
  const correctiveRule =
    typeof o.correctiveRule === 'string' ? o.correctiveRule.trim().slice(0, 180) : '';
  if (!id || !mistakePattern || !correctiveRule) return null;
  const rawDesk = String(o.deskId || 'ALL').trim().toUpperCase();
  const deskId: TeamLessonDeskScope = isValidTeamDeskIdServer(rawDesk) ? rawDesk : 'ALL';
  const rawSess = String(o.session || 'ALL').trim();
  const session: TradingSessionKey | 'ALL' =
    rawSess === 'Asia' || rawSess === 'London' || rawSess === 'NewYork' ? rawSess : 'ALL';
  const rawSev = String(o.severity || 'MEDIUM').trim().toUpperCase();
  const severity: TeamLessonSeverity = rawSev === 'HIGH' || rawSev === 'LOW' ? rawSev : 'MEDIUM';
  const rawStatus = String(o.status || 'ACTIVE').trim().toUpperCase();
  const status: TeamLessonStatus =
    rawStatus === 'VERIFIED_FIXED' || rawStatus === 'NEEDS_REVISION' ? rawStatus : 'ACTIVE';
  const nowIso = new Date().toISOString();
  return {
    id,
    deskId,
    session,
    mistakePattern,
    rootCause:
      typeof o.rootCause === 'string' && o.rootCause.trim()
        ? o.rootCause.trim().slice(0, 160)
        : mistakePattern,
    correctiveRule,
    severity,
    occurrences: Math.max(1, Math.min(999, Math.round(Number(o.occurrences) || 1))),
    status,
    createdAt:
      typeof o.createdAt === 'string' && o.createdAt.trim()
        ? o.createdAt.trim().slice(0, 64)
        : nowIso,
    lastVerifiedAt:
      typeof o.lastVerifiedAt === 'string' && o.lastVerifiedAt.trim()
        ? o.lastVerifiedAt.trim().slice(0, 64)
        : nowIso,
  };
}

function sanitizeServerRetroEvaluation(raw: unknown): DirectiveRetroEvaluation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, any>;
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 64) : '';
  if (!id) return null;
  const rawVerdict = String(o.verdict || 'NEUTRAL').trim().toUpperCase();
  const verdict: RetroEvalVerdict =
    rawVerdict === 'EFFECTIVE' || rawVerdict === 'INEFFECTIVE' ? rawVerdict : 'NEUTRAL';
  const normWin = (w: any): RetroEvalMetricWindow => ({
    winRatePct: clampServerNumber(w?.winRatePct, 0, 0, 100, 1),
    lossCount: Math.max(0, Math.round(Number(w?.lossCount) || 0)),
    netPnlIdr: Math.round(Number(w?.netPnlIdr) || 0),
    expiredPendingCount: Math.max(0, Math.round(Number(w?.expiredPendingCount) || 0)),
    spreadBlockCount: Math.max(0, Math.round(Number(w?.spreadBlockCount) || 0)),
  });
  return {
    id,
    evaluatedAt:
      typeof o.evaluatedAt === 'string' && o.evaluatedAt.trim()
        ? o.evaluatedAt.trim().slice(0, 64)
        : new Date().toISOString(),
    previousDirectiveId:
      typeof o.previousDirectiveId === 'string' ? o.previousDirectiveId.trim().slice(0, 64) : '',
    verdict,
    beforeMetrics: normWin(o.beforeMetrics),
    afterMetrics: normWin(o.afterMetrics),
    improvedDesks: Array.isArray(o.improvedDesks)
      ? o.improvedDesks.filter((d: unknown): d is TeamDeskId => isValidTeamDeskIdServer(d)).slice(0, 6)
      : [],
    worsenedDesks: Array.isArray(o.worsenedDesks)
      ? o.worsenedDesks.filter((d: unknown): d is TeamDeskId => isValidTeamDeskIdServer(d)).slice(0, 6)
      : [],
    summary: typeof o.summary === 'string' ? o.summary.trim().slice(0, 260) : '',
  };
}

function areTeamDeskParamsEqual(a: TeamDeskParameters, b: TeamDeskParameters): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function computeScaledAdaptiveSlUsd(
  adxM1: number,
  slScaleMult: number = 1.0
): { slUsd: number; tierLabel: string } {
  const base = computeAdaptiveM1SlUsd(adxM1);
  const safeMult = clampServerNumber(slScaleMult, 1.0, 0.7, 1.4, 2);
  const scaled = Math.max(2.5, Math.min(9.0, Number((base.slUsd * safeMult).toFixed(2))));
  return {
    slUsd: scaled,
    tierLabel: safeMult === 1.0 ? base.tierLabel : `${base.tierLabel} · x${safeMult.toFixed(2)}`,
  };
}

function buildSideSlRiskForensics(
  side: 'BUY' | 'SELL',
  sideTrades: any[],
  avgRunnerCapturePct: number,
  cutLossOpsCount: number
): SlRiskSideForensics {
  let slPlusWinCount = 0;
  let slBeCount = 0;
  let slMinusLossCount = 0;
  let quickSlMinusCount = 0;
  let winPnlSum = 0;
  let lossPnlSum = 0;
  let maxWinPnlIdr = 0;
  let maxLossPnlIdr = 0;

  for (const t of sideTrades) {
    const st = String(t?.status || '').toUpperCase();
    const pnl = Number(t?.pnlIdr) || 0;
    const notes = String(t?.notes || '').toUpperCase();
    if (st === 'WIN') {
      slPlusWinCount += 1;
      winPnlSum += Math.max(0, pnl);
      if (pnl > maxWinPnlIdr) maxWinPnlIdr = Math.round(pnl);
    } else if (st === 'BE') {
      slBeCount += 1;
    } else if (st === 'LOSS') {
      slMinusLossCount += 1;
      const absLoss = Math.abs(pnl);
      lossPnlSum += absLoss;
      if (absLoss > maxLossPnlIdr) maxLossPnlIdr = Math.round(absLoss);
      if (notes.includes('AUTO-CLOSE') || notes.includes('3M') || notes.includes('CEPAT')) {
        quickSlMinusCount += 1;
      }
    }
  }

  const totalTrades = slPlusWinCount + slBeCount + slMinusLossCount;
  const avgWinPnlIdr = slPlusWinCount > 0 ? Math.round(winPnlSum / slPlusWinCount) : 0;
  const avgLossPnlIdr = slMinusLossCount > 0 ? Math.round(lossPnlSum / slMinusLossCount) : 0;
  const profitToLossRatio =
    avgLossPnlIdr > 0
      ? Number((avgWinPnlIdr / avgLossPnlIdr).toFixed(2))
      : avgWinPnlIdr > 0
        ? 2.0
        : 0;
  const nonLossCount = slPlusWinCount + slBeCount;
  const bePrematureRatePct = nonLossCount > 0 ? Math.round((slBeCount / nonLossCount) * 100) : 0;

  let diagnosis: SlRiskDiagnosisCode = 'HEALTHY';
  let diagnosisSummary = `Profil ${side} seimbang: SL+ ${slPlusWinCount}x, SL BE ${slBeCount}x, SL- ${slMinusLossCount}x.`;

  if (totalTrades < 2) {
    diagnosis = 'INSUFFICIENT_DATA';
    diagnosisSummary = `Sampel ${side} masih awal (${totalTrades} trade) — gunakan koridor baseline adaptif.`;
  } else if (slBeCount >= 2 && bePrematureRatePct >= 45) {
    diagnosis = 'BE_TOO_EARLY';
    diagnosisSummary = `BE dini tinggi (${slBeCount}/${nonLossCount} = ${bePrematureRatePct}%) — longgarkan beTriggerAtrMult / minBeHoldSec agar posisi tidak terlempar impas terlalu cepat.`;
  } else if (slPlusWinCount >= 2 && avgRunnerCapturePct > 0 && avgRunnerCapturePct < 45) {
    diagnosis = 'SL_PLUS_LEAKING_PROFIT';
    diagnosisSummary = `Tangkapan puncak profit SL+ rendah (${avgRunnerCapturePct}%) — rapatkan stepTrailUsd / naikkan trailLockFactor atau exhaustionTrailMult.`;
  } else if (
    slMinusLossCount >= 2 &&
    (quickSlMinusCount >= 2 || (cutLossOpsCount >= 2 && avgLossPnlIdr > 0 && profitToLossRatio < 0.85))
  ) {
    diagnosis = quickSlMinusCount >= 2 ? 'SL_MINUS_TOO_TIGHT' : 'SL_MINUS_HEAVY_LOSS';
    diagnosisSummary =
      diagnosis === 'SL_MINUS_TOO_TIGHT'
        ? `Cut-loss SL- cepat berulang (${quickSlMinusCount}x) — evaluasi ruang napas slScaleMult / cutLossDelaySec atau kualitas entry.`
        : `Rata-rata rugi SL- (Rp ${avgLossPnlIdr.toLocaleString('id-ID')}) lebih berat dari rata-rata profit SL+ (Rp ${avgWinPnlIdr.toLocaleString('id-ID')}) — ketatkan slScaleMult atau perkuat mode kehati-hatian.`;
  } else if (slMinusLossCount >= 2 && avgWinPnlIdr > 0 && profitToLossRatio < 0.85) {
    diagnosis = 'SL_MINUS_HEAVY_LOSS';
    diagnosisSummary = `Rasio profit/loss ${side} rendah (${profitToLossRatio}x) — ketatkan SL- atau biarkan runner SL+ berjalan lebih lebar saat ekspansi.`;
  }

  return {
    side,
    totalTrades,
    slPlusWinCount,
    slBeCount,
    slMinusLossCount,
    quickSlMinusCount,
    avgWinPnlIdr,
    avgLossPnlIdr,
    maxWinPnlIdr,
    maxLossPnlIdr,
    profitToLossRatio,
    bePrematureRatePct,
    avgRunnerCapturePct,
    diagnosis,
    diagnosisSummary,
  };
}

function recordTeamSpreadSample(spreadUsd: number): void {
  if (!Number.isFinite(spreadUsd) || spreadUsd <= 0) return;
  teamOpsCounters.spreadSampleSum = Number((teamOpsCounters.spreadSampleSum + spreadUsd).toFixed(4));
  teamOpsCounters.spreadSampleCount += 1;
  if (spreadUsd > teamOpsCounters.maxObservedSpreadUsd) {
    teamOpsCounters.maxObservedSpreadUsd = Number(spreadUsd.toFixed(2));
  }
  teamOpsCounters.updatedAt = new Date().toISOString();
}

function buildCombinedTeamTelemetry(rawTrades: any[] = []): TeamMistakeTelemetry {
  const closed = Array.isArray(rawTrades)
    ? rawTrades
        .filter((t) => t && (t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE'))
        .sort((a, b) => {
          const da = String(a?.date || '');
          const db = String(b?.date || '');
          return db > da ? 1 : db < da ? -1 : 0;
        })
    : [];
  const recent = closed.slice(0, 20);
  let ocoWin = 0;
  let ocoLoss = 0;
  let quickLoss = 0;
  let buyWin = 0;
  let buyBe = 0;
  let buyLoss = 0;
  let buyPnl = 0;
  let sellWin = 0;
  let sellBe = 0;
  let sellLoss = 0;
  let sellPnl = 0;
  let flipWin = 0;
  let flipLoss = 0;
  let flipExec = 0;
  let flipPnl = 0;
  let lossStreak = 0;
  let streakBroken = false;

  for (const t of recent) {
    const status = String(t.status || '').toUpperCase();
    const dir = String(t.direction || '').toUpperCase();
    const notes = String(t.notes || '').toUpperCase();
    const divRef = String(t.divisionRef || '').toUpperCase();
    const isFlip = notes.includes('FLIP') || divRef.includes('FLIP') || divRef.includes('MEJA 4');
    const pnlIdr = Number(t.pnlIdr) || 0;

    if (!streakBroken) {
      if (status === 'LOSS') lossStreak += 1;
      else streakBroken = true;
    }

    if (isFlip) {
      flipExec += 1;
      flipPnl += pnlIdr;
      if (status === 'WIN') flipWin += 1;
      else if (status === 'LOSS') flipLoss += 1;
    } else {
      if (status === 'WIN') ocoWin += 1;
      else if (status === 'LOSS') {
        ocoLoss += 1;
        if (notes.includes('AUTO-CLOSE') || notes.includes('3M') || notes.includes('CEPAT')) {
          quickLoss += 1;
        }
      }
    }

    if (dir === 'BUY') {
      buyPnl += pnlIdr;
      if (status === 'WIN') buyWin += 1;
      else if (status === 'BE') buyBe += 1;
      else if (status === 'LOSS') buyLoss += 1;
    } else if (dir === 'SELL') {
      sellPnl += pnlIdr;
      if (status === 'WIN') sellWin += 1;
      else if (status === 'BE') sellBe += 1;
      else if (status === 'LOSS') sellLoss += 1;
    }
  }

  const buyTotal = buyWin + buyBe + buyLoss;
  const sellTotal = sellWin + sellBe + sellLoss;
  const avgSpread =
    teamOpsCounters.spreadSampleCount > 0
      ? Number((teamOpsCounters.spreadSampleSum / teamOpsCounters.spreadSampleCount).toFixed(2))
      : 0;

  return {
    meja1: {
      ocoPlaced: teamOpsCounters.ocoPlaced,
      rollbackCount: teamOpsCounters.rollbackCount,
      biasConflictBlocks: teamOpsCounters.biasConflictBlocks,
      quickLossUnder3m: quickLoss,
      ocoLossCount: ocoLoss,
      ocoWinCount: ocoWin,
      reanchorCount: teamOpsCounters.reanchorCount,
      swingSnapPlaced: teamOpsCounters.swingSnapPlaced,
    },
    meja2: {
      totalTrades: buyTotal,
      winCount: buyWin,
      beCount: buyBe,
      lossCount: buyLoss,
      winRatePct: buyTotal > 0 ? Math.round((buyWin / buyTotal) * 100) : 0,
      cutLossMinusCount: teamOpsCounters.buyCutLossMinusCount,
      netPnlIdr: Math.round(buyPnl),
      partialTpCount: teamOpsCounters.buyPartialTpCount,
      avgRunnerCapturePct:
        teamOpsCounters.buyRunnerCaptureCount > 0
          ? Math.round(teamOpsCounters.buyRunnerCaptureSum / teamOpsCounters.buyRunnerCaptureCount)
          : 0,
    },
    meja3: {
      totalTrades: sellTotal,
      winCount: sellWin,
      beCount: sellBe,
      lossCount: sellLoss,
      winRatePct: sellTotal > 0 ? Math.round((sellWin / sellTotal) * 100) : 0,
      cutLossMinusCount: teamOpsCounters.sellCutLossMinusCount,
      netPnlIdr: Math.round(sellPnl),
      partialTpCount: teamOpsCounters.sellPartialTpCount,
      avgRunnerCapturePct:
        teamOpsCounters.sellRunnerCaptureCount > 0
          ? Math.round(teamOpsCounters.sellRunnerCaptureSum / teamOpsCounters.sellRunnerCaptureCount)
          : 0,
    },
    meja4: {
      flipExecuted: Math.max(flipExec, teamOpsCounters.flipExecutedOps),
      flipWinCount: flipWin,
      flipLossCount: flipLoss,
      flipBlockedNoReversal: teamOpsCounters.flipBlockedNoReversal,
      flipVetoedByAi: teamOpsCounters.flipVetoedByAi ?? 0,
      consecutiveFlipCount: teamOpsCounters.consecutiveFlipCount,
      netPnlIdr: Math.round(flipPnl),
    },
    meja5: {
      spreadBlockCount: teamOpsCounters.spreadBlockCount,
      maxObservedSpreadUsd: teamOpsCounters.maxObservedSpreadUsd,
      avgObservedSpreadUsd: avgSpread,
      brokerErrorCount: teamOpsCounters.brokerErrorCount,
      currentLossStreak: lossStreak,
    },
    meja6: {
      expiredPendingCount: teamOpsCounters.expiredPendingCount,
      preFillCancelCount: teamOpsCounters.preFillCancelCount,
      reanalyzeCycles: teamOpsCounters.reanalyzeCycles,
    },
    slRiskForensics: {
      buy: buildSideSlRiskForensics(
        'BUY',
        recent.filter((t) => String(t?.direction || '').toUpperCase() === 'BUY'),
        teamOpsCounters.buyRunnerCaptureCount > 0
          ? Math.round(teamOpsCounters.buyRunnerCaptureSum / teamOpsCounters.buyRunnerCaptureCount)
          : 0,
        teamOpsCounters.buyCutLossMinusCount
      ),
      sell: buildSideSlRiskForensics(
        'SELL',
        recent.filter((t) => String(t?.direction || '').toUpperCase() === 'SELL'),
        teamOpsCounters.sellRunnerCaptureCount > 0
          ? Math.round(teamOpsCounters.sellRunnerCaptureSum / teamOpsCounters.sellRunnerCaptureCount)
          : 0,
        teamOpsCounters.sellCutLossMinusCount
      ),
      combinedWinCount: buyWin + sellWin,
      combinedBeCount: buyBe + sellBe,
      combinedLossCount: buyLoss + sellLoss,
      updatedAt: teamOpsCounters.updatedAt || new Date().toISOString(),
    },
    updatedAt: teamOpsCounters.updatedAt || new Date().toISOString(),
  };
}

function buildRetroEvaluationComparison(
  telemetry: TeamMistakeTelemetry,
  winRatePct: number,
  lossCount: number,
  netPnlIdr: number,
  prevDirectiveId: string
): {
  currentMetrics: RetroEvalMetricWindow;
  currentDeskLosses: Record<TeamDeskId, number>;
  autoRetro: DirectiveRetroEvaluation | null;
} {
  const currentMetrics: RetroEvalMetricWindow = {
    winRatePct: Math.round(winRatePct),
    lossCount,
    netPnlIdr: Math.round(netPnlIdr),
    expiredPendingCount: telemetry.meja6.expiredPendingCount,
    spreadBlockCount: telemetry.meja5.spreadBlockCount,
  };
  const currentDeskLosses: Record<TeamDeskId, number> = {
    MEJA_1: telemetry.meja1.ocoLossCount + telemetry.meja1.rollbackCount,
    MEJA_2: telemetry.meja2.lossCount + telemetry.meja2.cutLossMinusCount,
    MEJA_3: telemetry.meja3.lossCount + telemetry.meja3.cutLossMinusCount,
    MEJA_4: telemetry.meja4.flipLossCount,
    MEJA_5: telemetry.meja5.brokerErrorCount,
    MEJA_6: telemetry.meja6.expiredPendingCount + telemetry.meja6.preFillCancelCount,
  };

  if (!lastDirectiveBaseline) {
    return { currentMetrics, currentDeskLosses, autoRetro: null };
  }

  const before = lastDirectiveBaseline.metrics;
  const improvedDesks: TeamDeskId[] = [];
  const worsenedDesks: TeamDeskId[] = [];
  (['MEJA_1', 'MEJA_2', 'MEJA_3', 'MEJA_4', 'MEJA_5', 'MEJA_6'] as TeamDeskId[]).forEach((desk) => {
    const prevErr = lastDirectiveBaseline!.deskLossCounts[desk] ?? 0;
    const currErr = currentDeskLosses[desk] ?? 0;
    if (currErr < prevErr) improvedDesks.push(desk);
    else if (currErr > prevErr) worsenedDesks.push(desk);
  });

  let verdict: RetroEvalVerdict = 'NEUTRAL';
  if (
    (currentMetrics.winRatePct > before.winRatePct && currentMetrics.netPnlIdr >= before.netPnlIdr) ||
    (currentMetrics.lossCount < before.lossCount && currentMetrics.netPnlIdr >= before.netPnlIdr)
  ) {
    verdict = 'EFFECTIVE';
  } else if (
    currentMetrics.lossCount > before.lossCount ||
    currentMetrics.netPnlIdr < before.netPnlIdr - 1000
  ) {
    verdict = 'INEFFECTIVE';
  }

  const summary =
    verdict === 'EFFECTIVE'
      ? `Arahan sebelumnya EFEKTIF: Win Rate ${before.winRatePct}% -> ${currentMetrics.winRatePct}%, Loss ${before.lossCount} -> ${currentMetrics.lossCount}.`
      : verdict === 'INEFFECTIVE'
        ? `Arahan sebelumnya KURANG EFEKTIF: Loss ${before.lossCount} -> ${currentMetrics.lossCount}, Net PnL Rp ${before.netPnlIdr} -> Rp ${currentMetrics.netPnlIdr}. Perlu revisi taktik tim.`
        : `Arahan sebelumnya NETRAL: Win Rate ${before.winRatePct}% -> ${currentMetrics.winRatePct}%, memantau konsistensi tim Meja 1–6.`;

  return {
    currentMetrics,
    currentDeskLosses,
    autoRetro: {
      id: `RETRO-${Date.now()}`,
      evaluatedAt: new Date().toISOString(),
      previousDirectiveId: prevDirectiveId || lastDirectiveBaseline.directiveId,
      verdict,
      beforeMetrics: before,
      afterMetrics: currentMetrics,
      improvedDesks,
      worsenedDesks,
      summary,
    },
  };
}

function detectAffectedDesks(
  prevTeam: TeamDeskParameters,
  nextTeam: TeamDeskParameters,
  prevSess: AllSessionOcoParams,
  nextSess: AllSessionOcoParams,
  prevModes: AllSessionOrderModes,
  nextModes: AllSessionOrderModes,
  prevOps: AllSessionAdxOperators,
  nextOps: AllSessionAdxOperators,
  prevBias: AllSessionBiasMandates,
  nextBias: AllSessionBiasMandates,
  telemetry: TeamMistakeTelemetry
): TeamDeskId[] {
  const affected = new Set<TeamDeskId>();
  if (
    JSON.stringify(prevTeam.meja1Oco) !== JSON.stringify(nextTeam.meja1Oco) ||
    !areSessionOcoParamsEqual(prevSess, nextSess) ||
    !areSessionOrderModesEqual(prevModes, nextModes) ||
    !areSessionAdxOperatorsEqual(prevOps, nextOps) ||
    !areSessionBiasMandatesEqual(prevBias, nextBias) ||
    telemetry.meja1.ocoLossCount > 0
  ) {
    affected.add('MEJA_1');
  }
  if (
    JSON.stringify(prevTeam.meja2Buy) !== JSON.stringify(nextTeam.meja2Buy) ||
    telemetry.meja2.lossCount > 0
  ) {
    affected.add('MEJA_2');
  }
  if (
    JSON.stringify(prevTeam.meja3Sell) !== JSON.stringify(nextTeam.meja3Sell) ||
    telemetry.meja3.lossCount > 0
  ) {
    affected.add('MEJA_3');
  }
  if (
    JSON.stringify(prevTeam.meja4Flip) !== JSON.stringify(nextTeam.meja4Flip) ||
    telemetry.meja4.flipLossCount > 0
  ) {
    affected.add('MEJA_4');
  }
  if (
    JSON.stringify(prevTeam.meja5Risk) !== JSON.stringify(nextTeam.meja5Risk) ||
    telemetry.meja5.brokerErrorCount > 0
  ) {
    affected.add('MEJA_5');
  }
  if (
    JSON.stringify(prevTeam.meja6Cleaner) !== JSON.stringify(nextTeam.meja6Cleaner) ||
    telemetry.meja6.expiredPendingCount > 0 ||
    telemetry.meja6.preFillCancelCount > 0
  ) {
    affected.add('MEJA_6');
  }
  if (affected.size === 0) {
    affected.add('MEJA_1');
    affected.add('MEJA_4');
  }
  return Array.from(affected);
}

function sanitizeServerOrderMode(raw: unknown): OcoOrderMode {
  return String(raw || '').trim().toUpperCase() === 'LIMIT' ? 'LIMIT' : 'STOP';
}

function sanitizeServerAllSessionOrderModes(raw: unknown): AllSessionOrderModes {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<TradingSessionKey | 'NY', unknown>>;
  return {
    Asia: sanitizeServerOrderMode(src.Asia),
    London: sanitizeServerOrderMode(src.London),
    NewYork: sanitizeServerOrderMode(src.NewYork ?? src.NY),
  };
}

function areSessionOrderModesEqual(a?: AllSessionOrderModes | null, b?: AllSessionOrderModes | null): boolean {
  if (!a || !b) return false;
  return a.Asia === b.Asia && a.London === b.London && a.NewYork === b.NewYork;
}

function sanitizeServerAdxOperator(raw: unknown, fallback: AdxOperator = 'GTE'): AdxOperator {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'LTE' || upper === '<=' || upper === '≤') return 'LTE';
  if (upper === 'GTE' || upper === '>=' || upper === '≥') return 'GTE';
  return fallback;
}

function sanitizeServerAllSessionAdxOperators(
  raw: unknown,
  fallback: AllSessionAdxOperators = DEFAULT_SESSION_ADX_OPERATORS
): AllSessionAdxOperators {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<TradingSessionKey | 'NY', unknown>>;
  return {
    Asia: sanitizeServerAdxOperator(src.Asia, fallback.Asia),
    London: sanitizeServerAdxOperator(src.London, fallback.London),
    NewYork: sanitizeServerAdxOperator(src.NewYork ?? src.NY, fallback.NewYork),
  };
}

function areSessionAdxOperatorsEqual(
  a?: AllSessionAdxOperators | null,
  b?: AllSessionAdxOperators | null
): boolean {
  if (!a || !b) return false;
  return a.Asia === b.Asia && a.London === b.London && a.NewYork === b.NewYork;
}

function sanitizeServerBiasMandate(raw: unknown, fallback: BiasMandate = 'AUTO_6TF'): BiasMandate {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'BULLISH_ONLY' || upper === 'BULLISH' || upper === 'BUY_ONLY') return 'BULLISH_ONLY';
  if (upper === 'BEARISH_ONLY' || upper === 'BEARISH' || upper === 'SELL_ONLY') return 'BEARISH_ONLY';
  if (upper === 'HOLD' || upper === 'NEUTRAL' || upper === 'PAUSE') return 'HOLD';
  if (upper === 'AUTO_6TF' || upper === 'AUTO') return 'AUTO_6TF';
  return fallback;
}

function sanitizeServerAllSessionBiasMandates(
  raw: unknown,
  fallback: AllSessionBiasMandates = DEFAULT_SESSION_BIAS_MANDATES
): AllSessionBiasMandates {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<TradingSessionKey | 'NY', unknown>>;
  return {
    Asia: sanitizeServerBiasMandate(src.Asia, fallback.Asia),
    London: sanitizeServerBiasMandate(src.London, fallback.London),
    NewYork: sanitizeServerBiasMandate(src.NewYork ?? src.NY, fallback.NewYork),
  };
}

/**
 * Larangan mutlak prediksi bias sebelum sesi dimulai:
 * Hanya sesi yang sedang aktif saat ini yang boleh memegang mandat bias live;
 * sesi lain yang belum mulai / telah selesai WAJIB berstatus 'AUTO_6TF'.
 */
function enforceServerActiveSessionBiasMandates(
  mandates: AllSessionBiasMandates,
  activeSession: TradingSessionKey
): AllSessionBiasMandates {
  return {
    Asia: activeSession === 'Asia' ? sanitizeServerBiasMandate(mandates.Asia, 'AUTO_6TF') : 'AUTO_6TF',
    London: activeSession === 'London' ? sanitizeServerBiasMandate(mandates.London, 'AUTO_6TF') : 'AUTO_6TF',
    NewYork: activeSession === 'NewYork' ? sanitizeServerBiasMandate(mandates.NewYork, 'AUTO_6TF') : 'AUTO_6TF',
  };
}

function areSessionBiasMandatesEqual(
  a?: AllSessionBiasMandates | null,
  b?: AllSessionBiasMandates | null
): boolean {
  if (!a || !b) return false;
  return a.Asia === b.Asia && a.London === b.London && a.NewYork === b.NewYork;
}

function areSessionOcoParamsEqual(a?: AllSessionOcoParams | null, b?: AllSessionOcoParams | null): boolean {
  if (!a || !b) return false;
  const sessions: TradingSessionKey[] = ['Asia', 'London', 'NewYork'];
  const fields: Array<keyof SessionOcoParams> = [
    'adxH4',
    'adxH1',
    'adxM30',
    'adxM15',
    'adxM5',
    'adxM1',
    'diffH4',
    'diffH1',
    'diffM30',
    'diffM15',
    'diffM5',
    'diffM1',
    'minScore',
    'atrMult',
  ];
  return sessions.every((s) => fields.every((f) => Number(a[s]?.[f]) === Number(b[s]?.[f])));
}

function getServerTimeZoneClockParts(
  date: Date,
  timeZone: string
): { hour: number; minute: number; label: string; offsetMinutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const getNum = (t: string, fb = 0) => {
    const v = Number(parts.find((p) => p.type === t)?.value);
    return Number.isFinite(v) ? v : fb;
  };
  const year = getNum('year', date.getUTCFullYear());
  const month = getNum('month', date.getUTCMonth() + 1);
  const day = getNum('day', date.getUTCDate());
  const hourRaw = getNum('hour', 0);
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const minute = getNum('minute', 0);
  const second = getNum('second', 0);
  const asUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetMinutes = Math.round((asUtcMs - date.getTime()) / 60000);
  const label = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { hour, minute, label, offsetMinutes };
}

function formatServerWitaHourRange(startHourWita: number, endHourWita: number): string {
  const fmt = (h: number) => {
    const norm = ((h % 24) + 24) % 24;
    const hh = Math.floor(norm);
    const mm = Math.round((norm - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  };
  return `${fmt(startHourWita)}-${fmt(endHourWita)} WITA`;
}

function getServerGlobalSessionClock(date: Date = new Date()): GlobalSessionClockSnapshot {
  const tokyo = getServerTimeZoneClockParts(date, 'Asia/Tokyo');
  const london = getServerTimeZoneClockParts(date, 'Europe/London');
  const ny = getServerTimeZoneClockParts(date, 'America/New_York');
  const wita = getServerTimeZoneClockParts(date, 'Asia/Makassar');

  const londonDstActive = london.offsetMinutes >= 30;
  const londonTzAbbr: 'BST' | 'GMT' = londonDstActive ? 'BST' : 'GMT';

  const newYorkDstActive = ny.offsetMinutes >= -270;
  const newYorkTzAbbr: 'EDT' | 'EST' = newYorkDstActive ? 'EDT' : 'EST';

  const londonStartWita = londonDstActive ? 15 : 16;
  const londonEndWita = londonDstActive ? 23.5 : 0.5;
  const nyStartWita = newYorkDstActive ? 20 : 21;
  const nyEndWita = newYorkDstActive ? 5 : 6;

  const londonMins = london.hour * 60 + london.minute;
  const nyMins = ny.hour * 60 + ny.minute;
  const tokyoMins = tokyo.hour * 60 + tokyo.minute;

  const isLondonOpen = londonMins >= 8 * 60 && londonMins < 16 * 60 + 30;
  const isNyOpen = nyMins >= 8 * 60 && nyMins < 17 * 60;
  const isAsiaOpen = tokyoMins >= 9 * 60 && tokyoMins < 17 * 60;

  const isLondonNyOverlap = isLondonOpen && isNyOpen;
  const isAsiaLondonOverlap = isAsiaOpen && isLondonOpen;

  let activeSession: TradingSessionKey = 'Asia';
  if (isNyOpen) {
    activeSession = 'NewYork';
  } else if (isLondonOpen) {
    activeSession = 'London';
  } else {
    const witaHr = wita.hour + wita.minute / 60;
    if (witaHr >= nyStartWita || witaHr < nyEndWita) {
      activeSession = 'NewYork';
    } else if (witaHr >= londonStartWita && witaHr < nyStartWita) {
      activeSession = 'London';
    } else {
      activeSession = 'Asia';
    }
  }

  const sessionWindowsWita: Record<TradingSessionKey, string> = {
    Asia: formatServerWitaHourRange(8, londonStartWita),
    London: formatServerWitaHourRange(londonStartWita, londonEndWita),
    NewYork: formatServerWitaHourRange(nyStartWita, nyEndWita),
  };

  const seasonSummary = `London ${londonTzAbbr} (${londonDstActive ? 'Summer DST' : 'Winter STD'}) · NY ${newYorkTzAbbr} (${newYorkDstActive ? 'Summer DST' : 'Winter STD'})${isLondonNyOverlap ? ' · OVERLAP LONDON-NY' : ''}`;

  return {
    activeSession,
    isLondonNyOverlap,
    isAsiaLondonOverlap,
    londonDstActive,
    londonTzAbbr,
    newYorkDstActive,
    newYorkTzAbbr,
    tokyoTimeLabel: `${tokyo.label} JST`,
    londonTimeLabel: `${london.label} ${londonTzAbbr}`,
    newYorkTimeLabel: `${ny.label} ${newYorkTzAbbr}`,
    witaTimeLabel: `${wita.label} WITA`,
    sessionWindowsWita,
    seasonSummary,
  };
}

function getWitaTradingSession(date: Date = new Date()): TradingSessionKey {
  return getServerGlobalSessionClock(date).activeSession;
}

/**
 * Returns the exact epoch ms when the currently active WITA trading session began,
 * strictly aligned with getServerGlobalSessionClock (Asia / London / NewYork with DST).
 */
function getCurrentWitaSessionStartMs(
  activeSession: TradingSessionKey,
  nowMs: number = Date.now()
): number {
  const clock = getServerGlobalSessionClock(new Date(nowMs));
  const witaOffsetMs = 8 * 3600_000;
  const dayMs = 24 * 3600_000;
  const witaMsSinceMidnight = (((nowMs + witaOffsetMs) % dayMs) + dayMs) % dayMs;
  const witaMidnightUtcMs = nowMs - witaMsSinceMidnight;
  const witaHourNow = witaMsSinceMidnight / 3600_000;

  const londonStartWita = clock.londonDstActive ? 15 : 16;
  const nyStartWita = clock.newYorkDstActive ? 20 : 21;
  const nyEndWita = clock.newYorkDstActive ? 5 : 6;

  let startUtcMs: number;
  if (activeSession === 'London') {
    startUtcMs =
      witaHourNow >= londonStartWita
        ? witaMidnightUtcMs + londonStartWita * 3600_000
        : witaMidnightUtcMs - dayMs + londonStartWita * 3600_000;
  } else if (activeSession === 'NewYork') {
    startUtcMs =
      witaHourNow >= nyStartWita
        ? witaMidnightUtcMs + nyStartWita * 3600_000
        : witaMidnightUtcMs - dayMs + nyStartWita * 3600_000;
  } else {
    // Asia session begins after NY close (05:00/06:00 WITA) up to London open (15:00/16:00 WITA)
    startUtcMs =
      witaHourNow >= nyEndWita
        ? witaMidnightUtcMs + nyEndWita * 3600_000
        : witaMidnightUtcMs - dayMs + nyEndWita * 3600_000;
  }

  // Allow 60s clock-skew grace at the session boundary
  return startUtcMs - 60_000;
}

/**
 * AI-Driven DST Session Bias Filter:
 * Automatically detects the DST-adjusted market session (Asia / London / London-NY Overlap / NewYork)
 * and evaluates pure Wilder ADX(14), DMS (+DI/-DI), DI_Diff + OHLC Market Structure (HH/HL/LH/LL,
 * BOS/CHoCH, SBR/RBS, RBR/DBD, RBD/DBR) to prioritize session-native momentum structures and filter
 * the active Bias Mandate & OCO leg distances.
 */
function applyAiSessionBiasFilterToEval<
  T extends {
    topDown: TopDownMomentumSummary;
    biasMandate: BiasMandate;
    effectiveBias: EffectiveDirectionalBias;
    biasAlignmentStatus: 'ALIGNED' | 'CONFLICT' | 'HOLD';
    ocoBracketPairLabel: string;
    priorityLeg: PriorityLeg;
    limitLegDistanceUsd: number;
    stopLegDistanceUsd: number;
    buyStopDistanceUsd: number;
    sellStopDistanceUsd: number;
    entryAllowed: boolean;
    antiFakeoutReason: string;
    antiFakeoutShortLabel: string;
  }
>(params: {
  evalResult: T;
  marketStructure: MarketStructureSnapshot;
  sessionClock: GlobalSessionClockSnapshot;
  filterMode: SessionBiasFilterMode;
  momentumMeta?: {
    adxM15?: number;
    adxM15Slope?: number;
    adxM5?: number;
    adxM5Slope?: number;
  };
}): T & { sessionBiasFilter: AiSessionBiasFilterSnapshot } {
  const { evalResult, marketStructure, sessionClock, filterMode, momentumMeta } = params;
  const td = evalResult.topDown;
  const rawBiasMandate = evalResult.biasMandate;
  const detectedSession = sessionClock.activeSession;
  const isLondonNyOverlap = sessionClock.isLondonNyOverlap;
  const isAsiaLondonOverlap = sessionClock.isAsiaLondonOverlap;

  // 1. Classify DST-adjusted Session Momentum Regime
  let regimeKey: SessionMomentumRegimeKey = 'ASIA_BASE_RETEST';
  let regimeLabel = 'Asia Base & SBR/RBS Retest';
  let prioritizedStructures: string[] = [
    'SBR/RBS Retest',
    'RBR/DBD Base',
    'Protected HL/LH Pullback',
    'Confluence Zona H1/M15',
  ];

  if (isLondonNyOverlap) {
    regimeKey = 'LONDON_NY_OVERLAP_EXPANSION';
    regimeLabel = 'London–NY Overlap Peak Expansion';
    prioritizedStructures = [
      'BOS Breakout Expansion',
      'HH/HL atau LH/LL Multi-TF (≥4/6 TF)',
      'ADX Slope + DI_Diff Surge',
      'RBR/DBD Momentum Continuation',
    ];
  } else if (detectedSession === 'London') {
    regimeKey = 'LONDON_BREAKOUT_BOS';
    regimeLabel = isAsiaLondonOverlap
      ? 'London Open Sweep & BOS Breakout'
      : 'London Directional BOS Breakout';
    prioritizedStructures = [
      'BOS Breakout',
      'HH/HL atau LH/LL Continuation',
      'RBR/DBD Impulse',
      'ADX M15/M5 Rising Slope',
    ];
  } else if (detectedSession === 'NewYork') {
    regimeKey = 'NEWYORK_CONTINUATION_REVERSAL';
    regimeLabel = 'NY Continuation & CHoCH Sweep';
    prioritizedStructures = [
      'NY Trend Continuation (BOS)',
      'CHoCH / RBD-DBR Reversal Sweep',
      'SBR/RBS Retest',
      'M5/M1 DI_Diff Confirmation',
    ];
  }

  const dstAdjustedLabel = isLondonNyOverlap
    ? `Overlap London ${sessionClock.londonTzAbbr} (${sessionClock.londonDstActive ? 'DST' : 'STD'}) × NY ${sessionClock.newYorkTzAbbr} (${sessionClock.newYorkDstActive ? 'DST' : 'STD'})`
    : detectedSession === 'London'
      ? `London ${sessionClock.londonTzAbbr} (${sessionClock.londonDstActive ? 'Summer DST' : 'Winter STD'}) · ${sessionClock.sessionWindowsWita.London}`
      : detectedSession === 'NewYork'
        ? `New York ${sessionClock.newYorkTzAbbr} (${sessionClock.newYorkDstActive ? 'Summer DST' : 'Winter STD'}) · ${sessionClock.sessionWindowsWita.NewYork}`
        : `Asia Tokyo JST · ${sessionClock.sessionWindowsWita.Asia} (London ${sessionClock.londonTzAbbr}/${sessionClock.newYorkTzAbbr})`;

  // 2. Inspect pure Wilder ADX/DMS + OHLC Market Structure signals
  const tfH1 = marketStructure.timeframes.H1;
  const tfM15 = marketStructure.timeframes.M15;
  const tfM5 = marketStructure.timeframes.M5;
  const tfM1 = marketStructure.timeframes.M1;

  const targetDir: 'BULLISH' | 'BEARISH' | 'NONE' =
    evalResult.effectiveBias === 'BULLISH' || evalResult.effectiveBias === 'BEARISH'
      ? evalResult.effectiveBias
      : td.consensusBias === 'BULLISH' || td.consensusBias === 'BEARISH'
        ? td.consensusBias
        : 'NONE';

  const hasAlignedBos =
    targetDir === 'BULLISH'
      ? tfH1.trendStructure === 'BOS_BULL' ||
        tfM15.trendStructure === 'BOS_BULL' ||
        tfM5.trendStructure === 'BOS_BULL'
      : targetDir === 'BEARISH'
        ? tfH1.trendStructure === 'BOS_BEAR' ||
          tfM15.trendStructure === 'BOS_BEAR' ||
          tfM5.trendStructure === 'BOS_BEAR'
        : false;

  const hasAlignedChoch =
    targetDir === 'BULLISH'
      ? tfM15.trendStructure === 'CHOCH_BULL' ||
        tfM5.trendStructure === 'CHOCH_BULL' ||
        tfM1.trendStructure === 'CHOCH_BULL'
      : targetDir === 'BEARISH'
        ? tfM15.trendStructure === 'CHOCH_BEAR' ||
          tfM5.trendStructure === 'CHOCH_BEAR' ||
          tfM1.trendStructure === 'CHOCH_BEAR'
        : false;

  const hasAlignedSwingSeq =
    targetDir === 'BULLISH'
      ? tfH1.swingSequence === 'HH_HL' || tfM15.swingSequence === 'HH_HL' || tfM5.swingSequence === 'HH_HL'
      : targetDir === 'BEARISH'
        ? tfH1.swingSequence === 'LH_LL' || tfM15.swingSequence === 'LH_LL' || tfM5.swingSequence === 'LH_LL'
        : false;

  const hasCounterStructure =
    targetDir !== 'NONE' &&
    marketStructure.structureBias !== 'NEUTRAL' &&
    marketStructure.structureBias !== targetDir;

  const alignedZone =
    targetDir === 'BULLISH'
      ? marketStructure.nearestDemandZone
      : targetDir === 'BEARISH'
        ? marketStructure.nearestSupplyZone
        : null;

  const hasRetestZone =
    Boolean(alignedZone) &&
    (alignedZone!.kind === 'RBS' ||
      alignedZone!.kind === 'SBR' ||
      alignedZone!.kind === 'RBR' ||
      alignedZone!.kind === 'DBD');

  const hasReversalZone =
    Boolean(alignedZone) && (alignedZone!.kind === 'DBR' || alignedZone!.kind === 'RBD');

  const m15Slope = momentumMeta?.adxM15Slope ?? (td.timeframes.find((t) => t.tf === 'M15')?.adxSlope ?? 0);
  const m5Slope = momentumMeta?.adxM5Slope ?? (td.timeframes.find((t) => t.tf === 'M5')?.adxSlope ?? 0);
  const m15Adx = momentumMeta?.adxM15 ?? (td.timeframes.find((t) => t.tf === 'M15')?.adx ?? 20);
  const m5Adx = momentumMeta?.adxM5 ?? (td.timeframes.find((t) => t.tf === 'M5')?.adx ?? 20);
  const risingAdxMomentum = m15Slope > 0 || m5Slope > 0;
  const fadingLateMomentum = m15Adx < 20 && m5Adx < 20 && m15Slope < 0 && m5Slope <= 0;

  // 3. Score alignment with this DST session's prioritized momentum structure (0..100)
  let structureMatchScore = 40;
  if (targetDir === 'NONE') {
    structureMatchScore = 20;
  } else if (regimeKey === 'ASIA_BASE_RETEST') {
    if (marketStructure.confluenceStatus === 'STRONG_CONFLUENCE') structureMatchScore += 28;
    else if (marketStructure.confluenceStatus === 'PARTIAL_CONFLUENCE') structureMatchScore += 18;
    if (hasRetestZone) structureMatchScore += 16;
    if (hasAlignedSwingSeq) structureMatchScore += 12;
    if (td.momentumPhase === 'PULLBACK') structureMatchScore += 10;
    if (td.momentumPhase === 'CHOPPY') structureMatchScore -= 24;
    if (marketStructure.opposingZoneBlocking) structureMatchScore -= 28;
    if (hasCounterStructure) structureMatchScore -= 18;
  } else if (regimeKey === 'LONDON_BREAKOUT_BOS') {
    if (hasAlignedBos) structureMatchScore += 26;
    if (hasAlignedSwingSeq) structureMatchScore += 16;
    if (td.momentumPhase === 'EXPANSION') structureMatchScore += 16;
    if (risingAdxMomentum && td.diDiffWeighted6Tf >= 6) structureMatchScore += 12;
    if (hasRetestZone) structureMatchScore += 8;
    if (marketStructure.opposingZoneBlocking) structureMatchScore -= 24;
    if (hasCounterStructure && !hasAlignedBos) structureMatchScore -= 20;
    if (td.momentumPhase === 'CHOPPY') structureMatchScore -= 22;
  } else if (regimeKey === 'LONDON_NY_OVERLAP_EXPANSION') {
    if (td.alignedCount >= 4 && td.adxBlended6Tf >= 26) structureMatchScore += 22;
    if (hasAlignedBos) structureMatchScore += 20;
    if (hasAlignedSwingSeq) structureMatchScore += 14;
    if (td.momentumPhase === 'EXPANSION') structureMatchScore += 14;
    if (risingAdxMomentum) structureMatchScore += 10;
    if (marketStructure.opposingZoneBlocking) structureMatchScore -= 22;
    if (hasCounterStructure && td.alignedCount < 5) structureMatchScore -= 24;
    if (td.momentumPhase === 'CHOPPY') structureMatchScore -= 28;
  } else {
    // NEWYORK_CONTINUATION_REVERSAL
    if (hasAlignedBos || hasAlignedChoch) structureMatchScore += 24;
    if (hasRetestZone || hasReversalZone) structureMatchScore += 16;
    if (hasAlignedSwingSeq) structureMatchScore += 14;
    if (risingAdxMomentum) structureMatchScore += 10;
    if (fadingLateMomentum) structureMatchScore -= 26;
    if (marketStructure.opposingZoneBlocking) structureMatchScore -= 22;
    if (hasCounterStructure && !hasAlignedChoch) structureMatchScore -= 18;
  }

  structureMatchScore = Math.max(0, Math.min(100, Math.round(structureMatchScore)));
  const structureMatched = structureMatchScore >= 60;

  // Manual passthrough: compute telemetry cleanly without modifying OCO gates/legs
  if (filterMode === 'MANUAL_PASSTHROUGH') {
    const passthroughSnapshot: AiSessionBiasFilterSnapshot = {
      enabled: false,
      mode: filterMode,
      detectedSession,
      dstAdjustedLabel,
      isLondonNyOverlap,
      isAsiaLondonOverlap,
      regimeKey,
      regimeLabel,
      rawBiasMandate,
      filteredBiasMandate: rawBiasMandate,
      prioritizedStructures,
      prioritizedLeg: evalResult.priorityLeg,
      minScoreDelta: 0,
      effectiveMinScore: td.minScoreRequired,
      structureMatchScore,
      structureMatched,
      filterAction: 'PASSTHROUGH',
      overrideReason: `Mode Manual Passthrough (${regimeLabel}) — menggunakan Mandat ${rawBiasMandate} langsung tanpa penyesuaian AI Sesi`,
    };
    return {
      ...evalResult,
      topDown: { ...td, sessionBiasFilter: passthroughSnapshot },
      sessionBiasFilter: passthroughSnapshot,
    };
  }

  // 4. Compute Session-Driven Bias Filtering, minScore delta, and OCO leg prioritization
  // Tanpa status "menunggu sesi" yang membekukan eksekusi saat sesi aktif & struktur Mikro (M30–M1) sudah terbentuk
  let filteredBiasMandate: BiasMandate = rawBiasMandate;
  let effectiveBias: EffectiveDirectionalBias = evalResult.effectiveBias;
  let biasAlignmentStatus = evalResult.biasAlignmentStatus;
  let priorityLeg: PriorityLeg = evalResult.priorityLeg;
  let limitLegDistanceUsd = evalResult.limitLegDistanceUsd;
  let stopLegDistanceUsd = evalResult.stopLegDistanceUsd;
  let minScoreDelta = 0;
  let filterAction: AiSessionBiasFilterSnapshot['filterAction'] = 'ALLOW_PRIORITIZED';
  let overrideReason = '';

  const autoAdaptedActive = Boolean(td.autoAdaptedFromMandate) && evalResult.effectiveBias !== 'HOLD';
  const cleanStructureOrPullbackMet = Boolean(
    targetDir !== 'NONE' &&
      !marketStructure.opposingZoneBlocking &&
      (hasAlignedBos ||
        hasAlignedChoch ||
        hasAlignedSwingSeq ||
        hasRetestZone ||
        hasReversalZone ||
        td.momentumPhase === 'PULLBACK')
  );
  const rawMacroMicro = td.macroMicroBias;
  const workingNormalizedScore = Math.round(((td.midScore + td.microScore) / 60) * 100);
  const microMomentumStrong = Boolean(rawMacroMicro?.microMomentumStrong);
  const isCounterMacroSelective = rawMacroMicro?.alignmentMode === 'COUNTER_SELECTIVE';
  const isMicroActiveLowMacro = rawMacroMicro?.alignmentMode === 'MICRO_ACTIVE_LOW_MACRO';
  const refinedMacroMicroBias: ActiveMacroMicroBiasSnapshot | undefined = rawMacroMicro
    ? {
        ...rawMacroMicro,
        cleanStructureOrPullbackMet,
        summary:
          rawMacroMicro.alignmentMode === 'COUNTER_SELECTIVE'
            ? `KONFLIK SELEKTIF: Makro ${rawMacroMicro.macroBias} vs Mikro ${rawMacroMicro.microBias} · ${cleanStructureOrPullbackMet ? 'Struktur bersih/pullback TERPENUHI' : 'Menunggu struktur bersih/pullback'} (+${rawMacroMicro.selectiveScorePenalty} skor)`
            : rawMacroMicro.summary,
      }
    : undefined;

  if ((rawBiasMandate === 'HOLD' && !autoAdaptedActive) || targetDir === 'NONE') {
    filteredBiasMandate = rawBiasMandate === 'HOLD' ? 'HOLD' : rawBiasMandate;
    filterAction = 'HOLD_OFF_STRUCTURE';
    overrideReason =
      rawBiasMandate === 'HOLD'
        ? `Mandat AI Auditor HOLD dipertahankan pada sesi ${detectedSession} (${regimeLabel})`
        : `Konsensus 6-TF CHOPPY pada ${regimeLabel} (Skor Struktur ${structureMatchScore}/100) — tahan OCO`;
  } else {
    // Session-specific leg tilt + selective minScore adjustment (non-blocking during active session)
    if (regimeKey === 'ASIA_BASE_RETEST') {
      minScoreDelta = structureMatched ? 0 : 3;
      priorityLeg = 'LIMIT';
      limitLegDistanceUsd = Number((limitLegDistanceUsd * 0.88).toFixed(2));
      stopLegDistanceUsd = Number((stopLegDistanceUsd * 1.16).toFixed(2));
    } else if (regimeKey === 'LONDON_BREAKOUT_BOS') {
      if (hasAlignedBos && td.momentumPhase === 'EXPANSION' && risingAdxMomentum) {
        minScoreDelta = -2;
        priorityLeg = 'STOP';
        stopLegDistanceUsd = Number((stopLegDistanceUsd * 0.85).toFixed(2));
        limitLegDistanceUsd = Number((limitLegDistanceUsd * 1.15).toFixed(2));
      } else if (hasRetestZone && td.momentumPhase === 'PULLBACK') {
        minScoreDelta = 0;
        priorityLeg = 'LIMIT';
        limitLegDistanceUsd = Number((limitLegDistanceUsd * 0.90).toFixed(2));
      } else {
        minScoreDelta = structureMatched ? 0 : 2;
      }
    } else if (regimeKey === 'LONDON_NY_OVERLAP_EXPANSION') {
      if (structureMatched && td.alignedCount >= 4 && td.adxBlended6Tf >= 26) {
        minScoreDelta = -3;
        priorityLeg = td.momentumPhase === 'PULLBACK' && hasRetestZone ? 'LIMIT' : 'STOP';
        if (priorityLeg === 'STOP') {
          stopLegDistanceUsd = Number((stopLegDistanceUsd * 0.82).toFixed(2));
          limitLegDistanceUsd = Number((limitLegDistanceUsd * 1.2).toFixed(2));
        } else {
          limitLegDistanceUsd = Number((limitLegDistanceUsd * 0.88).toFixed(2));
        }
      } else {
        minScoreDelta = 2;
      }
    } else {
      // NEWYORK_CONTINUATION_REVERSAL
      if (fadingLateMomentum) {
        minScoreDelta = 4;
      } else if (hasAlignedChoch && hasReversalZone) {
        minScoreDelta = -1;
        priorityLeg = 'LIMIT';
        limitLegDistanceUsd = Number((limitLegDistanceUsd * 0.9).toFixed(2));
      } else if (hasAlignedBos && risingAdxMomentum) {
        minScoreDelta = -1;
        priorityLeg = 'STOP';
        stopLegDistanceUsd = Number((stopLegDistanceUsd * 0.9).toFixed(2));
      }
    }

    // Apply selective +6 score tightening when Macro (H4/H1) and Micro (M30-M1) oppose each other
    if (isCounterMacroSelective) {
      minScoreDelta = Math.max(minScoreDelta, refinedMacroMicroBias?.selectiveScorePenalty ?? 6);
    }

    // Only HOLD on genuine structural hazard (hard opposing zone without BOS/CHoCH, strict mode, dead fading NY without micro gate, or counter-macro without clean structure/pullback)
    const strictReject = filterMode === 'STRICT_STRUCTURE' && !structureMatched;
    const hardOpposingZoneTrap =
      marketStructure.opposingZoneBlocking && !hasAlignedBos && !hasAlignedChoch;
    const deadFadingMomentum =
      regimeKey === 'NEWYORK_CONTINUATION_REVERSAL' &&
      fadingLateMomentum &&
      !hasAlignedChoch &&
      !hasAlignedBos &&
      !td.microGatePassed;
    const counterMacroUncleanStructure =
      isCounterMacroSelective && !cleanStructureOrPullbackMet;

    if (
      strictReject ||
      hardOpposingZoneTrap ||
      deadFadingMomentum ||
      counterMacroUncleanStructure
    ) {
      filteredBiasMandate = 'HOLD';
      effectiveBias = 'HOLD';
      biasAlignmentStatus = 'HOLD';
      filterAction = 'HOLD_OFF_STRUCTURE';
      overrideReason = strictReject
        ? `[STRICT ${regimeLabel}] Skor struktur sesi ${structureMatchScore}/100 (<60) — tahan OCO di luar struktur prioritas`
        : counterMacroUncleanStructure
          ? `[KONFLIK MAKRO vs MIKRO · SELEKTIF] Makro ${rawMacroMicro?.macroBias} vs Mikro ${rawMacroMicro?.microBias} — wajib struktur bersih/pullback (BOS/CHoCH/Retest) sebelum entry`
          : hardOpposingZoneTrap
            ? `[ZONA LAWAN ${detectedSession.toUpperCase()}] Harga menabrak zona lawan (${marketStructure.opposingZoneLabel || 'SBR/RBS'}) tanpa BOS/CHoCH searah — tahan OCO`
            : `[MOMENTUM MELEMAH NY] ADX M15/M5 <20 & mikro belum terkonfirmasi tanpa BOS/CHoCH — tahan entry`;
    } else if (rawBiasMandate === 'AUTO_6TF' || autoAdaptedActive) {
      filteredBiasMandate = targetDir === 'BULLISH' ? 'BULLISH_ONLY' : 'BEARISH_ONLY';
      filterAction = isCounterMacroSelective
        ? 'RESTRICT_TO_STRUCTURE'
        : structureMatchScore >= 75
          ? 'BOOST_PRIORITY'
          : 'ALLOW_PRIORITIZED';
      overrideReason = autoAdaptedActive
        ? `[AUTO-ADAPT REAL-TIME · ${detectedSession.toUpperCase()}] Impuls aktif membuka mandat ${td.autoAdaptedFromMandate} → ${filteredBiasMandate} (${priorityLeg}-priority · Struktur ${structureMatchScore}/100)`
        : isCounterMacroSelective
          ? `[SELEKTIF MAKRO vs MIKRO · ${detectedSession.toUpperCase()}] Struktur bersih/pullback terpenuhi untuk ${filteredBiasMandate} (+${minScoreDelta} skor · Prioritas ${priorityLeg})`
          : isMicroActiveLowMacro
            ? `[MIKRO AKTIF · MAKRO RENDAH · ${detectedSession.toUpperCase()}] Data aktif M30–M1 mendukung ${filteredBiasMandate} (Makro H4/H1 konteks kewaspadaan saja · Prioritas ${priorityLeg})`
            : `[AI SESI ${detectedSession.toUpperCase()} · ${regimeLabel}] Memprioritaskan ${filteredBiasMandate} (${priorityLeg}-priority · Struktur ${structureMatchScore}/100 · ΔMinScore ${minScoreDelta >= 0 ? `+${minScoreDelta}` : minScoreDelta})`;
    } else {
      // Explicit BULLISH_ONLY / BEARISH_ONLY: preserve direction, report structure alignment
      filteredBiasMandate = rawBiasMandate;
      filterAction = structureMatched && !isCounterMacroSelective ? 'ALLOW_PRIORITIZED' : 'RESTRICT_TO_STRUCTURE';
      overrideReason = structureMatched
        ? `[AI SESI ${detectedSession.toUpperCase()} · ${regimeLabel}] Mandat ${rawBiasMandate} selaras struktur aktif (${structureMatchScore}/100 · Prioritas ${priorityLeg})`
        : `[AI SESI ${detectedSession.toUpperCase()} · ${regimeLabel}] Mandat ${rawBiasMandate} selektif (ΔMinScore ${minScoreDelta >= 0 ? `+${minScoreDelta}` : minScoreDelta} · Skor Struktur ${structureMatchScore}/100)`;
    }
  }

  const effectiveMinScore = Math.max(45, Math.min(90, td.minScoreRequired + minScoreDelta));
  const ocoBracketPairLabel =
    effectiveBias === 'BULLISH'
      ? 'BUY_LIMIT + BUY_STOP'
      : effectiveBias === 'BEARISH'
        ? 'SELL_LIMIT + SELL_STOP'
        : 'HOLD';

  let entryAllowed = evalResult.entryAllowed;
  let antiFakeoutReason = evalResult.antiFakeoutReason;
  let antiFakeoutShortLabel = evalResult.antiFakeoutShortLabel;
  let flipAllowedDirection = td.flipAllowedDirection;
  let flipGuardReason = td.flipGuardReason;

  // Skor pembanding efektif: saat Makro rendah namun Mikro M30-M1 aktif kuat, gunakan skor kerja terkuat tanpa tertahan H4
  const scoreForSessionGate =
    isMicroActiveLowMacro && microMomentumStrong
      ? Math.max(td.totalScore, workingNormalizedScore)
      : isCounterMacroSelective && microMomentumStrong
        ? Math.max(td.totalScore, workingNormalizedScore)
        : td.totalScore;
  const activeGateQualified =
    (td.microGatePassed &&
      (td.macroGatePassed ||
        (isMicroActiveLowMacro && microMomentumStrong) ||
        (isCounterMacroSelective && microMomentumStrong && cleanStructureOrPullbackMet))) ||
    Boolean(td.earlyIgnitionActive);

  if (filterAction === 'HOLD_OFF_STRUCTURE') {
    entryAllowed = false;
    flipAllowedDirection = 'NONE';
    flipGuardReason = overrideReason;
    antiFakeoutReason = `[AI SESSION FILTER · ${dstAdjustedLabel}] ${overrideReason}`;
    antiFakeoutShortLabel = `TAHAN OCO: ${isCounterMacroSelective ? 'SELEKTIF STRUKTUR' : `AI SESI ${detectedSession.toUpperCase()}`} (${structureMatchScore}/100)`;
  } else if (
    effectiveBias !== 'HOLD' &&
    biasAlignmentStatus === 'ALIGNED' &&
    activeGateQualified
  ) {
    if (!td.earlyIgnitionActive && scoreForSessionGate < effectiveMinScore) {
      entryAllowed = false;
      antiFakeoutReason = `[AI SESSION FILTER · ${regimeLabel}] Skor Aktif ${scoreForSessionGate}/100 < Min Sesi ${effectiveMinScore} (Base ${td.minScoreRequired} ${minScoreDelta >= 0 ? `+${minScoreDelta}` : minScoreDelta}) — ${overrideReason}`;
      antiFakeoutShortLabel = `TAHAN OCO: SKOR ${scoreForSessionGate}/${effectiveMinScore} (${detectedSession.toUpperCase()})`;
    } else if (!entryAllowed && scoreForSessionGate >= effectiveMinScore) {
      // Unlocked via active session priority or Micro-Active/Selective structure confirmation
      entryAllowed = true;
      antiFakeoutReason = `[BIAS AKTIF · ${regimeLabel}] OCO ${effectiveBias} (${ocoBracketPairLabel}) LOLOS: Skor ${scoreForSessionGate}/${effectiveMinScore} · Struktur ${structureMatchScore}/100 · Prioritas ${priorityLeg} (LIM $${limitLegDistanceUsd.toFixed(2)} / STP $${stopLegDistanceUsd.toFixed(2)})`;
      antiFakeoutShortLabel = `${effectiveBias} AKTIF ${detectedSession.toUpperCase()} · SKOR ${scoreForSessionGate}/100`;
    } else if (entryAllowed) {
      antiFakeoutReason = `${evalResult.antiFakeoutReason} · ${overrideReason}`;
    }
  }

  const sessionBiasFilter: AiSessionBiasFilterSnapshot = {
    enabled: true,
    mode: filterMode,
    detectedSession,
    dstAdjustedLabel,
    isLondonNyOverlap,
    isAsiaLondonOverlap,
    regimeKey,
    regimeLabel,
    rawBiasMandate,
    filteredBiasMandate,
    prioritizedStructures,
    prioritizedLeg: priorityLeg,
    minScoreDelta,
    effectiveMinScore,
    structureMatchScore,
    structureMatched,
    filterAction,
    overrideReason,
  };

  return {
    ...evalResult,
    effectiveBias,
    biasAlignmentStatus,
    ocoBracketPairLabel,
    priorityLeg,
    limitLegDistanceUsd,
    stopLegDistanceUsd,
    buyStopDistanceUsd: stopLegDistanceUsd,
    sellStopDistanceUsd: limitLegDistanceUsd,
    entryAllowed,
    antiFakeoutReason,
    antiFakeoutShortLabel,
    topDown: {
      ...td,
      macroMicroBias: refinedMacroMicroBias ?? td.macroMicroBias,
      minScoreRequired: effectiveMinScore,
      effectiveBias,
      biasAlignmentStatus,
      priorityLeg,
      ocoBracketPairLabel,
      flipAllowedDirection,
      flipGuardReason,
      sessionBiasFilter,
    },
    sessionBiasFilter,
  };
}

function evaluateServerSetupQualityGrade(params: {
  indicators: Pick<
    Omit<StopOcoSignalSnapshot, 'expiresAt'>,
    'topDown' | 'adxM1' | 'diDiffM1' | 'effectiveBias' | 'biasAlignmentStatus' | 'entryAllowed'
  > & {
    marketStructure?: MarketStructureSnapshot;
    pullbackReversal?: PullbackReversalSnapshot;
    liquiditySweep?: LiquiditySweepSnapshot;
    sessionBiasFilter?: AiSessionBiasFilterSnapshot;
  };
  liveSpread: number;
  meja5: TeamDeskParameters['meja5Risk'];
}): SetupQualityGrade {
  const { indicators, liveSpread, meja5 } = params;
  const td = indicators.topDown;
  if (!indicators.entryAllowed || indicators.effectiveBias === 'HOLD' || indicators.biasAlignmentStatus === 'CONFLICT') {
    return 'DEFENSIVE';
  }
  const ms = indicators.marketStructure;
  const pb = indicators.pullbackReversal;
  const sw = indicators.liquiditySweep;
  const sbf = indicators.sessionBiasFilter;

  const structureBlocked = Boolean(
    ms && (ms.confluenceStatus === 'COUNTER_ZONE_WARNING' || ms.opposingZoneBlocking)
  );
  const structureStrong = Boolean(ms && ms.confluenceStatus === 'STRONG_CONFLUENCE');

  // Hard A+ Veto: never allow A+ (2.0x boost) against opposing sweep, active exhaustion/reversal, broken Protected HL/LH, or off-structure session
  const opposingSweepVeto = Boolean(
    sw && sw.adxDmsConfirmed && sw.opposesEffectiveBias && sw.confidenceScore >= 60
  );
  const alignedSweepBonus = Boolean(
    sw && sw.adxDmsConfirmed && !sw.opposesEffectiveBias && sw.sweepType !== 'NONE' && sw.confidenceScore >= 65
  );
  const exhaustionVeto = Boolean(
    pb &&
      (pb.phase === 'REVERSAL_CONFIRMED' ||
        pb.takeProfitAction === 'REVERSAL_ALERT' ||
        pb.exhaustionScore >= 52 ||
        pb.protectedLevelBreached)
  );
  const sessionMismatchVeto = Boolean(
    sbf && sbf.enabled && sbf.mode !== 'MANUAL_PASSTHROUGH' && sbf.structureMatchScore < 55
  );
  const sessionStrongBonus = Boolean(sbf && sbf.structureMatchScore >= 78);
  const mildExhaustionPenalty = pb && pb.exhaustionScore >= 38 && !pb.healthyReloadProtected ? 4 : 0;

  const activeSessionNow = sbf?.detectedSession ?? getWitaTradingSession();
  const learnedSessionStats = latestCrossDeskLearning?.sessionPerf?.[activeSessionNow];
  const crossDeskSessionVetoAPlus = Boolean(
    learnedSessionStats &&
      learnedSessionStats.total >= 5 &&
      learnedSessionStats.netPnlIdr < 0 &&
      learnedSessionStats.profitFactor < 0.8
  );

  const minAPlusScore = clampServerNumber(meja5.setupQualityMinScore, 80, 75, 92, 0);
  const effectiveScoreForAPlus =
    td.totalScore +
    (structureStrong ? 2 : 0) +
    (alignedSweepBonus ? 3 : 0) +
    (sessionStrongBonus ? 2 : 0) -
    mildExhaustionPenalty;
  const strongPhase = td.momentumPhase === 'EXPANSION' || td.momentumPhase === 'PULLBACK';

  if (
    !structureBlocked &&
    !opposingSweepVeto &&
    !exhaustionVeto &&
    !sessionMismatchVeto &&
    !crossDeskSessionVetoAPlus &&
    effectiveScoreForAPlus >= minAPlusScore &&
    td.alignedCount >= 5 &&
    td.macroGatePassed &&
    td.microGatePassed &&
    strongPhase &&
    indicators.adxM1 >= 22 &&
    indicators.diDiffM1 >= 3.5
  ) {
    return 'A+';
  }
  if (
    td.totalScore >= Math.max(66, minAPlusScore - 12) &&
    td.alignedCount >= 4
  ) {
    return structureBlocked || opposingSweepVeto || exhaustionVeto ? 'B' : 'A';
  }
  if (td.totalScore >= 55 && td.alignedCount >= 3) {
    return opposingSweepVeto && exhaustionVeto ? 'DEFENSIVE' : 'B';
  }
  return 'DEFENSIVE';
}

function resolveServerCompoundingStageLabel(equityIdr: number, targetCapitalIdr: number): string {
  const safeTarget = Math.max(1_000_000, targetCapitalIdr);
  if (equityIdr >= safeTarget) return 'TARGET TERCAPAI (PROTEKSI)';
  const ratio = equityIdr / safeTarget;
  if (ratio < 0.01) return 'Tahap 1 · Akselerasi Awal';
  if (ratio < 0.1) return 'Tahap 2 · Pertumbuhan';
  if (ratio < 0.5) return 'Tahap 3 · Skala Institusi';
  return 'Tahap 4 · Final Sprint 1M';
}

let latestManualBaseBalanceIdr = 150_000;

function resolveManualBaseBalanceIdr(
  explicitBaseIdr?: number | null,
  fallbackPlan?: CompoundingPlanConfig
): number {
  if (explicitBaseIdr !== null && explicitBaseIdr !== undefined) {
    const parsed = Number(explicitBaseIdr);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.max(10_000, Math.round(parsed));
    }
  }
  if (Number.isFinite(latestManualBaseBalanceIdr) && latestManualBaseBalanceIdr > 0) {
    return Math.max(10_000, Math.round(latestManualBaseBalanceIdr));
  }
  if (fallbackPlan && Number.isFinite(fallbackPlan.startingCapitalIdr) && fallbackPlan.startingCapitalIdr > 0) {
    return Math.max(10_000, Math.round(fallbackPlan.startingCapitalIdr));
  }
  if (
    Number.isFinite(latestSyncedCompoundingPlan.startingCapitalIdr) &&
    latestSyncedCompoundingPlan.startingCapitalIdr > 0
  ) {
    return Math.max(10_000, Math.round(latestSyncedCompoundingPlan.startingCapitalIdr));
  }
  return 150_000;
}

let latestLiveExnessCapital: LiveExnessCapitalSnapshot = {
  rawBalance: null,
  rawEquity: null,
  currency: 'IDR',
  liveBalanceIdr: 150_000,
  liveEquityIdr: 150_000,
  usdIdrRate: 15_850,
  source: 'FALLBACK_PLAN',
  syncedAt: '',
};

let latestMeetingSession: MeetingRoomSessionState | null = null;
const MEETING_DURATION_MS = 30_000;

function convertBrokerAmountToIdr(
  amount: number | null | undefined,
  currency: string | undefined,
  usdIdrRate: number
): number | null {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
    return null;
  }
  const val = Number(amount);
  const cur = String(currency || '').trim().toUpperCase();
  const safeRate = Math.max(10_000, Number(usdIdrRate) || 15_850);
  if (cur === 'USD') {
    return Math.round(val * safeRate);
  }
  if (cur === 'USC' || cur === 'USX' || cur === 'CENT') {
    return Math.round((val / 100) * safeRate);
  }
  if (cur === 'IDR' || cur === 'RP') {
    return Math.round(val);
  }
  // Heuristic fallback when broker omits currency field
  return val < 25_000 ? Math.round(val * safeRate) : Math.round(val);
}

function updateLatestLiveExnessCapital(params: {
  balance?: number | null;
  equity?: number | null;
  currency?: string;
  usdIdrRate: number;
}): LiveExnessCapitalSnapshot {
  const safeRate = Math.max(10_000, Number(params.usdIdrRate) || latestLiveExnessCapital.usdIdrRate || 15_850);
  const cur = String(params.currency || latestLiveExnessCapital.currency || 'IDR').toUpperCase();
  const balIdr = convertBrokerAmountToIdr(params.balance, cur, safeRate);
  const eqIdr = convertBrokerAmountToIdr(params.equity, cur, safeRate);

  if (balIdr !== null || eqIdr !== null) {
    const resolvedBalIdr = Math.max(50_000, balIdr ?? eqIdr ?? latestLiveExnessCapital.liveBalanceIdr);
    const resolvedEqIdr = Math.max(50_000, eqIdr ?? balIdr ?? resolvedBalIdr);
    latestLiveExnessCapital = {
      rawBalance: params.balance ?? params.equity ?? latestLiveExnessCapital.rawBalance,
      rawEquity: params.equity ?? params.balance ?? latestLiveExnessCapital.rawEquity,
      currency: cur,
      liveBalanceIdr: resolvedBalIdr,
      liveEquityIdr: resolvedEqIdr,
      usdIdrRate: safeRate,
      source: 'EXNESS_LIVE',
      syncedAt: new Date().toISOString(),
    };
  }
  return latestLiveExnessCapital;
}

function resolveLiveCompoundingCapital(params?: {
  accountBalance?: number | null;
  accountEquity?: number | null;
  currency?: string;
  usdIdrRate?: number;
  fallbackBaseBalanceIdr?: number;
}): LiveExnessCapitalSnapshot {
  const safeRate = Math.max(10_000, Number(params?.usdIdrRate) || latestLiveExnessCapital.usdIdrRate || 15_850);
  if (
    (params?.accountBalance !== undefined && params?.accountBalance !== null && Number(params.accountBalance) > 0) ||
    (params?.accountEquity !== undefined && params?.accountEquity !== null && Number(params.accountEquity) > 0)
  ) {
    return updateLatestLiveExnessCapital({
      balance: params.accountBalance,
      equity: params.accountEquity,
      currency: params.currency,
      usdIdrRate: safeRate,
    });
  }
  if (latestLiveExnessCapital.source === 'EXNESS_LIVE' && latestLiveExnessCapital.liveBalanceIdr > 0) {
    // Re-evaluate USD/USC live balance if USD/IDR rate shifted
    if (latestLiveExnessCapital.currency === 'USD' || latestLiveExnessCapital.currency === 'USC') {
      const recalcBal = convertBrokerAmountToIdr(
        latestLiveExnessCapital.rawBalance,
        latestLiveExnessCapital.currency,
        safeRate
      );
      const recalcEq = convertBrokerAmountToIdr(
        latestLiveExnessCapital.rawEquity,
        latestLiveExnessCapital.currency,
        safeRate
      );
      if (recalcBal !== null) {
        return {
          ...latestLiveExnessCapital,
          liveBalanceIdr: Math.max(10_000, recalcBal),
          liveEquityIdr: Math.max(10_000, recalcEq ?? recalcBal),
          usdIdrRate: safeRate,
        };
      }
    }
    return latestLiveExnessCapital;
  }
  const fallbackBal = resolveManualBaseBalanceIdr(params?.fallbackBaseBalanceIdr);
  return {
    rawBalance: fallbackBal,
    rawEquity: fallbackBal,
    currency: 'IDR',
    liveBalanceIdr: fallbackBal,
    liveEquityIdr: fallbackBal,
    usdIdrRate: safeRate,
    source: 'FALLBACK_PLAN',
    syncedAt: new Date().toISOString(),
  };
}

function computeServerAdaptiveLotAudit(params: {
  equityIdr: number;
  manualBaseBalanceIdr?: number;
  capitalSource?: 'EXNESS_LIVE' | 'FALLBACK_PLAN';
  rawExnessBalance?: number | null;
  rawExnessCurrency?: string;
  plan: CompoundingPlanConfig;
  effectiveSlUsd: number;
  usdIdrRate: number;
  setupGrade: SetupQualityGrade;
  meja5: TeamDeskParameters['meja5Risk'];
  aiContext?: {
    auditorCooldownActive?: boolean;
    sideCautionMode?: DeskCautionMode;
    biasAlignmentStatus?: 'ALIGNED' | 'CONFLICT' | 'HOLD';
    marketStructure?: MarketStructureSnapshot;
  };
}): AdaptiveLotAuditSnapshot {
  const plan = sanitizeServerCompoundingPlan(params.plan);
  const manualBaseIdr = resolveManualBaseBalanceIdr(params.manualBaseBalanceIdr, plan);
  const safeEquity = Math.max(10_000, Math.round(Number(params.equityIdr) || manualBaseIdr));
  const safeSl = Math.max(3.0, Math.min(7.5, Number(params.effectiveSlUsd) || 4.0));
  const safeRate = Math.max(10_000, Number(params.usdIdrRate) || 15_850);
  const m5 = params.meja5;
  const targetCapitalIdr = Math.max(1_000_000, plan.targetCapitalIdr);
  const targetReached = safeEquity >= targetCapitalIdr;
  const targetProgressPct = Number(Math.min(100, (safeEquity / targetCapitalIdr) * 100).toFixed(2));
  const compoundingStageLabel = resolveServerCompoundingStageLabel(safeEquity, targetCapitalIdr);

  // 1. Scale x3 base lot strictly anchored to MANUAL Base Modal, compared against LIVE Exness Balance
  const scaleEval = computeIdrLotSizeBackend(safeEquity, manualBaseIdr);
  const rawBaseLot = plan.manualLotOverride > 0 ? plan.manualLotOverride : scaleEval.lotSize;
  const adaptiveBaseLot = Math.max(0.01, Number(rawBaseLot.toFixed(2)));

  // 2. Standard risk metrics against Adaptive M1 SL distance
  //    In Scale x3 mode, scaleEval.lotSize is the guaranteed base lot (never crushed below Scale x3 by tight % cap or <1.0x multiplier);
  //    risk cap only acts as a safety ceiling against over-leverage.
  const riskPer001LotIdr = safeSl * 1 * safeRate;

  // Preserve Scale x3 base lot intact so reaching Lv.1 (3x manual base) truly executes 0.02 lot, Lv.2 -> 0.03 lot, etc.
  const riskCappedLot = adaptiveBaseLot;

  // 3. Strict AI Auditor Verification Gate:
  //    - Normal setups hold 1.00x (exact Scale x3 base lot)
  //    - Boost up to 2.0x ONLY if Setup === 'A+' AND AI Auditor approves
  const aiCtx = params.aiContext;
  const opposingZoneBlocked = Boolean(
    aiCtx?.marketStructure &&
      (aiCtx.marketStructure.opposingZoneBlocking ||
        aiCtx.marketStructure.confluenceStatus === 'COUNTER_ZONE_WARNING')
  );
  let aiLotMultiplier = 1.0;
  let aPlusBoostApplied = false;
  let aiAuditorApproved = false;
  let aiAuditorVerdict = '';

  if (params.setupGrade !== 'A+') {
    aiAuditorVerdict = `Scale x3 Utuh 1.00x (Setup ${params.setupGrade} — Boost ≤2.0x khusus A+)`;
  } else if (!plan.aPlusBoostEnabled) {
    aiAuditorVerdict = `Scale x3 Utuh 1.00x (Boost A+ nonaktif di Rencana Compounding)`;
  } else if (targetReached) {
    aiAuditorVerdict = `Scale x3 Proteksi 1.00x (Target tercapai — kunci modal)`;
  } else if (m5.adaptiveLotAuthority === 'CONSERVATIVE') {
    aiAuditorVerdict = `AI VETO Boost 1.00x (Otoritas AI CONSERVATIVE)`;
  } else if (aiCtx?.auditorCooldownActive) {
    aiAuditorVerdict = `AI VETO Boost 1.00x (AI Auditor dalam mode COOLDOWN)`;
  } else if (aiCtx?.sideCautionMode && aiCtx.sideCautionMode !== 'NORMAL') {
    aiAuditorVerdict = `AI VETO Boost 1.00x (Meja sisi ${aiCtx.sideCautionMode})`;
  } else if (aiCtx?.biasAlignmentStatus && aiCtx.biasAlignmentStatus !== 'ALIGNED') {
    aiAuditorVerdict = `AI VETO Boost 1.00x (Bias ${aiCtx.biasAlignmentStatus})`;
  } else if (opposingZoneBlocked) {
    aiAuditorVerdict = `AI VETO Boost 1.00x (Harga dekat zona lawan SBR/RBS/RBR)`;
  } else {
    const approvedMult = Math.min(2.0, plan.maxAPlusMultiplier, Math.max(1.0, m5.aPlusLotMultiplier));
    aiLotMultiplier = Number(approvedMult.toFixed(2));
    aiAuditorApproved = aiLotMultiplier > 1.0;
    aPlusBoostApplied = aiAuditorApproved;
    aiAuditorVerdict = aiAuditorApproved
      ? `AI APPROVE BOOST ${aiLotMultiplier.toFixed(2)}x (Setup A+ Terkonfirmasi)`
      : `Scale x3 Utuh 1.00x (Setup A+ lolos · Multiplier 1.00x)`;
  }

  // Hard invariant: multiplier NEVER exceeds 1.0x unless Setup is strictly A+ AND approved by AI Auditor
  if (params.setupGrade !== 'A+' || !aiAuditorApproved) {
    aiLotMultiplier = 1.0;
    aPlusBoostApplied = false;
  }
  aiLotMultiplier = Number(Math.max(1.0, Math.min(2.0, aiLotMultiplier)).toFixed(2));

  // 4. Safety Margin Ceiling:
  //    - Scale x3 base lot stays intact unless it would exceed extreme 65% single-trade margin safety.
  //    - AI Setup A+ Boost multiplies cleanly on top of Scale x3 base lot with flexible safety ceiling up to 65%.
  const flexibleAPlusRiskCapUsed = Boolean(aPlusBoostApplied && plan.manualLotOverride <= 0);
  const safetyRiskCeilingPct = flexibleAPlusRiskCapUsed
    ? Math.min(65, Math.max(50, plan.maxRiskPercentPerTrade * 2.5))
    : 65;
  const safetyMaxLotRaw =
    riskPer001LotIdr > 0
      ? Math.floor((safeEquity * (safetyRiskCeilingPct / 100)) / riskPer001LotIdr) / 100
      : 100;
  const safetyMaxLot = Math.max(0.01, Number(safetyMaxLotRaw.toFixed(2)));

  const boostedLotRaw = Math.floor(adaptiveBaseLot * aiLotMultiplier * 100 + 1e-9) / 100;
  const finalLot = Math.max(
    0.01,
    Number(Math.min(100, safetyMaxLot, Math.max(0.01, boostedLotRaw)).toFixed(2))
  );
  const riskCapApplied = finalLot < boostedLotRaw;

  const estimatedRiskUsd = Number((finalLot * 100 * safeSl).toFixed(2));
  const estimatedRiskIdr = Math.round(estimatedRiskUsd * safeRate);
  const estimatedRiskPct = Number(((estimatedRiskIdr / safeEquity) * 100).toFixed(1));

  const sourceTag =
    params.capitalSource === 'EXNESS_LIVE' ? 'Saldo Exness Live' : 'Fallback Base Manual';
  const reasonParts: string[] = [];
  if (plan.manualLotOverride > 0) {
    reasonParts.push(
      `Manual ${plan.manualLotOverride.toFixed(2)} lot (Base Manual Rp ${manualBaseIdr.toLocaleString('id-ID')})`
    );
  } else {
    reasonParts.push(
      `Base Manual Rp ${manualBaseIdr.toLocaleString('id-ID')} · Scale x3 Lv.${scaleEval.scaleStepLevel} (${sourceTag} Rp ${safeEquity.toLocaleString('id-ID')} / Next Rp ${scaleEval.nextTargetBalanceIdr.toLocaleString('id-ID')}) -> Base ${adaptiveBaseLot.toFixed(2)} lot`
    );
  }
  if (riskCapApplied) {
    reasonParts.push(`Plafon Margin Aman ${safetyRiskCeilingPct.toFixed(0)}% -> ${finalLot.toFixed(2)}`);
  } else if (flexibleAPlusRiskCapUsed) {
    reasonParts.push(`Boost A+ Aktif (Plafon ${safetyRiskCeilingPct.toFixed(0)}%)`);
  }
  reasonParts.push(`${aiAuditorVerdict} -> ${finalLot.toFixed(2)} lot`);

  return {
    equityIdr: safeEquity,
    manualBaseBalanceIdr: manualBaseIdr,
    scaleStepUnitIdr: scaleEval.scaleStepUnitIdr,
    scaleStepLevel: scaleEval.scaleStepLevel,
    nextScaleTargetIdr: scaleEval.nextTargetBalanceIdr,
    capitalSource: params.capitalSource ?? 'FALLBACK_PLAN',
    rawExnessBalance: params.rawExnessBalance ?? null,
    rawExnessCurrency: params.rawExnessCurrency ?? 'IDR',
    targetCapitalIdr,
    targetProgressPct,
    targetReached,
    compoundingStageLabel,
    adaptiveBaseLot,
    riskCappedLot,
    setupGrade: params.setupGrade,
    aiLotMultiplier,
    finalLot,
    effectiveSlUsd: safeSl,
    estimatedRiskUsd,
    estimatedRiskIdr,
    estimatedRiskPct,
    riskCapApplied,
    flexibleAPlusRiskCapUsed,
    aPlusBoostApplied,
    aiAuditorApproved,
    aiAuditorVerdict,
    reason: reasonParts.join(' · '),
  };
}

function clampServerField(
  rawValue: unknown,
  prevValue: number,
  min: number,
  max: number,
  maxStep: number,
  decimals: number
): number {
  const safePrev = Number.isFinite(prevValue)
    ? Math.max(min, Math.min(max, prevValue))
    : min;
  if (
    rawValue === null ||
    rawValue === undefined ||
    typeof rawValue === 'boolean' ||
    (typeof rawValue === 'string' && rawValue.trim() === '')
  ) {
    return Number(safePrev.toFixed(decimals));
  }
  const candidate = Number(rawValue);
  if (!Number.isFinite(candidate)) {
    return Number(safePrev.toFixed(decimals));
  }
  const stepClamped = Math.max(safePrev - maxStep, Math.min(safePrev + maxStep, candidate));
  const hardClamped = Math.max(min, Math.min(max, stepClamped));
  const factor = Math.pow(10, decimals);
  return Math.round(hardClamped * factor) / factor;
}

function sanitizeServerSessionParam(raw: unknown): SessionOcoParams {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<SessionOcoParams>;
  return {
    adxH4: clampServerField(src.adxH4, FACTORY_SESSION_PARAM.adxH4, 0, 100, 100, 0),
    adxH1: clampServerField(src.adxH1, FACTORY_SESSION_PARAM.adxH1, 0, 100, 100, 0),
    adxM30: clampServerField(src.adxM30, FACTORY_SESSION_PARAM.adxM30, 0, 100, 100, 0),
    adxM15: clampServerField(src.adxM15, FACTORY_SESSION_PARAM.adxM15, 0, 100, 100, 0),
    adxM5: clampServerField(src.adxM5, FACTORY_SESSION_PARAM.adxM5, 0, 100, 100, 0),
    adxM1: clampServerField(src.adxM1, FACTORY_SESSION_PARAM.adxM1, 0, 100, 100, 0),
    diffH4: clampServerField(src.diffH4, FACTORY_SESSION_PARAM.diffH4, 0.5, 8.0, 7.5, 1),
    diffH1: clampServerField(src.diffH1, FACTORY_SESSION_PARAM.diffH1, 0.5, 8.0, 7.5, 1),
    diffM30: clampServerField(src.diffM30, FACTORY_SESSION_PARAM.diffM30, 0.5, 8.0, 7.5, 1),
    diffM15: clampServerField(src.diffM15, FACTORY_SESSION_PARAM.diffM15, 0.5, 8.0, 7.5, 1),
    diffM5: clampServerField(src.diffM5, FACTORY_SESSION_PARAM.diffM5, 0.5, 8.0, 7.5, 1),
    diffM1: clampServerField(src.diffM1, FACTORY_SESSION_PARAM.diffM1, 0.5, 8.0, 7.5, 1),
    minScore: clampServerField(src.minScore, FACTORY_SESSION_PARAM.minScore, 40, 100, 60, 0),
    atrMult: clampServerField(src.atrMult, FACTORY_SESSION_PARAM.atrMult, 0.8, 2.0, 1.2, 1),
  };
}

function sanitizeServerAllSessionParams(raw: unknown): AllSessionOcoParams {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<AllSessionOcoParams>;
  return {
    Asia: sanitizeServerSessionParam(src.Asia),
    London: sanitizeServerSessionParam(src.London),
    NewYork: sanitizeServerSessionParam(src.NewYork),
  };
}

function clampServerSessionWithStep(rawNext: unknown, prev: SessionOcoParams): SessionOcoParams {
  const src = (rawNext && typeof rawNext === 'object' ? rawNext : {}) as Partial<SessionOcoParams>;
  return {
    adxH4: clampServerField(src.adxH4, prev.adxH4 ?? FACTORY_SESSION_PARAM.adxH4, 0, 100, 100, 0),
    adxH1: clampServerField(src.adxH1, prev.adxH1 ?? FACTORY_SESSION_PARAM.adxH1, 0, 100, 100, 0),
    adxM30: clampServerField(src.adxM30, prev.adxM30 ?? FACTORY_SESSION_PARAM.adxM30, 0, 100, 100, 0),
    adxM15: clampServerField(src.adxM15, prev.adxM15 ?? FACTORY_SESSION_PARAM.adxM15, 0, 100, 100, 0),
    adxM5: clampServerField(src.adxM5, prev.adxM5 ?? FACTORY_SESSION_PARAM.adxM5, 0, 100, 100, 0),
    adxM1: clampServerField(src.adxM1, prev.adxM1 ?? FACTORY_SESSION_PARAM.adxM1, 0, 100, 100, 0),
    diffH4: clampServerField(src.diffH4, prev.diffH4 ?? FACTORY_SESSION_PARAM.diffH4, 0.5, 8.0, 0.5, 1),
    diffH1: clampServerField(src.diffH1, prev.diffH1 ?? FACTORY_SESSION_PARAM.diffH1, 0.5, 8.0, 0.5, 1),
    diffM30: clampServerField(src.diffM30, prev.diffM30 ?? FACTORY_SESSION_PARAM.diffM30, 0.5, 8.0, 0.5, 1),
    diffM15: clampServerField(src.diffM15, prev.diffM15 ?? FACTORY_SESSION_PARAM.diffM15, 0.5, 8.0, 0.5, 1),
    diffM5: clampServerField(src.diffM5, prev.diffM5 ?? FACTORY_SESSION_PARAM.diffM5, 0.5, 8.0, 0.5, 1),
    diffM1: clampServerField(src.diffM1, prev.diffM1 ?? FACTORY_SESSION_PARAM.diffM1, 0.5, 8.0, 0.5, 1),
    minScore: clampServerField(src.minScore, prev.minScore ?? FACTORY_SESSION_PARAM.minScore, 40, 100, 10, 0),
    atrMult: clampServerField(src.atrMult, prev.atrMult ?? FACTORY_SESSION_PARAM.atrMult, 0.8, 2.0, 0.1, 1),
  };
}

const AUDITOR_SHARED_STATE_FILE = path.resolve(__dirname, '.auditor-shared-state.json');

interface PersistedAuditorSharedState {
  version: number;
  sessionParams: AllSessionOcoParams;
  sessionOrderModes?: AllSessionOrderModes;
  sessionAdxOperators?: AllSessionAdxOperators;
  sessionBiasMandates?: AllSessionBiasMandates;
  teamDeskParams?: TeamDeskParameters;
  deskDirectives?: DeskDirectivesMap;
  slRiskDirectives?: SlRiskDirectivesMap;
  compoundingPlan?: CompoundingPlanConfig;
  manualBaseBalanceIdr?: number;
  teamLessons?: TeamLessonRecord[];
  retroEvaluations?: DirectiveRetroEvaluation[];
  teamOpsCounters?: TeamOpsCounters;
  lastDirectiveBaseline?: DirectiveBaselineSnapshot | null;
  latestDirective: AuditorDirectiveState | null;
  auditorCooldownUntil: number;
  updatedAt: number;
  lessons: AuditorLessonRecord[];
  activePendingConfigsByAccount?: Record<string, ActivePendingOrderConfig>;
  crossDeskLearning?: CrossDeskLearningProfile | null;
}

function computeCrossDeskLearningProfile(rawTrades: any[]): CrossDeskLearningProfile | null {
  if (!Array.isArray(rawTrades) || rawTrades.length === 0) return null;
  const closed = rawTrades
    .filter((t) => {
      const st = String(t?.status || '').toUpperCase();
      return st === 'WIN' || st === 'LOSS' || st === 'BE';
    })
    .slice(0, 100);
  if (closed.length === 0) return null;

  const emptySess = (): CrossDeskSessionPerf => ({
    total: 0,
    wins: 0,
    be: 0,
    losses: 0,
    winRatePct: 0,
    netPnlIdr: 0,
    profitFactor: 0,
  });
  const sessionPerf: Record<TradingSessionKey, CrossDeskSessionPerf> = {
    Asia: emptySess(),
    London: emptySess(),
    NewYork: emptySess(),
  };
  const sessGrossWin: Record<TradingSessionKey, number> = { Asia: 0, London: 0, NewYork: 0 };
  const sessGrossLoss: Record<TradingSessionKey, number> = { Asia: 0, London: 0, NewYork: 0 };

  const buyStats = { total: 0, wins: 0, losses: 0, netPnlIdr: 0 };
  const sellStats = { total: 0, wins: 0, losses: 0, netPnlIdr: 0 };
  const ocoStats = { total: 0, wins: 0, losses: 0, netPnlIdr: 0 };
  const flipStats = { total: 0, wins: 0, losses: 0, netPnlIdr: 0 };

  let totalWins = 0;
  let totalBe = 0;
  let totalLosses = 0;
  let grossWinIdr = 0;
  let grossLossIdr = 0;
  let netPnlIdr = 0;

  for (const t of closed) {
    const status = String(t?.status || '').toUpperCase();
    const dir = String(t?.direction || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
    const pnl = Math.round(Number(t?.pnlIdr || 0));
    const sess = resolveTradeWitaSession(t?.date);
    const engine = classifyTradeEngineSource(t);

    netPnlIdr += pnl;
    if (pnl > 0) grossWinIdr += pnl;
    else if (pnl < 0) grossLossIdr += Math.abs(pnl);

    const sp = sessionPerf[sess];
    sp.total += 1;
    sp.netPnlIdr += pnl;
    if (pnl > 0) sessGrossWin[sess] += pnl;
    else if (pnl < 0) sessGrossLoss[sess] += Math.abs(pnl);

    if (status === 'WIN') {
      totalWins += 1;
      sp.wins += 1;
    } else if (status === 'BE') {
      totalBe += 1;
      sp.be += 1;
    } else {
      totalLosses += 1;
      sp.losses += 1;
    }

    const sideTarget = dir === 'BUY' ? buyStats : sellStats;
    sideTarget.total += 1;
    sideTarget.netPnlIdr += pnl;
    if (status === 'WIN') sideTarget.wins += 1;
    else if (status === 'LOSS') sideTarget.losses += 1;

    const engTarget = engine === 'FLIP' ? flipStats : ocoStats;
    engTarget.total += 1;
    engTarget.netPnlIdr += pnl;
    if (status === 'WIN') engTarget.wins += 1;
    else if (status === 'LOSS') engTarget.losses += 1;
  }

  for (const s of ['Asia', 'London', 'NewYork'] as TradingSessionKey[]) {
    const sp = sessionPerf[s];
    sp.winRatePct = sp.total > 0 ? Math.round((sp.wins / sp.total) * 100) : 0;
    sp.profitFactor =
      sessGrossLoss[s] > 0
        ? Number((sessGrossWin[s] / sessGrossLoss[s]).toFixed(2))
        : sessGrossWin[s] > 0
          ? 9.99
          : 0;
  }

  const rankedSessions = (['Asia', 'London', 'NewYork'] as TradingSessionKey[])
    .filter((s) => sessionPerf[s].total >= 2)
    .sort((a, b) => sessionPerf[b].netPnlIdr - sessionPerf[a].netPnlIdr);

  const bestSession = rankedSessions.length > 0 ? rankedSessions[0] : null;
  const weakestSession = rankedSessions.length > 1 ? rankedSessions[rankedSessions.length - 1] : null;
  const overallWinRatePct = Math.round((totalWins / Math.max(1, closed.length)) * 100);
  const profitFactor =
    grossLossIdr > 0 ? Number((grossWinIdr / grossLossIdr).toFixed(2)) : grossWinIdr > 0 ? 9.99 : 0;
  const expectancyIdr = Math.round(netPnlIdr / Math.max(1, closed.length));

  const bestSideLabel =
    buyStats.netPnlIdr >= sellStats.netPnlIdr
      ? `BUY (+Rp ${buyStats.netPnlIdr.toLocaleString('id-ID')}, ${buyStats.wins}W/${buyStats.losses}L)`
      : `SELL (+Rp ${sellStats.netPnlIdr.toLocaleString('id-ID')}, ${sellStats.wins}W/${sellStats.losses}L)`;

  const dominantWinEdge = bestSession
    ? `Sesi ${bestSession} paling profit (WR ${sessionPerf[bestSession].winRatePct}% · PF ${sessionPerf[bestSession].profitFactor}) & arah unggulan ${bestSideLabel}`
    : `Arah unggulan ${bestSideLabel} (WR Total ${overallWinRatePct}%)`;

  const dominantLossPattern =
    weakestSession && sessionPerf[weakestSession].netPnlIdr < 0
      ? `Kebocoran terbesar di sesi ${weakestSession} (Rp ${sessionPerf[weakestSession].netPnlIdr.toLocaleString('id-ID')} · ${sessionPerf[weakestSession].losses}L) — ketatkan filter ADX/DI sesi ini`
      : flipStats.losses > ocoStats.losses && flipStats.netPnlIdr < 0
        ? `Meja 4 FLIP mengalami ${flipStats.losses}L — naikkan konfirmasi CHoCH/MSS sebelum rotasi`
        : totalLosses > 0
          ? `Total ${totalLosses} SL- dari ${closed.length} trade — jaga disiplin SL adaptif M1 & zona fresh`
          : `Performa bersih tanpa SL- pada ${closed.length} trade tersimpan di LocalStorage`;

  const meja1Guidance =
    weakestSession && sessionPerf[weakestSession].netPnlIdr < 0
      ? `Prioritaskan struktur bersih & STOP breakout saat sesi ${weakestSession}; maksimalkan sesi ${bestSession || 'aktif'} (WR ${overallWinRatePct}%).`
      : `Pertahankan eksekusi OCO Early Ignition + zona fresh (OCO ${ocoStats.wins}W/${ocoStats.losses}L · PF ${profitFactor}).`;
  const meja2Guidance =
    buyStats.total > 0
      ? `Historis BUY Lokal: ${buyStats.wins}W/${buyStats.losses}L (Rp ${buyStats.netPnlIdr.toLocaleString('id-ID')}) — ${buyStats.netPnlIdr < 0 ? 'ketatkan BE & kunci profit lebih cepat' : 'biarkan runner berkembang saat ADX naik'}.`
      : 'Belum ada sampel BUY tertutup di jurnal lokal — gunakan Smart BE 0.45x ATR & Trail dinamis.';
  const meja3Guidance =
    sellStats.total > 0
      ? `Historis SELL Lokal: ${sellStats.wins}W/${sellStats.losses}L (Rp ${sellStats.netPnlIdr.toLocaleString('id-ID')}) — ${sellStats.netPnlIdr < 0 ? 'ketatkan BE & waspadai SSL sweep' : 'maksimalkan runner SELL saat tren bearish'}.`
      : 'Belum ada sampel SELL tertutup di jurnal lokal — gunakan Smart BE 0.45x ATR & Trail dinamis.';
  const meja4Guidance =
    flipStats.total > 0
      ? `Historis FLIP Lokal: ${flipStats.wins}W/${flipStats.losses}L (Rp ${flipStats.netPnlIdr.toLocaleString('id-ID')}) — analisa Down-Top M1–M15 murni + validasi AI Indikator & Active FLIP Switch.`
      : 'FLIP analisa Down-Top M1–M15 murni (CHoCH/BOS MSS, Sweep, atau Exhaustion Pullback) + validasi AI Indikator -> OCO / Active FLIP Switch.';
  const meja5Guidance =
    weakestSession && sessionPerf[weakestSession].total >= 5 && sessionPerf[weakestSession].profitFactor < 0.8
      ? `Veto otomatis Boost A+ di sesi ${weakestSession} (PF ${sessionPerf[weakestSession].profitFactor}) hingga profit factor pulih >= 0.8.`
      : `Compounding adaptif aktif (Expectancy Rp ${expectancyIdr.toLocaleString('id-ID')}/trade · PF ${profitFactor}).`;
  const meja6Guidance = `Data ${closed.length} trade tertutup lokal aktif memberi umpan balik ke Meja 1–7 · Expiry 4m · Re-analyze 20s.`;

  const buildBucketPerf = (b: { total: number; wins: number; losses: number; netPnlIdr: number }): CrossDeskSessionPerf => ({
    total: b.total,
    wins: b.wins,
    be: Math.max(0, b.total - b.wins - b.losses),
    losses: b.losses,
    winRatePct: b.total > 0 ? Math.round((b.wins / b.total) * 100) : 0,
    netPnlIdr: b.netPnlIdr,
    profitFactor: b.losses > 0 && b.wins > 0 ? Number((b.wins / b.losses).toFixed(2)) : b.wins > 0 ? 9.99 : 0,
  });

  const adaptiveGuidance = `${dominantWinEdge} · ${dominantLossPattern}`;

  return {
    updatedAt: new Date().toISOString(),
    totalClosedTrades: closed.length,
    wins: totalWins,
    be: totalBe,
    losses: totalLosses,
    winRatePct: overallWinRatePct,
    overallWinRatePct,
    profitFactor,
    netPnlIdr,
    expectancyIdr,
    bySession: sessionPerf,
    sessionPerf,
    bySide: {
      BUY: buildBucketPerf(buyStats),
      SELL: buildBucketPerf(sellStats),
    },
    buyStats,
    sellStats,
    byEngine: {
      OCO: buildBucketPerf(ocoStats),
      FLIP: buildBucketPerf(flipStats),
    },
    ocoStats,
    flipStats,
    bestSession,
    weakestSession,
    adaptiveGuidance,
    dominantWinEdge,
    dominantLossPattern,
    deskGuidance: {
      meja1: meja1Guidance,
      meja2: meja2Guidance,
      meja3: meja3Guidance,
      meja4: meja4Guidance,
      meja5: meja5Guidance,
      meja6: meja6Guidance,
    },
  };
}

function normalizeCrossDeskLearningProfile(raw: any): CrossDeskLearningProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const totalClosedTrades = Number(raw.totalClosedTrades) || 0;
  const toPerf = (src: any): CrossDeskSessionPerf => {
    const total = Number(src?.total) || 0;
    const wins = Number(src?.wins) || 0;
    const losses = Number(src?.losses) || 0;
    const be = Number.isFinite(Number(src?.be)) ? Number(src.be) : Math.max(0, total - wins - losses);
    const winRatePct = Number.isFinite(Number(src?.winRatePct))
      ? Number(src.winRatePct)
      : total > 0
        ? Math.round((wins / total) * 100)
        : 0;
    const netPnlIdr = Number(src?.netPnlIdr) || 0;
    const profitFactor = Number.isFinite(Number(src?.profitFactor)) ? Number(src.profitFactor) : 0;
    return { total, wins, be, losses, winRatePct, netPnlIdr, profitFactor };
  };
  const rawSess = raw.bySession || raw.sessionPerf || {};
  const sessionPerf: Record<TradingSessionKey, CrossDeskSessionPerf> = {
    Asia: toPerf(rawSess.Asia),
    London: toPerf(rawSess.London),
    NewYork: toPerf(rawSess.NewYork),
  };
  const buyPerf = toPerf(raw.bySide?.BUY || raw.buyStats);
  const sellPerf = toPerf(raw.bySide?.SELL || raw.sellStats);
  const ocoPerf = toPerf(raw.byEngine?.OCO || raw.ocoStats);
  const flipPerf = toPerf(raw.byEngine?.FLIP || raw.flipStats);
  const overallWinRatePct = Number.isFinite(Number(raw.winRatePct))
    ? Number(raw.winRatePct)
    : Number(raw.overallWinRatePct) || 0;
  const wins = Number.isFinite(Number(raw.wins))
    ? Number(raw.wins)
    : sessionPerf.Asia.wins + sessionPerf.London.wins + sessionPerf.NewYork.wins;
  const be = Number.isFinite(Number(raw.be))
    ? Number(raw.be)
    : sessionPerf.Asia.be + sessionPerf.London.be + sessionPerf.NewYork.be;
  const losses = Number.isFinite(Number(raw.losses))
    ? Number(raw.losses)
    : sessionPerf.Asia.losses + sessionPerf.London.losses + sessionPerf.NewYork.losses;
  const dominantWinEdge = String(raw.dominantWinEdge || '');
  const dominantLossPattern = String(raw.dominantLossPattern || '');
  const adaptiveGuidance = String(
    raw.adaptiveGuidance ||
      [dominantWinEdge, dominantLossPattern].filter(Boolean).join(' · ') ||
      ''
  );
  return {
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
    totalClosedTrades,
    wins,
    be,
    losses,
    winRatePct: overallWinRatePct,
    overallWinRatePct,
    profitFactor: Number.isFinite(Number(raw.profitFactor)) ? Number(raw.profitFactor) : 0,
    netPnlIdr: Number(raw.netPnlIdr) || 0,
    expectancyIdr: Number(raw.expectancyIdr) || 0,
    bySession: sessionPerf,
    sessionPerf,
    bySide: { BUY: buyPerf, SELL: sellPerf },
    buyStats: { total: buyPerf.total, wins: buyPerf.wins, losses: buyPerf.losses, netPnlIdr: buyPerf.netPnlIdr },
    sellStats: { total: sellPerf.total, wins: sellPerf.wins, losses: sellPerf.losses, netPnlIdr: sellPerf.netPnlIdr },
    byEngine: { OCO: ocoPerf, FLIP: flipPerf },
    ocoStats: { total: ocoPerf.total, wins: ocoPerf.wins, losses: ocoPerf.losses, netPnlIdr: ocoPerf.netPnlIdr },
    flipStats: { total: flipPerf.total, wins: flipPerf.wins, losses: flipPerf.losses, netPnlIdr: flipPerf.netPnlIdr },
    bestSession: raw.bestSession ?? null,
    weakestSession: raw.weakestSession ?? null,
    adaptiveGuidance,
    dominantWinEdge,
    dominantLossPattern,
    deskGuidance: raw.deskGuidance || {
      meja1: '',
      meja2: '',
      meja3: '',
      meja4: '',
      meja5: '',
      meja6: '',
    },
  };
}

let persistedPendingConfigsByAccount: Record<string, ActivePendingOrderConfig> = {};

function persistAccountActivePendingConfig(accountId: string, cfg: ActivePendingOrderConfig | null): void {
  const key = String(accountId || '').trim();
  if (!key) return;
  if (cfg && Object.keys(cfg.orders || {}).length > 0) {
    persistedPendingConfigsByAccount[key] = {
      ...cfg,
      sessionParams: { ...cfg.sessionParams },
      orders: { ...cfg.orders },
    };
  } else {
    if (!(key in persistedPendingConfigsByAccount)) return;
    delete persistedPendingConfigsByAccount[key];
  }
  savePersistedAuditorSharedState();
}

function parseTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw);
    if (Number.isFinite(num) && num > 1_000_000_000_000) return num;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function sanitizeAuditorDirectiveState(raw: unknown, now: number = Date.now()): AuditorDirectiveState | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, any>;
  const issuedAt = parseTimestampMs(src.issuedAt) || now;
  const action: AuditorActionType =
    String(src.action || '').trim().toUpperCase() === 'COOLDOWN' ? 'COOLDOWN' : 'UPDATE_RULES';
  const cooldownMinutes =
    action === 'COOLDOWN'
      ? Math.min(5, Math.max(1, Math.round(Number(src.cooldownMinutes) || 3)))
      : 0;
  const rawCooldownUntil = parseTimestampMs(src.cooldownUntil);
  const cooldownUntil =
    action === 'COOLDOWN' && rawCooldownUntil > now
      ? Math.min(now + 5 * 60 * 1000, rawCooldownUntil)
      : 0;
  const sessionParams = sanitizeServerAllSessionParams(src.sessionParams ?? latestSyncedSessionParams);
  const orderModes =
    src.orderModes && typeof src.orderModes === 'object'
      ? sanitizeServerAllSessionOrderModes(src.orderModes)
      : undefined;
  const adxOperators =
    src.adxOperators && typeof src.adxOperators === 'object'
      ? sanitizeServerAllSessionAdxOperators(src.adxOperators)
      : undefined;
  const biasMandates =
    src.biasMandates && typeof src.biasMandates === 'object'
      ? sanitizeServerAllSessionBiasMandates(src.biasMandates)
      : undefined;
  const deskDirectives =
    src.deskDirectives && typeof src.deskDirectives === 'object'
      ? sanitizeServerDeskDirectives(src.deskDirectives)
      : undefined;
  const slRiskDirectives =
    src.slRiskDirectives && typeof src.slRiskDirectives === 'object'
      ? sanitizeServerSlRiskDirectives(src.slRiskDirectives)
      : undefined;
  const teamDeskParams =
    src.teamDeskParams && typeof src.teamDeskParams === 'object'
      ? sanitizeServerTeamDeskParams(src.teamDeskParams)
      : undefined;
  const affectedDesks = Array.isArray(src.affectedDesks)
    ? src.affectedDesks.filter((d: unknown): d is TeamDeskId => isValidTeamDeskIdServer(d))
    : undefined;
  const retroEvaluation =
    src.retroEvaluation && typeof src.retroEvaluation === 'object'
      ? sanitizeServerRetroEvaluation(src.retroEvaluation) ?? undefined
      : undefined;
  const lessonEntry =
    src.lessonEntry && typeof src.lessonEntry === 'object' && typeof src.lessonEntry.id === 'string'
      ? (src.lessonEntry as AuditorLessonRecord)
      : undefined;

  return {
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : `DIR-${issuedAt}`,
    action,
    cooldownMinutes,
    cooldownUntil,
    issuedAt,
    reasoning: typeof src.reasoning === 'string' ? src.reasoning : '',
    ocoMessage: typeof src.ocoMessage === 'string' ? src.ocoMessage : '',
    flipMessage: typeof src.flipMessage === 'string' ? src.flipMessage : '',
    deskDirectives,
    slRiskDirectives,
    teamDeskParams,
    affectedDesks,
    retroEvaluation,
    orderModes,
    adxOperators,
    biasMandates,
    mistakeAnalysis: typeof src.mistakeAnalysis === 'string' ? src.mistakeAnalysis : undefined,
    learnedRule: typeof src.learnedRule === 'string' ? src.learnedRule : undefined,
    prevAdjustmentVerdict:
      src.prevAdjustmentVerdict === 'IMPROVED' ||
      src.prevAdjustmentVerdict === 'REPEATED_MISTAKE' ||
      src.prevAdjustmentVerdict === 'NEUTRAL' ||
      src.prevAdjustmentVerdict === 'INITIAL'
        ? src.prevAdjustmentVerdict
        : undefined,
    lessonEntry,
    sessionParams,
  };
}

function savePersistedAuditorSharedState(): void {
  try {
    const payload: PersistedAuditorSharedState = {
      version: 5,
      sessionParams: latestSyncedSessionParams,
      sessionOrderModes: latestSyncedOrderModes,
      sessionAdxOperators: latestSyncedAdxOperators,
      sessionBiasMandates: latestSyncedBiasMandates,
      teamDeskParams: latestSyncedTeamDeskParams,
      deskDirectives: latestSyncedDeskDirectives,
      slRiskDirectives: latestSyncedSlRiskDirectives,
      compoundingPlan: latestSyncedCompoundingPlan,
      manualBaseBalanceIdr: latestManualBaseBalanceIdr,
      teamLessons: teamLongTermLessons.slice(0, 24),
      retroEvaluations: directiveRetroEvaluations.slice(0, 10),
      teamOpsCounters,
      lastDirectiveBaseline,
      latestDirective: latestAuditorDirective,
      auditorCooldownUntil: latestSyncedAuditorCooldownUntil,
      updatedAt: latestSyncedUpdatedAt,
      lessons: auditorLessonMemory.slice(0, 20),
      activePendingConfigsByAccount: persistedPendingConfigsByAccount,
      crossDeskLearning: latestCrossDeskLearning,
    };
    const tmpPath = `${AUDITOR_SHARED_STATE_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, AUDITOR_SHARED_STATE_FILE);
  } catch (err) {
    console.warn('[MEJA 7] Gagal menyimpan shared state ke disk:', err);
  }
}

function loadPersistedAuditorSharedState(): void {
  try {
    if (!fs.existsSync(AUDITOR_SHARED_STATE_FILE)) return;
    const raw = fs.readFileSync(AUDITOR_SHARED_STATE_FILE, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as Partial<PersistedAuditorSharedState>;
    const now = Date.now();
    if (parsed.sessionParams) {
      latestSyncedSessionParams = sanitizeServerAllSessionParams(parsed.sessionParams);
    }
    if (parsed.sessionOrderModes) {
      latestSyncedOrderModes = sanitizeServerAllSessionOrderModes(parsed.sessionOrderModes);
    }
    if (parsed.sessionAdxOperators) {
      latestSyncedAdxOperators = sanitizeServerAllSessionAdxOperators(parsed.sessionAdxOperators);
    }
    const bootSession = getWitaTradingSession(new Date(now));
    if (parsed.sessionBiasMandates) {
      latestSyncedBiasMandates = enforceServerActiveSessionBiasMandates(
        sanitizeServerAllSessionBiasMandates(parsed.sessionBiasMandates),
        bootSession
      );
    }
    if (parsed.teamDeskParams) {
      latestSyncedTeamDeskParams = sanitizeServerTeamDeskParams(parsed.teamDeskParams);
    }
    if (parsed.deskDirectives) {
      latestSyncedDeskDirectives = sanitizeServerDeskDirectives(parsed.deskDirectives);
    }
    if (parsed.slRiskDirectives) {
      latestSyncedSlRiskDirectives = sanitizeServerSlRiskDirectives(parsed.slRiskDirectives);
    }
    if (parsed.compoundingPlan) {
      latestSyncedCompoundingPlan = sanitizeServerCompoundingPlan(parsed.compoundingPlan);
    }
    if (
      typeof parsed.manualBaseBalanceIdr === 'number' &&
      Number.isFinite(parsed.manualBaseBalanceIdr) &&
      parsed.manualBaseBalanceIdr > 0
    ) {
      latestManualBaseBalanceIdr = Math.max(10_000, Math.round(parsed.manualBaseBalanceIdr));
    } else if (latestSyncedCompoundingPlan.startingCapitalIdr > 0) {
      latestManualBaseBalanceIdr = Math.max(10_000, Math.round(latestSyncedCompoundingPlan.startingCapitalIdr));
    }
    if (Array.isArray(parsed.teamLessons)) {
      teamLongTermLessons = parsed.teamLessons
        .map((x) => sanitizeServerTeamLesson(x))
        .filter((x): x is TeamLessonRecord => Boolean(x))
        .slice(0, 24);
    }
    if (Array.isArray(parsed.retroEvaluations)) {
      directiveRetroEvaluations = parsed.retroEvaluations
        .map((x) => sanitizeServerRetroEvaluation(x))
        .filter((x): x is DirectiveRetroEvaluation => Boolean(x))
        .slice(0, 10);
    }
    if (parsed.teamOpsCounters && typeof parsed.teamOpsCounters === 'object') {
      teamOpsCounters = {
        ...createEmptyTeamOpsCounters(),
        ...parsed.teamOpsCounters,
      };
    }
    if (parsed.lastDirectiveBaseline && typeof parsed.lastDirectiveBaseline === 'object') {
      lastDirectiveBaseline = parsed.lastDirectiveBaseline;
    }
    const rawUpdated = parseTimestampMs(parsed.updatedAt);
    const restoredDirective = sanitizeAuditorDirectiveState(parsed.latestDirective, now);
    if (restoredDirective) {
      latestAuditorDirective = restoredDirective;
      // Only let restoredDirective overwrite synced multi-TF sessionParams if the directive is strictly newer than the last synced update
      if (restoredDirective.issuedAt > rawUpdated + 500 || !parsed.sessionParams) {
        latestSyncedSessionParams = restoredDirective.sessionParams;
        if (restoredDirective.orderModes) {
          latestSyncedOrderModes = restoredDirective.orderModes;
        }
        if (restoredDirective.adxOperators) {
          latestSyncedAdxOperators = restoredDirective.adxOperators;
        }
        if (restoredDirective.biasMandates) {
          latestSyncedBiasMandates = enforceServerActiveSessionBiasMandates(
            restoredDirective.biasMandates,
            bootSession
          );
        }
        if (restoredDirective.teamDeskParams) {
          latestSyncedTeamDeskParams = restoredDirective.teamDeskParams;
        }
        if (restoredDirective.deskDirectives) {
          latestSyncedDeskDirectives = restoredDirective.deskDirectives;
        }
        if (restoredDirective.slRiskDirectives) {
          latestSyncedSlRiskDirectives = restoredDirective.slRiskDirectives;
        }
      }
    }
    const rawCd = Number(parsed.auditorCooldownUntil);
    latestSyncedAuditorCooldownUntil =
      Number.isFinite(rawCd) && rawCd > now ? Math.min(now + 5 * 60 * 1000, rawCd) : 0;
    latestSyncedUpdatedAt = Math.max(rawUpdated, restoredDirective?.issuedAt || 0);
    if (parsed.crossDeskLearning && typeof parsed.crossDeskLearning === 'object') {
      latestCrossDeskLearning = normalizeCrossDeskLearningProfile(parsed.crossDeskLearning);
    }
    if (Array.isArray(parsed.lessons)) {
      auditorLessonMemory = parsed.lessons
        .filter((x): x is AuditorLessonRecord => Boolean(x && typeof x === 'object' && typeof x.id === 'string'))
        .slice(0, 20);
    }
    if (parsed.activePendingConfigsByAccount && typeof parsed.activePendingConfigsByAccount === 'object') {
      const restoredPendingMap: Record<string, ActivePendingOrderConfig> = {};
      for (const [accKey, rawCfg] of Object.entries(parsed.activePendingConfigsByAccount)) {
        if (!accKey || !rawCfg || typeof rawCfg !== 'object') continue;
        const cfgObj = rawCfg as ActivePendingOrderConfig;
        const cfgAgeMs = now - Number(cfgObj.updatedAt || 0);
        // Only restore configs from the last 30 minutes to avoid stale historical entries
        if (cfgObj.orders && typeof cfgObj.orders === 'object' && Object.keys(cfgObj.orders).length > 0 && cfgAgeMs <= 30 * 60 * 1000) {
          restoredPendingMap[accKey] = cfgObj;
        }
      }
      persistedPendingConfigsByAccount = restoredPendingMap;
    }
  } catch (err) {
    console.warn('[MEJA 7] Gagal memuat shared state dari disk:', err);
  }
}

function resolveActiveAuditorRules(now: number = Date.now()): {
  activeSession: TradingSessionKey;
  activeDirective: AuditorDirectiveState | null;
  sessionParams: AllSessionOcoParams;
  activeSessionParams: SessionOcoParams;
  sessionOrderModes: AllSessionOrderModes;
  activeOrderMode: OcoOrderMode;
  sessionAdxOperators: AllSessionAdxOperators;
  activeAdxOperator: AdxOperator;
  sessionBiasMandates: AllSessionBiasMandates;
  activeBiasMandate: BiasMandate;
  teamDeskParams: TeamDeskParameters;
  deskDirectives: DeskDirectivesMap;
  slRiskDirectives: SlRiskDirectivesMap;
  teamLessons: TeamLessonRecord[];
  retroEvaluations: DirectiveRetroEvaluation[];
  auditorCooldownUntil: number;
  authoritativeUpdatedAt: number;
} {
  let dirty = false;
  if (latestAuditorDirective && latestAuditorDirective.cooldownUntil > 0 && latestAuditorDirective.cooldownUntil <= now) {
    latestAuditorDirective = { ...latestAuditorDirective, cooldownUntil: 0 };
    dirty = true;
  }
  if (latestSyncedAuditorCooldownUntil > 0 && latestSyncedAuditorCooldownUntil <= now) {
    latestSyncedAuditorCooldownUntil = 0;
    dirty = true;
  }

  const activeDirective = latestAuditorDirective;
  if (activeDirective && activeDirective.issuedAt > latestSyncedUpdatedAt + 500) {
    if (!areSessionOcoParamsEqual(latestSyncedSessionParams, activeDirective.sessionParams)) {
      latestSyncedSessionParams = activeDirective.sessionParams;
      dirty = true;
    }
    if (
      activeDirective.orderModes &&
      !areSessionOrderModesEqual(latestSyncedOrderModes, activeDirective.orderModes)
    ) {
      latestSyncedOrderModes = activeDirective.orderModes;
      dirty = true;
    }
    if (
      activeDirective.adxOperators &&
      !areSessionAdxOperatorsEqual(latestSyncedAdxOperators, activeDirective.adxOperators)
    ) {
      latestSyncedAdxOperators = activeDirective.adxOperators;
      dirty = true;
    }
    if (activeDirective.biasMandates) {
      const currSessForDir = getWitaTradingSession(new Date(now));
      const scopedDirectiveBias = enforceServerActiveSessionBiasMandates(
        activeDirective.biasMandates,
        currSessForDir
      );
      if (!areSessionBiasMandatesEqual(latestSyncedBiasMandates, scopedDirectiveBias)) {
        latestSyncedBiasMandates = scopedDirectiveBias;
        dirty = true;
      }
    }
    if (
      activeDirective.teamDeskParams &&
      !areTeamDeskParamsEqual(latestSyncedTeamDeskParams, activeDirective.teamDeskParams)
    ) {
      latestSyncedTeamDeskParams = activeDirective.teamDeskParams;
      dirty = true;
    }
    if (activeDirective.deskDirectives) {
      latestSyncedDeskDirectives = activeDirective.deskDirectives;
    }
    if (activeDirective.slRiskDirectives) {
      latestSyncedSlRiskDirectives = activeDirective.slRiskDirectives;
    }
    if (activeDirective.action === 'UPDATE_RULES' && latestSyncedAuditorCooldownUntil > 0 && latestSyncedUpdatedAt <= activeDirective.issuedAt) {
      latestSyncedAuditorCooldownUntil = 0;
      dirty = true;
    }
  }

  const activeSession = getWitaTradingSession(new Date(now));
  const enforcedBiasMandates = enforceServerActiveSessionBiasMandates(
    latestSyncedBiasMandates,
    activeSession
  );
  if (!areSessionBiasMandatesEqual(latestSyncedBiasMandates, enforcedBiasMandates)) {
    latestSyncedBiasMandates = enforcedBiasMandates;
    if (latestAuditorDirective?.biasMandates) {
      latestAuditorDirective = {
        ...latestAuditorDirective,
        biasMandates: enforcedBiasMandates,
      };
    }
    dirty = true;
  }

  if (dirty) {
    savePersistedAuditorSharedState();
  }

  const sessionParams = latestSyncedSessionParams;
  const sessionOrderModes = latestSyncedOrderModes;
  const sessionAdxOperators = latestSyncedAdxOperators;
  const sessionBiasMandates = latestSyncedBiasMandates;
  const rawMaxCd = Math.max(
    activeDirective && activeDirective.cooldownUntil > now ? activeDirective.cooldownUntil : 0,
    latestSyncedAuditorCooldownUntil > now ? latestSyncedAuditorCooldownUntil : 0
  );
  const auditorCooldownUntil = rawMaxCd > now ? Math.min(now + 5 * 60 * 1000, rawMaxCd) : 0;
  const authoritativeUpdatedAt = Math.max(latestSyncedUpdatedAt, activeDirective?.issuedAt || 0);

  return {
    activeSession,
    activeDirective,
    sessionParams,
    activeSessionParams: sessionParams[activeSession],
    sessionOrderModes,
    activeOrderMode: sessionOrderModes[activeSession],
    sessionAdxOperators,
    activeAdxOperator: sessionAdxOperators[activeSession],
    sessionBiasMandates,
    activeBiasMandate: sessionBiasMandates[activeSession],
    teamDeskParams: latestSyncedTeamDeskParams,
    deskDirectives: latestSyncedDeskDirectives,
    slRiskDirectives: latestSyncedSlRiskDirectives,
    teamLessons: teamLongTermLessons.slice(0, 24),
    retroEvaluations: directiveRetroEvaluations.slice(0, 10),
    auditorCooldownUntil,
    authoritativeUpdatedAt,
  };
}

loadPersistedAuditorSharedState();

// ==========================================
// ANTI-DEADLOCK MANDAT BIAS (15m) & AUTO-DECAY THRESHOLD OCO (15m / 25% -> BASELINE)
// ==========================================
const MANDATE_BLOCK_DOWNGRADE_MS = 15 * 60 * 1000; // 15 menit (1 candle M15) sebelum auto-downgrade ke AUTO_6TF
const AUTO_DECAY_INTERVAL_MS = 15 * 60 * 1000; // Pelonggaran bertahap setiap 15 menit tanpa entry
const AUTO_DECAY_STEP_RATIO = 0.25; // Longgarkan 25% menuju baseline default per siklus

interface AntiDeadlockRuntimeState {
  mandateBlockedSinceMs: number;
  mandateBlockedSession: TradingSessionKey | null;
  mandateBlockedValue: BiasMandate | null;
  mandateBlockReason: string | null;
  lastDowngradedAtIso: string | null;
  lastDowngradedFrom: BiasMandate | null;
  lastDowngradeSummary: string | null;
  lastOcoEntryOrAuditAtMs: number;
  lastOcoDecayAtMs: number;
  totalOcoDecaySteps: number;
  lastOcoDecayAtIso: string | null;
  lastOcoDecaySummary: string | null;
  lastSnapshot: AuditorAntiDeadlockSnapshot | null;
}

const antiDeadlockRuntime: AntiDeadlockRuntimeState = {
  mandateBlockedSinceMs: 0,
  mandateBlockedSession: null,
  mandateBlockedValue: null,
  mandateBlockReason: null,
  lastDowngradedAtIso: null,
  lastDowngradedFrom: null,
  lastDowngradeSummary: null,
  lastOcoEntryOrAuditAtMs: 0,
  lastOcoDecayAtMs: 0,
  totalOcoDecaySteps: 0,
  lastOcoDecayAtIso: null,
  lastOcoDecaySummary: null,
  lastSnapshot: null,
};

function resetAntiDeadlockTimers(nowMs: number, isManualReset = false): void {
  antiDeadlockRuntime.mandateBlockedSinceMs = 0;
  antiDeadlockRuntime.mandateBlockedSession = null;
  antiDeadlockRuntime.mandateBlockedValue = null;
  antiDeadlockRuntime.mandateBlockReason = null;
  antiDeadlockRuntime.lastOcoEntryOrAuditAtMs = nowMs;
  antiDeadlockRuntime.lastOcoDecayAtMs = nowMs;
  if (isManualReset) {
    antiDeadlockRuntime.totalOcoDecaySteps = 0;
    antiDeadlockRuntime.lastOcoDecayAtIso = null;
    antiDeadlockRuntime.lastOcoDecaySummary = null;
    antiDeadlockRuntime.lastDowngradedAtIso = null;
    antiDeadlockRuntime.lastDowngradedFrom = null;
    antiDeadlockRuntime.lastDowngradeSummary = null;
  }
}

function detectOneWayMandateBlock(
  mandate: BiasMandate,
  indicators: any
): { blocked: boolean; reason: string | null; hardStructureOrSweepBlocked: boolean } {
  if (mandate !== 'BULLISH_ONLY' && mandate !== 'BEARISH_ONLY') {
    return { blocked: false, reason: null, hardStructureOrSweepBlocked: false };
  }
  const reasons: string[] = [];
  let hardStructureOrSweepBlocked = false;

  const ms = indicators?.marketStructure;
  const opposingZoneBlocking =
    ms?.confluenceStatus === 'COUNTER_ZONE_WARNING' || Boolean(ms?.opposingZoneBlocking);
  if (opposingZoneBlocking) {
    const structBias = String(ms?.structureBias || 'NEUTRAL').toUpperCase();
    const opposesMandate =
      (mandate === 'BULLISH_ONLY' && structBias !== 'BULLISH') ||
      (mandate === 'BEARISH_ONLY' && structBias !== 'BEARISH') ||
      Boolean(ms?.opposingZoneBlocking);
    if (opposesMandate) {
      hardStructureOrSweepBlocked = true;
      reasons.push(
        `COUNTER_ZONE_WARNING (${ms?.opposingZoneLabel || 'Zona Lawan Supply/Demand/SBR/RBS'})`
      );
    }
  }

  const sweep = indicators?.liquiditySweep;
  if (sweep && (sweep.adxDmsConfirmed || Number(sweep.confidenceScore || 0) >= 64)) {
    const sweepType = String(sweep.sweepType || '').toUpperCase();
    const bslBlocksBull = mandate === 'BULLISH_ONLY' && sweepType === 'BSL_SWEEP';
    const sslBlocksBear = mandate === 'BEARISH_ONLY' && sweepType === 'SSL_SWEEP';
    if (bslBlocksBull || sslBlocksBear || Boolean(sweep.opposesEffectiveBias)) {
      hardStructureOrSweepBlocked = true;
      reasons.push(
        `${sweepType || 'BSL/SSL Sweep'} (Skor ${Math.round(Number(sweep.confidenceScore || 0))}%)`
      );
    }
  }

  const pb = indicators?.pullbackReversal;
  if (pb && (pb.reversalConfirmed || pb.reversalAlert)) {
    const revDir = String(pb.reversalDirection || '').toUpperCase();
    const revOpposes =
      (mandate === 'BULLISH_ONLY' && revDir === 'BEARISH') ||
      (mandate === 'BEARISH_ONLY' && revDir === 'BULLISH');
    if (revOpposes) {
      reasons.push(`Reversal ${revDir} (${pb.phase || 'ALERT'})`);
    }
  }

  if (indicators?.biasAlignmentStatus === 'CONFLICT') {
    const consensus = indicators?.topDown?.consensusBias || 'LAWAN';
    reasons.push(`Konflik 6-TF (${consensus} vs ${mandate})`);
  }

  return {
    blocked: reasons.length > 0,
    reason: reasons.length > 0 ? reasons.join(' · ') : null,
    hardStructureOrSweepBlocked,
  };
}

function findTightOcoSessionParams(
  params: SessionOcoParams,
  adxOperator: AdxOperator,
  teamDeskParams: TeamDeskParameters
): { tightLabels: string[]; hasTightParams: boolean } {
  const tightLabels: string[] = [];
  if (params.minScore > FACTORY_SESSION_PARAM.minScore) {
    tightLabels.push(`minScore ${params.minScore}>${FACTORY_SESSION_PARAM.minScore}`);
  }
  const adxPairs: Array<[keyof SessionOcoParams, string]> = [
    ['adxH4', 'ADX H4'],
    ['adxH1', 'ADX H1'],
    ['adxM30', 'ADX M30'],
    ['adxM15', 'ADX M15'],
    ['adxM5', 'ADX M5'],
    ['adxM1', 'ADX M1'],
  ];
  for (const [key, label] of adxPairs) {
    const val = Number(params[key]);
    const base = Number(FACTORY_SESSION_PARAM[key]);
    const isTight = adxOperator === 'LTE' ? val < base : val > base;
    if (isTight) {
      tightLabels.push(`${label} ${val}`);
    }
  }
  const diffPairs: Array<[keyof SessionOcoParams, string]> = [
    ['diffH4', 'DI H4'],
    ['diffH1', 'DI H1'],
    ['diffM30', 'DI M30'],
    ['diffM15', 'DI M15'],
    ['diffM5', 'DI M5'],
    ['diffM1', 'DI M1'],
  ];
  for (const [key, label] of diffPairs) {
    const val = Number(params[key]);
    const base = Number(FACTORY_SESSION_PARAM[key]);
    if (val > base + 0.05) {
      tightLabels.push(`${label} ${val.toFixed(1)}`);
    }
  }
  if (teamDeskParams.meja2Buy.cautionMode === 'PAUSE_SIDE') {
    tightLabels.push('BUY PAUSE_SIDE');
  }
  if (teamDeskParams.meja3Sell.cautionMode === 'PAUSE_SIDE') {
    tightLabels.push('SELL PAUSE_SIDE');
  }
  if (teamDeskParams.meja1Oco.structureAnchorPriority === 'CONFLUENCE_ONLY') {
    tightLabels.push('M1 CONFLUENCE_ONLY');
  }
  return { tightLabels, hasTightParams: tightLabels.length > 0 };
}

function decayNumericTowardBaseline(
  currentVal: number,
  baselineVal: number,
  minStep: number,
  decimals: number
): number {
  const diff = baselineVal - currentVal;
  if (Math.abs(diff) <= minStep) return baselineVal;
  const rawMove = diff * AUTO_DECAY_STEP_RATIO;
  const clampedMove =
    diff > 0 ? Math.max(minStep, rawMove) : Math.min(-minStep, rawMove);
  const nextVal = currentVal + clampedMove;
  if ((diff > 0 && nextVal >= baselineVal) || (diff < 0 && nextVal <= baselineVal)) {
    return baselineVal;
  }
  return decimals === 0 ? Math.round(nextVal) : Number(nextVal.toFixed(decimals));
}

function syncMutatedAuditorRulesToAccountStates(activeSession: TradingSessionKey): void {
  for (const st of accountEngineStates.values()) {
    st.sessionParams = latestSyncedSessionParams;
    st.sessionBiasMandates = latestSyncedBiasMandates;
    st.biasMandate = latestSyncedBiasMandates[activeSession];
    st.activeSession = activeSession;
    st.learning.currentAdxThreshold = latestSyncedSessionParams[activeSession].adxH4;
    st.pendingRulesUpdateRefresh = true;
    st.consecutiveBiasConflictTicks = 0;
    st.lastConflictSignature = '';
  }
  cachedAdxSnapshot.expiresAt = 0;
}

function buildAntiDeadlockStatusSnapshot(
  resolved: ReturnType<typeof resolveActiveAuditorRules>,
  nowMs: number,
  ringSquadGuard?: RingSquadAntiDeadlockGuardSnapshot
): AuditorAntiDeadlockSnapshot {
  const activeSession = resolved.activeSession;
  const currentMandate = resolved.activeBiasMandate;
  const tightCheck = findTightOcoSessionParams(
    resolved.activeSessionParams,
    resolved.activeAdxOperator,
    resolved.teamDeskParams
  );

  const isCountingMandate =
    (currentMandate === 'BULLISH_ONLY' || currentMandate === 'BEARISH_ONLY') &&
    antiDeadlockRuntime.mandateBlockedSinceMs > 0 &&
    antiDeadlockRuntime.mandateBlockedSession === activeSession;
  const blockedElapsedSec = isCountingMandate
    ? Math.max(0, Math.floor((nowMs - antiDeadlockRuntime.mandateBlockedSinceMs) / 1000))
    : 0;

  const recentlyDowngraded =
    Boolean(antiDeadlockRuntime.lastDowngradedAtIso) &&
    currentMandate === 'AUTO_6TF' &&
    nowMs - Date.parse(antiDeadlockRuntime.lastDowngradedAtIso || '1970-01-01') <= 30 * 60 * 1000;

  const decayAnchorMs = Math.max(
    antiDeadlockRuntime.lastOcoEntryOrAuditAtMs,
    antiDeadlockRuntime.lastOcoDecayAtMs
  );
  const idleElapsedSec =
    tightCheck.hasTightParams && decayAnchorMs > 0
      ? Math.max(0, Math.floor((nowMs - decayAnchorMs) / 1000))
      : 0;
  const recentlyDecayed =
    Boolean(antiDeadlockRuntime.lastOcoDecayAtIso) &&
    nowMs - Date.parse(antiDeadlockRuntime.lastOcoDecayAtIso || '1970-01-01') <= 20 * 60 * 1000;

  const snapshot: AuditorAntiDeadlockSnapshot = {
    mandateGuard: {
      status: isCountingMandate
        ? 'BLOCKED_COUNTING'
        : recentlyDowngraded
          ? 'AUTO_DOWNGRADED'
          : 'CLEAR',
      activeSession,
      currentMandate,
      previousMandate: antiDeadlockRuntime.lastDowngradedFrom,
      blockReason: isCountingMandate ? antiDeadlockRuntime.mandateBlockReason : null,
      blockedElapsedSec,
      thresholdSec: Math.round(MANDATE_BLOCK_DOWNGRADE_MS / 1000),
      lastDowngradedAt: antiDeadlockRuntime.lastDowngradedAtIso,
      lastDowngradeSummary: antiDeadlockRuntime.lastDowngradeSummary,
    },
    ocoAutoDecay: {
      status: !tightCheck.hasTightParams
        ? 'AT_BASELINE'
        : recentlyDecayed && antiDeadlockRuntime.totalOcoDecaySteps > 0
          ? 'DECAYING'
          : 'COUNTING_IDLE',
      activeSession,
      tightParamCount: tightCheck.tightLabels.length,
      tightParamLabels: tightCheck.tightLabels.slice(0, 6),
      idleElapsedSec,
      intervalSec: Math.round(AUTO_DECAY_INTERVAL_MS / 1000),
      decayStepPct: Math.round(AUTO_DECAY_STEP_RATIO * 100),
      totalDecaySteps: antiDeadlockRuntime.totalOcoDecaySteps,
      lastDecayAt: antiDeadlockRuntime.lastOcoDecayAtIso,
      lastDecaySummary: antiDeadlockRuntime.lastOcoDecaySummary,
    },
    ringSquadGuard: ringSquadGuard ?? getLatestRingSquadSnapshot()?.antiDeadlock,
    updatedAt: new Date(nowMs).toISOString(),
  };

  antiDeadlockRuntime.lastSnapshot = snapshot;
  return snapshot;
}

function evaluateAntiDeadlockAndAutoDecay(params: {
  nowMs: number;
  resolved: ReturnType<typeof resolveActiveAuditorRules>;
  indicators: any;
  isWeekendWita: boolean;
  isOcoSessionLocked: boolean;
  hasOpenOrPendingOco: boolean;
  hasNewsHalt: boolean;
  placedEntryNow: boolean;
  ringSquadGuard?: RingSquadAntiDeadlockGuardSnapshot;
}): {
  mutatedRules: boolean;
  emittedLogs: BackendEngineLogItem[];
  snapshot: AuditorAntiDeadlockSnapshot;
} {
  const {
    nowMs,
    resolved,
    indicators,
    isWeekendWita,
    isOcoSessionLocked,
    hasOpenOrPendingOco,
    hasNewsHalt,
    placedEntryNow,
    ringSquadGuard,
  } = params;
  const nowIso = new Date(nowMs).toISOString();
  const activeSession = resolved.activeSession;
  const emittedLogs: BackendEngineLogItem[] = [];
  let mutatedRules = false;

  // 1) Mandat Bias Auto-Downgrade (15 menit terblokir zona lawan / BSL-SSL Sweep / Reversal / Konflik 6-TF -> AUTO_6TF)
  const currentMandate = resolved.activeBiasMandate;
  const blockCheck = detectOneWayMandateBlock(currentMandate, indicators);

  if (
    !isWeekendWita &&
    !hasOpenOrPendingOco &&
    (currentMandate === 'BULLISH_ONLY' || currentMandate === 'BEARISH_ONLY') &&
    blockCheck.blocked
  ) {
    if (
      antiDeadlockRuntime.mandateBlockedSinceMs <= 0 ||
      antiDeadlockRuntime.mandateBlockedSession !== activeSession ||
      antiDeadlockRuntime.mandateBlockedValue !== currentMandate
    ) {
      antiDeadlockRuntime.mandateBlockedSinceMs = nowMs;
      antiDeadlockRuntime.mandateBlockedSession = activeSession;
      antiDeadlockRuntime.mandateBlockedValue = currentMandate;
      antiDeadlockRuntime.mandateBlockReason = blockCheck.reason;
    } else {
      antiDeadlockRuntime.mandateBlockReason = blockCheck.reason;
      const elapsedBlockedMs = nowMs - antiDeadlockRuntime.mandateBlockedSinceMs;
      if (elapsedBlockedMs >= MANDATE_BLOCK_DOWNGRADE_MS) {
        const prevMandate = currentMandate;
        const nextMandates: AllSessionBiasMandates = {
          ...latestSyncedBiasMandates,
          [activeSession]: 'AUTO_6TF',
        };
        latestSyncedBiasMandates = enforceServerActiveSessionBiasMandates(
          nextMandates,
          activeSession
        );
        if (latestAuditorDirective) {
          latestAuditorDirective = {
            ...latestAuditorDirective,
            biasMandates: latestSyncedBiasMandates,
          };
        }
        latestSyncedUpdatedAt = nowMs;
        syncMutatedAuditorRulesToAccountStates(activeSession);
        savePersistedAuditorSharedState();
        mutatedRules = true;

        const summary = `Mandat ${prevMandate} sesi ${activeSession} terblokir (${blockCheck.reason}) ≥ 15m → otomatis turun ke AUTO_6TF`;
        antiDeadlockRuntime.mandateBlockedSinceMs = 0;
        antiDeadlockRuntime.mandateBlockedSession = null;
        antiDeadlockRuntime.mandateBlockedValue = null;
        antiDeadlockRuntime.mandateBlockReason = null;
        antiDeadlockRuntime.lastDowngradedAtIso = nowIso;
        antiDeadlockRuntime.lastDowngradedFrom = prevMandate;
        antiDeadlockRuntime.lastDowngradeSummary = summary;

        emittedLogs.push({
          division: '[7. AI AUDITOR]',
          message: `[ANTI-DEADLOCK MANDAT 15m] ${summary} agar arah struktur pasar terbaru tetap dapat dievaluasi tanpa perlu Reset manual.`,
          type: 'cyber',
        });
      }
    }
  } else {
    antiDeadlockRuntime.mandateBlockedSinceMs = 0;
    antiDeadlockRuntime.mandateBlockedSession = null;
    antiDeadlockRuntime.mandateBlockedValue = null;
    antiDeadlockRuntime.mandateBlockReason = null;
  }

  // 2) Auto-Decay 15 Menit (Longgarkan 25% -> Baseline Default) saat pasar sepi tanpa entry lolos
  if (placedEntryNow || hasOpenOrPendingOco) {
    antiDeadlockRuntime.lastOcoEntryOrAuditAtMs = nowMs;
  }

  const latestAfterMandate = mutatedRules ? resolveActiveAuditorRules(nowMs) : resolved;
  const activeParams = latestAfterMandate.activeSessionParams;
  const activeOp = latestAfterMandate.activeAdxOperator;
  const tightCheck = findTightOcoSessionParams(
    activeParams,
    activeOp,
    latestAfterMandate.teamDeskParams
  );

  if (
    tightCheck.hasTightParams &&
    !isWeekendWita &&
    !isOcoSessionLocked &&
    !hasNewsHalt &&
    !hasOpenOrPendingOco
  ) {
    const anchorMs = Math.max(
      antiDeadlockRuntime.lastOcoEntryOrAuditAtMs,
      antiDeadlockRuntime.lastOcoDecayAtMs
    );
    if (anchorMs <= 0) {
      antiDeadlockRuntime.lastOcoEntryOrAuditAtMs = nowMs;
    } else if (nowMs - anchorMs >= AUTO_DECAY_INTERVAL_MS) {
      const nextSessParams: SessionOcoParams = { ...activeParams };
      const changedNotes: string[] = [];

      if (nextSessParams.minScore > FACTORY_SESSION_PARAM.minScore) {
        const nextVal = decayNumericTowardBaseline(
          nextSessParams.minScore,
          FACTORY_SESSION_PARAM.minScore,
          1,
          0
        );
        if (nextVal !== nextSessParams.minScore) {
          changedNotes.push(`minScore ${nextSessParams.minScore}→${nextVal}`);
          nextSessParams.minScore = nextVal;
        }
      }

      const adxKeys: Array<[keyof SessionOcoParams, string]> = [
        ['adxH4', 'ADX H4'],
        ['adxH1', 'ADX H1'],
        ['adxM30', 'ADX M30'],
        ['adxM15', 'ADX M15'],
        ['adxM5', 'ADX M5'],
        ['adxM1', 'ADX M1'],
      ];
      for (const [k, label] of adxKeys) {
        const cur = Number(nextSessParams[k]);
        const base = Number(FACTORY_SESSION_PARAM[k]);
        const isTight = activeOp === 'LTE' ? cur < base : cur > base;
        if (isTight) {
          const nextVal = decayNumericTowardBaseline(cur, base, 1, 0);
          if (nextVal !== cur) {
            changedNotes.push(`${label} ${cur}→${nextVal}`);
            (nextSessParams as any)[k] = nextVal;
          }
        }
      }

      const diffKeys: Array<[keyof SessionOcoParams, string]> = [
        ['diffH4', 'DI H4'],
        ['diffH1', 'DI H1'],
        ['diffM30', 'DI M30'],
        ['diffM15', 'DI M15'],
        ['diffM5', 'DI M5'],
        ['diffM1', 'DI M1'],
      ];
      for (const [k, label] of diffKeys) {
        const cur = Number(nextSessParams[k]);
        const base = Number(FACTORY_SESSION_PARAM[k]);
        if (cur > base + 0.05) {
          const nextVal = decayNumericTowardBaseline(cur, base, 0.1, 1);
          if (nextVal !== cur) {
            changedNotes.push(`${label} ${cur.toFixed(1)}→${nextVal.toFixed(1)}`);
            (nextSessParams as any)[k] = nextVal;
          }
        }
      }

      let nextTeamParams = latestSyncedTeamDeskParams;
      let teamParamsRelaxed = false;
      if (antiDeadlockRuntime.totalOcoDecaySteps >= 1) {
        if (nextTeamParams.meja2Buy.cautionMode === 'PAUSE_SIDE') {
          nextTeamParams = {
            ...nextTeamParams,
            meja2Buy: { ...nextTeamParams.meja2Buy, cautionMode: 'DEFENSIVE' },
          };
          changedNotes.push('BUY PAUSE_SIDE→DEFENSIVE');
          teamParamsRelaxed = true;
        }
        if (nextTeamParams.meja3Sell.cautionMode === 'PAUSE_SIDE') {
          nextTeamParams = {
            ...nextTeamParams,
            meja3Sell: { ...nextTeamParams.meja3Sell, cautionMode: 'DEFENSIVE' },
          };
          changedNotes.push('SELL PAUSE_SIDE→DEFENSIVE');
          teamParamsRelaxed = true;
        }
        if (nextTeamParams.meja1Oco.structureAnchorPriority === 'CONFLUENCE_ONLY') {
          nextTeamParams = {
            ...nextTeamParams,
            meja1Oco: { ...nextTeamParams.meja1Oco, structureAnchorPriority: 'ZONE_FIRST' },
          };
          changedNotes.push('M1 CONFLUENCE_ONLY→ZONE_FIRST');
          teamParamsRelaxed = true;
        }
      }

      if (changedNotes.length > 0) {
        latestSyncedSessionParams = {
          ...latestSyncedSessionParams,
          [activeSession]: nextSessParams,
        };
        if (teamParamsRelaxed) {
          latestSyncedTeamDeskParams = nextTeamParams;
        }
        if (latestAuditorDirective) {
          latestAuditorDirective = {
            ...latestAuditorDirective,
            sessionParams: latestSyncedSessionParams,
            teamDeskParams: latestSyncedTeamDeskParams,
          };
        }
        latestSyncedUpdatedAt = nowMs;
        syncMutatedAuditorRulesToAccountStates(activeSession);
        savePersistedAuditorSharedState();
        mutatedRules = true;

        antiDeadlockRuntime.lastOcoDecayAtMs = nowMs;
        antiDeadlockRuntime.totalOcoDecaySteps += 1;
        antiDeadlockRuntime.lastOcoDecayAtIso = nowIso;
        const summary = `Auto-Decay #${antiDeadlockRuntime.totalOcoDecaySteps} (-25% ke baseline · ${activeSession}): ${changedNotes.slice(0, 6).join(', ')}`;
        antiDeadlockRuntime.lastOcoDecaySummary = summary;

        emittedLogs.push({
          division: '[7. AI AUDITOR]',
          message: `[AUTO-DECAY 15m · -25%] Pasar sepi tanpa entry ≥ 15 menit → ${summary}`,
          type: 'cyber',
        });
      } else {
        antiDeadlockRuntime.lastOcoDecayAtMs = nowMs;
      }
    }
  } else if (!tightCheck.hasTightParams) {
    antiDeadlockRuntime.lastOcoDecayAtMs = nowMs;
  }

  const finalResolved = mutatedRules ? resolveActiveAuditorRules(nowMs) : latestAfterMandate;
  const snapshot = buildAntiDeadlockStatusSnapshot(finalResolved, nowMs, ringSquadGuard);
  return { mutatedRules, emittedLogs, snapshot };
}

let latestDualTeamEntryApproval: AiAuditorDualTeamApprovalSnapshot | null = null;
let latestSyncedAuditorModel: AuditorModelId = 'gemini-4-hydrogen';
let lastLoggedActiveBiasSig = '';
let lastLoggedDualApprovalSig = '';

function buildGeminiAuditorSyncMeta(
  resolved: ReturnType<typeof resolveActiveAuditorRules>
): {
  syncedAt: string | null;
  modelUsed: string | null;
  directiveSummary: string;
} {
  const dir = resolved.activeDirective;
  const rawIssuedAt = dir?.issuedAt;
  const syncedAt: string | null =
    typeof rawIssuedAt === 'number' && Number.isFinite(rawIssuedAt) && rawIssuedAt > 0
      ? new Date(rawIssuedAt).toISOString()
      : resolved.authoritativeUpdatedAt > 0
        ? new Date(resolved.authoritativeUpdatedAt).toISOString()
        : null;
  const modelUsed = sanitizeServerAuditorModel(
    (resolved as any)?.aiModel || latestSyncedAuditorModel
  );
  const directiveSummary = dir?.reasoning
    ? String(dir.reasoning).slice(0, 140)
    : `Sinkron ${resolved.activeSession} · Mandat ${resolved.activeBiasMandate} · MinSkor ${resolved.activeSessionParams.minScore} · OCO & ICT Independen`;
  return { syncedAt, modelUsed, directiveSummary };
}

function evaluateAiAuditorDualTeamApproval(params: {
  nowMs: number;
  resolved: ReturnType<typeof resolveActiveAuditorRules>;
  indicators: Omit<StopOcoSignalSnapshot, 'expiresAt'>;
  ringSquadSnapshot: IctDmsRingSquadSnapshot | null;
  isWeekendWita: boolean;
  isOcoSessionLocked: boolean;
  auditorCooldownActive: boolean;
  newsIntel?: ReturnType<typeof getEnrichedMeja6NewsIntelSnapshot> | null;
  emitTransitionLogs?: boolean;
}): {
  snapshot: AiAuditorDualTeamApprovalSnapshot;
  emittedLogs: Array<{ division: string; message: string; type: 'info' | 'success' | 'warning' | 'error' | 'cyber' }>;
} {
  const {
    nowMs,
    resolved,
    indicators,
    ringSquadSnapshot,
    isWeekendWita,
    isOcoSessionLocked,
    auditorCooldownActive,
    newsIntel,
    emitTransitionLogs = true,
  } = params;
  const nowIso = new Date(nowMs).toISOString();
  const emittedLogs: Array<{
    division: string;
    message: string;
    type: 'info' | 'success' | 'warning' | 'error' | 'cyber';
  }> = [];

  const syncMeta = buildGeminiAuditorSyncMeta(resolved);
  const macroMicro: ActiveMacroMicroBiasSnapshot = indicators.topDown?.macroMicroBias ?? {
    macroBias: 'CHOPPY',
    macroAdxStrong: Boolean(indicators.topDown?.macroGatePassed),
    microBias: indicators.dmsBias,
    microMomentumStrong: Boolean(indicators.topDown?.microGatePassed),
    workingTimeframesAlignedCount: indicators.topDown?.alignedCount ?? 0,
    alignmentMode: indicators.effectiveBias === 'HOLD' ? 'NEUTRAL' : 'ALIGNED',
    selectiveScorePenalty: 0,
    cleanStructureOrPullbackMet: !indicators.marketStructure?.opposingZoneBlocking,
    activeDirection: indicators.effectiveBias,
    summary: `Bias aktif ${indicators.effectiveBias}`,
  };

  // 1. Evaluate Tim OCO Independently (100% Bebas dari MOMENTUM_EXHAUSTED & Lock Tim ICT)
  const ocoDir: 'BUY' | 'SELL' | 'NONE' =
    indicators.effectiveBias === 'BULLISH'
      ? 'BUY'
      : indicators.effectiveBias === 'BEARISH'
        ? 'SELL'
        : 'NONE';
  const ocoSidePaused =
    (ocoDir === 'BUY' && resolved.teamDeskParams.meja2Buy.cautionMode === 'PAUSE_SIDE') ||
    (ocoDir === 'SELL' && resolved.teamDeskParams.meja3Sell.cautionMode === 'PAUSE_SIDE');
  const ocoAtrBlocked = Boolean(indicators.atrVolatilitySynergy?.blocksNewEntry);
  const ocoStructureBlocked =
    (resolved.teamDeskParams.meja1Oco.requireStructureConfluence ||
      resolved.teamDeskParams.meja1Oco.structureAnchorPriority === 'CONFLUENCE_ONLY') &&
    indicators.marketStructure?.confluenceStatus === 'COUNTER_ZONE_WARNING';
  const ocoSweepTrap = Boolean(
    indicators.liquiditySweep?.adxDmsConfirmed &&
      indicators.liquiditySweep?.opposesEffectiveBias &&
      indicators.liquiditySweep?.confidenceScore >= 64
  );

  let ocoApproved =
    !isWeekendWita &&
    !isOcoSessionLocked &&
    !auditorCooldownActive &&
    !ocoAtrBlocked &&
    !ocoSidePaused &&
    !ocoStructureBlocked &&
    !ocoSweepTrap &&
    Boolean(indicators.entryAllowed) &&
    ocoDir !== 'NONE';

  const ocoSelective =
    macroMicro.alignmentMode === 'COUNTER_SELECTIVE' ||
    macroMicro.alignmentMode === 'MICRO_ACTIVE_LOW_MACRO';
  const ocoStatus: AiAuditorTeamApprovalStatus = ocoApproved
    ? ocoSelective
      ? 'SELECTIVE_APPROVED'
      : 'APPROVED'
    : 'HELD';
  const psychPostureNote =
    newsIntel?.psychLevelIntel?.sourceStatus === 'EXTERNAL_FRESH' &&
    newsIntel.psychLevelIntel.nearestAny
      ? ` · Level Psikologis $${newsIntel.psychLevelIntel.nearestAny.price.toFixed(0)} (${newsIntel.psychLevelIntel.momentumPosture})`
      : '';
  const ocoReason = isWeekendWita
    ? 'Pasar akhir pekan tutup (WITA).'
    : isOcoSessionLocked
      ? 'Target/Limit Sesi Tim OCO tercapai (Stay Awake aktif).'
      : auditorCooldownActive
        ? 'Cooldown AI Auditor aktif.'
        : ocoAtrBlocked
          ? indicators.atrVolatilitySynergy?.blockReason || 'Veto darurat ATR Meja 5/AI Indikator.'
          : ocoSidePaused
            ? `Sisi ${ocoDir} berstatus PAUSE_SIDE dari audit Gemini.`
            : ocoSweepTrap
              ? `Anti-Trap Sweep lawan arah: ${indicators.liquiditySweep?.summaryLabel || 'BSL/SSL Sweep'}`
              : ocoStructureBlocked
                ? `Terhalang zona lawan: ${indicators.marketStructure?.opposingZoneLabel || 'COUNTER_ZONE_WARNING'}`
                : !indicators.entryAllowed || ocoDir === 'NONE'
                  ? indicators.antiFakeoutShortLabel || indicators.antiFakeoutReason
                  : `DISETUJUI REAL-TIME ${ocoDir} (${macroMicro.alignmentMode}) · ${indicators.ocoBracketPairLabel}${psychPostureNote}`;

  const ocoDecision: AiAuditorTeamEntryDecision = {
    team: 'OCO',
    status: ocoStatus,
    approved: ocoApproved,
    selectiveMode: ocoSelective,
    allowedDirection: ocoApproved ? ocoDir : 'NONE',
    macroMicroMode: macroMicro.alignmentMode,
    scoreLabel: `Skor 6-TF ${indicators.topDown?.totalScore ?? 0}/${indicators.sessionBiasFilter?.effectiveMinScore ?? indicators.topDown?.minScoreRequired ?? 65}`,
    reason: ocoReason,
    geminiRuleNote: `${resolved.activeSession} · Mandat ${resolved.activeBiasMandate} · ${syncMeta.directiveSummary}`,
    isolatedFromOtherTeam: true,
    checkedAt: nowIso,
  };

  // 2. Evaluate Tim ICT Independently (Single Source of Truth dari ICT-DMS Ring Squad · 100% Bebas Lock OCO)
  const ictDecision: AiAuditorTeamEntryDecision = ringSquadSnapshot?.aiAuditorApproval ?? {
    team: 'ICT',
    status: 'HELD',
    approved: false,
    selectiveMode: false,
    allowedDirection: 'NONE',
    macroMicroMode: macroMicro.alignmentMode,
    scoreLabel: 'M15 Standby',
    reason: 'Menunggu sinkronisasi evaluasi M15 ICT-DMS Ring Squad.',
    geminiRuleNote: syncMeta.directiveSummary,
    isolatedFromOtherTeam: true,
    checkedAt: nowIso,
  };

  const snapshot: AiAuditorDualTeamApprovalSnapshot = {
    oco: ocoDecision,
    ict: ictDecision,
    geminiSyncedAt: syncMeta.syncedAt,
    geminiModelUsed: syncMeta.modelUsed,
    geminiDirectiveSummary: syncMeta.directiveSummary,
    updatedAt: nowIso,
  };
  latestDualTeamEntryApproval = snapshot;

  // Deduplicated CCTV transition logging (ZERO toast pop-ups)
  if (emitTransitionLogs) {
    const biasSig = `${macroMicro.alignmentMode}|${macroMicro.macroBias}|${macroMicro.microBias}|${macroMicro.activeDirection}`;
    if (biasSig !== lastLoggedActiveBiasSig) {
      lastLoggedActiveBiasSig = biasSig;
      emittedLogs.push({
        division: '[1. OCO SETUP]',
        message: `[BIAS AKTIF MAKRO+MIKRO] ${macroMicro.summary}`,
        type:
          macroMicro.alignmentMode === 'COUNTER_SELECTIVE'
            ? 'warning'
            : macroMicro.alignmentMode === 'NEUTRAL'
              ? 'info'
              : 'cyber',
      });
    }

    const approvalSig = `OCO:${ocoDecision.status}:${ocoDecision.allowedDirection}|ICT:${ictDecision.status}:${ictDecision.allowedDirection}`;
    if (approvalSig !== lastLoggedDualApprovalSig) {
      lastLoggedDualApprovalSig = approvalSig;
      emittedLogs.push({
        division: '[7. AI AUDITOR]',
        message: `[PERSETUJUAN DUAL-TIM REAL-TIME] Tim OCO: ${ocoDecision.status}${ocoDecision.allowedDirection !== 'NONE' ? ` (${ocoDecision.allowedDirection})` : ''} [${ocoDecision.macroMicroMode}] | Tim ICT: ${ictDecision.status}${ictDecision.allowedDirection !== 'NONE' ? ` (${ictDecision.allowedDirection})` : ''} [${ictDecision.macroMicroMode}] · Independen & Sinkron Gemini.`,
        type: ocoDecision.approved || ictDecision.approved ? 'cyber' : 'info',
      });
    }
  }

  return { snapshot, emittedLogs };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeServerAuditorModel(model: unknown): AuditorModelId {
  return model === 'gemini-3.1-flash-lite' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
}

const DYNAMIC_BASE_OCO_STRONG = 1.25; // ADX_Eff > 35 & ADX_M15 rising
const DYNAMIC_BASE_OCO_MEDIUM = 1.60; // 30 <= ADX_Eff <= 35
const DYNAMIC_BASE_OCO_MODERATE = 2.10; // 25 <= ADX_Eff < 30

interface RawTfMetrics {
  adx: number;
  adxPrev: number;
  plusDi: number;
  minusDi: number;
  sourceLabel?: string;
}

interface StopOcoSignalSnapshot {
  expiresAt: number;
  adx14: number; // ADX(14) H4
  adxH4Prev: number;
  adxH4Slope: number;
  diPlusH4: number;
  diMinusH4: number;
  diDiffH4: number;
  adxH1: number;
  adxH1Prev: number;
  adxH1Slope: number;
  diPlusH1: number;
  diMinusH1: number;
  diDiffH1: number;
  adxM30: number;
  adxM30Prev: number;
  adxM30Slope: number;
  diPlusM30: number;
  diMinusM30: number;
  diDiffM30: number;
  adxM15: number;
  adxM15Prev: number;
  adxM15Slope: number;
  adxM5: number;
  adxM5Prev: number;
  adxM5Slope: number;
  diPlusM5: number;
  diMinusM5: number;
  diDiffM5: number;
  adxM1: number;
  adxM1Prev: number;
  adxM1Slope: number;
  diPlusM1: number;
  diMinusM1: number;
  diDiffM1: number;
  adxEffective: number;
  plusDi14: number;
  plusDi14Prev: number;
  minusDi14: number;
  minusDi14Prev: number;
  diDiff: number;
  diDiffPrev: number;
  dmsBias: DmsBias;
  topDown: TopDownMomentumSummary;
  ocoDistanceUsd: number;
  buyStopDistanceUsd: number;
  sellStopDistanceUsd: number;
  limitLegDistanceUsd: number;
  stopLegDistanceUsd: number;
  priorityLeg: PriorityLeg;
  biasMandate: BiasMandate;
  effectiveBias: EffectiveDirectionalBias;
  biasAlignmentStatus: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  ocoBracketPairLabel: string;
  adaptiveSlUsd: number;
  adaptiveSlTierLabel: string;
  orderMode: OcoOrderMode;
  adxOperator: AdxOperator;
  entryAllowed: boolean;
  antiFakeoutReason: string;
  antiFakeoutShortLabel: string;
  precision: StructuralPrecisionSnapshot;
  marketStructure: MarketStructureSnapshot;
  pullbackReversal: PullbackReversalSnapshot;
  liquiditySweep: LiquiditySweepSnapshot;
  downTopFlip: DownTopFlipSnapshot;
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  sharpBrief: AiIndicatorSharpBrief;
  sessionBiasFilter?: AiSessionBiasFilterSnapshot;
  source: string;
}

function buildDefaultPullbackReversalSnapshot(): PullbackReversalSnapshot {
  return {
    phase: 'TREND_CONTINUATION',
    takeProfitAction: 'HOLD_RUNNER',
    exhaustionScore: 18,
    reversalDirection: 'NONE',
    adxPeakDetected: false,
    diCrossoverActive: false,
    diCompressionActive: false,
    diDiffVelocityM15: 0.4,
    protectedLevelBreached: false,
    healthyReloadProtected: false,
    triggerTimeframe: 'M5',
    adxM1Slope: 0.4,
    adxM5Slope: 0.5,
    adxM15Slope: 0.6,
    diDiffM1: 3.4,
    diDiffM5: 4.6,
    summaryLabel: 'Momentum ADX/DMS sehat — pertahankan runner',
    directiveForDesks: 'Meja 1 lanjut OCO searah bias · Meja 2/3 pertahankan trailing normal',
  };
}

function buildDefaultLiquiditySweepSnapshot(): LiquiditySweepSnapshot {
  return {
    sweepType: 'NONE',
    sweepTimeframe: 'NONE',
    sweptLevelPrice: null,
    levelKind: 'NONE',
    wickDepthUsd: 0,
    wickAtrRatio: 0,
    rejectionRatio: 0,
    isTwoBarReclaim: false,
    zoneConfluence: false,
    adxDmsConfirmed: false,
    adxDmsReason: 'Belum ada sapuan likuiditas Swing High/Low aktif',
    confidenceScore: 0,
    barsAgo: 0,
    opposesEffectiveBias: false,
    summaryLabel: 'Tidak ada Liquidity Sweep aktif di M1–H1',
    directiveForDesks: 'Tidak ada jebakan sweep aktif — lanjutkan rencana struktur utama',
  };
}

function buildDefaultDownTopFlipSnapshot(): DownTopFlipSnapshot {
  return {
    steps: [
      { tf: 'M1', orderIndex: 1, adx: 18.5, adxSlope: 0.5, plusDi: 22.8, minusDi: 19.4, diDiff: 3.4, dmsBias: 'BULLISH', weight: 32, earnedScore: 0, ignitionPassed: false },
      { tf: 'M5', orderIndex: 2, adx: 20.4, adxSlope: 0.5, plusDi: 23.6, minusDi: 19.0, diDiff: 4.6, dmsBias: 'BULLISH', weight: 30, earnedScore: 0, ignitionPassed: false },
      { tf: 'M15', orderIndex: 3, adx: 22.8, adxSlope: 0.9, plusDi: 24.1, minusDi: 18.2, diDiff: 5.9, dmsBias: 'BULLISH', weight: 20, earnedScore: 0, ignitionPassed: false },
      { tf: 'M30', orderIndex: 4, adx: 23.2, adxSlope: 0.4, plusDi: 24.2, minusDi: 18.4, diDiff: 5.8, dmsBias: 'BULLISH', weight: 8, earnedScore: 0, ignitionPassed: false },
      { tf: 'H1', orderIndex: 5, adx: 24.0, adxSlope: 0.5, plusDi: 24.0, minusDi: 18.5, diDiff: 5.5, dmsBias: 'BULLISH', weight: 6, earnedScore: 0, ignitionPassed: false },
      { tf: 'H4', orderIndex: 6, adx: 24.2, adxSlope: 0.4, plusDi: 23.5, minusDi: 18.2, diDiff: 5.3, dmsBias: 'BULLISH', weight: 4, earnedScore: 0, ignitionPassed: false },
    ],
    downTopScore: 0,
    minRequiredScore: 56,
    downTopBias: 'CHOPPY',
    macroReferenceBias: 'BULLISH',
    counterTargetBias: 'BEARISH',
    flipQualificationPath: 'NONE',
    alignedLowerTfCount: 0,
    microIgnitionActive: false,
    opposingWallPenalty: 0,
    structureTrigger: 'NONE',
    structureTriggerDetail: 'Menunggu konfirmasi CHoCH murni, Liquidity Sweep, atau Exhaustion Pullback (ADX/DMS)',
    flipAllowedDirection: 'NONE',
    flipReady: false,
    summaryLabel: 'BURU COUNTER-TREND BEARISH (0/56 · Lawan Makro H4/H1 BULLISH)',
    reason: 'Belum ada pembalikan/pullback melawan tren makro H4/H1 di M1–M15',
  };
}

/**
 * Resolves the authoritative ACTIVE market trend direction (6-TF / OCO) that Meja 4 FLIP MUST oppose.
 * Priority:
 *  1. Active OCO Top-Down effectiveBias (BULLISH / BEARISH) — guarantees FLIP NEVER runs same-direction as active OCO.
 *  2. 6-TF Top-Down consensusBias (BULLISH / BEARISH) — keeps FLIP strictly counter-trend even when OCO is HOLD.
 *  3. 6-TF majority vote (bullishCount vs bearishCount) — prevents lagging H4 alone from flipping FLIP into the active H1–M1 trend.
 *  4. H1 & H4 tie-breaker — used only when 6-TF consensus and majority are completely flat/tied.
 */
function resolveMacroH4H1TrendBias(
  topDown: TopDownMomentumSummary,
  fallbackEffectiveBias?: EffectiveDirectionalBias
): DmsBias {
  // 1. Active OCO Top-Down directional bias always defines the running trend to oppose
  if (fallbackEffectiveBias === 'BULLISH' || fallbackEffectiveBias === 'BEARISH') {
    return fallbackEffectiveBias;
  }
  // 2. When OCO is HOLD, use the 6-TF weighted consensus bias (e.g. 5/6 TFs BULLISH -> active trend is BULLISH -> FLIP hunts SELL)
  if (topDown.consensusBias === 'BULLISH' || topDown.consensusBias === 'BEARISH') {
    return topDown.consensusBias;
  }
  // 3. Majority vote across the 6 timeframes when consensus is CHOPPY
  if (topDown.bullishCount > topDown.bearishCount && topDown.bullishCount >= 3) {
    return 'BULLISH';
  }
  if (topDown.bearishCount > topDown.bullishCount && topDown.bearishCount >= 3) {
    return 'BEARISH';
  }
  // 4. Tie-breaker via H1 & H4 when all layers above are genuinely flat/tied
  const h4 = topDown.timeframes.find((t) => t.tf === 'H4');
  const h1 = topDown.timeframes.find((t) => t.tf === 'H1');
  const resolveTfBias = (t?: TimeframeIndicatorSnapshot): DmsBias => {
    if (!t) return 'CHOPPY';
    if (t.dmsBias === 'BULLISH' || t.dmsBias === 'BEARISH') return t.dmsBias;
    const diff = Math.abs(t.plusDi - t.minusDi);
    if (diff >= 1.2) return t.plusDi > t.minusDi ? 'BULLISH' : 'BEARISH';
    return 'CHOPPY';
  };
  const h4Bias = resolveTfBias(h4);
  const h1Bias = resolveTfBias(h1);

  if (h4Bias !== 'CHOPPY' && h4Bias === h1Bias) return h4Bias;
  if (h1Bias !== 'CHOPPY') return h1Bias;
  if (h4Bias !== 'CHOPPY') return h4Bias;
  return 'CHOPPY';
}

function buildDefaultAiIndicatorSharpBrief(): AiIndicatorSharpBrief {
  return {
    convictionScore: 64,
    tacticalPosture: 'DEFENSIVE_HOLD',
    postureLabel: 'SIAGA DEFENSIF · TUNGGU KONFLUENSI 6 PILAR',
    pillarScores: {
      topDown: 62,
      structure: 50,
      sessionMatch: 65,
      momentumHealth: 82,
      sweepAlignment: 65,
      flipReadiness: 55,
    },
    diDiffVelocityM15: 0,
    protectedLevelBreached: false,
    invalidationPrice: null,
    invalidationLabel: 'Menunggu pivot Protected HL/LH terkonfirmasi',
    primaryEdge: 'Kalibrasi awal Top-Down 6-TF Wilder ADX(14) & DMS aktif.',
    primaryRisk: 'Lapisan Makro H4/H1 belum penuh tervalidasi pada sesi berjalan.',
    deskOrders: {
      meja1: 'Tunggu skor Top-Down 6-TF & struktur zona FRESH searah sebelum pasang OCO.',
      meja2: 'Pertahankan Gerbang Sabar BE/Trail normal pada posisi BUY.',
      meja3: 'Pertahankan Gerbang Sabar BE/Trail normal pada posisi SELL.',
      meja4: 'Siaga Down-Top M1→H4; wajib konfirmasi CHoCH/MSS atau Liquidity Sweep.',
      meja5: 'Hitung lot compounding dari Saldo Exness Live & jaga eksekusi broker serta Risk Cap.',
      meja6: 'Awasi Pre-Fill Cancel & catat setiap hasil ke jurnal + rapat 30s pasca SL BE/SL-.',
    },
  };
}

/**
 * Pure Wilder ADX(14) + DMS (+DI/-DI) Pullback, Reversal & Taking Profit Analyzer (ZERO RSI/MACD/EMA/BB)
 * Sharpened with: DI_Diff Compression Velocity, Protected HL/LH Breach Detection, Healthy Reload Protection, and REVERSAL_ALERT escalation.
 */
function computePullbackReversalSnapshot(params: {
  effectiveBias: EffectiveDirectionalBias;
  topDown: TopDownMomentumSummary;
  adxM1: number;
  adxM1Slope: number;
  diPlusM1: number;
  diMinusM1: number;
  diDiffM1: number;
  adxM5: number;
  adxM5Slope: number;
  diPlusM5: number;
  diMinusM5: number;
  diDiffM5: number;
  adxM15: number;
  adxM15Slope: number;
  plusDi14: number;
  minusDi14: number;
  diDiffM15: number;
  diDiffM15Prev?: number;
  adxH1: number;
  adxH1Slope: number;
  adxH4Slope?: number;
  spotPrice?: number;
  atrM15?: number;
  liquiditySweep?: LiquiditySweepSnapshot;
  marketStructure: MarketStructureSnapshot;
}): PullbackReversalSnapshot {
  const m1Bias: DmsBias =
    params.diDiffM1 < 1.2 ? 'CHOPPY' : params.diPlusM1 > params.diMinusM1 ? 'BULLISH' : 'BEARISH';
  const m5Bias: DmsBias =
    params.diDiffM5 < 1.5 ? 'CHOPPY' : params.diPlusM5 > params.diMinusM5 ? 'BULLISH' : 'BEARISH';
  const m15Bias: DmsBias =
    params.diDiffM15 < 1.5 ? 'CHOPPY' : params.plusDi14 > params.minusDi14 ? 'BULLISH' : 'BEARISH';

  // 1. ADX Exhaustion Peak: high ADX rolling over negatively on M1/M5/M15
  const adxPeakM1 = params.adxM1 >= 34 && params.adxM1Slope <= -0.35;
  const adxPeakM5 = params.adxM5 >= 32 && params.adxM5Slope <= -0.25;
  const adxPeakM15 = params.adxM15 >= 34 && params.adxM15Slope <= -0.2;
  const adxPeakDetected = adxPeakM1 || adxPeakM5 || adxPeakM15;

  // 2. DI_Diff Compression Velocity & Crossover Reversal
  const diDiffVelocityM15 = Number(
    (params.diDiffM15 - (params.diDiffM15Prev ?? params.diDiffM15)).toFixed(2)
  );
  const rapidDiCollapse = diDiffVelocityM15 <= -1.2 && params.adxM15Slope <= 0;
  const diCompressionActive =
    rapidDiCollapse ||
    (params.diDiffM1 <= 2.4 && params.adxM1Slope < 0) ||
    (params.diDiffM5 <= 2.8 && params.adxM5Slope < 0);

  // Gunakan acuan tren makro H4/H1 agar analisa Pullback/Reversal tetap hidup meskipun OCO Top-Down berstatus HOLD
  const macroAnchorBias = resolveMacroH4H1TrendBias(params.topDown, params.effectiveBias);
  const refBias: EffectiveDirectionalBias =
    macroAnchorBias !== 'CHOPPY' ? macroAnchorBias : params.effectiveBias;

  const bullToBearCross =
    refBias === 'BULLISH' &&
    m1Bias === 'BEARISH' &&
    (m5Bias === 'BEARISH' || (params.diMinusM5 > params.diPlusM5 - 1.5 && params.adxM1Slope > 0));
  const bearToBullCross =
    refBias === 'BEARISH' &&
    m1Bias === 'BULLISH' &&
    (m5Bias === 'BULLISH' || (params.diPlusM5 > params.diMinusM5 - 1.5 && params.adxM1Slope > 0));
  const diCrossoverActive = bullToBearCross || bearToBullCross;

  const m1ChochBear = params.marketStructure.timeframes.M1.trendStructure === 'CHOCH_BEAR';
  const m5ChochBear = params.marketStructure.timeframes.M5.trendStructure === 'CHOCH_BEAR';
  const m15ChochBear = params.marketStructure.timeframes.M15.trendStructure === 'CHOCH_BEAR';
  const m1ChochBull = params.marketStructure.timeframes.M1.trendStructure === 'CHOCH_BULL';
  const m5ChochBull = params.marketStructure.timeframes.M5.trendStructure === 'CHOCH_BULL';
  const m15ChochBull = params.marketStructure.timeframes.M15.trendStructure === 'CHOCH_BULL';

  const opposingChoch =
    (refBias === 'BULLISH' && (m1ChochBear || m5ChochBear || m15ChochBear)) ||
    (refBias === 'BEARISH' && (m1ChochBull || m5ChochBull || m15ChochBull));

  // 3. Protected HL/LH Structural Breach Detection against live spotPrice
  const spot = params.spotPrice ?? 0;
  const atrM15 = Math.max(0.6, params.atrM15 ?? 2.2);
  const breachBuffer = atrM15 * 0.1;
  const m5Struct = params.marketStructure.timeframes.M5;
  const m15Struct = params.marketStructure.timeframes.M15;
  let protectedLevelBreached = false;
  if (spot > 0 && refBias === 'BULLISH') {
    if (
      (m5Struct.protectedLevelLabel === 'HL' && m5Struct.protectedLevelPrice && spot < m5Struct.protectedLevelPrice - breachBuffer) ||
      (m15Struct.protectedLevelLabel === 'HL' && m15Struct.protectedLevelPrice && spot < m15Struct.protectedLevelPrice - breachBuffer)
    ) {
      protectedLevelBreached = true;
    }
  } else if (spot > 0 && refBias === 'BEARISH') {
    if (
      (m5Struct.protectedLevelLabel === 'LH' && m5Struct.protectedLevelPrice && spot > m5Struct.protectedLevelPrice + breachBuffer) ||
      (m15Struct.protectedLevelLabel === 'LH' && m15Struct.protectedLevelPrice && spot > m15Struct.protectedLevelPrice + breachBuffer)
    ) {
      protectedLevelBreached = true;
    }
  }

  const opposingConfirmedSweep = Boolean(
    params.liquiditySweep &&
      params.liquiditySweep.adxDmsConfirmed &&
      ((refBias === 'BULLISH' && params.liquiditySweep.sweepType === 'BEARISH_BSL_SWEEP') ||
        (refBias === 'BEARISH' && params.liquiditySweep.sweepType === 'BULLISH_SSL_SWEEP') ||
        params.liquiditySweep.opposesEffectiveBias) &&
      params.liquiditySweep.confidenceScore >= 60
  );

  // 4. Healthy Reload Protection: prevent false exhaustion alarms when H4/H1 momentum is expanding,
  // Protected HL/LH is intact, no opposing sweep, and price is pulling back into an aligned FRESH zone.
  const alignedFreshZone =
    refBias === 'BULLISH'
      ? params.marketStructure.nearestDemandZone
      : refBias === 'BEARISH'
        ? params.marketStructure.nearestSupplyZone
        : null;
  const nearAlignedFreshZone = Boolean(
    alignedFreshZone &&
      alignedFreshZone.status === 'FRESH' &&
      alignedFreshZone.distanceUsd <= atrM15 * 1.25
  );
  const healthyReloadProtected = Boolean(
    params.topDown.macroGatePassed &&
      (params.adxH4Slope ?? 0) >= 0 &&
      params.adxH1 >= 22 &&
      params.adxH1Slope >= -0.1 &&
      !protectedLevelBreached &&
      !opposingConfirmedSweep &&
      !diCrossoverActive &&
      nearAlignedFreshZone
  );

  let exhaustionScore = 10;
  if (adxPeakM1) exhaustionScore += 20;
  if (adxPeakM5) exhaustionScore += 22;
  if (adxPeakM15) exhaustionScore += 20;
  if (params.adxM1Slope < -0.3 && params.adxM5Slope < 0) exhaustionScore += 12;
  if (diCompressionActive) exhaustionScore += 14;
  if (rapidDiCollapse) exhaustionScore += 12;
  if (diCrossoverActive) exhaustionScore += 30;
  if (params.marketStructure.opposingZoneBlocking) exhaustionScore += 14;
  if (opposingChoch) exhaustionScore += 18;
  if (protectedLevelBreached) exhaustionScore += 22;
  if (opposingConfirmedSweep) exhaustionScore += 18;
  if (healthyReloadProtected) exhaustionScore -= 16;
  exhaustionScore = Math.max(0, Math.min(100, Math.round(exhaustionScore)));

  let reversalDirection: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  if (bullToBearCross || (m1Bias === 'BEARISH' && m5Bias === 'BEARISH' && params.adxM1 >= 20)) {
    reversalDirection = 'BEARISH';
  } else if (bearToBullCross || (m1Bias === 'BULLISH' && m5Bias === 'BULLISH' && params.adxM1 >= 20)) {
    reversalDirection = 'BULLISH';
  } else if (m1Bias === 'BEARISH' && m15Bias === 'BEARISH') {
    reversalDirection = 'BEARISH';
  } else if (m1Bias === 'BULLISH' && m15Bias === 'BULLISH') {
    reversalDirection = 'BULLISH';
  } else if (protectedLevelBreached && refBias !== 'HOLD') {
    reversalDirection = refBias === 'BULLISH' ? 'BEARISH' : 'BULLISH';
  }

  let phase: PullbackReversalPhase = 'TREND_CONTINUATION';
  let takeProfitAction: TakeProfitAction = 'HOLD_RUNNER';
  const triggerTimeframe: 'M1' | 'M5' | 'M15' | 'H1' =
    adxPeakM15 || m15ChochBear || m15ChochBull
      ? 'M15'
      : adxPeakM5 || diCrossoverActive || protectedLevelBreached
        ? 'M5'
        : 'M1';

  const strongReversalConfirmed =
    (diCrossoverActive && exhaustionScore >= 56) ||
    (protectedLevelBreached && (opposingChoch || diCompressionActive || exhaustionScore >= 52)) ||
    (exhaustionScore >= 72 && reversalDirection !== 'NONE' && reversalDirection !== refBias);

  if (strongReversalConfirmed) {
    phase = 'REVERSAL_CONFIRMED';
    takeProfitAction =
      protectedLevelBreached || opposingConfirmedSweep || exhaustionScore >= 76
        ? 'REVERSAL_ALERT'
        : 'PARTIAL_50_AND_TIGHTEN';
  } else if (exhaustionScore >= 52 || (adxPeakDetected && diCompressionActive && !healthyReloadProtected)) {
    phase = 'EXHAUSTION_WARNING';
    takeProfitAction = 'PARTIAL_50_AND_TIGHTEN';
  } else if (
    params.topDown.macroGatePassed &&
    params.adxH1 >= 22 &&
    (healthyReloadProtected ||
      (refBias === 'BULLISH' && (m1Bias !== 'BULLISH' || params.adxM5Slope < 0)) ||
      (refBias === 'BEARISH' && (m1Bias !== 'BEARISH' || params.adxM5Slope < 0)))
  ) {
    phase = 'PULLBACK_RELOAD';
    takeProfitAction = !healthyReloadProtected && exhaustionScore >= 40 ? 'TIGHTEN_TRAIL' : 'HOLD_RUNNER';
  } else if (exhaustionScore >= 36) {
    phase = 'EXHAUSTION_WARNING';
    takeProfitAction = 'TIGHTEN_TRAIL';
  }

  const summaryLabel =
    takeProfitAction === 'REVERSAL_ALERT'
      ? `ALERTA REVERSAL KERAS -> ${reversalDirection} (Kelelahan ${exhaustionScore}/100${protectedLevelBreached ? ' · Protected HL/LH Jebol' : ''}${opposingConfirmedSweep ? ' · Sweep Lawan' : ''})`
      : phase === 'REVERSAL_CONFIRMED'
        ? `REVERSAL ADX/DMS -> ${reversalDirection} (Skor Kelelahan ${exhaustionScore}/100 · ${triggerTimeframe})`
        : phase === 'EXHAUSTION_WARNING'
          ? `KELELAHAN TREN ADX/DMS (${exhaustionScore}/100 · ΔDIF M15 ${diDiffVelocityM15 >= 0 ? '+' : ''}${diDiffVelocityM15.toFixed(1)} · Slope M5 ${params.adxM5Slope >= 0 ? '+' : ''}${params.adxM5Slope.toFixed(1)})`
          : phase === 'PULLBACK_RELOAD'
            ? healthyReloadProtected
              ? `RELOAD SEHAT ZONA FRESH (${alignedFreshZone?.kind ?? refBias} · Protected HL/LH Utuh)`
              : `PULLBACK SEHAT ADX/DMS (Makro Kuat · Mikro Retrace ke Zona ${refBias})`
            : `TREN LANJUTAN SEHAT (ADX M5 Slope ${params.adxM5Slope >= 0 ? '+' : ''}${params.adxM5Slope.toFixed(1)} · ΔDIF M15 ${diDiffVelocityM15 >= 0 ? '+' : ''}${diDiffVelocityM15.toFixed(1)})`;

  const directiveForDesks =
    takeProfitAction === 'REVERSAL_ALERT'
      ? `ALERTA REVERSAL: Meja 2/3 SEGERA Partial TP 50% + Trail Super-Ketat! Meja 1 BLOKIR OCO ${refBias}; Meja 4 prioritas evaluasi Down-Top FLIP ${reversalDirection}.`
      : takeProfitAction === 'PARTIAL_50_AND_TIGHTEN'
        ? `PERINTAH TP: Meja 2/3 eksekusi Partial TP 50% + perketat Trailing SL+ otomatis! Meja 1 tahan entry searah tren lama; Meja 4 siaga Down-Top FLIP ${reversalDirection}.`
        : takeProfitAction === 'TIGHTEN_TRAIL'
          ? `PERINGATAN PULLBACK: Meja 2/3 perketat Trailing SL+; Meja 1 prioritaskan Limit di zona SBR/RBS/RBR.`
          : phase === 'PULLBACK_RELOAD'
            ? `PELUANG RELOAD: Meja 1 jangkar Limit presisi di zona ${alignedFreshZone?.kind ?? 'Demand/Supply'} FRESH; Meja 2/3 tahan runner sehat.`
            : `TREN SEHAT: Meja 1 lanjut OCO Top-Down ${params.effectiveBias}; Meja 2/3 biarkan runner berkembang.`;

  return {
    phase,
    takeProfitAction,
    exhaustionScore,
    reversalDirection,
    adxPeakDetected,
    diCrossoverActive,
    diCompressionActive,
    diDiffVelocityM15,
    protectedLevelBreached,
    healthyReloadProtected,
    triggerTimeframe,
    adxM1Slope: Number(params.adxM1Slope.toFixed(2)),
    adxM5Slope: Number(params.adxM5Slope.toFixed(2)),
    adxM15Slope: Number(params.adxM15Slope.toFixed(2)),
    diDiffM1: Number(params.diDiffM1.toFixed(2)),
    diDiffM5: Number(params.diDiffM5.toFixed(2)),
    summaryLabel,
    directiveForDesks,
  };
}

/**
 * Pure Market Structure (Swing High/Low & EQH/EQL) + Per-Bar Wilder ADX(14)/DMS Liquidity Sweep Analyzer
 * Sharpened with: per-bar Wilder ADX/DMS shift validation, wick-to-range rejection ratio, 2-bar sweep reclaim, and HTF fresh zone confluence.
 */
function computeLiquiditySweepSnapshot(params: {
  effectiveBias: EffectiveDirectionalBias;
  macroReferenceBias?: DmsBias;
  spotPrice: number;
  atrByTf: Record<StructureTimeframeKey, number>;
  adxByTf: Record<StructureTimeframeKey, { adx: number; adxSlope: number; plusDi: number; minusDi: number; diDiff: number }>;
  marketStructure: MarketStructureSnapshot;
}): LiquiditySweepSnapshot {
  const sweepRefBias: EffectiveDirectionalBias =
    params.macroReferenceBias && params.macroReferenceBias !== 'CHOPPY'
      ? params.macroReferenceBias
      : params.effectiveBias;
  const tfOrder: StructureTimeframeKey[] = ['M5', 'M15', 'M1', 'H1'];
  let bestCandidate: LiquiditySweepSnapshot | null = null;
  const freshHtfZones = params.marketStructure.zones.filter(
    (z) => z.status === 'FRESH' && (z.timeframe === 'H1' || z.timeframe === 'M15')
  );

  for (const tf of tfOrder) {
    const bars = cachedStructureBars[tf];
    if (!bars || bars.length < 18) continue;
    const atr = Math.max(0.25, params.atrByTf[tf] || 0.8);
    const tfInd = params.adxByTf[tf];
    const recentWindow = bars.slice(-40);
    const lookbackEnd = recentWindow.length - 4;
    if (lookbackEnd < 8) continue;

    // Per-bar Wilder ADX(14)/DMS series for exact bar-level DI surge & shift confirmation at the sweep candle
    const barWilder = computeWilderAdxDmsBarSeries(recentWindow, 14);

    // Identify prior swing high(s) (BSL) and swing low(s) (SSL) before the last 4 candles
    const priorHighs: number[] = [];
    const priorLows: number[] = [];
    for (let i = 2; i < lookbackEnd - 1; i++) {
      const b = recentWindow[i];
      if (b.high >= recentWindow[i - 1].high && b.high >= recentWindow[i - 2].high && b.high >= recentWindow[i + 1].high) {
        priorHighs.push(b.high);
      }
      if (b.low <= recentWindow[i - 1].low && b.low <= recentWindow[i - 2].low && b.low <= recentWindow[i + 1].low) {
        priorLows.push(b.low);
      }
    }
    const maxPriorHigh = priorHighs.length > 0 ? Math.max(...priorHighs.slice(-4)) : Math.max(...recentWindow.slice(0, lookbackEnd).map((b) => b.high));
    const minPriorLow = priorLows.length > 0 ? Math.min(...priorLows.slice(-4)) : Math.min(...recentWindow.slice(0, lookbackEnd).map((b) => b.low));

    // Check Equal Highs (EQH) / Equal Lows (EQL) clustering within 0.22 * ATR
    const eqTol = atr * 0.22;
    const isEqh =
      priorHighs.length >= 2 &&
      priorHighs.slice(-4).filter((h) => Math.abs(h - maxPriorHigh) <= eqTol).length >= 2;
    const isEql =
      priorLows.length >= 2 &&
      priorLows.slice(-4).filter((l) => Math.abs(l - minPriorLow) <= eqTol).length >= 2;

    const supplyZoneConfluence = freshHtfZones.some(
      (z) => z.side === 'SUPPLY' && maxPriorHigh >= z.zoneLow - atr * 0.45 && maxPriorHigh <= z.zoneHigh + atr * 0.45
    );
    const demandZoneConfluence = freshHtfZones.some(
      (z) => z.side === 'DEMAND' && minPriorLow >= z.zoneLow - atr * 0.45 && minPriorLow <= z.zoneHigh + atr * 0.45
    );

    // Inspect the last 4 candles for single-bar rejection OR 2-bar sweep & reclaim back inside structure
    for (let offset = 1; offset <= 4; offset++) {
      const idx = recentWindow.length - offset;
      const c = recentWindow[idx];
      const prevC = idx > 0 ? recentWindow[idx - 1] : null;
      const barsAgo = offset - 1;
      const candleRange = Math.max(0.05, c.high - c.low);
      const barM = barWilder[idx];
      const prevBarM = idx > 0 ? barWilder[idx - 1] : barM;
      const confirmBarM = idx + 1 < barWilder.length ? barWilder[idx + 1] : barM;

      // Bearish BSL Sweep: single-bar pierce & close below OR 2-bar (prev pierces above, current closes decisively back below)
      const singleBslPierce = c.high - maxPriorHigh;
      const twoBarBslPierce = prevC && prevC.high - maxPriorHigh >= atr * 0.14 && prevC.close >= maxPriorHigh - atr * 0.04 && c.close < maxPriorHigh - atr * 0.08 && c.close < c.open
        ? prevC.high - maxPriorHigh
        : 0;
      const isTwoBarBsl = singleBslPierce < atr * 0.12 && twoBarBslPierce >= atr * 0.14;
      const bslPierce = isTwoBarBsl ? twoBarBslPierce : singleBslPierce;

      if (bslPierce >= atr * 0.12 && c.close < maxPriorHigh - atr * 0.04) {
        // Invalidate stale BSL sweep if subsequent candles or live spot price already broke & held above the swept high
        const sweepHigh = isTwoBarBsl && prevC ? Math.max(prevC.high, c.high) : c.high;
        const subsequentBrokeAbove = recentWindow
          .slice(idx + 1)
          .some((later) => later.close > maxPriorHigh + atr * 0.15 || later.high > sweepHigh + atr * 0.08);
        const liveSpotInvalidatedBsl =
          Number.isFinite(params.spotPrice) &&
          params.spotPrice > 0 &&
          (params.spotPrice > maxPriorHigh + atr * 0.25 || params.spotPrice > sweepHigh);
        if (subsequentBrokeAbove || liveSpotInvalidatedBsl) continue;

        const upperWick = isTwoBarBsl && prevC
          ? Math.max(0, prevC.high - Math.max(prevC.open, prevC.close)) + Math.max(0, c.open - c.close)
          : Math.max(0, c.high - Math.max(c.open, c.close));
        const rejectionRatio = Number(Math.min(1, upperWick / candleRange).toFixed(2));
        if (!isTwoBarBsl && rejectionRatio < 0.34) continue; // Filter weak noisy pokes

        const wickAtrRatio = Number((bslPierce / atr).toFixed(2));
        const barMinusDiSurge =
          confirmBarM.minusDi > prevBarM.minusDi + 0.8 ||
          barM.minusDi > prevBarM.minusDi + 0.8 ||
          (barM.minusDi > barM.plusDi && barM.adx >= 18);
        const dmsReject =
          barMinusDiSurge ||
          tfInd.minusDi >= tfInd.plusDi - 2.2 ||
          tfInd.adxSlope < 0 ||
          tfInd.diDiff < 4.0;
        const dmsStrongReversal =
          (confirmBarM.minusDi > confirmBarM.plusDi && confirmBarM.adx >= 18) ||
          (tfInd.minusDi > tfInd.plusDi && tfInd.adx >= 18);
        const adxDmsConfirmed = dmsStrongReversal || (dmsReject && (wickAtrRatio >= 0.22 || isTwoBarBsl || rejectionRatio >= 0.55));
        const tfBonus = tf === 'M15' ? 16 : tf === 'H1' ? 18 : tf === 'M5' ? 12 : 6;
        const confidenceScore = Math.min(
          98,
          Math.round(
            38 +
              tfBonus +
              (isEqh ? 10 : 0) +
              (supplyZoneConfluence ? 9 : 0) +
              (isTwoBarBsl ? 7 : 0) +
              (rejectionRatio >= 0.55 ? 6 : 0) +
              (dmsStrongReversal ? 18 : barMinusDiSurge ? 13 : dmsReject ? 8 : 0) +
              Math.min(10, wickAtrRatio * 12) -
              barsAgo * 4
          )
        );
        const opposesEffectiveBias = sweepRefBias === 'BULLISH';
        const candidate: LiquiditySweepSnapshot = {
          sweepType: 'BEARISH_BSL_SWEEP',
          sweepTimeframe: tf,
          sweptLevelPrice: Number(maxPriorHigh.toFixed(2)),
          levelKind: isEqh ? 'EQH_BSL' : 'SWING_HIGH_BSL',
          wickDepthUsd: Number(bslPierce.toFixed(2)),
          wickAtrRatio,
          rejectionRatio,
          isTwoBarReclaim: isTwoBarBsl,
          zoneConfluence: supplyZoneConfluence,
          adxDmsConfirmed,
          adxDmsReason: dmsStrongReversal
            ? `-DI (${confirmBarM.minusDi.toFixed(1)}) mendominasi +DI (${confirmBarM.plusDi.toFixed(1)}) pasca ${isTwoBarBsl ? '2-Bar Reclaim' : `wick ${Math.round(rejectionRatio * 100)}%`} BSL · ADX ${confirmBarM.adx.toFixed(1)}${supplyZoneConfluence ? ' · Zona Supply FRESH' : ''}`
            : `Penolakan ${isTwoBarBsl ? '2-Bar Reclaim' : `wick ${Math.round(rejectionRatio * 100)}%`} (${wickAtrRatio}x ATR) di atas ${isEqh ? 'EQH' : 'Swing High'} $${maxPriorHigh.toFixed(2)} · ADX Slope ${tfInd.adxSlope.toFixed(2)}`,
          confidenceScore,
          barsAgo,
          opposesEffectiveBias,
          summaryLabel: `BSL SWEEP BEARISH (${tf}${isTwoBarBsl ? ' 2-Bar' : ''}) @ $${maxPriorHigh.toFixed(2)} · Wick +$${bslPierce.toFixed(2)} (${confidenceScore}%)`,
          directiveForDesks: opposesEffectiveBias
            ? `WASPADA JEBAKAN BUY (BSL SWEEP $${maxPriorHigh.toFixed(2)}): Meja 2 eksekusi Partial TP 50% + Tight Trail; Meja 1 tahan Buy Stop; Meja 4 siaga FLIP SELL Down-Top!`
            : `KONFIRMASI BSL SWEEP BEARISH ($${maxPriorHigh.toFixed(2)}): Mendukung bias SELL Meja 1 & pemicu FLIP SELL Meja 4.`,
        };
        if (!bestCandidate || candidate.confidenceScore > bestCandidate.confidenceScore) {
          bestCandidate = candidate;
        }
      }

      // Bullish SSL Sweep: single-bar pierce & close above OR 2-bar sweep & reclaim
      const singleSslPierce = minPriorLow - c.low;
      const twoBarSslPierce = prevC && minPriorLow - prevC.low >= atr * 0.14 && prevC.close <= minPriorLow + atr * 0.04 && c.close > minPriorLow + atr * 0.08 && c.close > c.open
        ? minPriorLow - prevC.low
        : 0;
      const isTwoBarSsl = singleSslPierce < atr * 0.12 && twoBarSslPierce >= atr * 0.14;
      const sslPierce = isTwoBarSsl ? twoBarSslPierce : singleSslPierce;

      if (sslPierce >= atr * 0.12 && c.close > minPriorLow + atr * 0.04) {
        // Invalidate stale SSL sweep if subsequent candles or live spot price already broke & held below the swept low
        const sweepLow = isTwoBarSsl && prevC ? Math.min(prevC.low, c.low) : c.low;
        const subsequentBrokeBelow = recentWindow
          .slice(idx + 1)
          .some((later) => later.close < minPriorLow - atr * 0.15 || later.low < sweepLow - atr * 0.08);
        const liveSpotInvalidatedSsl =
          Number.isFinite(params.spotPrice) &&
          params.spotPrice > 0 &&
          (params.spotPrice < minPriorLow - atr * 0.25 || params.spotPrice < sweepLow);
        if (subsequentBrokeBelow || liveSpotInvalidatedSsl) continue;

        const lowerWick = isTwoBarSsl && prevC
          ? Math.max(0, Math.min(prevC.open, prevC.close) - prevC.low) + Math.max(0, c.close - c.open)
          : Math.max(0, Math.min(c.open, c.close) - c.low);
        const rejectionRatio = Number(Math.min(1, lowerWick / candleRange).toFixed(2));
        if (!isTwoBarSsl && rejectionRatio < 0.34) continue;

        const wickAtrRatio = Number((sslPierce / atr).toFixed(2));
        const barPlusDiSurge =
          confirmBarM.plusDi > prevBarM.plusDi + 0.8 ||
          barM.plusDi > prevBarM.plusDi + 0.8 ||
          (barM.plusDi > barM.minusDi && barM.adx >= 18);
        const dmsReject =
          barPlusDiSurge ||
          tfInd.plusDi >= tfInd.minusDi - 2.2 ||
          tfInd.adxSlope < 0 ||
          tfInd.diDiff < 4.0;
        const dmsStrongReversal =
          (confirmBarM.plusDi > confirmBarM.minusDi && confirmBarM.adx >= 18) ||
          (tfInd.plusDi > tfInd.minusDi && tfInd.adx >= 18);
        const adxDmsConfirmed = dmsStrongReversal || (dmsReject && (wickAtrRatio >= 0.22 || isTwoBarSsl || rejectionRatio >= 0.55));
        const tfBonus = tf === 'M15' ? 16 : tf === 'H1' ? 18 : tf === 'M5' ? 12 : 6;
        const confidenceScore = Math.min(
          98,
          Math.round(
            38 +
              tfBonus +
              (isEql ? 10 : 0) +
              (demandZoneConfluence ? 9 : 0) +
              (isTwoBarSsl ? 7 : 0) +
              (rejectionRatio >= 0.55 ? 6 : 0) +
              (dmsStrongReversal ? 18 : barPlusDiSurge ? 13 : dmsReject ? 8 : 0) +
              Math.min(10, wickAtrRatio * 12) -
              barsAgo * 4
          )
        );
        const opposesEffectiveBias = sweepRefBias === 'BEARISH';
        const candidate: LiquiditySweepSnapshot = {
          sweepType: 'BULLISH_SSL_SWEEP',
          sweepTimeframe: tf,
          sweptLevelPrice: Number(minPriorLow.toFixed(2)),
          levelKind: isEql ? 'EQL_SSL' : 'SWING_LOW_SSL',
          wickDepthUsd: Number(sslPierce.toFixed(2)),
          wickAtrRatio,
          rejectionRatio,
          isTwoBarReclaim: isTwoBarSsl,
          zoneConfluence: demandZoneConfluence,
          adxDmsConfirmed,
          adxDmsReason: dmsStrongReversal
            ? `+DI (${confirmBarM.plusDi.toFixed(1)}) mendominasi -DI (${confirmBarM.minusDi.toFixed(1)}) pasca ${isTwoBarSsl ? '2-Bar Reclaim' : `wick ${Math.round(rejectionRatio * 100)}%`} SSL · ADX ${confirmBarM.adx.toFixed(1)}${demandZoneConfluence ? ' · Zona Demand FRESH' : ''}`
            : `Penolakan ${isTwoBarSsl ? '2-Bar Reclaim' : `wick ${Math.round(rejectionRatio * 100)}%`} (${wickAtrRatio}x ATR) di bawah ${isEql ? 'EQL' : 'Swing Low'} $${minPriorLow.toFixed(2)} · ADX Slope ${tfInd.adxSlope.toFixed(2)}`,
          confidenceScore,
          barsAgo,
          opposesEffectiveBias,
          summaryLabel: `SSL SWEEP BULLISH (${tf}${isTwoBarSsl ? ' 2-Bar' : ''}) @ $${minPriorLow.toFixed(2)} · Wick -$${sslPierce.toFixed(2)} (${confidenceScore}%)`,
          directiveForDesks: opposesEffectiveBias
            ? `WASPADA JEBAKAN SELL (SSL SWEEP $${minPriorLow.toFixed(2)}): Meja 3 eksekusi Partial TP 50% + Tight Trail; Meja 1 tahan Sell Stop; Meja 4 siaga FLIP BUY Down-Top!`
            : `KONFIRMASI SSL SWEEP BULLISH ($${minPriorLow.toFixed(2)}): Mendukung bias BUY Meja 1 & pemicu FLIP BUY Meja 4.`,
        };
        if (!bestCandidate || candidate.confidenceScore > bestCandidate.confidenceScore) {
          bestCandidate = candidate;
        }
      }
    }
  }

  return bestCandidate ?? buildDefaultLiquiditySweepSnapshot();
}

/**
 * Dedicated Counter-Trend Bottom-Up (Down-Top) ADX(14)/DMS Engine for Meja 4 FLIP:
 * Evaluates M1 -> M5 -> M15 -> M30 -> H1 -> H4 + Active M1->M5 Micro Ignition + Opposing Fresh Zone Wall Guard + CHoCH/MSS OR Liquidity Sweep.
 * STRICT COUNTER-TREND MODE (default):
 *   - 6-TF Top-Down BEARISH -> hunts BULLISH counter-trend reversal -> AI Auditor Override 6-TF -> Meja 1 BUY LIMIT + BUY STOP
 *   - 6-TF Top-Down BULLISH -> hunts BEARISH counter-trend reversal -> AI Auditor Override 6-TF -> Meja 1 SELL LIMIT + SELL STOP
 *   - 6-TF Top-Down HOLD    -> hunts dominant bottom-up reversal to override HOLD
 * Optional `forcedTargetBias` is used exclusively by Post-Meeting 30s FLIP to validate a specific post-SL flip direction.
 */
const MAX_RECENT_FLIP_VETOES = 12;
let lastGlobalFlipVetoEvent: FlipVetoEvent | null = null;
let recentFlipVetoesHistory: FlipVetoEvent[] = [];
let lastGlobalFlipVetoSig = '';
let lastGlobalFlipVetoAt = 0;

function recordFlipVetoEvent(params: {
  assessment: FlipVetoAssessment;
  proactiveMode: 'REVERSAL' | 'PULLBACK';
  synergy: AtrVolatilitySynergySnapshot;
  downTopScore: number;
  minRequiredScore: number;
  nowMs?: number;
}): { event: FlipVetoEvent | null; isNew: boolean } {
  const { assessment, proactiveMode, synergy, downTopScore, minRequiredScore } = params;
  if (!assessment.isVetoed || assessment.proposedDirection === 'NONE') {
    return { event: null, isNew: false };
  }
  const nowMs = params.nowMs ?? Date.now();
  const sig = `${assessment.proposedDirection}|${assessment.hardVetoCode}|${synergy.activeProfileKey}|${Math.round(assessment.dangerScore / 8)}`;
  if (lastGlobalFlipVetoEvent && lastGlobalFlipVetoSig === sig && nowMs - lastGlobalFlipVetoAt < 18_000) {
    return { event: lastGlobalFlipVetoEvent, isNew: false };
  }

  const dir = assessment.proposedDirection;
  const topReason = assessment.reasons[0] || assessment.shortHeadline;
  const event: FlipVetoEvent = {
    id: `veto-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date(nowMs).toISOString(),
    proposedDirection: dir,
    proactiveMode,
    sessionProfile: synergy.activeProfileKey,
    dangerScore: assessment.dangerScore,
    vetoThreshold: assessment.vetoThreshold,
    hardVetoCode: assessment.hardVetoCode,
    pillars: { ...assessment.pillars },
    reasons: [...assessment.reasons],
    shortHeadline: assessment.shortHeadline,
    meja4Proposal: `Lapor Meja 7! Down-Top ${dir} ${downTopScore}/${minRequiredScore} (${proactiveMode}) minta otorisasi OCO.`,
    meja7VetoSpeech: `VETO DITOLAK! ${assessment.shortHeadline} (${assessment.dangerScore}/${assessment.vetoThreshold}) — Blokir OCO ${dir}!`,
    meja4Ack: `Siap Meja 7! FLIP ${dir} dibatalkan, tahan sampai ${topReason.slice(0, 42)}.`,
    atrM15: synergy.atrM15,
    spikeRatio: synergy.recentMaxSpikeRatio,
  };

  lastGlobalFlipVetoEvent = event;
  lastGlobalFlipVetoSig = sig;
  lastGlobalFlipVetoAt = nowMs;
  recentFlipVetoesHistory = [event, ...recentFlipVetoesHistory].slice(0, MAX_RECENT_FLIP_VETOES);
  teamOpsCounters.flipVetoedByAi = (teamOpsCounters.flipVetoedByAi ?? 0) + 1;
  teamOpsCounters.updatedAt = event.timestamp;
  return { event, isNew: true };
}

/**
 * AI Indicator Session ATR & Volatility Analyzer + 4-Session Auto-Generated Rulebook
 * + ADX/DMS 6-TF Synergy Resolver.
 */
let lastMeja5GuardReportState: {
  sig: string;
  reportId: string;
  reportedToAiAt: string;
} = {
  sig: '',
  reportId: `M5-ATR-INIT`,
  reportedToAiAt: new Date().toISOString(),
};
let forceNextMeja5AtrReport = false;

function computeRollingBaselineAtrM15(
  m15Bars: OhlcBar[] | undefined,
  fallbackBaseline: number
): { baselineUsd: number; windowBars: number } {
  if (!Array.isArray(m15Bars) || m15Bars.length < 6) {
    return {
      baselineUsd: Number(Math.max(0.75, fallbackBaseline).toFixed(2)),
      windowBars: Array.isArray(m15Bars) ? m15Bars.length : 0,
    };
  }
  const slice = m15Bars.slice(-21);
  const trValues: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    const cur = slice[i];
    const prevClose = slice[i - 1].close;
    if (
      !Number.isFinite(cur.high) ||
      !Number.isFinite(cur.low) ||
      !Number.isFinite(prevClose)
    ) {
      continue;
    }
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    if (Number.isFinite(tr) && tr > 0) trValues.push(tr);
  }
  if (trValues.length < 4) {
    return {
      baselineUsd: Number(Math.max(0.75, fallbackBaseline).toFixed(2)),
      windowBars: trValues.length,
    };
  }
  // Trimmed mean (drop top 1 extreme spike if >= 10 bars) so rolling baseline stays clean
  const sorted = trValues.slice().sort((a, b) => a - b);
  const trimmed = sorted.length >= 10 ? sorted.slice(0, sorted.length - 1) : sorted;
  const mean = trimmed.reduce((s, v) => s + v, 0) / trimmed.length;
  return {
    baselineUsd: Number(Math.max(0.75, mean).toFixed(2)),
    windowBars: trValues.length,
  };
}

function resolveMeja5SessionKillzoneMeta(sessionClock: GlobalSessionClockSnapshot): {
  profileKey: SessionRuleProfileKey;
  killzoneActive: boolean;
  killzoneLabel: string;
  killzoneMultiplier: number;
} {
  const hourWita = getServerTimeZoneClockParts(new Date(), 'Asia/Makassar').hour;

  if (sessionClock.isLondonNyOverlap || (hourWita >= 20 && hourWita <= 23)) {
    return {
      profileKey: 'Overlap',
      killzoneActive: true,
      killzoneLabel: 'London–NY Peak Killzone (20:00–23:59 WITA)',
      killzoneMultiplier: 1.12,
    };
  }
  if (hourWita >= 15 && hourWita <= 17) {
    return {
      profileKey: 'London',
      killzoneActive: true,
      killzoneLabel: 'London Open Killzone (15:00–17:59 WITA)',
      killzoneMultiplier: 1.1,
    };
  }
  if (hourWita >= 18 && hourWita <= 19) {
    return {
      profileKey: 'London',
      killzoneActive: false,
      killzoneLabel: 'London Mid-Session (18:00–19:59 WITA)',
      killzoneMultiplier: 1.0,
    };
  }
  if (hourWita >= 0 && hourWita <= 2) {
    return {
      profileKey: 'NewYork',
      killzoneActive: true,
      killzoneLabel: 'New York Killzone (00:00–02:59 WITA)',
      killzoneMultiplier: 1.08,
    };
  }
  if (hourWita >= 3 && hourWita <= 5) {
    return {
      profileKey: 'NewYork',
      killzoneActive: false,
      killzoneLabel: 'New York Late Session (03:00–05:59 WITA)',
      killzoneMultiplier: 0.95,
    };
  }
  if (hourWita >= 8 && hourWita <= 10) {
    return {
      profileKey: 'Asia',
      killzoneActive: true,
      killzoneLabel: 'Tokyo Open Killzone (08:00–10:59 WITA)',
      killzoneMultiplier: 1.05,
    };
  }
  return {
    profileKey: 'Asia',
    killzoneActive: false,
    killzoneLabel: 'Sesi Asia Reguler (06:00–14:59 WITA)',
    killzoneMultiplier: 1.0,
  };
}

// Spread tetap $0.22 USD untuk seluruh evaluasi risiko, biaya/jarak entry, dan gerbang VETO AI Indikator
const FIXED_RISK_SPREAD_USD = 0.22;

function computeSessionAtrVolatilitySynergy(params: {
  sessionClock: GlobalSessionClockSnapshot;
  atrM1: number;
  atrM5: number;
  atrM15: number;
  atrH1: number;
  liveSpreadUsd: number;
  observedBrokerSpreadUsd?: number;
  spotPrice?: number;
  topDown: TopDownMomentumSummary;
  effectiveBias: EffectiveDirectionalBias;
  volatilityBars?: Array<{ rangeUsd: number; spikeRatio: number; isSpike: boolean }>;
  m15Bars?: OhlcBar[];
  volatilityGuardAtrMax?: number;
  forceMeja5Report?: boolean;
}): AtrVolatilitySynergySnapshot {
  const {
    sessionClock,
    atrM1,
    atrM5,
    atrM15,
    atrH1,
    observedBrokerSpreadUsd,
    spotPrice,
    topDown,
    effectiveBias,
    volatilityBars = [],
    m15Bars,
    volatilityGuardAtrMax = 0,
    forceMeja5Report = false,
  } = params;

  const safeAtrM1 = Number(Math.max(0.15, Number.isFinite(atrM1) ? atrM1 : 0.75).toFixed(2));
  const safeAtrM5 = Number(Math.max(0.35, Number.isFinite(atrM5) ? atrM5 : 1.55).toFixed(2));
  const safeAtrM15 = Number(Math.max(0.55, Number.isFinite(atrM15) ? atrM15 : 2.85).toFixed(2));
  const safeAtrH1 = Number(Math.max(1.0, Number.isFinite(atrH1) ? atrH1 : safeAtrM15 * 2.1).toFixed(2));
  // Gunakan spread tetap $0.22 USD sebagai acuan risiko seragam; simpan juga spread teramati untuk konsistensi evaluasi toleransi sesi
  const safeSpread = FIXED_RISK_SPREAD_USD;
  const resolvedObservedSpread = Number(
    Math.max(
      FIXED_RISK_SPREAD_USD,
      Number.isFinite(observedBrokerSpreadUsd) && (observedBrokerSpreadUsd as number) > 0
        ? Number(observedBrokerSpreadUsd)
        : Number.isFinite(cachedGoldSpot.spread) && cachedGoldSpot.spread > 0
          ? cachedGoldSpot.spread
          : FIXED_RISK_SPREAD_USD
    ).toFixed(2)
  );
  const safeSpotPrice =
    Number.isFinite(spotPrice) && (spotPrice as number) > 500
      ? Number(spotPrice)
      : Number.isFinite(cachedGoldSpot.price) && cachedGoldSpot.price > 500
        ? cachedGoldSpot.price
        : 3200;

  // Skalakan baseline & plafon sesi secara proporsional terhadap rezim harga XAUUSD live (referensi $3.000/oz)
  const spotScale = Number(Math.max(0.78, Math.min(2.25, safeSpotPrice / 3000)).toFixed(3));

  const kzMeta = resolveMeja5SessionKillzoneMeta(sessionClock);
  const activeProfileKey: SessionRuleProfileKey = sessionClock.isLondonNyOverlap
    ? 'Overlap'
    : sessionClock.activeSession;

  // Jendela spike diperpendek ke 3 bar M15 terbaru (45 menit) agar 1 candle lonjakan lama tidak mengunci sistem berjam-jam
  const recentWindow = volatilityBars.slice(-3);
  const recentMaxSpikeRatio = Number(
    (recentWindow.length > 0
      ? Math.max(...recentWindow.map((b) => (Number.isFinite(b.spikeRatio) ? b.spikeRatio : 1)))
      : Math.max(1.0, safeAtrM5 / Math.max(0.5, safeAtrM15 * 0.45))).toFixed(2)
  );
  const recentAvgRangeUsd = Number(
    (recentWindow.length > 0
      ? recentWindow.reduce((sum, b) => sum + (Number.isFinite(b.rangeUsd) ? b.rangeUsd : 0), 0) / recentWindow.length
      : safeAtrM15).toFixed(2)
  );
  const spikeBarCount = recentWindow.filter((b) => b.isSpike).length;

  // Deteksi redanya volatilitas jangka pendek di M5 & M1 untuk mencegah lag ATR(14) M15 menahan entry saat pasar sudah stabil
  const shortTermCalmed =
    safeAtrM5 <= Math.max(4.6, safeAtrM15 * 0.5) &&
    safeAtrM1 <= Math.max(1.9, safeAtrM15 * 0.24);

  const scalePrice = (baseAt3000: number) => Number((baseAt3000 * spotScale).toFixed(2));

  const rawDefinitions: Array<{
    key: SessionRuleProfileKey;
    label: string;
    witaWindow: string;
    minSafe: number;
    baseline: number;
    maxSafe: number;
    hardSpike: number;
    guardBaseCeiling: number;
    guardKzMult: number;
    maxSpikeRatio: number;
    maxSpread: number;
    ocoMult: number;
    slMult: number;
    vetoThreshold: number;
  }> = [
    {
      key: 'Asia',
      label: 'Sesi Asia (Tokyo / Sydney)',
      witaWindow: '06:00–14:59 WITA',
      minSafe: scalePrice(0.9),
      baseline: scalePrice(4.2),
      maxSafe: scalePrice(8.8),
      hardSpike: scalePrice(11.5),
      guardBaseCeiling: scalePrice(11.2),
      guardKzMult: activeProfileKey === 'Asia' ? kzMeta.killzoneMultiplier : 1.05,
      maxSpikeRatio: 2.65,
      maxSpread: 0.65,
      ocoMult: 0.96,
      slMult: 0.96,
      vetoThreshold: 64,
    },
    {
      key: 'London',
      label: 'Sesi London (Eropa)',
      witaWindow: '15:00–20:59 WITA',
      minSafe: scalePrice(1.2),
      baseline: scalePrice(6.5),
      maxSafe: scalePrice(12.2),
      hardSpike: scalePrice(15.2),
      guardBaseCeiling: scalePrice(14.6),
      guardKzMult: activeProfileKey === 'London' ? kzMeta.killzoneMultiplier : 1.1,
      maxSpikeRatio: 2.85,
      maxSpread: 0.75,
      ocoMult: 1.06,
      slMult: 1.05,
      vetoThreshold: 66,
    },
    {
      key: 'Overlap',
      label: 'Overlap London–New York',
      witaWindow: '20:00–23:59 WITA',
      minSafe: scalePrice(1.5),
      baseline: scalePrice(8.4),
      maxSafe: scalePrice(15.2),
      hardSpike: scalePrice(18.8),
      guardBaseCeiling: scalePrice(18.2),
      guardKzMult: 1.12,
      maxSpikeRatio: 3.1,
      maxSpread: 0.85,
      ocoMult: 1.18,
      slMult: 1.15,
      vetoThreshold: 65,
    },
    {
      key: 'NewYork',
      label: 'Sesi New York (US)',
      witaWindow: '00:00–05:59 WITA',
      minSafe: scalePrice(1.25),
      baseline: scalePrice(7.0),
      maxSafe: scalePrice(13.2),
      hardSpike: scalePrice(16.4),
      guardBaseCeiling: scalePrice(15.8),
      guardKzMult: activeProfileKey === 'NewYork' ? kzMeta.killzoneMultiplier : 1.08,
      maxSpikeRatio: 2.9,
      maxSpread: 0.75,
      ocoMult: 1.1,
      slMult: 1.08,
      vetoThreshold: 66,
    },
  ];

  const activeDef =
    rawDefinitions.find((d) => d.key === activeProfileKey) || rawDefinitions[1];

  // =========================================================================
  // ANALISA VOLATILITAS ATR MEJA 5 (Murni Analis & Pelapor Data → Hak VETO Hanya di AI Indikator)
  // =========================================================================
  const rollingStats = computeRollingBaselineAtrM15(
    m15Bars ?? cachedStructureBars.M15,
    activeDef.baseline
  );
  const rollingBaselineAtrM15 = rollingStats.baselineUsd;
  const rollingRatio = Number(
    (safeAtrM15 / Math.max(0.55, rollingBaselineAtrM15)).toFixed(2)
  );
  // Kalibrasi plafon sesi adaptif mengikuti rolling baseline aktual tanpa clamp sempit (0.85x..1.85x)
  const baselineRegimeRatio = rollingBaselineAtrM15 / Math.max(1.0, activeDef.baseline);
  const rollingCalibrationMultiplier = Number(
    Math.max(0.85, Math.min(1.85, 1.0 + (baselineRegimeRatio - 1.0) * 0.65)).toFixed(2)
  );
  const manualAnchorAtrMax =
    Number.isFinite(volatilityGuardAtrMax) && volatilityGuardAtrMax > 0
      ? Number(volatilityGuardAtrMax.toFixed(2))
      : 0;
  // Batas darurat atas realistis: selalu memberi ruang minimal 1.65x di atas rolling baseline agar gerak normal sesi tidak langsung terblokir
  const emergencySafetyCap = Number(
    Math.max(26.0, rollingBaselineAtrM15 * 2.25, manualAnchorAtrMax > 0 ? manualAnchorAtrMax * 2.2 : 0).toFixed(2)
  );

  const computeSessionHybridCeiling = (baseCeil: number, kzMult: number) => {
    const calibratedSession = baseCeil * kzMult * rollingCalibrationMultiplier;
    const rollingFloor = rollingBaselineAtrM15 * 1.65;
    const raw = Math.max(calibratedSession, rollingFloor);
    return Number(Math.max(6.5, Math.min(emergencySafetyCap, raw)).toFixed(2));
  };

  const sessionTable: Meja5AtrSessionRow[] = rawDefinitions.map((d) => {
    const calCeil = computeSessionHybridCeiling(d.guardBaseCeiling, d.guardKzMult);
    return {
      sessionKey: d.key,
      label: d.label,
      witaWindow: d.witaWindow,
      baseCeilingUsd: d.guardBaseCeiling,
      killzoneMultiplier: d.guardKzMult,
      calibratedCeilingUsd: calCeil,
      waspadaThresholdUsd: Number((calCeil * 0.78).toFixed(2)),
      isActiveNow: d.key === activeProfileKey,
    };
  });

  const activeSessionRow =
    sessionTable.find((r) => r.isActiveNow) || sessionTable[0];
  const adaptiveCeilingUsd = activeSessionRow.calibratedCeilingUsd;
  const waspadaThresholdUsd = activeSessionRow.waspadaThresholdUsd;
  const utilizationPct = Number(
    Math.min(180, (safeAtrM15 / Math.max(0.5, adaptiveCeilingUsd)) * 100).toFixed(1)
  );

  const sessionRules = {} as Record<SessionRuleProfileKey, SessionAtrVolatilityRule>;
  for (const def of rawDefinitions) {
    const row = sessionTable.find((r) => r.sessionKey === def.key);
    const hybridCap = row ? row.calibratedCeilingUsd : def.hardSpike;
    const safeUpperAtr = Number(Math.max(def.maxSafe, hybridCap * 0.78).toFixed(2));
    const emergencyHardSpike = Number(Math.max(safeUpperAtr + 1.2, hybridCap).toFixed(2));
    sessionRules[def.key] = {
      sessionKey: def.key,
      label: def.label,
      witaWindow: def.witaWindow,
      minSafeAtrM15: def.minSafe,
      baselineAtrM15: def.baseline,
      maxSafeAtrM15: safeUpperAtr,
      hardSpikeAtrM15: emergencyHardSpike,
      maxSpikeRatio: def.maxSpikeRatio,
      maxSpreadUsd: def.maxSpread,
      ocoDistanceMult: def.ocoMult,
      slScaleMult: def.slMult,
      flipVetoThreshold: def.vetoThreshold,
      autoGeneratedRuleText: `Analisa M5 ≤$${hybridCap.toFixed(2)} (Catatan ≥$${(hybridCap * 0.78).toFixed(2)}) · ATR Wajar $${def.minSafe.toFixed(2)}–$${safeUpperAtr.toFixed(2)} · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)} · OCO ${def.ocoMult.toFixed(2)}x · SL ${def.slMult.toFixed(2)}x`,
      isActiveNow: def.key === activeProfileKey,
    };
  }

  const activeRule = sessionRules[activeProfileKey];
  const atrVsSessionBaseline = Number(
    (safeAtrM15 / Math.max(0.5, activeRule.baselineAtrM15)).toFixed(2)
  );

  // Kondisi darurat sejati untuk VETO KERAS AI Indikator:
  // Beri toleransi tipis (+8% plafon sesi / s.d. 1.95x spike baseline) khusus bila konfluensi kuat di sesi aktif,
  // namun tetap terapkan VETO KERAS mutlak saat volatilitas benar-benar ekstrem (>= 1.18x plafon atau >= 2.05x baseline).
  const strongTopDownConfluence =
    effectiveBias !== 'HOLD' &&
    topDown.totalScore >= Math.max(70, topDown.minScoreRequired + 6) &&
    (topDown.momentumPhase === 'EXPANSION' || topDown.momentumPhase === 'PULLBACK');
  const atrCeilingForHardVeto = strongTopDownConfluence
    ? Number((adaptiveCeilingUsd * 1.08).toFixed(2))
    : adaptiveCeilingUsd;
  const spikeRatioForHardVeto = strongTopDownConfluence ? 1.95 : 1.8;

  const isTrulyExtremeVolatility =
    safeAtrM15 >= Number((adaptiveCeilingUsd * 1.18).toFixed(2)) ||
    (rollingRatio >= 2.05 && !shortTermCalmed);
  const isEmergencyVolatility =
    isTrulyExtremeVolatility ||
    (safeAtrM15 >= atrCeilingForHardVeto && rollingRatio >= 1.65 && !shortTermCalmed) ||
    (rollingRatio > spikeRatioForHardVeto && !shortTermCalmed);
  const atrToleranceApplied =
    !isEmergencyVolatility &&
    strongTopDownConfluence &&
    ((safeAtrM15 >= adaptiveCeilingUsd && safeAtrM15 < atrCeilingForHardVeto && !shortTermCalmed) ||
      (rollingRatio > 1.8 && rollingRatio <= spikeRatioForHardVeto && !shortTermCalmed));
  const toleranceNote = atrToleranceApplied
    ? `Toleransi tipis ATR sesi aktif (ATR $${safeAtrM15.toFixed(2)} vs plafon $${adaptiveCeilingUsd.toFixed(2)} · Rolling ${rollingRatio.toFixed(2)}x ≤ 1.95x · Konfluensi ${topDown.totalScore}/100): diturunkan ke WASPADA tanpa VETO kaku.`
    : undefined;

  // Kondisi Waspada / Catatan Konteks (perketat syarat konfluensi TANPA langsung mem-VETO semua entry)
  const isWaspadaVolatility =
    !isEmergencyVolatility &&
    (atrToleranceApplied ||
      safeAtrM15 >= waspadaThresholdUsd ||
      rollingRatio >= 1.38 ||
      (recentMaxSpikeRatio >= activeRule.maxSpikeRatio && !shortTermCalmed));

  let volatilityRegime: VolatilityRegimeKey = 'NORMAL_HEALTHY';
  let volatilityRegimeLabel = 'NORMAL SEHAT';

  if (isEmergencyVolatility) {
    volatilityRegime = 'EXTREME_SPIKE';
    volatilityRegimeLabel = 'VETO KERAS EKSTREM';
  } else if (
    safeAtrM15 < activeRule.minSafeAtrM15 &&
    safeAtrM5 < Math.max(0.42, activeRule.minSafeAtrM15 * 0.45) &&
    recentMaxSpikeRatio < 1.15
  ) {
    volatilityRegime = 'DEAD_CALM';
    volatilityRegimeLabel = 'DEAD MARKET (SEPI)';
  } else if (isWaspadaVolatility || safeAtrM15 >= activeRule.baselineAtrM15 * 1.2) {
    volatilityRegime = 'EXPANDING_TREND';
    volatilityRegimeLabel = 'VOLATILITY EKSPANSI';
  }

  // Laporan Analisa Meja 5 (Murni penganalisis & pelapor konteks — hak VETO 100% hanya di AI Indikator Meja 7)
  let guardTier: Meja5AtrGuardTier = 'NORMAL';
  let guardLabel = 'ANALISA AMAN · LAPOR M7';
  let ocoAdjustment: Meja5OcoEntryAdjustment = {
    action: 'STANDARD',
    extraOcoMult: 1.0,
    extraSlMult: 1.0,
    flipVetoDelta: 0,
    summary: `Analisa M5: ATR M15 $${safeAtrM15.toFixed(2)} (${rollingRatio.toFixed(2)}x baseline) & Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)} — konteks aman untuk Tim OCO standar.`,
  };
  let ringSquadAdjustment: Meja5RingSquadAdjustment = {
    action: 'STANDARD',
    extraMinConfluenceScore: 0,
    requireOteZone: false,
    summary: `Analisa M5 → AI Indikator: volatilitas sesi ${activeProfileKey} AMAN (${rollingRatio.toFixed(2)}x) — Intraday M15 SL Dinamis RR 1:2 (Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)}).`,
  };
  let aiAckSummary = `AI Indikator (Pemegang VETO): Status AMAN (${rollingRatio.toFixed(2)}x · Spread $${FIXED_RISK_SPREAD_USD.toFixed(2)}) — OCO & Ring Squad Intraday M15 diizinkan standar.`;

  if (isEmergencyVolatility) {
    // Meja 5 hanya melapor temuan ekstrem; AI Indikator (Meja 7) yang memutuskan VETO KERAS
    guardTier = 'BLOKIR';
    guardLabel = 'VETO KERAS EKSTREM → KEPUTUSAN DI AI INDIKATOR';
    ocoAdjustment = {
      action: 'BLOCK_ENTRY',
      extraOcoMult: 1.22,
      extraSlMult: 1.18,
      flipVetoDelta: -6,
      summary: `Laporan M5 → AI Indikator: ATR M15 $${safeAtrM15.toFixed(2)} (${rollingRatio.toFixed(2)}x baseline) melewati batas VETO Keras $${adaptiveCeilingUsd.toFixed(2)} — AI Indikator menerapkan VETO KERAS OCO & FLIP.`,
    };
    ringSquadAdjustment = {
      action: 'VETO_ENTRY',
      extraMinConfluenceScore: 12,
      requireOteZone: true,
      summary: `Laporan M5 → AI Indikator: lonjakan ekstrem (${rollingRatio.toFixed(2)}x · $${safeAtrM15.toFixed(2)} > batas/1.8x baseline) — AI Indikator menerapkan VETO KERAS entry baru Ring Squad.`,
    };
    aiAckSummary = `AI Indikator (VETO KERAS): ATR M15 $${safeAtrM15.toFixed(2)} (${rollingRatio.toFixed(2)}x vs batas $${adaptiveCeilingUsd.toFixed(2)}) — entry baru ditahan sampai volatilitas mereda.`;
  } else if (isWaspadaVolatility) {
    // Status WASPADA: perketat syarat konfluensi TANPA langsung mem-VETO semua entry
    guardTier = 'WASPADA';
    guardLabel = 'WASPADA (PERKETAT KONFLUENSI · TANPA BLOKIR PENUH)';
    ocoAdjustment = {
      action: 'ADJUST_WIDEN',
      extraOcoMult: 1.12,
      extraSlMult: 1.1,
      flipVetoDelta: -3,
      summary: `Catatan M5 → AI Indikator: ATR M15 $${safeAtrM15.toFixed(2)} (${rollingRatio.toFixed(2)}x baseline · batas VETO Keras $${adaptiveCeilingUsd.toFixed(2)}) — OCO tetap aktif dengan jarak +12% & SL +10%.`,
    };
    ringSquadAdjustment = {
      action: 'TIGHTEN_OTE_SCORE',
      extraMinConfluenceScore: 6,
      requireOteZone: false,
      summary: `Status WASPADA AI Indikator (${rollingRatio.toFixed(2)}x): konfluensi Ring Squad diperketat +6 pts & disiplin zona OTE (SL Dinamis RR 1:2 tetap dievaluasi tanpa blokir penuh).`,
    };
    aiAckSummary = `AI Indikator (WASPADA TERUKUR): Entry OCO & Ring Squad tetap dibuka dengan pengetatan adaptif (+12% OCO / +10% SL · Ring +6 skor).`;
  }

  // Penyesuaian ambang VETO FLIP ringan saja agar tidak terjadi triple-penalty saat Pilar 1 sudah menghitung ATR
  activeRule.flipVetoThreshold = Math.max(
    56,
    activeRule.flipVetoThreshold + ocoAdjustment.flipVetoDelta
  );

  // Track Meja 5 -> Meja 7 report transitions for 3D relay & deduplicated CCTV logs
  const reportSig = `${guardTier}|${activeProfileKey}|${kzMeta.killzoneActive ? 'KZ' : 'STD'}|${Math.round(adaptiveCeilingUsd * 2) / 2}`;
  const shouldEmitNewReport =
    forceMeja5Report || forceNextMeja5AtrReport || reportSig !== lastMeja5GuardReportState.sig;
  if (shouldEmitNewReport) {
    forceNextMeja5AtrReport = false;
    lastMeja5GuardReportState = {
      sig: reportSig,
      reportId: `M5-ATR-${Date.now()}`,
      reportedToAiAt: new Date().toISOString(),
    };
  }

  const tierReportTag = guardTier === 'BLOKIR' ? 'DARURAT EKSTREM' : guardTier === 'WASPADA' ? 'WASPADA/CATATAN' : 'NORMAL';
  const reportSummary = `Analisa Meja 5 → AI Indikator [${tierReportTag}]: ATR M15 $${safeAtrM15.toFixed(2)} vs Batas Darurat $${adaptiveCeilingUsd.toFixed(2)} (${activeProfileKey}${kzMeta.killzoneActive ? ' Killzone' : ''} · Rolling ${rollingRatio.toFixed(2)}x dari baseline $${rollingBaselineAtrM15.toFixed(2)} · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)}${shortTermCalmed ? ' · M5/M1 Stabil' : ''}).`;

  const meja5AtrGuard: Meja5AdaptiveAtrGuardSnapshot = {
    guardTier,
    guardLabel,
    liveAtrM15: safeAtrM15,
    rollingBaselineAtrM15,
    rollingWindowBars: rollingStats.windowBars,
    rollingRatio,
    sessionKey: activeProfileKey,
    sessionLabel: activeRule.label,
    killzoneActive: kzMeta.killzoneActive,
    killzoneLabel: kzMeta.killzoneLabel,
    sessionBaseCeilingUsd: activeDef.guardBaseCeiling,
    killzoneMultiplier: activeSessionRow.killzoneMultiplier,
    rollingCalibrationMultiplier,
    manualAnchorAtrMax,
    adaptiveCeilingUsd,
    waspadaThresholdUsd,
    utilizationPct,
    reportId: lastMeja5GuardReportState.reportId,
    reportedToAiAt: lastMeja5GuardReportState.reportedToAiAt,
    reportSummary,
    aiAckSummary,
    ocoAdjustment,
    ringSquadAdjustment,
    sessionTable,
    shortTermCalmed,
    effectiveSpreadUsd: safeSpread,
    observedBrokerSpreadUsd: resolvedObservedSpread,
    sessionMaxSpreadUsd: activeRule.maxSpreadUsd,
    atrToleranceApplied,
    toleranceNote,
  };

  const adxPhase = topDown.momentumPhase;
  const adxBlended = Number((topDown.adxBlended6Tf ?? 20).toFixed(1));

  let synergyPosture: AtrSynergyPosture = 'SYNERGY_OPTIMAL';
  let synergyLabel = 'SINERGI OPTIMAL ATR × ADX/DMS';
  let appliedOcoMult = activeRule.ocoDistanceMult;
  let appliedSlMult = activeRule.slScaleMult;
  let blocksNewEntry = false;
  let blockReason = '';
  let tacticalAdvice = '';

  if (isEmergencyVolatility) {
    synergyPosture = 'BLOCK_EXTREME_SPIKE';
    synergyLabel = 'VETO AI INDIKATOR · DARURAT EKSTREM';
    appliedOcoMult = Number(
      Math.min(1.45, activeRule.ocoDistanceMult * ocoAdjustment.extraOcoMult).toFixed(2)
    );
    appliedSlMult = Number(
      Math.min(1.38, activeRule.slScaleMult * ocoAdjustment.extraSlMult).toFixed(2)
    );
    blocksNewEntry = true;
    blockReason = `AI Indikator VETO Darurat (${activeProfileKey}): ATR M15 $${safeAtrM15.toFixed(2)} (Rolling ${rollingRatio.toFixed(2)}x baseline $${rollingBaselineAtrM15.toFixed(2)} · Batas Darurat $${adaptiveCeilingUsd.toFixed(2)}) · Spike 3-bar ${recentMaxSpikeRatio.toFixed(2)}x. Entry baru ditahan hingga volatilitas mereda.`;
    tacticalAdvice = `AI Indikator menahan entry sementara sampai ATR M15 turun di bawah batas darurat ($${adaptiveCeilingUsd.toFixed(2)}) atau M5/M1 kembali stabil.`;
  } else if (
    volatilityRegime === 'DEAD_CALM' &&
    adxPhase === 'CHOPPY' &&
    topDown.totalScore < 48 &&
    effectiveBias === 'HOLD'
  ) {
    synergyPosture = 'BLOCK_DEAD_MARKET';
    synergyLabel = 'VETO AI INDIKATOR · DEAD MARKET';
    appliedOcoMult = Number(Math.max(0.85, activeRule.ocoDistanceMult * 0.94).toFixed(2));
    appliedSlMult = Number(Math.max(0.88, activeRule.slScaleMult * 0.94).toFixed(2));
    blocksNewEntry = true;
    blockReason = `AI Indikator (${activeProfileKey}): DEAD MARKET — ATR M15 $${safeAtrM15.toFixed(2)} < $${activeRule.minSafeAtrM15.toFixed(2)} + ADX/DMS CHOPPY (${topDown.totalScore}/100) + Bias HOLD.`;
    tacticalAdvice = `Likuiditas sesi ${activeProfileKey} sangat tipis tanpa arah jelas. Menunggu ekspansi ATR atau bias ADX/DMS terbentuk.`;
  } else if (guardTier === 'WASPADA') {
    synergyPosture = 'SYNERGY_ADAPTIVE_WIDE';
    synergyLabel = 'WASPADA / CATATAN · ENTRY ADAPTIF AKTIF';
    appliedOcoMult = Number(
      Math.min(1.38, activeRule.ocoDistanceMult * ocoAdjustment.extraOcoMult).toFixed(2)
    );
    appliedSlMult = Number(
      Math.min(1.32, activeRule.slScaleMult * ocoAdjustment.extraSlMult).toFixed(2)
    );
    tacticalAdvice = `Catatan Meja 5 (ATR $${safeAtrM15.toFixed(2)} · Rolling ${rollingRatio.toFixed(2)}x · Batas Darurat $${adaptiveCeilingUsd.toFixed(2)} · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)}). AI Indikator tetap mengizinkan entry dengan OCO ${appliedOcoMult.toFixed(2)}x / SL ${appliedSlMult.toFixed(2)}x & Ring Squad +6 skor.`;
  } else if (
    volatilityRegime === 'EXPANDING_TREND' &&
    (adxPhase === 'EXPANSION' || topDown.totalScore >= 60) &&
    effectiveBias !== 'HOLD'
  ) {
    synergyPosture = 'SYNERGY_ADAPTIVE_WIDE';
    synergyLabel = 'SINERGI EKSPANSI · ENTRY AKTIF';
    appliedOcoMult = Number(Math.min(1.34, activeRule.ocoDistanceMult * 1.08).toFixed(2));
    appliedSlMult = Number(Math.min(1.28, activeRule.slScaleMult * 1.06).toFixed(2));
    tacticalAdvice = `Analisa M5: ATR M15 $${safeAtrM15.toFixed(2)} (Rolling ${rollingRatio.toFixed(2)}x · Batas Darurat $${adaptiveCeilingUsd.toFixed(2)} · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)}) selaras ADX/DMS ${adxPhase} (${topDown.totalScore}/100). OCO ${appliedOcoMult.toFixed(2)}x & SL ${appliedSlMult.toFixed(2)}x searah ${effectiveBias}.`;
  } else if (
    (adxPhase === 'EXPANSION' || adxPhase === 'PULLBACK' || topDown.totalScore >= 52) &&
    effectiveBias !== 'HOLD'
  ) {
    synergyPosture = 'SYNERGY_OPTIMAL';
    synergyLabel = 'SINERGI OPTIMAL ATR × ADX/DMS';
    appliedOcoMult = activeRule.ocoDistanceMult;
    appliedSlMult = activeRule.slScaleMult;
    tacticalAdvice = `Analisa M5 NORMAL ($${safeAtrM15.toFixed(2)}/$${adaptiveCeilingUsd.toFixed(2)} · ${rollingRatio.toFixed(2)}x · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)}) & ADX/DMS ${effectiveBias} (${topDown.totalScore}/100). Eksekusi OCO (${appliedOcoMult.toFixed(2)}x) & Ring Squad standar aktif.`;
  } else {
    synergyPosture = 'SYNERGY_CAUTION';
    synergyLabel = 'CATATAN KONTEKS · ENTRY TERUKUR';
    appliedOcoMult = Number(Math.min(1.28, activeRule.ocoDistanceMult * 1.04).toFixed(2));
    appliedSlMult = Number(Math.min(1.24, activeRule.slScaleMult * 1.03).toFixed(2));
    tacticalAdvice = `Analisa M5: ${volatilityRegimeLabel} ($${safeAtrM15.toFixed(2)} · Rolling ${rollingRatio.toFixed(2)}x · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)}) vs ADX/DMS ${adxPhase} (${topDown.totalScore}/100). OCO ${appliedOcoMult.toFixed(2)}x & SL ${appliedSlMult.toFixed(2)}x tetap siaga di bawah kendali AI Indikator.`;
  }

  return {
    activeProfileKey,
    activeProfileLabel: activeRule.label,
    atrM1: safeAtrM1,
    atrM5: safeAtrM5,
    atrM15: safeAtrM15,
    atrH1: safeAtrH1,
    atrVsSessionBaseline,
    recentMaxSpikeRatio,
    recentAvgRangeUsd,
    spikeBarCount,
    liveSpreadUsd: safeSpread,
    volatilityRegime,
    volatilityRegimeLabel,
    synergyPosture,
    synergyLabel,
    adxMomentumPhase: adxPhase,
    adxBlended6Tf: adxBlended,
    appliedOcoMult,
    appliedSlMult,
    blocksNewEntry,
    blockReason,
    tacticalAdvice,
    activeRule,
    sessionRules,
    meja5AtrGuard,
    syncedAt: new Date().toISOString(),
  };
}

function applyAtrVolatilitySynergyToEval<
  T extends {
    ocoDistanceUsd: number;
    buyStopDistanceUsd: number;
    sellStopDistanceUsd: number;
    limitLegDistanceUsd: number;
    stopLegDistanceUsd: number;
    adaptiveSlUsd: number;
    adaptiveSlTierLabel: string;
    entryAllowed: boolean;
    antiFakeoutReason: string;
    antiFakeoutShortLabel: string;
  }
>(evalResult: T, synergy: AtrVolatilitySynergySnapshot): T {
  const clampDist = (v: number) => Number(Math.max(0.85, Math.min(12.5, v)).toFixed(2));
  const clampSl = (v: number) => Number(Math.max(2.5, Math.min(12.0, v)).toFixed(2));

  const scaledOco = clampDist(evalResult.ocoDistanceUsd * synergy.appliedOcoMult);
  const scaledLimit = clampDist(evalResult.limitLegDistanceUsd * synergy.appliedOcoMult);
  const scaledStop = clampDist(evalResult.stopLegDistanceUsd * synergy.appliedOcoMult);
  const scaledBuy = clampDist(evalResult.buyStopDistanceUsd * synergy.appliedOcoMult);
  const scaledSell = clampDist(evalResult.sellStopDistanceUsd * synergy.appliedOcoMult);
  const scaledSl = clampSl(evalResult.adaptiveSlUsd * synergy.appliedSlMult);

  const slTag = `${evalResult.adaptiveSlTierLabel} · ATR ${synergy.activeProfileKey} ${synergy.appliedSlMult.toFixed(2)}x`;

  if (synergy.blocksNewEntry) {
    return {
      ...evalResult,
      ocoDistanceUsd: scaledOco,
      limitLegDistanceUsd: scaledLimit,
      stopLegDistanceUsd: scaledStop,
      buyStopDistanceUsd: scaledBuy,
      sellStopDistanceUsd: scaledSell,
      adaptiveSlUsd: scaledSl,
      adaptiveSlTierLabel: slTag,
      entryAllowed: false,
      antiFakeoutReason: synergy.blockReason,
      antiFakeoutShortLabel:
        synergy.synergyPosture === 'BLOCK_EXTREME_SPIKE'
          ? `TAHAN SPIKE EKSTREM (${synergy.activeProfileKey})`
          : `TAHAN DEAD MARKET (${synergy.activeProfileKey})`,
    };
  }

  return {
    ...evalResult,
    ocoDistanceUsd: scaledOco,
    limitLegDistanceUsd: scaledLimit,
    stopLegDistanceUsd: scaledStop,
    buyStopDistanceUsd: scaledBuy,
    sellStopDistanceUsd: scaledSell,
    adaptiveSlUsd: scaledSl,
    adaptiveSlTierLabel: slTag,
  };
}

/**
 * AI Indicator 3-Pillar FLIP Danger Audit & VETO Gate (Meja 7 -> Meja 4)
 * Pillars: (1) ATR & Volatility Spike Risk, (2) Counter Strong ADX/DMS Risk, (3) Session Whipsaw/Liquidity Risk.
 */
function evaluateFlipDangerVeto(params: {
  proposedDirection: 'BUY' | 'SELL' | 'NONE';
  downTopScore: number;
  minRequiredScore: number;
  topDown: TopDownMomentumSummary;
  pullbackReversal: PullbackReversalSnapshot;
  synergy?: AtrVolatilitySynergySnapshot;
  sessionClock?: GlobalSessionClockSnapshot;
  opposingWallPenalty?: number;
}): FlipVetoAssessment {
  const {
    proposedDirection,
    downTopScore,
    minRequiredScore,
    topDown,
    pullbackReversal,
    synergy,
    sessionClock,
    opposingWallPenalty = 0,
  } = params;

  const activeRule = synergy?.activeRule;
  const vetoThreshold = activeRule?.flipVetoThreshold ?? 60;
  const reasons: string[] = [];

  // Pillar 1: ATR & Volatility Risk (0–100) — pakai data analisa Meja 5 + Spread Tetap $0.22 tanpa penalti ganda
  let atrVolatilityRisk = 16;
  if (synergy) {
    const m5ShortCalmed =
      synergy.atrM5 <= Math.max(4.6, synergy.atrM15 * 0.5) &&
      synergy.atrM1 <= Math.max(1.9, synergy.atrM15 * 0.24);
    if (synergy.blocksNewEntry && synergy.volatilityRegime === 'EXTREME_SPIKE') {
      atrVolatilityRisk = 84;
      reasons.push(
        `AI Indikator VETO Darurat ATR (M15 $${synergy.atrM15.toFixed(2)} · Spike 3-bar ${synergy.recentMaxSpikeRatio.toFixed(2)}x)`
      );
    } else if (synergy.volatilityRegime === 'DEAD_CALM') {
      atrVolatilityRisk = 56;
      reasons.push(
        `Dead Market ${synergy.activeProfileKey} (ATR M15 $${synergy.atrM15.toFixed(2)} < $${synergy.activeRule.minSafeAtrM15.toFixed(2)})`
      );
    } else if (synergy.volatilityRegime === 'EXPANDING_TREND') {
      atrVolatilityRisk = synergy.meja5AtrGuard?.guardTier === 'WASPADA' ? 38 : 26;
    } else {
      atrVolatilityRisk = 16;
    }

    if (synergy.recentMaxSpikeRatio >= synergy.activeRule.maxSpikeRatio && !m5ShortCalmed) {
      atrVolatilityRisk += 14;
      if (!synergy.blocksNewEntry) {
        reasons.push(
          `Catatan spike 3-bar ${synergy.recentMaxSpikeRatio.toFixed(2)}x ≥ ${synergy.activeRule.maxSpikeRatio.toFixed(2)}x`
        );
      }
    }
    if (synergy.atrM15 > synergy.activeRule.maxSafeAtrM15 && !m5ShortCalmed) {
      atrVolatilityRisk += 10;
    }
  }
  atrVolatilityRisk = Math.max(0, Math.min(100, Math.round(atrVolatilityRisk)));

  // Pillar 2: Counter Strong ADX/DMS Risk (0–100)
  const proposedBias: DmsBias =
    proposedDirection === 'BUY' ? 'BULLISH' : proposedDirection === 'SELL' ? 'BEARISH' : 'CHOPPY';
  const h4Snap = topDown.timeframes.find((t) => t.tf === 'H4');
  const h1Snap = topDown.timeframes.find((t) => t.tf === 'H1');
  const m15Snap = topDown.timeframes.find((t) => t.tf === 'M15');

  const h4Opposes = proposedBias !== 'CHOPPY' && Boolean(h4Snap && h4Snap.dmsBias !== 'CHOPPY' && h4Snap.dmsBias !== proposedBias);
  const h1Opposes = proposedBias !== 'CHOPPY' && Boolean(h1Snap && h1Snap.dmsBias !== 'CHOPPY' && h1Snap.dmsBias !== proposedBias);
  const m15Opposes = proposedBias !== 'CHOPPY' && Boolean(m15Snap && m15Snap.dmsBias !== 'CHOPPY' && m15Snap.dmsBias !== proposedBias);

  let counterAdxDmsRisk = 16;
  if (proposedBias !== 'CHOPPY') {
    if (h4Opposes && h1Opposes) {
      counterAdxDmsRisk = 54;
      if (topDown.momentumPhase === 'EXPANSION') {
        counterAdxDmsRisk += 24;
      }
      if ((h4Snap?.adx ?? 0) >= 26 && (h4Snap?.adxSlope ?? 0) >= 0) {
        counterAdxDmsRisk += 12;
      }
      if ((h1Snap?.adx ?? 0) >= 24 && (h1Snap?.adxSlope ?? 0) >= 0) {
        counterAdxDmsRisk += 10;
      }
      if (m15Opposes && (m15Snap?.adx ?? 0) >= 22 && (m15Snap?.adxSlope ?? 0) > 0) {
        counterAdxDmsRisk += 10;
      }
    } else if (h4Opposes || h1Opposes) {
      counterAdxDmsRisk = 36;
      if (topDown.momentumPhase === 'EXPANSION' && (topDown.adxBlended6Tf ?? 0) >= 26) {
        counterAdxDmsRisk += 18;
      }
    }
    if (opposingWallPenalty > 0) {
      counterAdxDmsRisk += 12;
    }
    // Relief if macro trend is genuinely exhausted or structure already broke
    if (pullbackReversal.exhaustionScore >= 58) {
      counterAdxDmsRisk -= 18;
    } else if (pullbackReversal.exhaustionScore < 38 && h4Opposes && h1Opposes) {
      counterAdxDmsRisk += 8;
    }
    if (pullbackReversal.protectedLevelBreached) {
      counterAdxDmsRisk -= 16;
    }
    if (downTopScore >= minRequiredScore + 18) {
      counterAdxDmsRisk -= 8;
    }
  } else {
    // Live standby baseline: reflects how dangerous counter-trend flipping would be right now
    counterAdxDmsRisk =
      topDown.momentumPhase === 'EXPANSION' && (topDown.adxBlended6Tf ?? 0) >= 25
        ? 68
        : topDown.momentumPhase === 'CHOPPY'
          ? 28
          : 42;
  }
  counterAdxDmsRisk = Math.max(0, Math.min(100, Math.round(counterAdxDmsRisk)));

  if (proposedBias !== 'CHOPPY' && counterAdxDmsRisk >= 64) {
    reasons.push(
      `Melawan tren kuat ADX/DMS H4/H1 (${topDown.momentumPhase} · ADX 6-TF ${(topDown.adxBlended6Tf ?? 0).toFixed(1)} · Exhaustion ${pullbackReversal.exhaustionScore}%)`
    );
  }

  // Pillar 3: Session Liquidity & Whipsaw Risk (0–100)
  let sessionRisk = 20;
  const profileKey = synergy?.activeProfileKey ?? (sessionClock?.isLondonNyOverlap ? 'Overlap' : sessionClock?.activeSession ?? 'London');
  if (profileKey === 'Overlap') {
    sessionRisk = 46;
    if (h4Opposes && h1Opposes) sessionRisk += 22;
    if (synergy && synergy.atrVsSessionBaseline >= 1.15) sessionRisk += 16;
  } else if (profileKey === 'Asia') {
    sessionRisk = synergy && synergy.atrM15 < synergy.activeRule.minSafeAtrM15 * 1.15 ? 64 : 30;
  } else if (profileKey === 'NewYork') {
    sessionRisk = 34;
    if (synergy && synergy.recentMaxSpikeRatio >= 1.75) sessionRisk += 20;
  } else {
    sessionRisk = 28;
    if (sessionClock?.isAsiaLondonOverlap) sessionRisk += 18;
  }
  if (synergy && synergy.spikeBarCount >= 2) {
    sessionRisk += 14;
  }
  sessionRisk = Math.max(0, Math.min(100, Math.round(sessionRisk)));

  if (sessionRisk >= 64) {
    reasons.push(
      `Filter Sesi ${profileKey}: risiko whipsaw / transisi likuiditas tinggi (${sessionRisk}/100)`
    );
  }

  const dangerScore = Math.max(
    0,
    Math.min(100, Math.round(atrVolatilityRisk * 0.42 + counterAdxDmsRisk * 0.38 + sessionRisk * 0.2))
  );

  let hardVetoCode: FlipVetoAssessment['hardVetoCode'] = 'NONE';
  if (proposedDirection !== 'NONE') {
    if (synergy?.blocksNewEntry && synergy?.volatilityRegime === 'EXTREME_SPIKE') {
      hardVetoCode = 'EXTREME_ATR_SPIKE';
    } else if (
      synergy?.blocksNewEntry &&
      synergy?.volatilityRegime === 'DEAD_CALM' &&
      downTopScore < minRequiredScore + 8
    ) {
      hardVetoCode = 'DEAD_MARKET_ATR';
    } else if (
      counterAdxDmsRisk >= 82 &&
      topDown.momentumPhase === 'EXPANSION' &&
      pullbackReversal.exhaustionScore < 40
    ) {
      hardVetoCode = 'COUNTER_STRONG_ADX_EXPANSION';
    } else if (sessionRisk >= 80 && atrVolatilityRisk >= 68) {
      hardVetoCode = 'SESSION_WHIPSAW_RISK';
    }
  }

  const hardVetoTriggered = hardVetoCode !== 'NONE';
  const isVetoed =
    proposedDirection !== 'NONE' && (hardVetoTriggered || dangerScore >= vetoThreshold);

  if (isVetoed && reasons.length === 0) {
    reasons.push(
      `Skor bahaya gabungan 3 pilar (${dangerScore}/100) melampaui batas aman sesi ${profileKey} (${vetoThreshold})`
    );
  }

  const shortHeadline =
    proposedDirection === 'NONE'
      ? `Siaga Audit VETO · Risiko Saat Ini ${dangerScore}/${vetoThreshold}`
      : isVetoed
        ? hardVetoCode === 'EXTREME_ATR_SPIKE'
          ? `VETO FLIP ${proposedDirection}: ATR Spike Ekstrem`
          : hardVetoCode === 'DEAD_MARKET_ATR'
            ? `VETO FLIP ${proposedDirection}: Dead Market (${profileKey})`
            : hardVetoCode === 'COUNTER_STRONG_ADX_EXPANSION'
              ? `VETO FLIP ${proposedDirection}: Lawan Ekspansi ADX/DMS`
              : hardVetoCode === 'SESSION_WHIPSAW_RISK'
                ? `VETO FLIP ${proposedDirection}: Whipsaw Sesi ${profileKey}`
                : `VETO FLIP ${proposedDirection}: Bahaya 3-Pilar (${dangerScore}/${vetoThreshold})`
        : `FLIP ${proposedDirection} AMAN LOLOS AUDIT (${dangerScore}/${vetoThreshold})`;

  return {
    isVetoed,
    dangerScore,
    vetoThreshold,
    hardVetoTriggered,
    hardVetoCode,
    pillars: {
      atrVolatilityRisk,
      counterAdxDmsRisk,
      sessionRisk,
    },
    reasons,
    shortHeadline,
    proposedDirection,
    evaluatedAt: new Date().toISOString(),
  };
}

function computeDownTopFlipSnapshot(params: {
  topDown: TopDownMomentumSummary;
  effectiveBias?: EffectiveDirectionalBias;
  marketStructure: MarketStructureSnapshot;
  liquiditySweep: LiquiditySweepSnapshot;
  pullbackReversal: PullbackReversalSnapshot;
  minRequiredScore: number;
  atrM15?: number;
  forcedTargetBias?: 'BULLISH' | 'BEARISH';
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  sessionClock?: GlobalSessionClockSnapshot;
}): DownTopFlipSnapshot {
  // Bobot true Bottom-Up Counter-Trend: 82% di TF bawah (M1 32% + M5 30% + M15 20%) dan 18% konfirmasi atas (M30/H1/H4)
  // agar reversal counter-trend M1+M5 (+ CHoCH/MSS atau Liquidity Sweep) melawan H4/H1/M30 mampu melampaui ambang 55..62.
  const bottomUpOrder: Array<{ tf: TopDownTimeframeKey; weight: number; minAdx: number; minDiff: number }> = [
    { tf: 'M1', weight: 32, minAdx: 15, minDiff: 2.0 },
    { tf: 'M5', weight: 30, minAdx: 16, minDiff: 2.0 },
    { tf: 'M15', weight: 20, minAdx: 15, minDiff: 1.8 },
    { tf: 'M30', weight: 8, minAdx: 17, minDiff: 1.8 },
    { tf: 'H1', weight: 6, minAdx: 17, minDiff: 1.8 },
    { tf: 'H4', weight: 4, minAdx: 17, minDiff: 1.8 },
  ];

  const byTf = new Map(params.topDown.timeframes.map((t) => [t.tf, t]));
  const rawSteps = bottomUpOrder.map((cfg, idx) => {
    const snap = byTf.get(cfg.tf);
    const adx = snap?.adx ?? 18;
    const adxSlope = snap?.adxSlope ?? 0;
    const plusDi = snap?.plusDi ?? 20;
    const minusDi = snap?.minusDi ?? 20;
    const diDiff = snap?.diDiff ?? Math.abs(plusDi - minusDi);
    const dmsBias: DmsBias = snap?.dmsBias ?? (diDiff < 1.4 ? 'CHOPPY' : plusDi > minusDi ? 'BULLISH' : 'BEARISH');
    // Saat Wilder ADX(14) berbalik arah (DI crossover), ADX wajar melandai tipis (-0.1 s/d -0.35) sebelum naik lagi;
    // beri toleransi slope -0.35 atau DI_Diff kuat (+2.0 di atas minimum) agar ignisi reversal tidak gagal palsu.
    const ignitionPassed =
      adx >= cfg.minAdx &&
      diDiff >= cfg.minDiff &&
      (adxSlope >= -0.35 || adx >= cfg.minAdx + 4 || diDiff >= cfg.minDiff + 2.0);
    return {
      tf: cfg.tf,
      orderIndex: idx + 1,
      adx: Number(adx.toFixed(1)),
      adxSlope: Number(adxSlope.toFixed(2)),
      plusDi: Number(plusDi.toFixed(1)),
      minusDi: Number(minusDi.toFixed(1)),
      diDiff: Number(diDiff.toFixed(1)),
      dmsBias,
      weight: cfg.weight,
      ignitionPassed,
    };
  });

  const topDownBiasBeforeOverride: EffectiveDirectionalBias =
    params.effectiveBias ?? params.topDown.effectiveBias ?? 'HOLD';
  const macroReferenceBias: DmsBias =
    topDownBiasBeforeOverride === 'BULLISH' || topDownBiasBeforeOverride === 'BEARISH'
      ? topDownBiasBeforeOverride
      : 'CHOPPY';

  // Logika Murni Down-Top M1->H4 Meja 4 FLIP (tanpa kunci wajib lawan tren aktif):
  // Meja 4 membaca arah dominan Down-Top M1–M15 + CHoCH/MSS/Liquidity Sweep/Exhaustion secara langsung,
  // lalu melapor ke Meja 7 (AI Indikator) untuk validasi resmi & otorisasi eksekusi ke Meja 1 OCO.
  let bullWeight = 0;
  let bearWeight = 0;
  for (const s of rawSteps) {
    if (s.dmsBias === 'BULLISH') bullWeight += s.weight;
    else if (s.dmsBias === 'BEARISH') bearWeight += s.weight;
  }
  const counterTargetBias: DmsBias = params.forcedTargetBias
    ? params.forcedTargetBias
    : bullWeight >= 35 && bullWeight > bearWeight
      ? 'BULLISH'
      : bearWeight >= 35 && bearWeight > bullWeight
        ? 'BEARISH'
        : 'CHOPPY';

  // Hitung kontribusi skor untuk TF yang selaras dengan arah dominan Down-Top M1->H4
  let rawDownTopScore = 0;
  const steps: DownTopFlipStep[] = rawSteps.map((s) => {
    let earned = 0;
    if (counterTargetBias !== 'CHOPPY' && s.dmsBias === counterTargetBias) {
      if (s.ignitionPassed) {
        earned = s.weight;
      } else if (s.diDiff >= 1.4 || s.adxSlope > 0) {
        earned = Math.round(s.weight * 0.65);
      } else {
        earned = Math.round(s.weight * 0.35);
      }
    }
    rawDownTopScore += earned;
    return {
      ...s,
      earnedScore: earned,
    };
  });

  const m1Step = steps[0];
  const m5Step = steps[1];
  const lowerTfs = steps.slice(0, 3); // M1, M5, M15
  const alignedLowerTfCount =
    counterTargetBias === 'CHOPPY' ? 0 : lowerTfs.filter((s) => s.dmsBias === counterTargetBias).length;

  // Tampilkan bias Down-Top secara live begitu minimal 1 TF bawah (M1/M5/M15) selaras target arah
  const downTopBias: DmsBias =
    counterTargetBias === 'CHOPPY'
      ? 'CHOPPY'
      : alignedLowerTfCount >= 1
        ? counterTargetBias
        : 'CHOPPY';

  // Jika belum ada 1 pun TF bawah (M1/M5/M15) yang mengonfirmasi arah target, jangan biarkan TF atas menyumbang skor palsu
  let downTopScore = alignedLowerTfCount >= 1 ? Math.min(100, Math.round(rawDownTopScore)) : 0;

  // 1) Structural CHoCH / BOS MSS (M1, M5, M15) searah Down-Top M1->M15
  const ms = params.marketStructure.timeframes;
  const chochTfs: StructureTimeframeKey[] = [];
  if (counterTargetBias === 'BULLISH') {
    if (ms.M1.trendStructure === 'CHOCH_BULL' || ms.M1.trendStructure === 'BOS_BULL') chochTfs.push('M1');
    if (ms.M5.trendStructure === 'CHOCH_BULL' || ms.M5.trendStructure === 'BOS_BULL') chochTfs.push('M5');
    if (ms.M15.trendStructure === 'CHOCH_BULL' || ms.M15.trendStructure === 'BOS_BULL') chochTfs.push('M15');
  } else if (counterTargetBias === 'BEARISH') {
    if (ms.M1.trendStructure === 'CHOCH_BEAR' || ms.M1.trendStructure === 'BOS_BEAR') chochTfs.push('M1');
    if (ms.M5.trendStructure === 'CHOCH_BEAR' || ms.M5.trendStructure === 'BOS_BEAR') chochTfs.push('M5');
    if (ms.M15.trendStructure === 'CHOCH_BEAR' || ms.M15.trendStructure === 'BOS_BEAR') chochTfs.push('M15');
  }
  const hasChochMss = chochTfs.length > 0;

  // 2) Liquidity Sweep searah Down-Top M1->M15
  const sweepMatchesDir =
    (counterTargetBias === 'BULLISH' && params.liquiditySweep.sweepType === 'BULLISH_SSL_SWEEP') ||
    (counterTargetBias === 'BEARISH' && params.liquiditySweep.sweepType === 'BEARISH_BSL_SWEEP');
  const hasMatchingSweep =
    sweepMatchesDir &&
    (params.liquiditySweep.adxDmsConfirmed ||
      (params.liquiditySweep.confidenceScore >= 55 && m1Step?.dmsBias === counterTargetBias));

  // 3) Exhaustion Pullback / Reversal (ADX Peak + DI Compression/Crossover / Protected HL-LH Breach) searah Down-Top
  const pb = params.pullbackReversal;
  const pbDirMatches =
    counterTargetBias !== 'CHOPPY' &&
    pb.reversalDirection === counterTargetBias;
  const hasExhaustionPullback = Boolean(
    pbDirMatches &&
      alignedLowerTfCount >= 1 &&
      pb.exhaustionScore >= 52 &&
      (pb.diCrossoverActive ||
        pb.protectedLevelBreached ||
        pb.phase === 'REVERSAL_CONFIRMED' ||
        (pb.adxPeakDetected && pb.diCompressionActive))
  );

  const activeTriggerCount = [hasChochMss, hasMatchingSweep, hasExhaustionPullback].filter(Boolean).length;
  const structureTrigger: DownTopFlipSnapshot['structureTrigger'] =
    activeTriggerCount >= 2
      ? 'BOTH'
      : hasChochMss
        ? 'CHOCH_MSS'
        : hasMatchingSweep
          ? 'LIQUIDITY_SWEEP'
          : hasExhaustionPullback
            ? 'EXHAUSTION_PULLBACK'
            : 'NONE';

  const targetDirLabel =
    counterTargetBias === 'BULLISH' ? 'BULLISH' : counterTargetBias === 'BEARISH' ? 'BEARISH' : 'CHOPPY';
  const evidenceParts: string[] = [];
  if (hasChochMss) evidenceParts.push(`CHoCH/MSS ${targetDirLabel} terkonfirmasi di ${chochTfs.join('+')}`);
  if (hasMatchingSweep) evidenceParts.push(params.liquiditySweep.summaryLabel);
  if (hasExhaustionPullback) {
    const pbTags = [
      pb.protectedLevelBreached ? 'HL/LH Jebol' : '',
      pb.diCrossoverActive ? 'DI Crossover' : '',
      pb.adxPeakDetected ? 'ADX Peak' : '',
      pb.diCompressionActive ? 'DI Kompresi' : '',
    ].filter(Boolean);
    evidenceParts.push(
      `Exhaustion Pullback ${targetDirLabel} (${pb.exhaustionScore}/100${pbTags.length > 0 ? ` · ${pbTags.join('+')}` : ''})`
    );
  }
  const structureTriggerDetail =
    evidenceParts.length > 0
      ? evidenceParts.join(' + ')
      : `Belum ada CHoCH/MSS ${targetDirLabel}, Liquidity Sweep ${counterTargetBias === 'BULLISH' ? 'SSL' : counterTargetBias === 'BEARISH' ? 'BSL' : 'ADX/DMS'}, atau Exhaustion Pullback ADX/DMS`;

  // Active M1->M5 Micro Ignition Propagation Guard: pastikan M1 atau M5 benar-benar berakselerasi ke arah counterTargetBias
  const m1Expanding = Boolean(
    m1Step &&
      m1Step.dmsBias === counterTargetBias &&
      (m1Step.adxSlope >= -0.15 || (m1Step.adx >= 18 && m1Step.diDiff >= 2.5) || m1Step.diDiff >= 4.0)
  );
  const m5Expanding = Boolean(
    m5Step &&
      m5Step.dmsBias === counterTargetBias &&
      (m5Step.adxSlope >= -0.15 || (m5Step.adx >= 18 && m5Step.diDiff >= 2.5) || m5Step.diDiff >= 4.0)
  );
  const microIgnitionActive = m1Expanding || m5Expanding;

  // Opposing HTF Fresh Zone Wall Guard: raise required score (+2) if countering directly into a FRESH H1/M15 zone < 1.2*ATR without multi-pillar confluence
  const atrM15 = Math.max(0.6, params.atrM15 ?? 2.2);
  const opposingWallZone =
    counterTargetBias === 'BULLISH'
      ? params.marketStructure.nearestSupplyZone
      : counterTargetBias === 'BEARISH'
        ? params.marketStructure.nearestDemandZone
        : null;
  const opposingWallHit = Boolean(
    opposingWallZone &&
      opposingWallZone.status === 'FRESH' &&
      (opposingWallZone.timeframe === 'H1' || opposingWallZone.timeframe === 'M15') &&
      opposingWallZone.distanceUsd < atrM15 * 1.2 &&
      structureTrigger !== 'BOTH'
  );
  const opposingWallPenalty = opposingWallHit ? 2 : 0;

  const m1Ignited =
    counterTargetBias !== 'CHOPPY' &&
    m1Step?.dmsBias === counterTargetBias &&
    (m1Step.adx >= 14 || m1Step.diDiff >= 2.5);

  const m5CompressingOrTurning = Boolean(
    m5Step && (m5Step.dmsBias === counterTargetBias || m5Step.diDiff <= 3.0 || m5Step.adxSlope < 0)
  );
  const deepPullbackEvidence = Boolean(
    hasExhaustionPullback &&
      pb.exhaustionScore >= 58 &&
      (pb.diCrossoverActive || pb.protectedLevelBreached || hasMatchingSweep || hasChochMss) &&
      m5CompressingOrTurning
  );

  // Structure & Exhaustion Confluence Bonus (hanya saat minimal 1 TF bawah sudah berbalik ke arah counterTargetBias)
  const structureConfluenceBonus =
    alignedLowerTfCount >= 1
      ? structureTrigger === 'BOTH'
        ? 16
        : structureTrigger === 'EXHAUSTION_PULLBACK'
          ? pb.exhaustionScore >= 62
            ? 14
            : 12
          : structureTrigger !== 'NONE'
            ? 10
            : 0
      : 0;
  // Deep Pullback credit saat M1 sudah ignisi + M5 mulai kompresi + Exhaustion Pullback kuat (>=58) terkonfirmasi
  const deepPullbackCredit =
    alignedLowerTfCount === 1 && m1Ignited && microIgnitionActive && deepPullbackEvidence ? 16 : 0;
  downTopScore = Math.min(100, Math.round(downTopScore + structureConfluenceBonus + deepPullbackCredit));

  // Keep minRequiredScore strictly in [55..62] (patuh firestore.rules >= 55 && <= 90, max 64 dengan penalti zona FRESH)
  const baseMinReq = Math.max(55, Math.min(62, Math.round(params.minRequiredScore || 56)));
  const minReq = Math.min(64, baseMinReq + opposingWallPenalty);

  // Dua jalur kelayakan terukur: Reversal Penuh (>=2 TF bawah berbalik) ATAU Pullback Dalam Terkonfirmasi
  const fullReversalQualified =
    downTopBias !== 'CHOPPY' &&
    downTopScore >= minReq &&
    alignedLowerTfCount >= 2 &&
    m1Ignited &&
    microIgnitionActive &&
    structureTrigger !== 'NONE';
  const deepPullbackQualified =
    !fullReversalQualified &&
    downTopBias !== 'CHOPPY' &&
    downTopScore >= minReq &&
    alignedLowerTfCount >= 1 &&
    m1Ignited &&
    microIgnitionActive &&
    deepPullbackEvidence;
  const rawFlipQualified = fullReversalQualified || deepPullbackQualified;
  const proposedDownTopBias: EffectiveDirectionalBias =
    downTopBias === 'BULLISH' ? 'BULLISH' : downTopBias === 'BEARISH' ? 'BEARISH' : 'HOLD';
  // ATURAN WAJIB: FLIP Tim OCO DILARANG MELAWAN BIAS AKTIF TIM OCO (Blokir total jika lawan Bias atau Bias masih HOLD)
  const flipOpposesActiveBias =
    rawFlipQualified &&
    (topDownBiasBeforeOverride === 'HOLD' || proposedDownTopBias !== topDownBiasBeforeOverride);
  const flipReady = rawFlipQualified && !flipOpposesActiveBias;
  const flipQualificationPath: 'FULL_REVERSAL' | 'DEEP_PULLBACK' | 'NONE' = !flipReady
    ? 'NONE'
    : fullReversalQualified
      ? 'FULL_REVERSAL'
      : deepPullbackQualified
        ? 'DEEP_PULLBACK'
        : 'NONE';

  const flipAllowedDirection: 'BUY_ONLY' | 'SELL_ONLY' | 'NONE' = flipReady
    ? downTopBias === 'BULLISH'
      ? 'BUY_ONLY'
      : 'SELL_ONLY'
    : 'NONE';

  const targetBias: EffectiveDirectionalBias = flipReady
    ? downTopBias === 'BULLISH'
      ? 'BULLISH'
      : 'BEARISH'
    : 'HOLD';
  const targetDirection: 'BUY' | 'SELL' | 'NONE' = flipReady
    ? downTopBias === 'BULLISH'
      ? 'BUY'
      : 'SELL'
    : 'NONE';
  // Override berlawanan Bias aktif Tim OCO diblokir total
  const overridesTopDown6Tf = false;
  const bracketLabel =
    targetBias === 'BULLISH'
      ? 'BUY LIMIT + BUY STOP'
      : targetBias === 'BEARISH'
        ? 'SELL LIMIT + SELL STOP'
        : counterTargetBias === 'BULLISH'
          ? 'BUY LIMIT + BUY STOP'
          : counterTargetBias === 'BEARISH'
            ? 'SELL LIMIT + SELL STOP'
            : 'NONE';
  const counterPrefix = `Down-Top ${targetDirLabel}`;
  const pathLabel =
    flipQualificationPath === 'DEEP_PULLBACK' ? 'PULLBACK DALAM' : 'DOWN-TOP M1–M15';

  const summaryLabel = flipOpposesActiveBias
    ? `BLOKIR FLIP LAWAN BIAS · ${proposedDownTopBias} ≠ BIAS AKTIF ${topDownBiasBeforeOverride}`
    : flipReady
      ? `DOWN-TOP FLIP ${downTopBias === 'BULLISH' ? 'BUY' : 'SELL'} SEARAH BIAS (${downTopScore}/${minReq} · ${structureTrigger})`
      : `DOWN-TOP M1→H4 STANDBY (${downTopScore}/${minReq} · Bias ${downTopBias} · Trigger ${structureTrigger})`;

  const reason = flipOpposesActiveBias
    ? `[BLOKIR FLIP LAWAN BIAS] Sinyal Down-Top ${proposedDownTopBias} (${downTopScore}/${minReq}) DIBLOKIR TOTAL karena berlawanan dengan Bias aktif Tim OCO (${topDownBiasBeforeOverride}). FLIP Tim OCO hanya diizinkan searah Bias aktif.`
    : flipReady
      ? `Skor Down-Top M1–M15 (${downTopScore}/${minReq}) searah Bias aktif Tim OCO (${targetBias} · ${structureTriggerDetail}) → Lapor ke Meja 7 (AI Indikator) untuk otorisasi ${bracketLabel}`
      : counterTargetBias === 'CHOPPY'
        ? 'Down-Top M1→M15 masih CHOPPY — tunggu arah impuls & struktur jelas searah Bias Tim OCO'
        : alignedLowerTfCount === 0
          ? `${counterPrefix}: belum ada ignisi ${counterTargetBias} di M1/M5/M15 — standby memantau ${bracketLabel}`
          : !m1Ignited
            ? `${counterPrefix}: M1 (${m1Step?.dmsBias ?? 'CHOPPY'} ADX ${m1Step?.adx.toFixed(1) ?? '0'}) belum konfirmasi ignisi ${counterTargetBias} — tunggu konfirmasi M1`
            : !microIgnitionActive
              ? `${counterPrefix}: momentum mikro M1→M5 melandai (slope <= -0.15) — tunggu akselerasi mikro aktif`
              : structureTrigger === 'NONE'
                ? `${counterPrefix}: Down-Top M1–M15 sudah ${alignedLowerTfCount}/3 (${downTopScore}/${minReq}), menunggu CHoCH/MSS ${counterTargetBias}, Liquidity Sweep ${counterTargetBias === 'BULLISH' ? 'SSL' : 'BSL'}, atau Exhaustion Pullback ADX/DMS`
                : alignedLowerTfCount < 2 && !deepPullbackEvidence
                  ? `${counterPrefix}: baru ${alignedLowerTfCount}/3 TF bawah searah — butuh ≥2/3 TF M1–M15 atau Exhaustion Pullback ≥58 + konfirmasi struktur`
                  : `${counterPrefix}: skor Down-Top ${downTopScore}/100 belum mencapai ambang ${minReq}${opposingWallPenalty > 0 ? ` (penalti zona ${opposingWallZone?.kind} FRESH +${opposingWallPenalty})` : ''}`;

  const proactiveMode: 'REVERSAL' | 'PULLBACK' | 'STANDBY' = !flipReady
    ? 'STANDBY'
    : flipQualificationPath === 'DEEP_PULLBACK' ||
        (structureTrigger === 'EXHAUSTION_PULLBACK' && !hasChochMss && !hasMatchingSweep)
      ? 'PULLBACK'
      : 'REVERSAL';

  const vetoAssessment = evaluateFlipDangerVeto({
    proposedDirection: targetDirection,
    downTopScore,
    minRequiredScore: minReq,
    topDown: params.topDown,
    pullbackReversal: params.pullbackReversal,
    synergy: params.atrVolatilitySynergy,
    sessionClock: params.sessionClock,
    opposingWallPenalty,
  });

  const isFlipVetoedPreview = Boolean(flipReady && vetoAssessment.isVetoed);

  const finalSummaryLabel = isFlipVetoedPreview
    ? `VETO AI INDIKATOR · FLIP ${targetDirection} DITOLAK (${vetoAssessment.dangerScore}/${vetoAssessment.vetoThreshold})`
    : summaryLabel;

  const finalReason = isFlipVetoedPreview
    ? `[VETO AI INDIKATOR · BLOKIR OCO] Saran FLIP ${targetBias} (${downTopScore}/${minReq}) DITOLAK demi keamanan entry: ${vetoAssessment.reasons.join(' · ')}.`
    : reason;

  const proactiveScout: ProactiveFlipScoutSnapshot = {
    proactiveMode,
    proactiveTriggered: flipReady,
    targetDirection,
    targetBias,
    topDownBiasBeforeOverride,
    overridesTopDown6Tf,
    auditorVerdict: flipOpposesActiveBias
      ? 'REJECTED_DANGEROUS_FLIP'
      : !flipReady
        ? 'STANDBY'
        : isFlipVetoedPreview
          ? 'REJECTED_DANGEROUS_FLIP'
          : 'APPROVED_COMMAND_OCO',
    auditorReason: !flipReady
      ? finalReason
      : isFlipVetoedPreview
        ? finalReason
        : `Analisa FLIP ${targetBias} searah Bias aktif Tim OCO (${pathLabel} · ${downTopScore}/${minReq}) lolos audit 3-pilar (${vetoAssessment.dangerScore}/${vetoAssessment.vetoThreshold}) → Lapor AI Indikator untuk otorisasi Meja 1 pasang ${bracketLabel}`,
    triggerEvidence: structureTriggerDetail,
    vetoAssessment,
  };

  return {
    steps,
    downTopScore,
    minRequiredScore: minReq,
    downTopBias,
    macroReferenceBias,
    counterTargetBias,
    flipQualificationPath,
    alignedLowerTfCount,
    microIgnitionActive,
    opposingWallPenalty,
    structureTrigger,
    structureTriggerDetail,
    flipAllowedDirection,
    flipReady,
    summaryLabel: finalSummaryLabel,
    reason: finalReason,
    proactiveScout,
  };
}

/**
 * Unified 6-Pillar Pure ADX(14)/DMS + Market Structure + DST Session Tactical Brief
 * Strictly derived from existing indicators (ZERO foreign indicators).
 */
function computeAiIndicatorSharpBrief(params: {
  effectiveBias: EffectiveDirectionalBias;
  biasAlignmentStatus: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  entryAllowed: boolean;
  topDown: TopDownMomentumSummary;
  marketStructure: MarketStructureSnapshot;
  pullbackReversal: PullbackReversalSnapshot;
  liquiditySweep: LiquiditySweepSnapshot;
  downTopFlip: DownTopFlipSnapshot;
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  sessionBiasFilter?: AiSessionBiasFilterSnapshot;
  precision: StructuralPrecisionSnapshot;
  activeSession: TradingSessionKey;
}): AiIndicatorSharpBrief {
  const {
    effectiveBias,
    biasAlignmentStatus,
    entryAllowed,
    topDown,
    marketStructure,
    pullbackReversal: pb,
    liquiditySweep: sw,
    downTopFlip: dt,
    atrVolatilitySynergy: atrSyn,
    sessionBiasFilter: sbf,
    precision,
    activeSession,
  } = params;

  const topDownScore = Math.max(0, Math.min(100, Math.round(topDown.totalScore)));
  let structureScore =
    marketStructure.confluenceStatus === 'STRONG_CONFLUENCE'
      ? 92
      : marketStructure.confluenceStatus === 'PARTIAL_CONFLUENCE'
        ? 72
        : marketStructure.confluenceStatus === 'COUNTER_ZONE_WARNING'
          ? 24
          : 52;
  if (pb.protectedLevelBreached) structureScore -= 26;
  if (marketStructure.opposingZoneBlocking) structureScore -= 14;
  structureScore = Math.max(0, Math.min(100, Math.round(structureScore)));

  const sessionMatch = Math.max(0, Math.min(100, Math.round(sbf?.structureMatchScore ?? 62)));
  const momentumHealth = Math.max(0, Math.min(100, Math.round(100 - pb.exhaustionScore)));

  let sweepAlignment = 65;
  if (sw.sweepType !== 'NONE') {
    if (sw.opposesEffectiveBias) {
      sweepAlignment = sw.adxDmsConfirmed
        ? Math.max(6, Math.round(34 - sw.confidenceScore * 0.28))
        : 38;
    } else {
      sweepAlignment = sw.adxDmsConfirmed
        ? Math.min(100, Math.round(76 + sw.confidenceScore * 0.24))
        : 74;
    }
  }

  const flipReadiness = dt.flipReady
    ? Math.min(100, dt.downTopScore + (dt.structureTrigger === 'BOTH' ? 12 : 6))
    : Math.min(82, Math.round(dt.downTopScore * 0.85));

  const pillarScores: AiIndicatorPillarScores = {
    topDown: topDownScore,
    structure: structureScore,
    sessionMatch,
    momentumHealth,
    sweepAlignment,
    flipReadiness,
  };

  const convictionScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        topDownScore * 0.32 +
          structureScore * 0.22 +
          sessionMatch * 0.14 +
          momentumHealth * 0.18 +
          sweepAlignment * 0.14
      )
    )
  );

  const flipVetoedNow = dt.proactiveScout?.auditorVerdict === 'REJECTED_DANGEROUS_FLIP';
  const scoutOverrideActive = Boolean(
    !flipVetoedNow &&
      dt.flipReady &&
      dt.proactiveScout?.proactiveTriggered &&
      (dt.proactiveScout.auditorVerdict === 'APPROVED_OVERRIDE_OCO' ||
        dt.proactiveScout.auditorVerdict === 'APPROVED_COMMAND_OCO') &&
      dt.proactiveScout.overridesTopDown6Tf
  );

  let tacticalPosture: AiIndicatorTacticalPosture = 'PRECISION_ENTRY';
  if (atrSyn?.blocksNewEntry) {
    tacticalPosture = 'DEFENSIVE_HOLD';
  } else if (scoutOverrideActive) {
    tacticalPosture = 'FLIP_STANDBY';
  } else if (
    pb.takeProfitAction === 'REVERSAL_ALERT' ||
    pb.takeProfitAction === 'PARTIAL_50_AND_TIGHTEN' ||
    (sw.adxDmsConfirmed && sw.opposesEffectiveBias && sw.confidenceScore >= 60)
  ) {
    tacticalPosture = 'PROTECT_PROFIT';
  } else if (
    !flipVetoedNow &&
    dt.flipReady &&
    (pb.phase === 'REVERSAL_CONFIRMED' || (effectiveBias !== 'HOLD' && dt.downTopBias !== effectiveBias))
  ) {
    tacticalPosture = 'FLIP_STANDBY';
  } else if (effectiveBias === 'HOLD' || biasAlignmentStatus === 'CONFLICT' || !entryAllowed) {
    tacticalPosture = 'DEFENSIVE_HOLD';
  } else if (
    convictionScore >= 80 &&
    topDown.alignedCount >= 5 &&
    pb.exhaustionScore < 42 &&
    !sw.opposesEffectiveBias &&
    !marketStructure.opposingZoneBlocking
  ) {
    tacticalPosture = 'ATTACK_A_PLUS';
  }

  const postureLabelMap: Record<AiIndicatorTacticalPosture, string> = {
    ATTACK_A_PLUS: `SERANG PRESISI A+ (${effectiveBias}) · 6 PILAR + ATR ${atrSyn?.activeProfileKey ?? activeSession} SELARAS`,
    PRECISION_ENTRY: `ENTRY PRESISI OCO (${effectiveBias}) · JANGKAR ${precision.limitAnchorSource}${atrSyn ? ` · OCO ${atrSyn.appliedOcoMult.toFixed(2)}x` : ''}`,
    PROTECT_PROFIT: `PROTEKSI PROFIT & ANTI-TRAP · PARTIAL TP 50% + TIGHT TRAIL`,
    FLIP_STANDBY: scoutOverrideActive
      ? `OVERRIDE 6-TF -> FLIP ${dt.downTopBias} (${dt.proactiveScout?.proactiveMode ?? 'REVERSAL'}) · OCO ${dt.downTopBias === 'BULLISH' ? 'BUY' : 'SELL'}`
      : `SIAGA BALIK ARAH DOWN-TOP FLIP (${dt.downTopBias})`,
    DEFENSIVE_HOLD: atrSyn?.blocksNewEntry
      ? `TAHAN DEFENSIF (${atrSyn.synergyLabel}) · ATR M15 $${atrSyn.atrM15.toFixed(2)}`
      : `TAHAN DEFENSIF · TUNGGU KONFLUENSI ADX/DMS + ATR SESI`,
  };

  // Exact structural invalidation price (Protected HL/LH or FRESH Zone border)
  const m15S = marketStructure.timeframes.M15;
  const m5S = marketStructure.timeframes.M5;
  const h1S = marketStructure.timeframes.H1;
  let invalidationPrice: number | null = null;
  let invalidationLabel = 'Belum ada pivot Protected HL/LH terkonfirmasi';
  if (effectiveBias === 'BULLISH') {
    if (m15S.protectedLevelLabel === 'HL' && m15S.protectedLevelPrice) {
      invalidationPrice = m15S.protectedLevelPrice;
      invalidationLabel = `Protected HL M15 @ $${m15S.protectedLevelPrice.toFixed(2)}`;
    } else if (m5S.protectedLevelLabel === 'HL' && m5S.protectedLevelPrice) {
      invalidationPrice = m5S.protectedLevelPrice;
      invalidationLabel = `Protected HL M5 @ $${m5S.protectedLevelPrice.toFixed(2)}`;
    } else if (h1S.protectedLevelLabel === 'HL' && h1S.protectedLevelPrice) {
      invalidationPrice = h1S.protectedLevelPrice;
      invalidationLabel = `Protected HL H1 @ $${h1S.protectedLevelPrice.toFixed(2)}`;
    } else if (marketStructure.nearestDemandZone) {
      invalidationPrice = marketStructure.nearestDemandZone.zoneLow;
      invalidationLabel = `Batas Bawah ${marketStructure.nearestDemandZone.kind} ${marketStructure.nearestDemandZone.timeframe} @ $${marketStructure.nearestDemandZone.zoneLow.toFixed(2)}`;
    }
  } else if (effectiveBias === 'BEARISH') {
    if (m15S.protectedLevelLabel === 'LH' && m15S.protectedLevelPrice) {
      invalidationPrice = m15S.protectedLevelPrice;
      invalidationLabel = `Protected LH M15 @ $${m15S.protectedLevelPrice.toFixed(2)}`;
    } else if (m5S.protectedLevelLabel === 'LH' && m5S.protectedLevelPrice) {
      invalidationPrice = m5S.protectedLevelPrice;
      invalidationLabel = `Protected LH M5 @ $${m5S.protectedLevelPrice.toFixed(2)}`;
    } else if (h1S.protectedLevelLabel === 'LH' && h1S.protectedLevelPrice) {
      invalidationPrice = h1S.protectedLevelPrice;
      invalidationLabel = `Protected LH H1 @ $${h1S.protectedLevelPrice.toFixed(2)}`;
    } else if (marketStructure.nearestSupplyZone) {
      invalidationPrice = marketStructure.nearestSupplyZone.zoneHigh;
      invalidationLabel = `Batas Atas ${marketStructure.nearestSupplyZone.kind} ${marketStructure.nearestSupplyZone.timeframe} @ $${marketStructure.nearestSupplyZone.zoneHigh.toFixed(2)}`;
    }
  }

  const primaryEdge =
    scoutOverrideActive
      ? `OVERRIDE 6-TF (${effectiveBias} -> FLIP ${dt.downTopBias}): Down-Top M1→H4 (${dt.downTopScore}/${dt.minRequiredScore}) + ${dt.structureTrigger} disetujui AI Auditor untuk OCO ${dt.downTopBias === 'BULLISH' ? 'BUY LIMIT+STOP' : 'SELL LIMIT+STOP'}.`
      : sw.adxDmsConfirmed && !sw.opposesEffectiveBias && sw.sweepType !== 'NONE'
      ? `Konfluensi Sweep searah ${sw.sweepType} (${sw.sweepTimeframe}) + Top-Down ${topDownScore}/100 (${topDown.alignedCount}/6 TF).`
      : pb.healthyReloadProtected
        ? `Reload sehat ke zona FRESH searah dengan Makro H4/H1 menguat & Protected HL/LH utuh.`
        : marketStructure.confluenceStatus === 'STRONG_CONFLUENCE'
          ? `Konfluensi penuh ADX/DMS ${topDown.alignedCount}/6 TF (${topDownScore}/100) + struktur ${marketStructure.structureBias} pada sesi ${activeSession}.`
          : dt.flipReady
            ? `Pemicu Down-Top M1→H4 (${dt.downTopScore}/100) + ${dt.structureTrigger} siap untuk rotasi Meja 4.`
            : `Skor Top-Down ${topDownScore}/100 (${topDown.momentumPhase}) · Match sesi ${activeSession} ${sessionMatch}%.`;

  const primaryRisk = atrSyn?.blocksNewEntry
    ? atrSyn.blockReason
    : flipVetoedNow && dt.proactiveScout?.vetoAssessment
      ? `VETO FLIP AKTIF: ${dt.proactiveScout.vetoAssessment.shortHeadline} (${dt.proactiveScout.vetoAssessment.dangerScore}/${dt.proactiveScout.vetoAssessment.vetoThreshold}).`
      : pb.protectedLevelBreached
        ? `Protected HL/LH jebol (${invalidationLabel}) — struktur arah ${effectiveBias} terancam patah.`
        : sw.adxDmsConfirmed && sw.opposesEffectiveBias
          ? `Jebakan ${sw.sweepType} (${sw.sweepTimeframe}) @ $${sw.sweptLevelPrice?.toFixed(2) ?? '-'} berlawanan dengan bias ${effectiveBias}.`
          : pb.exhaustionScore >= 52
            ? `Kelelahan tren ADX/DMS tinggi (${pb.exhaustionScore}/100 · ΔDIF M15 ${(pb.diDiffVelocityM15 ?? 0) >= 0 ? '+' : ''}${(pb.diDiffVelocityM15 ?? 0).toFixed(1)}).`
            : marketStructure.opposingZoneBlocking
              ? `Tembok zona lawan terlalu dekat (${marketStructure.opposingZoneLabel || 'Zona HTF FRESH'}).`
              : !topDown.macroGatePassed
                ? `Gerbang Makro H4/H1 (${topDown.macroScore}/40) belum penuh lolos ambang sesi ${activeSession}.`
                : `Pantau batas invalidasi ${invalidationLabel} & konfluensi ATR/ADX sesi ${activeSession}.`;

  const scoutBracketPair =
    dt.downTopBias === 'BULLISH' ? 'BUY LIMIT + BUY STOP' : dt.downTopBias === 'BEARISH' ? 'SELL LIMIT + SELL STOP' : 'OCO';

  const deskOrders: DeskDirectivesMap = {
    meja1: atrSyn?.blocksNewEntry
      ? `BLOKIR OCO (${atrSyn.synergyLabel}): ${atrSyn.tacticalAdvice}`
      : scoutOverrideActive
        ? `OVERRIDE 6-TF (${effectiveBias}→${dt.downTopBias}): AI Indikator perintahkan pasang ${scoutBracketPair} saat flat (Down-Top ${dt.downTopScore}/${dt.minRequiredScore} · ${dt.structureTrigger}).`
        : tacticalPosture === 'PROTECT_PROFIT'
          ? `BLOKIR OCO ${effectiveBias}: ${pb.protectedLevelBreached ? 'Protected HL/LH jebol' : sw.opposesEffectiveBias ? sw.summaryLabel : pb.summaryLabel}.`
          : tacticalPosture === 'ATTACK_A_PLUS'
            ? `EKSEKUSI OCO ${effectiveBias} A+: Jangkar ${precision.limitAnchorSource}, OCO ${atrSyn?.appliedOcoMult.toFixed(2) ?? '1.00'}x · SL ${atrSyn?.appliedSlMult.toFixed(2) ?? '1.00'}x.`
            : entryAllowed
              ? `Pasang OCO ${effectiveBias} (${precision.limitAnchorSource}) · Skor 6-TF ${topDownScore} · ATR ${atrSyn?.activeProfileKey ?? activeSession} ${atrSyn?.appliedOcoMult.toFixed(2) ?? '1.00'}x.`
              : `Tahan OCO baru · tunggu konfluensi Top-Down & ATR sesi ${activeSession} lolos penuh.`,
    meja2:
      (pb.takeProfitAction === 'REVERSAL_ALERT' && (pb.reversalDirection === 'BEARISH' || pb.reversalDirection === 'NONE')) ||
      (pb.takeProfitAction === 'PARTIAL_50_AND_TIGHTEN' && effectiveBias === 'BULLISH') ||
      sw.sweepType === 'BEARISH_BSL_SWEEP'
        ? `SEGERA Partial TP 50% + Trail Super-Ketat pada BUY profit (${pb.takeProfitAction === 'REVERSAL_ALERT' ? 'ALERTA REVERSAL BEARISH' : sw.sweepType === 'BEARISH_BSL_SWEEP' ? 'BSL Sweep' : 'Kelelahan ADX'}).`
        : pb.healthyReloadProtected && effectiveBias === 'BULLISH'
          ? `Tahan runner BUY (Reload Sehat zona FRESH, Protected HL utuh).`
          : `Jaga BUY dengan Gerbang Sabar BE/Trail · invalidasi ${invalidationLabel}.`,
    meja3:
      (pb.takeProfitAction === 'REVERSAL_ALERT' && (pb.reversalDirection === 'BULLISH' || pb.reversalDirection === 'NONE')) ||
      (pb.takeProfitAction === 'PARTIAL_50_AND_TIGHTEN' && effectiveBias === 'BEARISH') ||
      sw.sweepType === 'BULLISH_SSL_SWEEP'
        ? `SEGERA Partial TP 50% + Trail Super-Ketat pada SELL profit (${pb.takeProfitAction === 'REVERSAL_ALERT' ? 'ALERTA REVERSAL BULLISH' : sw.sweepType === 'BULLISH_SSL_SWEEP' ? 'SSL Sweep' : 'Kelelahan ADX'}).`
        : pb.healthyReloadProtected && effectiveBias === 'BEARISH'
          ? `Tahan runner SELL (Reload Sehat zona FRESH, Protected LH utuh).`
          : `Jaga SELL dengan Gerbang Sabar BE/Trail · invalidasi ${invalidationLabel}.`,
    meja4: flipVetoedNow
      ? `VETO AKTIF (DITOLAK MEJA 7): ${dt.proactiveScout?.vetoAssessment?.shortHeadline ?? 'Sinyal FLIP berbahaya'} · Estafet ke Meja 1 OCO diblokir.`
      : dt.flipReady
        ? `SIAP FLIP ${dt.downTopBias === 'BULLISH' ? 'BUY' : 'SELL'} Down-Top M1–M15 (${dt.downTopScore}/${dt.minRequiredScore}) via ${dt.structureTrigger} · Lapor Meja 7 AI Indikator.`
        : `Standby FLIP (${dt.downTopScore}/${dt.minRequiredScore}) — ${dt.microIgnitionActive === false ? 'tunggu ignisi M1→M5 menguat' : 'butuh CHoCH/BOS MSS, Sweep, atau Exhaustion Pullback'}.`,
    meja5:
      tacticalPosture === 'ATTACK_A_PLUS'
        ? `Izinkan Boost A+ (Risk Cap Fleksibel) berbasis Saldo Exness Live sesuai kualitas setup.`
        : `Kunci lot standar berbasis Saldo Exness Live · Veto Boost A+ saat postur ${tacticalPosture}.`,
    meja6:
      tacticalPosture === 'PROTECT_PROFIT' || pb.protectedLevelBreached
        ? `Aktifkan Pre-Fill Cancel ketat bila harga tembus ${invalidationLabel}; catat evaluasi rapat 30s bila SL BE/SL-.`
        : `Monitor masa kadaluarsa pending, sinkronisasi saldo Exness, & arsip jurnal otomatis.`,
  };

  return {
    convictionScore,
    tacticalPosture,
    postureLabel: postureLabelMap[tacticalPosture],
    pillarScores,
    diDiffVelocityM15: pb.diDiffVelocityM15 ?? 0,
    protectedLevelBreached: Boolean(pb.protectedLevelBreached),
    invalidationPrice,
    invalidationLabel,
    primaryEdge,
    primaryRisk,
    deskOrders,
  };
}

function buildDeskCommandComplianceMatrix(params: {
  indicators: Omit<StopOcoSignalSnapshot, 'expiresAt'>;
  teamParams: TeamDeskParameters;
  lotAudit: AdaptiveLotAuditSnapshot;
  liveExnessCapital: LiveExnessCapitalSnapshot;
  meetingSession: MeetingRoomSessionState | null;
  liveSpread: number;
  activeSession: TradingSessionKey;
  activePendingConfig?: ActivePendingOrderConfig | null;
  lastValidationResult?: AuditorPendingValidationResult | null;
  teamTelemetry?: TeamMistakeTelemetry | null;
}): DeskCommandComplianceMatrix {
  const {
    indicators,
    teamParams,
    lotAudit,
    liveExnessCapital,
    meetingSession,
    liveSpread,
    activeSession,
    activePendingConfig = null,
    lastValidationResult = null,
    teamTelemetry = null,
  } = params;
  const isMeeting = Boolean(meetingSession?.active);
  const pb = indicators.pullbackReversal;
  const sw = indicators.liquiditySweep;
  const dt = indicators.downTopFlip;
  const sb = indicators.sharpBrief;
  const newsSnap = getLiveMeja6NewsIntelSnapshot();
  const newsSteer = resolveActiveNewsOcoSteering();

  const driftReasons: string[] = [];

  const activeOverrideAuthorized = Boolean(
    activePendingConfig &&
      (activePendingConfig.authorizedBy === 'AI_INDICATOR' ||
        activePendingConfig.origin === 'PROACTIVE_SCOUT_OVERRIDE' ||
        activePendingConfig.origin === 'NEWS_AI_OVERRIDE')
  );
  const meja1ApprovedByScout = Boolean(
    teamParams.meja4Flip.flipEnabled &&
      dt.proactiveScout?.proactiveTriggered &&
      (dt.proactiveScout.auditorVerdict === 'APPROVED_OVERRIDE_OCO' ||
        dt.proactiveScout.auditorVerdict === 'APPROVED_COMMAND_OCO')
  );
  const meja1RuleDrift = Boolean(lastValidationResult && lastValidationResult.flipRulesAligned === false);
  if (meja1RuleDrift) {
    driftReasons.push('Meja 1 OCO belum sinkron dengan aturan AI Indikator terbaru');
  }

  const meja1BlockedByAi =
    !meja1ApprovedByScout &&
    !activeOverrideAuthorized &&
    (sw.opposesEffectiveBias ||
      pb.phase === 'REVERSAL_CONFIRMED' ||
      pb.takeProfitAction === 'REVERSAL_ALERT' ||
      Boolean(pb.protectedLevelBreached));
  const tpAlertActive =
    pb.takeProfitAction === 'PARTIAL_50_AND_TIGHTEN' || pb.takeProfitAction === 'REVERSAL_ALERT';

  // Audit risiko berulang sisi BUY (Meja 2) & SELL (Meja 3)
  const meja2LossStress = Boolean(
    teamTelemetry &&
      (teamTelemetry.meja2.lossCount >= 3 || teamTelemetry.meja2.cutLossMinusCount >= 2) &&
      teamParams.meja2Buy.cautionMode === 'NORMAL'
  );
  const meja3LossStress = Boolean(
    teamTelemetry &&
      (teamTelemetry.meja3.lossCount >= 3 || teamTelemetry.meja3.cutLossMinusCount >= 2) &&
      teamParams.meja3Sell.cautionMode === 'NORMAL'
  );

  // Audit batas FLIP beruntun Meja 4
  const meja4FlipCapReached =
    teamParams.meja4Flip.flipEnabled &&
    teamOpsCounters.consecutiveFlipCount >= teamParams.meja4Flip.maxConsecutiveFlips;
  if (meja4FlipCapReached && dt.flipReady) {
    driftReasons.push(
      `Meja 4 FLIP mencapai batas maxConsecutiveFlips (${teamOpsCounters.consecutiveFlipCount}/${teamParams.meja4Flip.maxConsecutiveFlips})`
    );
  }

  // Audit integritas Scale x3 & analisa pelaporan Meja 5 (Meja 5 murni analis; hak VETO hanya di AI Indikator)
  const meja5LotMultDrift = Math.abs(Number(teamParams.meja5Risk.lotRiskMultiplier) - 1.0) > 0.001;
  const meja5HybridCeiling =
    indicators.atrVolatilitySynergy?.meja5AtrGuard?.adaptiveCeilingUsd ??
    (teamParams.meja5Risk.volatilityGuardAtrMax > 0
      ? teamParams.meja5Risk.volatilityGuardAtrMax
      : 16.0);
  if (meja5LotMultDrift) {
    driftReasons.push(
      `Meja 5 lotRiskMultiplier menyimpang (${teamParams.meja5Risk.lotRiskMultiplier.toFixed(2)}x != 1.00x Base Scale x3)`
    );
  }

  // Audit parameter Meja 6 Cleaner & Intel Berita
  const meja6ExpiryValid =
    teamParams.meja6Cleaner.pendingExpiryMinutes >= 3 &&
    teamParams.meja6Cleaner.pendingExpiryMinutes <= 10;
  if (!meja6ExpiryValid) {
    driftReasons.push(`Meja 6 pendingExpiryMinutes di luar batas (${teamParams.meja6Cleaner.pendingExpiryMinutes}m)`);
  }

  const items: DeskComplianceItem[] = [
    {
      deskId: 'MEJA_1',
      deskLabel: 'Meja 1 · OCO Top-Down',
      activeCommand: isMeeting
        ? `Jeda OCO penuh selama Ruang Rapat 30s (${meetingSession?.remainingSec ?? 0}s tersisa)`
        : activeOverrideAuthorized
          ? `OTORISASI AI INDIKATOR AKTIF (${activePendingConfig?.origin ?? activePendingConfig?.orderMode}): Pertahankan ${activePendingConfig?.effectiveBias ?? activePendingConfig?.overrideBias ?? 'AUTO'} (anti-batal ADX berlawanan)`
          : meja1ApprovedByScout
            ? `OVERRIDE AI AUDITOR (${dt.proactiveScout?.proactiveMode ?? 'REVERSAL'}): Pasang ${dt.proactiveScout?.targetBias === 'BULLISH' ? 'BUY LIMIT + BUY STOP' : 'SELL LIMIT + SELL STOP'} sesuai Meja 4 FLIP`
            : sb?.deskOrders.meja1 || `Top-Down H4→M1 (${indicators.effectiveBias}) · Jangkar ${indicators.precision.limitAnchorSource} · Sesi ${activeSession}`,
      executionStatus: isMeeting
        ? 'PAUSED_MEETING'
        : meja1RuleDrift
          ? 'GUARDED'
          : activeOverrideAuthorized || meja1ApprovedByScout || (indicators.entryAllowed && !meja1BlockedByAi)
            ? 'ENFORCED'
            : 'GUARDED',
      evidence: isMeeting
        ? 'Terkunci rapat brainstorming 30s (nol order baru)'
        : meja1RuleDrift
          ? `DRIFT: Validator mendeteksi aturan pending tidak sinkron (${lastValidationResult?.recommendedAction ?? 'SYNC'})`
          : activeOverrideAuthorized
            ? `Lock Otorisasi ${activePendingConfig?.authorizedBy ?? 'AI_INDICATOR'} · ${Object.keys(activePendingConfig?.orders || {}).length} order aktif terjaga`
            : meja1ApprovedByScout
              ? `${dt.proactiveScout?.auditorVerdict} · ${dt.proactiveScout?.auditorReason}`
              : pb.protectedLevelBreached
                ? `Anti-Trap aktif: Protected HL/LH jebol (${sb?.invalidationLabel ?? '-'})`
                : sw.opposesEffectiveBias
                  ? `Anti-Trap aktif: ${sw.summaryLabel}`
                  : `Konviksi 6-Pilar ${sb?.convictionScore ?? indicators.topDown.totalScore}/100 · ${indicators.ocoBracketPairLabel}`,
    },
    {
      deskId: 'MEJA_2',
      deskLabel: 'Meja 2 · BUY Trail & TP',
      activeCommand:
        tpAlertActive || sw.sweepType === 'BEARISH_BSL_SWEEP'
          ? `Auto Partial TP 50% + ${pb.takeProfitAction === 'REVERSAL_ALERT' ? 'Super-Tight' : 'Tight'} Trailing SL+ aktif saat BUY profit`
          : sb?.deskOrders.meja2 || `Sabar BE/Trail (${teamParams.meja2Buy.beTrailAuthorityMode}) · Step $${teamParams.meja2Buy.stepTrailUsd.toFixed(2)}`,
      executionStatus:
        teamParams.meja2Buy.cautionMode === 'PAUSE_SIDE' || meja2LossStress ? 'GUARDED' : 'ENFORCED',
      evidence: `${meja2LossStress ? 'PERINGATAN LOSS BUY BERULANG · ' : ''}${teamTelemetry?.slRiskForensics?.buy.diagnosis && teamTelemetry.slRiskForensics.buy.diagnosis !== 'HEALTHY' && teamTelemetry.slRiskForensics.buy.diagnosis !== 'INSUFFICIENT_DATA' ? `[${teamTelemetry.slRiskForensics.buy.diagnosis}] ` : ''}SL- x${teamParams.meja2Buy.slScaleMult.toFixed(2)} (${teamParams.meja2Buy.cutLossDelaySec}s) · BE ${(teamParams.meja2Buy.beTriggerAtrMult ?? 0.45).toFixed(2)}x ATR · SL+ Lock ${Math.round((teamParams.meja2Buy.trailLockFactor ?? 0.4) * 100)}% · PB ${pb.takeProfitAction}`,
    },
    {
      deskId: 'MEJA_3',
      deskLabel: 'Meja 3 · SELL Trail & TP',
      activeCommand:
        tpAlertActive || sw.sweepType === 'BULLISH_SSL_SWEEP'
          ? `Auto Partial TP 50% + ${pb.takeProfitAction === 'REVERSAL_ALERT' ? 'Super-Tight' : 'Tight'} Trailing SL+ aktif saat SELL profit`
          : sb?.deskOrders.meja3 || `Sabar BE/Trail (${teamParams.meja3Sell.beTrailAuthorityMode}) · Step $${teamParams.meja3Sell.stepTrailUsd.toFixed(2)}`,
      executionStatus:
        teamParams.meja3Sell.cautionMode === 'PAUSE_SIDE' || meja3LossStress ? 'GUARDED' : 'ENFORCED',
      evidence: `${meja3LossStress ? 'PERINGATAN LOSS SELL BERULANG · ' : ''}${teamTelemetry?.slRiskForensics?.sell.diagnosis && teamTelemetry.slRiskForensics.sell.diagnosis !== 'HEALTHY' && teamTelemetry.slRiskForensics.sell.diagnosis !== 'INSUFFICIENT_DATA' ? `[${teamTelemetry.slRiskForensics.sell.diagnosis}] ` : ''}SL- x${teamParams.meja3Sell.slScaleMult.toFixed(2)} (${teamParams.meja3Sell.cutLossDelaySec}s) · BE ${(teamParams.meja3Sell.beTriggerAtrMult ?? 0.45).toFixed(2)}x ATR · SL+ Lock ${Math.round((teamParams.meja3Sell.trailLockFactor ?? 0.4) * 100)}% · PB ${pb.takeProfitAction}`,
    },
    {
      deskId: 'MEJA_4',
      deskLabel: 'Meja 4 · FLIP & Scout',
      activeCommand: isMeeting
        ? `Jeda FLIP & Scout 30s hingga rapat selesai (${meetingSession?.remainingSec ?? 0}s)`
        : meja4FlipCapReached
          ? `Tahan FLIP baru: batas beruntun ${teamOpsCounters.consecutiveFlipCount}/${teamParams.meja4Flip.maxConsecutiveFlips} tercapai (tunggu reset WIN/BE)`
          : dt.proactiveScout?.proactiveTriggered
            ? dt.proactiveScout.overridesTopDown6Tf
              ? `OVERRIDE 6-TF ${dt.proactiveScout.topDownBiasBeforeOverride} -> FLIP ${dt.proactiveScout.targetBias} (${dt.proactiveScout.proactiveMode}) -> Lapor AI Indikator -> OCO ${dt.proactiveScout.targetDirection}`
              : `SCOUT ${dt.proactiveScout.proactiveMode} ${dt.proactiveScout.targetBias} -> Lapor AI Indikator -> OCO ${dt.proactiveScout.targetDirection}`
            : sb?.deskOrders.meja4 || `Down-Top M1→H4 (${dt.downTopScore}/${dt.minRequiredScore}) + ${dt.structureTrigger}`,
      executionStatus: isMeeting
        ? 'PAUSED_MEETING'
        : !teamParams.meja4Flip.flipEnabled || meja4FlipCapReached
          ? 'GUARDED'
          : dt.flipReady
            ? 'ENFORCED'
            : 'STANDBY',
      evidence: isMeeting
        ? `Kandidat pasca-rapat: ${meetingSession?.pendingFlipDirection ?? 'AUTO'}`
        : meja4FlipCapReached
          ? `Guard maxConsecutiveFlips aktif (${teamOpsCounters.consecutiveFlipCount}/${teamParams.meja4Flip.maxConsecutiveFlips}) · Skor ${dt.downTopScore}/${dt.minRequiredScore}`
          : dt.proactiveScout?.proactiveTriggered
            ? `${dt.proactiveScout.auditorVerdict} · ${dt.proactiveScout.auditorReason}`
            : `${dt.summaryLabel}${dt.microIgnitionActive === false ? ' · Ignisi M1→M5 lemah' : ''}`,
    },
    {
      deskId: 'MEJA_5',
      deskLabel: 'Meja 5 · Analis Risk & Scale x3',
      activeCommand: `Analis & Pelapor M7 · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)} · Scale x3 Lv.${lotAudit.scaleStepLevel ?? 0} (${liveExnessCapital.source === 'EXNESS_LIVE' ? 'Live Exness' : 'Fallback'} Rp ${liveExnessCapital.liveBalanceIdr.toLocaleString('id-ID')}) -> ${lotAudit.finalLot.toFixed(2)} lot (${lotAudit.setupGrade})`,
      executionStatus: meja5LotMultDrift ? 'GUARDED' : 'ENFORCED',
      evidence: `Analis ATR M5 → M7 (${indicators.atrVolatilitySynergy?.meja5AtrGuard?.guardTier ?? 'NORMAL'} · Darurat >$${meja5HybridCeiling.toFixed(2)}) · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)} · Base Mult ${teamParams.meja5Risk.lotRiskMultiplier.toFixed(2)}x · Next x3 Rp ${(lotAudit.nextScaleTargetIdr ?? (lotAudit.manualBaseBalanceIdr ?? resolveManualBaseBalanceIdr()) * 3).toLocaleString('id-ID')} · ${lotAudit.flexibleAPlusRiskCapUsed ? `Boost A+ ${lotAudit.aiLotMultiplier.toFixed(2)}x` : `Risk ${lotAudit.estimatedRiskPct}%`}`,
    },
    {
      deskId: 'MEJA_6',
      deskLabel: 'Meja 6 · Jurnal, News & Rapat',
      activeCommand: isMeeting
        ? `Mencatat notulen brainstorming 30s & membersihkan pending lama`
        : newsSteer.isActivelySteeringOco
          ? `Intel Berita FF Aktif (${newsSnap.counts.imminent} imminent) · Steering ${newsSteer.steeredBias} · Expiry ${teamParams.meja6Cleaner.pendingExpiryMinutes}m`
          : sb?.deskOrders.meja6 || `Pre-Fill Guard (${teamParams.meja6Cleaner.preFillCancelStrictness}) · Expiry ${teamParams.meja6Cleaner.pendingExpiryMinutes}m`,
      executionStatus: meja6ExpiryValid ? 'ENFORCED' : 'GUARDED',
      evidence: isMeeting
        ? `Rapat aktif: ${meetingSession?.triggerLabel} (${meetingSession?.triggerDirection})`
        : `Re-analisa ${teamParams.meja6Cleaner.reanalyzeDelaySec}s · Berita FF ${newsSnap.counts.total} (${newsSnap.counts.high} High) · Invalidasi ${sb?.invalidationLabel ?? 'Struktur Aktif'}`,
    },
  ];

  const allCompliant = driftReasons.length === 0;
  const compliantDeskCount = items.filter((item) => item.executionStatus !== 'GUARDED' || isMeeting).length;

  return {
    generatedAt: new Date().toISOString(),
    allCompliant,
    headline: isMeeting
      ? `RUANG RAPAT 30S AKTIF (${meetingSession?.remainingSec ?? 0}s) · Meja 1–6 sedang brainstorming & menahan order baru`
      : allCompliant
        ? `Audit 6/6 Meja Selaras (${compliantDeskCount} aktif/standby) · Konviksi ${sb?.convictionScore ?? indicators.topDown.totalScore}/100 (${sb?.tacticalPosture ?? 'ACTIVE'}) · OCO ${indicators.topDown.totalScore} | FLIP ${dt.downTopScore} | Lot ${lotAudit.finalLot.toFixed(2)}`
        : `AUDIT MEJA 7 MENEMUKAN ${driftReasons.length} KOREKSI LOGIKA: ${driftReasons[0]}`,
    items,
  };
}

function createPostLossMeetingSession(params: {
  now: number;
  outcome: {
    direction: 'BUY' | 'SELL';
    status: 'BE' | 'LOSS';
    pnlIdr: number;
    formattedPnl: string;
  };
  indicators: Omit<StopOcoSignalSnapshot, 'expiresAt'>;
  teamParams: TeamDeskParameters;
  lotAudit: AdaptiveLotAuditSnapshot;
  liveExnessCapital: LiveExnessCapitalSnapshot;
  liveSpread: number;
  activeSession: TradingSessionKey;
}): MeetingRoomSessionState {
  const { now, outcome, indicators, teamParams, lotAudit, liveExnessCapital, liveSpread, activeSession } = params;
  const triggerLabel = outcome.status === 'BE' ? 'SL BE' : 'SL-';
  const oppDir: 'BUY' | 'SELL' = outcome.direction === 'BUY' ? 'SELL' : 'BUY';
  const pb = indicators.pullbackReversal;
  const sw = indicators.liquiditySweep;
  const dt = indicators.downTopFlip;
  const sb = indicators.sharpBrief;

  const participantInputs: MeetingAgentInput[] = [
    {
      deskId: 1,
      deskName: 'Meja 1 · OCO Setup',
      roleLabel: 'Top-Down H4→M1 & Zona',
      feedback: `Posisi ${outcome.direction} terkena ${triggerLabel} (${outcome.formattedPnl}) pada Konviksi 6-Pilar ${sb?.convictionScore ?? indicators.topDown.totalScore}/100, struktur ${indicators.marketStructure.structureBias} (${pb.protectedLevelBreached ? 'Protected HL/LH jebol' : indicators.marketStructure.confluenceStatus}).`,
      proposedFix: sw.opposesEffectiveBias
        ? `Tahan entry menabrak ${sw.levelKind} dan geser jangkar Limit ke zona FRESH terdekat.`
        : `Perketat konfluensi zona SBR/RBS/RBR & hormati batas ${sb?.invalidationLabel ?? 'Protected HL/LH'} di sesi ${activeSession}.`,
    },
    {
      deskId: 2,
      deskName: 'Meja 2 · BUY Trail & TP',
      roleLabel: 'Proteksi BUY & Partial TP',
      feedback:
        outcome.direction === 'BUY'
          ? `BUY gagal bertahan (${triggerLabel}); ADX M1 Slope ${pb.adxM1Slope.toFixed(2)}, ΔDIF M15 ${(pb.diDiffVelocityM15 ?? 0).toFixed(1)}, kelelahan ${pb.exhaustionScore}/100.`
          : `Memantau sisi BUY: fase ${pb.phase}, aksi TP saat ini ${pb.takeProfitAction}.`,
      proposedFix: `Aktifkan Partial TP 50% + Tight Trail lebih cepat bila sinyal Pullback/BSL Sweep/Alerta Reversal muncul.`,
    },
    {
      deskId: 3,
      deskName: 'Meja 3 · SELL Trail & TP',
      roleLabel: 'Proteksi SELL & Partial TP',
      feedback:
        outcome.direction === 'SELL'
          ? `SELL gagal bertahan (${triggerLabel}); ADX M5 Slope ${pb.adxM5Slope.toFixed(2)}, DIF M5 ${pb.diDiffM5.toFixed(1)}, kelelahan ${pb.exhaustionScore}/100.`
          : `Memantau sisi SELL: fase ${pb.phase}, status sweep ${sw.sweepType}.`,
      proposedFix: `Kunci Partial TP 50% + perketat trailing otomatis bila SSL Sweep / Reversal ADX aktif.`,
    },
    {
      deskId: 4,
      deskName: 'Meja 4 · FLIP Down-Top',
      roleLabel: 'Down-Top M1→H4 + CHoCH/Sweep',
      feedback: `Cek potensi balik arah ${oppDir}: skor Down-Top M1→H4 ${dt.downTopScore}/${dt.minRequiredScore} (${dt.downTopBias}), ignisi M1→M5 ${dt.microIgnitionActive ? 'AKTIF' : 'LEMAH'}, pemicu ${dt.structureTrigger}.`,
      proposedFix: dt.flipReady
        ? `Siap eksekusi FLIP ${oppDir} begitu rapat 30s selesai karena ${dt.structureTriggerDetail}.`
        : `Tahan FLIP ${oppDir} pasca rapat jika ignisi M1→M5 & CHoCH/MSS atau Liquidity Sweep belum terkonfirmasi.`,
    },
    {
      deskId: 5,
      deskName: 'Meja 5 · Bridge & Lot Live',
      roleLabel: 'Saldo Exness Live & Risk Cap',
      feedback: `Saldo Exness live Rp ${liveExnessCapital.liveBalanceIdr.toLocaleString('id-ID')} (${liveExnessCapital.source}), lot adaptif ${lotAudit.finalLot.toFixed(2)} (${lotAudit.setupGrade}).`,
      proposedFix: `Pastikan Boost A+ ≤2.0x diveto saat ada sweep lawan / kelelahan >= 52 / Protected HL-LH jebol dan tetap ikuti Saldo Exness Live.`,
    },
    {
      deskId: 6,
      deskName: 'Meja 6 · Jurnal & Cleaner',
      roleLabel: 'Audit Historis & Pre-Fill',
      feedback: `Mencatat evaluasi ${triggerLabel} ${outcome.direction} (${outcome.formattedPnl}) dan memastikan seluruh pending usang bersih selama jeda 30 detik.`,
      proposedFix: `Aktifkan Pre-Fill Cancel ketat bila ADX/DMS berbalik atau batas ${sb?.invalidationLabel ?? 'struktur'} ditembus sebelum pending tersentuh.`,
    },
  ];

  const appliedCorrections: string[] = [];
  if (pb.exhaustionScore >= 50 || pb.phase === 'REVERSAL_CONFIRMED' || pb.protectedLevelBreached) {
    appliedCorrections.push(`Proteksi Pullback/Reversal (${pb.exhaustionScore}/100${pb.protectedLevelBreached ? ' · Protected HL/LH Jebol' : ''}): Meja 2/3 siaga Partial TP 50% + Super-Tight Trail`);
  }
  if (sw.sweepType !== 'NONE') {
    appliedCorrections.push(`Filter Liquidity Sweep ${sw.sweepType} ($${sw.sweptLevelPrice?.toFixed(2) ?? '-'}): Meja 1 hindari jebakan sweep`);
  }
  appliedCorrections.push(
    dt.flipReady
      ? `Meja 4 siap evaluasi FLIP ${oppDir} Down-Top (${dt.downTopScore}/100 · ${dt.structureTrigger}) usai 30s`
      : `Meja 4 wajib tunggu ignisi M1→M5 + CHoCH/MSS atau Liquidity Sweep Down-Top; Meja 1 evaluasi ulang OCO Top-Down usai 30s`
  );
  appliedCorrections.push(
    `Meja 5 kunci base compounding dari Saldo Exness Live Rp ${liveExnessCapital.liveBalanceIdr.toLocaleString('id-ID')}`
  );

  const aiSynthesis = `[ARAHAN AI INDICATOR PASCA-RAPAT 30S] ${triggerLabel} ${outcome.direction} (${outcome.formattedPnl}) | Postur ${sb?.tacticalPosture ?? 'DEFENSIVE'} (Konviksi ${sb?.convictionScore ?? 0}/100) · Risiko Utama: ${sb?.primaryRisk ?? pb.summaryLabel}. Usai jeda 30s: ${dt.flipReady ? `Meja 4 evaluasi FLIP ${oppDir} Down-Top (${dt.structureTrigger})` : 'Meja 1 tunggu konfluensi 6-Pilar + zona SBR/RBS/RBR bersih'}, Meja 2/3 tegakkan Partial TP 50% + Tight Trail otomatis, Meja 5 hitung lot dari Saldo Exness Live.`;

  return {
    id: `MEET-${now}`,
    active: true,
    startedAt: now,
    endsAt: now + MEETING_DURATION_MS,
    durationSec: 30,
    remainingSec: 30,
    triggerStatus: outcome.status,
    triggerLabel,
    triggerDirection: outcome.direction,
    triggerPnlFormatted: outcome.formattedPnl,
    mistakeSummary: `Posisi ${outcome.direction} ditutup ${triggerLabel} (${outcome.formattedPnl}) · Konviksi ${sb?.convictionScore ?? 0}/100 · ADX M1 ${indicators.adxM1.toFixed(1)} · M5 ${indicators.adxM5.toFixed(1)} · Invalidasi ${sb?.invalidationLabel ?? indicators.marketStructure.structureBias}`,
    participantInputs,
    aiSynthesis,
    appliedCorrections,
    pendingFlipDirection: oppDir,
  };
}

function buildDefaultTimeframeStructure(tf: StructureTimeframeKey): TimeframeStructureSnapshot {
  return {
    tf,
    trendStructure: 'RANGE',
    swingSequence: 'MIXED',
    recentPivots: [],
    sequenceLabel: 'Menunggu pivot HH/HL/LH/LL',
    lastSwingHigh: null,
    lastSwingLow: null,
    protectedLevelPrice: null,
    protectedLevelLabel: null,
    lastBosPrice: null,
    lastChochPrice: null,
    adx14: 20,
    diDiff: 2.5,
  };
}

function buildDefaultMarketStructureSnapshot(): MarketStructureSnapshot {
  return {
    timeframes: {
      H1: buildDefaultTimeframeStructure('H1'),
      M15: buildDefaultTimeframeStructure('M15'),
      M5: buildDefaultTimeframeStructure('M5'),
      M1: buildDefaultTimeframeStructure('M1'),
    },
    zones: [],
    nearestDemandZone: null,
    nearestSupplyZone: null,
    structureBias: 'NEUTRAL',
    confluenceStatus: 'NEUTRAL',
    opposingZoneBlocking: false,
    summaryLabel: 'Menunggu OHLC Multi-TF (H1/M15/M5/M1) untuk peta HH/HL/LH/LL & zona SBR/RBS/RBR',
  };
}

function buildDefaultPrecisionSnapshot(): StructuralPrecisionSnapshot {
  return {
    atrM1: 0.65,
    atrM5: 1.45,
    atrM15: 2.85,
    swingHighOffsetM1: 0.95,
    swingLowOffsetM1: 0.95,
    swingHighOffsetM5: 1.85,
    swingLowOffsetM5: 1.65,
    swingHighOffsetM15: 3.1,
    swingLowOffsetM15: 2.9,
    nearestLiquidityTargetUsd: 3.1,
    limitAnchorSource: 'ATR_FALLBACK',
    stopAnchorSource: 'ATR_FALLBACK',
    recommendedLimitDistUsd: 1.58,
    recommendedStopDistUsd: 2.84,
    wickBufferUsd: 0.3,
    precisionGrade: 'DEFENSIVE',
    summaryLabel: 'Menunggu OHLC M1-M15 untuk Swing Snap struktural',
  };
}

function buildDefaultTopDownSummary(): TopDownMomentumSummary {
  return {
    timeframes: [
      { tf: 'H4', layer: 'MACRO', adx: 24.2, adxPrev: 23.8, adxSlope: 0.4, plusDi: 23.5, minusDi: 18.2, diDiff: 5.3, dmsBias: 'BULLISH', adxTarget: 33, diffTarget: 3.0, adxPassed: false, diffPassed: true, tfPassed: false, weight: 25, earnedScore: 10 },
      { tf: 'H1', layer: 'MACRO', adx: 24.0, adxPrev: 23.5, adxSlope: 0.5, plusDi: 24.0, minusDi: 18.5, diDiff: 5.5, dmsBias: 'BULLISH', adxTarget: 25, diffTarget: 2.5, adxPassed: false, diffPassed: true, tfPassed: false, weight: 15, earnedScore: 6 },
      { tf: 'M30', layer: 'MID', adx: 23.2, adxPrev: 22.8, adxSlope: 0.4, plusDi: 24.2, minusDi: 18.4, diDiff: 5.8, dmsBias: 'BULLISH', adxTarget: 22, diffTarget: 2.0, adxPassed: true, diffPassed: true, tfPassed: true, weight: 15, earnedScore: 15 },
      { tf: 'M15', layer: 'MID', adx: 22.8, adxPrev: 21.9, adxSlope: 0.9, plusDi: 24.1, minusDi: 18.2, diDiff: 5.9, dmsBias: 'BULLISH', adxTarget: 15, diffTarget: 1.5, adxPassed: true, diffPassed: true, tfPassed: true, weight: 15, earnedScore: 15 },
      { tf: 'M5', layer: 'MICRO', adx: 20.4, adxPrev: 19.9, adxSlope: 0.5, plusDi: 23.6, minusDi: 19.0, diDiff: 4.6, dmsBias: 'BULLISH', adxTarget: 18, diffTarget: 1.5, adxPassed: true, diffPassed: true, tfPassed: true, weight: 15, earnedScore: 15 },
      { tf: 'M1', layer: 'MICRO', adx: 18.5, adxPrev: 18.0, adxSlope: 0.5, plusDi: 22.8, minusDi: 19.4, diDiff: 3.4, dmsBias: 'BULLISH', adxTarget: 20, diffTarget: 1.5, adxPassed: false, diffPassed: true, tfPassed: false, weight: 15, earnedScore: 6 },
    ],
    totalScore: 67,
    minScoreRequired: 65,
    macroScore: 16,
    midScore: 30,
    microScore: 21,
    macroGatePassed: false,
    microGatePassed: true,
    consensusBias: 'BULLISH',
    alignedCount: 6,
    bullishCount: 6,
    bearishCount: 0,
    momentumPhase: 'PULLBACK',
    phaseLabelId: 'Pullback / Konsolidasi Makro',
    flipAllowedDirection: 'BUY_ONLY',
    flipGuardReason: 'Bias efektif BULLISH — FLIP BUY hanya jika 6-TF berbalik BULLISH',
    adxBlended6Tf: 22.4,
    diDiffWeighted6Tf: 5.1,
    biasMandate: 'AUTO_6TF',
    effectiveBias: 'BULLISH',
    biasAlignmentStatus: 'ALIGNED',
    priorityLeg: 'LIMIT',
    ocoBracketPairLabel: 'BUY_LIMIT + BUY_STOP',
  };
}

let cachedAdxSnapshot: StopOcoSignalSnapshot = {
  expiresAt: 0,
  adx14: 24.2,
  adxH4Prev: 23.8,
  adxH4Slope: 0.4,
  diPlusH4: 23.5,
  diMinusH4: 18.2,
  diDiffH4: 5.3,
  adxH1: 24.0,
  adxH1Prev: 23.5,
  adxH1Slope: 0.5,
  diPlusH1: 24.0,
  diMinusH1: 18.5,
  diDiffH1: 5.5,
  adxM30: 23.2,
  adxM30Prev: 22.8,
  adxM30Slope: 0.4,
  diPlusM30: 24.2,
  diMinusM30: 18.4,
  diDiffM30: 5.8,
  adxM15: 22.8,
  adxM15Prev: 21.9,
  adxM15Slope: 0.9,
  adxM5: 20.4,
  adxM5Prev: 19.9,
  adxM5Slope: 0.5,
  diPlusM5: 23.6,
  diMinusM5: 19.0,
  diDiffM5: 4.6,
  adxM1: 18.5,
  adxM1Prev: 18.0,
  adxM1Slope: 0.5,
  diPlusM1: 22.8,
  diMinusM1: 19.4,
  diDiffM1: 3.4,
  adxEffective: 22.4,
  plusDi14: 24.1,
  plusDi14Prev: 22.4,
  minusDi14: 18.2,
  minusDi14Prev: 19.5,
  diDiff: 5.9,
  diDiffPrev: 2.9,
  dmsBias: 'BULLISH',
  topDown: buildDefaultTopDownSummary(),
  ocoDistanceUsd: DYNAMIC_BASE_OCO_MODERATE,
  buyStopDistanceUsd: 2.84,
  sellStopDistanceUsd: 1.58,
  limitLegDistanceUsd: 1.58,
  stopLegDistanceUsd: 2.84,
  priorityLeg: 'LIMIT',
  biasMandate: 'AUTO_6TF',
  effectiveBias: 'BULLISH',
  biasAlignmentStatus: 'ALIGNED',
  ocoBracketPairLabel: 'BUY_LIMIT + BUY_STOP',
  adaptiveSlUsd: 4.0,
  adaptiveSlTierLabel: 'M1 Moderat (18-22.9)',
  orderMode: 'STOP',
  adxOperator: 'GTE',
  entryAllowed: false,
  antiFakeoutReason: 'Lapisan Makro (H4/H1) belum lolos ADX target >= 33/25, OCO searah bias ditahan',
  antiFakeoutShortLabel: 'TAHAN OCO BIAS: MAKRO H4/H1 BELUM LOLOS',
  precision: buildDefaultPrecisionSnapshot(),
  marketStructure: buildDefaultMarketStructureSnapshot(),
  pullbackReversal: buildDefaultPullbackReversalSnapshot(),
  liquiditySweep: buildDefaultLiquiditySweepSnapshot(),
  downTopFlip: buildDefaultDownTopFlipSnapshot(),
  sharpBrief: buildDefaultAiIndicatorSharpBrief(),
  source: 'Top-Down 6-TF Wilder ADX(14) H4→H1→M30→M15→M5→M1 · DSM & DI_Diff',
};

let cachedGoldSpot: {
  expiresAt: number;
  price: number;
  bid: number;
  ask: number;
  spread: number;
  changePct: number;
  source: string;
} = {
  expiresAt: 0,
  price: 2685.5,
  bid: 2685.4,
  ask: 2685.6,
  spread: 0.2,
  changePct: 0,
  source: 'Initializing Spot',
};

function computeDynamicStopOcoParams(params: {
  adxH4: number;
  adxH4Prev?: number;
  adxH4Slope: number;
  diPlusH4?: number;
  diMinusH4?: number;
  diDiffH4: number;
  adxH1?: number;
  adxH1Prev?: number;
  diPlusH1?: number;
  diMinusH1?: number;
  adxM30?: number;
  adxM30Prev?: number;
  diPlusM30?: number;
  diMinusM30?: number;
  adxM15: number;
  adxM15Prev?: number;
  adxM15Slope: number;
  adxM5?: number;
  adxM5Prev?: number;
  diPlusM5?: number;
  diMinusM5?: number;
  adxM1: number;
  adxM1Prev?: number;
  diPlusM1?: number;
  diMinusM1?: number;
  plusDi14: number;
  plusDi14Prev: number;
  minusDi14: number;
  minusDi14Prev: number;
  tfSourceLabels?: Partial<Record<TopDownTimeframeKey, string>>;
  adxThreshold?: number;
  sessionParams?: SessionOcoParams;
  orderMode?: OcoOrderMode;
  adxOperator?: AdxOperator;
  biasMandate?: BiasMandate;
}): {
  adxEffective: number;
  diDiff: number;
  diDiffPrev: number;
  dmsBias: DmsBias;
  topDown: TopDownMomentumSummary;
  ocoDistanceUsd: number;
  buyStopDistanceUsd: number;
  sellStopDistanceUsd: number;
  limitLegDistanceUsd: number;
  stopLegDistanceUsd: number;
  priorityLeg: PriorityLeg;
  biasMandate: BiasMandate;
  effectiveBias: EffectiveDirectionalBias;
  biasAlignmentStatus: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  ocoBracketPairLabel: string;
  adaptiveSlUsd: number;
  adaptiveSlTierLabel: string;
  orderMode: OcoOrderMode;
  adxOperator: AdxOperator;
  entryAllowed: boolean;
  antiFakeoutReason: string;
  antiFakeoutShortLabel: string;
} {
  const activeCfg: SessionOcoParams = {
    ...FACTORY_SESSION_PARAM,
    ...(params.sessionParams ?? {}),
  };
  const orderMode: OcoOrderMode = params.orderMode === 'LIMIT' ? 'LIMIT' : 'STOP';
  const adxOperator: AdxOperator = params.adxOperator === 'LTE' ? 'LTE' : 'GTE';
  const biasMandate: BiasMandate = sanitizeServerBiasMandate(params.biasMandate, 'AUTO_6TF');
  const opStr = formatAdxOp(adxOperator);
  const modeTag = orderMode === 'LIMIT' ? 'LIMIT' : 'STOP';

  const {
    adxH4,
    adxH4Slope,
    diDiffH4,
    adxM15,
    adxM15Slope,
    adxM1,
    plusDi14,
    plusDi14Prev,
    minusDi14,
    minusDi14Prev,
    adxThreshold = activeCfg.adxH4,
  } = params;

  const h4Plus = params.diPlusH4 ?? (plusDi14 >= minusDi14 ? 20 + diDiffH4 / 2 : 20 - diDiffH4 / 2);
  const h4Minus = params.diMinusH4 ?? (plusDi14 >= minusDi14 ? 20 - diDiffH4 / 2 : 20 + diDiffH4 / 2);
  const h4Prev = params.adxH4Prev ?? Number((adxH4 - adxH4Slope).toFixed(2));
  const m15Prev = params.adxM15Prev ?? Number((adxM15 - adxM15Slope).toFixed(2));

  const h1Adx = params.adxH1 ?? Number((0.6 * adxH4 + 0.4 * adxM15).toFixed(2));
  const h1Prev = params.adxH1Prev ?? Number((h1Adx - (0.6 * adxH4Slope + 0.4 * adxM15Slope)).toFixed(2));
  const h1Plus = params.diPlusH1 ?? Number((0.6 * h4Plus + 0.4 * plusDi14).toFixed(2));
  const h1Minus = params.diMinusH1 ?? Number((0.6 * h4Minus + 0.4 * minusDi14).toFixed(2));

  const m30Adx = params.adxM30 ?? Number((0.35 * h1Adx + 0.65 * adxM15).toFixed(2));
  const m30Prev = params.adxM30Prev ?? Number((m30Adx - adxM15Slope * 0.8).toFixed(2));
  const m30Plus = params.diPlusM30 ?? Number((0.35 * h1Plus + 0.65 * plusDi14).toFixed(2));
  const m30Minus = params.diMinusM30 ?? Number((0.35 * h1Minus + 0.65 * minusDi14).toFixed(2));

  const m5Adx = params.adxM5 ?? Number((0.55 * adxM15 + 0.45 * adxM1).toFixed(2));
  const m5Prev = params.adxM5Prev ?? Number((m5Adx - adxM15Slope * 0.5).toFixed(2));
  const m5Plus = params.diPlusM5 ?? Number((0.6 * plusDi14 + 0.4 * (params.diPlusM1 ?? plusDi14)).toFixed(2));
  const m5Minus = params.diMinusM5 ?? Number((0.6 * minusDi14 + 0.4 * (params.diMinusM1 ?? minusDi14)).toFixed(2));

  const m1Prev = params.adxM1Prev ?? adxM1;
  const m1Plus = params.diPlusM1 ?? plusDi14;
  const m1Minus = params.diMinusM1 ?? minusDi14;

  const rawRows: Array<{
    tf: TopDownTimeframeKey;
    layer: 'MACRO' | 'MID' | 'MICRO';
    weight: number;
    adx: number;
    adxPrev: number;
    plusDi: number;
    minusDi: number;
    adxTarget: number;
    diffTarget: number;
  }> = [
    { tf: 'H4', layer: 'MACRO', weight: 25, adx: adxH4, adxPrev: h4Prev, plusDi: h4Plus, minusDi: h4Minus, adxTarget: adxThreshold, diffTarget: activeCfg.diffH4 },
    { tf: 'H1', layer: 'MACRO', weight: 15, adx: h1Adx, adxPrev: h1Prev, plusDi: h1Plus, minusDi: h1Minus, adxTarget: activeCfg.adxH1, diffTarget: activeCfg.diffH1 },
    { tf: 'M30', layer: 'MID', weight: 15, adx: m30Adx, adxPrev: m30Prev, plusDi: m30Plus, minusDi: m30Minus, adxTarget: activeCfg.adxM30, diffTarget: activeCfg.diffM30 },
    { tf: 'M15', layer: 'MID', weight: 15, adx: adxM15, adxPrev: m15Prev, plusDi: plusDi14, minusDi: minusDi14, adxTarget: activeCfg.adxM15, diffTarget: activeCfg.diffM15 },
    { tf: 'M5', layer: 'MICRO', weight: 15, adx: m5Adx, adxPrev: m5Prev, plusDi: m5Plus, minusDi: m5Minus, adxTarget: activeCfg.adxM5, diffTarget: activeCfg.diffM5 },
    { tf: 'M1', layer: 'MICRO', weight: 15, adx: adxM1, adxPrev: m1Prev, plusDi: m1Plus, minusDi: m1Minus, adxTarget: activeCfg.adxM1, diffTarget: activeCfg.diffM1 },
  ];

  const timeframes: TimeframeIndicatorSnapshot[] = rawRows.map((row) => {
    const diDiffVal = Number(Math.abs(row.plusDi - row.minusDi).toFixed(2));
    const slopeVal = Number((row.adx - row.adxPrev).toFixed(2));
    const adxPassed = passesAdxComparison(row.adx, row.adxTarget, adxOperator);
    const diffPassed = diDiffVal >= row.diffTarget;
    const tfPassed = adxPassed && diffPassed;
    const dmsBiasTf: DmsBias = diffPassed
      ? row.plusDi > row.minusDi
        ? 'BULLISH'
        : 'BEARISH'
      : 'CHOPPY';

    // Skor berjenjang: 100% jika ADX & DIFF lolos, 60% jika ADX lolos tapi DIFF tipis, 40% jika DIFF lolos tapi ADX belum
    let earnedScore = 0;
    if (tfPassed) {
      earnedScore = row.weight;
    } else if (adxPassed) {
      earnedScore = Math.round(row.weight * 0.6);
    } else if (diffPassed) {
      earnedScore = Math.round(row.weight * 0.4);
    }

    return {
      tf: row.tf,
      layer: row.layer,
      adx: Number(row.adx.toFixed(2)),
      adxPrev: Number(row.adxPrev.toFixed(2)),
      adxSlope: slopeVal,
      plusDi: Number(row.plusDi.toFixed(2)),
      minusDi: Number(row.minusDi.toFixed(2)),
      diDiff: diDiffVal,
      dmsBias: dmsBiasTf,
      adxTarget: row.adxTarget,
      diffTarget: row.diffTarget,
      adxPassed,
      diffPassed,
      tfPassed,
      weight: row.weight,
      earnedScore,
      sourceLabel: params.tfSourceLabels?.[row.tf],
    };
  });

  const [tfH4, tfH1, tfM30, tfM15, tfM5, tfM1] = timeframes;
  const macroScore = tfH4.earnedScore + tfH1.earnedScore; // max 40
  const midScore = tfM30.earnedScore + tfM15.earnedScore; // max 30
  const microScore = tfM5.earnedScore + tfM1.earnedScore; // max 30
  const totalScore = Math.min(100, Math.max(0, macroScore + midScore + microScore));
  const minScoreRequired = activeCfg.minScore ?? 65;

  // Weighted directional DSM vote across all 6 TFs
  let bullishWeight = 0;
  let bearishWeight = 0;
  let bullishCount = 0;
  let bearishCount = 0;
  for (const t of timeframes) {
    if (t.dmsBias === 'BULLISH') {
      bullishWeight += t.weight;
      bullishCount++;
    } else if (t.dmsBias === 'BEARISH') {
      bearishWeight += t.weight;
      bearishCount++;
    }
  }

  // Working timeframes (M30, M15, M5, M1) active-data direction — NEVER waits 4h for H4 candle close!
  const workingTfs = [tfM30, tfM15, tfM5, tfM1];
  const workingBullCount = workingTfs.filter((t) => t.dmsBias === 'BULLISH').length;
  const workingBearCount = workingTfs.filter((t) => t.dmsBias === 'BEARISH').length;
  const workingMicroBias: DmsBias =
    workingBullCount >= 3 ||
    (workingBullCount >= 2 && workingBearCount === 0 && (tfM15.dmsBias === 'BULLISH' || tfM5.dmsBias === 'BULLISH')) ||
    (tfM5.dmsBias === 'BULLISH' && tfM1.dmsBias === 'BULLISH' && tfM15.dmsBias !== 'BEARISH')
      ? 'BULLISH'
      : workingBearCount >= 3 ||
          (workingBearCount >= 2 && workingBullCount === 0 && (tfM15.dmsBias === 'BEARISH' || tfM5.dmsBias === 'BEARISH')) ||
          (tfM5.dmsBias === 'BEARISH' && tfM1.dmsBias === 'BEARISH' && tfM15.dmsBias !== 'BULLISH')
        ? 'BEARISH'
        : 'CHOPPY';
  const workingAlignedTfs =
    workingMicroBias === 'CHOPPY'
      ? []
      : workingTfs.filter((t) => t.dmsBias === workingMicroBias);
  const workingTimeframesAlignedCount = workingAlignedTfs.length;
  const workingPassedCount = workingAlignedTfs.filter(
    (t) => t.tfPassed || (t.adxPassed && t.diDiff >= Math.max(1.5, t.diffTarget * 0.8))
  ).length;
  const workingNormalizedScore = Math.round(((midScore + microScore) / 60) * 100);

  let consensusBias: DmsBias = 'CHOPPY';
  if (bullishWeight >= 40 && bullishWeight > bearishWeight + 10) {
    consensusBias = 'BULLISH';
  } else if (bearishWeight >= 40 && bearishWeight > bullishWeight + 10) {
    consensusBias = 'BEARISH';
  } else if (bullishWeight > bearishWeight && bullishCount >= 3 && tfM15.dmsBias === 'BULLISH') {
    consensusBias = 'BULLISH';
  } else if (bearishWeight > bullishWeight && bearishCount >= 3 && tfM15.dmsBias === 'BEARISH') {
    consensusBias = 'BEARISH';
  } else if (
    workingMicroBias !== 'CHOPPY' &&
    (workingTimeframesAlignedCount >= 3 ||
      (workingTimeframesAlignedCount >= 2 && workingPassedCount >= 1 && (tfM5.adxPassed || tfM1.adxPassed)))
  ) {
    // Active-Data Promotion: ketika H4/H1 masih tenang/choppy namun timeframe kerja (M30–M1) sudah membentuk arah terstruktur, langsung bentuk bias aktif!
    consensusBias = workingMicroBias;
  }

  const alignedCount =
    consensusBias === 'BULLISH'
      ? bullishCount
      : consensusBias === 'BEARISH'
        ? bearishCount
        : Math.max(bullishCount, bearishCount);

  const adxBlended6Tf = Number(
    (
      0.25 * tfH4.adx +
      0.15 * tfH1.adx +
      0.15 * tfM30.adx +
      0.15 * tfM15.adx +
      0.15 * tfM5.adx +
      0.15 * tfM1.adx
    ).toFixed(2)
  );
  const diDiffWeighted6Tf = Number(
    (
      0.25 * tfH4.diDiff +
      0.15 * tfH1.diDiff +
      0.15 * tfM30.diDiff +
      0.15 * tfM15.diDiff +
      0.15 * tfM5.diDiff +
      0.15 * tfM1.diDiff
    ).toFixed(2)
  );

  // Classify Macro (H4/H1 background & caution context) vs Micro (M30/M15/M5/M1 active working timing)
  const macroBias: DmsBias =
    tfH4.dmsBias === tfH1.dmsBias && tfH4.dmsBias !== 'CHOPPY'
      ? tfH4.dmsBias
      : tfH4.dmsBias !== 'CHOPPY'
        ? tfH4.dmsBias
        : tfH1.dmsBias;
  const microBias: DmsBias =
    workingMicroBias !== 'CHOPPY'
      ? workingMicroBias
      : tfM5.dmsBias === tfM1.dmsBias && tfM5.dmsBias !== 'CHOPPY'
        ? tfM5.dmsBias
        : tfM5.dmsBias !== 'CHOPPY'
          ? tfM5.dmsBias
          : tfM1.dmsBias;
  const midAndMicroPositiveSlope = tfM15.adxSlope >= 0 || tfM5.adxSlope > 0 || tfM1.adxSlope > 0;

  let momentumPhase: MomentumPhase = 'CHOPPY';
  let phaseLabelId = 'Choppy / Konsolidasi Acak';

  if (consensusBias === 'CHOPPY' || (totalScore < 45 && workingNormalizedScore < 55)) {
    momentumPhase = 'CHOPPY';
    phaseLabelId = 'Choppy / Arah Bertabrakan';
  } else if (alignedCount >= 5 && macroScore >= 24 && midAndMicroPositiveSlope) {
    momentumPhase = 'EXPANSION';
    phaseLabelId = `Ekspansi Tren ${consensusBias} (${alignedCount}/6 TF)`;
  } else if (macroBias !== 'CHOPPY' && microBias !== 'CHOPPY' && macroBias !== microBias) {
    if (tfM30.dmsBias === microBias || tfM15.dmsBias === microBias) {
      momentumPhase = 'TRANSITION';
      phaseLabelId = `Transisi Selektif ke ${microBias} (Lawan Makro ${macroBias})`;
    } else {
      momentumPhase = 'PULLBACK';
      phaseLabelId = `Pullback Mikro di Dalam Konteks ${macroBias}`;
    }
  } else if (
    (alignedCount >= 4 && totalScore >= minScoreRequired) ||
    (workingTimeframesAlignedCount >= 3 && workingNormalizedScore >= minScoreRequired)
  ) {
    momentumPhase = 'EXPANSION';
    phaseLabelId = `Momentum Terarah ${consensusBias} (${alignedCount}/6 TF · Kerja ${workingTimeframesAlignedCount}/4)`;
  } else {
    momentumPhase = 'PULLBACK';
    phaseLabelId = `Pullback / Retest ${consensusBias}`;
  }

  // Resolve Effective Directional Bias: Live 6-TF Active Data + AI Auditor Bias Mandate + Real-Time Auto-Adapt
  let effectiveBias: EffectiveDirectionalBias = 'HOLD';
  let biasAlignmentStatus: 'ALIGNED' | 'CONFLICT' | 'HOLD' = 'HOLD';
  let autoAdaptedFromMandate: BiasMandate | null = null;

  const strongLiveAutoAdapt =
    consensusBias !== 'CHOPPY' &&
    (alignedCount >= 4 || workingTimeframesAlignedCount >= 3) &&
    Math.max(totalScore, workingNormalizedScore) >= Math.max(60, minScoreRequired - 2) &&
    tfM5.dmsBias === consensusBias &&
    tfM1.dmsBias === consensusBias &&
    (diDiffWeighted6Tf >= 3.5 || (tfM15.diDiff >= 3.5 && tfM5.diDiff >= 3.0));

  if (biasMandate === 'HOLD') {
    if (strongLiveAutoAdapt && consensusBias !== 'CHOPPY') {
      effectiveBias = consensusBias;
      biasAlignmentStatus = 'ALIGNED';
      autoAdaptedFromMandate = 'HOLD';
    } else {
      effectiveBias = 'HOLD';
      biasAlignmentStatus = 'HOLD';
    }
  } else if (consensusBias === 'CHOPPY') {
    effectiveBias = 'HOLD';
    biasAlignmentStatus = 'HOLD';
  } else if (biasMandate === 'AUTO_6TF') {
    effectiveBias = consensusBias; // 'BULLISH' | 'BEARISH'
    biasAlignmentStatus = 'ALIGNED';
  } else if (biasMandate === 'BULLISH_ONLY') {
    if (consensusBias === 'BULLISH') {
      effectiveBias = 'BULLISH';
      biasAlignmentStatus = 'ALIGNED';
    } else if (strongLiveAutoAdapt && consensusBias === 'BEARISH') {
      effectiveBias = 'BEARISH';
      biasAlignmentStatus = 'ALIGNED';
      autoAdaptedFromMandate = 'BULLISH_ONLY';
    } else {
      effectiveBias = 'HOLD';
      biasAlignmentStatus = 'CONFLICT';
    }
  } else if (biasMandate === 'BEARISH_ONLY') {
    if (consensusBias === 'BEARISH') {
      effectiveBias = 'BEARISH';
      biasAlignmentStatus = 'ALIGNED';
    } else if (strongLiveAutoAdapt && consensusBias === 'BULLISH') {
      effectiveBias = 'BULLISH';
      biasAlignmentStatus = 'ALIGNED';
      autoAdaptedFromMandate = 'BEARISH_ONLY';
    } else {
      effectiveBias = 'HOLD';
      biasAlignmentStatus = 'CONFLICT';
    }
  }

  const ocoBracketPairLabel =
    effectiveBias === 'BULLISH'
      ? 'BUY_LIMIT + BUY_STOP'
      : effectiveBias === 'BEARISH'
        ? 'SELL_LIMIT + SELL_STOP'
        : 'HOLD';

  // Pure Down-Top M1-M15 FLIP Direction: follows live M1/M5/M15 momentum (no forced counter-trend lock)
  let flipAllowedDirection: FlipAllowedDirection = 'NONE';
  let flipGuardReason = 'Memantau ignisi Down-Top M1–M15 aktif untuk Meja 4 FLIP';
  const lowerBullVotes =
    (tfM1.dmsBias === 'BULLISH' ? 3 : 0) +
    (tfM5.dmsBias === 'BULLISH' ? 3 : 0) +
    (tfM15.dmsBias === 'BULLISH' ? 2 : 0);
  const lowerBearVotes =
    (tfM1.dmsBias === 'BEARISH' ? 3 : 0) +
    (tfM5.dmsBias === 'BEARISH' ? 3 : 0) +
    (tfM15.dmsBias === 'BEARISH' ? 2 : 0);

  if (lowerBullVotes >= 3 && lowerBullVotes > lowerBearVotes) {
    flipAllowedDirection = 'BUY_ONLY';
    flipGuardReason = `Down-Top M1–M15 BULLISH aktif (bobot mikro ${lowerBullVotes} vs ${lowerBearVotes}) — Meja 4 FLIP siaga BUY + validasi Meja 7 AI Indikator`;
  } else if (lowerBearVotes >= 3 && lowerBearVotes > lowerBullVotes) {
    flipAllowedDirection = 'SELL_ONLY';
    flipGuardReason = `Down-Top M1–M15 BEARISH aktif (bobot mikro ${lowerBearVotes} vs ${lowerBullVotes}) — Meja 4 FLIP siaga SELL + validasi Meja 7 AI Indikator`;
  } else if (effectiveBias === 'BULLISH') {
    flipAllowedDirection = 'BUY_ONLY';
    flipGuardReason = `Mikro M1–M15 transisi, selaras bias efektif BULLISH (${bullishCount}/6 TF) — Meja 4 FLIP siaga validasi AI Indikator`;
  } else if (effectiveBias === 'BEARISH') {
    flipAllowedDirection = 'SELL_ONLY';
    flipGuardReason = `Mikro M1–M15 transisi, selaras bias efektif BEARISH (${bearishCount}/6 TF) — Meja 4 FLIP siaga validasi AI Indikator`;
  } else {
    flipAllowedDirection = 'NONE';
    flipGuardReason = `M1–M15 belum dominan (Bull ${lowerBullVotes} vs Bear ${lowerBearVotes}) & Bias 6-TF ${effectiveBias}`;
  }

  // Macro H4/H1 ADX status is now CONTEXT & CAUTION ONLY — never a hard blocking gate waiting for H4 close!
  const macroGatePassed = tfH4.adxPassed || tfH1.adxPassed;
  const microGatePassed = tfM5.adxPassed || tfM1.adxPassed;
  const microMomentumStrong =
    workingMicroBias !== 'CHOPPY' &&
    microGatePassed &&
    (workingTimeframesAlignedCount >= 3 ||
      (workingTimeframesAlignedCount >= 2 && workingPassedCount >= 1));

  // Classify Active-Data Macro vs Micro Bias Combination
  const macroMicroAlignmentMode: ActiveMacroMicroBiasAlignment =
    effectiveBias === 'HOLD' || (consensusBias === 'CHOPPY' && workingMicroBias === 'CHOPPY')
      ? 'NEUTRAL'
      : macroBias !== 'CHOPPY' && effectiveBias !== macroBias
        ? 'COUNTER_SELECTIVE'
        : !macroGatePassed || macroBias === 'CHOPPY'
          ? 'MICRO_ACTIVE_LOW_MACRO'
          : 'ALIGNED';
  const selectiveScorePenalty = macroMicroAlignmentMode === 'COUNTER_SELECTIVE' ? 6 : 0;
  const macroMicroBiasSnapshot: ActiveMacroMicroBiasSnapshot = {
    macroBias,
    macroAdxStrong: macroGatePassed,
    microBias,
    microMomentumStrong,
    workingTimeframesAlignedCount,
    alignmentMode: macroMicroAlignmentMode,
    selectiveScorePenalty,
    cleanStructureOrPullbackMet:
      momentumPhase === 'PULLBACK' ||
      momentumPhase === 'EXPANSION' ||
      workingTimeframesAlignedCount >= 3,
    activeDirection: effectiveBias,
    summary:
      macroMicroAlignmentMode === 'ALIGNED'
        ? `SELARAS (${effectiveBias}): Makro H4/H1 (${macroBias}) & Mikro M30–M1 (${microBias}, ${workingTimeframesAlignedCount}/4 TF) sejalan — prioritas penuh.`
        : macroMicroAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO'
          ? `MIKRO AKTIF · MAKRO RENDAH (${effectiveBias}): ADX H4/H1 rendah (konteks kewaspadaan saja), Mikro M30–M1 (${workingTimeframesAlignedCount}/4 TF · Skor Kerja ${workingNormalizedScore}/100) diizinkan tanpa tunggu H4.`
          : macroMicroAlignmentMode === 'COUNTER_SELECTIVE'
            ? `KONFLIK SELEKTIF: Makro H4/H1 (${macroBias}) vs Mikro M30–M1 (${microBias}) — wajib struktur bersih/pullback & ambang +${selectiveScorePenalty} skor.`
            : `NETRAL: Data aktif belum membentuk arah konsisten (Bull ${bullishCount} vs Bear ${bearishCount}).`,
  };

  const diDiff = Number(Math.abs(plusDi14 - minusDi14).toFixed(2));
  const diDiffPrev = Number(Math.abs(plusDi14Prev - minusDi14Prev).toFixed(2));
  const adaptiveM1 = computeAdaptiveM1SlUsd(adxM1);

  // Dynamic OCO Base Distance using Blended 6-TF ADX * Session ATR Multiplier
  let rawBaseDist = DYNAMIC_BASE_OCO_MODERATE;
  if (adxBlended6Tf > 33 && (adxM15Slope > 0 || tfM5.adxSlope > 0)) {
    rawBaseDist = DYNAMIC_BASE_OCO_STRONG; // $1.25 — Strong 6-TF expansion momentum
  } else if (adxBlended6Tf >= 27) {
    rawBaseDist = DYNAMIC_BASE_OCO_MEDIUM; // $1.60 — Balanced multi-TF trending
  } else {
    rawBaseDist = DYNAMIC_BASE_OCO_MODERATE; // $2.10 — Moderate/pullback buffer
  }
  const baseDist = Number((rawBaseDist * activeCfg.atrMult).toFixed(2));

  // Phase-Driven Same-Direction Dual-Entry Leg Distances (LIMIT pullback vs STOP breakout)
  let limitLegDistanceUsd = baseDist;
  let stopLegDistanceUsd = baseDist;
  let priorityLeg: PriorityLeg = 'BALANCED';

  if (momentumPhase === 'EXPANSION') {
    stopLegDistanceUsd = Number((baseDist * 0.75).toFixed(2));
    limitLegDistanceUsd = Number((baseDist * 1.35).toFixed(2));
    priorityLeg = 'STOP';
  } else if (momentumPhase === 'PULLBACK') {
    limitLegDistanceUsd = Number((baseDist * 0.75).toFixed(2));
    stopLegDistanceUsd = Number((baseDist * 1.35).toFixed(2));
    priorityLeg = 'LIMIT';
  } else {
    // TRANSITION / CHOPPY: subtle tilt toward AI Auditor activeOrderMode
    if (orderMode === 'LIMIT') {
      limitLegDistanceUsd = Number((baseDist * 0.85).toFixed(2));
      stopLegDistanceUsd = Number((baseDist * 1.15).toFixed(2));
    } else {
      stopLegDistanceUsd = Number((baseDist * 0.85).toFixed(2));
      limitLegDistanceUsd = Number((baseDist * 1.15).toFixed(2));
    }
    priorityLeg = 'BALANCED';
  }

  // Backward-compatible aliases (stopLeg & limitLeg mapped cleanly)
  const buyStopDistanceUsd = stopLegDistanceUsd;
  const sellStopDistanceUsd = limitLegDistanceUsd;

  const dmsBias: DmsBias = consensusBias;

  // Balanced Early Ignition M1-M5: allows timely entry when price just ignited with M1+M5 DI alignment & rising ADX slope
  const earlyIgnitionQualified =
    effectiveBias !== 'HOLD' &&
    biasAlignmentStatus === 'ALIGNED' &&
    tfM1.dmsBias === effectiveBias &&
    tfM5.dmsBias === effectiveBias &&
    tfM1.diDiff >= 3.8 &&
    tfM5.diDiff >= 3.2 &&
    (tfM1.adxSlope > 0 || tfM5.adxSlope > 0) &&
    (tfM1.adx >= Math.max(16, activeCfg.adxM1 - 2) || tfM5.adx >= Math.max(16, activeCfg.adxM5 - 2)) &&
    (alignedCount >= 3 || workingTimeframesAlignedCount >= 3) &&
    Math.max(totalScore, workingNormalizedScore) >= Math.max(54, minScoreRequired - 8) &&
    (macroBias === effectiveBias || tfM15.dmsBias === effectiveBias);

  // Active-data entry qualification:
  // 1) ALIGNED: Macro+Micro aligned & totalScore >= minScoreRequired
  // 2) MICRO_ACTIVE_LOW_MACRO: Macro ADX H4/H1 low (caution context only) -> ALLOW if Micro M30-M1 is strong!
  // 3) COUNTER_SELECTIVE: Macro vs Micro opposite -> ALLOW selectively if stricter score (+6) & clean working alignment met!
  const effectiveScoreForGate =
    macroMicroAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO' && microMomentumStrong
      ? Math.max(totalScore, workingNormalizedScore)
      : macroMicroAlignmentMode === 'COUNTER_SELECTIVE' && microMomentumStrong
        ? Math.max(totalScore, workingNormalizedScore)
        : totalScore;
  const requiredScoreForMode = Math.min(90, minScoreRequired + selectiveScorePenalty);

  const microActiveLowMacroPassed =
    macroMicroAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO' &&
    effectiveBias !== 'HOLD' &&
    biasAlignmentStatus === 'ALIGNED' &&
    microMomentumStrong &&
    (totalScore >= Math.max(50, minScoreRequired - 12) || workingNormalizedScore >= minScoreRequired);

  const counterSelectivePassed =
    macroMicroAlignmentMode === 'COUNTER_SELECTIVE' &&
    effectiveBias !== 'HOLD' &&
    biasAlignmentStatus === 'ALIGNED' &&
    microMomentumStrong &&
    workingTimeframesAlignedCount >= 3 &&
    effectiveScoreForGate >= requiredScoreForMode;

  const standardGatesPassed =
    effectiveBias !== 'HOLD' &&
    biasAlignmentStatus === 'ALIGNED' &&
    microGatePassed &&
    dmsBias !== 'CHOPPY' &&
    ((macroMicroAlignmentMode === 'ALIGNED' && macroGatePassed && totalScore >= minScoreRequired) ||
      microActiveLowMacroPassed ||
      counterSelectivePassed);

  const earlyIgnitionActive = !standardGatesPassed && earlyIgnitionQualified;
  const earlyIgnitionReason = earlyIgnitionActive
    ? `EARLY IGNITION M1-M5 ${effectiveBias}: DI_Diff M1=${tfM1.diDiff.toFixed(1)} M5=${tfM5.diDiff.toFixed(1)} · Slope ADX naik · ${alignedCount}/6 TF selaras (Skor ${effectiveScoreForGate}/100)`
    : undefined;

  const topDown: TopDownMomentumSummary = {
    timeframes,
    totalScore,
    minScoreRequired,
    macroScore,
    midScore,
    microScore,
    macroGatePassed,
    microGatePassed,
    consensusBias,
    alignedCount,
    bullishCount,
    bearishCount,
    momentumPhase,
    phaseLabelId,
    flipAllowedDirection,
    flipGuardReason,
    adxBlended6Tf,
    diDiffWeighted6Tf,
    biasMandate,
    effectiveBias,
    biasAlignmentStatus,
    priorityLeg,
    ocoBracketPairLabel,
    macroMicroBias: macroMicroBiasSnapshot,
    earlyIgnitionActive,
    earlyIgnitionReason,
    autoAdaptedFromMandate,
  };

  // Active-Data 6-TF Top-Down + Macro/Micro Synergy + AI Bias Mandate + Balanced Early Ignition Entry Gate
  let entryAllowed = true;
  let antiFakeoutReason = autoAdaptedFromMandate
    ? `[AUTO-ADAPT REAL-TIME] Mandat ${autoAdaptedFromMandate} otomatis disesuaikan ke ${effectiveBias} (${ocoBracketPairLabel}): Skor ${effectiveScoreForGate}/${requiredScoreForMode} · ${alignedCount}/6 TF ${consensusBias} · Fase ${momentumPhase} (LIM $${limitLegDistanceUsd.toFixed(2)} / STP $${stopLegDistanceUsd.toFixed(2)})`
    : macroMicroAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO'
      ? `[MIKRO AKTIF · MAKRO RENDAH] OCO ${effectiveBias} (${ocoBracketPairLabel}) LOLOS TANPA TUNGGU H4: Mikro M30–M1 (${workingTimeframesAlignedCount}/4 TF · Skor Kerja ${workingNormalizedScore}/100) · Makro H4/H1 (${macroBias}) sebagai konteks kewaspadaan`
      : macroMicroAlignmentMode === 'COUNTER_SELECTIVE'
        ? `[SELEKTIF MAKRO vs MIKRO] OCO ${effectiveBias} (${ocoBracketPairLabel}) LOLOS SELEKTIF: Skor ${effectiveScoreForGate}/${requiredScoreForMode} (+${selectiveScorePenalty} selektif) · Makro ${macroBias} vs Mikro ${microBias} (${workingTimeframesAlignedCount}/4 TF)`
        : `OCO Searah Bias ${effectiveBias} (${ocoBracketPairLabel}) LOLOS: Skor ${totalScore}/${minScoreRequired} · ${alignedCount}/6 TF ${consensusBias} · Mandat AI ${biasMandate} · Fase ${momentumPhase} (LIM $${limitLegDistanceUsd.toFixed(2)} / STP $${stopLegDistanceUsd.toFixed(2)}) · ADX ${opStr}`;
  let antiFakeoutShortLabel = autoAdaptedFromMandate
    ? `AUTO-ADAPT ${effectiveBias} (${effectiveBias === 'BULLISH' ? 'BL+BS' : 'SL+SS'}) · SKOR ${effectiveScoreForGate}/100`
    : macroMicroAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO'
      ? `MIKRO AKTIF ${effectiveBias} (${effectiveBias === 'BULLISH' ? 'BL+BS' : 'SL+SS'}) · SKOR ${effectiveScoreForGate}/100`
      : macroMicroAlignmentMode === 'COUNTER_SELECTIVE'
        ? `SELEKTIF ${effectiveBias} (${effectiveBias === 'BULLISH' ? 'BL+BS' : 'SL+SS'}) · SKOR ${effectiveScoreForGate}/100`
        : `${effectiveBias} (${effectiveBias === 'BULLISH' ? 'BL+BS' : 'SL+SS'}) · SKOR ${totalScore}/100`;

  if (biasMandate === 'HOLD' && !autoAdaptedFromMandate) {
    entryAllowed = false;
    antiFakeoutReason = `[MANDAT BIAS AI AUDITOR] Sesi ditahan (HOLD) oleh AI Auditor Meja 7 — menunda pemasangan OCO & FLIP hingga impuls kuat / audit berikutnya`;
    antiFakeoutShortLabel = `TAHAN OCO: MANDAT AI AUDITOR HOLD`;
  } else if (biasAlignmentStatus === 'CONFLICT') {
    entryAllowed = false;
    antiFakeoutReason = `[KONFLIK BIAS AI vs 6-TF] AI Auditor menetapkan ${biasMandate}, namun Live Top-Down 6-TF mengarah ${consensusBias} (${alignedCount}/6 TF) — menahan OCO sampai selaras`;
    antiFakeoutShortLabel = `TAHAN OCO: KONFLIK ${biasMandate} vs 6-TF ${consensusBias}`;
  } else if (dmsBias === 'CHOPPY' || effectiveBias === 'HOLD') {
    entryAllowed = false;
    antiFakeoutReason = `[DSM 6-TF CHOPPY] Tahan OCO: Arah +DI/-DI antar TF aktif bertabrakan (Bull ${bullishCount} vs Bear ${bearishCount}, Diff rata2 ${diDiffWeighted6Tf.toFixed(1)})`;
    antiFakeoutShortLabel = `TAHAN OCO: DSM CHOPPY (${bullishCount}B/${bearishCount}S)`;
  } else if (earlyIgnitionActive) {
    entryAllowed = true;
    antiFakeoutReason = `[EARLY IGNITION M1-M5] OCO ${effectiveBias} (${ocoBracketPairLabel}) LOLOS DINI: ${earlyIgnitionReason}`;
    antiFakeoutShortLabel = `IGNITION ${effectiveBias} (${effectiveBias === 'BULLISH' ? 'BL+BS' : 'SL+SS'}) · SKOR ${effectiveScoreForGate}/100`;
  } else if (!microGatePassed) {
    entryAllowed = false;
    antiFakeoutReason = `[MIKRO M5/M1] Tahan OCO ${ocoBracketPairLabel}: M5 (${tfM5.adx.toFixed(1)} vs ${opStr}${tfM5.adxTarget}) & M1 (${tfM1.adx.toFixed(1)} vs ${opStr}${tfM1.adxTarget}) keduanya belum konfirmasi momentum aktif`;
    antiFakeoutShortLabel = `TAHAN ${modeTag}: MIKRO M5/M1 BELUM KONFIRMASI (${effectiveScoreForGate}/100)`;
  } else if (!standardGatesPassed) {
    const failedTfs = timeframes
      .filter((t) => !t.tfPassed)
      .map((t) => `${t.tf}(ADX ${t.adx.toFixed(0)}/${opStr}${t.adxTarget}, D ${t.diDiff.toFixed(1)}/${t.diffTarget})`)
      .slice(0, 3)
      .join(', ');
    entryAllowed = false;
    antiFakeoutReason =
      macroMicroAlignmentMode === 'COUNTER_SELECTIVE'
        ? `[SELEKTIF MAKRO vs MIKRO] Tahan OCO ${ocoBracketPairLabel}: Makro ${macroBias} vs Mikro ${microBias} butuh ≥3/4 TF kerja & Skor ${effectiveScoreForGate}/${requiredScoreForMode} (+${selectiveScorePenalty} selektif)`
        : macroMicroAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO'
          ? `[MIKRO AKTIF · MAKRO RENDAH] Tahan OCO ${ocoBracketPairLabel}: Makro H4/H1 rendah, namun Mikro M30–M1 belum cukup kuat (Skor Kerja ${workingNormalizedScore}/${minScoreRequired} · Selaras ${workingTimeframesAlignedCount}/4 TF)`
          : `[SKOR TOP-DOWN 6-TF] Tahan OCO ${ocoBracketPairLabel}: Skor ${totalScore}/100 < Min ${minScoreRequired} (Makro ${macroScore}/40 · Mid ${midScore}/30 · Mikro ${microScore}/30 · Lemah: ${failedTfs})`;
    antiFakeoutShortLabel = `TAHAN OCO: ${macroMicroAlignmentMode === 'COUNTER_SELECTIVE' ? 'SELEKTIF' : 'SKOR'} ${effectiveScoreForGate}/${requiredScoreForMode}`;
  }

  return {
    adxEffective: adxBlended6Tf,
    diDiff,
    diDiffPrev,
    dmsBias,
    topDown,
    ocoDistanceUsd: baseDist,
    buyStopDistanceUsd,
    sellStopDistanceUsd,
    limitLegDistanceUsd,
    stopLegDistanceUsd,
    priorityLeg,
    biasMandate,
    effectiveBias,
    biasAlignmentStatus,
    ocoBracketPairLabel,
    adaptiveSlUsd: adaptiveM1.slUsd,
    adaptiveSlTierLabel: adaptiveM1.tierLabel,
    orderMode,
    adxOperator,
    entryAllowed,
    antiFakeoutReason,
    antiFakeoutShortLabel,
  };
}

function computeWilderSeries(bars: OhlcBar[], period = 14): {
  adx: number;
  adxPrev: number;
  plusDi: number;
  plusDiPrev: number;
  minusDi: number;
  minusDiPrev: number;
} | null {
  if (bars.length < period * 2 + 3) {
    return null;
  }

  const trList: number[] = [];
  const plusDmList: number[] = [];
  const minusDmList: number[] = [];

  for (let i = 1; i < bars.length; i++) {
    const curr = bars[i];
    const prev = bars[i - 1];
    const highDiff = curr.high - prev.high;
    const lowDiff = prev.low - curr.low;

    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close)
    );
    const plusDm = highDiff > lowDiff && highDiff > 0 ? highDiff : 0;
    const minusDm = lowDiff > highDiff && lowDiff > 0 ? lowDiff : 0;

    trList.push(tr);
    plusDmList.push(plusDm);
    minusDmList.push(minusDm);
  }

  let smoothTr = 0;
  let smoothPlusDm = 0;
  let smoothMinusDm = 0;

  for (let i = 0; i < period; i++) {
    smoothTr += trList[i];
    smoothPlusDm += plusDmList[i];
    smoothMinusDm += minusDmList[i];
  }

  const dxValues: number[] = [];
  let prevPlusDi = 20;
  let prevMinusDi = 20;
  let lastPlusDi = 20;
  let lastMinusDi = 20;

  let adxSmoothTr = smoothTr;
  let adxSmoothPlus = smoothPlusDm;
  let adxSmoothMinus = smoothMinusDm;

  for (let i = period; i < trList.length; i++) {
    adxSmoothTr = adxSmoothTr - adxSmoothTr / period + trList[i];
    adxSmoothPlus = adxSmoothPlus - adxSmoothPlus / period + plusDmList[i];
    adxSmoothMinus = adxSmoothMinus - adxSmoothMinus / period + minusDmList[i];

    const plusDi = adxSmoothTr > 0 ? (adxSmoothPlus / adxSmoothTr) * 100 : 0;
    const minusDi = adxSmoothTr > 0 ? (adxSmoothMinus / adxSmoothTr) * 100 : 0;
    const diSum = plusDi + minusDi;
    const dx = diSum > 0 ? (Math.abs(plusDi - minusDi) / diSum) * 100 : 0;

    dxValues.push(dx);
    prevPlusDi = lastPlusDi;
    prevMinusDi = lastMinusDi;
    lastPlusDi = plusDi;
    lastMinusDi = minusDi;
  }

  if (dxValues.length === 0) return null;

  let adx = dxValues[0];
  let prevAdx = dxValues[0];

  if (dxValues.length < period) {
    adx = dxValues.reduce((sum, v) => sum + v, 0) / dxValues.length;
    prevAdx =
      dxValues.length > 1
        ? dxValues.slice(0, -1).reduce((sum, v) => sum + v, 0) / (dxValues.length - 1)
        : adx;
  } else {
    adx = dxValues.slice(0, period).reduce((sum, v) => sum + v, 0) / period;
    prevAdx = adx;
    for (let i = period; i < dxValues.length; i++) {
      prevAdx = adx;
      adx = (adx * (period - 1) + dxValues[i]) / period;
    }
  }

  return {
    adx: Number(adx.toFixed(2)),
    adxPrev: Number(prevAdx.toFixed(2)),
    plusDi: Number(lastPlusDi.toFixed(2)),
    plusDiPrev: Number(prevPlusDi.toFixed(2)),
    minusDi: Number(lastMinusDi.toFixed(2)),
    minusDiPrev: Number(prevMinusDi.toFixed(2)),
  };
}

/**
 * Helper kompatibilitas ADX(14) H4 via computeWilderSeries.
 */
function computeWilderH4Indicators(bars: OhlcBar[], period = 14) {
  return computeWilderSeries(bars, period);
}

async function fetchLiveSpotAndChange(): Promise<{
  price: number;
  bid: number;
  ask: number;
  spread: number;
  changePct: number;
  source: string;
}> {
  const now = Date.now();
  if (now < cachedGoldSpot.expiresAt && cachedGoldSpot.bid > 100) {
    return {
      price: cachedGoldSpot.price,
      bid: cachedGoldSpot.bid,
      ask: cachedGoldSpot.ask,
      spread: cachedGoldSpot.spread,
      changePct: cachedGoldSpot.changePct,
      source: cachedGoldSpot.source,
    };
  }

  let bid = 0;
  let ask = 0;
  let price = 0;
  let spread = 0.2;
  let changePct = cachedGoldSpot.changePct;
  let source = cachedGoldSpot.source;

  // 1. Primary Live Spot BBO Feed: Swissquote Real-Time XAU/USD Bid/Ask
  try {
    const sqRes = await fetch(
      'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD',
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2500),
      }
    );
    if (sqRes.ok) {
      const sqJson = await sqRes.json();
      const venues = Array.isArray(sqJson) ? sqJson : [];
      let chosenBid = 0;
      let chosenAsk = 0;
      let bestSpread = Infinity;

      for (const v of venues) {
        const prices = Array.isArray(v?.spreadProfilePrices) ? v.spreadProfilePrices : [];
        for (const p of prices) {
          const b = Number(p?.bid);
          const a = Number(p?.ask);
          if (Number.isFinite(b) && Number.isFinite(a) && b > 100 && a >= b) {
            const sp = a - b;
            const profile = String(p?.spreadProfile || '').toLowerCase();
            // Prefer prime/standard tightest valid retail/raw BBO quote
            if (profile === 'standard' || sp < bestSpread) {
              bestSpread = sp;
              chosenBid = b;
              chosenAsk = a;
              if (profile === 'standard') break;
            }
          }
        }
        if (chosenBid > 100 && bestSpread < 1.5) break;
      }

      if (chosenBid > 100 && chosenAsk >= chosenBid) {
        bid = Number(chosenBid.toFixed(2));
        ask = Number(chosenAsk.toFixed(2));
        spread = Number(Math.max(0.01, ask - bid).toFixed(2));
        price = Number(((bid + ask) / 2).toFixed(2));
        source = 'Swissquote Live BBO Spot';
      }
    }
  } catch {
    // Fallback to Gold-API / Coinbase below
  }

  // 2. Fallback Live Spot Feed: Gold-API
  if (bid <= 100) {
    try {
      const res = await fetch('https://api.gold-api.com/price/XAU', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) {
        const json = await res.json();
        const parsed = Number(json?.price);
        if (Number.isFinite(parsed) && parsed > 100) {
          price = Number(parsed.toFixed(2));
          bid = Number((price - 0.1).toFixed(2));
          ask = Number((price + 0.1).toFixed(2));
          spread = 0.2;
          source = 'Gold-API Live Spot';
        }
      }
    } catch {
      // Fallback below
    }
  }

  // 3. Secondary Fallback Live Spot Feed: Coinbase XAU-USD
  if (bid <= 100) {
    try {
      const cbRes = await fetch('https://api.coinbase.com/v2/prices/XAU-USD/spot', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2000),
      });
      if (cbRes.ok) {
        const cbJson = await cbRes.json();
        const parsed = Number(cbJson?.data?.amount);
        if (Number.isFinite(parsed) && parsed > 100) {
          price = Number(parsed.toFixed(2));
          bid = Number((price - 0.1).toFixed(2));
          ask = Number((price + 0.1).toFixed(2));
          spread = 0.2;
          source = 'Coinbase XAU-USD Spot';
        }
      }
    } catch {
      // Quiet fallback
    }
  }

  // 4. Daily % change from Yahoo GC=F (never overwrites live spot price when spot succeeded)
  if (changePct === 0 || bid <= 100) {
    try {
      const yfRes = await fetch(
        'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=15m&range=1d',
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(2200),
        }
      );
      if (yfRes.ok) {
        const yfJson = await yfRes.json();
        const meta = yfJson?.chart?.result?.[0]?.meta;
        const mPrice = Number(meta?.regularMarketPrice);
        const prev = Number(meta?.chartPreviousClose || meta?.previousClose);
        if (bid <= 100 && Number.isFinite(mPrice) && mPrice > 100) {
          price = Number(mPrice.toFixed(2));
          bid = Number((price - 0.1).toFixed(2));
          ask = Number((price + 0.1).toFixed(2));
          spread = 0.2;
          source = 'Yahoo GC=F Fallback';
        }
        if (Number.isFinite(mPrice) && Number.isFinite(prev) && prev > 0) {
          changePct = Number((((mPrice - prev) / prev) * 100).toFixed(2));
        }
      }
    } catch {
      // Quiet fallback
    }
  }

  if (bid > 100) {
    cachedGoldSpot = {
      expiresAt: now + 2500, // 2.5-second live spot cache for rapid momentum detection
      price,
      bid,
      ask,
      spread,
      changePct,
      source,
    };
  }

  return {
    price: cachedGoldSpot.price,
    bid: cachedGoldSpot.bid,
    ask: cachedGoldSpot.ask,
    spread: cachedGoldSpot.spread,
    changePct: cachedGoldSpot.changePct,
    source: cachedGoldSpot.source,
  };
}

async function fetchUsdIdrRate(): Promise<number> {
  const now = Date.now();
  if (now < cachedFxRate.expiresAt) {
    return cachedFxRate.usdIdr;
  }
  try {
    const fxRes = await fetch('https://open.er-api.com/v6/latest/USD', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });
    if (fxRes.ok) {
      const fxJson = await fxRes.json();
      const idr = Number(fxJson?.rates?.IDR);
      if (Number.isFinite(idr) && idr > 5000) {
        cachedFxRate = {
          expiresAt: now + 5 * 60 * 1000,
          usdIdr: Math.round(idr),
        };
      }
    }
  } catch {
    // Keep cached rate
  }
  return cachedFxRate.usdIdr;
}

function aggregateOhlcBars(bars: OhlcBar[], factor: number): OhlcBar[] {
  if (factor <= 1 || bars.length < factor) return bars;
  const out: OhlcBar[] = [];
  for (let i = 0; i + factor <= bars.length; i += factor) {
    const slice = bars.slice(i, i + factor);
    let high = slice[0].high;
    let low = slice[0].low;
    for (let j = 1; j < slice.length; j++) {
      if (slice[j].high > high) high = slice[j].high;
      if (slice[j].low < low) low = slice[j].low;
    }
    out.push({
      open: slice[0].open,
      high,
      low,
      close: slice[slice.length - 1].close,
      timeSec: slice[0].timeSec,
    });
  }
  return out;
}

function computeAtr14FromBars(bars: OhlcBar[], fallbackUsd: number): number {
  if (!bars || bars.length < 15) return Number(fallbackUsd.toFixed(2));
  const slice = bars.slice(-40);
  const trs: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    const h = slice[i].high;
    const l = slice[i].low;
    const prevC = slice[i - 1].close;
    const tr = Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC));
    if (Number.isFinite(tr) && tr > 0) trs.push(tr);
  }
  if (trs.length < 5) return Number(fallbackUsd.toFixed(2));
  const window = trs.slice(-14);
  const avg = window.reduce((a, b) => a + b, 0) / window.length;
  return Number(Math.max(0.15, Math.min(25, avg)).toFixed(2));
}

function computeBasisNormalizedSwingOffsets(
  bars: OhlcBar[],
  lookback: number,
  fallbackHigh: number,
  fallbackLow: number
): { highOffset: number; lowOffset: number; hasStructure: boolean } {
  if (!bars || bars.length < 6) {
    return {
      highOffset: Number(fallbackHigh.toFixed(2)),
      lowOffset: Number(fallbackLow.toFixed(2)),
      hasStructure: false,
    };
  }
  const window = bars.slice(-Math.max(8, lookback));
  const lastClose = window[window.length - 1].close;
  if (!Number.isFinite(lastClose) || lastClose <= 0) {
    return {
      highOffset: Number(fallbackHigh.toFixed(2)),
      lowOffset: Number(fallbackLow.toFixed(2)),
      hasStructure: false,
    };
  }

  const fractalHighOffsets: number[] = [];
  const fractalLowOffsets: number[] = [];
  for (let i = 1; i < window.length - 1; i++) {
    const prev = window[i - 1];
    const curr = window[i];
    const next = window[i + 1];
    if (curr.high >= prev.high && curr.high >= next.high) {
      const d = curr.high - lastClose;
      if (d >= 0.25 && d <= 25) fractalHighOffsets.push(d);
    }
    if (curr.low <= prev.low && curr.low <= next.low) {
      const d = lastClose - curr.low;
      if (d >= 0.25 && d <= 25) fractalLowOffsets.push(d);
    }
  }

  // Fallback to recent candle extreme rejection wicks if no 3-bar pivot sits on that side
  const recentHighDiff = Math.max(...window.slice(-10).map((b) => b.high)) - lastClose;
  const recentLowDiff = lastClose - Math.min(...window.slice(-10).map((b) => b.low));

  const highOffset =
    fractalHighOffsets.length > 0
      ? Math.min(...fractalHighOffsets)
      : recentHighDiff >= 0.25 && recentHighDiff <= 25
        ? recentHighDiff
        : fallbackHigh;
  const lowOffset =
    fractalLowOffsets.length > 0
      ? Math.min(...fractalLowOffsets)
      : recentLowDiff >= 0.25 && recentLowDiff <= 25
        ? recentLowDiff
        : fallbackLow;

  return {
    highOffset: Number(Math.max(0.25, Math.min(25, highOffset)).toFixed(2)),
    lowOffset: Number(Math.max(0.25, Math.min(25, lowOffset)).toFixed(2)),
    hasStructure: fractalHighOffsets.length > 0 || fractalLowOffsets.length > 0,
  };
}

let cachedPrecisionBarsSnapshot: {
  atrM1: number;
  atrM5: number;
  atrM15: number;
  swingHighOffsetM1: number;
  swingLowOffsetM1: number;
  swingHighOffsetM5: number;
  swingLowOffsetM5: number;
  swingHighOffsetM15: number;
  swingLowOffsetM15: number;
  swingHighOffsetH1: number;
  swingLowOffsetH1: number;
  hasM1: boolean;
  hasM5: boolean;
  hasM15: boolean;
} = {
  atrM1: 0.65,
  atrM5: 1.45,
  atrM15: 2.85,
  swingHighOffsetM1: 0.95,
  swingLowOffsetM1: 0.95,
  swingHighOffsetM5: 1.85,
  swingLowOffsetM5: 1.65,
  swingHighOffsetM15: 3.1,
  swingLowOffsetM15: 2.9,
  swingHighOffsetH1: 6.2,
  swingLowOffsetH1: 6.2,
  hasM1: false,
  hasM5: false,
  hasM15: false,
};

interface WilderBarMetric {
  adx: number;
  adxSlope: number;
  plusDi: number;
  minusDi: number;
  diDiff: number;
}

let cachedStructureBars: Record<StructureTimeframeKey, OhlcBar[]> & { atrH1: number } = {
  H1: [],
  M15: [],
  M5: [],
  M1: [],
  atrH1: 6.2,
};

function computeWilderAdxDmsBarSeries(bars: OhlcBar[], period = 14): WilderBarMetric[] {
  const n = bars.length;
  const out: WilderBarMetric[] = Array.from({ length: n }, () => ({
    adx: 18,
    adxSlope: 0,
    plusDi: 20,
    minusDi: 20,
    diDiff: 0,
  }));
  if (n < period + 2) return out;

  const trList: number[] = new Array(n).fill(0);
  const plusDmList: number[] = new Array(n).fill(0);
  const minusDmList: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const curr = bars[i];
    const prev = bars[i - 1];
    const highDiff = curr.high - prev.high;
    const lowDiff = prev.low - curr.low;
    trList[i] = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close)
    );
    plusDmList[i] = highDiff > lowDiff && highDiff > 0 ? highDiff : 0;
    minusDmList[i] = lowDiff > highDiff && lowDiff > 0 ? lowDiff : 0;
  }

  let smoothTr = 0;
  let smoothPlus = 0;
  let smoothMinus = 0;
  for (let i = 1; i <= period; i++) {
    smoothTr += trList[i];
    smoothPlus += plusDmList[i];
    smoothMinus += minusDmList[i];
  }

  const dxHistory: number[] = [];
  let prevAdx = 18;
  let adxInitialized = false;

  for (let i = period; i < n; i++) {
    if (i > period) {
      smoothTr = smoothTr - smoothTr / period + trList[i];
      smoothPlus = smoothPlus - smoothPlus / period + plusDmList[i];
      smoothMinus = smoothMinus - smoothMinus / period + minusDmList[i];
    }
    const plusDi = smoothTr > 0 ? (smoothPlus / smoothTr) * 100 : 20;
    const minusDi = smoothTr > 0 ? (smoothMinus / smoothTr) * 100 : 20;
    const diSum = plusDi + minusDi;
    const dx = diSum > 0 ? (Math.abs(plusDi - minusDi) / diSum) * 100 : 0;
    dxHistory.push(dx);

    let currAdx = dx;
    if (!adxInitialized) {
      if (dxHistory.length >= period) {
        currAdx = dxHistory.slice(0, period).reduce((s, v) => s + v, 0) / period;
        prevAdx = currAdx;
        adxInitialized = true;
      } else {
        currAdx = dxHistory.reduce((s, v) => s + v, 0) / dxHistory.length;
        prevAdx = dxHistory.length > 1 ? out[i - 1].adx : currAdx;
      }
    } else {
      currAdx = (prevAdx * (period - 1) + dx) / period;
    }

    const slope = currAdx - prevAdx;
    out[i] = {
      adx: Number(currAdx.toFixed(2)),
      adxSlope: Number(slope.toFixed(2)),
      plusDi: Number(plusDi.toFixed(2)),
      minusDi: Number(minusDi.toFixed(2)),
      diDiff: Number(Math.abs(plusDi - minusDi).toFixed(2)),
    };
    prevAdx = currAdx;
  }

  return out;
}

function analyzeTimeframeMarketStructure(params: {
  bars: OhlcBar[];
  tf: StructureTimeframeKey;
  atrUsd: number;
  spotPrice: number;
}): { snapshot: TimeframeStructureSnapshot; zones: MarketStructureZone[] } {
  const { tf, spotPrice } = params;
  const rawBars = params.bars.length > 140 ? params.bars.slice(-140) : params.bars;
  if (rawBars.length < 18) {
    return { snapshot: buildDefaultTimeframeStructure(tf), zones: [] };
  }

  const lastIdx = rawBars.length - 1;
  const lastClose = rawBars[lastIdx].close;
  const refSpot = spotPrice > 100 ? spotPrice : lastClose;
  const spotOffset = lastClose > 100 ? refSpot - lastClose : 0;
  const adj = (p: number) => Number((p + spotOffset).toFixed(2));
  const atr = Math.max(0.35, Number.isFinite(params.atrUsd) && params.atrUsd > 0 ? params.atrUsd : computeAtr14FromBars(rawBars, 1.5));
  const series = computeWilderAdxDmsBarSeries(rawBars, 14);
  const latestMetric = series[lastIdx];

  // 1. Detect confirmed fractal swing highs & lows (5-bar primary, 3-bar fallback if sparse)
  const extractRawSwings = (win: number) => {
    const raw: Array<{ idx: number; kind: 'HIGH' | 'LOW'; price: number }> = [];
    for (let i = win; i <= lastIdx - win; i++) {
      let isHigh = true;
      let isLow = true;
      let strictlyHigher = false;
      let strictlyLower = false;
      for (let k = i - win; k <= i + win; k++) {
        if (k === i) continue;
        if (rawBars[i].high < rawBars[k].high) isHigh = false;
        if (rawBars[i].high > rawBars[k].high) strictlyHigher = true;
        if (rawBars[i].low > rawBars[k].low) isLow = false;
        if (rawBars[i].low < rawBars[k].low) strictlyLower = true;
      }
      if (isHigh && strictlyHigher) {
        raw.push({ idx: i, kind: 'HIGH', price: rawBars[i].high });
      } else if (isLow && strictlyLower) {
        raw.push({ idx: i, kind: 'LOW', price: rawBars[i].low });
      }
    }
    // Enforce alternating High/Low sequence (keep most extreme when consecutive same kind)
    const alternating: Array<{ idx: number; kind: 'HIGH' | 'LOW'; price: number }> = [];
    for (const p of raw) {
      const prev = alternating[alternating.length - 1];
      if (!prev) {
        alternating.push(p);
      } else if (prev.kind === p.kind) {
        if ((p.kind === 'HIGH' && p.price >= prev.price) || (p.kind === 'LOW' && p.price <= prev.price)) {
          alternating[alternating.length - 1] = p;
        }
      } else {
        alternating.push(p);
      }
    }
    return alternating;
  };

  let alternatingSwings = extractRawSwings(2);
  if (alternatingSwings.length < 4) {
    alternatingSwings = extractRawSwings(1);
  }

  // 2. Sequential HH / HL / LH / LL / EQH / EQL classification
  const eqTol = Math.max(0.25, atr * 0.22);
  let prevHighPrice: number | null = null;
  let prevLowPrice: number | null = null;
  const labeledSwings: Array<SwingStructurePivot & { idx: number; rawPrice: number }> = [];

  for (const sw of alternatingSwings) {
    const m = series[sw.idx] || latestMetric;
    let label: SwingPivotLabel;
    if (sw.kind === 'HIGH') {
      if (prevHighPrice === null) {
        label = m.plusDi >= m.minusDi ? 'HH' : 'LH';
      } else if (sw.price > prevHighPrice + eqTol) {
        label = 'HH';
      } else if (sw.price < prevHighPrice - eqTol) {
        label = 'LH';
      } else {
        label = 'EQH';
      }
      prevHighPrice = sw.price;
    } else {
      if (prevLowPrice === null) {
        label = m.plusDi >= m.minusDi ? 'HL' : 'LL';
      } else if (sw.price > prevLowPrice + eqTol) {
        label = 'HL';
      } else if (sw.price < prevLowPrice - eqTol) {
        label = 'LL';
      } else {
        label = 'EQL';
      }
      prevLowPrice = sw.price;
    }
    labeledSwings.push({
      idx: sw.idx,
      rawPrice: sw.price,
      label,
      kind: sw.kind,
      price: adj(sw.price),
      barsAgo: Math.max(0, lastIdx - sw.idx),
      adxAtPivot: m.adx,
      diDiffAtPivot: m.diDiff,
    });
  }

  const recentPivots: SwingStructurePivot[] = labeledSwings.slice(-6).map(({ idx: _i, rawPrice: _r, ...p }) => p);
  const sequenceLabel =
    recentPivots.length > 0 ? recentPivots.map((p) => p.label).join(' → ') : 'Belum ada pivot terkonfirmasi';

  const recentHighs = labeledSwings.filter((p) => p.kind === 'HIGH');
  const recentLows = labeledSwings.filter((p) => p.kind === 'LOW');
  const lastSwingHighItem = recentHighs.length > 0 ? recentHighs[recentHighs.length - 1] : null;
  const lastSwingLowItem = recentLows.length > 0 ? recentLows[recentLows.length - 1] : null;

  let swingSequence: SwingSequenceState = 'MIXED';
  if (lastSwingHighItem && lastSwingLowItem) {
    const bullHigh = lastSwingHighItem.label === 'HH' || lastSwingHighItem.label === 'EQH';
    const bullLow = lastSwingLowItem.label === 'HL' || lastSwingLowItem.label === 'EQL';
    const bearHigh = lastSwingHighItem.label === 'LH' || lastSwingHighItem.label === 'EQH';
    const bearLow = lastSwingLowItem.label === 'LL' || lastSwingLowItem.label === 'EQL';
    if (bullHigh && bullLow && (lastSwingHighItem.label === 'HH' || lastSwingLowItem.label === 'HL')) {
      swingSequence = 'HH_HL';
    } else if (bearHigh && bearLow && (lastSwingHighItem.label === 'LH' || lastSwingLowItem.label === 'LL')) {
      swingSequence = 'LH_LL';
    }
  }

  // 3. ADX/DMS-validated BOS / CHoCH + RBS / SBR role-reversal zones
  let trendStructure: TrendStructureState = 'RANGE';
  let lastBosPrice: number | null = null;
  let lastChochPrice: number | null = null;
  let runningDir: 'BULL' | 'BEAR' | 'NONE' =
    swingSequence === 'HH_HL' ? 'BULL' : swingSequence === 'LH_LL' ? 'BEAR' : 'NONE';

  interface RawZoneCandidate {
    kind: StructureZoneKind;
    side: 'DEMAND' | 'SUPPLY';
    rawLow: number;
    rawHigh: number;
    departureIdx: number;
    adxAtBreak: number;
    diDiffAtBreak: number;
  }
  const rawZoneCandidates: RawZoneCandidate[] = [];
  const srBand = Math.max(0.35, Math.min(1.85, atr * 0.28));

  const scanStart = Math.max(15, lastIdx - 65);
  const brokenHighIds = new Set<number>();
  const brokenLowIds = new Set<number>();

  for (let i = scanStart; i <= lastIdx; i++) {
    const bar = rawBars[i];
    const m = series[i];
    // Find latest confirmed swing high/low strictly before bar i
    let refHigh: (SwingStructurePivot & { idx: number; rawPrice: number }) | null = null;
    let refLow: (SwingStructurePivot & { idx: number; rawPrice: number }) | null = null;
    for (let s = labeledSwings.length - 1; s >= 0; s--) {
      const sw = labeledSwings[s];
      if (sw.idx >= i - 1) continue;
      if (sw.kind === 'HIGH' && !refHigh) refHigh = sw;
      if (sw.kind === 'LOW' && !refLow) refLow = sw;
      if (refHigh && refLow) break;
    }

    const bullBreakValid =
      refHigh &&
      !brokenHighIds.has(refHigh.idx) &&
      bar.close > refHigh.rawPrice + 0.05 &&
      m.plusDi > m.minusDi &&
      (m.adx >= 17 || m.diDiff >= 2.2);

    if (bullBreakValid && refHigh) {
      brokenHighIds.add(refHigh.idx);
      const isChoch = runningDir === 'BEAR';
      trendStructure = isChoch ? 'CHOCH_BULL' : 'BOS_BULL';
      runningDir = 'BULL';
      if (isChoch) {
        lastChochPrice = adj(refHigh.rawPrice);
      } else {
        lastBosPrice = adj(refHigh.rawPrice);
      }
      rawZoneCandidates.push({
        kind: 'RBS',
        side: 'DEMAND',
        rawLow: refHigh.rawPrice - srBand,
        rawHigh: refHigh.rawPrice + srBand * 0.65,
        departureIdx: i,
        adxAtBreak: m.adx,
        diDiffAtBreak: m.diDiff,
      });
    }

    const bearBreakValid =
      refLow &&
      !brokenLowIds.has(refLow.idx) &&
      bar.close < refLow.rawPrice - 0.05 &&
      m.minusDi > m.plusDi &&
      (m.adx >= 17 || m.diDiff >= 2.2);

    if (bearBreakValid && refLow) {
      brokenLowIds.add(refLow.idx);
      const isChoch = runningDir === 'BULL';
      trendStructure = isChoch ? 'CHOCH_BEAR' : 'BOS_BEAR';
      runningDir = 'BEAR';
      if (isChoch) {
        lastChochPrice = adj(refLow.rawPrice);
      } else {
        lastBosPrice = adj(refLow.rawPrice);
      }
      rawZoneCandidates.push({
        kind: 'SBR',
        side: 'SUPPLY',
        rawLow: refLow.rawPrice - srBand * 0.65,
        rawHigh: refLow.rawPrice + srBand,
        departureIdx: i,
        adxAtBreak: m.adx,
        diDiffAtBreak: m.diDiff,
      });
    }
  }

  // Smooth fallback if swing sequence clearly formed HH_HL or LH_LL with live DMS confirmation
  if (trendStructure === 'RANGE') {
    if (swingSequence === 'HH_HL' && latestMetric.plusDi > latestMetric.minusDi && latestMetric.diDiff >= 1.8) {
      trendStructure = 'BOS_BULL';
    } else if (swingSequence === 'LH_LL' && latestMetric.minusDi > latestMetric.plusDi && latestMetric.diDiff >= 1.8) {
      trendStructure = 'BOS_BEAR';
    }
  }

  // Protected HL (uptrend invalidation) or Protected LH (downtrend invalidation)
  let protectedLevelPrice: number | null = null;
  let protectedLevelLabel: 'HL' | 'LH' | null = null;
  const isUptrend =
    trendStructure === 'BOS_BULL' || trendStructure === 'CHOCH_BULL' || swingSequence === 'HH_HL';
  const isDowntrend =
    trendStructure === 'BOS_BEAR' || trendStructure === 'CHOCH_BEAR' || swingSequence === 'LH_LL';
  if (isUptrend) {
    const hlPivot = [...recentLows].reverse().find((p) => p.label === 'HL') || lastSwingLowItem;
    if (hlPivot) {
      protectedLevelPrice = hlPivot.price;
      protectedLevelLabel = 'HL';
    }
  } else if (isDowntrend) {
    const lhPivot = [...recentHighs].reverse().find((p) => p.label === 'LH') || lastSwingHighItem;
    if (lhPivot) {
      protectedLevelPrice = lhPivot.price;
      protectedLevelLabel = 'LH';
    }
  }

  // 4. Base-Pattern Detection: RBR (Demand), DBD (Supply), DBR (Demand), RBD (Supply)
  const baseScanStart = Math.max(16, lastIdx - 75);
  for (let bStart = baseScanStart; bStart <= lastIdx - 3; bStart++) {
    let bEnd = bStart;
    let baseHigh = rawBars[bStart].high;
    let baseLow = rawBars[bStart].low;
    // Check if bStart is a tight base candle
    const firstBody = Math.abs(rawBars[bStart].close - rawBars[bStart].open);
    if (firstBody > atr * 0.7 || rawBars[bStart].high - rawBars[bStart].low > atr * 1.2) continue;

    while (bEnd + 1 <= Math.min(bStart + 3, lastIdx - 2)) {
      const nb = rawBars[bEnd + 1];
      const nbBody = Math.abs(nb.close - nb.open);
      const nextHigh = Math.max(baseHigh, nb.high);
      const nextLow = Math.min(baseLow, nb.low);
      if (nbBody <= atr * 0.7 && nextHigh - nextLow <= atr * 1.45) {
        bEnd++;
        baseHigh = nextHigh;
        baseLow = nextLow;
      } else {
        break;
      }
    }

    // Leg-1 (Approach): 1-3 bars prior to bStart
    const leg1Start = Math.max(1, bStart - 3);
    const leg1Move = rawBars[bStart - 1].close - rawBars[leg1Start].open;
    const leg1IsRally = leg1Move >= atr * 0.5;
    const leg1IsDrop = leg1Move <= -atr * 0.5;
    if (!leg1IsRally && !leg1IsDrop) continue;

    // Leg-2 (Departure): 1-2 bars after bEnd
    const depEnd = Math.min(lastIdx, bEnd + 2);
    const depBar1 = rawBars[bEnd + 1];
    const depEndBar = rawBars[depEnd];
    const depMetric = series[depEnd];
    const depMove = depEndBar.close - rawBars[bEnd].close;

    const bullDeparture =
      depEndBar.close > baseHigh + atr * 0.12 &&
      depMove >= atr * 0.7 &&
      depBar1.close >= depBar1.open &&
      depMetric.plusDi > depMetric.minusDi &&
      (depMetric.adx >= 16 || depMetric.adxSlope >= 0) &&
      depMetric.diDiff >= 1.8;

    const bearDeparture =
      depEndBar.close < baseLow - atr * 0.12 &&
      depMove <= -atr * 0.7 &&
      depBar1.close <= depBar1.open &&
      depMetric.minusDi > depMetric.plusDi &&
      (depMetric.adx >= 16 || depMetric.adxSlope >= 0) &&
      depMetric.diDiff >= 1.8;

    if (bullDeparture) {
      rawZoneCandidates.push({
        kind: leg1IsRally ? 'RBR' : 'DBR',
        side: 'DEMAND',
        rawLow: baseLow,
        rawHigh: baseHigh,
        departureIdx: depEnd,
        adxAtBreak: depMetric.adx,
        diDiffAtBreak: depMetric.diDiff,
      });
      bStart = bEnd + 1;
    } else if (bearDeparture) {
      rawZoneCandidates.push({
        kind: leg1IsDrop ? 'DBD' : 'RBD',
        side: 'SUPPLY',
        rawLow: baseLow,
        rawHigh: baseHigh,
        departureIdx: depEnd,
        adxAtBreak: depMetric.adx,
        diDiffAtBreak: depMetric.diDiff,
      });
      bStart = bEnd + 1;
    }
  }

  // 5. Evaluate Freshness (FRESH / TESTED / BROKEN), spot-normalize, score, & deduplicate
  const tfWeightBonus = tf === 'H1' ? 22 : tf === 'M15' ? 16 : tf === 'M5' ? 10 : 6;
  const evaluatedZones: MarketStructureZone[] = [];

  for (let idx = 0; idx < rawZoneCandidates.length; idx++) {
    const c = rawZoneCandidates[idx];
    let status: StructureZoneStatus = 'FRESH';
    const breakTol = Math.max(0.15, atr * 0.12);

    for (let j = c.departureIdx + 1; j <= lastIdx; j++) {
      const bj = rawBars[j];
      if (c.side === 'DEMAND') {
        if (bj.close < c.rawLow - breakTol) {
          status = 'BROKEN';
          break;
        }
        if (bj.low <= c.rawHigh) {
          status = 'TESTED';
        }
      } else {
        if (bj.close > c.rawHigh + breakTol) {
          status = 'BROKEN';
          break;
        }
        if (bj.high >= c.rawLow) {
          status = 'TESTED';
        }
      }
    }

    if (status === 'BROKEN') continue;

    const zoneLow = adj(Math.min(c.rawLow, c.rawHigh));
    const zoneHigh = adj(Math.max(c.rawLow, c.rawHigh));
    const midPrice = Number(((zoneLow + zoneHigh) / 2).toFixed(2));
    const distanceUsd =
      refSpot >= zoneLow && refSpot <= zoneHigh
        ? 0
        : Number(Math.min(Math.abs(refSpot - zoneLow), Math.abs(refSpot - zoneHigh)).toFixed(2));
    const freshBonus = status === 'FRESH' ? 28 : 12;
    const adxScore = Math.min(25, c.adxAtBreak * 0.85);
    const diffScore = Math.min(20, c.diDiffAtBreak * 2.1);
    const kindBonus = c.kind === 'RBS' || c.kind === 'SBR' || c.kind === 'RBR' || c.kind === 'DBD' ? 5 : 3;
    const strengthScore = Math.round(Math.max(10, Math.min(100, tfWeightBonus + freshBonus + adxScore + diffScore + kindBonus)));
    const barsAgo = Math.max(0, lastIdx - c.departureIdx);

    const candidateZone: MarketStructureZone = {
      id: `${tf}-${c.kind}-${c.departureIdx}-${idx}`,
      kind: c.kind,
      side: c.side,
      timeframe: tf,
      zoneLow,
      zoneHigh,
      midPrice,
      distanceUsd,
      status,
      adxAtBreak: c.adxAtBreak,
      diDiffAtBreak: c.diDiffAtBreak,
      strengthScore,
      barsAgo,
    };

    // Deduplicate overlapping zones of same side on same TF (keep fresher / stronger)
    const overlapIdx = evaluatedZones.findIndex(
      (z) =>
        z.side === candidateZone.side &&
        Math.abs(z.midPrice - candidateZone.midPrice) <= Math.max(0.75, atr * 0.55)
    );
    if (overlapIdx >= 0) {
      const existing = evaluatedZones[overlapIdx];
      if (
        (candidateZone.status === 'FRESH' && existing.status !== 'FRESH') ||
        candidateZone.strengthScore > existing.strengthScore
      ) {
        evaluatedZones[overlapIdx] = candidateZone;
      }
    } else {
      evaluatedZones.push(candidateZone);
    }
  }

  const snapshot: TimeframeStructureSnapshot = {
    tf,
    trendStructure,
    swingSequence,
    recentPivots,
    sequenceLabel,
    lastSwingHigh: lastSwingHighItem
      ? {
          label: lastSwingHighItem.label,
          kind: lastSwingHighItem.kind,
          price: lastSwingHighItem.price,
          barsAgo: lastSwingHighItem.barsAgo,
          adxAtPivot: lastSwingHighItem.adxAtPivot,
          diDiffAtPivot: lastSwingHighItem.diDiffAtPivot,
        }
      : null,
    lastSwingLow: lastSwingLowItem
      ? {
          label: lastSwingLowItem.label,
          kind: lastSwingLowItem.kind,
          price: lastSwingLowItem.price,
          barsAgo: lastSwingLowItem.barsAgo,
          adxAtPivot: lastSwingLowItem.adxAtPivot,
          diDiffAtPivot: lastSwingLowItem.diDiffAtPivot,
        }
      : null,
    protectedLevelPrice,
    protectedLevelLabel,
    lastBosPrice,
    lastChochPrice,
    adx14: latestMetric.adx,
    diDiff: latestMetric.diDiff,
  };

  return { snapshot, zones: evaluatedZones };
}

function computeAggregateMarketStructureSnapshot(params: {
  effectiveBias: EffectiveDirectionalBias;
  spotPrice: number;
  atrM1: number;
  atrM5: number;
  atrM15: number;
  atrH1: number;
}): MarketStructureSnapshot {
  const refSpot =
    params.spotPrice > 100
      ? params.spotPrice
      : cachedGoldSpot.expiresAt > 0
        ? cachedGoldSpot.price
        : 0;
  const h1Res = analyzeTimeframeMarketStructure({
    bars: cachedStructureBars.H1,
    tf: 'H1',
    atrUsd: params.atrH1,
    spotPrice: refSpot,
  });
  const m15Res = analyzeTimeframeMarketStructure({
    bars: cachedStructureBars.M15,
    tf: 'M15',
    atrUsd: params.atrM15,
    spotPrice: refSpot,
  });
  const m5Res = analyzeTimeframeMarketStructure({
    bars: cachedStructureBars.M5,
    tf: 'M5',
    atrUsd: params.atrM5,
    spotPrice: refSpot,
  });
  const m1Res = analyzeTimeframeMarketStructure({
    bars: cachedStructureBars.M1,
    tf: 'M1',
    atrUsd: params.atrM1,
    spotPrice: refSpot,
  });

  const timeframes: Record<StructureTimeframeKey, TimeframeStructureSnapshot> = {
    H1: h1Res.snapshot,
    M15: m15Res.snapshot,
    M5: m5Res.snapshot,
    M1: m1Res.snapshot,
  };

  const tfRank = (tf: StructureTimeframeKey) => (tf === 'H1' ? 4 : tf === 'M15' ? 3 : tf === 'M5' ? 2 : 1);
  const allZones = [...h1Res.zones, ...m15Res.zones, ...m5Res.zones, ...m1Res.zones]
    .filter((z) => z.distanceUsd <= 35)
    .sort((a, b) => {
      const aFresh = a.status === 'FRESH' ? 1 : 0;
      const bFresh = b.status === 'FRESH' ? 1 : 0;
      if (aFresh !== bFresh) return bFresh - aFresh;
      const aKey = a.distanceUsd - tfRank(a.timeframe) * 0.45;
      const bKey = b.distanceUsd - tfRank(b.timeframe) * 0.45;
      return aKey - bKey;
    })
    .slice(0, 16);

  const demandBelowOrAt = allZones
    .filter((z) => z.side === 'DEMAND' && z.zoneLow <= refSpot + 0.5)
    .sort((a, b) => {
      const aScore = a.distanceUsd - (a.status === 'FRESH' ? 1.2 : 0) - (a.timeframe === 'M15' || a.timeframe === 'H1' ? 0.4 : 0);
      const bScore = b.distanceUsd - (b.status === 'FRESH' ? 1.2 : 0) - (b.timeframe === 'M15' || b.timeframe === 'H1' ? 0.4 : 0);
      return aScore - bScore;
    });
  const supplyAboveOrAt = allZones
    .filter((z) => z.side === 'SUPPLY' && z.zoneHigh >= refSpot - 0.5)
    .sort((a, b) => {
      const aScore = a.distanceUsd - (a.status === 'FRESH' ? 1.2 : 0) - (a.timeframe === 'M15' || a.timeframe === 'H1' ? 0.4 : 0);
      const bScore = b.distanceUsd - (b.status === 'FRESH' ? 1.2 : 0) - (b.timeframe === 'M15' || b.timeframe === 'H1' ? 0.4 : 0);
      return aScore - bScore;
    });

  const nearestDemandZone = demandBelowOrAt[0] || null;
  const nearestSupplyZone = supplyAboveOrAt[0] || null;

  // Weighted Multi-TF Structure Bias (H1/M15 primary map, M5/M1 execution confirm)
  const scoreTfDir = (snap: TimeframeStructureSnapshot, w: number) => {
    let bull = 0;
    let bear = 0;
    if (snap.trendStructure === 'BOS_BULL' || snap.trendStructure === 'CHOCH_BULL') bull += w;
    if (snap.trendStructure === 'BOS_BEAR' || snap.trendStructure === 'CHOCH_BEAR') bear += w;
    if (snap.swingSequence === 'HH_HL') bull += w * 0.6;
    if (snap.swingSequence === 'LH_LL') bear += w * 0.6;
    return { bull, bear };
  };
  const vH1 = scoreTfDir(timeframes.H1, 3);
  const vM15 = scoreTfDir(timeframes.M15, 3);
  const vM5 = scoreTfDir(timeframes.M5, 2);
  const vM1 = scoreTfDir(timeframes.M1, 1);
  const totalBull = vH1.bull + vM15.bull + vM5.bull + vM1.bull;
  const totalBear = vH1.bear + vM15.bear + vM5.bear + vM1.bear;
  const structureBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    totalBull >= totalBear + 2 ? 'BULLISH' : totalBear >= totalBull + 2 ? 'BEARISH' : 'NEUTRAL';

  // Opposing Zone Proximity Guard (SBR/DBD/RBD wall above BUY; RBS/RBR/DBR wall below SELL)
  const blockRadius = Math.max(1.2, Math.min(3.5, params.atrM5 * 1.15));
  let opposingZoneBlocking = false;
  let opposingZoneLabel: string | undefined;

  if (params.effectiveBias === 'BULLISH' && nearestSupplyZone) {
    const isHtfOrFresh =
      nearestSupplyZone.timeframe === 'H1' ||
      nearestSupplyZone.timeframe === 'M15' ||
      nearestSupplyZone.status === 'FRESH';
    if (isHtfOrFresh && nearestSupplyZone.distanceUsd <= blockRadius) {
      opposingZoneBlocking = true;
      opposingZoneLabel = `${nearestSupplyZone.kind} ${nearestSupplyZone.timeframe} $${nearestSupplyZone.zoneLow.toFixed(2)}–$${nearestSupplyZone.zoneHigh.toFixed(2)} (${nearestSupplyZone.status}, jarak $${nearestSupplyZone.distanceUsd.toFixed(2)})`;
    }
  } else if (params.effectiveBias === 'BEARISH' && nearestDemandZone) {
    const isHtfOrFresh =
      nearestDemandZone.timeframe === 'H1' ||
      nearestDemandZone.timeframe === 'M15' ||
      nearestDemandZone.status === 'FRESH';
    if (isHtfOrFresh && nearestDemandZone.distanceUsd <= blockRadius) {
      opposingZoneBlocking = true;
      opposingZoneLabel = `${nearestDemandZone.kind} ${nearestDemandZone.timeframe} $${nearestDemandZone.zoneLow.toFixed(2)}–$${nearestDemandZone.zoneHigh.toFixed(2)} (${nearestDemandZone.status}, jarak $${nearestDemandZone.distanceUsd.toFixed(2)})`;
    }
  }

  let confluenceStatus: StructureConfluenceStatus = 'NEUTRAL';
  if (params.effectiveBias === 'HOLD') {
    confluenceStatus = 'NEUTRAL';
  } else if (opposingZoneBlocking) {
    confluenceStatus = 'COUNTER_ZONE_WARNING';
  } else if (structureBias === params.effectiveBias) {
    const htfAligned =
      params.effectiveBias === 'BULLISH'
        ? timeframes.H1.swingSequence === 'HH_HL' ||
          timeframes.M15.swingSequence === 'HH_HL' ||
          timeframes.M15.trendStructure === 'BOS_BULL' ||
          timeframes.H1.trendStructure === 'BOS_BULL'
        : timeframes.H1.swingSequence === 'LH_LL' ||
          timeframes.M15.swingSequence === 'LH_LL' ||
          timeframes.M15.trendStructure === 'BOS_BEAR' ||
          timeframes.H1.trendStructure === 'BOS_BEAR';
    const alignedZoneNearby =
      params.effectiveBias === 'BULLISH'
        ? Boolean(nearestDemandZone && nearestDemandZone.status === 'FRESH' && nearestDemandZone.distanceUsd <= 8)
        : Boolean(nearestSupplyZone && nearestSupplyZone.status === 'FRESH' && nearestSupplyZone.distanceUsd <= 8);
    const ltfAligned =
      params.effectiveBias === 'BULLISH'
        ? timeframes.M5.swingSequence === 'HH_HL' || timeframes.M5.trendStructure === 'BOS_BULL'
        : timeframes.M5.swingSequence === 'LH_LL' || timeframes.M5.trendStructure === 'BOS_BEAR';
    confluenceStatus = htfAligned && (alignedZoneNearby || ltfAligned) ? 'STRONG_CONFLUENCE' : 'PARTIAL_CONFLUENCE';
  } else if (structureBias === 'NEUTRAL') {
    confluenceStatus = 'PARTIAL_CONFLUENCE';
  } else {
    confluenceStatus = 'COUNTER_ZONE_WARNING';
  }

  const anchorHint =
    params.effectiveBias === 'BULLISH' && nearestDemandZone
      ? `Demand ${nearestDemandZone.kind} ${nearestDemandZone.timeframe} $${nearestDemandZone.zoneLow.toFixed(2)}–$${nearestDemandZone.zoneHigh.toFixed(2)}`
      : params.effectiveBias === 'BEARISH' && nearestSupplyZone
        ? `Supply ${nearestSupplyZone.kind} ${nearestSupplyZone.timeframe} $${nearestSupplyZone.zoneLow.toFixed(2)}–$${nearestSupplyZone.zoneHigh.toFixed(2)}`
        : 'Belum ada zona aktif terdekat';

  const summaryLabel = `H1 ${timeframes.H1.swingSequence}/${timeframes.H1.trendStructure} · M15 ${timeframes.M15.swingSequence}/${timeframes.M15.trendStructure} · ${anchorHint} · ${confluenceStatus}`;

  return {
    timeframes,
    zones: allZones,
    nearestDemandZone,
    nearestSupplyZone,
    structureBias,
    confluenceStatus,
    opposingZoneBlocking,
    opposingZoneLabel,
    summaryLabel,
  };
}

function computeStructuralPrecisionSnapshot(params: {
  effectiveBias: EffectiveDirectionalBias;
  momentumPhase: MomentumPhase;
  baseLimitDistUsd: number;
  baseStopDistUsd: number;
  meja1Cfg: TeamDeskParameters['meja1Oco'];
  marketStructure?: MarketStructureSnapshot;
  spotPrice?: number;
}): StructuralPrecisionSnapshot {
  const b = cachedPrecisionBarsSnapshot;
  const wickBuffer = clampServerNumber(params.meja1Cfg.wickBufferUsd, 0.3, 0.15, 0.8, 2);
  const zoneBuffer = clampServerNumber(params.meja1Cfg.structureZoneBufferUsd, 0.2, 0.1, 0.6, 2);
  const anchorPriority: StructureAnchorPriority = params.meja1Cfg.structureAnchorPriority || 'ZONE_FIRST';
  const refSpot = params.spotPrice && params.spotPrice > 100 ? params.spotPrice : cachedGoldSpot.price;
  const frontRunCushion = Number(Math.min(0.22, Math.max(0.08, b.atrM1 * 0.25)).toFixed(2));
  const limitMinCap = 0.45;
  const limitMaxCap = Number(Math.max(4.2, params.baseLimitDistUsd * 2.0).toFixed(2));
  const stopMinCap = 0.5;
  const stopMaxCap = Number(Math.max(4.6, params.baseStopDistUsd * 2.0).toFixed(2));

  let limitAnchorSource: SwingAnchorSource = 'ATR_FALLBACK';
  let stopAnchorSource: SwingAnchorSource = 'ATR_FALLBACK';
  let recommendedLimitDistUsd = params.baseLimitDistUsd;
  let recommendedStopDistUsd = params.baseStopDistUsd;

  const isBull = params.effectiveBias === 'BULLISH';
  const isBear = params.effectiveBias === 'BEARISH';
  const ms = params.marketStructure;

  // Nearest structural liquidity target in trend direction (for Partial TP & runner RR projection)
  const nearestLiquidityTargetUsd = isBull
    ? Number(Math.max(1.5, Math.min(18, b.swingHighOffsetM15 >= 2.0 ? b.swingHighOffsetM15 : b.swingHighOffsetH1)).toFixed(2))
    : isBear
      ? Number(Math.max(1.5, Math.min(18, b.swingLowOffsetM15 >= 2.0 ? b.swingLowOffsetM15 : b.swingLowOffsetH1)).toFixed(2))
      : Number(Math.max(2.0, b.atrM15 * 1.2).toFixed(2));

  if (params.meja1Cfg.swingSnapEnabled && (isBull || isBear)) {
    // 1. LIMIT Leg: Zone-First (RBS/RBR/DBR or SBR/DBD/RBD) -> Protected HL/LH -> Swing M5/M15/M1
    let limitAnchoredByStructure = false;
    if (ms && anchorPriority !== 'SWING_FIRST' && refSpot > 100) {
      if (isBull) {
        const z = ms.nearestDemandZone;
        if (z && z.status !== 'BROKEN') {
          const rawDist = Number((refSpot - (z.zoneHigh + zoneBuffer)).toFixed(2));
          if (rawDist >= limitMinCap && rawDist <= limitMaxCap) {
            recommendedLimitDistUsd = rawDist;
            limitAnchorSource = `ZONE_${z.kind}` as SwingAnchorSource;
            limitAnchoredByStructure = true;
            ms.activeAnchorZoneLabel = `${z.kind} ${z.timeframe} ($${z.zoneLow.toFixed(2)}–$${z.zoneHigh.toFixed(2)}, ${z.status})`;
          }
        }
        if (!limitAnchoredByStructure) {
          const hlPrice =
            ms.timeframes.M5.protectedLevelLabel === 'HL'
              ? ms.timeframes.M5.protectedLevelPrice
              : ms.timeframes.M15.protectedLevelLabel === 'HL'
                ? ms.timeframes.M15.protectedLevelPrice
                : ms.timeframes.M1.protectedLevelLabel === 'HL'
                  ? ms.timeframes.M1.protectedLevelPrice
                  : null;
          if (hlPrice && hlPrice < refSpot) {
            const rawDist = Number((refSpot - (hlPrice + zoneBuffer)).toFixed(2));
            if (rawDist >= limitMinCap && rawDist <= limitMaxCap) {
              recommendedLimitDistUsd = rawDist;
              limitAnchorSource = 'PROTECTED_HL';
              limitAnchoredByStructure = true;
              ms.activeAnchorZoneLabel = `Protected HL $${hlPrice.toFixed(2)}`;
            }
          }
        }
      } else {
        const z = ms.nearestSupplyZone;
        if (z && z.status !== 'BROKEN') {
          const rawDist = Number(((z.zoneLow - zoneBuffer) - refSpot).toFixed(2));
          if (rawDist >= limitMinCap && rawDist <= limitMaxCap) {
            recommendedLimitDistUsd = rawDist;
            limitAnchorSource = `ZONE_${z.kind}` as SwingAnchorSource;
            limitAnchoredByStructure = true;
            ms.activeAnchorZoneLabel = `${z.kind} ${z.timeframe} ($${z.zoneLow.toFixed(2)}–$${z.zoneHigh.toFixed(2)}, ${z.status})`;
          }
        }
        if (!limitAnchoredByStructure) {
          const lhPrice =
            ms.timeframes.M5.protectedLevelLabel === 'LH'
              ? ms.timeframes.M5.protectedLevelPrice
              : ms.timeframes.M15.protectedLevelLabel === 'LH'
                ? ms.timeframes.M15.protectedLevelPrice
                : ms.timeframes.M1.protectedLevelLabel === 'LH'
                  ? ms.timeframes.M1.protectedLevelPrice
                  : null;
          if (lhPrice && lhPrice > refSpot) {
            const rawDist = Number(((lhPrice - zoneBuffer) - refSpot).toFixed(2));
            if (rawDist >= limitMinCap && rawDist <= limitMaxCap) {
              recommendedLimitDistUsd = rawDist;
              limitAnchorSource = 'PROTECTED_LH';
              limitAnchoredByStructure = true;
              ms.activeAnchorZoneLabel = `Protected LH $${lhPrice.toFixed(2)}`;
            }
          }
        }
      }
    }

    if (!limitAnchoredByStructure) {
      const limitCandidates: Array<{ source: SwingAnchorSource; raw: number; ok: boolean }> = isBull
        ? [
            { source: 'SWING_M5', raw: b.swingLowOffsetM5, ok: b.hasM5 },
            { source: 'SWING_M15', raw: b.swingLowOffsetM15, ok: b.hasM15 },
            { source: 'SWING_M1', raw: b.swingLowOffsetM1, ok: b.hasM1 },
          ]
        : [
            { source: 'SWING_M5', raw: b.swingHighOffsetM5, ok: b.hasM5 },
            { source: 'SWING_M15', raw: b.swingHighOffsetM15, ok: b.hasM15 },
            { source: 'SWING_M1', raw: b.swingHighOffsetM1, ok: b.hasM1 },
          ];

      for (const cand of limitCandidates) {
        if (!cand.ok) continue;
        const snapped = Number(Math.max(limitMinCap, cand.raw - frontRunCushion).toFixed(2));
        if (snapped >= limitMinCap && snapped <= limitMaxCap) {
          recommendedLimitDistUsd = snapped;
          limitAnchorSource = cand.source;
          break;
        }
      }
    }

    // 2. STOP Leg: HH/LL breakout pivot + anti-wick buffer -> Swing M5/M15/M1
    let stopAnchoredByStructure = false;
    if (ms && anchorPriority !== 'SWING_FIRST' && refSpot > 100) {
      if (isBull) {
        const hhCand =
          ms.timeframes.M5.lastSwingHigh?.label === 'HH' || ms.timeframes.M5.lastSwingHigh?.label === 'EQH'
            ? ms.timeframes.M5.lastSwingHigh
            : ms.timeframes.M15.lastSwingHigh?.label === 'HH' || ms.timeframes.M15.lastSwingHigh?.label === 'EQH'
              ? ms.timeframes.M15.lastSwingHigh
              : null;
        if (hhCand && hhCand.price > refSpot) {
          const snapped = Number((hhCand.price - refSpot + wickBuffer).toFixed(2));
          if (snapped >= stopMinCap && snapped <= stopMaxCap) {
            recommendedStopDistUsd = snapped;
            stopAnchorSource = 'SWING_HH';
            stopAnchoredByStructure = true;
          }
        }
      } else {
        const llCand =
          ms.timeframes.M5.lastSwingLow?.label === 'LL' || ms.timeframes.M5.lastSwingLow?.label === 'EQL'
            ? ms.timeframes.M5.lastSwingLow
            : ms.timeframes.M15.lastSwingLow?.label === 'LL' || ms.timeframes.M15.lastSwingLow?.label === 'EQL'
              ? ms.timeframes.M15.lastSwingLow
              : null;
        if (llCand && llCand.price < refSpot) {
          const snapped = Number((refSpot - llCand.price + wickBuffer).toFixed(2));
          if (snapped >= stopMinCap && snapped <= stopMaxCap) {
            recommendedStopDistUsd = snapped;
            stopAnchorSource = 'SWING_LL';
            stopAnchoredByStructure = true;
          }
        }
      }
    }

    if (!stopAnchoredByStructure) {
      const preferM15First = params.momentumPhase === 'PULLBACK';
      const stopCandidates: Array<{ source: SwingAnchorSource; raw: number; ok: boolean }> = isBull
        ? preferM15First
          ? [
              { source: 'SWING_M15', raw: b.swingHighOffsetM15, ok: b.hasM15 },
              { source: 'SWING_M5', raw: b.swingHighOffsetM5, ok: b.hasM5 },
              { source: 'SWING_M1', raw: b.swingHighOffsetM1, ok: b.hasM1 },
            ]
          : [
              { source: 'SWING_M5', raw: b.swingHighOffsetM5, ok: b.hasM5 },
              { source: 'SWING_M1', raw: b.swingHighOffsetM1, ok: b.hasM1 },
              { source: 'SWING_M15', raw: b.swingHighOffsetM15, ok: b.hasM15 },
            ]
        : preferM15First
          ? [
              { source: 'SWING_M15', raw: b.swingLowOffsetM15, ok: b.hasM15 },
              { source: 'SWING_M5', raw: b.swingLowOffsetM5, ok: b.hasM5 },
              { source: 'SWING_M1', raw: b.swingLowOffsetM1, ok: b.hasM1 },
            ]
          : [
              { source: 'SWING_M5', raw: b.swingLowOffsetM5, ok: b.hasM5 },
              { source: 'SWING_M1', raw: b.swingLowOffsetM1, ok: b.hasM1 },
              { source: 'SWING_M15', raw: b.swingLowOffsetM15, ok: b.hasM15 },
            ];

      for (const cand of stopCandidates) {
        if (!cand.ok) continue;
        const snapped = Number((cand.raw + wickBuffer).toFixed(2));
        if (snapped >= stopMinCap && snapped <= stopMaxCap) {
          recommendedStopDistUsd = snapped;
          stopAnchorSource = cand.source;
          break;
        }
      }
    }
  }

  const bothSnapped =
    limitAnchorSource !== 'ATR_FALLBACK' && stopAnchorSource !== 'ATR_FALLBACK';
  const oneSnapped =
    limitAnchorSource !== 'ATR_FALLBACK' || stopAnchorSource !== 'ATR_FALLBACK';
  const precisionGrade: PrecisionGrade =
    !isBull && !isBear
      ? 'DEFENSIVE'
      : bothSnapped && (limitAnchorSource !== 'SWING_M1' || stopAnchorSource !== 'SWING_M1')
        ? 'OPTIMAL'
        : oneSnapped
          ? 'HIGH'
          : 'DEFENSIVE';

  const summaryLabel =
    !isBull && !isBear
      ? `Bias HOLD · ATR M1 $${b.atrM1.toFixed(2)} / M5 $${b.atrM5.toFixed(2)}`
      : `LIM ${limitAnchorSource} ($${recommendedLimitDistUsd.toFixed(2)}) · STP ${stopAnchorSource} ($${recommendedStopDistUsd.toFixed(2)} +$${wickBuffer.toFixed(2)} wick)`;

  return {
    atrM1: b.atrM1,
    atrM5: b.atrM5,
    atrM15: b.atrM15,
    swingHighOffsetM1: b.swingHighOffsetM1,
    swingLowOffsetM1: b.swingLowOffsetM1,
    swingHighOffsetM5: b.swingHighOffsetM5,
    swingLowOffsetM5: b.swingLowOffsetM5,
    swingHighOffsetM15: b.swingHighOffsetM15,
    swingLowOffsetM15: b.swingLowOffsetM15,
    nearestLiquidityTargetUsd,
    limitAnchorSource,
    stopAnchorSource,
    recommendedLimitDistUsd,
    recommendedStopDistUsd,
    wickBufferUsd: wickBuffer,
    precisionGrade,
    summaryLabel,
  };
}

let yahooRateLimitedUntil = 0;
let inFlightOhlcRefreshPromise: Promise<void> | null = null;

async function fetchM15IndicatorsSnapshot(
  adxThreshold = 33,
  sessionParams: SessionOcoParams = FACTORY_SESSION_PARAM,
  orderMode: OcoOrderMode = 'STOP',
  adxOperator: AdxOperator = 'GTE',
  biasMandate: BiasMandate = 'AUTO_6TF',
  spotPriceOverride?: number
): Promise<Omit<StopOcoSignalSnapshot, 'expiresAt'>> {
  let now = Date.now();
  const effectiveSpotPrice =
    spotPriceOverride && spotPriceOverride > 100
      ? spotPriceOverride
      : cachedGoldSpot.expiresAt > 0
        ? cachedGoldSpot.price
        : 0;

  // Coalesce concurrent upstream OHLC refreshes when cache expires so simultaneous engine-feed + engine-tick
  // calls never double-hammer Yahoo/Binance during 24/5 runs.
  if (now >= cachedAdxSnapshot.expiresAt && inFlightOhlcRefreshPromise) {
    try {
      await inFlightOhlcRefreshPromise;
    } catch {
      // Fall through to cached or fresh attempt
    }
    now = Date.now();
  }

  if (now < cachedAdxSnapshot.expiresAt) {
    const reEval = computeDynamicStopOcoParams({
      adxH4: cachedAdxSnapshot.adx14,
      adxH4Prev: cachedAdxSnapshot.adxH4Prev,
      adxH4Slope: cachedAdxSnapshot.adxH4Slope,
      diPlusH4: cachedAdxSnapshot.diPlusH4,
      diMinusH4: cachedAdxSnapshot.diMinusH4,
      diDiffH4: cachedAdxSnapshot.diDiffH4,
      adxH1: cachedAdxSnapshot.adxH1,
      adxH1Prev: cachedAdxSnapshot.adxH1Prev,
      diPlusH1: cachedAdxSnapshot.diPlusH1,
      diMinusH1: cachedAdxSnapshot.diMinusH1,
      adxM30: cachedAdxSnapshot.adxM30,
      adxM30Prev: cachedAdxSnapshot.adxM30Prev,
      diPlusM30: cachedAdxSnapshot.diPlusM30,
      diMinusM30: cachedAdxSnapshot.diMinusM30,
      adxM15: cachedAdxSnapshot.adxM15,
      adxM15Prev: cachedAdxSnapshot.adxM15Prev,
      adxM15Slope: cachedAdxSnapshot.adxM15Slope,
      adxM5: cachedAdxSnapshot.adxM5,
      adxM5Prev: cachedAdxSnapshot.adxM5Prev,
      diPlusM5: cachedAdxSnapshot.diPlusM5,
      diMinusM5: cachedAdxSnapshot.diMinusM5,
      adxM1: cachedAdxSnapshot.adxM1,
      adxM1Prev: cachedAdxSnapshot.adxM1Prev,
      diPlusM1: cachedAdxSnapshot.diPlusM1,
      diMinusM1: cachedAdxSnapshot.diMinusM1,
      plusDi14: cachedAdxSnapshot.plusDi14,
      plusDi14Prev: cachedAdxSnapshot.plusDi14Prev,
      minusDi14: cachedAdxSnapshot.minusDi14,
      minusDi14Prev: cachedAdxSnapshot.minusDi14Prev,
      adxThreshold,
      sessionParams,
      orderMode,
      adxOperator,
      biasMandate,
    });
    const meja1CfgLive = resolveActiveAuditorRules().teamDeskParams.meja1Oco;
    const marketStructure = computeAggregateMarketStructureSnapshot({
      effectiveBias: reEval.effectiveBias,
      spotPrice: effectiveSpotPrice,
      atrM1: cachedPrecisionBarsSnapshot.atrM1,
      atrM5: cachedPrecisionBarsSnapshot.atrM5,
      atrM15: cachedPrecisionBarsSnapshot.atrM15,
      atrH1: cachedStructureBars.atrH1,
    });
    const cachedSessionClock = getServerGlobalSessionClock();
    const sessionFilteredEvalRaw = applyAiSessionBiasFilterToEval({
      evalResult: reEval,
      marketStructure,
      sessionClock: cachedSessionClock,
      filterMode: meja1CfgLive.sessionBiasFilterMode ?? 'AI_ADAPTIVE',
      momentumMeta: {
        adxM15: cachedAdxSnapshot.adxM15,
        adxM15Slope: cachedAdxSnapshot.adxM15Slope,
        adxM5: cachedAdxSnapshot.adxM5,
        adxM5Slope: cachedAdxSnapshot.adxM5Slope,
      },
    });
    const resolvedAllTeamParamsCached = resolveActiveAuditorRules().teamDeskParams;
    const atrVolatilitySynergy = computeSessionAtrVolatilitySynergy({
      sessionClock: cachedSessionClock,
      atrM1: cachedPrecisionBarsSnapshot.atrM1,
      atrM5: cachedPrecisionBarsSnapshot.atrM5,
      atrM15: cachedPrecisionBarsSnapshot.atrM15,
      atrH1: cachedStructureBars.atrH1,
      liveSpreadUsd: FIXED_RISK_SPREAD_USD,
      observedBrokerSpreadUsd: cachedGoldSpot.spread,
      spotPrice: effectiveSpotPrice,
      topDown: sessionFilteredEvalRaw.topDown,
      effectiveBias: sessionFilteredEvalRaw.effectiveBias,
      volatilityBars: buildRecentXauVolatilityBars(),
      m15Bars: cachedStructureBars.M15,
      volatilityGuardAtrMax: resolvedAllTeamParamsCached.meja5Risk.volatilityGuardAtrMax,
    });
    const sessionFilteredEval = applyAtrVolatilitySynergyToEval(
      sessionFilteredEvalRaw,
      atrVolatilitySynergy
    );
    const precision = computeStructuralPrecisionSnapshot({
      effectiveBias: sessionFilteredEval.effectiveBias,
      momentumPhase: sessionFilteredEval.topDown.momentumPhase,
      baseLimitDistUsd: sessionFilteredEval.limitLegDistanceUsd,
      baseStopDistUsd: sessionFilteredEval.stopLegDistanceUsd,
      meja1Cfg: meja1CfgLive,
      marketStructure,
      spotPrice: effectiveSpotPrice,
    });
    const cachedDiDiffM15 = Number(Math.abs(cachedAdxSnapshot.plusDi14 - cachedAdxSnapshot.minusDi14).toFixed(2));
    const cachedDiDiffM15Prev = Number(Math.abs(cachedAdxSnapshot.plusDi14Prev - cachedAdxSnapshot.minusDi14Prev).toFixed(2));
    const cachedActiveSession = cachedSessionClock.activeSession;

    const cachedMacroTrendBias = resolveMacroH4H1TrendBias(
      sessionFilteredEval.topDown,
      sessionFilteredEval.effectiveBias
    );
    const liquiditySweep = computeLiquiditySweepSnapshot({
      effectiveBias: sessionFilteredEval.effectiveBias,
      macroReferenceBias: cachedMacroTrendBias,
      spotPrice: effectiveSpotPrice,
      atrByTf: {
        H1: cachedStructureBars.atrH1,
        M15: cachedPrecisionBarsSnapshot.atrM15,
        M5: cachedPrecisionBarsSnapshot.atrM5,
        M1: cachedPrecisionBarsSnapshot.atrM1,
      },
      adxByTf: {
        H1: { adx: cachedAdxSnapshot.adxH1, adxSlope: cachedAdxSnapshot.adxH1Slope, plusDi: cachedAdxSnapshot.diPlusH1, minusDi: cachedAdxSnapshot.diMinusH1, diDiff: cachedAdxSnapshot.diDiffH1 },
        M15: { adx: cachedAdxSnapshot.adxM15, adxSlope: cachedAdxSnapshot.adxM15Slope, plusDi: cachedAdxSnapshot.plusDi14, minusDi: cachedAdxSnapshot.minusDi14, diDiff: cachedDiDiffM15 },
        M5: { adx: cachedAdxSnapshot.adxM5, adxSlope: cachedAdxSnapshot.adxM5Slope, plusDi: cachedAdxSnapshot.diPlusM5, minusDi: cachedAdxSnapshot.diMinusM5, diDiff: cachedAdxSnapshot.diDiffM5 },
        M1: { adx: cachedAdxSnapshot.adxM1, adxSlope: cachedAdxSnapshot.adxM1Slope, plusDi: cachedAdxSnapshot.diPlusM1, minusDi: cachedAdxSnapshot.diMinusM1, diDiff: cachedAdxSnapshot.diDiffM1 },
      },
      marketStructure,
    });

    const pullbackReversal = computePullbackReversalSnapshot({
      effectiveBias: sessionFilteredEval.effectiveBias,
      topDown: sessionFilteredEval.topDown,
      adxM1: cachedAdxSnapshot.adxM1,
      adxM1Slope: cachedAdxSnapshot.adxM1Slope,
      diPlusM1: cachedAdxSnapshot.diPlusM1,
      diMinusM1: cachedAdxSnapshot.diMinusM1,
      diDiffM1: cachedAdxSnapshot.diDiffM1,
      adxM5: cachedAdxSnapshot.adxM5,
      adxM5Slope: cachedAdxSnapshot.adxM5Slope,
      diPlusM5: cachedAdxSnapshot.diPlusM5,
      diMinusM5: cachedAdxSnapshot.diMinusM5,
      diDiffM5: cachedAdxSnapshot.diDiffM5,
      adxM15: cachedAdxSnapshot.adxM15,
      adxM15Slope: cachedAdxSnapshot.adxM15Slope,
      plusDi14: cachedAdxSnapshot.plusDi14,
      minusDi14: cachedAdxSnapshot.minusDi14,
      diDiffM15: cachedDiDiffM15,
      diDiffM15Prev: cachedDiDiffM15Prev,
      adxH1: cachedAdxSnapshot.adxH1,
      adxH1Slope: cachedAdxSnapshot.adxH1Slope,
      adxH4Slope: cachedAdxSnapshot.adxH4Slope,
      spotPrice: effectiveSpotPrice,
      atrM15: cachedPrecisionBarsSnapshot.atrM15,
      liquiditySweep,
      marketStructure,
    });

    const downTopFlip = computeDownTopFlipSnapshot({
      topDown: sessionFilteredEval.topDown,
      effectiveBias: sessionFilteredEval.effectiveBias,
      marketStructure,
      liquiditySweep,
      pullbackReversal,
      minRequiredScore: resolvedAllTeamParamsCached.meja4Flip.minReversalScore,
      atrM15: cachedPrecisionBarsSnapshot.atrM15,
      atrVolatilitySynergy,
      sessionClock: cachedSessionClock,
    });

    const sharpBrief = computeAiIndicatorSharpBrief({
      effectiveBias: sessionFilteredEval.effectiveBias,
      biasAlignmentStatus: sessionFilteredEval.biasAlignmentStatus,
      entryAllowed: sessionFilteredEval.entryAllowed,
      topDown: sessionFilteredEval.topDown,
      marketStructure,
      pullbackReversal,
      liquiditySweep,
      downTopFlip,
      atrVolatilitySynergy,
      sessionBiasFilter: sessionFilteredEval.sessionBiasFilter,
      precision,
      activeSession: cachedActiveSession,
    });

    const { expiresAt: _exp, ...rest } = cachedAdxSnapshot;
    return {
      ...rest,
      ...sessionFilteredEval,
      limitLegDistanceUsd: precision.recommendedLimitDistUsd,
      stopLegDistanceUsd: precision.recommendedStopDistUsd,
      buyStopDistanceUsd: precision.recommendedStopDistUsd,
      sellStopDistanceUsd: precision.recommendedLimitDistUsd,
      precision,
      marketStructure,
      pullbackReversal,
      liquiditySweep,
      downTopFlip,
      atrVolatilitySynergy,
      sharpBrief,
      sessionBiasFilter: sessionFilteredEval.sessionBiasFilter,
    };
  }

  const parseYahooBars = (json: any): OhlcBar[] => {
    const result = json?.chart?.result?.[0];
    const timestamps: Array<number | null> = result?.timestamp || [];
    const quote = result?.indicators?.quote?.[0];
    const opens: Array<number | null> = quote?.open || [];
    const highs: Array<number | null> = quote?.high || [];
    const lows: Array<number | null> = quote?.low || [];
    const closes: Array<number | null> = quote?.close || [];
    const out: OhlcBar[] = [];
    for (let i = 0; i < closes.length; i++) {
      const h = highs[i];
      const l = lows[i];
      const c = closes[i];
      const o = opens[i] ?? c;
      const ts = timestamps[i];
      if (
        o != null &&
        h != null &&
        l != null &&
        c != null &&
        Number.isFinite(o) &&
        Number.isFinite(h) &&
        Number.isFinite(l) &&
        Number.isFinite(c)
      ) {
        out.push({
          open: o,
          high: h,
          low: l,
          close: c,
          timeSec: typeof ts === 'number' && Number.isFinite(ts) ? Math.floor(ts) : undefined,
        });
      }
    }
    return out;
  };

  const coalesceHolder: { release?: () => void } = {};
  if (!inFlightOhlcRefreshPromise) {
    inFlightOhlcRefreshPromise = new Promise<void>((resolve) => {
      coalesceHolder.release = resolve;
    });
  }

  const fetchOhlcTf = async (
    yfInterval: string,
    yfRange: string,
    bnInterval: string,
    bnLimit: number,
    tfTag: TopDownTimeframeKey
  ): Promise<{ bars: OhlcBar[]; label: string }> => {
    if (Date.now() >= yahooRateLimitedUntil) {
      try {
        const yfRes = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${yfInterval}&range=${yfRange}`,
          {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(4000),
          }
        );
        if (yfRes.status === 429 || yfRes.status === 403) {
          yahooRateLimitedUntil = Date.now() + 90 * 1000;
        } else if (yfRes.ok) {
          const bars = parseYahooBars(await yfRes.json());
          if (bars.length >= 32) {
            return { bars, label: `Yahoo ${tfTag} (${Math.min(160, bars.length)})` };
          }
        }
      } catch {
        // Fallback to Binance below
      }
    }

    try {
      const bnRes = await fetch(
        `https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${bnInterval}&limit=${bnLimit}`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(3500),
        }
      );
      if (bnRes.ok) {
        const bnJson = await bnRes.json();
        if (Array.isArray(bnJson)) {
          const parsed: OhlcBar[] = [];
          for (const k of bnJson) {
            const openMs = Number(k?.[0]);
            const o = Number(k?.[1]);
            const h = Number(k?.[2]);
            const l = Number(k?.[3]);
            const c = Number(k?.[4]);
            if (Number.isFinite(o) && Number.isFinite(h) && Number.isFinite(l) && Number.isFinite(c)) {
              parsed.push({
                open: o,
                high: h,
                low: l,
                close: c,
                timeSec: Number.isFinite(openMs) && openMs > 0 ? Math.floor(openMs / 1000) : undefined,
              });
            }
          }
          if (parsed.length >= 32) {
            return { bars: parsed, label: `PAXG ${tfTag} (${Math.min(160, parsed.length)})` };
          }
        }
      }
    } catch {
      // Fallback aggregation below
    }
    return { bars: [], label: '' };
  };

  let h4Result: { bars: OhlcBar[]; label: string };
  let h1Result: { bars: OhlcBar[]; label: string };
  let m30Result: { bars: OhlcBar[]; label: string };
  let m15Result: { bars: OhlcBar[]; label: string };
  let m5Result: { bars: OhlcBar[]; label: string };
  let m1Result: { bars: OhlcBar[]; label: string };
  try {
    [h4Result, h1Result, m30Result, m15Result, m5Result, m1Result] = await Promise.all([
      fetchOhlcTf('4h', '3mo', '4h', 160, 'H4'),
      fetchOhlcTf('60m', '1mo', '1h', 160, 'H1'),
      fetchOhlcTf('30m', '1mo', '30m', 150, 'M30'),
      fetchOhlcTf('15m', '5d', '15m', 150, 'M15'),
      fetchOhlcTf('5m', '5d', '5m', 150, 'M5'),
      fetchOhlcTf('1m', '1d', '1m', 160, 'M1'),
    ]);
  } finally {
    if (coalesceHolder.release) {
      inFlightOhlcRefreshPromise = null;
      coalesceHolder.release();
    }
  }

  // Deterministic OHLC aggregation fallbacks if any intermediate TF was throttled
  const effectiveH4Bars =
    h4Result.bars.length >= 32
      ? h4Result.bars
      : h1Result.bars.length >= 128
        ? aggregateOhlcBars(h1Result.bars, 4)
        : [];
  const effectiveM30Bars =
    m30Result.bars.length >= 32
      ? m30Result.bars
      : m15Result.bars.length >= 64
        ? aggregateOhlcBars(m15Result.bars, 2)
        : [];
  const effectiveM5Bars =
    m5Result.bars.length >= 32
      ? m5Result.bars
      : m1Result.bars.length >= 160
        ? aggregateOhlcBars(m1Result.bars, 5)
        : [];

  const h4Series = effectiveH4Bars.length >= 32 ? computeWilderH4Indicators(effectiveH4Bars.slice(-160), 14) : null;
  const h1Series = h1Result.bars.length >= 32 ? computeWilderSeries(h1Result.bars.slice(-160), 14) : null;
  const m30Series = effectiveM30Bars.length >= 32 ? computeWilderSeries(effectiveM30Bars.slice(-150), 14) : null;
  const m15Series = m15Result.bars.length >= 32 ? computeWilderSeries(m15Result.bars.slice(-150), 14) : null;
  const m5Series = effectiveM5Bars.length >= 32 ? computeWilderSeries(effectiveM5Bars.slice(-150), 14) : null;
  const m1Series = m1Result.bars.length >= 32 ? computeWilderSeries(m1Result.bars.slice(-150), 14) : null;

  const resolvedAdxH4 = h4Series ? h4Series.adx : cachedAdxSnapshot.adx14;
  const resolvedAdxH4Prev = h4Series ? h4Series.adxPrev : cachedAdxSnapshot.adxH4Prev;
  const resolvedAdxH4Slope = Number((resolvedAdxH4 - resolvedAdxH4Prev).toFixed(2));
  const resolvedDiPlusH4 = h4Series ? h4Series.plusDi : cachedAdxSnapshot.diPlusH4;
  const resolvedDiMinusH4 = h4Series ? h4Series.minusDi : cachedAdxSnapshot.diMinusH4;
  const resolvedDiDiffH4 = Number(Math.abs(resolvedDiPlusH4 - resolvedDiMinusH4).toFixed(2));

  const resolvedAdxH1 = h1Series ? h1Series.adx : cachedAdxSnapshot.adxH1;
  const resolvedAdxH1Prev = h1Series ? h1Series.adxPrev : cachedAdxSnapshot.adxH1Prev;
  const resolvedAdxH1Slope = Number((resolvedAdxH1 - resolvedAdxH1Prev).toFixed(2));
  const resolvedDiPlusH1 = h1Series ? h1Series.plusDi : cachedAdxSnapshot.diPlusH1;
  const resolvedDiMinusH1 = h1Series ? h1Series.minusDi : cachedAdxSnapshot.diMinusH1;
  const resolvedDiDiffH1 = Number(Math.abs(resolvedDiPlusH1 - resolvedDiMinusH1).toFixed(2));

  const resolvedAdxM30 = m30Series ? m30Series.adx : cachedAdxSnapshot.adxM30;
  const resolvedAdxM30Prev = m30Series ? m30Series.adxPrev : cachedAdxSnapshot.adxM30Prev;
  const resolvedAdxM30Slope = Number((resolvedAdxM30 - resolvedAdxM30Prev).toFixed(2));
  const resolvedDiPlusM30 = m30Series ? m30Series.plusDi : cachedAdxSnapshot.diPlusM30;
  const resolvedDiMinusM30 = m30Series ? m30Series.minusDi : cachedAdxSnapshot.diMinusM30;
  const resolvedDiDiffM30 = Number(Math.abs(resolvedDiPlusM30 - resolvedDiMinusM30).toFixed(2));

  const resolvedAdxM15 = m15Series ? m15Series.adx : cachedAdxSnapshot.adxM15;
  const resolvedAdxM15Prev = m15Series ? m15Series.adxPrev : cachedAdxSnapshot.adxM15Prev;
  const resolvedAdxM15Slope = Number((resolvedAdxM15 - resolvedAdxM15Prev).toFixed(2));
  const resolvedPlusDi14 = m15Series ? m15Series.plusDi : cachedAdxSnapshot.plusDi14;
  const resolvedPlusDi14Prev = m15Series ? m15Series.plusDiPrev : cachedAdxSnapshot.plusDi14Prev;
  const resolvedMinusDi14 = m15Series ? m15Series.minusDi : cachedAdxSnapshot.minusDi14;
  const resolvedMinusDi14Prev = m15Series ? m15Series.minusDiPrev : cachedAdxSnapshot.minusDi14Prev;

  const resolvedAdxM5 = m5Series ? m5Series.adx : cachedAdxSnapshot.adxM5;
  const resolvedAdxM5Prev = m5Series ? m5Series.adxPrev : cachedAdxSnapshot.adxM5Prev;
  const resolvedAdxM5Slope = Number((resolvedAdxM5 - resolvedAdxM5Prev).toFixed(2));
  const resolvedDiPlusM5 = m5Series ? m5Series.plusDi : cachedAdxSnapshot.diPlusM5;
  const resolvedDiMinusM5 = m5Series ? m5Series.minusDi : cachedAdxSnapshot.diMinusM5;
  const resolvedDiDiffM5 = Number(Math.abs(resolvedDiPlusM5 - resolvedDiMinusM5).toFixed(2));

  const resolvedAdxM1 = m1Series ? m1Series.adx : cachedAdxSnapshot.adxM1;
  const resolvedAdxM1Prev = m1Series ? m1Series.adxPrev : cachedAdxSnapshot.adxM1Prev;
  const resolvedAdxM1Slope = Number((resolvedAdxM1 - resolvedAdxM1Prev).toFixed(2));
  const resolvedDiPlusM1 = m1Series ? m1Series.plusDi : cachedAdxSnapshot.diPlusM1;
  const resolvedDiMinusM1 = m1Series ? m1Series.minusDi : cachedAdxSnapshot.diMinusM1;
  const resolvedDiDiffM1 = Number(Math.abs(resolvedDiPlusM1 - resolvedDiMinusM1).toFixed(2));

  const tfSourceLabels: Partial<Record<TopDownTimeframeKey, string>> = {
    H4: h4Result.label || (effectiveH4Bars.length >= 32 ? 'Resampled H1x4' : 'Cached H4'),
    H1: h1Result.label || 'Cached H1',
    M30: m30Result.label || (effectiveM30Bars.length >= 32 ? 'Resampled M15x2' : 'Cached M30'),
    M15: m15Result.label || 'Cached M15',
    M5: m5Result.label || (effectiveM5Bars.length >= 32 ? 'Resampled M1x5' : 'Cached M5'),
    M1: m1Result.label || 'Cached M1',
  };

  const signalEval = computeDynamicStopOcoParams({
    adxH4: resolvedAdxH4,
    adxH4Prev: resolvedAdxH4Prev,
    adxH4Slope: resolvedAdxH4Slope,
    diPlusH4: resolvedDiPlusH4,
    diMinusH4: resolvedDiMinusH4,
    diDiffH4: resolvedDiDiffH4,
    adxH1: resolvedAdxH1,
    adxH1Prev: resolvedAdxH1Prev,
    diPlusH1: resolvedDiPlusH1,
    diMinusH1: resolvedDiMinusH1,
    adxM30: resolvedAdxM30,
    adxM30Prev: resolvedAdxM30Prev,
    diPlusM30: resolvedDiPlusM30,
    diMinusM30: resolvedDiMinusM30,
    adxM15: resolvedAdxM15,
    adxM15Prev: resolvedAdxM15Prev,
    adxM15Slope: resolvedAdxM15Slope,
    adxM5: resolvedAdxM5,
    adxM5Prev: resolvedAdxM5Prev,
    diPlusM5: resolvedDiPlusM5,
    diMinusM5: resolvedDiMinusM5,
    adxM1: resolvedAdxM1,
    adxM1Prev: resolvedAdxM1Prev,
    diPlusM1: resolvedDiPlusM1,
    diMinusM1: resolvedDiMinusM1,
    plusDi14: resolvedPlusDi14,
    plusDi14Prev: resolvedPlusDi14Prev,
    minusDi14: resolvedMinusDi14,
    minusDi14Prev: resolvedMinusDi14Prev,
    tfSourceLabels,
    adxThreshold,
    sessionParams,
    orderMode,
    adxOperator,
    biasMandate,
  });

  // Update Basis-Normalized Structural Swing & ATR(14) cache from live OHLC candles
  const m1Swings = computeBasisNormalizedSwingOffsets(m1Result.bars, 28, cachedPrecisionBarsSnapshot.swingHighOffsetM1, cachedPrecisionBarsSnapshot.swingLowOffsetM1);
  const m5Swings = computeBasisNormalizedSwingOffsets(effectiveM5Bars, 24, cachedPrecisionBarsSnapshot.swingHighOffsetM5, cachedPrecisionBarsSnapshot.swingLowOffsetM5);
  const m15Swings = computeBasisNormalizedSwingOffsets(m15Result.bars, 20, cachedPrecisionBarsSnapshot.swingHighOffsetM15, cachedPrecisionBarsSnapshot.swingLowOffsetM15);
  const h1Swings = computeBasisNormalizedSwingOffsets(h1Result.bars, 16, cachedPrecisionBarsSnapshot.swingHighOffsetH1, cachedPrecisionBarsSnapshot.swingLowOffsetH1);
  cachedPrecisionBarsSnapshot = {
    atrM1: computeAtr14FromBars(m1Result.bars, cachedPrecisionBarsSnapshot.atrM1),
    atrM5: computeAtr14FromBars(effectiveM5Bars, cachedPrecisionBarsSnapshot.atrM5),
    atrM15: computeAtr14FromBars(m15Result.bars, cachedPrecisionBarsSnapshot.atrM15),
    swingHighOffsetM1: m1Swings.highOffset,
    swingLowOffsetM1: m1Swings.lowOffset,
    swingHighOffsetM5: m5Swings.highOffset,
    swingLowOffsetM5: m5Swings.lowOffset,
    swingHighOffsetM15: m15Swings.highOffset,
    swingLowOffsetM15: m15Swings.lowOffset,
    swingHighOffsetH1: h1Swings.highOffset,
    swingLowOffsetH1: h1Swings.lowOffset,
    hasM1: m1Swings.hasStructure,
    hasM5: m5Swings.hasStructure,
    hasM15: m15Swings.hasStructure,
  };

  cachedStructureBars = {
    H1: h1Result.bars.length >= 18 ? h1Result.bars.slice(-140) : cachedStructureBars.H1,
    M15: m15Result.bars.length >= 18 ? m15Result.bars.slice(-140) : cachedStructureBars.M15,
    M5: effectiveM5Bars.length >= 18 ? effectiveM5Bars.slice(-140) : cachedStructureBars.M5,
    M1: m1Result.bars.length >= 18 ? m1Result.bars.slice(-140) : cachedStructureBars.M1,
    atrH1: computeAtr14FromBars(h1Result.bars, cachedStructureBars.atrH1),
  };

  const meja1CfgFresh = resolveActiveAuditorRules().teamDeskParams.meja1Oco;
  const marketStructure = computeAggregateMarketStructureSnapshot({
    effectiveBias: signalEval.effectiveBias,
    spotPrice: effectiveSpotPrice,
    atrM1: cachedPrecisionBarsSnapshot.atrM1,
    atrM5: cachedPrecisionBarsSnapshot.atrM5,
    atrM15: cachedPrecisionBarsSnapshot.atrM15,
    atrH1: cachedStructureBars.atrH1,
  });

  const freshSessionClock = getServerGlobalSessionClock();
  const sessionFilteredEvalRaw = applyAiSessionBiasFilterToEval({
    evalResult: signalEval,
    marketStructure,
    sessionClock: freshSessionClock,
    filterMode: meja1CfgFresh.sessionBiasFilterMode ?? 'AI_ADAPTIVE',
    momentumMeta: {
      adxM15: resolvedAdxM15,
      adxM15Slope: resolvedAdxM15Slope,
      adxM5: resolvedAdxM5,
      adxM5Slope: resolvedAdxM5Slope,
    },
  });

  const resolvedAllTeamParams = resolveActiveAuditorRules().teamDeskParams;
  const atrVolatilitySynergy = computeSessionAtrVolatilitySynergy({
    sessionClock: freshSessionClock,
    atrM1: cachedPrecisionBarsSnapshot.atrM1,
    atrM5: cachedPrecisionBarsSnapshot.atrM5,
    atrM15: cachedPrecisionBarsSnapshot.atrM15,
    atrH1: cachedStructureBars.atrH1,
    liveSpreadUsd: FIXED_RISK_SPREAD_USD,
    observedBrokerSpreadUsd: cachedGoldSpot.spread,
    spotPrice: effectiveSpotPrice,
    topDown: sessionFilteredEvalRaw.topDown,
    effectiveBias: sessionFilteredEvalRaw.effectiveBias,
    volatilityBars: buildRecentXauVolatilityBars(),
    m15Bars: cachedStructureBars.M15,
    volatilityGuardAtrMax: resolvedAllTeamParams.meja5Risk.volatilityGuardAtrMax,
  });

  const sessionFilteredEval = applyAtrVolatilitySynergyToEval(
    sessionFilteredEvalRaw,
    atrVolatilitySynergy
  );

  const precision = computeStructuralPrecisionSnapshot({
    effectiveBias: sessionFilteredEval.effectiveBias,
    momentumPhase: sessionFilteredEval.topDown.momentumPhase,
    baseLimitDistUsd: sessionFilteredEval.limitLegDistanceUsd,
    baseStopDistUsd: sessionFilteredEval.stopLegDistanceUsd,
    meja1Cfg: meja1CfgFresh,
    marketStructure,
    spotPrice: effectiveSpotPrice,
  });

  const resolvedDiDiffM15 = Number(Math.abs(resolvedPlusDi14 - resolvedMinusDi14).toFixed(2));
  const resolvedDiDiffM15Prev = Number(Math.abs(resolvedPlusDi14Prev - resolvedMinusDi14Prev).toFixed(2));
  const resolvedActiveSession = freshSessionClock.activeSession;

  const liveMacroTrendBias = resolveMacroH4H1TrendBias(
    sessionFilteredEval.topDown,
    sessionFilteredEval.effectiveBias
  );
  const liquiditySweep = computeLiquiditySweepSnapshot({
    effectiveBias: sessionFilteredEval.effectiveBias,
    macroReferenceBias: liveMacroTrendBias,
    spotPrice: effectiveSpotPrice,
    atrByTf: {
      H1: cachedStructureBars.atrH1,
      M15: cachedPrecisionBarsSnapshot.atrM15,
      M5: cachedPrecisionBarsSnapshot.atrM5,
      M1: cachedPrecisionBarsSnapshot.atrM1,
    },
    adxByTf: {
      H1: { adx: resolvedAdxH1, adxSlope: resolvedAdxH1Slope, plusDi: resolvedDiPlusH1, minusDi: resolvedDiMinusH1, diDiff: resolvedDiDiffH1 },
      M15: { adx: resolvedAdxM15, adxSlope: resolvedAdxM15Slope, plusDi: resolvedPlusDi14, minusDi: resolvedMinusDi14, diDiff: resolvedDiDiffM15 },
      M5: { adx: resolvedAdxM5, adxSlope: resolvedAdxM5Slope, plusDi: resolvedDiPlusM5, minusDi: resolvedDiMinusM5, diDiff: resolvedDiDiffM5 },
      M1: { adx: resolvedAdxM1, adxSlope: resolvedAdxM1Slope, plusDi: resolvedDiPlusM1, minusDi: resolvedDiMinusM1, diDiff: resolvedDiDiffM1 },
    },
    marketStructure,
  });

  const pullbackReversal = computePullbackReversalSnapshot({
    effectiveBias: sessionFilteredEval.effectiveBias,
    topDown: sessionFilteredEval.topDown,
    adxM1: resolvedAdxM1,
    adxM1Slope: resolvedAdxM1Slope,
    diPlusM1: resolvedDiPlusM1,
    diMinusM1: resolvedDiMinusM1,
    diDiffM1: resolvedDiDiffM1,
    adxM5: resolvedAdxM5,
    adxM5Slope: resolvedAdxM5Slope,
    diPlusM5: resolvedDiPlusM5,
    diMinusM5: resolvedDiMinusM5,
    diDiffM5: resolvedDiDiffM5,
    adxM15: resolvedAdxM15,
    adxM15Slope: resolvedAdxM15Slope,
    plusDi14: resolvedPlusDi14,
    minusDi14: resolvedMinusDi14,
    diDiffM15: resolvedDiDiffM15,
    diDiffM15Prev: resolvedDiDiffM15Prev,
    adxH1: resolvedAdxH1,
    adxH1Slope: resolvedAdxH1Slope,
    adxH4Slope: resolvedAdxH4Slope,
    spotPrice: effectiveSpotPrice,
    atrM15: cachedPrecisionBarsSnapshot.atrM15,
    liquiditySweep,
    marketStructure,
  });

  const downTopFlip = computeDownTopFlipSnapshot({
    topDown: sessionFilteredEval.topDown,
    effectiveBias: sessionFilteredEval.effectiveBias,
    marketStructure,
    liquiditySweep,
    pullbackReversal,
    minRequiredScore: resolvedAllTeamParams.meja4Flip.minReversalScore,
    atrM15: cachedPrecisionBarsSnapshot.atrM15,
    atrVolatilitySynergy,
    sessionClock: freshSessionClock,
  });

  const sharpBrief = computeAiIndicatorSharpBrief({
    effectiveBias: sessionFilteredEval.effectiveBias,
    biasAlignmentStatus: sessionFilteredEval.biasAlignmentStatus,
    entryAllowed: sessionFilteredEval.entryAllowed,
    topDown: sessionFilteredEval.topDown,
    marketStructure,
    pullbackReversal,
    liquiditySweep,
    downTopFlip,
    atrVolatilitySynergy,
    sessionBiasFilter: sessionFilteredEval.sessionBiasFilter,
    precision,
    activeSession: resolvedActiveSession,
  });

  if (h4Series || h1Series || m30Series || m15Series || m5Series || m1Series) {
    cachedAdxSnapshot = {
      expiresAt: now + 5 * 1000,
      adx14: resolvedAdxH4,
      adxH4Prev: resolvedAdxH4Prev,
      adxH4Slope: resolvedAdxH4Slope,
      diPlusH4: resolvedDiPlusH4,
      diMinusH4: resolvedDiMinusH4,
      diDiffH4: resolvedDiDiffH4,
      adxH1: resolvedAdxH1,
      adxH1Prev: resolvedAdxH1Prev,
      adxH1Slope: resolvedAdxH1Slope,
      diPlusH1: resolvedDiPlusH1,
      diMinusH1: resolvedDiMinusH1,
      diDiffH1: resolvedDiDiffH1,
      adxM30: resolvedAdxM30,
      adxM30Prev: resolvedAdxM30Prev,
      adxM30Slope: resolvedAdxM30Slope,
      diPlusM30: resolvedDiPlusM30,
      diMinusM30: resolvedDiMinusM30,
      diDiffM30: resolvedDiDiffM30,
      adxM15: resolvedAdxM15,
      adxM15Prev: resolvedAdxM15Prev,
      adxM15Slope: resolvedAdxM15Slope,
      adxM5: resolvedAdxM5,
      adxM5Prev: resolvedAdxM5Prev,
      adxM5Slope: resolvedAdxM5Slope,
      diPlusM5: resolvedDiPlusM5,
      diMinusM5: resolvedDiMinusM5,
      diDiffM5: resolvedDiDiffM5,
      adxM1: resolvedAdxM1,
      adxM1Prev: resolvedAdxM1Prev,
      adxM1Slope: resolvedAdxM1Slope,
      diPlusM1: resolvedDiPlusM1,
      diMinusM1: resolvedDiMinusM1,
      diDiffM1: resolvedDiDiffM1,
      plusDi14: resolvedPlusDi14,
      plusDi14Prev: resolvedPlusDi14Prev,
      minusDi14: resolvedMinusDi14,
      minusDi14Prev: resolvedMinusDi14Prev,
      ...sessionFilteredEval,
      limitLegDistanceUsd: precision.recommendedLimitDistUsd,
      stopLegDistanceUsd: precision.recommendedStopDistUsd,
      buyStopDistanceUsd: precision.recommendedStopDistUsd,
      sellStopDistanceUsd: precision.recommendedLimitDistUsd,
      precision,
      marketStructure,
      pullbackReversal,
      liquiditySweep,
      downTopFlip,
      atrVolatilitySynergy,
      sharpBrief,
      sessionBiasFilter: sessionFilteredEval.sessionBiasFilter,
      source: `Top-Down 6-TF (${tfSourceLabels.H4} · ${tfSourceLabels.H1} · ${tfSourceLabels.M30} · ${tfSourceLabels.M15} · ${tfSourceLabels.M5} · ${tfSourceLabels.M1}) · Skor ${sessionFilteredEval.topDown.totalScore}/100 · Konviksi ${sharpBrief.convictionScore}/100 · ${precision.precisionGrade}`,
    };
  }

  const { expiresAt: _ignoredExp, ...snapshotOut } = cachedAdxSnapshot;
  return {
    ...snapshotOut,
    ...sessionFilteredEval,
    limitLegDistanceUsd: precision.recommendedLimitDistUsd,
    stopLegDistanceUsd: precision.recommendedStopDistUsd,
    buyStopDistanceUsd: precision.recommendedStopDistUsd,
    sellStopDistanceUsd: precision.recommendedLimitDistUsd,
    precision,
    marketStructure,
    pullbackReversal,
    liquiditySweep,
    downTopFlip,
    atrVolatilitySynergy,
    sharpBrief,
    sessionBiasFilter: sessionFilteredEval.sessionBiasFilter,
  };
}

// Deteksi hari libur pasar (Sabtu / Minggu waktu lokal WITA - Asia/Makassar)
function getWitaWeekendStatus(date: Date = new Date()): {
  isWeekend: boolean;
  dayNameId: string;
  timeStr: string;
  displayLabel: string;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Makassar',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const weekday = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  const timeStr = `${hour}:${minute} WITA`;

  const dayMap: Record<string, string> = {
    Mon: 'Senin',
    Tue: 'Selasa',
    Wed: 'Rabu',
    Thu: 'Kamis',
    Fri: 'Jumat',
    Sat: 'Sabtu',
    Sun: 'Minggu',
  };

  const isWeekend = weekday === 'Sat' || weekday === 'Sun';
  const dayNameId = dayMap[weekday] || weekday;
  return {
    isWeekend,
    dayNameId,
    timeStr,
    displayLabel: `${dayNameId}, ${timeStr}`,
  };
}

async function buildLiveNewsMarketContext(): Promise<LiveXauMarketContextForNews> {
  const wita = getWitaWeekendStatus();
  const resolved = resolveActiveAuditorRules();
  let spotPrice = 2650;
  try {
    const spot = await fetchLiveSpotAndChange();
    if (Number.isFinite(spot.price) && spot.price > 0) {
      spotPrice = spot.price;
    }
  } catch {
    // Keep fallback spotPrice
  }

  let effectiveBias = 'HOLD';
  let dmsBias = 'CHOPPY';
  let adxH4 = 24;
  let adxM15 = 22;
  let adxM1 = 18;
  let structureBias = 'RANGING';

  try {
    const adx = await fetchM15IndicatorsSnapshot(
      resolved.activeSessionParams.adxH4,
      resolved.activeSessionParams,
      resolved.activeOrderMode,
      resolved.activeAdxOperator,
      resolved.activeBiasMandate,
      spotPrice
    );
    effectiveBias = adx.effectiveBias;
    dmsBias = adx.dmsBias;
    adxH4 = adx.adx14;
    adxM15 = adx.adxM15;
    adxM1 = adx.adxM1;
    structureBias = adx.marketStructure?.structureBias || 'RANGING';
  } catch {
    // Non-fatal fallback for news analysis context
  }

  return {
    spotPrice,
    activeSession: resolved.activeSession,
    effectiveBias,
    dmsBias,
    adxH4,
    adxM15,
    adxM1,
    structureBias,
    witaTimeLabel: wita.displayLabel,
  };
}

function buildLivePsychIntelContext(
  overrides?: Partial<LiveXauContextForPsychIntel>
): LiveXauContextForPsychIntel {
  const resolved = resolveActiveAuditorRules();
  const wita = getWitaWeekendStatus();
  const cachedSweep = cachedAdxSnapshot?.liquiditySweep;
  const cachedOpposingSweep = Boolean(
    cachedSweep && cachedSweep.sweepType !== 'NONE' && cachedSweep.opposesEffectiveBias
  );

  return {
    spotPrice:
      overrides?.spotPrice && Number.isFinite(overrides.spotPrice) && overrides.spotPrice > 100
        ? overrides.spotPrice
        : cachedGoldSpot.price > 100
          ? cachedGoldSpot.price
          : 2650,
    activeSession: overrides?.activeSession ?? resolved.activeSession,
    effectiveBias: overrides?.effectiveBias ?? cachedAdxSnapshot?.effectiveBias ?? 'HOLD',
    dmsBias: overrides?.dmsBias ?? cachedAdxSnapshot?.dmsBias ?? 'CHOPPY',
    structureBias:
      overrides?.structureBias ?? cachedAdxSnapshot?.marketStructure?.structureBias ?? 'RANGING',
    adxH4: overrides?.adxH4 ?? cachedAdxSnapshot?.adx14 ?? 20,
    adxM15: overrides?.adxM15 ?? cachedAdxSnapshot?.adxM15 ?? 20,
    diDiffM15: overrides?.diDiffM15 ?? cachedAdxSnapshot?.diDiff ?? 0,
    atrM15:
      overrides?.atrM15 ??
      cachedAdxSnapshot?.atrVolatilitySynergy?.atrM15 ??
      cachedPrecisionBarsSnapshot.atrM15 ??
      2.5,
    recentM15Bars: overrides?.recentM15Bars ?? cachedStructureBars.M15,
    recentH1Bars: overrides?.recentH1Bars ?? cachedStructureBars.H1,
    opposingLiquiditySweepActive:
      overrides?.opposingLiquiditySweepActive ?? cachedOpposingSweep,
    opposingSweepLabel:
      overrides?.opposingSweepLabel !== undefined
        ? overrides.opposingSweepLabel
        : cachedOpposingSweep
          ? cachedSweep?.summaryLabel ?? null
          : null,
    witaTimeLabel: overrides?.witaTimeLabel ?? wita.displayLabel,
  };
}

function getEnrichedMeja6NewsIntelSnapshot(
  nowMs = Date.now(),
  psychOverrides?: Partial<LiveXauContextForPsychIntel>,
  triggerBackgroundPsychSync = true
) {
  const newsSnap = getLiveMeja6NewsIntelSnapshot(nowMs);
  const psychCtx = buildLivePsychIntelContext(psychOverrides);
  if (triggerBackgroundPsychSync) {
    const autoCheck = shouldAutoSyncExternalPsychLevels(psychCtx.activeSession, nowMs);
    if (autoCheck.needed) {
      void syncExternalPsychLevelsIntel({
        marketCtx: psychCtx,
        trigger: autoCheck.trigger,
        forceRefresh: false,
      }).catch((err) => {
        console.log('[MEJA 6 PSYCH INTEL] Background auto-sync memakai fallback aman:', err?.message || err);
      });
    }
  }
  const psychLevelIntel = getLiveMeja6PsychIntelSnapshot(psychCtx, nowMs);
  return {
    ...newsSnap,
    psychLevelIntel,
  };
}

async function triggerMeja6NewsSync(
  forceManualRefresh = false,
  psychTrigger?: 'STARTUP' | 'SESSION_CHANGE' | 'AUTO_15M' | 'MANUAL_NEWS_SYNC'
) {
  const marketCtx = await buildLiveNewsMarketContext();
  const normalizedPsychSession: TradingSessionKey =
    marketCtx.activeSession === 'Asia' ||
    marketCtx.activeSession === 'London' ||
    marketCtx.activeSession === 'NewYork'
      ? marketCtx.activeSession
      : resolveActiveAuditorRules().activeSession;
  const psychCtx = buildLivePsychIntelContext({
    spotPrice: marketCtx.spotPrice,
    activeSession: normalizedPsychSession,
    effectiveBias: marketCtx.effectiveBias,
    dmsBias: marketCtx.dmsBias,
    structureBias: marketCtx.structureBias,
    adxH4: marketCtx.adxH4,
    adxM15: marketCtx.adxM15,
    witaTimeLabel: marketCtx.witaTimeLabel,
  });

  const [newsOutcome, psychOutcome] = await Promise.allSettled([
    syncForexFactoryAndAnalyze({
      marketCtx,
      forceManualRefresh,
      preferredModel: 'gemini-4-hydrogen',
    }),
    syncExternalPsychLevelsIntel({
      marketCtx: psychCtx,
      trigger: psychTrigger ?? (forceManualRefresh ? 'MANUAL_NEWS_SYNC' : undefined),
      forceRefresh: forceManualRefresh,
    }),
  ]);

  const newsSnap =
    newsOutcome.status === 'fulfilled'
      ? newsOutcome.value
      : getLiveMeja6NewsIntelSnapshot();
  const psychSnap =
    psychOutcome.status === 'fulfilled'
      ? psychOutcome.value
      : getLiveMeja6PsychIntelSnapshot(psychCtx);

  return {
    ...newsSnap,
    psychLevelIntel: psychSnap,
  };
}

// 0. Meja 6 Jurnal — Forex Factory Economic Calendar (CNY, GBP, USD | Medium & High Impact) + Auto External Psychological Levels -> AI Indicator & AI Auditor
app.get('/api/news/forex-factory', async (_req: Request, res: Response) => {
  try {
    const nowMs = Date.now();
    const current = getEnrichedMeja6NewsIntelSnapshot(nowMs, undefined, false);
    const fetchedMs = current.fetchedAt ? Date.parse(current.fetchedAt) : 0;
    const isNewsStale = !fetchedMs || nowMs - fetchedMs >= FF_AUTO_REFRESH_TTL_MS || !current.aiAnalysis;
    const psychAutoCheck = shouldAutoSyncExternalPsychLevels(
      resolveActiveAuditorRules(nowMs).activeSession,
      nowMs
    );
    const snapshot =
      isNewsStale || psychAutoCheck.needed
        ? await triggerMeja6NewsSync(false, psychAutoCheck.needed ? psychAutoCheck.trigger : undefined)
        : current;
    res.json({
      success: true,
      data: snapshot,
    });
  } catch (err: any) {
    res.status(200).json({
      success: true,
      data: getEnrichedMeja6NewsIntelSnapshot(Date.now(), undefined, false),
      warning: err?.message || 'Menggunakan snapshot berita terakhir.',
    });
  }
});

app.post('/api/news/forex-factory/refresh', async (_req: Request, res: Response) => {
  try {
    const snapshot = await triggerMeja6NewsSync(true, 'MANUAL_NEWS_SYNC');
    res.json({
      success: true,
      data: snapshot,
    });
  } catch (err: any) {
    res.status(200).json({
      success: false,
      message: err?.message || 'Gagal memperbarui berita Forex Factory.',
      data: getEnrichedMeja6NewsIntelSnapshot(Date.now(), undefined, false),
    });
  }
});

function buildRecentXauVolatilityBars() {
  const sourceBars =
    cachedStructureBars.H1.filter((b) => typeof b.timeSec === 'number' && b.timeSec > 0).length >= 16
      ? cachedStructureBars.H1
      : cachedStructureBars.M15;

  const timestamped = sourceBars
    .filter((b): b is OhlcBar & { timeSec: number } => typeof b.timeSec === 'number' && Number.isFinite(b.timeSec) && b.timeSec > 0)
    .slice(-84);

  if (timestamped.length === 0) return [];

  const ranges = timestamped
    .map((b) => Math.max(0, b.high - b.low))
    .filter((r) => Number.isFinite(r) && r > 0)
    .sort((a, b) => a - b);
  const medianRangeUsd = Math.max(
    1.5,
    ranges.length > 0 ? ranges[Math.floor(ranges.length / 2)] : 4.0
  );

  return timestamped.map((b) => {
    const rangeUsd = Number(Math.max(0, b.high - b.low).toFixed(2));
    const bodyUsd = Number(Math.abs(b.close - b.open).toFixed(2));
    const spikeRatio = Number((rangeUsd / medianRangeUsd).toFixed(2));
    return {
      timeMs: b.timeSec * 1000,
      open: Number(b.open.toFixed(2)),
      high: Number(b.high.toFixed(2)),
      low: Number(b.low.toFixed(2)),
      close: Number(b.close.toFixed(2)),
      rangeUsd,
      bodyUsd,
      spikeRatio,
      isSpike: spikeRatio >= 1.5 && rangeUsd >= 4.0,
    };
  });
}

// 1. Lightweight Market Feed for 60-Second Mechanical OCO Stop Engine (Live BBO Spot, USD/IDR, H4+M15 ADX & DMS Dynamic Distance)
app.get('/api/market/engine-feed', async (_req: Request, res: Response) => {
  try {
    const wita = getWitaWeekendStatus();
    const sessionClock = getServerGlobalSessionClock();
    const resolved = resolveActiveAuditorRules();
    const activeSession = resolved.activeSession;
    const activeSessionParams = resolved.activeSessionParams;
    const activeOrderMode = resolved.activeOrderMode;
    const sessionOrderModes = resolved.sessionOrderModes;
    const activeAdxOperator = resolved.activeAdxOperator;
    const sessionAdxOperators = resolved.sessionAdxOperators;
    const activeBiasMandate = resolved.activeBiasMandate;
    const sessionBiasMandates = resolved.sessionBiasMandates;
    const [spot, usdIdr] = await Promise.all([
      fetchLiveSpotAndChange(),
      fetchUsdIdrRate(),
    ]);
    const adx = await fetchM15IndicatorsSnapshot(
      activeSessionParams.adxH4,
      activeSessionParams,
      activeOrderMode,
      activeAdxOperator,
      activeBiasMandate,
      spot.price
    );

    const feedSetupGrade = evaluateServerSetupQualityGrade({
      indicators: adx,
      liveSpread: FIXED_RISK_SPREAD_USD,
      meja5: resolved.teamDeskParams.meja5Risk,
    });
    const feedSideCaution: DeskCautionMode =
      adx.effectiveBias === 'BULLISH'
        ? resolved.teamDeskParams.meja2Buy.cautionMode
        : adx.effectiveBias === 'BEARISH'
          ? resolved.teamDeskParams.meja3Sell.cautionMode
          : 'NORMAL';
    const feedManualBaseIdr = resolveManualBaseBalanceIdr();
    const feedCapital = resolveLiveCompoundingCapital({
      usdIdrRate: usdIdr,
      fallbackBaseBalanceIdr: feedManualBaseIdr,
    });
    const feedLotAudit = computeServerAdaptiveLotAudit({
      equityIdr: feedCapital.liveBalanceIdr,
      manualBaseBalanceIdr: feedManualBaseIdr,
      capitalSource: feedCapital.source,
      rawExnessBalance: feedCapital.rawBalance,
      rawExnessCurrency: feedCapital.currency,
      plan: latestSyncedCompoundingPlan,
      effectiveSlUsd: adx.adaptiveSlUsd,
      usdIdrRate: usdIdr,
      setupGrade: feedSetupGrade,
      meja5: resolved.teamDeskParams.meja5Risk,
      aiContext: {
        auditorCooldownActive:
          Math.max(resolved.activeDirective?.cooldownUntil ?? 0, latestSyncedAuditorCooldownUntil) > Date.now(),
        sideCautionMode: feedSideCaution,
        biasAlignmentStatus: adx.biasAlignmentStatus,
        marketStructure: adx.marketStructure,
      },
    });

    const nowFeedMs = Date.now();
    const activeMeetingForFeed: MeetingRoomSessionState | null = latestMeetingSession
      ? {
          ...latestMeetingSession,
          active: latestMeetingSession.active && latestMeetingSession.endsAt > nowFeedMs,
          remainingSec: Math.max(0, Math.ceil((latestMeetingSession.endsAt - nowFeedMs) / 1000)),
        }
      : null;

    const primaryFeedAccountState = Array.from(accountEngineStates.values())[0] ?? null;
    const feedDeskCompliance = buildDeskCommandComplianceMatrix({
      indicators: adx,
      teamParams: resolved.teamDeskParams,
      lotAudit: feedLotAudit,
      liveExnessCapital: feedCapital,
      meetingSession: activeMeetingForFeed,
      liveSpread: FIXED_RISK_SPREAD_USD,
      activeSession,
      activePendingConfig: primaryFeedAccountState?.activePendingConfig ?? null,
      lastValidationResult: primaryFeedAccountState?.lastValidationResult ?? null,
    });

    if (
      adx.downTopFlip?.flipReady &&
      adx.downTopFlip.proactiveScout?.auditorVerdict === 'REJECTED_DANGEROUS_FLIP' &&
      adx.downTopFlip.proactiveScout.vetoAssessment?.isVetoed &&
      adx.atrVolatilitySynergy &&
      adx.downTopFlip.proactiveScout.proactiveMode !== 'STANDBY'
    ) {
      recordFlipVetoEvent({
        assessment: adx.downTopFlip.proactiveScout.vetoAssessment,
        proactiveMode: adx.downTopFlip.proactiveScout.proactiveMode,
        synergy: adx.atrVolatilitySynergy,
        downTopScore: adx.downTopFlip.downTopScore,
        minRequiredScore: adx.downTopFlip.minRequiredScore,
        nowMs: nowFeedMs,
      });
    }

    const feedNewsSnap = getEnrichedMeja6NewsIntelSnapshot(nowFeedMs, {
      spotPrice: spot.price,
      activeSession,
      effectiveBias: adx.effectiveBias,
      dmsBias: adx.dmsBias,
      structureBias: adx.marketStructure?.structureBias,
      adxH4: adx.adx14,
      adxM15: adx.adxM15,
      diDiffM15: adx.diDiff,
      atrM15: adx.atrVolatilitySynergy?.atrM15 ?? cachedPrecisionBarsSnapshot.atrM15 ?? 2.5,
      opposingLiquiditySweepActive: Boolean(
        adx.liquiditySweep && adx.liquiditySweep.sweepType !== 'NONE' && adx.liquiditySweep.opposesEffectiveBias
      ),
      opposingSweepLabel:
        adx.liquiditySweep && adx.liquiditySweep.sweepType !== 'NONE' && adx.liquiditySweep.opposesEffectiveBias
          ? adx.liquiditySweep.summaryLabel
          : null,
    });
    const feedSessionTargetsSnap = getDualSessionTargetSnapshot(activeSession, nowFeedMs);
    const feedAntiDeadlockRes = evaluateAntiDeadlockAndAutoDecay({
      nowMs: nowFeedMs,
      resolved,
      indicators: adx,
      isWeekendWita: wita.isWeekend,
      isOcoSessionLocked: Boolean(feedSessionTargetsSnap.oco.locked),
      hasOpenOrPendingOco: false,
      hasNewsHalt: Boolean(
        feedNewsSnap?.activeCatalystEvents?.some(
          (ev) => ev.impact === 'High' && Math.abs(ev.minutesUntilRelease) <= 15
        )
      ),
      placedEntryNow: false,
    });
    const resolvedAfterGuard = feedAntiDeadlockRes.mutatedRules
      ? resolveActiveAuditorRules(nowFeedMs)
      : resolved;
    const effectiveFeedSessionParams = resolvedAfterGuard.activeSessionParams;
    const effectiveFeedBiasMandate = resolvedAfterGuard.activeBiasMandate;
    const effectiveFeedBiasMandates = resolvedAfterGuard.sessionBiasMandates;

    const m15TfFeed = adx.topDown?.timeframes?.find((t) => t.tf === 'M15');
    const feedOcoBiasReason = adx.topDown
      ? `6-TF ${adx.topDown.totalScore}/${adx.topDown.minScoreRequired} · ${adx.topDown.consensusBias}`
      : `Bias OCO ${adx.effectiveBias}`;
    const feedGeminiSyncMeta = buildGeminiAuditorSyncMeta(resolvedAfterGuard);
    const ringFeedRes = await evaluateAndRunRingSquad({
      nowMs: nowFeedMs,
      m15Bars: cachedStructureBars.M15,
      bid: spot.bid,
      ask: spot.ask,
      spread: FIXED_RISK_SPREAD_USD,
      observedBrokerSpreadUsd: spot.spread,
      ocoEffectiveBias: adx.effectiveBias,
      ocoBiasReason: feedOcoBiasReason,
      ocoBiasMandate: effectiveFeedBiasMandate,
      ocoBiasAlignmentStatus: adx.biasAlignmentStatus,
      ocoStructureOpposingBlocked: Boolean(adx.marketStructure?.opposingZoneBlocking),
      adxM15: m15TfFeed?.adx ?? adx.adxM15 ?? 0,
      adxM15Slope: m15TfFeed?.adxSlope ?? adx.adxM15Slope ?? 0,
      plusDiM15: m15TfFeed?.plusDi ?? adx.plusDi14 ?? 0,
      minusDiM15: m15TfFeed?.minusDi ?? adx.minusDi14 ?? 0,
      atrM15: adx.atrVolatilitySynergy?.atrM15 ?? cachedPrecisionBarsSnapshot.atrM15 ?? 2.5,
      adxThresholdM15: effectiveFeedSessionParams.adxM15 ?? 15,
      diffThresholdM15: effectiveFeedSessionParams.diffM15 ?? 1.5,
      adxOperator: activeAdxOperator,
      sessionParams6Tf: effectiveFeedSessionParams,
      topDown6Tf: adx.topDown ?? null,
      macroMicroBias: adx.topDown?.macroMicroBias ?? null,
      geminiAuditorSyncMeta: feedGeminiSyncMeta,
      marketStructure: adx.marketStructure ?? null,
      pullbackReversal: adx.pullbackReversal ?? null,
      liquiditySweep: adx.liquiditySweep ?? null,
      equityIdr: feedCapital.liveBalanceIdr,
      baseBalanceIdr: feedManualBaseIdr,
      usdIdrRate: usdIdr,
      sessionClock,
      atrVolatilitySynergy: adx.atrVolatilitySynergy,
      newsIntel: feedNewsSnap,
      auditorCooldownActive:
        Math.max(resolvedAfterGuard.activeDirective?.cooldownUntil ?? 0, latestSyncedAuditorCooldownUntil) > nowFeedMs,
      buyCautionMode: resolvedAfterGuard.teamDeskParams.meja2Buy.cautionMode,
      sellCautionMode: resolvedAfterGuard.teamDeskParams.meja3Sell.cautionMode,
      isWeekendWita: wita.isWeekend,
      allowLiveExecution: false,
    });
    const feedAntiDeadlockSnapshot: AuditorAntiDeadlockSnapshot = {
      ...feedAntiDeadlockRes.snapshot,
      ringSquadGuard: ringFeedRes.snapshot.antiDeadlock,
    };
    antiDeadlockRuntime.lastSnapshot = feedAntiDeadlockSnapshot;
    const feedDualTeamApprovalRes = evaluateAiAuditorDualTeamApproval({
      nowMs: nowFeedMs,
      resolved: resolvedAfterGuard,
      indicators: adx,
      ringSquadSnapshot: ringFeedRes.snapshot,
      isWeekendWita: wita.isWeekend,
      isOcoSessionLocked: Boolean(feedSessionTargetsSnap.oco.locked),
      auditorCooldownActive:
        Math.max(resolvedAfterGuard.activeDirective?.cooldownUntil ?? 0, latestSyncedAuditorCooldownUntil) > nowFeedMs,
      newsIntel: feedNewsSnap,
      emitTransitionLogs: false,
    });

    res.json({
      success: true,
      data: {
        xauusd: spot.price,
        xauusdChange: spot.changePct,
        bid: spot.bid,
        ask: spot.ask,
        spread: spot.spread,
        priceSource: spot.source,
        usdIdr,
        adx14: adx.adx14,
        adxH4Slope: adx.adxH4Slope,
        diDiffH4: adx.diDiffH4,
        adxH1: adx.adxH1,
        adxH1Slope: adx.adxH1Slope,
        diDiffH1: adx.diDiffH1,
        adxM30: adx.adxM30,
        adxM30Slope: adx.adxM30Slope,
        diDiffM30: adx.diDiffM30,
        adxM15: adx.adxM15,
        adxM15Slope: adx.adxM15Slope,
        adxM5: adx.adxM5,
        adxM5Slope: adx.adxM5Slope,
        diDiffM5: adx.diDiffM5,
        adxM1: adx.adxM1,
        adxM1Slope: adx.adxM1Slope,
        diDiffM1: adx.diDiffM1,
        adxEffective: adx.adxEffective,
        plusDi14: adx.plusDi14,
        minusDi14: adx.minusDi14,
        diDiff: adx.diDiff,
        dmsBias: adx.dmsBias,
        topDown: adx.topDown,
        ocoDistanceUsd: adx.ocoDistanceUsd,
        buyStopDistanceUsd: adx.buyStopDistanceUsd,
        sellStopDistanceUsd: adx.sellStopDistanceUsd,
        limitLegDistanceUsd: adx.limitLegDistanceUsd,
        stopLegDistanceUsd: adx.stopLegDistanceUsd,
        priorityLeg: adx.priorityLeg,
        effectiveBias: adx.effectiveBias,
        biasAlignmentStatus: adx.biasAlignmentStatus,
        ocoBracketPairLabel: adx.ocoBracketPairLabel,
        adaptiveSlUsd: adx.adaptiveSlUsd,
        adaptiveSlTierLabel: adx.adaptiveSlTierLabel,
        activeOrderMode,
        sessionOrderModes,
        activeAdxOperator,
        sessionAdxOperators,
        activeBiasMandate: effectiveFeedBiasMandate,
        sessionBiasMandates: effectiveFeedBiasMandates,
        entryAllowed: adx.entryAllowed,
        antiFakeoutReason: adx.antiFakeoutReason,
        adxSource: adx.source,
        activeSession,
        activeSessionParams: effectiveFeedSessionParams,
        allSessionParams: resolvedAfterGuard.sessionParams,
        auditorUpdatedAt:
          resolvedAfterGuard.authoritativeUpdatedAt > 0
            ? new Date(resolvedAfterGuard.authoritativeUpdatedAt).toISOString()
            : undefined,
        precision: adx.precision,
        marketStructure: adx.marketStructure,
        pullbackReversal: adx.pullbackReversal,
        liquiditySweep: adx.liquiditySweep,
        downTopFlip: adx.downTopFlip,
        sharpBrief: adx.sharpBrief,
        liveExnessCapital: feedCapital,
        meetingSession: activeMeetingForFeed,
        deskCompliance: feedDeskCompliance,
        sessionClock,
        sessionBiasFilter: adx.sessionBiasFilter,
        lotAudit: feedLotAudit,
        newsIntel: feedNewsSnap,
        recentVolatilityBars: buildRecentXauVolatilityBars(),
        atrVolatilitySynergy: adx.atrVolatilitySynergy,
        lastFlipVetoEvent: lastGlobalFlipVetoEvent,
        recentFlipVetoes: recentFlipVetoesHistory,
        ringSquad: ringFeedRes.snapshot,
        sessionTargets: feedSessionTargetsSnap,
        antiDeadlock: feedAntiDeadlockSnapshot,
        macroMicroBias: adx.topDown?.macroMicroBias,
        dualTeamEntryApproval: feedDualTeamApprovalRes.snapshot,
        crossDeskLearning: latestCrossDeskLearning,
        isWeekendWita: wita.isWeekend,
        witaTimeStr: wita.displayLabel,
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      message: err?.message || 'Gagal mengambil engine feed.',
    });
  }
});

// Force re-calibrate & sync AI Indicator Session ATR & Volatility Rules + Meja 5 Hybrid ATR Guard Report
app.post('/api/engine/resync-atr-rules', async (_req: Request, res: Response) => {
  try {
    cachedAdxSnapshot.expiresAt = 0;
    forceNextMeja5AtrReport = true;
    const resolved = resolveActiveAuditorRules();
    const spot = await fetchLiveSpotAndChange();
    const adx = await fetchM15IndicatorsSnapshot(
      resolved.activeSessionParams.adxH4,
      resolved.activeSessionParams,
      resolved.activeOrderMode,
      resolved.activeAdxOperator,
      resolved.activeBiasMandate,
      spot.price
    );
    const m5g = adx.atrVolatilitySynergy?.meja5AtrGuard;
    return res.json({
      success: true,
      message: m5g
        ? `Analisa ATR Meja 5 (${m5g.guardTier === 'BLOKIR' ? 'DARURAT' : m5g.guardTier === 'WASPADA' ? 'WASPADA/CATATAN' : 'NORMAL'} · Batas Darurat $${m5g.adaptiveCeilingUsd.toFixed(2)} · Rolling ${m5g.rollingRatio.toFixed(2)}x · Spread Tetap $${FIXED_RISK_SPREAD_USD.toFixed(2)}) dilaporkan ke AI Indikator (pemegang hak VETO tunggal).`
        : `Rule ATR & Volatility 4 sesi berhasil dikalibrasi ulang (${adx.atrVolatilitySynergy?.activeProfileKey ?? resolved.activeSession}).`,
      atrVolatilitySynergy: adx.atrVolatilitySynergy,
      downTopFlip: adx.downTopFlip,
      sharpBrief: adx.sharpBrief,
      lastFlipVetoEvent: lastGlobalFlipVetoEvent,
      recentFlipVetoes: recentFlipVetoesHistory,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal sinkronisasi ulang rule ATR sesi.',
    });
  }
});

// Clear AI Indicator FLIP VETO history log
app.post('/api/engine/clear-flip-vetoes', (_req: Request, res: Response) => {
  recentFlipVetoesHistory = [];
  lastGlobalFlipVetoEvent = null;
  lastGlobalFlipVetoSig = '';
  lastGlobalFlipVetoAt = 0;
  for (const state of accountEngineStates.values()) {
    state.lastFlipVetoEvent = null;
  }
  return res.json({
    success: true,
    message: 'Riwayat VETO FLIP AI Indikator dibersihkan.',
    recentFlipVetoes: [],
    lastFlipVetoEvent: null,
  });
});

// ICT-DMS Ring Squad Status, Live Toggle, & Manual M15 Evaluation
app.get('/api/ring-squad/status', (_req: Request, res: Response) => {
  return res.json({
    success: true,
    ringSquad: getLatestRingSquadSnapshot(),
  });
});

app.post('/api/ring-squad/toggle', async (req: Request, res: Response) => {
  try {
    const enabled = Boolean(req.body?.enabled);
    const toggled = setRingSquadEnabled(enabled);
    return res.json({
      success: true,
      enabled: toggled.enabled,
      logEntry: toggled.logEntry,
      ringSquad: toggled.snapshot,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal mengubah status ICT-DMS Ring Squad.',
    });
  }
});

app.post('/api/ring-squad/evaluate', async (_req: Request, res: Response) => {
  try {
    const nowEvalMs = Date.now();
    const wita = getWitaWeekendStatus();
    const sessionClock = getServerGlobalSessionClock();
    const resolved = resolveActiveAuditorRules();
    const [spot, usdIdr] = await Promise.all([fetchLiveSpotAndChange(), fetchUsdIdrRate()]);
    const adx = await fetchM15IndicatorsSnapshot(
      resolved.activeSessionParams.adxH4,
      resolved.activeSessionParams,
      resolved.activeOrderMode,
      resolved.activeAdxOperator,
      resolved.activeBiasMandate,
      spot.price
    );
    const manualBase = resolveManualBaseBalanceIdr();
    const liveCap = resolveLiveCompoundingCapital({
      usdIdrRate: usdIdr,
      fallbackBaseBalanceIdr: manualBase,
    });
    const m15Tf = adx.topDown?.timeframes?.find((t) => t.tf === 'M15');
    const evalOcoBiasReason = adx.topDown
      ? `6-TF ${adx.topDown.totalScore}/${adx.topDown.minScoreRequired} · ${adx.topDown.consensusBias}`
      : `Bias OCO ${adx.effectiveBias}`;
    const evalRes = await evaluateAndRunRingSquad({
      nowMs: nowEvalMs,
      m15Bars: cachedStructureBars.M15,
      bid: spot.bid,
      ask: spot.ask,
      spread: FIXED_RISK_SPREAD_USD,
      observedBrokerSpreadUsd: spot.spread,
      ocoEffectiveBias: adx.effectiveBias,
      ocoBiasReason: evalOcoBiasReason,
      ocoBiasMandate: resolved.activeBiasMandate,
      ocoBiasAlignmentStatus: adx.biasAlignmentStatus,
      ocoStructureOpposingBlocked: Boolean(adx.marketStructure?.opposingZoneBlocking),
      adxM15: m15Tf?.adx ?? adx.adxM15 ?? 0,
      adxM15Slope: m15Tf?.adxSlope ?? adx.adxM15Slope ?? 0,
      plusDiM15: m15Tf?.plusDi ?? adx.plusDi14 ?? 0,
      minusDiM15: m15Tf?.minusDi ?? adx.minusDi14 ?? 0,
      atrM15: adx.atrVolatilitySynergy?.atrM15 ?? cachedPrecisionBarsSnapshot.atrM15 ?? 2.5,
      adxThresholdM15: resolved.activeSessionParams.adxM15 ?? 15,
      diffThresholdM15: resolved.activeSessionParams.diffM15 ?? 1.5,
      adxOperator: resolved.activeAdxOperator,
      sessionParams6Tf: resolved.activeSessionParams,
      topDown6Tf: adx.topDown ?? null,
      macroMicroBias: adx.topDown?.macroMicroBias ?? null,
      geminiAuditorSyncMeta: buildGeminiAuditorSyncMeta(resolved),
      marketStructure: adx.marketStructure ?? null,
      pullbackReversal: adx.pullbackReversal ?? null,
      liquiditySweep: adx.liquiditySweep ?? null,
      equityIdr: liveCap.liveBalanceIdr,
      baseBalanceIdr: manualBase,
      usdIdrRate: usdIdr,
      sessionClock,
      atrVolatilitySynergy: adx.atrVolatilitySynergy,
      newsIntel: getEnrichedMeja6NewsIntelSnapshot(nowEvalMs, {
        spotPrice: spot.price,
        activeSession: resolved.activeSession,
        effectiveBias: adx.effectiveBias,
        dmsBias: adx.dmsBias,
        structureBias: adx.marketStructure?.structureBias,
        adxH4: adx.adx14,
        adxM15: adx.adxM15,
        diDiffM15: adx.diDiff,
        atrM15: adx.atrVolatilitySynergy?.atrM15 ?? cachedPrecisionBarsSnapshot.atrM15 ?? 2.5,
      }),
      auditorCooldownActive:
        Math.max(resolved.activeDirective?.cooldownUntil ?? 0, latestSyncedAuditorCooldownUntil) > nowEvalMs,
      buyCautionMode: resolved.teamDeskParams.meja2Buy.cautionMode,
      sellCautionMode: resolved.teamDeskParams.meja3Sell.cautionMode,
      isWeekendWita: wita.isWeekend,
      allowLiveExecution: false,
    });
    return res.json({
      success: true,
      ringSquad: evalRes.snapshot,
      emittedLogs: evalRes.emittedLogs,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal menjalankan evaluasi M15 ICT-DMS Ring Squad.',
    });
  }
});

// Separate Per-Session Profit/Loss Target Guard API (Tim OCO & Tim ICT independent)
app.get('/api/session-targets/status', (_req: Request, res: Response) => {
  try {
    const activeSession = getWitaTradingSession();
    return res.json({
      success: true,
      sessionTargets: getDualSessionTargetSnapshot(activeSession),
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal membaca status Target Sesi.',
    });
  }
});

app.post('/api/session-targets/config', (req: Request, res: Response) => {
  try {
    const rawTeam = String(req.body?.team || '').trim().toLowerCase();
    if (rawTeam !== 'oco' && rawTeam !== 'ict') {
      return res.status(400).json({
        success: false,
        message: 'Parameter team tidak valid (harus "oco" atau "ict").',
      });
    }
    const maxLossIdr = req.body?.maxLossIdr !== undefined ? Number(req.body.maxLossIdr) : undefined;
    const targetProfitIdr =
      req.body?.targetProfitIdr !== undefined ? Number(req.body.targetProfitIdr) : undefined;
    const result = updateTeamSessionTargetConfig({
      team: rawTeam,
      maxLossIdr,
      targetProfitIdr,
      activeSession: getWitaTradingSession(),
    });
    if (!result.ok) {
      return res.status(400).json({
        success: false,
        message: result.error || 'Nominal target sesi tidak valid.',
        sessionTargets: result.snapshot,
      });
    }
    return res.json({
      success: true,
      sessionTargets: result.snapshot,
      log: result.log ?? null,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal memperbarui konfigurasi Target Sesi.',
    });
  }
});

app.post('/api/session-targets/unlock', (req: Request, res: Response) => {
  try {
    const rawTeam = String(req.body?.team || '').trim().toLowerCase();
    if (rawTeam !== 'oco' && rawTeam !== 'ict') {
      return res.status(400).json({
        success: false,
        message: 'Parameter team tidak valid (harus "oco" atau "ict").',
      });
    }
    const result = manualUnlockTeamSession({
      team: rawTeam,
      activeSession: getWitaTradingSession(),
    });
    return res.json({
      success: true,
      sessionTargets: result.snapshot,
      log: result.log,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal melakukan manual unlock Target Sesi.',
    });
  }
});

app.post('/api/session-targets/restore', (req: Request, res: Response) => {
  try {
    const incoming = req.body?.sessionTargets;
    const forceOverwrite = Boolean(req.body?.forceOverwrite);
    if (!incoming || typeof incoming !== 'object') {
      return res.status(400).json({
        success: false,
        message: 'Payload sessionTargets tidak valid.',
      });
    }
    const result = restoreDualSessionTargetSnapshot({
      sessionTargets: incoming,
      activeSession: getWitaTradingSession(),
      forceOverwrite,
    });
    return res.json({
      success: true,
      applied: result.applied,
      sessionTargets: result.snapshot,
      log: result.log ?? null,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal memulihkan status Target Sesi.',
    });
  }
});

// Live toggle for AI DST Session Bias Filter mode (AI_ADAPTIVE | STRICT_STRUCTURE | MANUAL_PASSTHROUGH)
app.post('/api/exness/session-bias-filter-mode', (req: Request, res: Response) => {
  try {
    const raw = String(req.body?.mode || '').trim().toUpperCase();
    if (raw !== 'AI_ADAPTIVE' && raw !== 'STRICT_STRUCTURE' && raw !== 'MANUAL_PASSTHROUGH') {
      return res.status(400).json({
        success: false,
        message: 'Mode filter bias sesi tidak valid (AI_ADAPTIVE | STRICT_STRUCTURE | MANUAL_PASSTHROUGH).',
      });
    }
    const mode = raw as SessionBiasFilterMode;
    latestSyncedTeamDeskParams = {
      ...latestSyncedTeamDeskParams,
      meja1Oco: {
        ...latestSyncedTeamDeskParams.meja1Oco,
        sessionBiasFilterMode: mode,
      },
    };
    if (latestAuditorDirective?.teamDeskParams) {
      latestAuditorDirective = {
        ...latestAuditorDirective,
        teamDeskParams: {
          ...latestAuditorDirective.teamDeskParams,
          meja1Oco: {
            ...latestAuditorDirective.teamDeskParams.meja1Oco,
            sessionBiasFilterMode: mode,
          },
        },
      };
    }
    latestSyncedUpdatedAt = Date.now();
    cachedAdxSnapshot.expiresAt = 0;
    savePersistedAuditorSharedState();
    return res.json({
      success: true,
      mode,
      teamDeskParams: latestSyncedTeamDeskParams,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal memperbarui mode filter bias sesi AI.',
    });
  }
});

// Force fresh OHLC + Structural Swing Snap re-analysis (triggered from Meja 1 Precision Panel)
app.post('/api/market/reanalyze-structure', async (_req: Request, res: Response) => {
  try {
    cachedAdxSnapshot.expiresAt = 0;
    cachedGoldSpot.expiresAt = 0;
    const resolved = resolveActiveAuditorRules();
    const spot = await fetchLiveSpotAndChange();
    const adx = await fetchM15IndicatorsSnapshot(
      resolved.activeSessionParams.adxH4,
      resolved.activeSessionParams,
      resolved.activeOrderMode,
      resolved.activeAdxOperator,
      resolved.activeBiasMandate,
      spot.price
    );
    return res.json({
      success: true,
      bid: spot.bid,
      ask: spot.ask,
      spread: spot.spread,
      effectiveBias: adx.effectiveBias,
      limitLegDistanceUsd: adx.limitLegDistanceUsd,
      stopLegDistanceUsd: adx.stopLegDistanceUsd,
      precision: adx.precision,
      marketStructure: adx.marketStructure,
      updatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal menganalisa ulang struktur swing.',
    });
  }
});

function buildFlipForceReevalDiagnosticTree(params: {
  spotPrice: number;
  effectiveBias: EffectiveDirectionalBias;
  topDown: TopDownMomentumSummary;
  marketStructure: MarketStructureSnapshot;
  liquiditySweep: LiquiditySweepSnapshot;
  pullbackReversal: PullbackReversalSnapshot;
  downTopFlip: DownTopFlipSnapshot;
  activeSession: TradingSessionKey;
  adxSource: string;
}): string {
  const {
    spotPrice,
    effectiveBias,
    topDown,
    marketStructure,
    liquiditySweep,
    pullbackReversal,
    downTopFlip,
    activeSession,
    adxSource,
  } = params;

  const h4 = topDown.timeframes.find((t) => t.tf === 'H4');
  const h1 = topDown.timeframes.find((t) => t.tf === 'H1');
  const macroRef = downTopFlip.macroReferenceBias ?? resolveMacroH4H1TrendBias(topDown, effectiveBias);
  const counterTarget = downTopFlip.counterTargetBias ?? downTopFlip.downTopBias;
  const targetBracket =
    counterTarget === 'BULLISH'
      ? 'BUY LIMIT + BUY STOP'
      : counterTarget === 'BEARISH'
        ? 'SELL LIMIT + SELL STOP'
        : 'STANDBY (NO TARGET)';

  const expectedChoch =
    counterTarget === 'BULLISH'
      ? 'CHOCH_BULL'
      : counterTarget === 'BEARISH'
        ? 'CHOCH_BEAR'
        : null;

  const structTfs: StructureTimeframeKey[] = ['M1', 'M5', 'M15', 'H1'];
  const matchedChochTfs: StructureTimeframeKey[] = [];
  const tfStructLines = structTfs.map((tf, idx) => {
    const snap = marketStructure.timeframes[tf];
    const branch = idx === structTfs.length - 1 ? '└─' : '├─';
    if (!snap) {
      return `│  ${branch} ${tf.padEnd(3)} : N/A`;
    }
    const isPureChochMatch = expectedChoch !== null && snap.trendStructure === expectedChoch;
    const isLowerTf = tf === 'M1' || tf === 'M5' || tf === 'M15';
    if (isPureChochMatch && isLowerTf) {
      matchedChochTfs.push(tf);
    }
    const isBosExcluded = snap.trendStructure === 'BOS_BULL' || snap.trendStructure === 'BOS_BEAR';
    const stateTag = isPureChochMatch
      ? `${snap.trendStructure} [${isLowerTf ? 'MATCH' : 'HTF'}]`
      : isBosExcluded
        ? `${snap.trendStructure} [BOS EXCLUDED]`
        : snap.trendStructure;
    const chochPriceStr =
      snap.lastChochPrice != null ? `CHoCH @$${snap.lastChochPrice.toFixed(2)}` : 'CHoCH: none';
    const protStr =
      snap.protectedLevelPrice != null && snap.protectedLevelLabel
        ? `Prot ${snap.protectedLevelLabel} @$${snap.protectedLevelPrice.toFixed(2)}`
        : 'Prot: none';
    return `│  ${branch} ${tf.padEnd(3)} : ${stateTag} | ${chochPriceStr} | Seq: ${snap.swingSequence} | ${protStr}`;
  });

  const freshZonesCount = marketStructure.zones.filter((z) => z.status === 'FRESH').length;
  const stepsSummary = downTopFlip.steps
    .map((s) => {
      const biasShort = s.dmsBias === 'BULLISH' ? 'BULL' : s.dmsBias === 'BEARISH' ? 'BEAR' : 'CHOP';
      return `${s.tf}:${biasShort}(${s.adx.toFixed(1)},+${s.earnedScore}/${s.weight})`;
    })
    .join(' | ');

  const m1Row = downTopFlip.steps[0];
  const gate1Pass = counterTarget !== 'CHOPPY' && downTopFlip.downTopBias !== 'CHOPPY';
  const gate2Pass = downTopFlip.downTopScore >= downTopFlip.minRequiredScore;
  const m1Ignited = Boolean(
    m1Row &&
      counterTarget !== 'CHOPPY' &&
      m1Row.dmsBias === counterTarget &&
      (m1Row.adx >= 14 || m1Row.diDiff >= 2.5)
  );
  const isDeepPullback = downTopFlip.flipQualificationPath === 'DEEP_PULLBACK';
  const gate3Pass = (downTopFlip.alignedLowerTfCount >= 2 || isDeepPullback) && m1Ignited;
  const gate4Pass = downTopFlip.microIgnitionActive !== false;
  const gate5Pass = downTopFlip.structureTrigger !== 'NONE';
  const bonusPts =
    downTopFlip.alignedLowerTfCount >= 1
      ? downTopFlip.structureTrigger === 'BOTH'
        ? 16
        : downTopFlip.structureTrigger === 'EXHAUSTION_PULLBACK'
          ? 12
          : downTopFlip.structureTrigger !== 'NONE'
            ? 10
            : 0
      : 0;

  const h4Desc = h4
    ? `H4 ${h4.dmsBias} ADX ${h4.adx.toFixed(1)} (+DI ${h4.plusDi.toFixed(1)}/-DI ${h4.minusDi.toFixed(1)})`
    : 'H4 N/A';
  const h1Desc = h1
    ? `H1 ${h1.dmsBias} ADX ${h1.adx.toFixed(1)} (+DI ${h1.plusDi.toFixed(1)}/-DI ${h1.minusDi.toFixed(1)})`
    : 'H1 N/A';

  const sweepDesc =
    liquiditySweep.sweepType === 'NONE'
      ? `NONE (Opposes Macro: ${liquiditySweep.opposesEffectiveBias ? 'YES' : 'NO'})`
      : `${liquiditySweep.sweepType} on ${liquiditySweep.sweepTimeframe} @${
          liquiditySweep.sweptLevelPrice != null ? `$${liquiditySweep.sweptLevelPrice.toFixed(2)}` : 'N/A'
        } · Conf ${liquiditySweep.confidenceScore} · ADX/DMS ${liquiditySweep.adxDmsConfirmed ? 'OK' : 'WAIT'} · Opposes Macro: ${
          liquiditySweep.opposesEffectiveBias ? 'YES' : 'NO'
        }`;

  const h4DivergesFromActive = Boolean(
    h4 && h4.dmsBias !== 'CHOPPY' && macroRef !== 'CHOPPY' && h4.dmsBias !== macroRef
  );

  const lines: string[] = [
    `[MEJA 4 FLIP · FORCE RE-EVAL DIAGNOSTIC TREE] @ $${spotPrice.toFixed(2)} | Sesi ${activeSession} (Fresh OHLC · Diagnostic-Only)`,
    `├─ 1. DOWN-TOP M1–M15 TARGET & 6-TF CONTEXT (${adxSource})`,
    `│  ├─ 6-TF Top-Down Context: ${macroRef} (6-TF Consensus: ${topDown.consensusBias} · Bull ${topDown.bullishCount}/6 vs Bear ${topDown.bearishCount}/6)`,
    `│  ├─ H4 / H1 Detail       : ${h4Desc} | ${h1Desc}${h4DivergesFromActive ? ' [H4 DIVERGES FROM 6-TF]' : ''}`,
    `│  ├─ OCO Effective Bias   : ${effectiveBias} (Meja 4 evaluates pure Down-Top M1–M15 + Active FLIP Switch)`,
    `│  └─ FLIP Down-Top Bias   : ${counterTarget} → ${targetBracket}`,
    `├─ 2. STRUCTURE BIAS & CHoCH/BOS MSS DETECTION`,
    `│  ├─ Aggregate Structure  : ${marketStructure.structureBias} · Confluence: ${marketStructure.confluenceStatus} · Fresh Zones: ${freshZonesCount}/${marketStructure.zones.length}`,
    ...tfStructLines,
    `├─ 3. MOMENTUM / REVERSAL PILLARS`,
    `│  ├─ CHoCH/BOS Trigger    : ${matchedChochTfs.length > 0 ? `PASS (${expectedChoch} on ${matchedChochTfs.join(', ')})` : `STANDBY (${downTopFlip.structureTrigger} · ${downTopFlip.structureTriggerDetail})`}`,
    `│  ├─ Liquidity Sweep      : ${sweepDesc}`,
    `│  └─ Exhaustion Pullback  : ${pullbackReversal.phase} · Score ${pullbackReversal.exhaustionScore} · Dir ${pullbackReversal.reversalDirection} · Peak:${pullbackReversal.adxPeakDetected ? 'Y' : 'N'} Comp:${pullbackReversal.diCompressionActive ? 'Y' : 'N'} Cross:${pullbackReversal.diCrossoverActive ? 'Y' : 'N'} Breach:${pullbackReversal.protectedLevelBreached ? 'Y' : 'N'}`,
    `├─ 4. DOWN-TOP ADX MATRIX & 5-GATE AUDIT`,
    `│  ├─ Steps (M1→H4)        : ${stepsSummary || 'N/A'}`,
    `│  ├─ Gate 1 Down-Top Bias : ${gate1Pass ? 'PASS' : 'FAIL'} (${counterTarget} | 6-TF Context ${macroRef})`,
    `│  ├─ Gate 2 Score         : ${gate2Pass ? 'PASS' : 'FAIL'} (${downTopFlip.downTopScore}/${downTopFlip.minRequiredScore} · Bonus +${bonusPts} · Wall Penalty ${downTopFlip.opposingWallPenalty ?? 0})`,
    `│  ├─ Gate 3 Lower TF      : ${gate3Pass ? 'PASS' : 'FAIL'} (${downTopFlip.alignedLowerTfCount}/3 aligned · M1 ${m1Ignited ? 'IGNITED' : 'WAIT'} · Path ${downTopFlip.flipQualificationPath ?? 'NONE'})`,
    `│  ├─ Gate 4 Micro Ignition: ${gate4Pass ? 'PASS' : 'FAIL'} (M1→M5 ${gate4Pass ? 'ACTIVE' : 'FADING'})`,
    `│  └─ Gate 5 Trigger Pillar: ${gate5Pass ? 'PASS' : 'FAIL'} (${downTopFlip.structureTrigger} · ${downTopFlip.structureTriggerDetail})`,
    `└─ 5. VERDICT (DIAGNOSTIC-ONLY · WAJIB VALIDASI MEJA 7 AI INDIKATOR · ACTIVE FLIP SWITCH SIAGA)`,
    `   └─ Path: ${downTopFlip.flipQualificationPath ?? 'NONE'} | Ready for AI Indikator: ${downTopFlip.flipReady ? `YES (${downTopFlip.flipAllowedDirection})` : 'NO (STANDBY)'} | Reason: ${downTopFlip.reason}`,
  ];

  return lines.join('\n');
}

// Diagnostic-only force re-evaluation for Meja 4 FLIP (bypasses OHLC/spot caches, zero order/relay side effects)
app.post('/api/market/flip-force-reeval', async (_req: Request, res: Response) => {
  try {
    if (inFlightOhlcRefreshPromise) {
      try {
        await inFlightOhlcRefreshPromise;
      } catch {
        // Proceed with forced fresh refresh
      }
    }
    cachedAdxSnapshot.expiresAt = 0;
    cachedGoldSpot.expiresAt = 0;

    const resolved = resolveActiveAuditorRules();
    const spot = await fetchLiveSpotAndChange();
    const adx = await fetchM15IndicatorsSnapshot(
      resolved.activeSessionParams.adxH4,
      resolved.activeSessionParams,
      resolved.activeOrderMode,
      resolved.activeAdxOperator,
      resolved.activeBiasMandate,
      spot.price
    );

    const diagnosticTree = buildFlipForceReevalDiagnosticTree({
      spotPrice: spot.price,
      effectiveBias: adx.effectiveBias,
      topDown: adx.topDown,
      marketStructure: adx.marketStructure,
      liquiditySweep: adx.liquiditySweep,
      pullbackReversal: adx.pullbackReversal,
      downTopFlip: adx.downTopFlip,
      activeSession: resolved.activeSession,
      adxSource: adx.source,
    });

    const macroRef =
      adx.downTopFlip.macroReferenceBias ?? resolveMacroH4H1TrendBias(adx.topDown, adx.effectiveBias);
    const counterTarget = adx.downTopFlip.counterTargetBias ?? adx.downTopFlip.downTopBias;

    return res.json({
      success: true,
      spotPrice: spot.price,
      bid: spot.bid,
      ask: spot.ask,
      spread: spot.spread,
      effectiveBias: adx.effectiveBias,
      topDown: adx.topDown,
      precision: adx.precision,
      marketStructure: adx.marketStructure,
      liquiditySweep: adx.liquiditySweep,
      pullbackReversal: adx.pullbackReversal,
      downTopFlip: adx.downTopFlip,
      diagnosticTree,
      summary: {
        macroReferenceBias: macroRef,
        counterTargetBias: counterTarget,
        downTopScore: adx.downTopFlip.downTopScore,
        minRequiredScore: adx.downTopFlip.minRequiredScore,
        structureTrigger: adx.downTopFlip.structureTrigger,
        flipQualificationPath: adx.downTopFlip.flipQualificationPath ?? 'NONE',
        flipReady: adx.downTopFlip.flipReady,
        flipAllowedDirection: adx.downTopFlip.flipAllowedDirection,
      },
      updatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Gagal menjalankan force re-evaluation struktur & CHoCH Meja 4 FLIP.',
    });
  }
});

// 2. Official Exness Trader API Proxy (Ed25519 EXN-* Signed Requests, DNS Widget Access Point Discovery & Raw Error Diagnostics)
const DEFAULT_EXNESS_BASE_URL = 'https://api.exness.com';
const rateLimitBackoffUntil = new Map<string, number>();
const accessPointCache = new Map<string, { accessPoint: string; expiresAt: number }>();

function resolveSafeBaseUrl(rawBaseUrl?: string): { ok: true; baseUrl: string } | { ok: false; error: string } {
  let candidate = String(rawBaseUrl || DEFAULT_EXNESS_BASE_URL)
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\/+$/, '') || DEFAULT_EXNESS_BASE_URL;

  // Normalize legacy webtrading URL to official Exness Gateway
  if (
    candidate.toLowerCase() === 'https://my.exness-trade.pro' ||
    candidate.toLowerCase() === 'https://my.exness-trade.pro/webtrading'
  ) {
    candidate = DEFAULT_EXNESS_BASE_URL;
  }

  // Auto-prepend https:// if user pasted a bare hostname from the Exness DNS widget (e.g. gw-xxx.exness.com)
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: `Protokol URL tidak valid (${parsed.protocol}). Gunakan https://` };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.')
    ) {
      return { ok: false, error: `Host internal (${host}) tidak diizinkan demi keamanan.` };
    }
    return { ok: true, baseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, '') };
  } catch {
    return { ok: false, error: `Format Base URL tidak valid: "${candidate}"` };
  }
}

function isMetaApiBridge(baseUrl: string): boolean {
  const lower = baseUrl.toLowerCase();
  return lower.includes('agiliumtrade.ai') || lower.includes('metaapi');
}

function isDirectAccessPointHost(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host.startsWith('ap-');
  } catch {
    return false;
  }
}

/**
 * Load Exness Ed25519 Private Signing Key (supports 128-hex from Key Management, 64-hex seed, or PKCS#8 PEM)
 */
function loadExnessEd25519Key(secretText: string): { key: crypto.KeyObject | null; mode: string; warning?: string } {
  const input = secretText
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\\n/g, '\n');
  if (!input) return { key: null, mode: 'MISSING_KEY' };

  try {
    if (input.startsWith('-----BEGIN PRIVATE KEY-----')) {
      const key = crypto.createPrivateKey(input);
      if (key.asymmetricKeyType === 'ed25519') {
        return { key, mode: 'ED25519_PEM' };
      }
    } else if (/^[0-9a-fA-F]{128}$/.test(input)) {
      const raw = Buffer.from(input, 'hex');
      const key = crypto.createPrivateKey({
        key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), raw.subarray(0, 32)]),
        format: 'der',
        type: 'pkcs8',
      });
      // Verify the trailing 32 bytes match the derived Ed25519 public key per Exness spec
      const derivedSpki = crypto.createPublicKey(key).export({ format: 'der', type: 'spki' });
      const derivedPub = derivedSpki.subarray(derivedSpki.length - 32);
      if (!derivedPub.equals(raw.subarray(32, 64))) {
        return {
          key,
          mode: 'ED25519_128HEX_PUB_MISMATCH',
          warning: 'Public half dari 128-hex private key tidak cocok dengan seed 32-byte.',
        };
      }
      return { key, mode: 'ED25519_128HEX' };
    } else if (/^[0-9a-fA-F]{64}$/.test(input)) {
      const raw = Buffer.from(input, 'hex');
      const key = crypto.createPrivateKey({
        key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), raw]),
        format: 'der',
        type: 'pkcs8',
      });
      return { key, mode: 'ED25519_64HEX' };
    }
  } catch {
    // Fallback below if malformed key text
  }

  return { key: null, mode: 'HMAC_SHA256_FALLBACK' };
}

/**
 * Official Exness Signed Request Headers (exness-api.com/authentication/request-signing)
 */
function buildExnessHeaders(
  apiKey: string,
  secretKey: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  requestPath: string,
  bodyStr = '',
  useMetaApi = false
): Record<string, string> {
  if (useMetaApi) {
    return {
      'auth-token': apiKey,
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'XAUUSD-Mechanical-OCO-Engine/2.1',
    };
  }

  const timestamp = Date.now();
  // Spec: empty string for GET requests; non-empty 5..128 chars for mutating requests
  const idempotencyKey = method === 'GET' ? '' : `oco-${timestamp}-${crypto.randomBytes(6).toString('hex')}`;
  const bodyBuf = bodyStr ? Buffer.from(bodyStr, 'utf8') : Buffer.alloc(0);
  const bodyHash = crypto.createHash('sha256').update(bodyBuf).digest('base64url');

  // Serialize once: EXN-DATA & EXN-SIGN sign the exact same UTF-8 payload bytes
  const payloadBuf = Buffer.from(
    JSON.stringify({
      api_key: apiKey,
      idempotency_key: idempotencyKey,
      timestamp,
      sign_version: 1,
      method: method.toUpperCase(),
      path: requestPath,
      body_hash: bodyHash,
    }),
    'utf8'
  );

  const loaded = loadExnessEd25519Key(secretKey);
  let signature = '';
  if (loaded.key) {
    signature = crypto.sign(null, payloadBuf, loaded.key).toString('base64url');
  } else if (secretKey.trim()) {
    signature = crypto.createHmac('sha256', secretKey.trim()).update(payloadBuf).digest('base64url');
  }

  const headers: Record<string, string> = {
    'EXN-API-KEY': apiKey,
    'EXN-IDEMPOTENCY-KEY': idempotencyKey,
    'EXN-TIMESTAMP': String(timestamp),
    'EXN-SIGN-VERSION': '1',
    'EXN-DATA': payloadBuf.toString('base64url'),
    'EXN-SIGN': signature,
    Accept: 'application/json',
    'User-Agent': 'XAUUSD-Mechanical-OCO-Engine/2.1',
  };

  if (bodyStr) {
    headers['Content-Type'] = 'application/json';
  }

  return headers;
}

function formatExnessHttpError(
  status: number,
  statusText: string,
  attemptedUrl: string,
  rawText?: string,
  contentType?: string
): { errorLabel: string; message: string; rawResponse: string; rateLimited?: boolean } {
  const rawResponse = (rawText || '').trim().slice(0, 4000);
  const compactSnippet = rawResponse.replace(/\s+/g, ' ').slice(0, 500);

  if (status === 429) {
    return {
      errorLabel: '429 Too Many Requests',
      rateLimited: true,
      rawResponse,
      message: `Menunggu 1 menit karena limit API Exness... (429 Too Many Requests pada ${attemptedUrl})${
        compactSnippet ? ` | Balasan server: ${compactSnippet}` : ''
      }`,
    };
  }

  const standardTextMap: Record<number, string> = {
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    405: 'Method Not Allowed',
    408: 'Request Timeout',
    422: 'Unprocessable Entity',
    500: 'Internal Server Error',
    502: 'Bad Gateway',
    503: 'Service Unavailable',
    504: 'Gateway Timeout',
  };
  const resolvedText = statusText?.trim() || standardTextMap[status] || 'HTTP Error';
  const isIpNotAllowed = rawResponse.toLowerCase().includes('ip not allowed');
  const errorLabel = isIpNotAllowed ? `${status} IP Not Allowed (Exness)` : `${status} ${resolvedText}`;
  const ctNote = contentType ? ` [${contentType.split(';')[0].trim()}]` : '';
  const serverReplyPart = compactSnippet
    ? ` — Balasan asli server Exness: ${compactSnippet}`
    : ' — Server mengembalikan body kosong.';
  const ipExplanation = isIpNotAllowed
    ? ' | Penyebab: API Key di Exness Key Management membatasi Allowed IPs dan menolak IP keluar Cloud Server backend (Cloud Run menggunakan IP egress dinamis). Solusi: hapus/buka pembatasan Allowed IPs pada API Key di Exness Key Management, atau gunakan Relay/VPS ber-IP statis / MetaApi Bridge.'
    : '';

  return {
    errorLabel,
    rawResponse,
    message: `${errorLabel}${ctNote} (${attemptedUrl})${serverReplyPart}${ipExplanation}`,
  };
}

async function fetchBrokerJson(
  baseUrl: string,
  apiKey: string,
  secretKey: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  requestPath: string,
  bodyObj?: unknown,
  timeoutMs = 10000
): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  contentType: string;
  attemptedUrl: string;
  json: any;
  rawText: string;
  networkError?: string;
}> {
  const attemptedUrl = `${baseUrl}${requestPath}`;
  const bodyStr = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  // Idempotent read-only GET requests get 1 automatic silent retry on transient 502/503/504/network blips
  // during 24/5 continuous operation. Mutating POST/DELETE/PUT order calls NEVER auto-retry to prevent duplicates.
  const maxAttempts = method.toUpperCase() === 'GET' ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const headers = buildExnessHeaders(
      apiKey,
      secretKey,
      method,
      requestPath,
      bodyStr,
      isMetaApiBridge(baseUrl)
    );

    try {
      const upstreamRes = await fetch(attemptedUrl, {
        method,
        headers,
        body: bodyObj !== undefined ? bodyStr : undefined,
        // Official Exness rule: never forward signed EXN-* headers across HTTP redirects
        redirect: isMetaApiBridge(baseUrl) ? 'follow' : 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });

      const contentType = upstreamRes.headers.get('content-type') || '';
      const rawText = await upstreamRes.text().catch(() => '');
      let json: any = null;
      if (rawText) {
        try {
          json = JSON.parse(rawText);
        } catch {
          json = null;
        }
      }

      const isTransientHttp =
        upstreamRes.status === 502 || upstreamRes.status === 503 || upstreamRes.status === 504;
      if (isTransientHttp && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }

      if (upstreamRes.ok && json === null) {
        const looksLikeHtml =
          contentType.toLowerCase().includes('text/html') ||
          rawText.trim().toLowerCase().startsWith('<!doctype') ||
          rawText.trim().toLowerCase().startsWith('<html');
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 450));
          continue;
        }
        return {
          ok: false,
          status: 502,
          statusText: looksLikeHtml ? 'HTML Response (Bukan JSON API)' : 'Non-JSON Response',
          contentType,
          attemptedUrl,
          json: null,
          rawText: rawText || `[HTTP ${upstreamRes.status} kosong tanpa JSON]`,
        };
      }

      return {
        ok: upstreamRes.ok,
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        contentType,
        attemptedUrl,
        json,
        rawText,
      };
    } catch (err: any) {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      const isTimeout =
        err?.name === 'TimeoutError' ||
        err?.name === 'AbortError' ||
        String(err?.message || '').toLowerCase().includes('timeout');
      const causeMsg = err?.cause?.code || err?.cause?.message || err?.code || err?.message || 'Koneksi gagal';
      return {
        ok: false,
        status: 502,
        statusText: isTimeout ? 'Timeout Error' : 'Network Error',
        contentType: 'text/plain',
        attemptedUrl,
        json: null,
        rawText: `${isTimeout ? 'Timeout Error' : 'Network Error'} (${attemptedUrl}) — ${causeMsg}`,
        networkError: isTimeout ? 'Timeout Error' : 'Network Error',
      };
    }
  }

  return {
    ok: false,
    status: 502,
    statusText: 'Network Error',
    contentType: 'text/plain',
    attemptedUrl,
    json: null,
    rawText: `Network Error (${attemptedUrl})`,
    networkError: 'Network Error',
  };
}

/**
 * DNS Widget Gateway -> Access Point Discovery (GET /v1/trading/access-point?account_id=...)
 * Resolves the active trading Access Point URL for the account before any REST trading/account request,
 * and records a dedicated diagnostic entry for Terminal Logs.
 */
interface GatewayLookupDiagnostic {
  id: string;
  timestamp: string;
  accountId: string;
  gatewayUrl: string;
  discoveryEndpoint: string;
  accessPoint: string | null;
  statusCode: number;
  ok: boolean;
  fromCache: boolean;
  discovered: boolean;
  latencyMs: number;
  rawResponse?: string;
  summary: string;
}

const gatewayDiagnosticLogs: GatewayLookupDiagnostic[] = [];
let cachedOutboundIp: { ip: string; expiresAt: number } = { ip: '', expiresAt: 0 };

async function getServerOutboundIp(forceRefresh = false): Promise<string> {
  const now = Date.now();
  if (!forceRefresh && cachedOutboundIp.ip && now < cachedOutboundIp.expiresAt) {
    return cachedOutboundIp.ip;
  }
  const providers: Array<{ url: string; jsonField?: string }> = [
    { url: 'https://api.ipify.org?format=json', jsonField: 'ip' },
    { url: 'https://checkip.amazonaws.com' },
    { url: 'https://ifconfig.me/ip' },
  ];
  for (const p of providers) {
    try {
      const r = await fetch(p.url, {
        headers: { Accept: p.jsonField ? 'application/json' : 'text/plain' },
        signal: AbortSignal.timeout(2500),
      });
      if (!r.ok) continue;
      const raw = p.jsonField ? String((await r.json())?.[p.jsonField] || '') : await r.text();
      const cleaned = raw.trim();
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned) || cleaned.includes(':')) {
        cachedOutboundIp = { ip: cleaned, expiresAt: now + 60 * 1000 };
        return cleaned;
      }
    } catch {
      // Try next provider
    }
  }
  return cachedOutboundIp.ip || '';
}

function recordGatewayDiagnostic(entry: Omit<GatewayLookupDiagnostic, 'id' | 'timestamp'>): GatewayLookupDiagnostic {
  const full: GatewayLookupDiagnostic = {
    id: `gw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  gatewayDiagnosticLogs.push(full);
  if (gatewayDiagnosticLogs.length > 50) {
    gatewayDiagnosticLogs.splice(0, gatewayDiagnosticLogs.length - 50);
  }
  if (full.ok) {
    console.log(`[DNS-GATEWAY DIAG] ${full.summary}`);
  }
  return full;
}

type AccessPointDiscoveryResult =
  | {
      ok: true;
      accessPoint: string;
      gatewayUrl: string;
      discovered: boolean;
      fromCache: boolean;
      diagnostic: GatewayLookupDiagnostic;
    }
  | {
      ok: false;
      statusCode: number;
      errorLabel: string;
      message: string;
      rawResponse: string;
      attemptedUrl: string;
      gatewayUrl: string;
      rateLimited?: boolean;
      diagnostic: GatewayLookupDiagnostic;
    };

async function resolveExnessAccessPoint(
  gatewayBaseUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  forceRefresh = false
): Promise<AccessPointDiscoveryResult> {
  const startedAt = Date.now();

  if (isMetaApiBridge(gatewayBaseUrl) || isDirectAccessPointHost(gatewayBaseUrl)) {
    const diagnostic = recordGatewayDiagnostic({
      accountId,
      gatewayUrl: gatewayBaseUrl,
      discoveryEndpoint: gatewayBaseUrl,
      accessPoint: gatewayBaseUrl,
      statusCode: 200,
      ok: true,
      fromCache: false,
      discovered: false,
      latencyMs: Date.now() - startedAt,
      summary: `Direct Host / Bridge (${gatewayBaseUrl}) -> Active Access Point: ${gatewayBaseUrl} [bypassed discovery]`,
    });
    return {
      ok: true,
      accessPoint: gatewayBaseUrl,
      gatewayUrl: gatewayBaseUrl,
      discovered: false,
      fromCache: false,
      diagnostic,
    };
  }

  const discoveryPath = `/v1/trading/access-point?account_id=${encodeURIComponent(accountId)}`;
  const discoveryEndpoint = `${gatewayBaseUrl}${discoveryPath}`;
  const cacheKey = `${gatewayBaseUrl}::${apiKey}::${accountId}`;

  if (!forceRefresh) {
    const cached = accessPointCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const diagnostic = recordGatewayDiagnostic({
        accountId,
        gatewayUrl: gatewayBaseUrl,
        discoveryEndpoint,
        accessPoint: cached.accessPoint,
        statusCode: 200,
        ok: true,
        fromCache: true,
        discovered: true,
        latencyMs: Date.now() - startedAt,
        summary: `CACHE HIT (${gatewayBaseUrl}) -> Access Point Aktif: ${cached.accessPoint} (Akun #${accountId})`,
      });
      return {
        ok: true,
        accessPoint: cached.accessPoint,
        gatewayUrl: gatewayBaseUrl,
        discovered: true,
        fromCache: true,
        diagnostic,
      };
    }
  } else {
    accessPointCache.delete(cacheKey);
  }

  const discRes = await fetchBrokerJson(gatewayBaseUrl, apiKey, secretKey, 'GET', discoveryPath, undefined, 10000);
  const latencyMs = Date.now() - startedAt;

  if (!discRes.ok) {
    if (discRes.status === 429) {
      rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    }
    const errOut = extractBrokerErrorResponse(discRes);
    const isIpRestricted = discRes.rawText.toLowerCase().includes('ip not allowed');
    const detectedIp = isIpRestricted ? await getServerOutboundIp(true) : '';
    const ipHint = isIpRestricted && detectedIp
      ? ` [IP Server saat ini: ${detectedIp} — salin IP ini ke Allowed IPs di Exness Key Management]`
      : '';
    const isExampleHost =
      gatewayBaseUrl === 'https://api.exness.com' || gatewayBaseUrl === 'https://api.exness-api.com';
    const gatewayHint =
      !isIpRestricted && isExampleHost && (discRes.status === 401 || discRes.status === 403 || discRes.status === 404)
        ? ' [Catatan: Pastikan Anda memasukkan Gateway URL dari DNS Widget di Exness Key Management, bukan host contoh api.exness.com / api.exness-api.com]'
        : '';

    const diagnostic = recordGatewayDiagnostic({
      accountId,
      gatewayUrl: gatewayBaseUrl,
      discoveryEndpoint,
      accessPoint: null,
      statusCode: errOut.statusCode,
      ok: false,
      fromCache: false,
      discovered: false,
      latencyMs,
      rawResponse: errOut.rawResponse,
      summary: `LIVE LOOKUP GAGAL [HTTP ${errOut.statusCode} · ${latencyMs}ms] ${discoveryEndpoint} -> ${
        errOut.rawResponse || errOut.errorLabel
      }${detectedIp ? ` | IP Server: ${detectedIp}` : ''}`,
    });

    return {
      ok: false,
      ...errOut,
      message: `${errOut.message}${ipHint}${gatewayHint}`,
      gatewayUrl: gatewayBaseUrl,
      diagnostic,
    };
  }

  const rawAp = discRes.json?.access_point || discRes.json?.data?.access_point;
  if (typeof rawAp !== 'string' || !rawAp.trim()) {
    const diagnostic = recordGatewayDiagnostic({
      accountId,
      gatewayUrl: gatewayBaseUrl,
      discoveryEndpoint,
      accessPoint: null,
      statusCode: 502,
      ok: false,
      fromCache: false,
      discovered: false,
      latencyMs,
      rawResponse: discRes.rawText,
      summary: `LIVE LOOKUP INVALID [HTTP ${discRes.status} · ${latencyMs}ms] ${discoveryEndpoint} -> field access_point kosong (${discRes.rawText.slice(0, 200)})`,
    });
    return {
      ok: false,
      statusCode: 502,
      errorLabel: 'Missing access_point',
      attemptedUrl: discRes.attemptedUrl,
      rawResponse: discRes.rawText,
      gatewayUrl: gatewayBaseUrl,
      message: `Discovery berhasil tetapi field access_point tidak ditemukan (${discRes.attemptedUrl}) — Balasan: ${discRes.rawText.slice(0, 300)}`,
      diagnostic,
    };
  }

  const safeAp = resolveSafeBaseUrl(rawAp);
  if (!safeAp.ok) {
    const diagnostic = recordGatewayDiagnostic({
      accountId,
      gatewayUrl: gatewayBaseUrl,
      discoveryEndpoint,
      accessPoint: rawAp,
      statusCode: 502,
      ok: false,
      fromCache: false,
      discovered: false,
      latencyMs,
      rawResponse: discRes.rawText,
      summary: `LIVE LOOKUP REJECTED [Invalid access_point] ${discoveryEndpoint} -> ${safeAp.error}`,
    });
    return {
      ok: false,
      statusCode: 502,
      errorLabel: 'Invalid access_point',
      attemptedUrl: discRes.attemptedUrl,
      rawResponse: discRes.rawText,
      gatewayUrl: gatewayBaseUrl,
      message: safeAp.error,
      diagnostic,
    };
  }

  accessPointCache.set(cacheKey, {
    accessPoint: safeAp.baseUrl,
    expiresAt: Date.now() + 30 * 60 * 1000,
  });

  const diagnostic = recordGatewayDiagnostic({
    accountId,
    gatewayUrl: gatewayBaseUrl,
    discoveryEndpoint,
    accessPoint: safeAp.baseUrl,
    statusCode: discRes.status,
    ok: true,
    fromCache: false,
    discovered: true,
    latencyMs,
    rawResponse: discRes.rawText.slice(0, 500),
    summary: `LIVE LOOKUP OK [HTTP ${discRes.status} · ${latencyMs}ms] ${discoveryEndpoint} -> Access Point Aktif: ${safeAp.baseUrl}`,
  });

  return {
    ok: true,
    accessPoint: safeAp.baseUrl,
    gatewayUrl: gatewayBaseUrl,
    discovered: true,
    fromCache: false,
    diagnostic,
  };
}

/**
 * Executes an upstream Access Point call, automatically invalidating & re-querying
 * the DNS Widget Gateway once if a previously cached Access Point fails/rotates.
 */
async function executeWithAccessPoint<T extends { ok: boolean; status?: number }>(
  gatewayBaseUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  operation: (activeAccessPoint: string) => Promise<T>
): Promise<
  | {
      ok: true;
      accessPoint: string;
      gatewayUrl: string;
      discovered: boolean;
      diagnostic: GatewayLookupDiagnostic;
      result: T;
    }
  | Extract<AccessPointDiscoveryResult, { ok: false }>
> {
  const apResult = await resolveExnessAccessPoint(gatewayBaseUrl, apiKey, secretKey, accountId, false);
  if (!apResult.ok) {
    return apResult;
  }

  const firstRes = await operation(apResult.accessPoint);
  const shouldRefreshGateway =
    !firstRes.ok &&
    apResult.fromCache &&
    (firstRes.status === 401 ||
      firstRes.status === 403 ||
      firstRes.status === 404 ||
      firstRes.status === 502 ||
      firstRes.status === 503);

  if (shouldRefreshGateway) {
    console.warn(
      `[DNS-GATEWAY DIAG] Cached Access Point ${apResult.accessPoint} returned HTTP ${firstRes.status}; refreshing from Gateway ${gatewayBaseUrl}...`
    );
    const freshAp = await resolveExnessAccessPoint(gatewayBaseUrl, apiKey, secretKey, accountId, true);
    if (!freshAp.ok) {
      return freshAp;
    }
    const retryRes = await operation(freshAp.accessPoint);
    return {
      ok: true,
      accessPoint: freshAp.accessPoint,
      gatewayUrl: freshAp.gatewayUrl,
      discovered: freshAp.discovered,
      diagnostic: freshAp.diagnostic,
      result: retryRes,
    };
  }

  return {
    ok: true,
    accessPoint: apResult.accessPoint,
    gatewayUrl: apResult.gatewayUrl,
    discovered: apResult.discovered,
    diagnostic: apResult.diagnostic,
    result: firstRes,
  };
}

function normalizePositionList(rawJson: any): any[] {
  const arr = Array.isArray(rawJson)
    ? rawJson
    : Array.isArray(rawJson?.data)
    ? rawJson.data
    : Array.isArray(rawJson?.positions)
    ? rawJson.positions
    : [];

  const ordersArr = Array.isArray(rawJson?.orders) ? rawJson.orders : [];

  return arr
    .filter((p: any) => {
      const sym = p?.instrument || p?.symbol;
      return (!sym || String(sym).toUpperCase().includes('XAUUSD')) && (!p?.state || p.state === 'open');
    })
    .map((p: any) => {
      const posId = String(p?.position_id || p?.id || p?.ticket || '');
      const rawSide = String(p?.direction || p?.type || p?.side || '').toUpperCase();
      const direction: 'BUY' | 'SELL' = rawSide.includes('SELL') ? 'SELL' : 'BUY';

      // In Exness Trader API, SL/TP for an open position are stored in a linked order with order_type === 'sltp'
      const linkedSltp = ordersArr.find(
        (o: any) =>
          String(o?.order_type || '').toLowerCase() === 'sltp' &&
          String(o?.position_id || '') === posId &&
          (!o?.state || o.state === 'placed' || o.state === 'pending_new')
      );

      const rawProfit = Number(p?.profit ?? p?.pnl ?? 0);
      return {
        id: posId,
        sltpOrderId: linkedSltp?.order_id ? String(linkedSltp.order_id) : undefined,
        symbol: String(p?.instrument || p?.symbol || 'XAUUSD').toUpperCase(),
        direction,
        volume: Number(p?.volume ?? p?.lots ?? p?.lotSize ?? 0.01),
        openPrice: Number(p?.open_price ?? p?.openPrice ?? p?.price ?? 0),
        currentPrice:
          p?.current_price !== undefined
            ? Number(p.current_price)
            : p?.currentPrice !== undefined
            ? Number(p.currentPrice)
            : undefined,
        sl: Number(linkedSltp?.stop_loss_price ?? p?.stop_loss_price ?? p?.sl ?? p?.stopLoss ?? p?.stop_loss ?? 0),
        tp: Number(linkedSltp?.take_profit_price ?? p?.take_profit_price ?? p?.tp ?? p?.takeProfit ?? p?.take_profit ?? 0),
        profit: Number.isFinite(rawProfit) ? rawProfit : 0,
        profitUsd: Number.isFinite(rawProfit) ? rawProfit : 0,
        openTime: p?.create_time || p?.open_time || p?.time || p?.created_at || undefined,
        comment: p?.comment || linkedSltp?.comment ? String(p?.comment || linkedSltp?.comment) : undefined,
      };
    });
}

function normalizePendingOrderList(rawJson: any): any[] {
  const arr = Array.isArray(rawJson)
    ? rawJson
    : Array.isArray(rawJson?.data)
    ? rawJson.data
    : Array.isArray(rawJson?.orders)
    ? rawJson.orders
    : [];

  return arr
    .filter((o: any) => {
      const sym = o?.instrument || o?.symbol;
      const oType = String(o?.order_type || o?.type || '').toLowerCase();
      const state = String(o?.state || '').toLowerCase();
      // Exclude SLTP attached orders and non-active orders
      if (oType === 'sltp') return false;
      if (state && state !== 'placed' && state !== 'pending_new') return false;
      return !sym || String(sym).toUpperCase().includes('XAUUSD');
    })
    .map((o: any) => {
      const rawType = String(o?.order_type || o?.type || '').toUpperCase();
      const rawDir = String(o?.direction || o?.side || '').toUpperCase();
      let orderType: 'BUY_STOP' | 'SELL_STOP' | 'BUY_LIMIT' | 'SELL_LIMIT' = 'BUY_STOP';
      if (rawType.includes('SELL') && rawType.includes('STOP')) orderType = 'SELL_STOP';
      else if (rawType.includes('BUY') && rawType.includes('LIMIT')) orderType = 'BUY_LIMIT';
      else if (rawType.includes('SELL') && rawType.includes('LIMIT')) orderType = 'SELL_LIMIT';
      else if (rawType === 'STOP') orderType = rawDir.includes('SELL') ? 'SELL_STOP' : 'BUY_STOP';
      else if (rawType === 'LIMIT') orderType = rawDir.includes('SELL') ? 'SELL_LIMIT' : 'BUY_LIMIT';

      return {
        id: String(o?.order_id || o?.id || o?.ticket || ''),
        symbol: String(o?.instrument || o?.symbol || 'XAUUSD').toUpperCase(),
        orderType,
        volume: Number(o?.volume ?? o?.lots ?? 0.01),
        price: Number(o?.price ?? o?.openPrice ?? o?.open_price ?? 0),
        sl: Number(o?.stop_loss_price ?? o?.stopLoss ?? o?.sl ?? o?.stop_loss ?? 0),
        tp: Number(o?.take_profit_price ?? o?.takeProfit ?? o?.tp ?? o?.take_profit ?? 0),
        createdAt: o?.create_time || o?.time || o?.created_at || o?.open_time || undefined,
      };
    });
}

function isCashflowDeal(d: any): boolean {
  const rawKind = String(d?.deal_type || d?.type || d?.action || d?.reason || d?.entry || '').toLowerCase();
  if (
    rawKind.includes('balance') ||
    rawKind.includes('deposit') ||
    rawKind.includes('withdraw') ||
    rawKind.includes('credit') ||
    rawKind.includes('bonus') ||
    rawKind.includes('correction') ||
    rawKind.includes('transfer')
  ) {
    return true;
  }
  const sym = String(d?.instrument || d?.symbol || '').trim();
  const price = Number(d?.close_price ?? d?.exit_price ?? d?.open_price ?? d?.price ?? 0);
  const vol = Number(d?.volume ?? d?.lots ?? 0);
  const amt = Number(d?.net_profit ?? d?.realized_pnl ?? d?.profit ?? d?.amount ?? d?.pnl ?? 0);
  return !sym && price === 0 && vol === 0 && Number.isFinite(amt) && Math.abs(amt) > 0;
}

function normalizeBrokerCashflowsList(rawJson: any): any[] {
  const arr = Array.isArray(rawJson)
    ? rawJson
    : Array.isArray(rawJson?.data)
    ? rawJson.data
    : Array.isArray(rawJson?.history)
    ? rawJson.history
    : Array.isArray(rawJson?.deals)
    ? rawJson.deals
    : [];

  return arr
    .filter((d: any) => isCashflowDeal(d))
    .map((d: any) => {
      const amtRaw = Number(
        d?.amount ?? d?.net_profit ?? d?.realized_pnl ?? d?.profit ?? d?.pnl ?? 0
      );
      const rawKind = String(d?.deal_type || d?.type || d?.action || d?.reason || '').toLowerCase();
      const closedAt =
        d?.create_time || d?.time || d?.close_time || d?.closed_at || new Date().toISOString();
      const closedAtMs = Date.parse(closedAt) || Date.now();
      const isWithdraw = rawKind.includes('withdraw') || amtRaw < 0;
      const absAmt = Number.isFinite(amtRaw) ? Math.abs(amtRaw) : 0;
      return {
        id: String(
          d?.deal_id || d?.transaction_id || d?.id || d?.ticket || d?.order_id || `${closedAtMs}-${absAmt}`
        ),
        type: isWithdraw ? ('WITHDRAW' as const) : ('DEPOSIT' as const),
        amount: absAmt,
        closedAt,
        closedAtMs,
        date: new Date(closedAtMs).toISOString().replace('T', ' ').slice(0, 16),
        notes: String(
          d?.comment ||
            d?.description ||
            d?.reason ||
            d?.type ||
            (isWithdraw ? 'Withdraw Akun Exness' : 'Deposit Akun Exness')
        ).slice(0, 240),
      };
    })
    .filter((c: any) => c.amount > 0)
    .sort((a: any, b: any) => b.closedAtMs - a.closedAtMs);
}

function parseDealTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) {
        return n < 1e12 ? Math.round(n * 1000) : Math.round(n);
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function extractRawDealsArray(rawJson: any): any[] {
  if (Array.isArray(rawJson)) return rawJson;
  if (Array.isArray(rawJson?.data)) return rawJson.data;
  if (Array.isArray(rawJson?.history)) return rawJson.history;
  if (Array.isArray(rawJson?.deals)) return rawJson.deals;
  if (Array.isArray(rawJson?.items)) return rawJson.items;
  if (Array.isArray(rawJson?.result)) return rawJson.result;
  return [];
}

function extractNextDealsPageToken(rawJson: any): string | null {
  const token =
    rawJson?.next_page_token ||
    rawJson?.nextPageToken ||
    rawJson?.next_cursor ||
    rawJson?.nextCursor ||
    rawJson?.cursor ||
    rawJson?.pagination?.next_page_token ||
    rawJson?.pagination?.next_cursor ||
    rawJson?.meta?.next_page_token ||
    null;
  return typeof token === 'string' && token.trim().length > 0 ? token.trim() : null;
}

// Remember per access-point host whether Exness /deals accepts sort_direction=desc
const exnessDealsSortParamSupport = new Map<string, boolean>();

/**
 * Fetches Exness or MetaApi deal history reliably so the latest closed deals
 * are never missed due to ascending pagination or unsupported sort query params.
 */
async function fetchExnessDealsHistory(params: {
  metaApi: boolean;
  host: string;
  apiKey: string;
  secretKey: string;
  encodedId: string;
  limit?: number;
  lookbackHours?: number;
}): Promise<{ ok: boolean; status: number; rawDeals: any[]; rawJson: any }> {
  const limit = Math.max(30, Math.min(200, params.limit ?? 100));

  if (params.metaApi) {
    const nowIso = new Date().toISOString();
    const fromIso = new Date(
      Date.now() - Math.max(24, params.lookbackHours ?? 48) * 3600_000
    ).toISOString();
    const histRes = await fetchBrokerJson(
      params.host,
      params.apiKey,
      params.secretKey,
      'GET',
      `/users/current/accounts/${params.encodedId}/history-deals/time/${fromIso}/${nowIso}`
    );
    const rawDeals = histRes.ok ? extractRawDealsArray(histRes.json) : [];
    return { ok: histRes.ok, status: histRes.status, rawDeals, rawJson: histRes.json };
  }

  const hostKey = params.host.toLowerCase();
  const supportsSort = exnessDealsSortParamSupport.get(hostKey);
  let dealsRes =
    supportsSort !== false
      ? await fetchBrokerJson(
          params.host,
          params.apiKey,
          params.secretKey,
          'GET',
          `/v1/history/accounts/${params.encodedId}/deals?limit=${limit}&sort_direction=desc`
        )
      : await fetchBrokerJson(
          params.host,
          params.apiKey,
          params.secretKey,
          'GET',
          `/v1/history/accounts/${params.encodedId}/deals?limit=${Math.max(limit, 150)}`
        );

  if (
    supportsSort !== false &&
    !dealsRes.ok &&
    (dealsRes.status === 400 || dealsRes.status === 422)
  ) {
    exnessDealsSortParamSupport.set(hostKey, false);
    dealsRes = await fetchBrokerJson(
      params.host,
      params.apiKey,
      params.secretKey,
      'GET',
      `/v1/history/accounts/${params.encodedId}/deals?limit=${Math.max(limit, 150)}`
    );
  } else if (supportsSort === undefined && dealsRes.ok) {
    exnessDealsSortParamSupport.set(hostKey, true);
  }

  if (!dealsRes.ok) {
    return { ok: false, status: dealsRes.status, rawDeals: [], rawJson: dealsRes.json };
  }

  const combinedDeals = [...extractRawDealsArray(dealsRes.json)];
  let nextToken = extractNextDealsPageToken(dealsRes.json);

  // If the first page returned older records (ascending order) and a pagination token exists,
  // follow up to 2 extra pages so the most recent deals are always captured.
  const latestOnFirstPageMs = combinedDeals.reduce((maxMs, d) => {
    const ts = parseDealTimestampMs(
      d?.close_time || d?.closed_at || d?.update_time || d?.execution_time || d?.create_time || d?.time
    );
    return ts > maxMs ? ts : maxMs;
  }, 0);
  const sixHoursAgoMs = Date.now() - 6 * 3600_000;
  let pagesFetched = 1;
  while (nextToken && pagesFetched < 3 && (latestOnFirstPageMs === 0 || latestOnFirstPageMs < sixHoursAgoMs)) {
    const sep = exnessDealsSortParamSupport.get(hostKey) === true ? '&sort_direction=desc' : '';
    const nextRes = await fetchBrokerJson(
      params.host,
      params.apiKey,
      params.secretKey,
      'GET',
      `/v1/history/accounts/${params.encodedId}/deals?limit=${limit}${sep}&page_token=${encodeURIComponent(nextToken)}`
    );
    if (!nextRes.ok) break;
    const more = extractRawDealsArray(nextRes.json);
    if (more.length === 0) break;
    combinedDeals.push(...more);
    nextToken = extractNextDealsPageToken(nextRes.json);
    pagesFetched += 1;
  }

  return {
    ok: true,
    status: dealsRes.status,
    rawDeals: combinedDeals,
    rawJson: combinedDeals,
  };
}

function normalizeClosedHistoryList(
  rawJson: any,
  maxItems = 50,
  accountCurrency = 'IDR',
  usdIdrRate = 15850
): any[] {
  const arr = extractRawDealsArray(rawJson);
  const cur = String(accountCurrency || 'IDR').trim().toUpperCase();
  const safeRate = Math.max(1000, Number(usdIdrRate) || 15850);

  const mapped = arr
    .filter((d: any) => {
      if (isCashflowDeal(d)) return false;
      const sym = d?.instrument || d?.symbol;
      if (sym && !String(sym).toUpperCase().includes('XAUUSD') && !d?.position_id && !d?.positionId) {
        return false;
      }
      const entryKind = String(d?.entry || d?.entry_type || d?.action || d?.deal_type || '').toLowerCase();
      if (entryKind === 'in' || entryKind === 'deal_entry_in' || entryKind === 'open') {
        return false;
      }
      return true;
    })
    .map((d: any) => {
      const rawSide = String(d?.position_side || d?.direction || d?.type || d?.side || '').toUpperCase();
      const direction: 'BUY' | 'SELL' = rawSide.includes('SELL') ? 'SELL' : 'BUY';
      const netField =
        d?.net_profit ??
        d?.realized_pnl ??
        d?.realized_profit ??
        d?.closed_pnl ??
        d?.closed_profit ??
        d?.profit_amount ??
        d?.pnl_net;
      const parsedNetField = netField !== undefined ? parseNumberFlexible(netField) : null;
      const parsedBaseProfit =
        parsedNetField !== null
          ? parsedNetField
          : (parseNumberFlexible(d?.profit ?? d?.pnl ?? 0) ?? 0);
      const parsedSwap = parseNumberFlexible(d?.swap ?? 0) ?? 0;
      const parsedComm = parseNumberFlexible(d?.commission ?? d?.fee ?? 0) ?? 0;
      const extraSwapComm = parsedNetField === null ? parsedSwap + parsedComm : 0;
      const totalProfit = Number.isFinite(parsedBaseProfit)
        ? parsedBaseProfit + (Number.isFinite(extraSwapComm) ? extraSwapComm : 0)
        : 0;

      const dealCurrency = String(d?.currency || d?.account_currency || cur).trim().toUpperCase();
      const profitIdr = convertSessionDealAmountToIdr(totalProfit, dealCurrency, safeRate);
      const profitUsd =
        dealCurrency === 'USD'
          ? Number(totalProfit.toFixed(2))
          : dealCurrency === 'USC' || dealCurrency === 'CENT'
            ? Number((totalProfit / 100).toFixed(2))
            : Number((profitIdr / safeRate).toFixed(2));

      const rawTimeCandidate =
        d?.close_time ??
        d?.closed_at ??
        d?.update_time ??
        d?.execution_time ??
        d?.create_time ??
        d?.time ??
        d?.timestamp;
      const closedAtMs = parseDealTimestampMs(rawTimeCandidate);
      const closedAt =
        closedAtMs > 0
          ? new Date(closedAtMs).toISOString()
          : typeof rawTimeCandidate === 'string' && rawTimeCandidate.trim()
            ? rawTimeCandidate
            : new Date().toISOString();

      const openPrice = parseNumberFlexible(d?.open_price ?? d?.entry_price ?? d?.price ?? 0) ?? 0;
      const closePrice = parseNumberFlexible(d?.close_price ?? d?.exit_price ?? d?.price ?? 0) ?? 0;
      const sl = parseNumberFlexible(d?.stop_loss_price ?? d?.stopLoss ?? d?.sl ?? 0) ?? 0;
      const tp = parseNumberFlexible(d?.take_profit_price ?? d?.takeProfit ?? d?.tp ?? 0) ?? 0;
      const volume = parseNumberFlexible(d?.volume ?? d?.lots ?? 0.01) ?? 0.01;
      const rawType = String(
        d?.type || d?.entry || d?.entry_type || d?.reason || d?.action || d?.deal_type || ''
      ).toLowerCase();
      const isCloseDeal =
        rawType.includes('close') ||
        rawType.includes('out') ||
        rawType.includes('sl') ||
        rawType.includes('tp') ||
        rawType.includes('stop') ||
        (parseNumberFlexible(d?.close_price ?? d?.exit_price ?? 0) ?? 0) > 0 ||
        Math.abs(totalProfit) > 0;

      const positionId = String(d?.position_id || d?.positionId || '');
      const orderId = String(d?.order_id || d?.orderId || '');
      const dealId = String(d?.deal_id || d?.dealId || d?.id || d?.ticket || '');
      const comment =
        typeof d?.comment === 'string' && d.comment.trim()
          ? d.comment.trim()
          : typeof d?.description === 'string' && d.description.trim()
            ? d.description.trim()
            : undefined;

      return {
        id: positionId || orderId || dealId,
        positionId: positionId || undefined,
        orderId: orderId || undefined,
        dealId,
        symbol: String(d?.instrument || d?.symbol || 'XAUUSD').toUpperCase(),
        direction,
        volume,
        openPrice,
        closePrice,
        sl,
        tp,
        profit: Number.isFinite(totalProfit) ? totalProfit : 0,
        profitIdr,
        profitUsd,
        swap: parsedSwap,
        commission: parsedComm,
        currency: dealCurrency,
        comment,
        isCloseDeal,
        closedAt,
        closedAtMs,
      };
    });

  mapped.sort((a: any, b: any) => {
    if (b.closedAtMs !== a.closedAtMs) return b.closedAtMs - a.closedAtMs;
    if (a.isCloseDeal !== b.isCloseDeal) return b.isCloseDeal ? -1 : 1;
    return Math.abs(b.profitIdr) - Math.abs(a.profitIdr);
  });

  return mapped.slice(0, maxItems);
}

function extractBrokerErrorResponse(r: {
  status: number;
  statusText: string;
  contentType?: string;
  attemptedUrl: string;
  json: any;
  rawText: string;
  networkError?: string;
}) {
  if (r.networkError) {
    return {
      statusCode: 502,
      errorLabel: r.networkError,
      message: r.rawText,
      rawResponse: r.rawText,
      attemptedUrl: r.attemptedUrl,
      rateLimited: false,
    };
  }
  const jsonDetail =
    r.json?.message ||
    r.json?.error?.message ||
    r.json?.error ||
    r.json?.detail ||
    r.json?.description;
  const rawBodyForMsg =
    r.rawText && r.rawText.trim().length > 0
      ? r.rawText
      : typeof jsonDetail === 'string'
      ? jsonDetail
      : jsonDetail
      ? JSON.stringify(jsonDetail)
      : '';
  const formatted = formatExnessHttpError(
    r.status,
    r.statusText,
    r.attemptedUrl,
    rawBodyForMsg,
    r.contentType
  );
  return {
    statusCode: r.status,
    errorLabel: formatted.errorLabel,
    message: formatted.message,
    rawResponse: formatted.rawResponse,
    attemptedUrl: r.attemptedUrl,
    rateLimited: Boolean(formatted.rateLimited),
  };
}

// Middleware helper: Deteksi hari libur (Sabtu/Minggu waktu lokal WITA) agar robot tidak menembak API saat pasar tutup
function enforceMarketOpenWita(res: Response): boolean {
  const wita = getWitaWeekendStatus();
  if (wita.isWeekend) {
    res.status(423).json({
      success: false,
      marketClosed: true,
      statusCode: 423,
      errorLabel: 'MARKET CLOSED - AKHIR PEKAN',
      witaTimeStr: wita.displayLabel,
      message: `MARKET CLOSED - AKHIR PEKAN (${wita.displayLabel}). Pasar XAUUSD tutup Sabtu & Minggu WITA — permintaan ke Exness API diblokir otomatis.`,
    });
    return false;
  }
  return true;
}

// Expose current server outbound IP so user can copy & whitelist it in Exness Key Management
app.get('/api/exness/outbound-ip', async (req: Request, res: Response) => {
  const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
  const outboundIp = await getServerOutboundIp(forceRefresh);
  res.json({
    success: Boolean(outboundIp),
    outboundIp: outboundIp || null,
  });
});

// Diagnostic endpoint exposing captured DNS Gateway lookup logs from server memory
app.get('/api/exness/gateway-logs', (_req: Request, res: Response) => {
  res.json({
    success: true,
    count: gatewayDiagnosticLogs.length,
    logs: [...gatewayDiagnosticLogs].reverse(),
  });
});

// Interactive SettingsModal diagnostic endpoint: tests Exness gateway, IP whitelist status & auth signing
app.post('/api/exness/diagnose', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const apiKey = String(req.body?.apiKey || '').trim();
    const secretKey = String(req.body?.secretKey || '').trim();
    const accountId = String(req.body?.accountId || '').trim();
    const baseCheck = resolveSafeBaseUrl(req.body?.baseUrl);
    const outboundIp = await getServerOutboundIp(true);

    if (!baseCheck.ok) {
      return res.json({
        success: false,
        category: 'GATEWAY_ERROR',
        statusCode: 400,
        errorLabel: 'Invalid Gateway URL',
        outboundIp: outboundIp || null,
        latencyMs: Date.now() - startedAt,
        summary: 'URL Gateway tidak valid.',
        detail: baseCheck.error,
        rawResponse: '',
      });
    }

    const gatewayUrl = baseCheck.baseUrl;
    const metaApi = isMetaApiBridge(gatewayUrl);

    if (!apiKey || !accountId || (!metaApi && !secretKey)) {
      const missing: string[] = [];
      if (!apiKey) missing.push('Exness API Key');
      if (!metaApi && !secretKey) missing.push('Private Signing Key (Ed25519)');
      if (!accountId) missing.push('Exness Account ID');
      return res.json({
        success: false,
        category: 'MISSING_CREDS',
        statusCode: 400,
        errorLabel: 'Kredensial Belum Lengkap',
        gatewayUrl,
        outboundIp: outboundIp || null,
        latencyMs: Date.now() - startedAt,
        summary: `Isi ${missing.join(', ')} terlebih dahulu sebelum menjalankan Check IP Status.`,
        detail: `Field wajib kosong: ${missing.join(', ')}.`,
        rawResponse: '',
      });
    }

    const encodedId = encodeURIComponent(accountId);

    if (metaApi) {
      const accRes = await fetchBrokerJson(
        gatewayUrl,
        apiKey,
        secretKey,
        'GET',
        `/users/current/accounts/${encodedId}/account-information`,
        undefined,
        10000
      );
      const latencyMs = Date.now() - startedAt;
      if (!accRes.ok) {
        const errOut = extractBrokerErrorResponse(accRes);
        const lower = (errOut.rawResponse || errOut.message || '').toLowerCase();
        const isIpRejected = lower.includes('ip not allowed') || lower.includes('ip_not_allowed');
        const category = isIpRejected
          ? 'IP_REJECTED'
          : accRes.status === 401 || accRes.status === 403
          ? 'AUTH_REJECTED'
          : 'GATEWAY_ERROR';
        return res.json({
          success: false,
          category,
          statusCode: errOut.statusCode,
          errorLabel: errOut.errorLabel,
          gatewayUrl,
          accessPoint: gatewayUrl,
          outboundIp: outboundIp || null,
          latencyMs,
          summary:
            category === 'IP_REJECTED'
              ? `Ditolak oleh pembatasan IP (${outboundIp || 'IP server'}).`
              : category === 'AUTH_REJECTED'
              ? 'Ditolak karena otentikasi / token MetaApi tidak valid.'
              : `Gagal terhubung ke MetaApi Bridge (${errOut.errorLabel}).`,
          detail: errOut.message,
          rawResponse: errOut.rawResponse,
        });
      }

      const payload = accRes.json?.data || accRes.json?.account || accRes.json?.result || accRes.json;
      return res.json({
        success: true,
        category: 'CONNECTED',
        statusCode: 200,
        errorLabel: '200 OK',
        gatewayUrl,
        accessPoint: gatewayUrl,
        outboundIp: outboundIp || null,
        latencyMs,
        accountBalance: parseNumberFlexible(payload?.balance ?? payload?.account_balance),
        accountCurrency: String(payload?.currency || payload?.account_currency || 'USD').toUpperCase(),
        summary: 'Terhubung penuh ke MetaApi Bridge (IP & Token valid).',
        detail: `Account info berhasil diakses dalam ${latencyMs}ms.`,
        rawResponse: '',
      });
    }

    // Step 1: Test DNS Widget Gateway discovery (/v1/trading/access-point)
    const apResult = await resolveExnessAccessPoint(gatewayUrl, apiKey, secretKey, accountId, true);
    if (!apResult.ok) {
      const latencyMs = Date.now() - startedAt;
      const rawLower = `${apResult.rawResponse || ''} ${apResult.message || ''}`.toLowerCase();
      const isIpRejected = rawLower.includes('ip not allowed') || rawLower.includes('ip_not_allowed');
      const isAuthRejected =
        !isIpRejected &&
        (apResult.statusCode === 401 ||
          apResult.statusCode === 403 ||
          rawLower.includes('auth_') ||
          rawLower.includes('signature') ||
          rawLower.includes('invalid_api_key') ||
          rawLower.includes('unauthorized') ||
          rawLower.includes('forbidden'));

      const category = isIpRejected
        ? 'IP_REJECTED'
        : isAuthRejected
        ? 'AUTH_REJECTED'
        : 'GATEWAY_ERROR';

      const summary = isIpRejected
        ? `IP Server (${outboundIp || 'tidak terdeteksi'}) DITOLAK oleh Allowed IPs di Exness Key Management.`
        : isAuthRejected
        ? `IP lolos/tidak diblokir, tetapi OTENTIKASI DITOLAK (${apResult.errorLabel}) — cek API Key, Ed25519 Secret Key, atau Account ID.`
        : `Koneksi ke Gateway Exness gagal (${apResult.errorLabel}).`;

      return res.json({
        success: false,
        category,
        statusCode: apResult.statusCode,
        errorLabel: apResult.errorLabel,
        gatewayUrl,
        accessPoint: null,
        outboundIp: outboundIp || null,
        latencyMs,
        summary,
        detail: apResult.message,
        rawResponse: apResult.rawResponse,
        gatewayDiagnostic: apResult.diagnostic,
      });
    }

    // Step 2: Test signed snapshot call against the discovered Access Point
    const snapRes = await fetchBrokerJson(
      apResult.accessPoint,
      apiKey,
      secretKey,
      'GET',
      `/v1/trading/accounts/${encodedId}/snapshot`,
      undefined,
      10000
    );
    const latencyMs = Date.now() - startedAt;

    if (!snapRes.ok) {
      const errOut = extractBrokerErrorResponse(snapRes);
      const rawLower = `${errOut.rawResponse || ''} ${errOut.message || ''}`.toLowerCase();
      const isIpRejected = rawLower.includes('ip not allowed') || rawLower.includes('ip_not_allowed');
      const isAuthRejected =
        !isIpRejected &&
        (errOut.statusCode === 401 ||
          errOut.statusCode === 403 ||
          rawLower.includes('auth_') ||
          rawLower.includes('signature') ||
          rawLower.includes('permission') ||
          rawLower.includes('unauthorized'));

      const category = isIpRejected
        ? 'IP_REJECTED'
        : isAuthRejected
        ? 'AUTH_REJECTED'
        : 'GATEWAY_ERROR';

      const summary = isIpRejected
        ? `Gateway OK, tetapi Access Point menolak IP Server (${outboundIp || 'tidak terdeteksi'}).`
        : isAuthRejected
        ? `Gateway & IP OK, tetapi otentikasi/izin trading pada Access Point ditolak (${errOut.errorLabel}).`
        : `Discovery OK (${apResult.accessPoint}), tetapi snapshot akun gagal (${errOut.errorLabel}).`;

      return res.json({
        success: false,
        category,
        statusCode: errOut.statusCode,
        errorLabel: errOut.errorLabel,
        gatewayUrl,
        accessPoint: apResult.accessPoint,
        outboundIp: outboundIp || null,
        latencyMs,
        summary,
        detail: errOut.message,
        rawResponse: errOut.rawResponse,
        gatewayDiagnostic: apResult.diagnostic,
      });
    }

    const state = snapRes.json?.account_state || {};
    const balance = parseNumberFlexible(state?.balance ?? state?.account_balance);
    const equity = parseNumberFlexible(state?.equity ?? state?.account_equity);
    const rawCur = state?.currency || state?.account_currency;
    const currency = rawCur ? String(rawCur).toUpperCase() : (balance ?? equity ?? 0) >= 5000 ? 'IDR' : 'USD';

    return res.json({
      success: true,
      category: 'CONNECTED',
      statusCode: 200,
      errorLabel: '200 OK',
      gatewayUrl,
      accessPoint: apResult.accessPoint,
      outboundIp: outboundIp || null,
      latencyMs,
      accountBalance: balance,
      accountCurrency: currency,
      summary: `Koneksi & IP Server (${outboundIp || 'aktif'}) DITERIMA oleh Exness! Otentikasi Ed25519 & Access Point valid.`,
      detail: `DNS Gateway -> ${apResult.accessPoint} & Trading Snapshot berhasil diverifikasi dalam ${latencyMs}ms.`,
      rawResponse: '',
      gatewayDiagnostic: apResult.diagnostic,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      category: 'GATEWAY_ERROR',
      statusCode: 500,
      errorLabel: '500 Internal Server Error',
      latencyMs: Date.now() - startedAt,
      summary: 'Terjadi kesalahan internal saat menguji koneksi gateway Exness.',
      detail: err?.message || 'Unknown error',
      rawResponse: '',
    });
  }
});

// Explicit DNS Widget Gateway -> Access Point Lookup endpoint
app.post('/api/exness/access-point', async (req: Request, res: Response) => {
  if (!enforceMarketOpenWita(res)) return;

  const apiKey = String(req.body?.apiKey || '').trim();
  const secretKey = String(req.body?.secretKey || '').trim();
  const accountId = String(req.body?.accountId || '').trim();
  const forceRefresh = Boolean(req.body?.forceRefresh);
  const baseCheck = resolveSafeBaseUrl(req.body?.baseUrl);

  if (!baseCheck.ok) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Invalid URL',
      message: baseCheck.error,
    });
  }

  if (!apiKey || !accountId) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: '400 Bad Request',
      message: !accountId
        ? 'Account ID belum diisi! Sistem tidak tahu harus mencari Access Point untuk akun mana.'
        : 'Exness API Key (EXN-API-KEY) belum diisi.',
    });
  }

  const gatewayUrl = baseCheck.baseUrl;
  const metaApi = isMetaApiBridge(gatewayUrl);
  if (!metaApi && !secretKey) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Missing Private Key',
      message: 'Secret Key (Ed25519 Private Key) wajib diisi untuk DNS Widget Gateway discovery (EXN-SIGN).',
    });
  }

  const apResult = await resolveExnessAccessPoint(gatewayUrl, apiKey, secretKey, accountId, forceRefresh);
  if (!apResult.ok) {
    return res.status(apResult.statusCode).json({
      success: false,
      gatewayDiagnostic: apResult.diagnostic,
      ...apResult,
    });
  }

  return res.json({
    success: true,
    gatewayUrl: apResult.gatewayUrl,
    accessPoint: apResult.accessPoint,
    discovered: apResult.discovered,
    fromCache: apResult.fromCache,
    gatewayDiagnostic: apResult.diagnostic,
    accountId,
  });
});

// Exness Account Balance endpoint (Discovery Access Point + Signed Snapshot/Account Info)
app.post('/api/exness/account', async (req: Request, res: Response) => {
  if (!enforceMarketOpenWita(res)) return;

  const apiKey = String(req.body?.apiKey || '').trim();
  const secretKey = String(req.body?.secretKey || '').trim();
  const accountId = String(req.body?.accountId || '').trim();
  const baseCheck = resolveSafeBaseUrl(req.body?.baseUrl);

  if (!baseCheck.ok) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Invalid URL',
      message: baseCheck.error,
    });
  }

  if (!apiKey || !accountId) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: '400 Bad Request',
      message: !accountId
        ? 'Account ID belum diisi! Sistem tidak tahu harus mengecek akun mana.'
        : 'Exness API Key (EXN-API-KEY) belum diisi.',
    });
  }

  const gatewayUrl = baseCheck.baseUrl;
  const metaApi = isMetaApiBridge(gatewayUrl);
  if (!metaApi && !secretKey) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Missing Private Key',
      message: 'Secret Key (Ed25519 Private Key dari Exness Key Management) wajib diisi untuk Signed Request (EXN-SIGN).',
    });
  }

  const backoffUntil = rateLimitBackoffUntil.get(accountId) || 0;
  if (backoffUntil > Date.now()) {
    return res.status(429).json({
      success: false,
      rateLimited: true,
      statusCode: 429,
      errorLabel: '429 Too Many Requests',
      message: 'Menunggu 1 menit karena limit API Exness...',
    });
  }

  // Step 1: Discover active Access Point via DNS Widget Gateway & execute snapshot
  const encodedId = encodeURIComponent(accountId);
  const requestPath = metaApi
    ? `/users/current/accounts/${encodedId}/account-information`
    : `/v1/trading/accounts/${encodedId}/snapshot`;

  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, (activeHost) =>
    fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', requestPath, undefined, 10000)
  );
  if (!exec.ok) {
    return res.status(exec.statusCode).json({
      success: false,
      gatewayDiagnostic: exec.diagnostic,
      ...exec,
    });
  }

  const activeHost = exec.accessPoint;
  const r = exec.result;

  if (!r.ok) {
    if (r.status === 429) {
      rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    }
    const errOut = extractBrokerErrorResponse(r);
    return res.status(errOut.statusCode).json({
      success: false,
      gatewayUrl,
      accessPoint: activeHost,
      gatewayDiagnostic: exec.diagnostic,
      ...errOut,
    });
  }

  let currency = '';
  if (!metaApi) {
    const cfgRes = await fetchBrokerJson(
      activeHost,
      apiKey,
      secretKey,
      'GET',
      `/v1/configuration/accounts/${encodedId}/account`,
      undefined,
      6000
    );
    if (cfgRes.ok && (cfgRes.json?.currency || cfgRes.json?.account_currency)) {
      currency = String(cfgRes.json.currency || cfgRes.json.account_currency).toUpperCase();
    }
  }

  const parseBrokerNum = (val: unknown): number | null => {
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    if (typeof val !== 'string') return null;
    const t = val.trim();
    if (!t) return null;
    const clean = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)
      ? t.replace(/\./g, '').replace(',', '.')
      : t.replace(/,/g, '');
    const n = Number(clean);
    return Number.isFinite(n) ? n : null;
  };

  const payload =
    r.json?.account_state || r.json?.data || r.json?.account || r.json?.result || r.json;
  const rawBalance = payload?.balance ?? payload?.account_balance;
  const rawEquity = payload?.equity ?? payload?.account_equity;
  const parsedBalance = parseBrokerNum(rawBalance);
  const parsedEquity = parseBrokerNum(rawEquity);
  const usedMargin = parseBrokerNum(payload?.used_margin);
  const rawFreeMargin =
    payload?.free_margin ??
    payload?.freeMargin ??
    payload?.margin_free ??
    payload?.available_margin;
  const parsedFreeMargin =
    parseBrokerNum(rawFreeMargin) ??
    (parsedEquity !== null && usedMargin !== null ? parsedEquity - usedMargin : null);

  if (payload?.currency || payload?.account_currency) {
    currency = String(payload?.currency || payload?.account_currency).toUpperCase();
  }
  if (!currency) {
    currency = (parsedBalance ?? parsedEquity ?? 0) >= 5000 ? 'IDR' : 'USD';
  }

  if (parsedBalance === null && parsedEquity === null) {
    const rawSnippet = (r.rawText || '').trim().slice(0, 1200);
    return res.status(502).json({
      success: false,
      statusCode: 502,
      errorLabel: 'Invalid Payload',
      attemptedUrl: r.attemptedUrl,
      rawResponse: rawSnippet,
      message: `Invalid Payload (${r.attemptedUrl}) — Balasan asli server Exness: ${
        rawSnippet.replace(/\s+/g, ' ').slice(0, 360) || '(kosong)'
      }`,
    });
  }

  const liveUsdIdr = await fetchUsdIdrRate().catch(() => latestLiveExnessCapital.usdIdrRate || 15_850);
  const syncedCapital = updateLatestLiveExnessCapital({
    balance: parsedBalance ?? parsedEquity,
    equity: parsedEquity ?? parsedBalance,
    currency,
    usdIdrRate: liveUsdIdr,
  });

  return res.json({
    success: true,
    gatewayUrl,
    accessPoint: activeHost,
    gatewayDiagnostic: exec.diagnostic,
    liveExnessCapital: syncedCapital,
    account: {
      balance: parsedBalance ?? parsedEquity,
      equity: parsedEquity,
      freeMargin: parsedFreeMargin,
      currency,
      updatedAt: new Date().toISOString(),
    },
  });
});

// Unified Exness Sync (DNS Gateway Discovery -> Signed Trading Snapshot + Configuration + Deals History)
app.post('/api/exness/sync', async (req: Request, res: Response) => {
  try {
    if (!enforceMarketOpenWita(res)) return;

    const apiKey = String(req.body?.apiKey || '').trim();
    const secretKey = String(req.body?.secretKey || '').trim();
    const accountId = String(req.body?.accountId || '').trim();
    const baseCheck = resolveSafeBaseUrl(req.body?.baseUrl);

    if (!baseCheck.ok) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        errorLabel: 'Invalid URL',
        message: baseCheck.error,
      });
    }

    if (!apiKey || !accountId) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        errorLabel: '400 Bad Request',
        message: 'Exness API Key & Account ID wajib diisi di Pengaturan.',
      });
    }

    const gatewayUrl = baseCheck.baseUrl;
    const metaApi = isMetaApiBridge(gatewayUrl);
    if (!metaApi && !secretKey) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        errorLabel: 'Missing Private Key',
        message: 'Secret Key (Ed25519 Private Key) wajib diisi untuk Signed Request Exness API.',
      });
    }

    const backoffUntil = rateLimitBackoffUntil.get(accountId) || 0;
    if (backoffUntil > Date.now()) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        statusCode: 429,
        errorLabel: '429 Too Many Requests',
        message: 'Menunggu 1 menit karena limit API Exness...',
      });
    }

    // Step 1: Discover active Access Point on DNS Widget Gateway & execute primary snapshot/account call
    const encodedId = encodeURIComponent(accountId);

    if (!metaApi) {
      const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, (activeHost) =>
        fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', `/v1/trading/accounts/${encodedId}/snapshot`)
      );
      if (!exec.ok) {
        return res.status(exec.statusCode).json({
          success: false,
          gatewayDiagnostic: exec.diagnostic,
          ...exec,
        });
      }

      const activeHost = exec.accessPoint;
      const snapRes = exec.result;

      if (!snapRes.ok) {
        if (snapRes.status === 429) {
          rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
        }
        const errOut = extractBrokerErrorResponse(snapRes);
        return res.status(errOut.statusCode).json({
          success: false,
          gatewayUrl,
          accessPoint: activeHost,
          gatewayDiagnostic: exec.diagnostic,
          ...errOut,
        });
      }

      const [cfgRes, dealsFetch, usdIdr] = await Promise.all([
        fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', `/v1/configuration/accounts/${encodedId}/account`),
        fetchExnessDealsHistory({
          metaApi: false,
          host: activeHost,
          apiKey,
          secretKey,
          encodedId,
          limit: 120,
        }),
        fetchUsdIdrRate(),
      ]);

      const parseSnapNum = (val: unknown): number | null => {
        if (typeof val === 'number') return Number.isFinite(val) ? val : null;
        if (typeof val !== 'string') return null;
        const t = val.trim();
        if (!t) return null;
        const clean = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)
          ? t.replace(/\./g, '').replace(',', '.')
          : t.replace(/,/g, '');
        const n = Number(clean);
        return Number.isFinite(n) ? n : null;
      };

      const state = snapRes.json?.account_state || {};
      const balance = parseSnapNum(state?.balance ?? state?.account_balance);
      const equity = parseSnapNum(state?.equity ?? state?.account_equity);
      const usedMargin = parseSnapNum(state?.used_margin);
      const freeMargin =
        equity !== null && usedMargin !== null && Number.isFinite(equity - usedMargin)
          ? Number((equity - usedMargin).toFixed(2))
          : null;
      const rawCur =
        (cfgRes.ok && (cfgRes.json?.currency || cfgRes.json?.account_currency)) ||
        state?.currency ||
        state?.account_currency;
      const currency = rawCur
        ? String(rawCur).toUpperCase()
        : (balance ?? equity ?? 0) >= 5000
        ? 'IDR'
        : 'USD';

      const normalizedPositions = normalizePositionList(snapRes.json);
      const normalizedPending = normalizePendingOrderList(snapRes.json);
      const normalizedClosed = dealsFetch.ok
        ? normalizeClosedHistoryList(dealsFetch.rawJson, 120, currency, usdIdr)
        : [];
      const normalizedCashflows = dealsFetch.ok
        ? normalizeBrokerCashflowsList(dealsFetch.rawJson)
        : [];

      const nowAccMs = Date.now();
      const activeSessAcc = getWitaTradingSession(new Date(nowAccMs));
      const sessionStartAccMs = getCurrentWitaSessionStartMs(activeSessAcc, nowAccMs);
      const reconciledAcc = reconcileSessionFromExnessLogs({
        activeSession: activeSessAcc,
        sessionStartMs: sessionStartAccMs,
        recentClosedDeals: normalizedClosed,
        openPositions: normalizedPositions,
        accountCurrency: currency,
        usdIdrRate: usdIdr,
        isIctEntity: (item) => isRingSquadBrokerDeal(item),
        nowMs: nowAccMs,
      });

      return res.json({
        success: true,
        gatewayUrl,
        accessPoint: activeHost,
        gatewayDiagnostic: exec.diagnostic,
        usdIdr,
        account: {
          balance,
          equity,
          freeMargin,
          currency,
          updatedAt: new Date(nowAccMs).toISOString(),
        },
        quote: null,
        positions: normalizedPositions,
        pendingOrders: normalizedPending,
        recentClosed: normalizedClosed,
        brokerCashflows: normalizedCashflows,
        sessionTargets: reconciledAcc.snapshot,
        reconciledSessionDeals: {
          newDealsCount: reconciledAcc.newDealsCount,
          updatedDealsCount: reconciledAcc.updatedDealsCount,
          fetchedDealsCount: normalizedClosed.length,
        },
      });
    }

    // MetaApi MT5 Bridge path
    const activeHost = gatewayUrl;
    const accountPath = `/users/current/accounts/${encodedId}/account-information`;
    const accRes = await fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', accountPath);

    if (!accRes.ok) {
      if (accRes.status === 429) {
        rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
      }
      const errOut = extractBrokerErrorResponse(accRes);
      return res.status(errOut.statusCode).json({
        success: false,
        ...errOut,
      });
    }

    const [posRes, ordRes, quoteRes, dealsFetchMeta, usdIdr] = await Promise.all([
      fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/positions`),
      fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/orders`),
      fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/symbols/XAUUSD/current-price`),
      fetchExnessDealsHistory({
        metaApi: true,
        host: activeHost,
        apiKey,
        secretKey,
        encodedId,
        limit: 120,
        lookbackHours: 168,
      }),
      fetchUsdIdrRate(),
    ]);

    const any429 = [posRes, ordRes, quoteRes].find((r) => r.status === 429);
    if (any429 || dealsFetchMeta.status === 429) {
      rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
      const errOut = any429
        ? extractBrokerErrorResponse(any429)
        : {
            statusCode: 429,
            errorLabel: '429 Too Many Requests',
            message: 'Limit API broker tercapai saat mengambil riwayat deals.',
            rawResponse: '',
          };
      return res.status(429).json({
        success: false,
        ...errOut,
      });
    }

    const payload = accRes.json?.data || accRes.json?.account || accRes.json?.result || accRes.json;
    const rawBalance = payload?.balance ?? payload?.account_balance;
    const rawEquity = payload?.equity ?? payload?.account_equity;
    const rawFreeMargin =
      payload?.free_margin ??
      payload?.freeMargin ??
      payload?.margin_free ??
      payload?.available_margin;
    const currency = String(payload?.currency || payload?.account_currency || 'USD').toUpperCase();

    let quote: { bid: number; ask: number; spread: number } | null = null;
    if (quoteRes.ok && quoteRes.json) {
      const qPayload = Array.isArray(quoteRes.json)
        ? quoteRes.json[0]
        : quoteRes.json?.data?.[0] || quoteRes.json?.data || quoteRes.json;
      const bidVal = Number(qPayload?.bid);
      const askVal = Number(qPayload?.ask);
      if (Number.isFinite(bidVal) && Number.isFinite(askVal) && bidVal > 100 && askVal >= bidVal) {
        quote = {
          bid: Number(bidVal.toFixed(2)),
          ask: Number(askVal.toFixed(2)),
          spread: Number((askVal - bidVal).toFixed(2)),
        };
      }
    }

    const normalizedMetaPositions = posRes.ok ? normalizePositionList(posRes.json) : [];
    const normalizedMetaPending = ordRes.ok ? normalizePendingOrderList(ordRes.json) : [];
    const normalizedMetaClosed = dealsFetchMeta.ok
      ? normalizeClosedHistoryList(dealsFetchMeta.rawJson, 120, currency, usdIdr)
      : [];
    const normalizedMetaCashflows = dealsFetchMeta.ok
      ? normalizeBrokerCashflowsList(dealsFetchMeta.rawJson)
      : [];

    const nowMetaMs = Date.now();
    const activeSessMeta = getWitaTradingSession(new Date(nowMetaMs));
    const sessionStartMetaMs = getCurrentWitaSessionStartMs(activeSessMeta, nowMetaMs);
    const reconciledMeta = reconcileSessionFromExnessLogs({
      activeSession: activeSessMeta,
      sessionStartMs: sessionStartMetaMs,
      recentClosedDeals: normalizedMetaClosed,
      openPositions: normalizedMetaPositions,
      accountCurrency: currency,
      usdIdrRate: usdIdr,
      isIctEntity: (item) => isRingSquadBrokerDeal(item),
      nowMs: nowMetaMs,
    });

    return res.json({
      success: true,
      usdIdr,
      account: {
        balance: rawBalance !== undefined && rawBalance !== null ? Number(rawBalance) : null,
        equity: rawEquity !== undefined && rawEquity !== null ? Number(rawEquity) : null,
        freeMargin: rawFreeMargin !== undefined && rawFreeMargin !== null ? Number(rawFreeMargin) : null,
        currency,
        updatedAt: new Date(nowMetaMs).toISOString(),
      },
      quote,
      positions: normalizedMetaPositions,
      pendingOrders: normalizedMetaPending,
      recentClosed: normalizedMetaClosed,
      brokerCashflows: normalizedMetaCashflows,
      sessionTargets: reconciledMeta.snapshot,
      reconciledSessionDeals: {
        newDealsCount: reconciledMeta.newDealsCount,
        updatedDealsCount: reconciledMeta.updatedDealsCount,
        fetchedDealsCount: normalizedMetaClosed.length,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      statusCode: 500,
      errorLabel: '500 Internal Server Error',
      message: err?.message || 'Terjadi kesalahan internal saat sinkronisasi akun Exness.',
    });
  }
});

// Place Exness / Bridge Order (Pending: POST /v1/trading/accounts/{id}/orders | Market: POST /v1/trading/accounts/{id}/positions)
app.post('/api/exness/orders', async (req: Request, res: Response) => {
  if (!enforceMarketOpenWita(res)) return;

  const apiKey = String(req.body?.apiKey || '').trim();
  const secretKey = String(req.body?.secretKey || '').trim();
  const accountId = String(req.body?.accountId || '').trim();
  const baseCheck = resolveSafeBaseUrl(req.body?.baseUrl);
  const order = req.body?.order;

  if (!baseCheck.ok) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Invalid URL',
      message: baseCheck.error,
    });
  }

  if (!accountId || !apiKey) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: '400 Bad Request',
      message: !accountId
        ? 'Account ID belum diisi! Sistem tidak tahu harus trading di akun mana.'
        : 'API Key Exness belum diatur.',
    });
  }

  const gatewayUrl = baseCheck.baseUrl;
  const metaApi = isMetaApiBridge(gatewayUrl);
  if (!metaApi && !secretKey) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Missing Private Key',
      message: 'Secret Key (Ed25519 Private Key) wajib diisi untuk menandatangani order Exness.',
    });
  }

  const encodedId = encodeURIComponent(accountId);
  const rawType = String(order?.type || 'BUY').toUpperCase();
  const isMarketOrder = rawType === 'BUY' || rawType === 'SELL';
  const side: 'buy' | 'sell' = rawType.includes('SELL') ? 'sell' : 'buy';
  const volumeStr = Number(order?.volume || 0.01).toFixed(2);
  const instrument = String(order?.symbol || 'XAUUSD').toUpperCase();

  let requestPath: string;
  let orderPayload: Record<string, any>;

  if (metaApi) {
    requestPath = `/users/current/accounts/${encodedId}/trade`;
    const actionMap: Record<string, string> = {
      BUY: 'ORDER_TYPE_BUY',
      SELL: 'ORDER_TYPE_SELL',
      BUY_STOP: 'ORDER_TYPE_BUY_STOP',
      SELL_STOP: 'ORDER_TYPE_SELL_STOP',
      BUY_LIMIT: 'ORDER_TYPE_BUY_LIMIT',
      SELL_LIMIT: 'ORDER_TYPE_SELL_LIMIT',
    };
    orderPayload = {
      actionType: actionMap[rawType] || 'ORDER_TYPE_BUY',
      symbol: instrument,
      volume: Number(order?.volume || 0.01),
    };
    if (order?.price && Number(order.price) > 0) {
      orderPayload.openPrice = Number(order.price);
    }
    if (order?.sl && Number(order.sl) > 0) {
      orderPayload.stopLoss = Number(order.sl);
    }
    if (order?.tp && Number(order.tp) > 0) {
      orderPayload.takeProfit = Number(order.tp);
    }
  } else if (isMarketOrder) {
    // Official Exness Open Position endpoint (POST /v1/trading/accounts/{account_id}/positions)
    requestPath = `/v1/trading/accounts/${encodedId}/positions`;
    orderPayload = {
      instrument,
      side,
      volume: volumeStr,
    };
    if (order?.sl && Number(order.sl) > 0) {
      orderPayload.stop_loss_price = Number(order.sl).toFixed(2);
    }
    if (order?.tp && Number(order.tp) > 0) {
      orderPayload.take_profit_price = Number(order.tp).toFixed(2);
    }
  } else {
    // Official Exness Pending Order endpoint (POST /v1/trading/accounts/{account_id}/orders)
    requestPath = `/v1/trading/accounts/${encodedId}/orders`;
    orderPayload = {
      instrument,
      side,
      type: rawType.includes('LIMIT') ? 'limit' : 'stop',
      volume: volumeStr,
      price: Number(order?.price || 0).toFixed(2),
    };
    if (order?.sl && Number(order.sl) > 0) {
      orderPayload.stop_loss_price = Number(order.sl).toFixed(2);
    }
    if (order?.tp && Number(order.tp) > 0) {
      orderPayload.take_profit_price = Number(order.tp).toFixed(2);
    }
  }

  // First query DNS Widget Gateway to resolve the active Access Point URL, then execute trade on it
  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, (activeHost) =>
    fetchBrokerJson(activeHost, apiKey, secretKey, 'POST', requestPath, orderPayload, 10000)
  );
  if (!exec.ok) {
    return res.status(exec.statusCode).json({
      success: false,
      gatewayDiagnostic: exec.diagnostic,
      ...exec,
    });
  }

  const r = exec.result;
  if (!r.ok) {
    if (r.status === 429) {
      rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    }
    const errOut = extractBrokerErrorResponse(r);
    return res.status(errOut.statusCode).json({
      success: false,
      gatewayUrl,
      accessPoint: exec.accessPoint,
      gatewayDiagnostic: exec.diagnostic,
      ...errOut,
    });
  }

  const orderId =
    r.json?.operation_id ||
    r.json?.order_id ||
    r.json?.position_id ||
    r.json?.orderId ||
    r.json?.id ||
    r.json?.data?.id;
  return res.json({
    success: true,
    gatewayUrl,
    accessPoint: exec.accessPoint,
    gatewayDiagnostic: exec.diagnostic,
    orderId: orderId ? String(orderId) : undefined,
    data: r.json,
  });
});

// Cancel Pending Order (DELETE /v1/trading/accounts/{account_id}/orders/{order_id})
app.post('/api/exness/orders/cancel', async (req: Request, res: Response) => {
  if (!enforceMarketOpenWita(res)) return;

  const apiKey = String(req.body?.apiKey || '').trim();
  const secretKey = String(req.body?.secretKey || '').trim();
  const accountId = String(req.body?.accountId || '').trim();
  const orderId = String(req.body?.orderId || '').trim();
  const baseCheck = resolveSafeBaseUrl(req.body?.baseUrl);

  if (!baseCheck.ok) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Invalid URL',
      message: baseCheck.error,
    });
  }

  if (!accountId || !apiKey || !orderId) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: '400 Bad Request',
      message: 'apiKey, accountId, dan orderId wajib diisi untuk membatalkan pending order.',
    });
  }

  const gatewayUrl = baseCheck.baseUrl;
  const metaApi = isMetaApiBridge(gatewayUrl);
  if (!metaApi && !secretKey) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Missing Private Key',
      message: 'Secret Key (Ed25519 Private Key) wajib diisi untuk membatalkan pending order Exness.',
    });
  }

  const encodedId = encodeURIComponent(accountId);
  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, (activeHost) =>
    metaApi
      ? fetchBrokerJson(
          activeHost,
          apiKey,
          secretKey,
          'POST',
          `/users/current/accounts/${encodedId}/trade`,
          { actionType: 'ORDER_CANCEL', orderId },
          8000
        )
      : fetchBrokerJson(
          activeHost,
          apiKey,
          secretKey,
          'DELETE',
          `/v1/trading/accounts/${encodedId}/orders/${encodeURIComponent(orderId)}`,
          undefined,
          8000
        )
  );
  if (!exec.ok) {
    return res.status(exec.statusCode).json({
      success: false,
      gatewayDiagnostic: exec.diagnostic,
      ...exec,
    });
  }

  const r = exec.result;
  if (!r.ok) {
    if (r.status === 429) {
      rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    }
    const errOut = extractBrokerErrorResponse(r);
    return res.status(errOut.statusCode).json({
      success: false,
      gatewayUrl,
      accessPoint: exec.accessPoint,
      gatewayDiagnostic: exec.diagnostic,
      ...errOut,
    });
  }

  return res.json({
    success: true,
    gatewayUrl,
    accessPoint: exec.accessPoint,
    gatewayDiagnostic: exec.diagnostic,
    data: r.json,
  });
});

// Modify Open Position Stop Loss (Instant BE & Trailing Stop via SLTP order PATCH or POST)
app.post('/api/exness/positions/sl', async (req: Request, res: Response) => {
  if (!enforceMarketOpenWita(res)) return;

  const apiKey = String(req.body?.apiKey || '').trim();
  const secretKey = String(req.body?.secretKey || '').trim();
  const accountId = String(req.body?.accountId || '').trim();
  const positionId = String(req.body?.positionId || '').trim();
  const sl = Number(req.body?.sl);
  const baseCheck = resolveSafeBaseUrl(req.body?.baseUrl);

  if (!baseCheck.ok) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Invalid URL',
      message: baseCheck.error,
    });
  }

  if (!accountId || !apiKey || !positionId || !Number.isFinite(sl) || sl <= 0) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: '400 Bad Request',
      message: 'Parameter modify SL tidak lengkap.',
    });
  }

  const gatewayUrl = baseCheck.baseUrl;
  const metaApi = isMetaApiBridge(gatewayUrl);
  if (!metaApi && !secretKey) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Missing Private Key',
      message: 'Secret Key (Ed25519 Private Key) wajib diisi untuk modify SL/BE Exness.',
    });
  }

  const encodedId = encodeURIComponent(accountId);
  const roundedSl = Number(sl.toFixed(2));
  const slStr = roundedSl.toFixed(2);

  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, async (activeHost) => {
    if (metaApi) {
      return fetchBrokerJson(
        activeHost,
        apiKey,
        secretKey,
        'POST',
        `/users/current/accounts/${encodedId}/trade`,
        { actionType: 'POSITION_MODIFY', positionId, stopLoss: roundedSl },
        8000
      );
    }

    // Official Exness Trader API: check if position already has a placed SLTP order; PATCH it if yes, or POST new sltp order
    const snapRes = await fetchBrokerJson(
      activeHost,
      apiKey,
      secretKey,
      'GET',
      `/v1/trading/accounts/${encodedId}/snapshot`,
      undefined,
      6000
    );
    const existingSltp =
      snapRes.ok && Array.isArray(snapRes.json?.orders)
        ? snapRes.json.orders.find(
            (o: any) =>
              String(o?.order_type || '').toLowerCase() === 'sltp' &&
              String(o?.position_id || '') === positionId &&
              (!o?.state || o.state === 'placed' || o.state === 'pending_new')
          )
        : null;

    if (existingSltp?.order_id) {
      return fetchBrokerJson(
        activeHost,
        apiKey,
        secretKey,
        'PATCH',
        `/v1/trading/accounts/${encodedId}/orders/${encodeURIComponent(String(existingSltp.order_id))}`,
        { stop_loss_price: slStr },
        8000
      );
    }
    return fetchBrokerJson(
      activeHost,
      apiKey,
      secretKey,
      'POST',
      `/v1/trading/accounts/${encodedId}/orders`,
      {
        position_id: positionId,
        type: 'sltp',
        stop_loss_price: slStr,
      },
      8000
    );
  });

  if (!exec.ok) {
    return res.status(exec.statusCode).json({
      success: false,
      gatewayDiagnostic: exec.diagnostic,
      ...exec,
    });
  }

  const r = exec.result;
  if (!r.ok) {
    if (r.status === 429) {
      rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    }
    const errOut = extractBrokerErrorResponse(r);
    return res.status(errOut.statusCode).json({
      success: false,
      gatewayUrl,
      accessPoint: exec.accessPoint,
      gatewayDiagnostic: exec.diagnostic,
      ...errOut,
    });
  }

  return res.json({
    success: true,
    gatewayUrl,
    accessPoint: exec.accessPoint,
    gatewayDiagnostic: exec.diagnostic,
    sl: roundedSl,
    data: r.json,
  });
});

// ============================================================================
// FULL BACKEND MECHANICAL OCO + ADAPTIVE LEARNING + MOMENTUM ENGINE TICK
// ============================================================================
interface BackendEngineLogItem {
  division: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error' | 'cyber';
}

interface BackendEngineToastItem {
  type: 'TP' | 'SL' | 'TRIGGER' | 'INFO' | 'WARN' | 'ERROR';
  message: string;
  subMessage?: string;
  tag?: string;
}

interface ActivePendingOrderConfigEntry {
  orderId: string;
  orderType: 'BUY_STOP' | 'SELL_STOP' | 'BUY_LIMIT' | 'SELL_LIMIT';
  price: number;
  distanceUsd: number;
  volume: number;
  sl?: number;
  tp?: number;
  source: 'OCO' | 'FLIP';
  placedAt: number;
}

interface ActivePendingOrderConfig {
  configVersionId: string;
  directiveId: string;
  updatedAt: number;
  session: TradingSessionKey;
  orderMode: OcoOrderMode;
  adxOperator?: AdxOperator;
  biasMandate?: BiasMandate;
  effectiveBias?: EffectiveDirectionalBias;
  sessionParams: SessionOcoParams;
  dmsBias: DmsBias;
  ocoDistanceUsd: number;
  buyStopDistanceUsd: number;
  sellStopDistanceUsd: number;
  limitLegDistanceUsd?: number;
  stopLegDistanceUsd?: number;
  anchorBid: number;
  anchorAsk: number;
  origin?: 'TOP_DOWN_OCO' | 'PROACTIVE_SCOUT_OVERRIDE' | 'NEWS_AI_OVERRIDE';
  overrideBias?: EffectiveDirectionalBias | null;
  authorizedBy?: 'AI_INDICATOR' | 'TOP_DOWN_6TF' | 'NEWS_AI';
  orders: Record<string, ActivePendingOrderConfigEntry>;
}

interface PendingOrderPriceUpdatePlan {
  orderId: string;
  orderType: 'BUY_STOP' | 'SELL_STOP' | 'BUY_LIMIT' | 'SELL_LIMIT';
  oldPrice: number;
  newPrice: number;
  oldDistanceUsd: number;
  newDistanceUsd: number;
  volume: number;
  sl?: number;
  tp?: number;
  source: 'OCO' | 'FLIP';
}

interface AuditorPendingValidationResult {
  hasDiscrepancy: boolean;
  reasons: string[];
  recommendedAction:
    | 'NONE'
    | 'UPDATE_PRICE_DISTANCE'
    | 'SWITCH_ORDER_TYPE'
    | 'CANCEL_DISALLOWED'
    | 'SYNC_CONFIG_ONLY';
  targetSession: TradingSessionKey;
  targetOrderMode: OcoOrderMode;
  targetAdxOperator: AdxOperator;
  targetBiasMandate: BiasMandate;
  targetEffectiveBias: EffectiveDirectionalBias;
  targetParams: SessionOcoParams;
  targetDirectiveId: string;
  targetUpdatedAt: number;
  targetDmsBias: DmsBias;
  targetOcoDistanceUsd: number;
  targetBuyDistanceUsd: number;
  targetSellDistanceUsd: number;
  targetLimitLegDistanceUsd: number;
  targetStopLegDistanceUsd: number;
  flipRulesAligned: boolean;
  updates: PendingOrderPriceUpdatePlan[];
}

interface PendingReconcileResult {
  validation: AuditorPendingValidationResult;
  reconciled: boolean;
  updatedOrders: Array<{
    oldOrderId: string;
    newOrderId: string;
    orderType: 'BUY_STOP' | 'SELL_STOP' | 'BUY_LIMIT' | 'SELL_LIMIT';
    oldPrice: number;
    newPrice: number;
    oldDistanceUsd: number;
    newDistanceUsd: number;
    method: 'MODIFY' | 'REPLACE';
  }>;
  cancelledOrderIds: string[];
  errors: string[];
  logs: BackendEngineLogItem[];
}

interface AccountBackendEngineState {
  hasSyncedOnce: boolean;
  prevOpenPositions: any[];
  positionOpenedAt: Record<string, number>;
  autoClosedTimestamps: Record<string, number>;
  pendingOrderTimestamps: Record<string, number>;
  pendingOcoBias?: DmsBias;
  lastOcoPlacedAt: number;
  pendingReanalyzeUntil: number;
  lastBalanceIdr: number | null;
  flipTimestamps: number[];
  cooldownUntil: number;
  auditorCooldownUntil: number;
  lastAppliedDirectiveId: string;
  pendingRulesUpdateRefresh: boolean;
  activePendingConfig: ActivePendingOrderConfig | null;
  lastValidationResult?: AuditorPendingValidationResult;
  lastBrokerAuth?: {
    gatewayUrl: string;
    apiKey: string;
    secretKey: string;
  };
  learning: {
    currentAdxThreshold: number;
    consecutiveWins: number;
    consecutiveLosses: number;
  };
  sessionParams: AllSessionOcoParams;
  sessionOrderModes: AllSessionOrderModes;
  orderMode: OcoOrderMode;
  sessionAdxOperators: AllSessionAdxOperators;
  adxOperator: AdxOperator;
  sessionBiasMandates: AllSessionBiasMandates;
  biasMandate: BiasMandate;
  activeSession: TradingSessionKey;
  lastBeStatus: string;
  lastTrailStatus: string;
  lastFlipInfo: string;
  partialTpTakenByPosId: Record<string, boolean>;
  peakProfitUsdByPosId: Record<string, number>;
  reanchorCountCycle: number;
  lastReanchorAt: number;
  lastReanchorReason: string;
  profitRuntime: ActiveProfitRuntimeSnapshot;
  meetingSession: MeetingRoomSessionState | null;
  lastProactiveScoutOcoAt: number;
  lastProactiveScoutDir: 'BUY' | 'SELL' | null;
  lastScoutRelayEvent: ScoutRelayEvent | null;
  lastFlipVetoEvent: FlipVetoEvent | null;
  consecutiveBiasConflictTicks: number;
  lastConflictSignature: string;
  lastConflictAutoAuditAt: number;
  lastLossStreakAutoAuditAt: number;
  recentSlOutcomes: Array<{
    direction: 'BUY' | 'SELL';
    status: 'WIN' | 'BE' | 'LOSS';
    pnlIdr: number;
    capturePct?: number;
    at: number;
  }>;
  lastSlPatternAutoAuditAt: number;
  lastSlPatternSignature: string;
}

const PENDING_ORDER_EXPIRY_MS = 4 * 60 * 1000; // 4 menit batas tunggu eksekusi pending order sebelum dihapus Meja 6
const PENDING_REANALYZE_DELAY_MS = 20 * 1000; // Jeda 20 detik analisa ulang & cari harga terbaru setelah Auto-Del Meja 6
const REANALYZE_TICK_JITTER_MS = 2000; // Toleransi jitter timer loop 8s saat mengakhiri jeda analisa ulang
const RUNNING_MINUS_TIMEOUT_MS = 3 * 60 * 1000; // 3 menit posisi minus -> Auto pasang SL- adaptif ADX(M1) ($3.00–$7.50)

const accountEngineStates = new Map<string, AccountBackendEngineState>();
const accountTickLocks = new Map<string, Promise<void>>();

async function withAccountTickLock<T>(accountId: string, fn: () => Promise<T>): Promise<T> {
  const prevLock = accountTickLocks.get(accountId) || Promise.resolve();
  let releaseLock!: () => void;
  const currentLock = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const chained = prevLock.then(() => currentLock);
  accountTickLocks.set(accountId, chained);

  await prevLock;
  try {
    return await fn();
  } finally {
    releaseLock();
    if (accountTickLocks.get(accountId) === chained) {
      accountTickLocks.delete(accountId);
    }
  }
}

function parseNumberFlexible(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val !== 'string') return null;
  const t = val.trim();
  if (!t) return null;
  const clean = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)
    ? t.replace(/\./g, '').replace(',', '.')
    : t.replace(/,/g, '');
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function computeIdrLotSizeBackend(currentBalanceIdr: number | null, baseBalanceIdr: number) {
  const safeBase =
    Number.isFinite(baseBalanceIdr) && baseBalanceIdr > 0
      ? Math.round(baseBalanceIdr)
      : 150000;
  const scaleStepUnitIdr = safeBase * 3;
  if (!currentBalanceIdr || !Number.isFinite(currentBalanceIdr) || currentBalanceIdr <= 0) {
    return {
      lotSize: 0.01,
      nextTargetBalanceIdr: scaleStepUnitIdr,
      safeBase,
      scaleStepUnitIdr,
      scaleStepLevel: 0,
    };
  }
  const scaleStepLevel = Math.max(0, Math.floor(currentBalanceIdr / scaleStepUnitIdr));
  const rawLot = 0.01 + scaleStepLevel * 0.01;
  const nextTargetBalanceIdr = (scaleStepLevel + 1) * scaleStepUnitIdr;
  return {
    lotSize: Math.max(0.01, Number(rawLot.toFixed(2))),
    nextTargetBalanceIdr,
    safeBase,
    scaleStepUnitIdr,
    scaleStepLevel,
  };
}

async function placeBrokerOrderBackend(
  gatewayUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  order: {
    type: 'BUY' | 'SELL' | 'BUY_STOP' | 'SELL_STOP' | 'BUY_LIMIT' | 'SELL_LIMIT';
    volume: number;
    price?: number;
    sl?: number;
    tp?: number;
    comment?: string;
  }
): Promise<{ ok: boolean; orderId?: string; error?: string; rawResponse?: string; rateLimited?: boolean }> {
  const metaApi = isMetaApiBridge(gatewayUrl);
  const encodedId = encodeURIComponent(accountId);
  const rawType = order.type.toUpperCase();
  const isMarketOrder = rawType === 'BUY' || rawType === 'SELL';
  const side: 'buy' | 'sell' = rawType.includes('SELL') ? 'sell' : 'buy';
  const volumeStr = Number(order.volume || 0.01).toFixed(2);

  let requestPath: string;
  let orderPayload: Record<string, any>;

  if (metaApi) {
    requestPath = `/users/current/accounts/${encodedId}/trade`;
    const actionMap: Record<string, string> = {
      BUY: 'ORDER_TYPE_BUY',
      SELL: 'ORDER_TYPE_SELL',
      BUY_STOP: 'ORDER_TYPE_BUY_STOP',
      SELL_STOP: 'ORDER_TYPE_SELL_STOP',
      BUY_LIMIT: 'ORDER_TYPE_BUY_LIMIT',
      SELL_LIMIT: 'ORDER_TYPE_SELL_LIMIT',
    };
    orderPayload = {
      actionType: actionMap[rawType] || 'ORDER_TYPE_BUY',
      symbol: 'XAUUSD',
      volume: Number(order.volume || 0.01),
    };
    if (order.price && Number(order.price) > 0) orderPayload.openPrice = Number(order.price);
    if (order.sl && Number(order.sl) > 0) orderPayload.stopLoss = Number(order.sl);
    if (order.tp && Number(order.tp) > 0) orderPayload.takeProfit = Number(order.tp);
    if (order.comment) orderPayload.comment = String(order.comment).slice(0, 31);
  } else if (isMarketOrder) {
    requestPath = `/v1/trading/accounts/${encodedId}/positions`;
    orderPayload = { instrument: 'XAUUSD', side, volume: volumeStr };
    if (order.sl && Number(order.sl) > 0) orderPayload.stop_loss_price = Number(order.sl).toFixed(2);
    if (order.tp && Number(order.tp) > 0) orderPayload.take_profit_price = Number(order.tp).toFixed(2);
  } else {
    requestPath = `/v1/trading/accounts/${encodedId}/orders`;
    orderPayload = {
      instrument: 'XAUUSD',
      side,
      type: rawType.includes('LIMIT') ? 'limit' : 'stop',
      volume: volumeStr,
      price: Number(order.price || 0).toFixed(2),
    };
    if (order.sl && Number(order.sl) > 0) orderPayload.stop_loss_price = Number(order.sl).toFixed(2);
    if (order.tp && Number(order.tp) > 0) orderPayload.take_profit_price = Number(order.tp).toFixed(2);
  }

  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, (activeHost) =>
    fetchBrokerJson(activeHost, apiKey, secretKey, 'POST', requestPath, orderPayload, 10000)
  );
  if (!exec.ok) {
    return { ok: false, error: exec.message, rawResponse: exec.rawResponse, rateLimited: exec.rateLimited };
  }
  const r = exec.result;
  if (!r.ok) {
    if (r.status === 429) rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    const errOut = extractBrokerErrorResponse(r);
    return { ok: false, error: errOut.message, rawResponse: errOut.rawResponse, rateLimited: errOut.rateLimited };
  }
  const orderId = r.json?.operation_id || r.json?.order_id || r.json?.position_id || r.json?.orderId || r.json?.id;
  return { ok: true, orderId: orderId ? String(orderId) : undefined };
}

async function cancelBrokerPendingBackend(
  gatewayUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  orderId: string
): Promise<{ ok: boolean; error?: string }> {
  const metaApi = isMetaApiBridge(gatewayUrl);
  const encodedId = encodeURIComponent(accountId);
  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, (activeHost) =>
    metaApi
      ? fetchBrokerJson(
          activeHost,
          apiKey,
          secretKey,
          'POST',
          `/users/current/accounts/${encodedId}/trade`,
          { actionType: 'ORDER_CANCEL', orderId },
          8000
        )
      : fetchBrokerJson(
          activeHost,
          apiKey,
          secretKey,
          'DELETE',
          `/v1/trading/accounts/${encodedId}/orders/${encodeURIComponent(orderId)}`,
          undefined,
          8000
        )
  );
  if (!exec.ok) return { ok: false, error: exec.message };
  if (!exec.result.ok) {
    if (exec.result.status === 429) rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    return { ok: false, error: extractBrokerErrorResponse(exec.result).message };
  }
  return { ok: true };
}

async function modifyBrokerPendingPriceBackend(
  gatewayUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  order: {
    orderId: string;
    price: number;
    sl?: number;
    tp?: number;
  }
): Promise<{ ok: boolean; error?: string; rateLimited?: boolean }> {
  const metaApi = isMetaApiBridge(gatewayUrl);
  const encodedId = encodeURIComponent(accountId);
  const roundedPrice = Number(order.price.toFixed(2));

  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, (activeHost) => {
    if (metaApi) {
      const payload: Record<string, any> = {
        actionType: 'ORDER_MODIFY',
        orderId: order.orderId,
        openPrice: roundedPrice,
      };
      if (order.sl && Number(order.sl) > 0) payload.stopLoss = Number(order.sl.toFixed(2));
      if (order.tp && Number(order.tp) > 0) payload.takeProfit = Number(order.tp.toFixed(2));
      return fetchBrokerJson(
        activeHost,
        apiKey,
        secretKey,
        'POST',
        `/users/current/accounts/${encodedId}/trade`,
        payload,
        8000
      );
    }

    const patchPayload: Record<string, any> = {
      price: roundedPrice.toFixed(2),
    };
    if (order.sl && Number(order.sl) > 0) patchPayload.stop_loss_price = Number(order.sl).toFixed(2);
    if (order.tp && Number(order.tp) > 0) patchPayload.take_profit_price = Number(order.tp).toFixed(2);
    return fetchBrokerJson(
      activeHost,
      apiKey,
      secretKey,
      'PATCH',
      `/v1/trading/accounts/${encodedId}/orders/${encodeURIComponent(order.orderId)}`,
      patchPayload,
      8000
    );
  });

  if (!exec.ok) {
    return { ok: false, error: exec.message, rateLimited: exec.rateLimited };
  }
  if (!exec.result.ok) {
    if (exec.result.status === 429) rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    const errOut = extractBrokerErrorResponse(exec.result);
    return { ok: false, error: errOut.message, rateLimited: errOut.rateLimited };
  }
  return { ok: true };
}

async function updateBrokerPendingPriceWithFallbackBackend(
  gatewayUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  plan: PendingOrderPriceUpdatePlan
): Promise<{
  ok: boolean;
  method?: 'MODIFY' | 'REPLACE';
  newOrderId?: string;
  newPrice: number;
  error?: string;
}> {
  const roundedPrice = Number(plan.newPrice.toFixed(2));
  const modifyRes = await modifyBrokerPendingPriceBackend(gatewayUrl, apiKey, secretKey, accountId, {
    orderId: plan.orderId,
    price: roundedPrice,
    sl: plan.sl,
    tp: plan.tp,
  });

  if (modifyRes.ok) {
    return {
      ok: true,
      method: 'MODIFY',
      newOrderId: plan.orderId,
      newPrice: roundedPrice,
    };
  }

  if (modifyRes.rateLimited || String(modifyRes.error || '').includes('429')) {
    return { ok: false, newPrice: roundedPrice, error: modifyRes.error || 'Rate limited 429' };
  }

  // Fallback otomatis ke cancel + place di harga/jarak baru jika gateway menolak PATCH/ORDER_MODIFY langsung
  const cancelRes = await cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, plan.orderId);
  if (!cancelRes.ok) {
    return {
      ok: false,
      newPrice: roundedPrice,
      error: `Modify (${modifyRes.error || 'rejected'}) & Cancel fallback gagal: ${cancelRes.error || 'unknown error'}`,
    };
  }

  const placeRes = await placeBrokerOrderBackend(gatewayUrl, apiKey, secretKey, accountId, {
    type: plan.orderType,
    volume: plan.volume,
    price: roundedPrice,
    sl: plan.sl && plan.sl > 0 ? plan.sl : undefined,
    tp: plan.tp && plan.tp > 0 ? plan.tp : undefined,
  });
  if (!placeRes.ok) {
    return {
      ok: false,
      newPrice: roundedPrice,
      error: `Replace pending gagal setelah cancel #${plan.orderId}: ${placeRes.error || 'unknown error'}`,
    };
  }

  const prefixMap: Record<PendingOrderPriceUpdatePlan['orderType'], string> = {
    BUY_STOP: 'BS',
    SELL_STOP: 'SS',
    BUY_LIMIT: 'BL',
    SELL_LIMIT: 'SL',
  };
  return {
    ok: true,
    method: 'REPLACE',
    newOrderId: placeRes.orderId || `${prefixMap[plan.orderType]}-${Date.now()}`,
    newPrice: roundedPrice,
  };
}

function describeSingleSessionParamDiffs(prev: SessionOcoParams, next: SessionOcoParams): string[] {
  const diffs: string[] = [];
  if (Number(prev.adxH4) !== Number(next.adxH4)) diffs.push(`adxH4:${prev.adxH4}->${next.adxH4}`);
  if (Number(prev.adxH1) !== Number(next.adxH1)) diffs.push(`adxH1:${prev.adxH1}->${next.adxH1}`);
  if (Number(prev.adxM30) !== Number(next.adxM30)) diffs.push(`adxM30:${prev.adxM30}->${next.adxM30}`);
  if (Number(prev.adxM15) !== Number(next.adxM15)) diffs.push(`adxM15:${prev.adxM15}->${next.adxM15}`);
  if (Number(prev.adxM5) !== Number(next.adxM5)) diffs.push(`adxM5:${prev.adxM5}->${next.adxM5}`);
  if (Number(prev.adxM1) !== Number(next.adxM1)) diffs.push(`adxM1:${prev.adxM1}->${next.adxM1}`);
  if (Number(prev.diffH4) !== Number(next.diffH4)) diffs.push(`diffH4:${prev.diffH4}->${next.diffH4}`);
  if (Number(prev.diffH1) !== Number(next.diffH1)) diffs.push(`diffH1:${prev.diffH1}->${next.diffH1}`);
  if (Number(prev.diffM30) !== Number(next.diffM30)) diffs.push(`diffM30:${prev.diffM30}->${next.diffM30}`);
  if (Number(prev.diffM15) !== Number(next.diffM15)) diffs.push(`diffM15:${prev.diffM15}->${next.diffM15}`);
  if (Number(prev.diffM5) !== Number(next.diffM5)) diffs.push(`diffM5:${prev.diffM5}->${next.diffM5}`);
  if (Number(prev.diffM1) !== Number(next.diffM1)) diffs.push(`diffM1:${prev.diffM1}->${next.diffM1}`);
  if (Number(prev.minScore) !== Number(next.minScore)) diffs.push(`minScore:${prev.minScore}->${next.minScore}`);
  if (Number(prev.atrMult) !== Number(next.atrMult)) diffs.push(`atrMult:${prev.atrMult}->${next.atrMult}`);
  return diffs;
}

function buildActivePendingOrderConfig(params: {
  directiveId: string;
  updatedAt: number;
  session: TradingSessionKey;
  orderMode: OcoOrderMode;
  adxOperator: AdxOperator;
  biasMandate?: BiasMandate;
  effectiveBias?: EffectiveDirectionalBias;
  sessionParams: SessionOcoParams;
  dmsBias: DmsBias;
  ocoDistanceUsd: number;
  buyStopDistanceUsd: number;
  sellStopDistanceUsd: number;
  limitLegDistanceUsd?: number;
  stopLegDistanceUsd?: number;
  anchorBid: number;
  anchorAsk: number;
  origin?: 'TOP_DOWN_OCO' | 'PROACTIVE_SCOUT_OVERRIDE' | 'NEWS_AI_OVERRIDE';
  overrideBias?: EffectiveDirectionalBias | null;
  authorizedBy?: 'AI_INDICATOR' | 'TOP_DOWN_6TF' | 'NEWS_AI';
  entries: ActivePendingOrderConfigEntry[];
}): ActivePendingOrderConfig {
  const orders: Record<string, ActivePendingOrderConfigEntry> = {};
  for (const entry of params.entries) {
    if (entry.orderId) {
      orders[entry.orderId] = entry;
    }
  }
  const resolvedOrigin = params.origin ?? 'TOP_DOWN_OCO';
  return {
    configVersionId: `CFG-${Date.now()}`,
    directiveId: params.directiveId,
    updatedAt: params.updatedAt,
    session: params.session,
    orderMode: params.orderMode,
    adxOperator: params.adxOperator,
    biasMandate: params.biasMandate ?? 'AUTO_6TF',
    effectiveBias: params.effectiveBias ?? (params.dmsBias === 'CHOPPY' ? 'HOLD' : params.dmsBias),
    sessionParams: { ...params.sessionParams },
    dmsBias: params.dmsBias,
    ocoDistanceUsd: params.ocoDistanceUsd,
    buyStopDistanceUsd: params.buyStopDistanceUsd,
    sellStopDistanceUsd: params.sellStopDistanceUsd,
    limitLegDistanceUsd: params.limitLegDistanceUsd ?? params.sellStopDistanceUsd,
    stopLegDistanceUsd: params.stopLegDistanceUsd ?? params.buyStopDistanceUsd,
    anchorBid: params.anchorBid,
    anchorAsk: params.anchorAsk,
    origin: resolvedOrigin,
    overrideBias: params.overrideBias ?? null,
    authorizedBy:
      params.authorizedBy ??
      (resolvedOrigin === 'PROACTIVE_SCOUT_OVERRIDE'
        ? 'AI_INDICATOR'
        : resolvedOrigin === 'NEWS_AI_OVERRIDE'
          ? 'NEWS_AI'
          : 'TOP_DOWN_6TF'),
    orders,
  };
}

function removeOrderFromActivePendingConfig(engineState: AccountBackendEngineState, orderId: string): void {
  if (!engineState.activePendingConfig) return;
  if (engineState.activePendingConfig.orders[orderId]) {
    delete engineState.activePendingConfig.orders[orderId];
  }
  if (Object.keys(engineState.activePendingConfig.orders).length === 0) {
    engineState.activePendingConfig = null;
  }
}

/**
 * Re-link tiket pending live dari Exness terhadap snapshot activePendingConfig (baik dari memori maupun disk pasca restart).
 * Mencegah hilangnya otorisasi AI Indikator (PROACTIVE_SCOUT_OVERRIDE / NEWS_AI_OVERRIDE) ketika broker mengembalikan
 * operation_id / ID fallback sementara saat pemasangan order yang berbeda dari ID tiket MT5 aktual di siklus berikutnya.
 */
function relinkActivePendingConfigToBrokerOrders(
  engineState: AccountBackendEngineState,
  accountId: string,
  pendingOrders: any[],
  now: number = Date.now()
): { relinkedCount: number; restoredFromDisk: boolean } {
  let relinkedCount = 0;
  let restoredFromDisk = false;

  if (pendingOrders.length === 0) {
    if (engineState.activePendingConfig) {
      engineState.activePendingConfig = null;
    }
    persistAccountActivePendingConfig(accountId, null);
    return { relinkedCount: 0, restoredFromDisk: false };
  }

  // 1. Jika activePendingConfig di memori kosong (mis. pasca server restart), pulihkan dari disk jika tersedia
  if (!engineState.activePendingConfig && accountId && persistedPendingConfigsByAccount[accountId]) {
    const diskCfg = persistedPendingConfigsByAccount[accountId];
    const cfgAgeMs = now - Number(diskCfg.updatedAt || 0);
    if (cfgAgeMs <= 30 * 60 * 1000) {
      engineState.activePendingConfig = {
        ...diskCfg,
        sessionParams: { ...diskCfg.sessionParams },
        orders: { ...diskCfg.orders },
      };
      if (diskCfg.overrideBias === 'BULLISH' || diskCfg.overrideBias === 'BEARISH') {
        engineState.pendingOcoBias = diskCfg.overrideBias;
      } else if (diskCfg.effectiveBias === 'BULLISH' || diskCfg.effectiveBias === 'BEARISH') {
        engineState.pendingOcoBias = diskCfg.effectiveBias;
      }
      restoredFromDisk = true;
    }
  }

  const cfg = engineState.activePendingConfig;
  if (!cfg) {
    return { relinkedCount: 0, restoredFromDisk: false };
  }

  const liveIdSet = new Set(pendingOrders.map((po) => String(po.id || '')).filter(Boolean));
  const unmatchedLive = pendingOrders.filter((po) => po.id && !cfg.orders[String(po.id)]);
  const unmatchedStoredIds = Object.keys(cfg.orders).filter((storedId) => !liveIdSet.has(storedId));

  // 2. Cocokkan order live yang ID-nya berbeda berdasarkan orderType + kedekatan harga
  if (unmatchedLive.length > 0 && unmatchedStoredIds.length > 0) {
    const usedStoredIds = new Set<string>();
    for (const po of unmatchedLive) {
      const liveId = String(po.id);
      const liveType = String(po.orderType || '').toUpperCase();
      const livePrice = Number(po.price || 0);

      let bestStoredId = '';
      let bestPriceDelta = Number.POSITIVE_INFINITY;
      for (const storedId of unmatchedStoredIds) {
        if (usedStoredIds.has(storedId)) continue;
        const entry = cfg.orders[storedId];
        if (!entry) continue;
        if (String(entry.orderType || '').toUpperCase() !== liveType) continue;
        const delta = Math.abs(livePrice - Number(entry.price || 0));
        if (delta < bestPriceDelta) {
          bestPriceDelta = delta;
          bestStoredId = storedId;
        }
      }

      if (bestStoredId) {
        const oldEntry = cfg.orders[bestStoredId];
        usedStoredIds.add(bestStoredId);
        delete cfg.orders[bestStoredId];
        cfg.orders[liveId] = {
          ...oldEntry,
          orderId: liveId,
          price: Number.isFinite(livePrice) && livePrice > 0 ? Number(livePrice.toFixed(2)) : oldEntry.price,
          volume: Math.max(0.01, Number(po.volume) || oldEntry.volume || 0.01),
        };
        const preservedTs =
          engineState.pendingOrderTimestamps[bestStoredId] ||
          oldEntry.placedAt ||
          engineState.lastOcoPlacedAt ||
          now;
        delete engineState.pendingOrderTimestamps[bestStoredId];
        engineState.pendingOrderTimestamps[liveId] = preservedTs;
        relinkedCount += 1;
      }
    }
  }

  // 3. Hapus entry lama yang benar-benar sudah tidak ada di broker
  for (const cfgId of Object.keys(cfg.orders)) {
    if (!liveIdSet.has(cfgId)) {
      delete cfg.orders[cfgId];
    }
  }

  // 4. Safeguard: bila ini order Override terotorisasi AI Indikator dan semua pending live masih searah overrideBias,
  // pastikan entry order yang tersisa tetap terikat ke cfg.orders agar otorisasi AI Indikator tidak pernah terhapus!
  const isOverrideCfg =
    (cfg.origin === 'PROACTIVE_SCOUT_OVERRIDE' || cfg.origin === 'NEWS_AI_OVERRIDE') &&
    (cfg.overrideBias === 'BULLISH' || cfg.overrideBias === 'BEARISH');
  if (isOverrideCfg) {
    const expectedPrefix = cfg.overrideBias === 'BULLISH' ? 'BUY' : 'SELL';
    const allLiveMatchOverrideDir = pendingOrders.every((po) =>
      String(po.orderType || '').toUpperCase().startsWith(expectedPrefix)
    );
    if (allLiveMatchOverrideDir) {
      for (const po of pendingOrders) {
        const liveId = String(po.id || '');
        if (!liveId || cfg.orders[liveId]) continue;
        const liveType = String(po.orderType || '').toUpperCase() as ActivePendingOrderConfigEntry['orderType'];
        const isLimit = liveType.includes('LIMIT');
        const placedTs = engineState.pendingOrderTimestamps[liveId] || engineState.lastOcoPlacedAt || cfg.updatedAt || now;
        engineState.pendingOrderTimestamps[liveId] = placedTs;
        cfg.orders[liveId] = {
          orderId: liveId,
          orderType: liveType,
          price: Number(Number(po.price || 0).toFixed(2)),
          distanceUsd: isLimit
            ? cfg.limitLegDistanceUsd ?? cfg.sellStopDistanceUsd
            : cfg.stopLegDistanceUsd ?? cfg.buyStopDistanceUsd,
          volume: Math.max(0.01, Number(po.volume) || 0.01),
          sl: Number(po.sl) > 0 ? Number(po.sl) : undefined,
          tp: Number(po.tp) > 0 ? Number(po.tp) : undefined,
          source: 'OCO',
          placedAt: placedTs,
        };
        relinkedCount += 1;
      }
    }
  }

  if (Object.keys(cfg.orders).length === 0) {
    engineState.activePendingConfig = null;
    persistAccountActivePendingConfig(accountId, null);
  } else if (relinkedCount > 0 || restoredFromDisk) {
    persistAccountActivePendingConfig(accountId, cfg);
  }

  return { relinkedCount, restoredFromDisk };
}

/**
 * Fungsi validasi state terpadu: membandingkan parameter/directive AI Auditor terbaru
 * dengan konfigurasi OCO/Flip & pending order aktif saat ini (harga, jarak, bias, operator ADX >=/<=, dan 6 parameter sesi).
 */
function validateAuditorAgainstActivePendingConfig(params: {
  engineState: AccountBackendEngineState;
  pendingOrders: any[];
  indicators: Omit<StopOcoSignalSnapshot, 'expiresAt'>;
  liveBid: number;
  liveAsk: number;
  minStopLevel?: number;
  now?: number;
}): AuditorPendingValidationResult {
  const now = params.now ?? Date.now();
  const minStopLevel = params.minStopLevel ?? 0.24;
  const resolved = resolveActiveAuditorRules(now);
  const targetSession = resolved.activeSession;
  const targetParams = resolved.activeSessionParams;
  const targetOrderMode = resolved.activeOrderMode;
  const targetAdxOperator = resolved.activeAdxOperator;
  const targetBiasMandate = resolved.activeBiasMandate;
  const cfg = params.engineState.activePendingConfig;
  const activeNewsSteering = resolveActiveNewsOcoSteering(now);
  const isScoutOverridePending = Boolean(
    params.pendingOrders.length > 0 &&
      cfg?.origin === 'PROACTIVE_SCOUT_OVERRIDE' &&
      (cfg.overrideBias === 'BULLISH' || cfg.overrideBias === 'BEARISH')
  );
  const isNewsOverridePending = Boolean(
    !isScoutOverridePending &&
      params.pendingOrders.length > 0 &&
      cfg?.origin === 'NEWS_AI_OVERRIDE' &&
      (cfg.overrideBias === 'BULLISH' || cfg.overrideBias === 'BEARISH')
  );
  const isOverridePendingLocked = isScoutOverridePending || isNewsOverridePending;
  const targetEffectiveBias: EffectiveDirectionalBias = isOverridePendingLocked
    ? (cfg!.overrideBias as EffectiveDirectionalBias)
    : params.indicators.effectiveBias;
  const effectiveCooldown = Math.max(params.engineState.auditorCooldownUntil, resolved.auditorCooldownUntil);
  const isOverrideSidePausedByAiIndicator =
    isOverridePendingLocked &&
    ((targetEffectiveBias === 'BULLISH' &&
      resolved.teamDeskParams.meja2Buy.cautionMode === 'PAUSE_SIDE') ||
      (targetEffectiveBias === 'BEARISH' &&
        resolved.teamDeskParams.meja3Sell.cautionMode === 'PAUSE_SIDE'));
  const isOverrideAuthorizedActive =
    isOverridePendingLocked &&
    effectiveCooldown <= now &&
    !isOverrideSidePausedByAiIndicator;
  let targetLimitLegDistanceUsd = params.indicators.limitLegDistanceUsd;
  let targetStopLegDistanceUsd = params.indicators.stopLegDistanceUsd;
  if (
    (isScoutOverridePending || isNewsOverridePending) &&
    targetEffectiveBias !== params.indicators.effectiveBias
  ) {
    const overridePrecision = computeStructuralPrecisionSnapshot({
      effectiveBias: targetEffectiveBias,
      momentumPhase: params.indicators.topDown.momentumPhase,
      baseLimitDistUsd: params.indicators.ocoDistanceUsd,
      baseStopDistUsd: params.indicators.ocoDistanceUsd,
      meja1Cfg: resolved.teamDeskParams.meja1Oco,
      marketStructure: params.indicators.marketStructure,
      spotPrice: (params.liveBid + params.liveAsk) / 2,
    });
    targetLimitLegDistanceUsd = overridePrecision.recommendedLimitDistUsd;
    targetStopLegDistanceUsd = overridePrecision.recommendedStopDistUsd;
  }
  const targetDirectiveId = resolved.activeDirective?.id || '';
  const targetUpdatedAt = resolved.authoritativeUpdatedAt;

  const reasons: string[] = [];

  // 1. Cek keselarasan konfigurasi FLIP & engine state terhadap AI Auditor terbaru (termasuk Order Mode, Operator ADX, & Mandat Bias AI)
  const engineParamsAligned =
    areSessionOcoParamsEqual(params.engineState.sessionParams, resolved.sessionParams) &&
    areSessionOrderModesEqual(params.engineState.sessionOrderModes, resolved.sessionOrderModes) &&
    params.engineState.orderMode === targetOrderMode &&
    areSessionAdxOperatorsEqual(params.engineState.sessionAdxOperators, resolved.sessionAdxOperators) &&
    params.engineState.adxOperator === targetAdxOperator &&
    areSessionBiasMandatesEqual(params.engineState.sessionBiasMandates, resolved.sessionBiasMandates) &&
    params.engineState.biasMandate === targetBiasMandate &&
    Number(params.engineState.learning.currentAdxThreshold) === Number(targetParams.adxH4);
  const directiveAligned = !targetDirectiveId || params.engineState.lastAppliedDirectiveId === targetDirectiveId;
  const flipRulesAligned = engineParamsAligned && directiveAligned;

  if (!areSessionOcoParamsEqual(params.engineState.sessionParams, resolved.sessionParams) ||
      Number(params.engineState.learning.currentAdxThreshold) !== Number(targetParams.adxH4)) {
    reasons.push(
      `Parameter OCO/Flip engine (${params.engineState.sessionParams[targetSession]?.adxH4 ?? '?'}/${params.engineState.sessionParams[targetSession]?.atrMult ?? '?'}x) tertinggal dari AI Auditor (${targetParams.adxH4}/${targetParams.atrMult}x)`
    );
  }
  if (params.engineState.orderMode !== targetOrderMode ||
      !areSessionOrderModesEqual(params.engineState.sessionOrderModes, resolved.sessionOrderModes)) {
    reasons.push(
      `Mode Order engine (${params.engineState.orderMode}) berbeda dari arahan AI Auditor (${targetOrderMode} untuk sesi ${targetSession})`
    );
  }
  if (params.engineState.adxOperator !== targetAdxOperator ||
      !areSessionAdxOperatorsEqual(params.engineState.sessionAdxOperators, resolved.sessionAdxOperators)) {
    reasons.push(
      `Operator ADX engine (${formatAdxOp(params.engineState.adxOperator)}) berbeda dari arahan AI Auditor (${formatAdxOp(targetAdxOperator)} untuk sesi ${targetSession})`
    );
  }
  if (params.engineState.biasMandate !== targetBiasMandate ||
      !areSessionBiasMandatesEqual(params.engineState.sessionBiasMandates, resolved.sessionBiasMandates)) {
    reasons.push(
      `Mandat Bias AI engine (${params.engineState.biasMandate}) berbeda dari AI Auditor (${targetBiasMandate} untuk sesi ${targetSession})`
    );
  }
  if (!directiveAligned) {
    reasons.push(
      `Directive AI Auditor terbaru (${targetDirectiveId}) belum tersinkron ke state aktif (${params.engineState.lastAppliedDirectiveId || 'none'})`
    );
  }
  if (params.engineState.pendingRulesUpdateRefresh) {
    reasons.push('Flag pendingRulesUpdateRefresh aktif pasca pembaruan AI Auditor');
  }

  // 2. Cek keselarasan tipe order directional bracket (BULLISH -> BUY_LIMIT + BUY_STOP, BEARISH -> SELL_LIMIT + SELL_STOP)
  const expectedTypes =
    targetEffectiveBias === 'BULLISH'
      ? ['BUY_LIMIT', 'BUY_STOP']
      : targetEffectiveBias === 'BEARISH'
        ? ['SELL_LIMIT', 'SELL_STOP']
        : [];
  const hasOrderTypeMismatch =
    params.pendingOrders.length > 0 &&
    (expectedTypes.length === 0 ||
      params.pendingOrders.some((po) => !expectedTypes.includes(String(po.orderType || '').toUpperCase())));

  let pendingConfigDrift = false;
  if (params.pendingOrders.length > 0) {
    if (hasOrderTypeMismatch) {
      pendingConfigDrift = true;
      reasons.push(
        `Tipe pending order aktif (${params.pendingOrders.map((p) => p.orderType).join(', ')}) berbeda dengan bracket bias ${targetEffectiveBias} (${expectedTypes.join(' & ') || 'HOLD'})`
      );
    }
    if (!cfg) {
      pendingConfigDrift = true;
      reasons.push('Pending order aktif belum memiliki snapshot konfigurasi AI Auditor');
    } else {
      if (targetDirectiveId && cfg.directiveId !== targetDirectiveId) {
        pendingConfigDrift = true;
        reasons.push(`Pending directiveId (${cfg.directiveId || 'none'}) != (${targetDirectiveId})`);
      }
      if (targetUpdatedAt > 0 && cfg.updatedAt < targetUpdatedAt) {
        pendingConfigDrift = true;
        reasons.push('Timestamp konfigurasi pending order lebih lama dari pembaruan AI Auditor');
      }
      if (cfg.session !== targetSession) {
        pendingConfigDrift = true;
        reasons.push(`Transisi sesi WITA pada pending order (${cfg.session} -> ${targetSession})`);
      }
      if (cfg.orderMode && cfg.orderMode !== targetOrderMode) {
        pendingConfigDrift = true;
        reasons.push(`Perubahan mode order (${cfg.orderMode} -> ${targetOrderMode})`);
      }
      if (cfg.adxOperator && cfg.adxOperator !== targetAdxOperator) {
        pendingConfigDrift = true;
        reasons.push(`Perubahan operator ADX (${formatAdxOp(cfg.adxOperator)} -> ${formatAdxOp(targetAdxOperator)})`);
      }
      if (!isOverrideAuthorizedActive && cfg.biasMandate && cfg.biasMandate !== targetBiasMandate) {
        pendingConfigDrift = true;
        reasons.push(`Perubahan mandat bias AI (${cfg.biasMandate} -> ${targetBiasMandate})`);
      }
      if (!isOverrideAuthorizedActive && cfg.effectiveBias && cfg.effectiveBias !== targetEffectiveBias) {
        pendingConfigDrift = true;
        reasons.push(`Perubahan bias efektif (${cfg.effectiveBias} -> ${targetEffectiveBias})`);
      }
      const paramDiffs = describeSingleSessionParamDiffs(cfg.sessionParams, targetParams);
      if (paramDiffs.length > 0) {
        pendingConfigDrift = true;
        reasons.push(`Perubahan aturan sesi ${targetSession}: ${paramDiffs.join(', ')}`);
      }
      if (!isScoutOverridePending && !isNewsOverridePending && cfg.dmsBias !== params.indicators.dmsBias) {
        pendingConfigDrift = true;
        reasons.push(`Perubahan bias DMS (${cfg.dmsBias} -> ${params.indicators.dmsBias})`);
      }
      const prevLimitDist = cfg.limitLegDistanceUsd ?? cfg.sellStopDistanceUsd;
      const prevStopDist = cfg.stopLegDistanceUsd ?? cfg.buyStopDistanceUsd;
      if (
        Math.abs(prevLimitDist - targetLimitLegDistanceUsd) >= 0.05 ||
        Math.abs(prevStopDist - targetStopLegDistanceUsd) >= 0.05
      ) {
        pendingConfigDrift = true;
        reasons.push(
          `Perubahan jarak leg OCO (LIM $${prevLimitDist.toFixed(2)}/STP $${prevStopDist.toFixed(2)} -> LIM $${targetLimitLegDistanceUsd.toFixed(2)}/STP $${targetStopLegDistanceUsd.toFixed(2)})`
        );
      }
    }
  }

  const updates: PendingOrderPriceUpdatePlan[] = [];
  const hasAnyConfigOrAuditDrift =
    pendingConfigDrift ||
    !flipRulesAligned ||
    params.engineState.pendingRulesUpdateRefresh;

  const meja1Cfg = resolved.teamDeskParams.meja1Oco;
  const canStructuralReanchor =
    meja1Cfg.swingSnapEnabled &&
    (Boolean(params.indicators.entryAllowed) || isOverridePendingLocked) &&
    effectiveCooldown <= now &&
    params.engineState.reanchorCountCycle < 3 &&
    now - params.engineState.lastReanchorAt >= 30_000;
  let triggeredStructuralReanchor = false;

  if (params.pendingOrders.length > 0 && !hasOrderTypeMismatch) {
    for (const po of params.pendingOrders) {
      const orderType = po.orderType as 'BUY_STOP' | 'SELL_STOP' | 'BUY_LIMIT' | 'SELL_LIMIT';
      const isLimitOrder = orderType === 'BUY_LIMIT' || orderType === 'SELL_LIMIT';
      const legMult = isLimitOrder ? meja1Cfg.limitLegMult : meja1Cfg.stopLegMult;
      const newsLegMult = activeNewsSteering.isSteeringDistance
        ? (isLimitOrder ? activeNewsSteering.limitDistanceMult : activeNewsSteering.stopDistanceMult)
        : 1;
      const targetDist = Math.min(
        18,
        Number(
          ((isLimitOrder ? targetLimitLegDistanceUsd : targetStopLegDistanceUsd) * legMult * newsLegMult).toFixed(2)
        )
      );
      const safeTargetDist = Number(Math.max(minStopLevel, targetDist).toFixed(2));

      let expectedPrice: number;
      let liveMeasuredDist: number;
      if (orderType === 'BUY_STOP') {
        expectedPrice = Number((params.liveAsk + safeTargetDist).toFixed(2));
        liveMeasuredDist = Number((po.price - params.liveAsk).toFixed(2));
      } else if (orderType === 'SELL_STOP') {
        expectedPrice = Number((params.liveBid - safeTargetDist).toFixed(2));
        liveMeasuredDist = Number((params.liveBid - po.price).toFixed(2));
      } else if (orderType === 'BUY_LIMIT') {
        expectedPrice = Number((params.liveBid - safeTargetDist).toFixed(2));
        liveMeasuredDist = Number((params.liveBid - po.price).toFixed(2));
      } else {
        expectedPrice = Number((params.liveAsk + safeTargetDist).toFixed(2));
        liveMeasuredDist = Number((po.price - params.liveAsk).toFixed(2));
      }

      const trackedEntry = cfg?.orders?.[po.id];
      const oldDist = trackedEntry ? trackedEntry.distanceUsd : liveMeasuredDist;
      const distDrifted = Math.abs(oldDist - safeTargetDist) >= 0.05;
      const absPriceDelta = Math.abs(Number(po.price) - expectedPrice);
      const priceDriftedFromTarget = absPriceDelta >= 0.05;
      const structuralReanchorNeeded =
        canStructuralReanchor && absPriceDelta >= meja1Cfg.reanchorThresholdUsd;
      const violatedStopBuffer =
        (orderType === 'BUY_STOP' && po.price < params.liveAsk + minStopLevel - 0.02) ||
        (orderType === 'SELL_STOP' && po.price > params.liveBid - minStopLevel + 0.02) ||
        (orderType === 'BUY_LIMIT' && po.price > params.liveBid - minStopLevel + 0.02) ||
        (orderType === 'SELL_LIMIT' && po.price < params.liveAsk + minStopLevel - 0.02);

      if (structuralReanchorNeeded) {
        triggeredStructuralReanchor = true;
      }

      if (
        (hasAnyConfigOrAuditDrift && (distDrifted || priceDriftedFromTarget)) ||
        (!trackedEntry && priceDriftedFromTarget) ||
        structuralReanchorNeeded ||
        violatedStopBuffer
      ) {
        updates.push({
          orderId: po.id,
          orderType,
          oldPrice: Number(Number(po.price).toFixed(2)),
          newPrice: expectedPrice,
          oldDistanceUsd: Number(oldDist.toFixed(2)),
          newDistanceUsd: safeTargetDist,
          volume: Math.max(0.01, Number(po.volume) || trackedEntry?.volume || 0.01),
          sl: Number(po.sl) > 0 ? Number(po.sl) : trackedEntry?.sl,
          tp: Number(po.tp) > 0 ? Number(po.tp) : trackedEntry?.tp,
          source: trackedEntry?.source || 'OCO',
        });
      }
    }
  }

  if (triggeredStructuralReanchor) {
    reasons.push(
      `[STRUCTURAL RE-ANCHOR] Pergeseran swing M1-M15 >= $${meja1Cfg.reanchorThresholdUsd.toFixed(2)} (${params.indicators.precision.limitAnchorSource}/${params.indicators.precision.stopAnchorSource})`
    );
  }

  if (isOverridePendingLocked && (effectiveCooldown > now || isOverrideSidePausedByAiIndicator)) {
    reasons.push(
      effectiveCooldown > now
        ? 'AI Indikator (Meja 7) memasuki mode COOLDOWN — batalkan pending terotorisasi'
        : `AI Indikator (Meja 7) membatalkan otorisasi melalui PAUSE_SIDE pada sisi ${targetEffectiveBias}`
    );
  }

  const hasDiscrepancy = reasons.length > 0 || updates.length > 0;
  const marketAllowed =
    (Boolean(params.indicators.entryAllowed) || isOverrideAuthorizedActive) &&
    effectiveCooldown <= now &&
    !isOverrideSidePausedByAiIndicator;

  let recommendedAction: AuditorPendingValidationResult['recommendedAction'] = 'NONE';
  if (hasDiscrepancy) {
    if (isOverridePendingLocked && (effectiveCooldown > now || isOverrideSidePausedByAiIndicator)) {
      // Hanya AI Indikator (COOLDOWN atau PAUSE_SIDE pada sisi target) yang berwenang membatalkan pending hasil validasi FLIP/News AI.
      recommendedAction = params.pendingOrders.length > 0 ? 'CANCEL_DISALLOWED' : 'SYNC_CONFIG_ONLY';
    } else if (isOverrideAuthorizedActive) {
      // Order terotorisasi Meja 7 (AI Indikator) dari Meja 4 FLIP / News AI TIDAK PERNAH dibatalkan oleh ADX Top-Down,
      // konflik Mandat sesi lama, atau skor AI Sesi 20/100; hanya diperbarui harga/jaraknya bila diperlukan.
      recommendedAction =
        params.pendingOrders.length > 0 && updates.length > 0
          ? 'UPDATE_PRICE_DISTANCE'
          : 'SYNC_CONFIG_ONLY';
    } else if (
      params.pendingOrders.length > 0 &&
      !marketAllowed &&
      (hasAnyConfigOrAuditDrift || effectiveCooldown > now)
    ) {
      recommendedAction = 'CANCEL_DISALLOWED';
    } else if (params.pendingOrders.length > 0 && hasOrderTypeMismatch) {
      recommendedAction = 'SWITCH_ORDER_TYPE';
    } else if (params.pendingOrders.length > 0 && updates.length > 0) {
      recommendedAction = 'UPDATE_PRICE_DISTANCE';
    } else {
      recommendedAction = 'SYNC_CONFIG_ONLY';
    }
  }

  return {
    hasDiscrepancy,
    reasons,
    recommendedAction,
    targetSession,
    targetOrderMode,
    targetAdxOperator,
    targetBiasMandate,
    targetEffectiveBias,
    targetParams,
    targetDirectiveId,
    targetUpdatedAt,
    targetDmsBias: params.indicators.dmsBias,
    targetOcoDistanceUsd: params.indicators.ocoDistanceUsd,
    targetBuyDistanceUsd: params.indicators.buyStopDistanceUsd,
    targetSellDistanceUsd: params.indicators.sellStopDistanceUsd,
    targetLimitLegDistanceUsd,
    targetStopLegDistanceUsd,
    flipRulesAligned,
    updates,
  };
}

async function reconcilePendingOrdersWithAuditorValidator(params: {
  engineState: AccountBackendEngineState;
  gatewayUrl: string;
  apiKey: string;
  secretKey: string;
  accountId: string;
  pendingOrders: any[];
  indicators: Omit<StopOcoSignalSnapshot, 'expiresAt'>;
  liveBid: number;
  liveAsk: number;
  minStopLevel?: number;
  now?: number;
}): Promise<PendingReconcileResult> {
  const now = params.now ?? Date.now();
  const validation = validateAuditorAgainstActivePendingConfig({
    engineState: params.engineState,
    pendingOrders: params.pendingOrders,
    indicators: params.indicators,
    liveBid: params.liveBid,
    liveAsk: params.liveAsk,
    minStopLevel: params.minStopLevel,
    now,
  });
  params.engineState.lastValidationResult = validation;

  const updatedOrders: PendingReconcileResult['updatedOrders'] = [];
  const cancelledOrderIds: string[] = [];
  const errors: string[] = [];
  const logs: BackendEngineLogItem[] = [];
  const resolved = resolveActiveAuditorRules(now);

  if (!validation.hasDiscrepancy) {
    return {
      validation,
      reconciled: false,
      updatedOrders,
      cancelledOrderIds,
      errors,
      logs,
    };
  }

  const syncEngineRulesSnapshot = () => {
    params.engineState.sessionParams = resolved.sessionParams;
    params.engineState.sessionOrderModes = resolved.sessionOrderModes;
    params.engineState.orderMode = validation.targetOrderMode;
    params.engineState.sessionAdxOperators = resolved.sessionAdxOperators;
    params.engineState.adxOperator = validation.targetAdxOperator;
    params.engineState.sessionBiasMandates = resolved.sessionBiasMandates;
    params.engineState.biasMandate = validation.targetBiasMandate;
    params.engineState.activeSession = validation.targetSession;
    params.engineState.learning.currentAdxThreshold = validation.targetParams.adxH4;
    if (validation.targetDirectiveId) {
      params.engineState.lastAppliedDirectiveId = validation.targetDirectiveId;
    }
    params.engineState.auditorCooldownUntil = resolved.auditorCooldownUntil;
  };

  if (validation.recommendedAction === 'CANCEL_DISALLOWED') {
    const prevCfgBeforeCancel = params.engineState.activePendingConfig;
    const wasAiAuthorizedOverride =
      prevCfgBeforeCancel?.origin === 'PROACTIVE_SCOUT_OVERRIDE' ||
      prevCfgBeforeCancel?.origin === 'NEWS_AI_OVERRIDE';
    const cancelTargets = [...params.pendingOrders];
    const cancelResults = await Promise.all(
      cancelTargets.map((po) =>
        cancelBrokerPendingBackend(
          params.gatewayUrl,
          params.apiKey,
          params.secretKey,
          params.accountId,
          po.id
        )
      )
    );
    const cancelledSet = new Set<string>();
    cancelResults.forEach((cr, idx) => {
      const po = cancelTargets[idx];
      if (cr.ok) {
        cancelledSet.add(po.id);
        cancelledOrderIds.push(po.id);
        delete params.engineState.pendingOrderTimestamps[po.id];
        removeOrderFromActivePendingConfig(params.engineState, po.id);
      } else {
        errors.push(cr.error || `Gagal batalkan pending #${po.id}`);
      }
    });

    if (cancelledSet.size > 0) {
      for (let i = params.pendingOrders.length - 1; i >= 0; i--) {
        if (cancelledSet.has(params.pendingOrders[i].id)) {
          params.pendingOrders.splice(i, 1);
        }
      }
    }
    if (params.pendingOrders.length === 0) {
      params.engineState.lastOcoPlacedAt = 0;
      params.engineState.pendingOcoBias = undefined;
      params.engineState.activePendingConfig = null;
      params.engineState.pendingRulesUpdateRefresh = false;
      persistAccountActivePendingConfig(params.accountId, null);
      syncEngineRulesSnapshot();
    }

    logs.push({
      division: wasAiAuthorizedOverride ? '[7. AI INDICATOR]' : '[1. OCO SETUP]',
      message: wasAiAuthorizedOverride
        ? `[AI INDICATOR BATALKAN ORDER] ${cancelledSet.size} pending terotorisasi dibatalkan resmi oleh Meja 7 (${validation.reasons.join(' | ')}).`
        : `[STATE VALIDATOR] Diskrepansi aturan AI Auditor terdeteksi (${validation.reasons.join(' | ')}) -> ${cancelledSet.size} pending dibatalkan otomatis karena syarat ${validation.targetSession} tidak terpenuhi (${params.indicators.antiFakeoutReason}).`,
      type: 'warning',
    });

    return {
      validation,
      reconciled: cancelledSet.size > 0,
      updatedOrders,
      cancelledOrderIds,
      errors,
      logs,
    };
  }

  if (validation.recommendedAction === 'SWITCH_ORDER_TYPE') {
    const cancelTargets = [...params.pendingOrders];
    const cancelResults = await Promise.all(
      cancelTargets.map((po) =>
        cancelBrokerPendingBackend(
          params.gatewayUrl,
          params.apiKey,
          params.secretKey,
          params.accountId,
          po.id
        )
      )
    );
    const cancelledSet = new Set<string>();
    const cancelledNames: string[] = [];
    cancelResults.forEach((cr, idx) => {
      const po = cancelTargets[idx];
      if (cr.ok) {
        cancelledSet.add(po.id);
        cancelledOrderIds.push(po.id);
        cancelledNames.push(`${po.orderType} #${po.id}`);
        delete params.engineState.pendingOrderTimestamps[po.id];
        removeOrderFromActivePendingConfig(params.engineState, po.id);
      } else {
        errors.push(cr.error || `Gagal batalkan pending #${po.id} saat switch mode ${validation.targetOrderMode}`);
      }
    });

    if (cancelledSet.size > 0) {
      for (let i = params.pendingOrders.length - 1; i >= 0; i--) {
        if (cancelledSet.has(params.pendingOrders[i].id)) {
          params.pendingOrders.splice(i, 1);
        }
      }
    }
    if (params.pendingOrders.length === 0) {
      params.engineState.lastOcoPlacedAt = 0;
      params.engineState.pendingOcoBias = undefined;
      params.engineState.activePendingConfig = null;
      params.engineState.pendingRulesUpdateRefresh = false;
      persistAccountActivePendingConfig(params.accountId, null);
      syncEngineRulesSnapshot();
    }

    logs.push({
      division: '[1. OCO SETUP]',
      message: `[STATE VALIDATOR -> SWITCH ORDER MODE] Pending lama (${cancelledNames.join(', ') || 'none'}) dibatalkan karena AI Auditor mengalihkan sesi ${validation.targetSession} ke OCO ${validation.targetOrderMode} -> langsung siap pasang order ${validation.targetOrderMode} baru.`,
      type: 'cyber',
    });

    return {
      validation,
      reconciled: cancelledSet.size > 0,
      updatedOrders,
      cancelledOrderIds,
      errors,
      logs,
    };
  }

  if (validation.recommendedAction === 'UPDATE_PRICE_DISTANCE') {
    const updateResults = await Promise.all(
      validation.updates.map((plan) =>
        updateBrokerPendingPriceWithFallbackBackend(
          params.gatewayUrl,
          params.apiKey,
          params.secretKey,
          params.accountId,
          plan
        )
      )
    );

    const updatedSummaryParts: string[] = [];
    let allSucceeded = true;

    updateResults.forEach((resUpdate, idx) => {
      const plan = validation.updates[idx];
      if (!resUpdate.ok || !resUpdate.method) {
        allSucceeded = false;
        errors.push(resUpdate.error || `Gagal update pending #${plan.orderId}`);
        return;
      }

      const finalOrderId = resUpdate.newOrderId || plan.orderId;
      const oldTs = params.engineState.pendingOrderTimestamps[plan.orderId] || now;
      if (finalOrderId !== plan.orderId) {
        delete params.engineState.pendingOrderTimestamps[plan.orderId];
        cancelledOrderIds.push(plan.orderId);
      }
      params.engineState.pendingOrderTimestamps[finalOrderId] = oldTs;

      const idxInPending = params.pendingOrders.findIndex((po) => po.id === plan.orderId);
      if (idxInPending >= 0) {
        params.pendingOrders[idxInPending] = {
          ...params.pendingOrders[idxInPending],
          id: finalOrderId,
          price: resUpdate.newPrice,
          createdAt: new Date(oldTs).toISOString(),
        };
      }

      updatedOrders.push({
        oldOrderId: plan.orderId,
        newOrderId: finalOrderId,
        orderType: plan.orderType,
        oldPrice: plan.oldPrice,
        newPrice: resUpdate.newPrice,
        oldDistanceUsd: plan.oldDistanceUsd,
        newDistanceUsd: plan.newDistanceUsd,
        method: resUpdate.method,
      });

      updatedSummaryParts.push(
        `${plan.orderType} $${plan.oldPrice.toFixed(2)} (±$${plan.oldDistanceUsd.toFixed(2)}) -> $${resUpdate.newPrice.toFixed(2)} (±$${plan.newDistanceUsd.toFixed(2)}) [${resUpdate.method}]`
      );
    });

    syncEngineRulesSnapshot();
    params.engineState.pendingOcoBias =
      validation.targetEffectiveBias === 'BULLISH' || validation.targetEffectiveBias === 'BEARISH'
        ? validation.targetEffectiveBias
        : validation.targetDmsBias;
    if (allSucceeded) {
      params.engineState.pendingRulesUpdateRefresh = false;
    }

    const updatedConfigEntries: ActivePendingOrderConfigEntry[] = params.pendingOrders.map((po) => {
      const isLimit = String(po.orderType || '').includes('LIMIT');
      const existingEntry = params.engineState.activePendingConfig?.orders?.[po.id];
      const matchedUpd = updatedOrders.find((u) => u.newOrderId === po.id);
      return {
        orderId: po.id,
        orderType: po.orderType,
        price: Number(Number(po.price).toFixed(2)),
        distanceUsd: matchedUpd
          ? matchedUpd.newDistanceUsd
          : isLimit
            ? validation.targetLimitLegDistanceUsd
            : validation.targetStopLegDistanceUsd,
        volume: Math.max(0.01, Number(po.volume) || 0.01),
        sl: Number(po.sl) > 0 ? Number(po.sl) : undefined,
        tp: Number(po.tp) > 0 ? Number(po.tp) : undefined,
        source: existingEntry?.source || 'OCO',
        placedAt: params.engineState.pendingOrderTimestamps[po.id] || now,
      };
    });

    const prevPendingCfgForUpdate = params.engineState.activePendingConfig;
    const preservedOriginUpdate =
      prevPendingCfgForUpdate?.origin === 'PROACTIVE_SCOUT_OVERRIDE' ||
      prevPendingCfgForUpdate?.origin === 'NEWS_AI_OVERRIDE'
        ? prevPendingCfgForUpdate.origin
        : 'TOP_DOWN_OCO';
    params.engineState.activePendingConfig =
      updatedConfigEntries.length > 0
        ? buildActivePendingOrderConfig({
            directiveId: validation.targetDirectiveId,
            updatedAt: validation.targetUpdatedAt || now,
            session: validation.targetSession,
            orderMode: validation.targetOrderMode,
            adxOperator: validation.targetAdxOperator,
            biasMandate: validation.targetBiasMandate,
            effectiveBias: validation.targetEffectiveBias,
            sessionParams: validation.targetParams,
            dmsBias: validation.targetDmsBias,
            ocoDistanceUsd: validation.targetOcoDistanceUsd,
            buyStopDistanceUsd: validation.targetBuyDistanceUsd,
            sellStopDistanceUsd: validation.targetSellDistanceUsd,
            limitLegDistanceUsd: validation.targetLimitLegDistanceUsd,
            stopLegDistanceUsd: validation.targetStopLegDistanceUsd,
            anchorBid: params.liveBid,
            anchorAsk: params.liveAsk,
            origin: preservedOriginUpdate,
            overrideBias:
              preservedOriginUpdate !== 'TOP_DOWN_OCO'
                ? prevPendingCfgForUpdate?.overrideBias ?? null
                : null,
            authorizedBy:
              prevPendingCfgForUpdate?.authorizedBy ??
              (preservedOriginUpdate === 'PROACTIVE_SCOUT_OVERRIDE'
                ? 'AI_INDICATOR'
                : preservedOriginUpdate === 'NEWS_AI_OVERRIDE'
                  ? 'NEWS_AI'
                  : 'TOP_DOWN_6TF'),
            entries: updatedConfigEntries,
          })
        : null;
    persistAccountActivePendingConfig(params.accountId, params.engineState.activePendingConfig);

    if (updatedSummaryParts.length > 0) {
      const isStructuralReanchor = validation.reasons.some((r) => r.includes('STRUCTURAL RE-ANCHOR'));
      if (isStructuralReanchor) {
        params.engineState.reanchorCountCycle += 1;
        params.engineState.lastReanchorAt = now;
        params.engineState.lastReanchorReason = `Re-Anchor #${params.engineState.reanchorCountCycle} (${params.indicators.precision.limitAnchorSource}/${params.indicators.precision.stopAnchorSource})`;
        params.engineState.profitRuntime.reanchorCountCycle = params.engineState.reanchorCountCycle;
        params.engineState.profitRuntime.lastReanchorReason = params.engineState.lastReanchorReason;
        teamOpsCounters.reanchorCount += 1;
        teamOpsCounters.updatedAt = new Date().toISOString();
      }
      const targetOp = formatAdxOp(validation.targetAdxOperator);
      const overrideSyncTag =
        preservedOriginUpdate === 'PROACTIVE_SCOUT_OVERRIDE'
          ? 'OTORISASI AI INDICATOR · FLIP M4 -> OCO SYNC'
          : preservedOriginUpdate === 'NEWS_AI_OVERRIDE'
            ? 'OTORISASI AI INDICATOR · NEWS AI -> OCO SYNC'
            : isStructuralReanchor
              ? 'MEJA 1 STRUCTURAL RE-ANCHOR'
              : 'STATE VALIDATOR -> AUTO-UPDATE PENDING';
      logs.push({
        division: '[1. OCO SETUP]',
        message: `[${overrideSyncTag}] Bracket Bias ${validation.targetEffectiveBias} (${validation.targetSession} · Mandat ${validation.targetBiasMandate} · ADX H4${targetOp}${validation.targetParams.adxH4}, ATR ${validation.targetParams.atrMult.toFixed(1)}x) diperbarui tanpa membatalkan order: ${updatedSummaryParts.join(' & ')}`,
        type: 'cyber',
      });
    }
    if (errors.length > 0) {
      logs.push({
        division: '[1. OCO SETUP]',
        message: `[STATE VALIDATOR] Sebagian pembaruan pending order gagal: ${errors.join('; ')}`,
        type: 'error',
      });
    }

    return {
      validation,
      reconciled: updatedOrders.length > 0,
      updatedOrders,
      cancelledOrderIds,
      errors,
      logs,
    };
  }

  // SYNC_CONFIG_ONLY
  syncEngineRulesSnapshot();
  params.engineState.pendingRulesUpdateRefresh = false;
  if (params.pendingOrders.length === 0) {
    params.engineState.activePendingConfig = null;
    persistAccountActivePendingConfig(params.accountId, null);
  } else {
    const syncedEntries: ActivePendingOrderConfigEntry[] = params.pendingOrders.map((po) => {
      const isLimit = String(po.orderType || '').includes('LIMIT');
      const existingEntry = params.engineState.activePendingConfig?.orders?.[po.id];
      return {
        orderId: po.id,
        orderType: po.orderType,
        price: Number(Number(po.price).toFixed(2)),
        distanceUsd: isLimit ? validation.targetLimitLegDistanceUsd : validation.targetStopLegDistanceUsd,
        volume: Math.max(0.01, Number(po.volume) || 0.01),
        sl: Number(po.sl) > 0 ? Number(po.sl) : undefined,
        tp: Number(po.tp) > 0 ? Number(po.tp) : undefined,
        source: existingEntry?.source || 'OCO',
        placedAt: params.engineState.pendingOrderTimestamps[po.id] || now,
      };
    });
    const prevPendingCfgForSync = params.engineState.activePendingConfig;
    const preservedOriginSync =
      prevPendingCfgForSync?.origin === 'PROACTIVE_SCOUT_OVERRIDE' ||
      prevPendingCfgForSync?.origin === 'NEWS_AI_OVERRIDE'
        ? prevPendingCfgForSync.origin
        : 'TOP_DOWN_OCO';
    params.engineState.activePendingConfig = buildActivePendingOrderConfig({
      directiveId: validation.targetDirectiveId,
      updatedAt: validation.targetUpdatedAt || now,
      session: validation.targetSession,
      orderMode: validation.targetOrderMode,
      adxOperator: validation.targetAdxOperator,
      biasMandate: validation.targetBiasMandate,
      effectiveBias: validation.targetEffectiveBias,
      sessionParams: validation.targetParams,
      dmsBias: validation.targetDmsBias,
      ocoDistanceUsd: validation.targetOcoDistanceUsd,
      buyStopDistanceUsd: validation.targetBuyDistanceUsd,
      sellStopDistanceUsd: validation.targetSellDistanceUsd,
      limitLegDistanceUsd: validation.targetLimitLegDistanceUsd,
      stopLegDistanceUsd: validation.targetStopLegDistanceUsd,
      anchorBid: params.liveBid,
      anchorAsk: params.liveAsk,
      origin: preservedOriginSync,
      overrideBias:
        preservedOriginSync !== 'TOP_DOWN_OCO'
          ? prevPendingCfgForSync?.overrideBias ?? null
          : null,
      authorizedBy:
        prevPendingCfgForSync?.authorizedBy ??
        (preservedOriginSync === 'PROACTIVE_SCOUT_OVERRIDE'
          ? 'AI_INDICATOR'
          : preservedOriginSync === 'NEWS_AI_OVERRIDE'
            ? 'NEWS_AI'
            : 'TOP_DOWN_6TF'),
      entries: syncedEntries,
    });
    persistAccountActivePendingConfig(params.accountId, params.engineState.activePendingConfig);
  }

  const syncOp = formatAdxOp(validation.targetAdxOperator);
  const syncedIsOverride =
    params.engineState.activePendingConfig?.origin === 'PROACTIVE_SCOUT_OVERRIDE' ||
    params.engineState.activePendingConfig?.origin === 'NEWS_AI_OVERRIDE';
  logs.push({
    division: '[1. OCO SETUP]',
    message: syncedIsOverride
      ? `[OTORISASI AI INDICATOR AKTIF] Pending OCO ${validation.targetEffectiveBias} dipertahankan sesuai validasi Meja 7 (AI Indikator) tanpa dibatalkan ADX Top-Down/Mandat ${validation.targetBiasMandate}.`
      : `[STATE VALIDATOR] Rules OCO Searah Bias (${validation.targetEffectiveBias} · Mandat ${validation.targetBiasMandate}) & FLIP disinkronkan ke AI Auditor (${validation.targetSession}: ADX H4${syncOp}${validation.targetParams.adxH4}, M15${syncOp}${validation.targetParams.adxM15}, M1${syncOp}${validation.targetParams.adxM1}, ATR ${validation.targetParams.atrMult.toFixed(1)}x).`,
    type: 'cyber',
  });

  return {
    validation,
    reconciled: true,
    updatedOrders,
    cancelledOrderIds,
    errors,
    logs,
  };
}

async function tryAutoReconcileAccountAfterAudit(targetAccountId?: string): Promise<Array<{
  accountId: string;
  reconciled: boolean;
  recommendedAction: string;
  updatedCount: number;
  cancelledCount: number;
  reasons: string[];
  error?: string;
}>> {
  const candidates: string[] = [];
  if (targetAccountId && accountEngineStates.has(targetAccountId)) {
    candidates.push(targetAccountId);
  } else {
    for (const key of accountEngineStates.keys()) {
      candidates.push(key);
    }
  }

  const summaries: Array<{
    accountId: string;
    reconciled: boolean;
    recommendedAction: string;
    updatedCount: number;
    cancelledCount: number;
    reasons: string[];
    error?: string;
  }> = [];

  for (const accId of candidates) {
    const st = accountEngineStates.get(accId);
    if (!st?.lastBrokerAuth) continue;
    const { gatewayUrl, apiKey, secretKey } = st.lastBrokerAuth;
    if (!gatewayUrl || !apiKey) continue;

    try {
      const itemSummary = await withAccountTickLock(accId, async () => {
        const liveState = accountEngineStates.get(accId);
        if (!liveState?.lastBrokerAuth) {
          return {
            accountId: accId,
            reconciled: false,
            recommendedAction: 'NONE',
            updatedCount: 0,
            cancelledCount: 0,
            reasons: [],
          };
        }
        const now = Date.now();
        const resolved = resolveActiveAuditorRules(now);
        cachedGoldSpot.expiresAt = 0;
        cachedAdxSnapshot.expiresAt = 0;
        const [spot, indicators] = await Promise.all([
          fetchLiveSpotAndChange(),
          fetchM15IndicatorsSnapshot(
            resolved.activeSessionParams.adxH4,
            resolved.activeSessionParams,
            resolved.activeOrderMode,
            resolved.activeAdxOperator,
            resolved.activeBiasMandate
          ),
        ]);

        const metaApi = isMetaApiBridge(gatewayUrl);
        const encodedId = encodeURIComponent(accId);
        let liveBid = spot.bid;
        let liveAsk = spot.ask;
        let positions: any[] = [];
        let pendingOrders: any[] = [];

        if (!metaApi) {
          const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accId, (activeHost) =>
            fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', `/v1/trading/accounts/${encodedId}/snapshot`, undefined, 6000)
          );
          if (!exec.ok || !exec.result.ok) {
            throw new Error(exec.ok ? `Broker HTTP ${exec.result.status}` : exec.message);
          }
          positions = normalizePositionList(exec.result.json).filter((p) => !isRingSquadBrokerPosition(p));
          pendingOrders = normalizePendingOrderList(exec.result.json);
        } else {
          const [posRes, ordRes] = await Promise.all([
            fetchBrokerJson(gatewayUrl, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/positions`, undefined, 6000),
            fetchBrokerJson(gatewayUrl, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/orders`, undefined, 6000),
          ]);
          if (!posRes.ok || !ordRes.ok) {
            throw new Error(`MetaApi snapshot HTTP ${!posRes.ok ? posRes.status : ordRes.status}`);
          }
          positions = normalizePositionList(posRes.json).filter((p) => !isRingSquadBrokerPosition(p));
          pendingOrders = normalizePendingOrderList(ordRes.json);
        }

        if (positions.length > 0) {
          liveState.lastValidationResult = validateAuditorAgainstActivePendingConfig({
            engineState: liveState,
            pendingOrders,
            indicators,
            liveBid,
            liveAsk,
            now,
          });
          const liveSpread = FIXED_RISK_SPREAD_USD;
          const minStopLevel = Math.max(0.35, Number((FIXED_RISK_SPREAD_USD + 0.1).toFixed(2)));
          let openSlSyncedCount = 0;
          const openSyncReasons: string[] = [];
          const openSyncErrors: string[] = [];

          for (const pos of positions) {
            if (!pos || (pos.direction !== 'BUY' && pos.direction !== 'SELL')) continue;
            // Isolasi mutlak: Tim OCO / Background Reconciler dilarang menyentuh posisi milik Tim ICT
            if (isRingSquadBrokerPosition(pos)) continue;
            const sideCfg =
              pos.direction === 'BUY'
                ? resolved.teamDeskParams.meja2Buy
                : resolved.teamDeskParams.meja3Sell;
            const posLot = Number(pos.volume || 0.01);
            const openMs = pos.openTime ? new Date(pos.openTime).getTime() : 0;
            const posAgeMs = Number.isFinite(openMs) && openMs > 0 ? Math.max(0, now - openMs) : 0;
            const profitUsdDist =
              pos.direction === 'BUY'
                ? liveBid - pos.openPrice
                : pos.openPrice - liveAsk;

            if (profitUsdDist > 0) {
              const profitCtrl = computeDynamicProfitControls({
                direction: pos.direction,
                posLot,
                sideCfg,
                indicators,
                liveSpread,
                minStopLevel,
                partialAlreadyTaken: Boolean(liveState.partialTpTakenByPosId[pos.id]),
                posAgeSec: Math.floor(posAgeMs / 1000),
                profitUsdDist,
              });
              if (profitCtrl.beTrailGate.allowed) {
                const lockFactor = clampServerNumber(sideCfg.trailLockFactor, 0.4, 0.25, 0.65, 2);
                const step = profitCtrl.effectiveTrailStepUsd;
                let candidateSl: number | null = null;
                let syncLabel = '';

                if (profitUsdDist >= step) {
                  let desiredSl: number;
                  if (profitCtrl.trailRegime === 'EXHAUSTION_TIGHT') {
                    desiredSl =
                      pos.direction === 'BUY'
                        ? Number((liveBid - Math.max(minStopLevel + 0.15, step)).toFixed(2))
                        : Number((liveAsk + Math.max(minStopLevel + 0.15, step)).toFixed(2));
                  } else {
                    const steps = Math.floor(profitUsdDist / step);
                    const lockedOffset =
                      steps === 1
                        ? Math.max(0.45, Number((step * lockFactor).toFixed(2)))
                        : Number(
                            (
                              (steps - 1) * step +
                              step * Math.max(0.2, Number((lockFactor * 0.75).toFixed(2)))
                            ).toFixed(2)
                          );
                    desiredSl =
                      pos.direction === 'BUY'
                        ? Number((pos.openPrice + lockedOffset).toFixed(2))
                        : Number((pos.openPrice - lockedOffset).toFixed(2));
                  }
                  candidateSl =
                    pos.direction === 'BUY'
                      ? Number(Math.min(desiredSl, liveBid - minStopLevel).toFixed(2))
                      : Number(Math.max(desiredSl, liveAsk + minStopLevel).toFixed(2));
                  syncLabel = `SL+ Trail (${profitCtrl.trailRegime})`;
                } else if (profitUsdDist >= profitCtrl.smartBeThresholdUsd) {
                  const beRaw =
                    pos.direction === 'BUY'
                      ? Number((pos.openPrice + sideCfg.beLockBufferUsd).toFixed(2))
                      : Number((pos.openPrice - sideCfg.beLockBufferUsd).toFixed(2));
                  candidateSl =
                    pos.direction === 'BUY'
                      ? Number(Math.min(beRaw, liveBid - minStopLevel).toFixed(2))
                      : Number(Math.max(beRaw, liveAsk + minStopLevel).toFixed(2));
                  syncLabel = `SL BE (Buffer $${sideCfg.beLockBufferUsd.toFixed(2)})`;
                }

                // STRICT ONE-WAY RATCHET: Never loosen or pull SL BE / SL+ backward toward loss
                if (candidateSl !== null) {
                  const isStrictlySafer =
                    pos.direction === 'BUY'
                      ? candidateSl >= pos.openPrice && (pos.sl === 0 || candidateSl > pos.sl + 0.05)
                      : candidateSl <= pos.openPrice && (pos.sl === 0 || candidateSl < pos.sl - 0.05);
                  if (isStrictlySafer) {
                    const modRes = await modifyBrokerSlBackend(
                      gatewayUrl,
                      apiKey,
                      secretKey,
                      accId,
                      pos.id,
                      candidateSl
                    );
                    if (modRes.ok) {
                      openSlSyncedCount += 1;
                      pos.sl = candidateSl;
                      openSyncReasons.push(
                        `${pos.direction} #${pos.id}: ${syncLabel} diperbarui langsung -> SL $${candidateSl.toFixed(2)} (One-Way Ratchet)`
                      );
                    } else if (modRes.error) {
                      openSyncErrors.push(`${pos.direction} #${pos.id}: ${modRes.error}`);
                    }
                  }
                }
              }
            } else {
              // Position in loss (or flat): sync adaptive SL- only if NOT already protected at BE and past cutLossDelaySec
              const alreadyProtectedAtBe =
                pos.direction === 'BUY'
                  ? pos.sl >= pos.openPrice - 0.05
                  : pos.sl > 0 && pos.sl <= pos.openPrice + 0.05;
              if (!alreadyProtectedAtBe && posAgeMs >= sideCfg.cutLossDelaySec * 1000) {
                const scaledSl = computeScaledAdaptiveSlUsd(indicators.adxM1, sideCfg.slScaleMult);
                const rawMinusSl =
                  pos.direction === 'BUY'
                    ? Number((pos.openPrice - scaledSl.slUsd).toFixed(2))
                    : Number((pos.openPrice + scaledSl.slUsd).toFixed(2));
                const safeMinusSl =
                  pos.direction === 'BUY'
                    ? Number(Math.min(rawMinusSl, liveBid - minStopLevel).toFixed(2))
                    : Number(Math.max(rawMinusSl, liveAsk + minStopLevel).toFixed(2));
                if (pos.sl === 0 || Math.abs(pos.sl - safeMinusSl) >= 0.15) {
                  const modRes = await modifyBrokerSlBackend(
                    gatewayUrl,
                    apiKey,
                    secretKey,
                    accId,
                    pos.id,
                    safeMinusSl
                  );
                  if (modRes.ok) {
                    openSlSyncedCount += 1;
                    pos.sl = safeMinusSl;
                    openSyncReasons.push(
                      `${pos.direction} #${pos.id}: SL- adaptif (${sideCfg.slScaleMult.toFixed(2)}x · $${scaledSl.slUsd.toFixed(2)}) disinkronkan -> SL $${safeMinusSl.toFixed(2)}`
                    );
                  } else if (modRes.error) {
                    openSyncErrors.push(`${pos.direction} #${pos.id}: ${modRes.error}`);
                  }
                }
              }
            }
          }

          return {
            accountId: accId,
            reconciled: openSlSyncedCount > 0,
            recommendedAction:
              openSlSyncedCount > 0 ? 'OPEN_POSITION_SL_SYNCED' : 'DEFERRED_OPEN_POSITION',
            updatedCount: openSlSyncedCount,
            cancelledCount: 0,
            reasons:
              openSyncReasons.length > 0
                ? openSyncReasons
                : liveState.lastValidationResult.reasons,
            ...(openSyncErrors.length > 0 ? { error: openSyncErrors.join('; ') } : {}),
          };
        }

        relinkActivePendingConfigToBrokerOrders(liveState, accId, pendingOrders, now);

        const result = await reconcilePendingOrdersWithAuditorValidator({
          engineState: liveState,
          gatewayUrl,
          apiKey,
          secretKey,
          accountId: accId,
          pendingOrders,
          indicators,
          liveBid,
          liveAsk,
          now,
        });
        return {
          accountId: accId,
          reconciled: result.reconciled,
          recommendedAction: result.validation.recommendedAction,
          updatedCount: result.updatedOrders.length,
          cancelledCount: result.cancelledOrderIds.length,
          reasons: result.validation.reasons,
          ...(result.errors.length > 0 ? { error: result.errors.join('; ') } : {}),
        };
      });
      summaries.push(itemSummary);
    } catch (err: any) {
      summaries.push({
        accountId: accId,
        reconciled: false,
        recommendedAction: 'DEFERRED_NEXT_TICK',
        updatedCount: 0,
        cancelledCount: 0,
        reasons: [],
        error: err?.message || 'Deferred to next tick',
      });
    }
  }

  return summaries;
}

async function modifyBrokerSlBackend(
  gatewayUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  positionId: string,
  sl: number,
  tp?: number
): Promise<{ ok: boolean; error?: string }> {
  const metaApi = isMetaApiBridge(gatewayUrl);
  const encodedId = encodeURIComponent(accountId);
  const roundedSl = Number(sl.toFixed(2));
  const slStr = roundedSl.toFixed(2);
  const hasExplicitTp = typeof tp === 'number' && Number.isFinite(tp) && tp > 0;
  const roundedTp = hasExplicitTp ? Number(tp.toFixed(2)) : undefined;
  const tpStr = hasExplicitTp ? roundedTp!.toFixed(2) : undefined;

  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, async (activeHost) => {
    if (metaApi) {
      const metaPayload: Record<string, any> = {
        actionType: 'POSITION_MODIFY',
        positionId,
        stopLoss: roundedSl,
      };
      if (roundedTp !== undefined) metaPayload.takeProfit = roundedTp;
      return fetchBrokerJson(
        activeHost,
        apiKey,
        secretKey,
        'POST',
        `/users/current/accounts/${encodedId}/trade`,
        metaPayload,
        8000
      );
    }

    const snapRes = await fetchBrokerJson(
      activeHost,
      apiKey,
      secretKey,
      'GET',
      `/v1/trading/accounts/${encodedId}/snapshot`,
      undefined,
      6000
    );
    const existingSltp =
      snapRes.ok && Array.isArray(snapRes.json?.orders)
        ? snapRes.json.orders.find(
            (o: any) =>
              String(o?.order_type || '').toLowerCase() === 'sltp' &&
              String(o?.position_id || '') === positionId &&
              (!o?.state || o.state === 'placed' || o.state === 'pending_new')
          )
        : null;

    const preservedTpStr =
      tpStr ||
      (existingSltp?.take_profit_price && Number(existingSltp.take_profit_price) > 0
        ? Number(existingSltp.take_profit_price).toFixed(2)
        : undefined);

    if (existingSltp?.order_id) {
      const patchBody: Record<string, any> = { stop_loss_price: slStr };
      if (preservedTpStr) patchBody.take_profit_price = preservedTpStr;
      return fetchBrokerJson(
        activeHost,
        apiKey,
        secretKey,
        'PATCH',
        `/v1/trading/accounts/${encodedId}/orders/${encodeURIComponent(String(existingSltp.order_id))}`,
        patchBody,
        8000
      );
    }
    const postBody: Record<string, any> = {
      position_id: positionId,
      type: 'sltp',
      stop_loss_price: slStr,
    };
    if (preservedTpStr) postBody.take_profit_price = preservedTpStr;
    return fetchBrokerJson(
      activeHost,
      apiKey,
      secretKey,
      'POST',
      `/v1/trading/accounts/${encodedId}/orders`,
      postBody,
      8000
    );
  });

  if (!exec.ok) return { ok: false, error: exec.message };
  if (!exec.result.ok) {
    if (exec.result.status === 429) rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    return { ok: false, error: extractBrokerErrorResponse(exec.result).message };
  }
  return { ok: true };
}

async function modifySlWithInstantBeRetryBackend(
  gatewayUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  positionId: string,
  entrySl: number,
  direction: 'BUY' | 'SELL',
  currentSl: number,
  liveBid: number,
  liveAsk: number,
  minBrokerStopLevel: number
): Promise<{ ok: boolean; appliedSl?: number; usedPointFallback?: boolean; error?: string }> {
  const MAX_ENTRY_RETRIES = 3;
  let lastErr = '';

  // 1. Prioritas utama: INSTANT BE TEPAT di harga Entry (0 buffer), retry jika broker menolak sementara (Invalid Stops)
  for (let attempt = 1; attempt <= MAX_ENTRY_RETRIES; attempt++) {
    const res = await modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, positionId, entrySl);
    if (res.ok) {
      return { ok: true, appliedSl: entrySl, usedPointFallback: false };
    }
    lastErr = res.error || 'Invalid Stops';
    if (lastErr.includes('429')) {
      return { ok: false, error: lastErr };
    }
    if (attempt < MAX_ENTRY_RETRIES) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  // 2. Fallback hanya jika seluruh percobaan Entry SL tetap gagal: gunakan jarak minimal (1-2 point = $0.01-$0.02)
  const candidates =
    direction === 'BUY'
      ? [
          Number((entrySl - 0.01).toFixed(2)),
          Number((entrySl - 0.02).toFixed(2)),
          Number((liveBid - Math.max(0.02, minBrokerStopLevel)).toFixed(2)),
        ]
      : [
          Number((entrySl + 0.01).toFixed(2)),
          Number((entrySl + 0.02).toFixed(2)),
          Number((liveAsk + Math.max(0.02, minBrokerStopLevel)).toFixed(2)),
        ];

  for (const cand of candidates) {
    if (direction === 'BUY') {
      if (cand >= liveBid) continue;
      if (currentSl > 0 && cand <= currentSl + 0.005) continue;
    } else {
      if (cand <= liveAsk) continue;
      if (currentSl > 0 && cand >= currentSl - 0.005) continue;
    }
    const fallbackRes = await modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, positionId, cand);
    if (fallbackRes.ok) {
      return { ok: true, appliedSl: cand, usedPointFallback: true };
    }
    lastErr = fallbackRes.error || lastErr;
    if (lastErr.includes('429')) break;
  }

  return { ok: false, error: lastErr };
}

async function closeBrokerPositionBackend(
  gatewayUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  positionId: string
): Promise<{ ok: boolean; error?: string }> {
  const metaApi = isMetaApiBridge(gatewayUrl);
  const encodedId = encodeURIComponent(accountId);
  const encodedPosId = encodeURIComponent(positionId);

  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, async (activeHost) => {
    if (metaApi) {
      return fetchBrokerJson(
        activeHost,
        apiKey,
        secretKey,
        'POST',
        `/users/current/accounts/${encodedId}/trade`,
        { actionType: 'POSITION_CLOSE_ID', positionId },
        8000
      );
    }

    const delRes = await fetchBrokerJson(
      activeHost,
      apiKey,
      secretKey,
      'DELETE',
      `/v1/trading/accounts/${encodedId}/positions/${encodedPosId}`,
      undefined,
      8000
    );
    if (!delRes.ok && (delRes.status === 404 || delRes.status === 405)) {
      return fetchBrokerJson(
        activeHost,
        apiKey,
        secretKey,
        'POST',
        `/v1/trading/accounts/${encodedId}/positions/${encodedPosId}/close`,
        {},
        8000
      );
    }
    return delRes;
  });

  if (!exec.ok) return { ok: false, error: exec.message };
  if (!exec.result.ok) {
    if (exec.result.status === 429) rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    return { ok: false, error: extractBrokerErrorResponse(exec.result).message };
  }
  return { ok: true };
}

async function partialCloseBrokerPositionBackend(
  gatewayUrl: string,
  apiKey: string,
  secretKey: string,
  accountId: string,
  positionId: string,
  volumeToClose: number
): Promise<{ ok: boolean; error?: string }> {
  const safeVolume = Math.max(0.01, Number(volumeToClose.toFixed(2)));
  const metaApi = isMetaApiBridge(gatewayUrl);
  const encodedId = encodeURIComponent(accountId);
  const encodedPosId = encodeURIComponent(positionId);

  const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, async (activeHost) => {
    if (metaApi) {
      return fetchBrokerJson(
        activeHost,
        apiKey,
        secretKey,
        'POST',
        `/users/current/accounts/${encodedId}/trade`,
        { actionType: 'POSITION_PARTIAL', positionId, volume: safeVolume },
        8000
      );
    }
    return fetchBrokerJson(
      activeHost,
      apiKey,
      secretKey,
      'POST',
      `/v1/trading/accounts/${encodedId}/positions/${encodedPosId}/close`,
      { volume: safeVolume },
      8000
    );
  });

  if (!exec.ok) return { ok: false, error: exec.message };
  if (!exec.result.ok) {
    if (exec.result.status === 429) rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
    return { ok: false, error: extractBrokerErrorResponse(exec.result).message };
  }
  return { ok: true };
}

function computeDynamicProfitControls(params: {
  direction: 'BUY' | 'SELL';
  posLot: number;
  sideCfg: TeamDeskParameters['meja2Buy'];
  indicators: Omit<StopOcoSignalSnapshot, 'expiresAt'>;
  liveSpread: number;
  minStopLevel: number;
  partialAlreadyTaken: boolean;
  posAgeSec?: number;
  profitUsdDist?: number;
}): {
  smartBeThresholdUsd: number;
  trailRegime: DynamicTrailRegime;
  effectiveTrailStepUsd: number;
  partialTpTargetDistUsd: number;
  partialTpStatus: ActiveProfitRuntimeSnapshot['partialTpStatus'];
  aiTriggeredPartialTp50: boolean;
  aiTpTriggerReason: string;
  beTrailGate: PatientBeTrailGateSnapshot;
} {
  const atrM1 = params.indicators.precision?.atrM1 ?? 0.65;
  const beAtrMult = clampServerNumber(params.sideCfg.beTriggerAtrMult, 0.45, 0.3, 0.9, 2);
  const smartBeThresholdUsd = Number(
    Math.min(
      2.2,
      Math.max(params.minStopLevel, atrM1 * beAtrMult + FIXED_RISK_SPREAD_USD * 0.5)
    ).toFixed(2)
  );

  const adaptiveSl = computeScaledAdaptiveSlUsd(
    params.indicators.adxM1,
    params.sideCfg.slScaleMult
  );
  // Adaptive SL price distance stays in $2.50..$9.00 oz corridor regardless of compounded lot size
  const adaptiveSlPriceDist = Number(Math.max(1.2, adaptiveSl.slUsd).toFixed(2));
  let partialTpTargetDistUsd = Number(
    Math.max(1.2, Math.min(8.5, adaptiveSlPriceDist * params.sideCfg.partialTpRMult)).toFixed(2)
  );
  const liqTarget = params.indicators.precision?.nearestLiquidityTargetUsd ?? 0;
  if (liqTarget >= 1.35 && liqTarget <= partialTpTargetDistUsd * 1.15) {
    partialTpTargetDistUsd = Number(Math.max(1.2, liqTarget - 0.15).toFixed(2));
  }

  let partialTpStatus: ActiveProfitRuntimeSnapshot['partialTpStatus'] = 'IDLE';
  if (params.sideCfg.partialTpEnabled) {
    if (params.partialAlreadyTaken) {
      partialTpStatus = params.posLot < 0.02 ? 'SINGLE_TICKET_001' : 'EXECUTED_50PCT';
    } else if (params.posLot < 0.02) {
      partialTpStatus = 'SINGLE_TICKET_001';
    } else {
      partialTpStatus = 'READY';
    }
  }

  const posBias: EffectiveDirectionalBias = params.direction === 'BUY' ? 'BULLISH' : 'BEARISH';
  const topDown = params.indicators.topDown;
  const pb = params.indicators.pullbackReversal;
  const sw = params.indicators.liquiditySweep;
  let trailRegime: DynamicTrailRegime = 'BALANCED';
  let effectiveTrailStepUsd = params.sideCfg.stepTrailUsd;

  const opposingSweepDetected =
    sw &&
    sw.adxDmsConfirmed &&
    ((params.direction === 'BUY' && sw.sweepType === 'BEARISH_BSL_SWEEP') ||
      (params.direction === 'SELL' && sw.sweepType === 'BULLISH_SSL_SWEEP'));

  const pbOpposesPos = Boolean(
    pb &&
      (params.indicators.effectiveBias === posBias ||
        (pb.reversalDirection !== 'NONE' && pb.reversalDirection !== posBias))
  );
  const opposingReversalDetected = Boolean(
    pb &&
      pbOpposesPos &&
      (pb.takeProfitAction === 'REVERSAL_ALERT' ||
        pb.takeProfitAction === 'PARTIAL_50_AND_TIGHTEN' ||
        Boolean(pb.protectedLevelBreached && params.indicators.effectiveBias === posBias) ||
        (pb.phase === 'REVERSAL_CONFIRMED' && pb.reversalDirection !== 'NONE' && pb.reversalDirection !== posBias))
  );

  const aiMinProfitForTp = Number(Math.max(params.minStopLevel + 0.35, FIXED_RISK_SPREAD_USD + 0.45).toFixed(2));
  const profitDistNow = Math.max(0, Number(params.profitUsdDist) || 0);
  const aiTriggeredPartialTp50 = Boolean(
    profitDistNow >= aiMinProfitForTp && (opposingSweepDetected || opposingReversalDetected)
  );
  const aiTpTriggerReason = opposingSweepDetected
    ? `AI Liquidity Sweep Lawan (${sw.summaryLabel}) -> Partial TP 50% + Tight Trail`
    : opposingReversalDetected
      ? `${pb?.takeProfitAction === 'REVERSAL_ALERT' ? 'ALERTA REVERSAL KERAS' : 'AI Pullback/Reversal ADX-DMS'} (${pb?.summaryLabel}) -> Partial TP 50% + ${pb?.takeProfitAction === 'REVERSAL_ALERT' ? 'Super-Tight' : 'Tight'} Trail`
      : '';

  const downTopSupportsPos = Boolean(
    params.indicators.downTopFlip &&
      params.indicators.downTopFlip.downTopBias === posBias &&
      params.indicators.downTopFlip.alignedLowerTfCount >= 2 &&
      params.indicators.adxM1Slope >= -0.15
  );

  const isStrongExpansion =
    ((topDown.momentumPhase === 'EXPANSION' &&
      topDown.alignedCount >= 4 &&
      params.indicators.effectiveBias === posBias) ||
      (downTopSupportsPos && params.indicators.adxM1 >= 22 && params.indicators.diDiffM1 >= 3.0)) &&
    !opposingSweepDetected &&
    !opposingReversalDetected &&
    (params.indicators.adxM5Slope >= 0 || params.indicators.adxM15Slope >= 0 || params.indicators.adxM1Slope > 0);

  const isExhaustion =
    opposingSweepDetected ||
    opposingReversalDetected ||
    (pb?.takeProfitAction === 'TIGHTEN_TRAIL' && pbOpposesPos) ||
    (params.indicators.adxM1Slope < -0.35 && params.indicators.adxM5Slope <= 0) ||
    (params.indicators.effectiveBias !== 'HOLD' && params.indicators.effectiveBias !== posBias && !downTopSupportsPos) ||
    (params.indicators.diDiffM1 < 1.2 && params.indicators.adxM1Slope < 0);

  if (params.sideCfg.dynamicAdxTrailEnabled || aiTriggeredPartialTp50) {
    if (isExhaustion) {
      trailRegime = 'EXHAUSTION_TIGHT';
      const reversalAlertTightFactor = pb?.takeProfitAction === 'REVERSAL_ALERT' ? 0.78 : 1.0;
      effectiveTrailStepUsd = Number(
        Math.max(0.35, params.sideCfg.stepTrailUsd * params.sideCfg.exhaustionTrailMult * reversalAlertTightFactor).toFixed(2)
      );
    } else if (isStrongExpansion) {
      trailRegime = 'EXPANSION_WIDE';
      effectiveTrailStepUsd = Number(
        Math.min(4.2, params.sideCfg.stepTrailUsd * params.sideCfg.expansionTrailMult).toFixed(2)
      );
    }
  }

  // Gerbang Sabar BE & Trailing SL+ (Durasi Waktu + ADX + DI_Diff + Wewenang AI Indicator)
  const holdElapsedSec = Math.max(0, Math.floor(Number(params.posAgeSec) || 0));
  const profitDist = Math.max(0, Number(params.profitUsdDist) || 0);
  const authorityMode: BeTrailAuthorityMode = params.sideCfg.beTrailAuthorityMode || 'PATIENT_HOLD';
  const baseRequiredSec = Math.max(30, Math.min(300, Math.round(params.sideCfg.minBeHoldSec || 90)));
  const requiredHoldSec =
    authorityMode === 'PROTECT_FAST'
      ? Math.max(20, Math.round(baseRequiredSec * 0.4))
      : authorityMode === 'BALANCED'
        ? Math.max(30, Math.round(baseRequiredSec * 0.7))
        : baseRequiredSec;

  const adxM1 = params.indicators.adxM1;
  const diDiffM1 = params.indicators.diDiffM1;
  const minAdxTarget = params.sideCfg.beHoldMinAdx || 24;
  const minDiDiffTarget = params.sideCfg.beHoldMinDiDiff || 4.0;
  const windfallThresholdUsd = Number(Math.max(2.0, atrM1 * 2.2).toFixed(2));
  const windfallBypass = profitDist >= windfallThresholdUsd;

  const momentumStillHealthy =
    params.indicators.effectiveBias === posBias &&
    adxM1 >= minAdxTarget &&
    diDiffM1 >= minDiDiffTarget &&
    params.indicators.adxM1Slope >= -0.25 &&
    !isExhaustion;

  let gateAllowed = true;
  let statusReason = `Izin BE/Trail terbuka (${holdElapsedSec}s/${requiredHoldSec}s · ${authorityMode})`;

  if (windfallBypass) {
    gateAllowed = true;
    statusReason = `Windfall Bypass (+$${profitDist.toFixed(2)} >= $${windfallThresholdUsd.toFixed(2)} / 2.2x ATR M1) -> Kunci Profit!`;
  } else if (isExhaustion) {
    gateAllowed = true;
    statusReason = `Momentum M1/M5 jenuh (ADX Slope ${params.indicators.adxM1Slope.toFixed(2)}) -> Izin kunci BE/Trail cepat`;
  } else if (authorityMode === 'PROTECT_FAST') {
    gateAllowed = holdElapsedSec >= requiredHoldSec || profitDist >= smartBeThresholdUsd * 1.15;
    statusReason = gateAllowed
      ? `PROTECT_FAST aktif (${holdElapsedSec}s) -> Izin kunci BE/Trail`
      : `PROTECT_FAST tunggu napas awal (${holdElapsedSec}s/${requiredHoldSec}s)`;
  } else if (holdElapsedSec < requiredHoldSec) {
    gateAllowed = false;
    statusReason = `Tahan Sabar BE/Trail (${holdElapsedSec}s/${requiredHoldSec}s · ADX ${adxM1.toFixed(1)} · DIF ${diDiffM1.toFixed(1)})`;
  } else if (authorityMode === 'PATIENT_HOLD' && momentumStillHealthy && profitDist < windfallThresholdUsd) {
    // Waktu minimum lewat tapi ADX & DI_Diff masih kuat searah -> tahan BE/Trail sampai profit meluas atau momentum mulai melemah
    const extendedHoldSec = Math.round(requiredHoldSec * 1.6);
    if (holdElapsedSec < extendedHoldSec) {
      gateAllowed = false;
      statusReason = `PATIENT_HOLD aktif: ADX ${adxM1.toFixed(1)} >= ${minAdxTarget.toFixed(0)} & DIF ${diDiffM1.toFixed(1)} >= ${minDiDiffTarget.toFixed(1)} kuat (${holdElapsedSec}s/${extendedHoldSec}s)`;
    } else {
      gateAllowed = true;
      statusReason = `Durasi sabar tercapai (${holdElapsedSec}s) -> BE/Trail longgar diizinkan`;
    }
  }

  return {
    smartBeThresholdUsd,
    trailRegime,
    effectiveTrailStepUsd,
    partialTpTargetDistUsd,
    partialTpStatus,
    aiTriggeredPartialTp50,
    aiTpTriggerReason,
    beTrailGate: {
      allowed: gateAllowed,
      holdElapsedSec,
      requiredHoldSec,
      adxM1: Number(adxM1.toFixed(1)),
      diDiffM1: Number(diDiffM1.toFixed(1)),
      authorityMode,
      windfallBypass,
      statusReason,
    },
  };
}

app.post('/api/exness/engine-tick', async (req: Request, res: Response) => {
  try {
  if (!enforceMarketOpenWita(res)) return;

  const apiKey = String(req.body?.apiKey || '').trim();
  const secretKey = String(req.body?.secretKey || '').trim();
  const accountId = String(req.body?.accountId || '').trim();
  const baseCheck = resolveSafeBaseUrl(req.body?.baseUrl);
  const incomingBaseBalanceIdr = Number(req.body?.baseBalanceIdr);
  if (Number.isFinite(incomingBaseBalanceIdr) && incomingBaseBalanceIdr > 0) {
    const roundedManualBase = Math.max(10_000, Math.round(incomingBaseBalanceIdr));
    if (roundedManualBase !== latestManualBaseBalanceIdr) {
      latestManualBaseBalanceIdr = roundedManualBase;
      savePersistedAuditorSharedState();
    }
  }
  const baseBalanceIdr = resolveManualBaseBalanceIdr(
    Number.isFinite(incomingBaseBalanceIdr) && incomingBaseBalanceIdr > 0
      ? incomingBaseBalanceIdr
      : undefined
  );
  const resetSyncFlag = Boolean(req.body?.resetSyncFlag);
  const clientState = req.body?.clientState;

  if (!baseCheck.ok) {
    return res.status(400).json({ success: false, statusCode: 400, errorLabel: 'Invalid URL', message: baseCheck.error });
  }
  if (!apiKey || !accountId) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: '400 Bad Request',
      message: 'Exness API Key & Account ID wajib diisi di Pengaturan.',
    });
  }

  const gatewayUrl = baseCheck.baseUrl;
  const metaApi = isMetaApiBridge(gatewayUrl);
  if (!metaApi && !secretKey) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      errorLabel: 'Missing Private Key',
      message: 'Secret Key (Ed25519 Private Key) wajib diisi untuk Signed Request Exness API.',
    });
  }

  const backoffUntil = rateLimitBackoffUntil.get(accountId) || 0;
  if (backoffUntil > Date.now()) {
    return res.status(429).json({
      success: false,
      rateLimited: true,
      statusCode: 429,
      errorLabel: '429 Too Many Requests',
      message: 'Menunggu 1 menit karena limit API Exness...',
    });
  }

  return await withAccountTickLock(accountId, async () => {
  // Initialize / hydrate per-account backend engine & WITA Session-Based Parameters (Meja 7)
  const nowInit = Date.now();
  const resolvedRules = resolveActiveAuditorRules(nowInit);
  const activeWitaSession = resolvedRules.activeSession;
  const activeDirective = resolvedRules.activeDirective;
  const authoritativeTs = resolvedRules.authoritativeUpdatedAt;

  const incomingClientParams = clientState?.sessionParams
    ? sanitizeServerAllSessionParams(clientState.sessionParams)
    : null;
  const incomingClientOrderModes = clientState?.sessionOrderModes
    ? sanitizeServerAllSessionOrderModes(clientState.sessionOrderModes)
    : null;
  const incomingClientAdxOperators = clientState?.sessionAdxOperators
    ? sanitizeServerAllSessionAdxOperators(clientState.sessionAdxOperators)
    : null;
  const incomingClientBiasMandates = clientState?.sessionBiasMandates
    ? sanitizeServerAllSessionBiasMandates(clientState.sessionBiasMandates)
    : null;
  if (clientState?.compoundingPlan && typeof clientState.compoundingPlan === 'object') {
    const incomingPlan = sanitizeServerCompoundingPlan(
      clientState.compoundingPlan,
      latestSyncedCompoundingPlan
    );
    const incomingPlanTs = parseTimestampMs(incomingPlan.updatedAt);
    const serverPlanTs = parseTimestampMs(latestSyncedCompoundingPlan.updatedAt);
    if (incomingPlanTs >= serverPlanTs || serverPlanTs <= 0) {
      latestSyncedCompoundingPlan = incomingPlan;
    }
  }
  const clientUpdatedAtMs = parseTimestampMs(clientState?.auditorUpdatedAt);

  // Prioritaskan arahan & state persisted AI Auditor backend; clientState hanya menimpa jika benar-benar lebih baru atau server belum punya timestamp
  const isClientSnapshotStale =
    authoritativeTs > 0 && (clientUpdatedAtMs <= 0 || clientUpdatedAtMs < authoritativeTs - 500);
  const preferServerState = Boolean(activeDirective || isClientSnapshotStale);
  const incomingSessionParams =
    preferServerState && isClientSnapshotStale
      ? resolvedRules.sessionParams
      : incomingClientParams ?? resolvedRules.sessionParams;
  const incomingOrderModes =
    preferServerState && isClientSnapshotStale
      ? resolvedRules.sessionOrderModes
      : incomingClientOrderModes ?? resolvedRules.sessionOrderModes;
  const incomingAdxOperators =
    preferServerState && isClientSnapshotStale
      ? resolvedRules.sessionAdxOperators
      : incomingClientAdxOperators ?? resolvedRules.sessionAdxOperators;
  const incomingBiasMandates =
    preferServerState && isClientSnapshotStale
      ? resolvedRules.sessionBiasMandates
      : incomingClientBiasMandates ?? resolvedRules.sessionBiasMandates;

  if (incomingClientParams && !isClientSnapshotStale) {
    const changed = !areSessionOcoParamsEqual(latestSyncedSessionParams, incomingClientParams);
    const modeChanged =
      incomingClientOrderModes !== null &&
      !areSessionOrderModesEqual(latestSyncedOrderModes, incomingClientOrderModes);
    const adxOpChanged =
      incomingClientAdxOperators !== null &&
      !areSessionAdxOperatorsEqual(latestSyncedAdxOperators, incomingClientAdxOperators);
    const biasMandateChanged =
      incomingClientBiasMandates !== null &&
      !areSessionBiasMandatesEqual(latestSyncedBiasMandates, incomingClientBiasMandates);
    latestSyncedSessionParams = incomingClientParams;
    if (incomingClientOrderModes) {
      latestSyncedOrderModes = incomingClientOrderModes;
    }
    if (incomingClientAdxOperators) {
      latestSyncedAdxOperators = incomingClientAdxOperators;
    }
    if (incomingClientBiasMandates) {
      latestSyncedBiasMandates = incomingClientBiasMandates;
    }
    if (clientUpdatedAtMs > latestSyncedUpdatedAt) {
      latestSyncedUpdatedAt = clientUpdatedAtMs;
    }
    if (changed || modeChanged || adxOpChanged || biasMandateChanged || clientUpdatedAtMs > authoritativeTs) {
      savePersistedAuditorSharedState();
    }
  }

  const activeSessionCfg = incomingSessionParams[activeWitaSession];
  const activeOrderMode = incomingOrderModes[activeWitaSession];
  const activeAdxOperator = incomingAdxOperators[activeWitaSession];
  const activeBiasMandate = incomingBiasMandates[activeWitaSession];
  const BASE_ADX_THRESHOLD = activeSessionCfg.adxH4;
  const isClientH4Adx33 = clientState?.learning?.version === 'h4_adx33';
  const rawClientAuditorCooldown = Number(clientState?.auditorCooldownUntil);
  const clampedClientAuditorCooldown =
    Number.isFinite(rawClientAuditorCooldown) && rawClientAuditorCooldown > nowInit
      ? Math.min(nowInit + 5 * 60 * 1000, rawClientAuditorCooldown)
      : 0;
  const allowClientCooldownOverride =
    !isClientSnapshotStale && !(activeDirective && activeDirective.action === 'UPDATE_RULES');

  let engineState = accountEngineStates.get(accountId);
  if (!engineState) {
    const initWins = Number(clientState?.learning?.consecutiveWins);
    const initLosses = Number(
      clientState?.learning?.consecutiveLosses ?? clientState?.learning?.consecutiveLossBe
    );
    const initFlips = Array.isArray(clientState?.flipTimestamps)
      ? clientState.flipTimestamps.filter((t: any) => typeof t === 'number' && t > nowInit - 3600000)
      : [];
    const initAuditorCd = Math.max(
      allowClientCooldownOverride ? clampedClientAuditorCooldown : 0,
      resolvedRules.auditorCooldownUntil
    );
    const restoredDiskPending = accountId ? persistedPendingConfigsByAccount[accountId] ?? null : null;
    const restoredDiskPendingBias: DmsBias | undefined =
      restoredDiskPending?.overrideBias === 'BULLISH' || restoredDiskPending?.overrideBias === 'BEARISH'
        ? restoredDiskPending.overrideBias
        : restoredDiskPending?.effectiveBias === 'BULLISH' || restoredDiskPending?.effectiveBias === 'BEARISH'
          ? restoredDiskPending.effectiveBias
          : undefined;
    engineState = {
      hasSyncedOnce: false,
      prevOpenPositions: [],
      positionOpenedAt: {},
      autoClosedTimestamps: {},
      pendingOrderTimestamps: {},
      pendingOcoBias: restoredDiskPendingBias,
      lastOcoPlacedAt: restoredDiskPending?.updatedAt || 0,
      pendingReanalyzeUntil: 0,
      lastBalanceIdr: null,
      flipTimestamps: initFlips,
      cooldownUntil: 0, // Tidak ada cooldown pasca close / 30M
      auditorCooldownUntil: initAuditorCd > nowInit ? Math.min(nowInit + 5 * 60 * 1000, initAuditorCd) : 0,
      lastAppliedDirectiveId: activeDirective?.id || '',
      pendingRulesUpdateRefresh: true,
      activePendingConfig: restoredDiskPending
        ? {
            ...restoredDiskPending,
            sessionParams: { ...restoredDiskPending.sessionParams },
            orders: { ...restoredDiskPending.orders },
          }
        : null,
      lastBrokerAuth: { gatewayUrl, apiKey, secretKey },
      learning: {
        // Selalu patuh tepat ke parameter ADX(H4) AI Auditor sesi aktif
        currentAdxThreshold: BASE_ADX_THRESHOLD,
        consecutiveWins: isClientH4Adx33 && Number.isFinite(initWins) && initWins >= 0 ? Math.floor(initWins) : 0,
        consecutiveLosses: isClientH4Adx33 && Number.isFinite(initLosses) && initLosses >= 0 ? Math.floor(initLosses) : 0,
      },
      sessionParams: incomingSessionParams,
      sessionOrderModes: incomingOrderModes,
      orderMode: activeOrderMode,
      sessionAdxOperators: incomingAdxOperators,
      adxOperator: activeAdxOperator,
      sessionBiasMandates: incomingBiasMandates,
      biasMandate: activeBiasMandate,
      activeSession: activeWitaSession,
      lastBeStatus: 'Menunggu posisi terbuka',
      lastTrailStatus: 'Dynamic ADX Trailing (Siaga)',
      lastFlipInfo: 'Belum ada flip',
      partialTpTakenByPosId: {},
      peakProfitUsdByPosId: {},
      reanchorCountCycle: 0,
      lastReanchorAt: 0,
      lastReanchorReason: 'Belum ada re-anchor siklus ini',
      profitRuntime: {
        trailRegime: 'BALANCED',
        effectiveTrailStepUsd: 1.5,
        smartBeThresholdUsd: 0.45,
        partialTpStatus: 'IDLE',
        partialTpTargetDistUsd: 2.4,
        reanchorCountCycle: 0,
        lastReanchorReason: 'Belum ada re-anchor siklus ini',
      },
      meetingSession: null,
      lastProactiveScoutOcoAt: 0,
      lastProactiveScoutDir: null,
      lastScoutRelayEvent: null,
      lastFlipVetoEvent: null,
      consecutiveBiasConflictTicks: 0,
      lastConflictSignature: '',
      lastConflictAutoAuditAt: 0,
      lastLossStreakAutoAuditAt: 0,
      recentSlOutcomes: [],
      lastSlPatternAutoAuditAt: 0,
      lastSlPatternSignature: '',
    };
    accountEngineStates.set(accountId, engineState);
  } else {
    engineState.lastBrokerAuth = { gatewayUrl, apiKey, secretKey };
    const paramsChanged = !areSessionOcoParamsEqual(engineState.sessionParams, incomingSessionParams);
    const modesChanged =
      !areSessionOrderModesEqual(engineState.sessionOrderModes, incomingOrderModes) ||
      engineState.orderMode !== activeOrderMode;
    const adxOpsChanged =
      !areSessionAdxOperatorsEqual(engineState.sessionAdxOperators, incomingAdxOperators) ||
      engineState.adxOperator !== activeAdxOperator;
    const biasMandatesChanged =
      !areSessionBiasMandatesEqual(engineState.sessionBiasMandates, incomingBiasMandates) ||
      engineState.biasMandate !== activeBiasMandate;
    const directiveUnapplied = Boolean(activeDirective && engineState.lastAppliedDirectiveId !== activeDirective.id);

    engineState.sessionParams = incomingSessionParams;
    engineState.sessionOrderModes = incomingOrderModes;
    engineState.orderMode = activeOrderMode;
    engineState.sessionAdxOperators = incomingAdxOperators;
    engineState.adxOperator = activeAdxOperator;
    engineState.sessionBiasMandates = incomingBiasMandates;
    engineState.biasMandate = activeBiasMandate;
    engineState.activeSession = activeWitaSession;
    // Selalu ikuti persis ADX(H4) dari AI Auditor sesi aktif
    engineState.learning.currentAdxThreshold = BASE_ADX_THRESHOLD;
    engineState.cooldownUntil = 0; // Hapus cooldown non-auditor

    if (paramsChanged || modesChanged || adxOpsChanged || biasMandatesChanged || directiveUnapplied) {
      engineState.pendingRulesUpdateRefresh = true;
    }
    if (directiveUnapplied && activeDirective) {
      engineState.lastAppliedDirectiveId = activeDirective.id;
      engineState.auditorCooldownUntil =
        activeDirective.cooldownUntil > nowInit
          ? Math.min(nowInit + 5 * 60 * 1000, activeDirective.cooldownUntil)
          : 0;
    } else if (activeDirective && activeDirective.action === 'UPDATE_RULES' && activeDirective.cooldownUntil === 0) {
      engineState.auditorCooldownUntil = resolvedRules.auditorCooldownUntil;
    } else if (allowClientCooldownOverride && clampedClientAuditorCooldown > engineState.auditorCooldownUntil) {
      engineState.auditorCooldownUntil = clampedClientAuditorCooldown;
    }
  }
  if (resetSyncFlag) {
    engineState.hasSyncedOnce = false;
    engineState.prevOpenPositions = [];
    engineState.positionOpenedAt = {};
    engineState.autoClosedTimestamps = {};
    engineState.pendingOrderTimestamps = {};
    engineState.pendingOcoBias = undefined;
    engineState.lastOcoPlacedAt = 0;
    engineState.pendingReanalyzeUntil = 0;
    engineState.cooldownUntil = 0;
    engineState.lastBalanceIdr = null;
    engineState.pendingRulesUpdateRefresh = true;
    engineState.activePendingConfig = null;
    engineState.lastValidationResult = undefined;
    cachedAdxSnapshot.expiresAt = 0;
  }

  const now = Date.now();
  engineState.flipTimestamps = engineState.flipTimestamps.filter((t) => t > now - 3600000);
  if (engineState.auditorCooldownUntil > 0 && engineState.auditorCooldownUntil <= now) {
    engineState.auditorCooldownUntil = 0;
  }
  const postTickResolved = resolveActiveAuditorRules(now);
  const activeAuditorCooldownUntil = Math.max(
    engineState.auditorCooldownUntil,
    postTickResolved.auditorCooldownUntil
  );

  let justFinishedReanalyze = false;
  if (
    engineState.pendingReanalyzeUntil > 0 &&
    engineState.pendingReanalyzeUntil - now <= REANALYZE_TICK_JITTER_MS
  ) {
    // Jeda 1 menit selesai -> paksa tarik harga spot & indikator terbaru agar setup OCO tidak mengulang harga lama
    cachedGoldSpot.expiresAt = 0;
    cachedAdxSnapshot.expiresAt = 0;
    engineState.pendingReanalyzeUntil = 0;
    justFinishedReanalyze = true;
  }

  const logs: BackendEngineLogItem[] = [];
  const toasts: BackendEngineToastItem[] = [];
  const rolloverCheck = syncSessionTargetRollover(postTickResolved.activeSession, now);
  for (const rLog of rolloverCheck.logs) {
    logs.push({
      division: rLog.division,
      message: rLog.message,
      type: rLog.type,
    });
  }
  const closedRecords: any[] = [];
  const placedPendingOrders: any[] = [];
  const newlyActivatedPositions: any[] = [];
  const cancelledPendingIds: string[] = [];
  let alertPulse = false;
  const audioEvents = {
    radarBreakout: false,
    orderFilled: false,
    slMovedBe: false,
    tradeWin: false,
    tradeLossOrCooldown: false,
  };

  // 1. Fetch Live Market Indicators (Live Spot BBO, USD/IDR, 6-TF Top-Down ADX/DSM/DIFF + AI Bias Mandate)
  const wita = getWitaWeekendStatus();
  const [spot, usdIdr, indicators] = await Promise.all([
    fetchLiveSpotAndChange(),
    fetchUsdIdrRate(),
    fetchM15IndicatorsSnapshot(
      engineState.learning.currentAdxThreshold,
      activeSessionCfg,
      postTickResolved.activeOrderMode,
      postTickResolved.activeAdxOperator,
      postTickResolved.activeBiasMandate
    ),
  ]);
  let effectiveIndicators = indicators;

  let liveBid = spot.bid;
  let liveAsk = spot.ask;
  const liveSpread = FIXED_RISK_SPREAD_USD;

  // 2. Sync Exness Snapshot + Deals History + Account Config via DNS Widget Gateway -> Access Point
  const encodedId = encodeURIComponent(accountId);
  let accountData: { balance: number | null; equity: number | null; freeMargin: number | null; currency: string; updatedAt: string };
  let positions: any[] = [];
  let pendingOrders: any[] = [];
  let recentClosed: any[] = [];
  let brokerCashflows: any[] = [];
  let gatewayDiagnostic: any = undefined;
  let activeAccessPoint = gatewayUrl;

  if (!metaApi) {
    const exec = await executeWithAccessPoint(gatewayUrl, apiKey, secretKey, accountId, (activeHost) =>
      fetchBrokerJson(activeHost, apiKey, secretKey, 'GET', `/v1/trading/accounts/${encodedId}/snapshot`)
    );
    gatewayDiagnostic = exec.diagnostic;
    if (!exec.ok) {
      return res.status(exec.statusCode).json({ success: false, gatewayDiagnostic, ...exec });
    }
    activeAccessPoint = exec.accessPoint;
    const snapRes = exec.result;
    if (!snapRes.ok) {
      if (snapRes.status === 429) rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
      const errOut = extractBrokerErrorResponse(snapRes);
      return res.status(errOut.statusCode).json({
        success: false,
        gatewayUrl,
        accessPoint: activeAccessPoint,
        gatewayDiagnostic,
        ...errOut,
      });
    }

    const [cfgRes, dealsFetchTick] = await Promise.all([
      fetchBrokerJson(activeAccessPoint, apiKey, secretKey, 'GET', `/v1/configuration/accounts/${encodedId}/account`),
      fetchExnessDealsHistory({
        metaApi: false,
        host: activeAccessPoint,
        apiKey,
        secretKey,
        encodedId,
        limit: 100,
      }),
    ]);

    const state = snapRes.json?.account_state || {};
    const balance = parseNumberFlexible(state?.balance ?? state?.account_balance);
    const equity = parseNumberFlexible(state?.equity ?? state?.account_equity);
    const usedMargin = parseNumberFlexible(state?.used_margin);
    const freeMargin =
      equity !== null && usedMargin !== null && Number.isFinite(equity - usedMargin)
        ? Number((equity - usedMargin).toFixed(2))
        : null;
    const rawCur =
      (cfgRes.ok && (cfgRes.json?.currency || cfgRes.json?.account_currency)) ||
      state?.currency ||
      state?.account_currency;
    const currency = rawCur ? String(rawCur).toUpperCase() : (balance ?? equity ?? 0) >= 5000 ? 'IDR' : 'USD';

    accountData = { balance, equity, freeMargin, currency, updatedAt: new Date().toISOString() };
    positions = normalizePositionList(snapRes.json);
    pendingOrders = normalizePendingOrderList(snapRes.json);
    recentClosed = dealsFetchTick.ok
      ? normalizeClosedHistoryList(dealsFetchTick.rawJson, 100, currency, usdIdr)
      : [];
    brokerCashflows = dealsFetchTick.ok ? normalizeBrokerCashflowsList(dealsFetchTick.rawJson) : [];
  } else {
    const accRes = await fetchBrokerJson(gatewayUrl, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/account-information`);
    if (!accRes.ok) {
      if (accRes.status === 429) rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
      const errOut = extractBrokerErrorResponse(accRes);
      return res.status(errOut.statusCode).json({ success: false, ...errOut });
    }
    const [posRes, ordRes, quoteRes, dealsFetchTickMeta] = await Promise.all([
      fetchBrokerJson(gatewayUrl, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/positions`),
      fetchBrokerJson(gatewayUrl, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/orders`),
      fetchBrokerJson(gatewayUrl, apiKey, secretKey, 'GET', `/users/current/accounts/${encodedId}/symbols/XAUUSD/current-price`),
      fetchExnessDealsHistory({
        metaApi: true,
        host: gatewayUrl,
        apiKey,
        secretKey,
        encodedId,
        limit: 100,
        lookbackHours: 48,
      }),
    ]);
    const any429 = [posRes, ordRes, quoteRes].find((r) => r.status === 429);
    if (any429 || dealsFetchTickMeta.status === 429) {
      rateLimitBackoffUntil.set(accountId, Date.now() + 55000);
      return res.status(429).json({
        success: false,
        ...(any429
          ? extractBrokerErrorResponse(any429)
          : {
              statusCode: 429,
              errorLabel: '429 Too Many Requests',
              message: 'Limit API broker tercapai saat mengambil riwayat deals.',
              rawResponse: '',
            }),
      });
    }
    const payload = accRes.json?.data || accRes.json?.account || accRes.json?.result || accRes.json;
    const balance = parseNumberFlexible(payload?.balance ?? payload?.account_balance);
    const equity = parseNumberFlexible(payload?.equity ?? payload?.account_equity);
    const freeMargin = parseNumberFlexible(
      payload?.free_margin ?? payload?.freeMargin ?? payload?.margin_free ?? payload?.available_margin
    );
    const currency = String(payload?.currency || payload?.account_currency || ((balance ?? 0) >= 5000 ? 'IDR' : 'USD')).toUpperCase();
    accountData = { balance, equity, freeMargin, currency, updatedAt: new Date().toISOString() };
    positions = posRes.ok ? normalizePositionList(posRes.json) : [];
    pendingOrders = ordRes.ok ? normalizePendingOrderList(ordRes.json) : [];
    recentClosed = dealsFetchTickMeta.ok
      ? normalizeClosedHistoryList(dealsFetchTickMeta.rawJson, 100, currency, usdIdr)
      : [];
    brokerCashflows = dealsFetchTickMeta.ok
      ? normalizeBrokerCashflowsList(dealsFetchTickMeta.rawJson)
      : [];
    if (quoteRes.ok && quoteRes.json) {
      const qPayload = Array.isArray(quoteRes.json) ? quoteRes.json[0] : quoteRes.json?.data?.[0] || quoteRes.json?.data || quoteRes.json;
      const bVal = Number(qPayload?.bid);
      const aVal = Number(qPayload?.ask);
      if (Number.isFinite(bVal) && Number.isFinite(aVal) && bVal > 100 && aVal >= bVal) {
        liveBid = Number(bVal.toFixed(2));
        liveAsk = Number(aVal.toFixed(2));
      }
    }
  }

  // Isolasi Posisi Paralel: Pisahkan tiket ICT-DMS Ring Squad agar Tim 7 Meja OCO & Ring Squad berjalan paralel bebas tanpa saling timpa SL/TP!
  const allBrokerPositions = positions.slice();
  positions = allBrokerPositions.filter((p) => !isRingSquadBrokerPosition(p));

  // Rekonsiliasi Otoritatif Log Exness -> Target Sesi Tim OCO & Tim ICT (menangkap close cepat, close manual Exness, partial close, & pasca restart!)
  const tickSessionStartMs = getCurrentWitaSessionStartMs(activeWitaSession, now);
  const preTickReconcile = reconcileSessionFromExnessLogs({
    activeSession: activeWitaSession,
    sessionStartMs: tickSessionStartMs,
    recentClosedDeals: recentClosed,
    openPositions: allBrokerPositions,
    accountCurrency: accountData.currency,
    usdIdrRate: usdIdr,
    isIctEntity: (item) => isRingSquadBrokerDeal(item),
    nowMs: now,
  });
  for (const rLog of preTickReconcile.logs) {
    logs.push({
      division: rLog.division,
      message: rLog.message,
      type: rLog.type,
    });
  }

  // Sinkronkan & re-link tiket live Exness ke activePendingConfig SEBELUM pruning agar otorisasi AI Indikator (FLIP M4 / News AI) tidak pernah terhapus!
  const relinkSummary = relinkActivePendingConfigToBrokerOrders(engineState, accountId, pendingOrders, now);
  if ((relinkSummary.relinkedCount > 0 || relinkSummary.restoredFromDisk) && engineState.activePendingConfig) {
    const relinkOriginLabel =
      engineState.activePendingConfig.origin === 'PROACTIVE_SCOUT_OVERRIDE'
        ? `OTORISASI AI INDICATOR (FLIP M4 ${engineState.activePendingConfig.overrideBias || ''})`
        : engineState.activePendingConfig.origin === 'NEWS_AI_OVERRIDE'
          ? `OTORISASI NEWS AI (${engineState.activePendingConfig.overrideBias || ''})`
          : `OCO ${engineState.activePendingConfig.effectiveBias || ''}`;
    logs.push({
      division: '[1. OCO SETUP]',
      message: `[RE-LINK TIKET EXNESS] ${relinkSummary.relinkedCount} tiket live Exness berhasil disinkronkan ke ${relinkOriginLabel}${relinkSummary.restoredFromDisk ? ' (dipulihkan pasca restart)' : ''} — otorisasi AI Indikator tetap terkunci.`,
      type: 'cyber',
    });
  }

  const activePendingIdSet = new Set(pendingOrders.map((po) => po.id).filter(Boolean));
  for (const trackedId of Object.keys(engineState.pendingOrderTimestamps)) {
    if (!activePendingIdSet.has(trackedId)) {
      delete engineState.pendingOrderTimestamps[trackedId];
    }
  }
  if (pendingOrders.length === 0) {
    engineState.lastOcoPlacedAt = 0;
    engineState.activePendingConfig = null;
    persistAccountActivePendingConfig(accountId, null);
  } else {
    const useRecentBatchTs =
      engineState.lastOcoPlacedAt > 0 && now - engineState.lastOcoPlacedAt <= PENDING_ORDER_EXPIRY_MS + 60000;
    for (const po of pendingOrders) {
      if (!po.id) continue;
      if (!engineState.pendingOrderTimestamps[po.id]) {
        engineState.pendingOrderTimestamps[po.id] = useRecentBatchTs ? engineState.lastOcoPlacedAt : now;
      }
      po.createdAt = new Date(engineState.pendingOrderTimestamps[po.id]).toISOString();
    }
  }

  // Sinkronkan timestamp open posisi untuk aturan 3 menit minus (Auto-SL $5 / Auto-Close)
  const activePosIdSet = new Set(positions.map((p) => p.id).filter(Boolean));
  for (const trackedPosId of Object.keys(engineState.positionOpenedAt)) {
    if (!activePosIdSet.has(trackedPosId)) {
      delete engineState.positionOpenedAt[trackedPosId];
    }
  }
  for (const pos of positions) {
    if (!pos.id) continue;
    if (!engineState.positionOpenedAt[pos.id]) {
      const parsedOpenMs = pos.openTime ? Date.parse(pos.openTime) : NaN;
      engineState.positionOpenedAt[pos.id] =
        Number.isFinite(parsedOpenMs) && parsedOpenMs > 0 && parsedOpenMs <= now ? parsedOpenMs : now;
    }
  }

  // Detect newly activated positions (Pending Order -> Active Position)
  if (engineState.hasSyncedOnce) {
    for (const pos of positions) {
      const wasOpen = engineState.prevOpenPositions.some((p) => p.id && p.id === pos.id);
      if (!wasOpen) {
        newlyActivatedPositions.push(pos);
        audioEvents.orderFilled = true;
      }
    }
  }

  // 3. IDR Compounding Lot Adaptif Berbasis SALDO EXNESS LIVE + AI Setup A+ Audit (Risk Cap Fleksibel) + DST Session Clock
  const serverSessionClock = getServerGlobalSessionClock(new Date(now));
  const liveCapital = resolveLiveCompoundingCapital({
    accountBalance: accountData.balance,
    accountEquity: accountData.equity,
    currency: accountData.currency,
    usdIdrRate: usdIdr,
    fallbackBaseBalanceIdr: baseBalanceIdr,
  });
  const liveEquityIdr = liveCapital.liveBalanceIdr;
  const scale = computeIdrLotSizeBackend(liveEquityIdr, baseBalanceIdr);
  let scoutRelayEvent: ScoutRelayEvent | null = null;
  let flipVetoEvent: FlipVetoEvent | null = null;
  let liveLotAudit: AdaptiveLotAuditSnapshot = computeServerAdaptiveLotAudit({
    equityIdr: liveEquityIdr,
    manualBaseBalanceIdr: baseBalanceIdr,
    capitalSource: liveCapital.source,
    rawExnessBalance: liveCapital.rawBalance,
    rawExnessCurrency: liveCapital.currency,
    plan: latestSyncedCompoundingPlan,
    effectiveSlUsd: indicators.adaptiveSlUsd,
    usdIdrRate: usdIdr,
    setupGrade: evaluateServerSetupQualityGrade({
      indicators,
      liveSpread,
      meja5: resolvedRules.teamDeskParams.meja5Risk,
    }),
    meja5: resolvedRules.teamDeskParams.meja5Risk,
    aiContext: {
      auditorCooldownActive:
        Math.max(resolvedRules.activeDirective?.cooldownUntil ?? 0, latestSyncedAuditorCooldownUntil) > now,
      sideCautionMode:
        indicators.effectiveBias === 'BULLISH'
          ? resolvedRules.teamDeskParams.meja2Buy.cautionMode
          : indicators.effectiveBias === 'BEARISH'
            ? resolvedRules.teamDeskParams.meja3Sell.cautionMode
            : 'NORMAL',
      biasAlignmentStatus: indicators.biasAlignmentStatus,
      marketStructure: indicators.marketStructure,
    },
  });
  const minStopLevel = 0.24;
  const adxPassed = Boolean(indicators.entryAllowed);

  let nextCondition = 'IDLE';
  let nextStatusLabel = 'MEMANTAU PASAR...';
  let nextActiveDesk: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 = 5;
  let lastError = '';
  let lastRawResponse = '';

  // 4. DETECT CLOSED POSITIONS -> SYNC EXNESS DEAL HISTORY + BALANCE DELTA + KONDISI 3 (FLIP PATUH AI AUDITOR, TANPA COOLDOWN PASCA CLOSE)
  const closedPositions = engineState.hasSyncedOnce
    ? engineState.prevOpenPositions.filter((prevPos) => !positions.some((curr) => curr.id && curr.id === prevPos.id))
    : [];

  if (closedPositions.length > 0) {
    const hasUnsettledDeal = closedPositions.some((cp) => {
      const d = recentClosed.find((item) => item.id && item.id === cp.id && (item.isCloseDeal || Math.abs(item.profit) > 0));
      return !d;
    });
    if (hasUnsettledDeal) {
      await new Promise((r) => setTimeout(r, 900));
      if (!metaApi) {
        const [retryDeals, retrySnap] = await Promise.all([
          fetchExnessDealsHistory({
            metaApi: false,
            host: activeAccessPoint,
            apiKey,
            secretKey,
            encodedId,
            limit: 100,
          }),
          fetchBrokerJson(
            activeAccessPoint,
            apiKey,
            secretKey,
            'GET',
            `/v1/trading/accounts/${encodedId}/snapshot`
          ),
        ]);
        if (retryDeals.ok) {
          recentClosed = normalizeClosedHistoryList(
            retryDeals.rawJson,
            100,
            accountData.currency,
            usdIdr
          );
        }
        if (retrySnap.ok && retrySnap.json?.account_state) {
          const freshBal = parseNumberFlexible(
            retrySnap.json.account_state.balance ?? retrySnap.json.account_state.account_balance
          );
          const freshEq = parseNumberFlexible(
            retrySnap.json.account_state.equity ?? retrySnap.json.account_state.account_equity
          );
          if (freshBal !== null) accountData.balance = freshBal;
          if (freshEq !== null) accountData.equity = freshEq;
        }
      } else {
        const [retryHist, retryAcc] = await Promise.all([
          fetchExnessDealsHistory({
            metaApi: true,
            host: gatewayUrl,
            apiKey,
            secretKey,
            encodedId,
            limit: 100,
            lookbackHours: 48,
          }),
          fetchBrokerJson(
            gatewayUrl,
            apiKey,
            secretKey,
            'GET',
            `/users/current/accounts/${encodedId}/account-information`
          ),
        ]);
        if (retryHist.ok) {
          recentClosed = normalizeClosedHistoryList(
            retryHist.rawJson,
            100,
            accountData.currency,
            usdIdr
          );
        }
        if (retryAcc.ok && retryAcc.json) {
          const p2 = retryAcc.json?.data || retryAcc.json?.account || retryAcc.json?.result || retryAcc.json;
          const freshBal = parseNumberFlexible(p2?.balance ?? p2?.account_balance);
          if (freshBal !== null) accountData.balance = freshBal;
        }
      }

      // Re-reconcile session targets now that settled Exness deals arrived
      const postRetryReconcile = reconcileSessionFromExnessLogs({
        activeSession: activeWitaSession,
        sessionStartMs: tickSessionStartMs,
        recentClosedDeals: recentClosed,
        openPositions: allBrokerPositions,
        accountCurrency: accountData.currency,
        usdIdrRate: usdIdr,
        isIctEntity: (item) => isRingSquadBrokerDeal(item),
        nowMs: now,
      });
      for (const rLog of postRetryReconcile.logs) {
        logs.push({
          division: rLog.division,
          message: rLog.message,
          type: rLog.type,
        });
      }
    }

    const accountBalanceDelta =
      accountData.balance !== null && engineState.lastBalanceIdr !== null
        ? accountData.balance - engineState.lastBalanceIdr
        : null;
    const accCurrencyUpper = String(accountData.currency || 'IDR').toUpperCase();

    const closedOutcomes: Array<{
      direction: 'BUY' | 'SELL';
      status: 'WIN' | 'LOSS' | 'BE';
      pnlIdr: number;
      formattedPnl: string;
    }> = [];

    for (let i = 0; i < closedPositions.length; i++) {
      const closedPos = closedPositions[i];
      if (engineState.autoClosedTimestamps[closedPos.id]) {
        delete engineState.autoClosedTimestamps[closedPos.id];
      }

      const idMatches = recentClosed.filter(
        (d) =>
          (d.positionId && d.positionId === closedPos.id) ||
          (d.id && d.id === closedPos.id) ||
          (d.orderId && d.orderId === closedPos.id)
      );
      const closeIdMatches = idMatches.filter(
        (d) => d.isCloseDeal || Math.abs(Number(d.profitIdr ?? d.profit ?? 0)) > 0
      );
      const matchedDeal =
        closeIdMatches[0] ||
        idMatches[0] ||
        recentClosed.find(
          (d) =>
            Math.abs(d.openPrice - closedPos.openPrice) < 0.8 &&
            Math.abs((d.volume || 0.01) - (closedPos.volume || 0.01)) < 0.005
        );

      // Sum ALL close deals for the same positionId (handles partial TP + final close cleanly!)
      let summedDealPnlIdr: number | null = null;
      if (closeIdMatches.length > 0) {
        const seenSubKeys = new Set<string>();
        let accSumIdr = 0;
        for (const dm of closeIdMatches) {
          const sk = String(dm.dealId || `${dm.id}:${dm.closedAtMs}:${dm.profit}`);
          if (seenSubKeys.has(sk)) continue;
          seenSubKeys.add(sk);
          accSumIdr +=
            typeof dm.profitIdr === 'number' && Number.isFinite(dm.profitIdr)
              ? Math.round(dm.profitIdr)
              : convertSessionDealAmountToIdr(Number(dm.profit ?? 0), accCurrencyUpper, usdIdr);
        }
        summedDealPnlIdr = Math.round(accSumIdr);
      } else if (matchedDeal) {
        summedDealPnlIdr =
          typeof matchedDeal.profitIdr === 'number' && Number.isFinite(matchedDeal.profitIdr)
            ? Math.round(matchedDeal.profitIdr)
            : convertSessionDealAmountToIdr(Number(matchedDeal.profit ?? 0), accCurrencyUpper, usdIdr);
      }

      const closePrice =
        matchedDeal && matchedDeal.closePrice > 0
          ? matchedDeal.closePrice
          : closedPos.currentPrice && closedPos.currentPrice > 0
          ? closedPos.currentPrice
          : closedPos.direction === 'BUY'
          ? liveBid
          : liveAsk;

      let pnlIdrResolved: number | null =
        summedDealPnlIdr !== null && Math.abs(summedDealPnlIdr) > 0 ? summedDealPnlIdr : null;
      let syncSource =
        pnlIdrResolved !== null ? 'Synced Deal History' : 'Exness Close';

      if (
        pnlIdrResolved === null &&
        closedPositions.length === 1 &&
        accountBalanceDelta !== null &&
        Math.abs(accountBalanceDelta) >= 1
      ) {
        pnlIdrResolved = convertSessionDealAmountToIdr(accountBalanceDelta, accCurrencyUpper, usdIdr);
        syncSource = 'Synced Balance Delta';
      }

      if (
        pnlIdrResolved === null &&
        Number.isFinite(closedPos.profit) &&
        Math.abs(Number(closedPos.profit)) > 0
      ) {
        pnlIdrResolved = convertSessionDealAmountToIdr(Number(closedPos.profit), accCurrencyUpper, usdIdr);
        syncSource = 'Synced Position Snapshot';
      }

      const isTrailingProfitSl =
        (closedPos.direction === 'BUY' && closedPos.sl > closedPos.openPrice + 0.05) ||
        (closedPos.direction === 'SELL' && closedPos.sl > 0 && closedPos.sl < closedPos.openPrice - 0.05);

      const lotUsed = Math.max(0.01, Number(closedPos.volume) || scale.lotSize || 0.01);
      if (pnlIdrResolved === null && isTrailingProfitSl) {
        const lockedPrice =
          closedPos.direction === 'BUY'
            ? Math.max(closePrice, closedPos.sl)
            : Math.min(closePrice, closedPos.sl);
        const estUsd = Math.max(
          0.01,
          (closedPos.direction === 'BUY'
            ? lockedPrice - closedPos.openPrice
            : closedPos.openPrice - lockedPrice) *
            lotUsed *
            100
        );
        pnlIdrResolved = Math.round(estUsd * usdIdr);
        syncSource = 'Estimasi SL+ Profit';
      }

      const pnlIdr = pnlIdrResolved ?? 0;
      const pnlUsd = Number((pnlIdr / usdIdr).toFixed(2));

      // Punish = SL BE (pnlIdr === 0) atau SL- (pnlIdr < 0 / mengurangi modal / loss)
      // Reward = SL+ (pnlIdr > 0 / isTrailingProfitSl -> Toast Bir!)
      const status: 'WIN' | 'LOSS' | 'BE' =
        pnlIdr > 0 || (pnlIdr >= 0 && isTrailingProfitSl)
          ? 'WIN'
          : pnlIdr < 0
          ? 'LOSS'
          : 'BE';

      if (status === 'WIN') {
        audioEvents.tradeWin = true;
        engineState.learning.consecutiveLosses = 0;
        engineState.learning.consecutiveWins += 1;
      } else if (status === 'LOSS') {
        audioEvents.tradeLossOrCooldown = true;
        engineState.learning.consecutiveWins = 0;
        engineState.learning.consecutiveLosses += 1;
      } else {
        audioEvents.tradeLossOrCooldown = true;
        engineState.learning.consecutiveWins = 0;
      }
      // Target ADX(H4) selalu mengikuti aturan AI Auditor sesi aktif (tanpa override otomatis +/-)
      engineState.learning.currentAdxThreshold = activeSessionCfg.adxH4;

      const slDist = Math.abs(closedPos.openPrice - (closedPos.sl || closePrice));
      const tpDist = Math.abs(closePrice - closedPos.openPrice);
      const formattedSign = pnlIdr > 0 ? '+' : pnlIdr < 0 ? '-' : '';
      const formattedPnl = `${formattedSign}Rp ${Math.abs(pnlIdr).toLocaleString('id-ID')}`;
      const outcomeTag =
        status === 'WIN' ? 'REWARD (SL+ PROFIT)' : status === 'BE' ? 'PUNISH (SL BE)' : 'PUNISH (SL- LOSS)';

      closedOutcomes.push({
        direction: closedPos.direction,
        status,
        pnlIdr,
        formattedPnl,
      });

      const peakDist = engineState.peakProfitUsdByPosId[closedPos.id] ?? 0;
      let closedCapturePct: number | undefined;
      if (peakDist >= 0.8) {
        const realizedDist =
          closedPos.direction === 'BUY'
            ? closePrice - closedPos.openPrice
            : closedPos.openPrice - closePrice;
        const capturePct = Math.max(0, Math.min(100, Math.round((realizedDist / peakDist) * 100)));
        closedCapturePct = capturePct;
        if (closedPos.direction === 'BUY') {
          teamOpsCounters.buyRunnerCaptureSum += capturePct;
          teamOpsCounters.buyRunnerCaptureCount += 1;
        } else {
          teamOpsCounters.sellRunnerCaptureSum += capturePct;
          teamOpsCounters.sellRunnerCaptureCount += 1;
        }
        teamOpsCounters.updatedAt = new Date().toISOString();
      }
      engineState.recentSlOutcomes = [
        ...(engineState.recentSlOutcomes || []),
        {
          direction: closedPos.direction,
          status,
          pnlIdr,
          ...(closedCapturePct !== undefined ? { capturePct: closedCapturePct } : {}),
          at: now,
        },
      ].slice(-10);
      delete engineState.peakProfitUsdByPosId[closedPos.id];
      delete engineState.partialTpTakenByPosId[closedPos.id];

      closedRecords.push({
        id: `OCO-${Date.now()}-${i}`,
        positionId: closedPos.id,
        date: new Date().toISOString().replace('T', ' ').slice(0, 16),
        direction: closedPos.direction,
        orderType: 'OCO_ENGINE',
        entry: Number(closedPos.openPrice.toFixed(2)),
        sl: Number((closedPos.sl > 0 ? closedPos.sl : closedPos.openPrice).toFixed(2)),
        tp: Number((closedPos.tp > 0 ? closedPos.tp : closePrice).toFixed(2)),
        closePrice: Number(closePrice.toFixed(2)),
        slDistanceUsd: Number(slDist.toFixed(2)),
        tpDistanceUsd: Number(tpDist.toFixed(2)),
        rrRatio: slDist > 0 ? Number((tpDist / slDist).toFixed(2)) : 0,
        lotSize: lotUsed,
        status,
        pnlUsd,
        pnlIdr,
        notes: `[${outcomeTag}] ${syncSource}: ${closedPos.direction} @ $${closedPos.openPrice.toFixed(2)} -> Close $${closePrice.toFixed(2)}`,
        divisionRef: 'Divisi 6 Auto-Journal',
        triggeredAt: new Date().toISOString(),
      });

      recordTeamClosedTradePnlIdr({
        team: 'oco',
        positionId: closedPos.id,
        pnlIdr,
        activeSession: activeWitaSession,
        nowMs: now,
        allowUpdateIfSettled: syncSource === 'Synced Deal History',
      });

      logs.push({
        division: '[6. JURNAL]',
        message: `[${outcomeTag}] Posisi ${closedPos.direction} tertutup (${status}) | Close $${closePrice.toFixed(2)} | PnL Exness: ${formattedPnl} | Aturan AI Auditor (${activeWitaSession}): ADX(H4) ${formatAdxOp(postTickResolved.activeAdxOperator)}${activeSessionCfg.adxH4}${status === 'WIN' ? ' | Reward: Semua Agen Toast Bir!' : ''}`,
        type: status === 'WIN' ? 'success' : status === 'LOSS' ? 'error' : 'warning',
      });
      toasts.push({
        type: status === 'WIN' ? 'TP' : status === 'LOSS' ? 'SL' : 'WARN',
        message: `${outcomeTag}: ${closedPos.direction}`,
        subMessage: `Close $${closePrice.toFixed(2)} · PnL Exness: ${formattedPnl}`,
        tag: status === 'WIN' ? '[REWARD // TOAST BIR 🍺]' : `[PUNISH // ${status === 'BE' ? 'SL BE' : 'SL-'}]`,
      });
    }

    // Tidak ada lagi cooling down setelah close posisi!
    if (positions.length === 0) {
      if (pendingOrders.length > 0) {
        const closeCancelTargets = [...pendingOrders];
        const closeCancelResults = await Promise.all(
          closeCancelTargets.map((po) => cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, po.id))
        );
        const cancelledCloseSet = new Set<string>();
        closeCancelResults.forEach((cr, idx) => {
          const po = closeCancelTargets[idx];
          if (cr.ok) {
            cancelledCloseSet.add(po.id);
            cancelledPendingIds.push(po.id);
            delete engineState.pendingOrderTimestamps[po.id];
            removeOrderFromActivePendingConfig(engineState, po.id);
          }
        });
        pendingOrders = pendingOrders.filter((po) => !cancelledCloseSet.has(po.id));
        if (pendingOrders.length === 0) {
          engineState.lastOcoPlacedAt = 0;
          engineState.pendingOcoBias = undefined;
          engineState.activePendingConfig = null;
        }
      }

      const lastOutcome = closedOutcomes[closedOutcomes.length - 1];
      const postCloseOcoTargetCheck = evaluateTeamSessionTarget({
        team: 'oco',
        floatingPnlIdr: 0,
        activeSession: activeWitaSession,
        nowMs: now,
      });
      if (postCloseOcoTargetCheck.lockAlertLog) {
        logs.push({
          division: postCloseOcoTargetCheck.lockAlertLog.division,
          message: postCloseOcoTargetCheck.lockAlertLog.message,
          type: postCloseOcoTargetCheck.lockAlertLog.type,
        });
      }
      const shouldStartBrainstormMeeting =
        !postCloseOcoTargetCheck.locked &&
        lastOutcome &&
        (lastOutcome.status === 'BE' || lastOutcome.status === 'LOSS');

      const activeTeamParams = postTickResolved.teamDeskParams;
      recordTeamSpreadSample(liveSpread);
      const refreshedLiveCapital = resolveLiveCompoundingCapital({
        accountBalance: accountData.balance,
        accountEquity: accountData.equity,
        currency: accountData.currency,
        usdIdrRate: usdIdr,
        fallbackBaseBalanceIdr: baseBalanceIdr,
      });

      if (!shouldStartBrainstormMeeting) {
        teamOpsCounters.consecutiveFlipCount = 0;
        // SL+ (Reward / Profit): Tidak rapat & tidak Flip — lanjut cek/siapkan OCO Searah Bias!
        logs.push({
          division: '[4. FLIP TRIGGER]',
          message: `[REWARD SL+] Posisi ${lastOutcome?.direction || ''} ditutup PROFIT (${lastOutcome?.formattedPnl || 'SL+'}). Meja 4 TIDAK Flip & langsung lanjut tanpa rapat jeda.`,
          type: 'success',
        });
      } else {
        // SL BE atau SL-: TIDAK ADA LAGI PUSH-UP -> Semua Agent AI berkumpul di Ruang Rapat 30 detik (Jeda OCO & FLIP 30s)
        const meetingLotAudit = computeServerAdaptiveLotAudit({
          equityIdr: refreshedLiveCapital.liveBalanceIdr,
          manualBaseBalanceIdr: baseBalanceIdr,
          capitalSource: refreshedLiveCapital.source,
          rawExnessBalance: refreshedLiveCapital.rawBalance,
          rawExnessCurrency: refreshedLiveCapital.currency,
          plan: latestSyncedCompoundingPlan,
          effectiveSlUsd: effectiveIndicators.adaptiveSlUsd,
          usdIdrRate: usdIdr,
          setupGrade: evaluateServerSetupQualityGrade({
            indicators: effectiveIndicators,
            liveSpread,
            meja5: activeTeamParams.meja5Risk,
          }),
          meja5: activeTeamParams.meja5Risk,
          aiContext: {
            auditorCooldownActive: activeAuditorCooldownUntil > now,
            sideCautionMode: 'NORMAL',
            biasAlignmentStatus: effectiveIndicators.biasAlignmentStatus,
            marketStructure: effectiveIndicators.marketStructure,
          },
        });
        liveLotAudit = meetingLotAudit;

        const newMeeting = createPostLossMeetingSession({
          now,
          outcome: {
            direction: lastOutcome.direction,
            status: lastOutcome.status === 'BE' ? 'BE' : 'LOSS',
            pnlIdr: lastOutcome.pnlIdr,
            formattedPnl: lastOutcome.formattedPnl,
          },
          indicators: effectiveIndicators,
          teamParams: activeTeamParams,
          lotAudit: meetingLotAudit,
          liveExnessCapital: refreshedLiveCapital,
          liveSpread,
          activeSession: activeWitaSession,
        });
        engineState.meetingSession = newMeeting;
        latestMeetingSession = newMeeting;
        if (effectiveIndicators.downTopFlip.proactiveScout) {
          effectiveIndicators.downTopFlip = {
            ...effectiveIndicators.downTopFlip,
            proactiveScout: {
              ...effectiveIndicators.downTopFlip.proactiveScout,
              auditorVerdict: 'HELD_MEETING_OR_COOLDOWN',
              auditorReason: `Ditahan sementara karena Ruang Rapat Brainstorming 30s (${newMeeting.triggerLabel}) sedang berlangsung.`,
            },
          };
        }

        const oppDir = newMeeting.pendingFlipDirection || (lastOutcome.direction === 'BUY' ? 'SELL' : 'BUY');
        nextCondition = 'PAUSED_MEETING';
        nextActiveDesk = 7;
        nextStatusLabel = `RUANG RAPAT BRAINSTORMING 30s (${newMeeting.triggerLabel}) · JEDA OCO & FLIP`;
        engineState.lastFlipInfo = `JEDA RAPAT 30s (${newMeeting.triggerLabel}) -> Evaluasi Down-Top FLIP ${oppDir} usai brainstorming`;

        logs.push({
          division: '[7. AI AUDITOR]',
          message: `[RUANG RAPAT 30 DETIK DIMULAI · ${newMeeting.triggerLabel}] Semua 6 Agent AI + AI Indicator berkumpul di Ruang Rapat (di atas ruang AI Indicator) untuk brainstorming kesalahan ${lastOutcome.direction} (${lastOutcome.formattedPnl}). OCO & FLIP dijeda 30 detik hingga perintah baru diterbitkan.`,
          type: 'cyber',
        });
        logs.push({
          division: '[6. JURNAL & LAPORAN]',
          message: newMeeting.aiSynthesis,
          type: 'info',
        });
        toasts.push({
          type: 'WARN',
          message: `RUANG RAPAT 30 DETIK (${newMeeting.triggerLabel})`,
          subMessage: `Semua Agent AI brainstorming di Ruang Rapat atas. OCO & FLIP dijeda 30s untuk perintah lebih akurat.`,
          tag: '[MEJA 7 // RUANG RAPAT]',
        });

        engineState.prevOpenPositions = positions;
        engineState.hasSyncedOnce = true;
        if (accountData.balance !== null) {
          engineState.lastBalanceIdr = accountData.balance;
        }

        const meetingCompliance = buildDeskCommandComplianceMatrix({
          indicators: effectiveIndicators,
          teamParams: activeTeamParams,
          lotAudit: liveLotAudit,
          liveExnessCapital: refreshedLiveCapital,
          meetingSession: newMeeting,
          liveSpread,
          activeSession: activeWitaSession,
          activePendingConfig: engineState.activePendingConfig,
          lastValidationResult: engineState.lastValidationResult ?? null,
        });

        return res.json({
          success: true,
          gatewayUrl,
          accessPoint: activeAccessPoint,
          gatewayDiagnostic,
          account: accountData,
          quote: { bid: liveBid, ask: liveAsk, spread: liveSpread },
          indicators: {
            ...effectiveIndicators,
            currentAdxThreshold: engineState.learning.currentAdxThreshold,
            consecutiveWins: engineState.learning.consecutiveWins,
            consecutiveLosses: engineState.learning.consecutiveLosses,
          },
          positions,
          pendingOrders,
          placedPendingOrders,
          newlyActivatedPositions,
          cancelledPendingIds,
          closedRecords,
          recentClosed,
          brokerCashflows,
          usdIdr,
          logs,
          toasts,
          alertPulse,
          audioEvents,
          engine: {
            condition: nextCondition,
            statusLabel: nextStatusLabel,
            activeDesk: nextActiveDesk,
            activeSession: activeWitaSession,
            activeSessionParams: activeSessionCfg,
            activeOrderMode: postTickResolved.activeOrderMode,
            sessionOrderModes: postTickResolved.sessionOrderModes,
            activeAdxOperator: postTickResolved.activeAdxOperator,
            sessionAdxOperators: postTickResolved.sessionAdxOperators,
            activeBiasMandate: postTickResolved.activeBiasMandate,
            sessionBiasMandates: postTickResolved.sessionBiasMandates,
            effectiveBias: effectiveIndicators.effectiveBias,
            biasAlignmentStatus: effectiveIndicators.biasAlignmentStatus,
            priorityLeg: effectiveIndicators.priorityLeg,
            ocoBracketPairLabel: effectiveIndicators.ocoBracketPairLabel,
            limitLegDistanceUsd: effectiveIndicators.limitLegDistanceUsd,
            stopLegDistanceUsd: effectiveIndicators.stopLegDistanceUsd,
            adaptiveSlUsd: effectiveIndicators.adaptiveSlUsd,
            adaptiveSlTierLabel: effectiveIndicators.adaptiveSlTierLabel,
            lotSize: liveLotAudit.finalLot,
            nextScaleTargetIdr: scale.nextTargetBalanceIdr,
            adxPassed: Boolean(effectiveIndicators.entryAllowed),
            entryAllowed: effectiveIndicators.entryAllowed,
            flipsLastHour: engineState.flipTimestamps.length,
            flipTimestamps: engineState.flipTimestamps,
            cooldownUntil: activeAuditorCooldownUntil,
            auditorCooldownUntil: activeAuditorCooldownUntil,
            lastBeStatus: engineState.lastBeStatus,
            lastTrailStatus: engineState.lastTrailStatus,
            lastFlipInfo: engineState.lastFlipInfo,
            lastError,
            lastRawResponse,
            precision: effectiveIndicators.precision,
            marketStructure: effectiveIndicators.marketStructure,
            pullbackReversal: effectiveIndicators.pullbackReversal,
            liquiditySweep: effectiveIndicators.liquiditySweep,
            downTopFlip: effectiveIndicators.downTopFlip,
            sharpBrief: effectiveIndicators.sharpBrief,
            liveExnessCapital: refreshedLiveCapital,
            meetingSession: newMeeting,
            deskCompliance: meetingCompliance,
            profitRuntime: engineState.profitRuntime,
            sessionClock: serverSessionClock,
            sessionBiasFilter: effectiveIndicators.sessionBiasFilter,
            lotAudit: liveLotAudit,
            sessionTargets: getDualSessionTargetSnapshot(activeWitaSession, now),
            witaTimeLabel: wita.displayLabel,
          },
        });
      }
    }
  }

  engineState.prevOpenPositions = positions;
  engineState.hasSyncedOnce = true;

  // 4A. TIM OCO INDEPENDENT SESSION TARGET GUARD (-Rp 250.000 / +Rp 500.000) + FORCE CLOSE + STAY AWAKE
  const calcOcoPosPnlIdr = (pos: any): number => {
    const rawProfit = Number(pos?.profit ?? pos?.profitUsd ?? 0);
    if (!Number.isFinite(rawProfit)) return 0;
    const cur = String(accountData.currency || 'IDR').toUpperCase();
    const rate = Math.max(1000, Number(usdIdr) || 15850);
    if (cur === 'IDR') return Math.round(rawProfit);
    if (cur === 'USC' || cur === 'CENT') return Math.round((rawProfit / 100) * rate);
    return Math.round(rawProfit * rate);
  };
  const ocoFloatingIdrNow = positions
    .filter((p) => !isRingSquadBrokerPosition(p))
    .reduce((sum, p) => sum + calcOcoPosPnlIdr(p), 0);

  const ocoSessionTargetEval = evaluateTeamSessionTarget({
    team: 'oco',
    floatingPnlIdr: ocoFloatingIdrNow,
    activeSession: activeWitaSession,
    nowMs: now,
  });
  let ocoSessionLocked = ocoSessionTargetEval.locked;

  if (ocoSessionTargetEval.lockAlertLog) {
    logs.push({
      division: ocoSessionTargetEval.lockAlertLog.division,
      message: ocoSessionTargetEval.lockAlertLog.message,
      type: ocoSessionTargetEval.lockAlertLog.type,
    });
    toasts.push({
      type: ocoSessionTargetEval.lockReason === 'PROFIT_TARGET' ? 'TP' : 'SL',
      message: `SESSION LOCK TIM OCO (${activeWitaSession})`,
      subMessage:
        ocoSessionTargetEval.lockReason === 'PROFIT_TARGET'
          ? `Target Profit Sesi tercapai (${ocoSessionTargetEval.teamSnapshot.sessionPnL >= 0 ? '+' : ''}Rp ${ocoSessionTargetEval.teamSnapshot.sessionPnL.toLocaleString('id-ID')}) · Mode Stay Awake aktif.`
          : `Limit Loss Sesi tersentuh (Rp ${ocoSessionTargetEval.teamSnapshot.sessionPnL.toLocaleString('id-ID')}) · Force Close & Blokir Eksekusi.`,
      tag: '[SESSION LOCK · TIM OCO]',
    });
  }

  if (ocoSessionLocked) {
    // 1) Batalkan semua Pending Order Tim OCO yang belum tersentuh
    if (pendingOrders.length > 0) {
      const lockCancelTargets = [...pendingOrders];
      const lockCancelResults = await Promise.all(
        lockCancelTargets.map((po) => cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, po.id))
      );
      const cancelledLockSet = new Set<string>();
      lockCancelResults.forEach((cr, idx) => {
        const po = lockCancelTargets[idx];
        if (cr.ok) {
          cancelledLockSet.add(po.id);
          cancelledPendingIds.push(po.id);
          delete engineState.pendingOrderTimestamps[po.id];
          removeOrderFromActivePendingConfig(engineState, po.id);
        }
      });
      if (cancelledLockSet.size > 0) {
        pendingOrders = pendingOrders.filter((po) => !cancelledLockSet.has(po.id));
        if (pendingOrders.length === 0) {
          engineState.lastOcoPlacedAt = 0;
          engineState.pendingOcoBias = undefined;
          engineState.activePendingConfig = null;
          persistAccountActivePendingConfig(accountId, null);
        }
        logs.push({
          division: '[SESSION LOCK · OCO]',
          message: `Session Lock aktif -> ${cancelledLockSet.size} Pending Order Tim OCO dibatalkan otomatis.`,
          type: 'warning',
        });
      }
    }

    // 2) Force Close (Market Close) semua posisi berjalan Tim OCO (baik saat Limit Loss maupun Target Profit — terisolasi dari Tim ICT!)
    const ocoOpenToForceClose = positions.filter((p) => !isRingSquadBrokerPosition(p));
    if (ocoOpenToForceClose.length > 0) {
      for (const pos of ocoOpenToForceClose) {
        const estPnlIdr = calcOcoPosPnlIdr(pos);
        const fcRes = await closeBrokerPositionBackend(gatewayUrl, apiKey, secretKey, accountId, pos.id);
        if (fcRes.ok) {
          engineState.autoClosedTimestamps[pos.id] = now;
          recordTeamClosedTradePnlIdr({
            team: 'oco',
            positionId: pos.id,
            pnlIdr: estPnlIdr,
            activeSession: activeWitaSession,
            nowMs: now,
          });
          positions = positions.filter((p) => p.id !== pos.id);
          const idxAll = allBrokerPositions.findIndex((p) => p.id === pos.id);
          if (idxAll >= 0) allBrokerPositions.splice(idxAll, 1);
          logs.push({
            division: '[SESSION LOCK · OCO]',
            message: `FORCE CLOSE POSISI TIM OCO ${pos.direction} #${pos.id} (${ocoSessionTargetEval.lockReason === 'PROFIT_TARGET' ? 'TARGET PROFIT' : 'LIMIT LOSS'} · Est. ${estPnlIdr >= 0 ? '+' : ''}Rp ${estPnlIdr.toLocaleString('id-ID')}). Posisi Tim ICT tetap terisolasi.`,
            type: ocoSessionTargetEval.lockReason === 'PROFIT_TARGET' ? 'success' : 'error',
          });
        } else {
          logs.push({
            division: '[SESSION LOCK · OCO]',
            message: `Force Close Tim OCO #${pos.id} tertunda (${fcRes.error || 'broker sibuk'}) — dicoba ulang siklus berikutnya.`,
            type: 'error',
          });
        }
      }
      engineState.prevOpenPositions = positions;
      evaluateTeamSessionTarget({
        team: 'oco',
        floatingPnlIdr: positions
          .filter((p) => !isRingSquadBrokerPosition(p))
          .reduce((sum, p) => sum + calcOcoPosPnlIdr(p), 0),
        activeSession: activeWitaSession,
        nowMs: now,
      });
    }

    // 3) Mode STAY AWAKE: Tetap hitung data pasar (ADX H4/M15/M1, DMS, ATR) & catat ke Meja 7 (AI Auditor) + Log CCTV
    const ocoSignalSummary = effectiveIndicators.entryAllowed
      ? `${effectiveIndicators.effectiveBias} ${effectiveIndicators.ocoBracketPairLabel} (Skor 6-TF ${effectiveIndicators.topDown?.totalScore ?? 0}/100 · Lot ${liveLotAudit.finalLot.toFixed(2)})`
      : `${effectiveIndicators.effectiveBias} WAIT (Skor 6-TF ${effectiveIndicators.topDown?.totalScore ?? 0}/100)`;
    const ocoStayLog = recordTeamStayAwakeTick({
      team: 'oco',
      activeSession: activeWitaSession,
      spotPrice: Number(((liveBid + liveAsk) / 2).toFixed(2)),
      adxH4:
        effectiveIndicators.topDown?.timeframes?.find((t) => t.tf === 'H4')?.adx ??
        effectiveIndicators.adx14 ??
        0,
      adxM15:
        effectiveIndicators.topDown?.timeframes?.find((t) => t.tf === 'M15')?.adx ??
        effectiveIndicators.adxM15 ??
        effectiveIndicators.adx14 ??
        0,
      adxM1:
        effectiveIndicators.topDown?.timeframes?.find((t) => t.tf === 'M1')?.adx ??
        effectiveIndicators.adxM1 ??
        0,
      dmsBias: effectiveIndicators.dmsBias,
      diDiff: effectiveIndicators.diDiff,
      atrM15: effectiveIndicators.atrVolatilitySynergy?.atrM15 ?? 0,
      proposedSignal: ocoSignalSummary,
      nowMs: now,
    });
    if (ocoStayLog.emittedLog) {
      logs.push({
        division: ocoStayLog.emittedLog.division,
        message: ocoStayLog.emittedLog.message,
        type: ocoStayLog.emittedLog.type,
      });
    }
    nextCondition = 'SESSION_LOCKED_STAY_AWAKE';
    nextActiveDesk = 7;
    nextStatusLabel = `${STAY_AWAKE_STATUS_LABEL} · ${ocoSessionTargetEval.lockReason === 'PROFIT_TARGET' ? 'TARGET SESI TERCAPAI' : 'LIMIT LOSS SESI'}`;
  }

  // 4B. CEK STATUS RUANG RAPAT 30 DETIK (Jeda OCO & FLIP saat aktif; Evaluasi Down-Top FLIP begitu 30s selesai!)
  let postMeetingFlipExecuted = false;
  if (!ocoSessionLocked && engineState.meetingSession && engineState.meetingSession.active) {
    if (now < engineState.meetingSession.endsAt) {
      const remMeetingSec = Math.max(1, Math.ceil((engineState.meetingSession.endsAt - now) / 1000));
      engineState.meetingSession = {
        ...engineState.meetingSession,
        remainingSec: remMeetingSec,
      };
      latestMeetingSession = engineState.meetingSession;

      // Cancel any stray pending orders while meeting pause is active
      if (positions.length === 0 && pendingOrders.length > 0) {
        const ordersToCancel = [...pendingOrders];
        const cancelResults = await Promise.all(
          ordersToCancel.map((po) => cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, po.id))
        );
        const cancelledSet = new Set<string>();
        cancelResults.forEach((cr, idx) => {
          if (cr.ok) {
            cancelledSet.add(ordersToCancel[idx].id);
            cancelledPendingIds.push(ordersToCancel[idx].id);
            delete engineState.pendingOrderTimestamps[ordersToCancel[idx].id];
            removeOrderFromActivePendingConfig(engineState, ordersToCancel[idx].id);
          }
        });
        if (cancelledSet.size > 0) {
          pendingOrders = pendingOrders.filter((po) => !cancelledSet.has(po.id));
          if (pendingOrders.length === 0) {
            engineState.lastOcoPlacedAt = 0;
            engineState.pendingOcoBias = undefined;
            engineState.activePendingConfig = null;
          }
        }
      }

      if (positions.length === 0) {
        nextCondition = 'PAUSED_MEETING';
        nextActiveDesk = 7;
        nextStatusLabel = `RUANG RAPAT 30s (${remMeetingSec}s) · JEDA OCO & FLIP`;
        logs.push({
          division: '[7. AI AUDITOR]',
          message: `[RUANG RAPAT AKTIF · ${remMeetingSec}s] Semua Agent AI sedang brainstorming di Ruang Rapat atas. Meja 1 (OCO) & Meja 4 (FLIP) menunggu arahan pasca-rapat.`,
          type: 'info',
        });
      }
    } else {
      // 30-second meeting finished -> finalize directive & evaluate Meja 4 Down-Top ADX + CHoCH/MSS / Liquidity Sweep FLIP!
      const finishedMeeting: MeetingRoomSessionState = {
        ...engineState.meetingSession,
        active: false,
        remainingSec: 0,
        completedAt: now,
      };
      engineState.meetingSession = finishedMeeting;
      latestMeetingSession = finishedMeeting;

      logs.push({
        division: '[7. AI AUDITOR]',
        message: `[RAPAT 30S SELESAI] ${finishedMeeting.aiSynthesis}`,
        type: 'cyber',
      });

      // Pembelajaran berkelanjutan otomatis: catat/perbarui pelajaran SL- ke Playbook jangka panjang Meja 7
      if (finishedMeeting.triggerLabel === 'SL-') {
        const lessonDeskId: TeamLessonDeskScope =
          finishedMeeting.triggerDirection === 'BUY' ? 'MEJA_2' : 'MEJA_3';
        const lessonNowIso = new Date(now).toISOString();
        const patternKey = `SL- ${finishedMeeting.triggerDirection} Sesi ${activeWitaSession}`.toLowerCase();
        const existingIdx = teamLongTermLessons.findIndex(
          (l) =>
            l.deskId === lessonDeskId &&
            l.session === activeWitaSession &&
            l.mistakePattern.toLowerCase().includes(patternKey)
        );
        if (existingIdx >= 0) {
          const prevLesson = teamLongTermLessons[existingIdx];
          teamLongTermLessons[existingIdx] = {
            ...prevLesson,
            occurrences: prevLesson.occurrences + 1,
            rootCause: String(finishedMeeting.mistakeSummary || prevLesson.rootCause).slice(0, 220),
            correctiveRule: String(finishedMeeting.aiSynthesis || prevLesson.correctiveRule).slice(0, 220),
            severity: 'HIGH',
            status: 'ACTIVE',
            lastVerifiedAt: lessonNowIso,
          };
        } else {
          const autoLesson: TeamLessonRecord = {
            id: `LSN-MEET-${now}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            deskId: lessonDeskId,
            session: activeWitaSession,
            mistakePattern: `SL- ${finishedMeeting.triggerDirection} Sesi ${activeWitaSession} (${finishedMeeting.triggerPnlFormatted})`,
            rootCause: String(
              finishedMeeting.mistakeSummary || 'Posisi terkena SL- akibat struktur/momentum berbalik.'
            ).slice(0, 220),
            correctiveRule: String(
              finishedMeeting.aiSynthesis || 'Perketat konfirmasi ADX/DSM dan cek potensi FLIP Meja 4 sebelum entry ulang.'
            ).slice(0, 220),
            severity: 'HIGH',
            occurrences: 1,
            status: 'ACTIVE',
            createdAt: lessonNowIso,
            lastVerifiedAt: lessonNowIso,
          };
          teamLongTermLessons = [autoLesson, ...teamLongTermLessons].slice(0, 24);
        }
        savePersistedAuditorSharedState();
      }

      const pendingFlipDir = finishedMeeting.pendingFlipDirection;
      finishedMeeting.pendingFlipDirection = null;
      const activeTeamParamsPostMeet = postTickResolved.teamDeskParams;

      if (
        pendingFlipDir &&
        positions.length === 0 &&
        activeAuditorCooldownUntil <= now &&
        activeTeamParamsPostMeet.meja4Flip.flipEnabled &&
        teamOpsCounters.consecutiveFlipCount < activeTeamParamsPostMeet.meja4Flip.maxConsecutiveFlips
      ) {
        cachedAdxSnapshot.expiresAt = 0;
        const flipIndicators = await fetchM15IndicatorsSnapshot(
          activeSessionCfg.adxH4,
          activeSessionCfg,
          postTickResolved.activeOrderMode,
          postTickResolved.activeAdxOperator,
          postTickResolved.activeBiasMandate,
          (liveBid + liveAsk) / 2
        );
        effectiveIndicators = flipIndicators;
        const dtFlip = computeDownTopFlipSnapshot({
          topDown: flipIndicators.topDown,
          effectiveBias: flipIndicators.effectiveBias,
          marketStructure: flipIndicators.marketStructure,
          liquiditySweep: flipIndicators.liquiditySweep,
          pullbackReversal: flipIndicators.pullbackReversal,
          minRequiredScore: activeTeamParamsPostMeet.meja4Flip.minReversalScore,
          atrM15: cachedPrecisionBarsSnapshot.atrM15,
          forcedTargetBias: pendingFlipDir === 'BUY' ? 'BULLISH' : 'BEARISH',
        });
        const expectedFlipAllowed = pendingFlipDir === 'BUY' ? 'BUY_ONLY' : 'SELL_ONLY';
        const expectedFlipBias = pendingFlipDir === 'BUY' ? 'BULLISH' : 'BEARISH';
        // ATURAN WAJIB: FLIP Tim OCO DILARANG MELAWAN BIAS AKTIF TIM OCO (Blokir total)
        const flipMatchesActiveOcoBias =
          flipIndicators.effectiveBias !== 'HOLD' &&
          flipIndicators.effectiveBias === expectedFlipBias;
        const flipSideCautionMode =
          pendingFlipDir === 'BUY'
            ? activeTeamParamsPostMeet.meja2Buy.cautionMode
            : activeTeamParamsPostMeet.meja3Sell.cautionMode;
        const flipSidePaused = flipSideCautionMode === 'PAUSE_SIDE';
        // Hak VETO mutlak hanya di AI Indikator (Meja 5 murni menganalisis & melapor)
        const flipAiEmergencyVeto = Boolean(
          flipIndicators.atrVolatilitySynergy?.blocksNewEntry ||
            dtFlip.proactiveScout?.vetoAssessment?.isVetoed
        );
        const downTopConfirmed =
          flipMatchesActiveOcoBias &&
          dtFlip.flipReady &&
          dtFlip.flipAllowedDirection === expectedFlipAllowed &&
          dtFlip.structureTrigger !== 'NONE' &&
          !flipSidePaused &&
          !flipAiEmergencyVeto;

        if (!downTopConfirmed) {
          teamOpsCounters.flipBlockedNoReversal += 1;
          const blockReason = !flipMatchesActiveOcoBias
            ? `BLOKIR_LAWAN_BIAS: FLIP ${pendingFlipDir} (${expectedFlipBias}) melawan Bias aktif Tim OCO (${flipIndicators.effectiveBias})`
            : flipSidePaused
              ? `Sisi ${pendingFlipDir} sedang PAUSE_SIDE dari AI Indicator`
              : flipAiEmergencyVeto
                ? flipIndicators.atrVolatilitySynergy?.blockReason ||
                  dtFlip.proactiveScout?.vetoAssessment?.shortHeadline ||
                  'VETO Darurat AI Indikator'
                : dtFlip.reason;
          engineState.lastFlipInfo = `FLIP ${pendingFlipDir} PASCA-RAPAT DITAHAN -> ${blockReason}`;
          logs.push({
            division: '[7. AI INDICATOR]',
            message: `[BLOKIR FLIP PASCA-RAPAT] FLIP ${pendingFlipDir} ditahan: ${blockReason}. Menyerahkan eksekusi ke Meja 1 OCO searah Bias.`,
            type: 'warning',
          });
        } else {
          const flipM1Sl = computeScaledAdaptiveSlUsd(
            flipIndicators.adxM1,
            activeTeamParamsPostMeet.meja4Flip.flipSlScaleMult
          );
          const flipSetupGrade = evaluateServerSetupQualityGrade({
            indicators: flipIndicators,
            liveSpread,
            meja5: activeTeamParamsPostMeet.meja5Risk,
          });
          const flipLotAudit = computeServerAdaptiveLotAudit({
            equityIdr: liveEquityIdr,
            manualBaseBalanceIdr: baseBalanceIdr,
            capitalSource: liveCapital.source,
            rawExnessBalance: liveCapital.rawBalance,
            rawExnessCurrency: liveCapital.currency,
            plan: latestSyncedCompoundingPlan,
            effectiveSlUsd: flipM1Sl.slUsd,
            usdIdrRate: usdIdr,
            setupGrade: flipSetupGrade,
            meja5: activeTeamParamsPostMeet.meja5Risk,
            aiContext: {
              auditorCooldownActive: false,
              sideCautionMode: flipSideCautionMode,
              biasAlignmentStatus: 'ALIGNED',
              marketStructure: flipIndicators.marketStructure,
            },
          });
          liveLotAudit = flipLotAudit;
          const effectiveFlipLot = flipLotAudit.finalLot;
          const flipSlPriceDist = Number(Math.max(1.2, flipM1Sl.slUsd).toFixed(2));
          const flipSlPrice =
            pendingFlipDir === 'BUY'
              ? Number((liveAsk - flipSlPriceDist).toFixed(2))
              : Number((liveBid + flipSlPriceDist).toFixed(2));

          const flipRes = await placeBrokerOrderBackend(gatewayUrl, apiKey, secretKey, accountId, {
            type: pendingFlipDir,
            volume: effectiveFlipLot,
            sl: flipSlPrice,
          });
          if (flipRes.ok) {
            postMeetingFlipExecuted = true;
            engineState.flipTimestamps = [...engineState.flipTimestamps, now];
            teamOpsCounters.flipExecutedOps += 1;
            teamOpsCounters.consecutiveFlipCount += 1;
            teamOpsCounters.updatedAt = new Date().toISOString();
            audioEvents.orderFilled = true;
            nextCondition = 'KONDISI_3_FLIP_TRIGGER';
            nextActiveDesk = 4;
            nextStatusLabel = `FLIP DOWN-TOP (${dtFlip.structureTrigger}): MARKET ${pendingFlipDir} ${effectiveFlipLot.toFixed(2)} LOT`;
            engineState.lastFlipInfo = `FLIP DOWN-TOP PASCA-RAPAT -> ${pendingFlipDir} (${effectiveFlipLot.toFixed(2)} Lot · Skor ${dtFlip.downTopScore}/${dtFlip.minRequiredScore} · ${dtFlip.structureTrigger}) @ ${new Date().toLocaleTimeString('id-ID')}`;
            const flipPosId = flipRes.orderId || `FLIP-${now}`;
            engineState.positionOpenedAt[flipPosId] = now;
            newlyActivatedPositions.push({
              id: flipPosId,
              direction: pendingFlipDir,
              openPrice: pendingFlipDir === 'BUY' ? liveAsk : liveBid,
              sl: flipSlPrice,
              tp: 0,
              volume: effectiveFlipLot,
            });
            logs.push({
              division: '[4. FLIP TRIGGER]',
              message: `[KONDISI 3 · DOWN-TOP ADX M1→H4 + ${dtFlip.structureTrigger}] Pasca Rapat 30s: Eksekusi Market ${pendingFlipDir} ${effectiveFlipLot.toFixed(2)} Lot (Saldo Live Rp ${liveEquityIdr.toLocaleString('id-ID')}) | ${dtFlip.structureTriggerDetail} | SL Adaptif M1 -$${flipSlPriceDist.toFixed(2)} @ $${flipSlPrice.toFixed(2)}.`,
              type: 'success',
            });
            toasts.push({
              type: 'TRIGGER',
              message: `FLIP DOWN-TOP PASCA-RAPAT: ${pendingFlipDir}`,
              subMessage: `M1→H4 Skor ${dtFlip.downTopScore} + ${dtFlip.structureTrigger} · ${effectiveFlipLot.toFixed(2)} Lot · SL $${flipSlPrice.toFixed(2)}.`,
              tag: '[MEJA 4 // DOWN-TOP FLIP]',
            });
          } else {
            teamOpsCounters.brokerErrorCount += 1;
            lastError = flipRes.error || 'Gagal eksekusi Flip Market Order Down-Top';
            logs.push({
              division: '[4. FLIP TRIGGER]',
              message: `Gagal FLIP Down-Top ${pendingFlipDir}: ${lastError}`,
              type: 'error',
            });
          }
        }
      }
    }
  }

  // 5. CHECK SESSION LOCK, AI AUDITOR COOLDOWN GUARD & RUANG RAPAT 30S FREEZE
  const meetingPauseActive = Boolean(
    !ocoSessionLocked &&
      engineState.meetingSession?.active &&
      engineState.meetingSession.endsAt > now &&
      positions.length === 0
  );
  if (ocoSessionLocked) {
    // Tim OCO dalam mode Session Lock (Stay Awake): blokir 100% Order Baru, Pending Order, dan Modifikasi SL ke Exness
    if (effectiveIndicators.downTopFlip.proactiveScout) {
      effectiveIndicators.downTopFlip = {
        ...effectiveIndicators.downTopFlip,
        proactiveScout: {
          ...effectiveIndicators.downTopFlip.proactiveScout,
          auditorVerdict: 'HELD_MEETING_OR_COOLDOWN',
          auditorReason: `Session Lock Tim OCO aktif (${STAY_AWAKE_STATUS_LABEL}) — sinyal tetap dihitung & dicatat Meja 7 tanpa eksekusi.`,
        },
      };
    }
  } else if (postMeetingFlipExecuted) {
    // Post-meeting Down-Top FLIP just executed — skip OCO placement on this tick
  } else if (meetingPauseActive) {
    // OCO & FLIP paused during 30s Meeting Room brainstorming
    if (effectiveIndicators.downTopFlip.proactiveScout) {
      effectiveIndicators.downTopFlip = {
        ...effectiveIndicators.downTopFlip,
        proactiveScout: {
          ...effectiveIndicators.downTopFlip.proactiveScout,
          auditorVerdict: 'HELD_MEETING_OR_COOLDOWN',
          auditorReason: `Ditahan selama Ruang Rapat 30s (${engineState.meetingSession?.remainingSec ?? 0}s tersisa).`,
        },
      };
    }
  } else if (activeAuditorCooldownUntil > now) {
    if (effectiveIndicators.downTopFlip.proactiveScout) {
      effectiveIndicators.downTopFlip = {
        ...effectiveIndicators.downTopFlip,
        proactiveScout: {
          ...effectiveIndicators.downTopFlip.proactiveScout,
          auditorVerdict: 'HELD_MEETING_OR_COOLDOWN',
          auditorReason: 'Ditahan sementara karena AI Auditor Cooling Down sedang aktif.',
        },
      };
    }
    if (positions.length === 0 && pendingOrders.length > 0) {
      const ordersToCancel = [...pendingOrders];
      const cancelResults = await Promise.all(
        ordersToCancel.map((po) => cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, po.id))
      );
      const cancelledSet = new Set<string>();
      cancelResults.forEach((cr, idx) => {
        if (cr.ok) {
          cancelledSet.add(ordersToCancel[idx].id);
          cancelledPendingIds.push(ordersToCancel[idx].id);
          delete engineState.pendingOrderTimestamps[ordersToCancel[idx].id];
          removeOrderFromActivePendingConfig(engineState, ordersToCancel[idx].id);
        }
      });
      if (cancelledSet.size > 0) {
        pendingOrders = pendingOrders.filter((po) => !cancelledSet.has(po.id));
        if (pendingOrders.length === 0) {
          engineState.lastOcoPlacedAt = 0;
          engineState.pendingOcoBias = undefined;
          engineState.activePendingConfig = null;
        }
        logs.push({
          division: '[1. OCO SETUP]',
          message: `[PERINTAH AI AUDITOR] Cooling Down aktif -> ${cancelledSet.size} pending OCO Stop dibatalkan otomatis agar tidak tereksekusi selama jeda.`,
          type: 'warning',
        });
      }
    }

    const remSecTotal = Math.max(1, Math.ceil((activeAuditorCooldownUntil - now) / 1000));
    const remMm = String(Math.floor(remSecTotal / 60)).padStart(2, '0');
    const remSs = String(remSecTotal % 60).padStart(2, '0');
    nextCondition = 'PAUSED_COOLDOWN';
    nextActiveDesk = 7;
    nextStatusLabel = `AI AUDITOR COOLDOWN (${remMm}:${remSs} · MAKS 5M)`;
    logs.push({
      division: '[7. AI AUDITOR]',
      message: `OCO & FLIP menjalankan perintah Cooling Down AI Auditor (${remMm}:${remSs} lagi).`,
      type: 'warning',
    });
  } else {
    engineState.cooldownUntil = 0;

    // 6. ALL-TEAM PARAMETERIZED EXECUTION (Meja 1–6 patuh AI Auditor Meja 7)
    {
      const activeTeamParams = postTickResolved.teamDeskParams;
      recordTeamSpreadSample(liveSpread);
      const liveSetupGrade = evaluateServerSetupQualityGrade({
        indicators: effectiveIndicators,
        liveSpread,
        meja5: activeTeamParams.meja5Risk,
      });
      liveLotAudit = computeServerAdaptiveLotAudit({
        equityIdr: liveEquityIdr,
        manualBaseBalanceIdr: baseBalanceIdr,
        capitalSource: liveCapital.source,
        rawExnessBalance: liveCapital.rawBalance,
        rawExnessCurrency: liveCapital.currency,
        plan: latestSyncedCompoundingPlan,
        effectiveSlUsd: effectiveIndicators.adaptiveSlUsd,
        usdIdrRate: usdIdr,
        setupGrade: liveSetupGrade,
        meja5: activeTeamParams.meja5Risk,
        aiContext: {
          auditorCooldownActive: activeAuditorCooldownUntil > now,
          sideCautionMode:
            effectiveIndicators.effectiveBias === 'BULLISH'
              ? activeTeamParams.meja2Buy.cautionMode
              : effectiveIndicators.effectiveBias === 'BEARISH'
                ? activeTeamParams.meja3Sell.cautionMode
                : 'NORMAL',
          biasAlignmentStatus: effectiveIndicators.biasAlignmentStatus,
          marketStructure: effectiveIndicators.marketStructure,
        },
      });
      const effectiveLotSize = liveLotAudit.finalLot;
      const meja2Cfg = activeTeamParams.meja2Buy;
      const meja3Cfg = activeTeamParams.meja3Sell;
      const meja6ExpiryMs = activeTeamParams.meja6Cleaner.pendingExpiryMinutes * 60 * 1000;
      const meja6ReanalyzeMs = activeTeamParams.meja6Cleaner.reanalyzeDelaySec * 1000;

      // Isolasi Lapis 2 & 3: Meja 2 BUY, Meja 3 SELL, dan Meja 4 FLIP Tim OCO HANYA mengelola posisi milik Tim OCO (tidak pernah menyentuh posisi ICT-DMS Ring Squad)
      let buyPos = positions.find((p) => p.direction === 'BUY' && !isRingSquadBrokerPosition(p));
      let sellPos = positions.find((p) => p.direction === 'SELL' && !isRingSquadBrokerPosition(p));

      // Evaluasi real-time Meja 4 FLIP (Pure Down-Top M1–M15 -> Validasi Meja 7 AI Indikator -> Otorisasi Meja 1 OCO / Active FLIP Switch)
      const evaluateLiveProactiveScout = (
        indSnap: Omit<StopOcoSignalSnapshot, 'expiresAt'>,
        currentPendingList: any[]
      ): {
        snapshot: ProactiveFlipScoutSnapshot;
        approvedToCommandOco: boolean;
        pendingMatchesTarget: boolean;
        shouldFlipSwitchOpenPosition: boolean;
      } => {
        const dt = indSnap.downTopFlip;
        const baseScout = dt.proactiveScout;
        const topDownBias = indSnap.effectiveBias;
        const targetBias: EffectiveDirectionalBias = dt.flipReady
          ? dt.downTopBias === 'BULLISH'
            ? 'BULLISH'
            : 'BEARISH'
          : 'HOLD';
        const targetDir: 'BUY' | 'SELL' | 'NONE' = dt.flipReady
          ? dt.downTopBias === 'BULLISH'
            ? 'BUY'
            : 'SELL'
          : 'NONE';
        // Aturan Mutlak: FLIP Tim OCO DILARANG MELAWAN Bias aktif Tim OCO (termasuk saat Bias = HOLD)
        const flipOpposesActiveOcoBias =
          dt.flipReady &&
          targetBias !== 'HOLD' &&
          (topDownBias === 'HOLD' || targetBias !== topDownBias);
        const overrides6Tf = false;
        const proactiveMode: 'REVERSAL' | 'PULLBACK' | 'STANDBY' = !dt.flipReady
          ? 'STANDBY'
          : baseScout?.proactiveMode && baseScout.proactiveMode !== 'STANDBY'
            ? baseScout.proactiveMode
            : dt.flipQualificationPath === 'DEEP_PULLBACK'
              ? 'PULLBACK'
              : 'REVERSAL';
        const bracketLabel =
          targetBias === 'BULLISH'
            ? 'BUY LIMIT + BUY STOP'
            : targetBias === 'BEARISH'
              ? 'SELL LIMIT + SELL STOP'
              : 'NONE';
        const targetSidePaused =
          (targetBias === 'BULLISH' && meja2Cfg.cautionMode === 'PAUSE_SIDE') ||
          (targetBias === 'BEARISH' && meja3Cfg.cautionMode === 'PAUSE_SIDE');
        const pendingMatchesTarget =
          currentPendingList.length > 0 &&
          targetDir !== 'NONE' &&
          currentPendingList.every((po) =>
            String(po.orderType || '').toUpperCase().startsWith(targetDir)
          );
        const withinAntiChurnWindow =
          targetDir !== 'NONE' &&
          engineState.lastProactiveScoutDir === targetDir &&
          now - engineState.lastProactiveScoutOcoAt < 45_000 &&
          currentPendingList.length > 0;
        const activeOpenPos = buyPos || sellPos || null;
        const openPosAgeMs = activeOpenPos
          ? Math.max(0, now - (engineState.positionOpenedAt[activeOpenPos.id] ?? now))
          : 0;
        const hasOpposingOpenPosition = Boolean(
          (buyPos && targetDir === 'SELL') || (sellPos && targetDir === 'BUY')
        );
        const hasAlignedOpenPosition = Boolean(
          (buyPos && targetDir === 'BUY') || (sellPos && targetDir === 'SELL')
        );

        let verdict: ProactiveFlipScoutVerdict = 'STANDBY';
        let auditorReason = dt.reason;
        let approvedToCommandOco = false;
        let shouldFlipSwitchOpenPosition = false;

        const vetoAssessment =
          baseScout?.vetoAssessment ??
          evaluateFlipDangerVeto({
            proposedDirection: targetDir,
            downTopScore: dt.downTopScore,
            minRequiredScore: dt.minRequiredScore,
            topDown: indSnap.topDown,
            pullbackReversal: indSnap.pullbackReversal,
            synergy: indSnap.atrVolatilitySynergy,
            sessionClock: serverSessionClock,
            opposingWallPenalty: dt.opposingWallPenalty ?? 0,
          });

        if (!dt.flipReady || targetDir === 'NONE' || !activeTeamParams.meja4Flip.flipEnabled) {
          verdict = 'STANDBY';
          auditorReason = !activeTeamParams.meja4Flip.flipEnabled
            ? 'Meja 4 FLIP & Scout sedang dinonaktifkan oleh AI Auditor'
            : dt.reason;
        } else if (flipOpposesActiveOcoBias) {
          verdict = 'REJECTED_DANGEROUS_FLIP';
          approvedToCommandOco = false;
          shouldFlipSwitchOpenPosition = false;
          auditorReason =
            topDownBias === 'HOLD'
              ? `[BLOKIR FLIP LAWAN BIAS] FLIP ${targetBias} diblokir total karena Bias aktif Tim OCO sedang HOLD (netral).`
              : `[BLOKIR FLIP LAWAN BIAS] FLIP ${targetBias} diblokir total karena berlawanan dengan Bias aktif Tim OCO (${topDownBias}).`;
        } else if (teamOpsCounters.consecutiveFlipCount >= activeTeamParams.meja4Flip.maxConsecutiveFlips) {
          verdict = 'STANDBY';
          auditorReason = `Batas maxConsecutiveFlips (${teamOpsCounters.consecutiveFlipCount}/${activeTeamParams.meja4Flip.maxConsecutiveFlips}) tercapai — Meja 4 menahan override baru sesuai aturan Meja 7 hingga ada WIN/BE.`;
        } else if (targetSidePaused) {
          verdict = 'REJECTED_PAUSE_SIDE';
          auditorReason = `Sinyal ${proactiveMode} ${targetBias} dilaporkan ke AI Indikator, ditolak karena sisi ${targetDir} sedang mode PAUSE_SIDE.`;
        } else if (vetoAssessment.isVetoed) {
          verdict = 'REJECTED_DANGEROUS_FLIP';
          approvedToCommandOco = false;
          shouldFlipSwitchOpenPosition = false;
          auditorReason = `[VETO AI INDIKATOR · BLOKIR OCO] Saran FLIP ${targetBias} dari Meja 4 DITOLAK (Skor Bahaya ${vetoAssessment.dangerScore}/${vetoAssessment.vetoThreshold}): ${vetoAssessment.reasons.join(' · ')}.`;
          if (indSnap.atrVolatilitySynergy && proactiveMode !== 'STANDBY') {
            const recorded = recordFlipVetoEvent({
              assessment: vetoAssessment,
              proactiveMode,
              synergy: indSnap.atrVolatilitySynergy,
              downTopScore: dt.downTopScore,
              minRequiredScore: dt.minRequiredScore,
              nowMs: now,
            });
            if (recorded.event) {
              engineState.lastFlipVetoEvent = recorded.event;
              if (recorded.isNew) {
                flipVetoEvent = recorded.event;
                logs.push({
                  division: '[7. AI INDICATOR VETO]',
                  message: `VETO FLIP ${targetDir} DITOLAK (${vetoAssessment.dangerScore}/${vetoAssessment.vetoThreshold} · ${vetoAssessment.hardVetoCode}): ${vetoAssessment.reasons.join(' · ')} → Estafet ke Meja 1 OCO diblokir.`,
                  type: 'warning',
                });
              }
            }
          }
        } else if (hasOpposingOpenPosition) {
          const maxFlipsPerHour = Math.max(3, activeTeamParams.meja4Flip.maxConsecutiveFlips * 2);
          if (openPosAgeMs < 30_000) {
            verdict = 'STANDBY';
            auditorReason = `Sinyal FLIP ${targetBias} (Down-Top ${dt.downTopScore}/${dt.minRequiredScore}) menunggu proteksi anti-whipsaw 30 detik (${Math.ceil((30_000 - openPosAgeMs) / 1000)}s lagi) sebelum Active FLIP Switch.`;
          } else if (engineState.flipTimestamps.length >= maxFlipsPerHour) {
            verdict = 'STANDBY';
            auditorReason = `Batas maksimal ${maxFlipsPerHour}x FLIP/jam tercapai — menunggu jendela FLIP berikutnya.`;
          } else {
            approvedToCommandOco = true;
            shouldFlipSwitchOpenPosition = true;
            verdict = 'APPROVED_COMMAND_OCO';
            auditorReason = `[AI INDICATOR VALID · ACTIVE FLIP SWITCH SEARAH BIAS] Analisa FLIP ${targetBias} searah Bias aktif Tim OCO (${topDownBias}) lolos (Down-Top ${dt.downTopScore}/${dt.minRequiredScore} · Risiko ${vetoAssessment.dangerScore}/${vetoAssessment.vetoThreshold}) → Menutup posisi Tim OCO lawan ${buyPos ? 'BUY' : 'SELL'} dan langsung menerbitkan Otorisasi Resmi ke Meja 1 untuk eksekusi ${bracketLabel}.`;
          }
        } else if (hasAlignedOpenPosition) {
          verdict = 'APPROVED_COMMAND_OCO';
          auditorReason = `[AI INDICATOR VALID · KONFIRMASI RUNNER] Analisa FLIP ${targetBias} (Down-Top ${dt.downTopScore}/${dt.minRequiredScore}) searah posisi aktif ${buyPos ? 'Meja 2 BUY' : 'Meja 3 SELL'} → Mendukung runner berjalan.`;
        } else if (pendingMatchesTarget || withinAntiChurnWindow) {
          verdict = 'HELD_SAME_DIRECTION';
          auditorReason = `OCO ${bracketLabel} sudah aktif searah laporan Meja 4 FLIP (${proactiveMode} ${targetBias}).`;
        } else {
          approvedToCommandOco = true;
          verdict = 'APPROVED_COMMAND_OCO';
          auditorReason = `[AI INDICATOR VALID · TERUSKAN KE OCO] Analisa FLIP ${targetBias} searah Bias aktif Tim OCO (${topDownBias}) dinyatakan VALID (Down-Top lolos ${dt.downTopScore}/${dt.minRequiredScore} · Risiko ${vetoAssessment.dangerScore}/${vetoAssessment.vetoThreshold}) → Memerintahkan Meja 1 eksekusi ${bracketLabel}.`;
        }

        const snapshot: ProactiveFlipScoutSnapshot = {
          proactiveMode,
          proactiveTriggered: dt.flipReady && !flipOpposesActiveOcoBias,
          targetDirection: flipOpposesActiveOcoBias ? 'NONE' : targetDir,
          targetBias: flipOpposesActiveOcoBias ? 'HOLD' : targetBias,
          topDownBiasBeforeOverride: topDownBias,
          overridesTopDown6Tf: overrides6Tf,
          auditorVerdict: verdict,
          auditorReason,
          triggerEvidence: dt.structureTriggerDetail,
          vetoAssessment,
        };
        indSnap.downTopFlip = {
          ...dt,
          proactiveScout: snapshot,
        };
        return { snapshot, approvedToCommandOco, pendingMatchesTarget, shouldFlipSwitchOpenPosition };
      };

      let initialScoutEval = evaluateLiveProactiveScout(effectiveIndicators, pendingOrders);

      // ACTIVE FLIP SWITCH: Bila Meja 4 FLIP + Meja 7 AI Indikator memvalidasi sinyal searah Bias aktif terhadap posisi Tim OCO Meja 2/3,
      // tutup posisi Tim OCO lawan segera (JANGAN pernah menyentuh posisi Tim ICT!) dan lanjutkan di siklus yang sama ke Meja 1 OCO.
      if (initialScoutEval.shouldFlipSwitchOpenPosition && (buyPos || sellPos)) {
        const posToFlipClose = buyPos || sellPos!;
        if (!isRingSquadBrokerPosition(posToFlipClose)) {
          const closedSideLabel = posToFlipClose.direction;
          const flipTargetBias = initialScoutEval.snapshot.targetBias;
          const flipTargetBracket =
            flipTargetBias === 'BULLISH' ? 'BUY LIMIT + BUY STOP' : 'SELL LIMIT + SELL STOP';
          const dtSnap = effectiveIndicators.downTopFlip;
          logs.push({
            division: '[4. FLIP TRIGGER]',
            message: `[MEJA 4 FLIP → MEJA 7 AI INDICATOR] Skor Down-Top M1–M15 (${dtSnap.downTopScore}/${dtSnap.minRequiredScore}) searah Bias OCO (${flipTargetBias} · ${dtSnap.structureTriggerDetail}) → Mengirim hasil analisa ke Meja 7 (AI Indikator) untuk validasi Active FLIP Switch.`,
            type: 'cyber',
          });
          const flipCloseRes = await closeBrokerPositionBackend(
            gatewayUrl,
            apiKey,
            secretKey,
            accountId,
            posToFlipClose.id
          );
          if (flipCloseRes.ok) {
            engineState.autoClosedTimestamps[posToFlipClose.id] = now;
            engineState.flipTimestamps = [...engineState.flipTimestamps, now];
            engineState.lastFlipInfo = `Active FLIP Switch ${closedSideLabel} → ${flipTargetBias} (${dtSnap.downTopScore}/${dtSnap.minRequiredScore})`;
            positions = positions.filter((p) => p.id !== posToFlipClose.id);
            buyPos = positions.find((p) => p.direction === 'BUY' && !isRingSquadBrokerPosition(p));
            sellPos = positions.find((p) => p.direction === 'SELL' && !isRingSquadBrokerPosition(p));
            logs.push({
              division: '[7. AI INDICATOR]',
              message: `[AI INDICATOR VALID · ACTIVE FLIP SWITCH] Analisa FLIP ${flipTargetBias} dari Meja 4 dinyatakan VALID → Posisi Tim OCO ${closedSideLabel} #${posToFlipClose.id} ditutup & Otorisasi Resmi diterbitkan ke Meja 1 untuk eksekusi ${flipTargetBracket}.`,
              type: 'cyber',
            });
            // Re-evaluate scout now that the opposing OCO position is closed so Meja 1 executes immediately
            initialScoutEval = evaluateLiveProactiveScout(effectiveIndicators, pendingOrders);
          } else {
            lastError = flipCloseRes.error || `Gagal Active FLIP Switch tutup ${closedSideLabel}`;
            logs.push({
              division: '[4. FLIP TRIGGER]',
              message: `Gagal menutup posisi ${closedSideLabel} #${posToFlipClose.id} saat Active FLIP Switch: ${lastError}`,
              type: 'error',
            });
          }
        }
      }

      // 7. KONDISI 1: POSISI BUY TERBUKA (Netting + Auto-SL/Close Adaptif ADX M1 + Sabar BE + Step Trailing Meja 2 — TERISOLASI dari posisi Tim ICT)
      if (buyPos && !isRingSquadBrokerPosition(buyPos)) {
        engineState.pendingReanalyzeUntil = 0;
        nextCondition = 'KONDISI_1_BUY_TRAIL';
        nextActiveDesk = 2;
        nextStatusLabel = `KONDISI 1: BUY STEP TRAIL @ $${buyPos.openPrice.toFixed(2)}`;

        // Full OCO Netting: saat BUY aktif (baik dari BUY LIMIT maupun BUY STOP), hapus SEMUA pending order tersisa agar eksposur tetap tunggal
        const remainingPendingsOnBuy = [...pendingOrders];
        if (remainingPendingsOnBuy.length > 0) {
          const cancelResults = await Promise.all(
            remainingPendingsOnBuy.map((po) => cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, po.id))
          );
          const cancelledSet = new Set<string>();
          cancelResults.forEach((cr, idx) => {
            const po = remainingPendingsOnBuy[idx];
            if (cr.ok) {
              cancelledSet.add(po.id);
              cancelledPendingIds.push(po.id);
              delete engineState.pendingOrderTimestamps[po.id];
              removeOrderFromActivePendingConfig(engineState, po.id);
              logs.push({
                division: '[2. BUY TRAIL]',
                message: `Full OCO Netting aktif: ${String(po.orderType || '').replace('_', ' ')} #${po.id} dihapus otomatis saat BUY tereksekusi.`,
                type: 'cyber',
              });
            }
          });
          if (cancelledSet.size > 0) {
            pendingOrders = pendingOrders.filter((po) => !cancelledSet.has(po.id));
            if (pendingOrders.length === 0) {
              engineState.lastOcoPlacedAt = 0;
              engineState.pendingOcoBias = undefined;
              engineState.activePendingConfig = null;
            }
          }
        }

        const profitUsdDist = liveBid - buyPos.openPrice;
        const posLot = Math.max(0.01, Number(buyPos.volume) || effectiveLotSize || 0.01);
        const floatingPnlUsd = Number((profitUsdDist * posLot * 100).toFixed(2));
        const posOpenedAtMs = engineState.positionOpenedAt[buyPos.id] ?? now;
        const posAgeMs = Math.max(0, now - posOpenedAtMs);
        const buyCutLossTimeoutMs = meja2Cfg.cutLossDelaySec * 1000;

        if (profitUsdDist < 0) {
          const floatingLossUsd = Math.abs(floatingPnlUsd);
          const adaptiveBuySl = computeScaledAdaptiveSlUsd(
            effectiveIndicators.adxM1,
            meja2Cfg.slScaleMult
          );
          const adaptiveSlDist = Number(adaptiveBuySl.slUsd.toFixed(2));
          const maxAdaptiveLossUsd = Number((adaptiveBuySl.slUsd * posLot * 100).toFixed(2));
          const targetMinusSl = Number((buyPos.openPrice - adaptiveSlDist).toFixed(2));
          const alreadyProtectedAtBe = buyPos.sl > 0 && buyPos.sl >= buyPos.openPrice - 0.05;

          if (floatingLossUsd > maxAdaptiveLossUsd) {
            const closeRes = await closeBrokerPositionBackend(gatewayUrl, apiKey, secretKey, accountId, buyPos.id);
            if (closeRes.ok) {
              teamOpsCounters.buyCutLossMinusCount += 1;
              teamOpsCounters.updatedAt = new Date().toISOString();
              engineState.autoClosedTimestamps[buyPos.id] = now;
              nextCondition = 'IDLE';
              nextStatusLabel = `AUTO-CLOSE BUY >$${maxAdaptiveLossUsd.toFixed(2)} USD (SL ADAPTIF M1 $${adaptiveSlDist.toFixed(2)})`;
              engineState.lastBeStatus = `Auto-Close BUY loss -$${floatingLossUsd.toFixed(2)} USD (> SL Adaptif M1 $${maxAdaptiveLossUsd.toFixed(2)})`;
              logs.push({
                division: '[2. BUY TRAIL]',
                message: `[AUTO-CLOSE ADAPTIF ADX(M1)] Posisi BUY #${buyPos.id} minus melebihi batas adaptif $${maxAdaptiveLossUsd.toFixed(2)} USD (Jarak $${adaptiveSlDist.toFixed(2)} · Lot ${posLot.toFixed(2)} · ${adaptiveBuySl.tierLabel} · ADX M1 ${effectiveIndicators.adxM1.toFixed(1)} | Loss -$${floatingLossUsd.toFixed(2)} USD @ $${liveBid.toFixed(2)}) -> Ditutup otomatis! (Tanpa cooling down)`,
                type: 'error',
              });
              toasts.push({
                type: 'SL',
                message: `AUTO-CLOSE LOSS > $${maxAdaptiveLossUsd.toFixed(2)} USD`,
                subMessage: `BUY #${buyPos.id} ditutup adaptif ADX(M1) ${effectiveIndicators.adxM1.toFixed(1)} (-$${floatingLossUsd.toFixed(2)} USD).`,
                tag: `[MEJA 2 // SL ADAPTIF M1 -$${adaptiveSlDist.toFixed(2)}]`,
              });
            } else {
              teamOpsCounters.brokerErrorCount += 1;
              lastError = closeRes.error || 'Gagal Auto-Close BUY SL Adaptif M1';
              logs.push({
                division: '[2. BUY TRAIL]',
                message: `Gagal Auto-Close BUY #${buyPos.id}: ${lastError}`,
                type: 'error',
              });
            }
          } else if (posAgeMs >= buyCutLossTimeoutMs && !alreadyProtectedAtBe) {
            const safeMinusSl = Number(Math.min(targetMinusSl, liveBid - minStopLevel).toFixed(2));
            const needs3mSl = buyPos.sl === 0 || Math.abs(buyPos.sl - safeMinusSl) >= 0.15;
            if (needs3mSl && safeMinusSl < liveBid) {
              const slRes = await modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, buyPos.id, safeMinusSl);
              if (slRes.ok) {
                buyPos.sl = safeMinusSl;
                engineState.lastBeStatus = `BUY Auto-SL ${meja2Cfg.cutLossDelaySec}s Adaptif (-$${adaptiveSlDist.toFixed(2)}/oz · M1 ${effectiveIndicators.adxM1.toFixed(1)}) @ $${safeMinusSl.toFixed(2)}`;
                logs.push({
                  division: '[2. BUY TRAIL]',
                  message: `[AUTO-SL ${meja2Cfg.cutLossDelaySec}s ADAPTIF ADX(M1)] Posisi BUY #${buyPos.id} minus (-$${floatingLossUsd.toFixed(2)} USD) -> Pasang SL Adaptif jarak $${adaptiveSlDist.toFixed(2)} (Risiko $${maxAdaptiveLossUsd.toFixed(2)} USD · ${adaptiveBuySl.tierLabel}) @ $${safeMinusSl.toFixed(2)} (Lot ${posLot.toFixed(2)}).`,
                  type: 'warning',
                });
                toasts.push({
                  type: 'WARN',
                  message: `AUTO-SL ADAPTIF (-$${adaptiveSlDist.toFixed(2)}/oz)`,
                  subMessage: `SL BUY #${buyPos.id} dipasang di $${safeMinusSl.toFixed(2)} (${adaptiveBuySl.tierLabel}).`,
                  tag: `[MEJA 2 // AUTO-SL M1]`,
                });
              } else {
                teamOpsCounters.brokerErrorCount += 1;
                lastError = slRes.error || 'Gagal pasang Auto-SL BUY';
              }
            }
          } else if (!alreadyProtectedAtBe) {
            const rem3mSec = Math.max(1, Math.ceil((buyCutLossTimeoutMs - posAgeMs) / 1000));
            engineState.lastBeStatus = `BUY Minus (-$${floatingLossUsd.toFixed(2)} USD) · SL Adaptif M1 -$${adaptiveSlDist.toFixed(2)} dalam ${Math.floor(rem3mSec / 60)}:${String(rem3mSec % 60).padStart(2, '0')}`;
          }
        } else {
          // Track peak favorable excursion for AI Auditor Runner Capture Ratio
          const prevPeakBuy = engineState.peakProfitUsdByPosId[buyPos.id] ?? 0;
          if (profitUsdDist > prevPeakBuy) {
            engineState.peakProfitUsdByPosId[buyPos.id] = Number(profitUsdDist.toFixed(2));
          }

          const buyProfitCtrl = computeDynamicProfitControls({
            direction: 'BUY',
            posLot,
            sideCfg: meja2Cfg,
            indicators: effectiveIndicators,
            liveSpread,
            minStopLevel,
            partialAlreadyTaken: Boolean(engineState.partialTpTakenByPosId[buyPos.id]),
            posAgeSec: Math.floor(posAgeMs / 1000),
            profitUsdDist,
          });
          engineState.profitRuntime = {
            ...engineState.profitRuntime,
            trailRegime: buyProfitCtrl.trailRegime,
            effectiveTrailStepUsd: buyProfitCtrl.effectiveTrailStepUsd,
            smartBeThresholdUsd: buyProfitCtrl.smartBeThresholdUsd,
            partialTpStatus: buyProfitCtrl.partialTpStatus,
            partialTpTargetDistUsd: buyProfitCtrl.partialTpTargetDistUsd,
            beTrailGate: buyProfitCtrl.beTrailGate,
          };

          // 1) SMART BE ADAPTIF M1 + GERBANG SABAR AI (Waktu + ADX + DI_Diff + Wewenang AI)
          const entrySl = Number((buyPos.openPrice + meja2Cfg.beLockBufferUsd).toFixed(2));
          const needsSmartBe = buyPos.sl === 0 || buyPos.sl < entrySl - 0.005;
          if (needsSmartBe && profitUsdDist >= buyProfitCtrl.smartBeThresholdUsd) {
            if (!buyProfitCtrl.beTrailGate.allowed) {
              engineState.lastBeStatus = `BUY Sabar BE: ${buyProfitCtrl.beTrailGate.statusReason}`;
            } else {
              const beRes = await modifySlWithInstantBeRetryBackend(
                gatewayUrl,
                apiKey,
                secretKey,
                accountId,
                buyPos.id,
                entrySl,
                'BUY',
                buyPos.sl,
                liveBid,
                liveAsk,
                minStopLevel
              );
              if (beRes.ok && typeof beRes.appliedSl === 'number') {
                audioEvents.slMovedBe = true;
                buyPos.sl = beRes.appliedSl;
                engineState.lastBeStatus = beRes.usedPointFallback
                  ? `BUY SMART BE (Min Point Broker) @ $${beRes.appliedSl.toFixed(2)}`
                  : `BUY SMART BE @ $${entrySl.toFixed(2)} (+$${meja2Cfg.beLockBufferUsd.toFixed(2)} · ${buyProfitCtrl.beTrailGate.authorityMode})`;
                logs.push({
                  division: '[2. BUY TRAIL]',
                  message: `SMART BE BUY aktif (${buyProfitCtrl.beTrailGate.statusReason} · Profit +$${profitUsdDist.toFixed(2)}): SL = $${beRes.appliedSl.toFixed(2)}`,
                  type: 'success',
                });
              } else if (profitUsdDist >= minStopLevel) {
                lastError = beRes.error || 'Gagal Smart BE BUY';
                engineState.lastBeStatus = `Smart BE ditolak: ${lastError}`;
              }
            }
          } else if (needsSmartBe) {
            engineState.lastBeStatus = `Menunggu Smart BE BUY (+$${profitUsdDist.toFixed(2)} / $${buyProfitCtrl.smartBeThresholdUsd.toFixed(2)})`;
          }

          // 2) PARTIAL TP 50% (Otomatis saat target tercapai ATAU AI Indicator mendeteksi Pullback/Reversal/BSL Sweep!)
          const buyShouldPartialTp =
            !engineState.partialTpTakenByPosId[buyPos.id] &&
            ((meja2Cfg.partialTpEnabled && profitUsdDist >= buyProfitCtrl.partialTpTargetDistUsd) ||
              buyProfitCtrl.aiTriggeredPartialTp50);
          if (buyShouldPartialTp) {
            if (buyProfitCtrl.aiTriggeredPartialTp50) {
              logs.push({
                division: '[2. BUY TRAIL]',
                message: `[PERINTAH AI INDICATOR TP] ${buyProfitCtrl.aiTpTriggerReason} — mengeksekusi Partial TP 50% + Tight Trail BUY #${buyPos.id} di +$${profitUsdDist.toFixed(2)}!`,
                type: 'cyber',
              });
            }
            if (posLot >= 0.02) {
              const closeVol = Math.max(0.01, Math.floor(posLot * 0.5 * 100) / 100);
              if (posLot - closeVol >= 0.01) {
                const ptRes = await partialCloseBrokerPositionBackend(
                  gatewayUrl,
                  apiKey,
                  secretKey,
                  accountId,
                  buyPos.id,
                  closeVol
                );
                if (ptRes.ok) {
                  engineState.partialTpTakenByPosId[buyPos.id] = true;
                  engineState.profitRuntime.partialTpStatus = 'EXECUTED_50PCT';
                  teamOpsCounters.buyPartialTpCount += 1;
                  teamOpsCounters.updatedAt = new Date().toISOString();
                  audioEvents.slMovedBe = true;
                  const realizedPartialUsd = Number((profitUsdDist * closeVol * 100).toFixed(2));
                  logs.push({
                    division: '[2. BUY TRAIL]',
                    message: `[PARTIAL TP 50%] Menutup ${closeVol.toFixed(2)} dari ${posLot.toFixed(2)} lot BUY #${buyPos.id} di +$${profitUsdDist.toFixed(2)} (Est +$${realizedPartialUsd.toFixed(2)} USD). Sisa ${(posLot - closeVol).toFixed(2)} lot lanjut Dynamic ADX Runner!`,
                    type: 'success',
                  });
                  toasts.push({
                    type: 'TP',
                    message: `PARTIAL TP 50% BUY (+$${realizedPartialUsd.toFixed(2)} USD)`,
                    subMessage: `${closeVol.toFixed(2)} lot dikunci di +$${profitUsdDist.toFixed(2)}; runner ${(posLot - closeVol).toFixed(2)} lot aktif.`,
                    tag: '[MEJA 2 // PARTIAL TP]',
                  });
                  // Jaminan Runner Bebas Risiko: segera amankan SL sisa 50% minimal di BE pasca Partial TP 50%
                  if (buyPos.sl === 0 || buyPos.sl < entrySl - 0.005) {
                    const postPartialBeRes = await modifySlWithInstantBeRetryBackend(
                      gatewayUrl,
                      apiKey,
                      secretKey,
                      accountId,
                      buyPos.id,
                      entrySl,
                      'BUY',
                      buyPos.sl,
                      liveBid,
                      liveAsk,
                      minStopLevel
                    );
                    if (postPartialBeRes.ok && typeof postPartialBeRes.appliedSl === 'number') {
                      buyPos.sl = postPartialBeRes.appliedSl;
                      engineState.lastBeStatus = `BUY RISK-FREE RUNNER BE @ $${postPartialBeRes.appliedSl.toFixed(2)} (Pasca Partial TP 50%)`;
                      logs.push({
                        division: '[2. BUY TRAIL]',
                        message: `[RUNNER BEBAS RISIKO] Pasca Partial TP 50% BUY #${buyPos.id} -> SL sisa ${(posLot - closeVol).toFixed(2)} lot otomatis dikunci ke BE $${postPartialBeRes.appliedSl.toFixed(2)}.`,
                        type: 'success',
                      });
                    }
                  }
                } else {
                  teamOpsCounters.brokerErrorCount += 1;
                  logs.push({
                    division: '[2. BUY TRAIL]',
                    message: `Partial TP 50% BUY #${buyPos.id} ditolak broker (${ptRes.error || 'unknown'}), beralih ke Dynamic ADX Trail penuh.`,
                    type: 'warning',
                  });
                }
              }
            } else {
              // Fallback aman untuk lot minimum 0.01: kunci profit awal tanpa tutup tiket
              engineState.partialTpTakenByPosId[buyPos.id] = true;
              engineState.profitRuntime.partialTpStatus = 'SINGLE_TICKET_001';
              const earlyLockSl = Number(
                Math.min(
                  liveBid - minStopLevel,
                  buyPos.openPrice + Math.max(0.45, buyProfitCtrl.partialTpTargetDistUsd * 0.35)
                ).toFixed(2)
              );
              if (earlyLockSl > buyPos.openPrice && earlyLockSl > buyPos.sl + 0.05) {
                const lkRes = await modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, buyPos.id, earlyLockSl);
                if (lkRes.ok) {
                  buyPos.sl = earlyLockSl;
                  audioEvents.slMovedBe = true;
                  logs.push({
                    division: '[2. BUY TRAIL]',
                    message: `[SINGLE-TICKET 0.01 LOCK] Target Partial TP (+$${buyProfitCtrl.partialTpTargetDistUsd.toFixed(2)}) tercapai -> Kunci SL awal di $${earlyLockSl.toFixed(2)} & biarkan Dynamic ADX Runner berjalan.`,
                    type: 'success',
                  });
                }
              }
            }
          }

          // 3) DYNAMIC ADX MOMENTUM TRAILING RUNNER Meja 2 + GERBANG SABAR AI (Jangan terburu-buru geser SL+)
          const buyStepSize = buyProfitCtrl.effectiveTrailStepUsd;
          if (!buyProfitCtrl.beTrailGate.allowed) {
            engineState.lastTrailStatus = `BUY Sabar Trail (${buyProfitCtrl.beTrailGate.authorityMode}): ${buyProfitCtrl.beTrailGate.statusReason}`;
          } else if (profitUsdDist >= buyStepSize) {
            let desiredSl: number;
            if (buyProfitCtrl.trailRegime === 'EXHAUSTION_TIGHT') {
              // Rapat langsung di belakang harga saat ADX M1/M5 jenuh agar profit runner tidak tergerus balik
              desiredSl = Number((liveBid - Math.max(minStopLevel + 0.15, buyStepSize)).toFixed(2));
            } else {
              const steps = Math.floor(profitUsdDist / buyStepSize);
              const buyLockFactor = clampServerNumber(meja2Cfg.trailLockFactor, 0.4, 0.25, 0.65, 2);
              const lockedOffset =
                steps === 1
                  ? Math.max(0.45, Number((buyStepSize * buyLockFactor).toFixed(2)))
                  : Number(
                      (
                        (steps - 1) * buyStepSize +
                        buyStepSize * Math.max(0.2, Number((buyLockFactor * 0.75).toFixed(2)))
                      ).toFixed(2)
                    );
              desiredSl = Number((buyPos.openPrice + lockedOffset).toFixed(2));
            }
            const safeTrailTarget = Number(Math.min(desiredSl, liveBid - minStopLevel).toFixed(2));
            if (safeTrailTarget > buyPos.openPrice && safeTrailTarget > buyPos.sl + 0.05) {
              const trRes = await modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, buyPos.id, safeTrailTarget);
              if (trRes.ok) {
                audioEvents.slMovedBe = true;
                buyPos.sl = safeTrailTarget;
                engineState.lastTrailStatus = `BUY ${buyProfitCtrl.trailRegime} (Step $${buyStepSize.toFixed(2)}) -> SL $${safeTrailTarget.toFixed(2)} (+$${(safeTrailTarget - buyPos.openPrice).toFixed(2)})`;
                logs.push({
                  division: '[2. BUY TRAIL]',
                  message: `Dynamic ADX Trail BUY [${buyProfitCtrl.trailRegime}] (Profit +$${profitUsdDist.toFixed(2)} · Step $${buyStepSize.toFixed(2)}): SL dikunci di $${safeTrailTarget.toFixed(2)} (+$${(safeTrailTarget - buyPos.openPrice).toFixed(2)} dari Entry)`,
                  type: 'success',
                });
              } else {
                teamOpsCounters.brokerErrorCount += 1;
                lastError = trRes.error || 'Gagal Dynamic ADX Trail SL BUY';
              }
            } else {
              engineState.lastTrailStatus = `BUY ${buyProfitCtrl.trailRegime} terkunci di $${buyPos.sl.toFixed(2)} (Step $${buyStepSize.toFixed(2)})`;
            }
          } else {
            engineState.lastTrailStatus = `BUY ${buyProfitCtrl.trailRegime} siaga (+$${profitUsdDist.toFixed(2)} / $${buyStepSize.toFixed(2)})`;
          }
        }
      }
      // 8. KONDISI 2: POSISI SELL TERBUKA (Netting + Auto-SL/Close 3M Adaptif ADX M1 + Instant BE + Step Trailing Sejati — TERISOLASI dari posisi Tim ICT)
      else if (sellPos && !isRingSquadBrokerPosition(sellPos)) {
        engineState.pendingReanalyzeUntil = 0;
        nextCondition = 'KONDISI_2_SELL_TRAIL';
        nextActiveDesk = 3;
        nextStatusLabel = `KONDISI 2: SELL STEP TRAIL @ $${sellPos.openPrice.toFixed(2)}`;

        // Full OCO Netting: saat SELL aktif (baik dari SELL LIMIT maupun SELL STOP), hapus SEMUA pending order tersisa agar eksposur tetap tunggal
        const remainingPendingsOnSell = [...pendingOrders];
        if (remainingPendingsOnSell.length > 0) {
          const cancelResults = await Promise.all(
            remainingPendingsOnSell.map((po) => cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, po.id))
          );
          const cancelledSet = new Set<string>();
          cancelResults.forEach((cr, idx) => {
            const po = remainingPendingsOnSell[idx];
            if (cr.ok) {
              cancelledSet.add(po.id);
              cancelledPendingIds.push(po.id);
              delete engineState.pendingOrderTimestamps[po.id];
              removeOrderFromActivePendingConfig(engineState, po.id);
              logs.push({
                division: '[3. SELL TRAIL]',
                message: `Full OCO Netting aktif: ${String(po.orderType || '').replace('_', ' ')} #${po.id} dihapus otomatis saat SELL tereksekusi.`,
                type: 'cyber',
              });
            }
          });
          if (cancelledSet.size > 0) {
            pendingOrders = pendingOrders.filter((po) => !cancelledSet.has(po.id));
            if (pendingOrders.length === 0) {
              engineState.lastOcoPlacedAt = 0;
              engineState.pendingOcoBias = undefined;
              engineState.activePendingConfig = null;
            }
          }
        }

        const profitUsdDist = sellPos.openPrice - liveAsk;
        const posLot = Math.max(0.01, Number(sellPos.volume) || effectiveLotSize || 0.01);
        const floatingPnlUsd = Number((profitUsdDist * posLot * 100).toFixed(2));
        const posOpenedAtMs = engineState.positionOpenedAt[sellPos.id] ?? now;
        const posAgeMs = Math.max(0, now - posOpenedAtMs);
        const sellCutLossTimeoutMs = meja3Cfg.cutLossDelaySec * 1000;

        if (profitUsdDist < 0) {
          const floatingLossUsd = Math.abs(floatingPnlUsd);
          const adaptiveSellSl = computeScaledAdaptiveSlUsd(
            effectiveIndicators.adxM1,
            meja3Cfg.slScaleMult
          );
          const adaptiveSlDist = Number(adaptiveSellSl.slUsd.toFixed(2));
          const maxAdaptiveLossUsd = Number((adaptiveSellSl.slUsd * posLot * 100).toFixed(2));
          const targetMinusSl = Number((sellPos.openPrice + adaptiveSlDist).toFixed(2));
          const alreadyProtectedAtBe = sellPos.sl > 0 && sellPos.sl <= sellPos.openPrice + 0.05;

          if (floatingLossUsd > maxAdaptiveLossUsd) {
            const closeRes = await closeBrokerPositionBackend(gatewayUrl, apiKey, secretKey, accountId, sellPos.id);
            if (closeRes.ok) {
              teamOpsCounters.sellCutLossMinusCount += 1;
              teamOpsCounters.updatedAt = new Date().toISOString();
              engineState.autoClosedTimestamps[sellPos.id] = now;
              nextCondition = 'IDLE';
              nextStatusLabel = `AUTO-CLOSE SELL >$${maxAdaptiveLossUsd.toFixed(2)} USD (SL ADAPTIF M1 $${adaptiveSlDist.toFixed(2)})`;
              engineState.lastBeStatus = `Auto-Close SELL loss -$${floatingLossUsd.toFixed(2)} USD (> SL Adaptif M1 $${maxAdaptiveLossUsd.toFixed(2)})`;
              logs.push({
                division: '[3. SELL TRAIL]',
                message: `[AUTO-CLOSE ADAPTIF ADX(M1)] Posisi SELL #${sellPos.id} minus melebihi batas adaptif $${maxAdaptiveLossUsd.toFixed(2)} USD (Jarak $${adaptiveSlDist.toFixed(2)} · Lot ${posLot.toFixed(2)} · ${adaptiveSellSl.tierLabel} · ADX M1 ${effectiveIndicators.adxM1.toFixed(1)} | Loss -$${floatingLossUsd.toFixed(2)} USD @ $${liveAsk.toFixed(2)}) -> Ditutup otomatis! (Tanpa cooling down)`,
                type: 'error',
              });
              toasts.push({
                type: 'SL',
                message: `AUTO-CLOSE LOSS > $${maxAdaptiveLossUsd.toFixed(2)} USD`,
                subMessage: `SELL #${sellPos.id} ditutup adaptif ADX(M1) ${effectiveIndicators.adxM1.toFixed(1)} (-$${floatingLossUsd.toFixed(2)} USD).`,
                tag: `[MEJA 3 // SL ADAPTIF M1 -$${adaptiveSlDist.toFixed(2)}]`,
              });
            } else {
              teamOpsCounters.brokerErrorCount += 1;
              lastError = closeRes.error || 'Gagal Auto-Close SELL SL Adaptif M1';
              logs.push({
                division: '[3. SELL TRAIL]',
                message: `Gagal Auto-Close SELL #${sellPos.id}: ${lastError}`,
                type: 'error',
              });
            }
          } else if (posAgeMs >= sellCutLossTimeoutMs && !alreadyProtectedAtBe) {
            const safeMinusSl = Number(Math.max(targetMinusSl, liveAsk + minStopLevel).toFixed(2));
            const needs3mSl = sellPos.sl === 0 || Math.abs(sellPos.sl - safeMinusSl) >= 0.15;
            if (needs3mSl && safeMinusSl > liveAsk) {
              const slRes = await modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, sellPos.id, safeMinusSl);
              if (slRes.ok) {
                sellPos.sl = safeMinusSl;
                engineState.lastBeStatus = `SELL Auto-SL ${meja3Cfg.cutLossDelaySec}s Adaptif (-$${adaptiveSlDist.toFixed(2)}/oz · M1 ${effectiveIndicators.adxM1.toFixed(1)}) @ $${safeMinusSl.toFixed(2)}`;
                logs.push({
                  division: '[3. SELL TRAIL]',
                  message: `[AUTO-SL ${meja3Cfg.cutLossDelaySec}s ADAPTIF ADX(M1)] Posisi SELL #${sellPos.id} minus (-$${floatingLossUsd.toFixed(2)} USD) -> Pasang SL Adaptif jarak $${adaptiveSlDist.toFixed(2)} (Risiko $${maxAdaptiveLossUsd.toFixed(2)} USD · ${adaptiveSellSl.tierLabel}) @ $${safeMinusSl.toFixed(2)} (Lot ${posLot.toFixed(2)}).`,
                  type: 'warning',
                });
                toasts.push({
                  type: 'WARN',
                  message: `AUTO-SL ADAPTIF (-$${adaptiveSlDist.toFixed(2)}/oz)`,
                  subMessage: `SL SELL #${sellPos.id} dipasang di $${safeMinusSl.toFixed(2)} (${adaptiveSellSl.tierLabel}).`,
                  tag: `[MEJA 3 // AUTO-SL M1]`,
                });
              } else {
                teamOpsCounters.brokerErrorCount += 1;
                lastError = slRes.error || 'Gagal pasang Auto-SL SELL';
              }
            }
          } else if (!alreadyProtectedAtBe) {
            const rem3mSec = Math.max(1, Math.ceil((sellCutLossTimeoutMs - posAgeMs) / 1000));
            engineState.lastBeStatus = `SELL Minus (-$${floatingLossUsd.toFixed(2)} USD) · SL Adaptif M1 -$${adaptiveSlDist.toFixed(2)} dalam ${Math.floor(rem3mSec / 60)}:${String(rem3mSec % 60).padStart(2, '0')}`;
          }
        } else {
          // Track peak favorable excursion for AI Auditor Runner Capture Ratio
          const prevPeakSell = engineState.peakProfitUsdByPosId[sellPos.id] ?? 0;
          if (profitUsdDist > prevPeakSell) {
            engineState.peakProfitUsdByPosId[sellPos.id] = Number(profitUsdDist.toFixed(2));
          }

          const sellProfitCtrl = computeDynamicProfitControls({
            direction: 'SELL',
            posLot,
            sideCfg: meja3Cfg,
            indicators: effectiveIndicators,
            liveSpread,
            minStopLevel,
            partialAlreadyTaken: Boolean(engineState.partialTpTakenByPosId[sellPos.id]),
            posAgeSec: Math.floor(posAgeMs / 1000),
            profitUsdDist,
          });
          engineState.profitRuntime = {
            ...engineState.profitRuntime,
            trailRegime: sellProfitCtrl.trailRegime,
            effectiveTrailStepUsd: sellProfitCtrl.effectiveTrailStepUsd,
            smartBeThresholdUsd: sellProfitCtrl.smartBeThresholdUsd,
            partialTpStatus: sellProfitCtrl.partialTpStatus,
            partialTpTargetDistUsd: sellProfitCtrl.partialTpTargetDistUsd,
            beTrailGate: sellProfitCtrl.beTrailGate,
          };

          // 1) SMART BE ADAPTIF M1 + GERBANG SABAR AI (Waktu + ADX + DI_Diff + Wewenang AI)
          const entrySl = Number((sellPos.openPrice - meja3Cfg.beLockBufferUsd).toFixed(2));
          const needsSmartBe = sellPos.sl === 0 || sellPos.sl > entrySl + 0.005;
          if (needsSmartBe && profitUsdDist >= sellProfitCtrl.smartBeThresholdUsd) {
            if (!sellProfitCtrl.beTrailGate.allowed) {
              engineState.lastBeStatus = `SELL Sabar BE: ${sellProfitCtrl.beTrailGate.statusReason}`;
            } else {
              const beRes = await modifySlWithInstantBeRetryBackend(
                gatewayUrl,
                apiKey,
                secretKey,
                accountId,
                sellPos.id,
                entrySl,
                'SELL',
                sellPos.sl,
                liveBid,
                liveAsk,
                minStopLevel
              );
              if (beRes.ok && typeof beRes.appliedSl === 'number') {
                audioEvents.slMovedBe = true;
                sellPos.sl = beRes.appliedSl;
                engineState.lastBeStatus = beRes.usedPointFallback
                  ? `SELL SMART BE (Min Point Broker) @ $${beRes.appliedSl.toFixed(2)}`
                  : `SELL SMART BE @ $${entrySl.toFixed(2)} (+$${meja3Cfg.beLockBufferUsd.toFixed(2)} · ${sellProfitCtrl.beTrailGate.authorityMode})`;
                logs.push({
                  division: '[3. SELL TRAIL]',
                  message: `SMART BE SELL aktif (${sellProfitCtrl.beTrailGate.statusReason} · Profit +$${profitUsdDist.toFixed(2)}): SL = $${beRes.appliedSl.toFixed(2)}`,
                  type: 'success',
                });
              } else if (profitUsdDist >= minStopLevel) {
                lastError = beRes.error || 'Gagal Smart BE SELL';
                engineState.lastBeStatus = `Smart BE ditolak: ${lastError}`;
              }
            }
          } else if (needsSmartBe) {
            engineState.lastBeStatus = `Menunggu Smart BE SELL (+$${profitUsdDist.toFixed(2)} / $${sellProfitCtrl.smartBeThresholdUsd.toFixed(2)})`;
          }

          // 2) PARTIAL TP 50% (Otomatis saat target tercapai ATAU AI Indicator mendeteksi Pullback/Reversal/SSL Sweep!)
          const sellShouldPartialTp =
            !engineState.partialTpTakenByPosId[sellPos.id] &&
            ((meja3Cfg.partialTpEnabled && profitUsdDist >= sellProfitCtrl.partialTpTargetDistUsd) ||
              sellProfitCtrl.aiTriggeredPartialTp50);
          if (sellShouldPartialTp) {
            if (sellProfitCtrl.aiTriggeredPartialTp50) {
              logs.push({
                division: '[3. SELL TRAIL]',
                message: `[PERINTAH AI INDICATOR TP] ${sellProfitCtrl.aiTpTriggerReason} — mengeksekusi Partial TP 50% + Tight Trail SELL #${sellPos.id} di +$${profitUsdDist.toFixed(2)}!`,
                type: 'cyber',
              });
            }
            if (posLot >= 0.02) {
              const closeVol = Math.max(0.01, Math.floor(posLot * 0.5 * 100) / 100);
              if (posLot - closeVol >= 0.01) {
                const ptRes = await partialCloseBrokerPositionBackend(
                  gatewayUrl,
                  apiKey,
                  secretKey,
                  accountId,
                  sellPos.id,
                  closeVol
                );
                if (ptRes.ok) {
                  engineState.partialTpTakenByPosId[sellPos.id] = true;
                  engineState.profitRuntime.partialTpStatus = 'EXECUTED_50PCT';
                  teamOpsCounters.sellPartialTpCount += 1;
                  teamOpsCounters.updatedAt = new Date().toISOString();
                  audioEvents.slMovedBe = true;
                  const realizedPartialUsd = Number((profitUsdDist * closeVol * 100).toFixed(2));
                  logs.push({
                    division: '[3. SELL TRAIL]',
                    message: `[PARTIAL TP 50%] Menutup ${closeVol.toFixed(2)} dari ${posLot.toFixed(2)} lot SELL #${sellPos.id} di +$${profitUsdDist.toFixed(2)} (Est +$${realizedPartialUsd.toFixed(2)} USD). Sisa ${(posLot - closeVol).toFixed(2)} lot lanjut Dynamic ADX Runner!`,
                    type: 'success',
                  });
                  toasts.push({
                    type: 'TP',
                    message: `PARTIAL TP 50% SELL (+$${realizedPartialUsd.toFixed(2)} USD)`,
                    subMessage: `${closeVol.toFixed(2)} lot dikunci di +$${profitUsdDist.toFixed(2)}; runner ${(posLot - closeVol).toFixed(2)} lot aktif.`,
                    tag: '[MEJA 3 // PARTIAL TP]',
                  });
                  // Jaminan Runner Bebas Risiko: segera amankan SL sisa 50% minimal di BE pasca Partial TP 50%
                  if (sellPos.sl === 0 || sellPos.sl > entrySl + 0.005) {
                    const postPartialBeRes = await modifySlWithInstantBeRetryBackend(
                      gatewayUrl,
                      apiKey,
                      secretKey,
                      accountId,
                      sellPos.id,
                      entrySl,
                      'SELL',
                      sellPos.sl,
                      liveBid,
                      liveAsk,
                      minStopLevel
                    );
                    if (postPartialBeRes.ok && typeof postPartialBeRes.appliedSl === 'number') {
                      sellPos.sl = postPartialBeRes.appliedSl;
                      engineState.lastBeStatus = `SELL RISK-FREE RUNNER BE @ $${postPartialBeRes.appliedSl.toFixed(2)} (Pasca Partial TP 50%)`;
                      logs.push({
                        division: '[3. SELL TRAIL]',
                        message: `[RUNNER BEBAS RISIKO] Pasca Partial TP 50% SELL #${sellPos.id} -> SL sisa ${(posLot - closeVol).toFixed(2)} lot otomatis dikunci ke BE $${postPartialBeRes.appliedSl.toFixed(2)}.`,
                        type: 'success',
                      });
                    }
                  }
                } else {
                  teamOpsCounters.brokerErrorCount += 1;
                  logs.push({
                    division: '[3. SELL TRAIL]',
                    message: `Partial TP 50% SELL #${sellPos.id} ditolak broker (${ptRes.error || 'unknown'}), beralih ke Dynamic ADX Trail penuh.`,
                    type: 'warning',
                  });
                }
              }
            } else {
              engineState.partialTpTakenByPosId[sellPos.id] = true;
              engineState.profitRuntime.partialTpStatus = 'SINGLE_TICKET_001';
              const earlyLockSl = Number(
                Math.max(
                  liveAsk + minStopLevel,
                  sellPos.openPrice - Math.max(0.45, sellProfitCtrl.partialTpTargetDistUsd * 0.35)
                ).toFixed(2)
              );
              if (earlyLockSl < sellPos.openPrice && (sellPos.sl === 0 || earlyLockSl < sellPos.sl - 0.05)) {
                const lkRes = await modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, sellPos.id, earlyLockSl);
                if (lkRes.ok) {
                  sellPos.sl = earlyLockSl;
                  audioEvents.slMovedBe = true;
                  logs.push({
                    division: '[3. SELL TRAIL]',
                    message: `[SINGLE-TICKET 0.01 LOCK] Target Partial TP (+$${sellProfitCtrl.partialTpTargetDistUsd.toFixed(2)}) tercapai -> Kunci SL awal di $${earlyLockSl.toFixed(2)} & biarkan Dynamic ADX Runner berjalan.`,
                    type: 'success',
                  });
                }
              }
            }
          }

          // 3) DYNAMIC ADX MOMENTUM TRAILING RUNNER Meja 3 + GERBANG SABAR AI (Jangan terburu-buru geser SL+)
          const sellStepSize = sellProfitCtrl.effectiveTrailStepUsd;
          if (!sellProfitCtrl.beTrailGate.allowed) {
            engineState.lastTrailStatus = `SELL Sabar Trail (${sellProfitCtrl.beTrailGate.authorityMode}): ${sellProfitCtrl.beTrailGate.statusReason}`;
          } else if (profitUsdDist >= sellStepSize) {
            let desiredSl: number;
            if (sellProfitCtrl.trailRegime === 'EXHAUSTION_TIGHT') {
              desiredSl = Number((liveAsk + Math.max(minStopLevel + 0.15, sellStepSize)).toFixed(2));
            } else {
              const steps = Math.floor(profitUsdDist / sellStepSize);
              const sellLockFactor = clampServerNumber(meja3Cfg.trailLockFactor, 0.4, 0.25, 0.65, 2);
              const lockedOffset =
                steps === 1
                  ? Math.max(0.45, Number((sellStepSize * sellLockFactor).toFixed(2)))
                  : Number(
                      (
                        (steps - 1) * sellStepSize +
                        sellStepSize * Math.max(0.2, Number((sellLockFactor * 0.75).toFixed(2)))
                      ).toFixed(2)
                    );
              desiredSl = Number((sellPos.openPrice - lockedOffset).toFixed(2));
            }
            const safeTrailTarget = Number(Math.max(desiredSl, liveAsk + minStopLevel).toFixed(2));
            if (
              safeTrailTarget < sellPos.openPrice &&
              (sellPos.sl === 0 || safeTrailTarget < sellPos.sl - 0.05)
            ) {
              const trRes = await modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, sellPos.id, safeTrailTarget);
              if (trRes.ok) {
                audioEvents.slMovedBe = true;
                sellPos.sl = safeTrailTarget;
                engineState.lastTrailStatus = `SELL ${sellProfitCtrl.trailRegime} (Step $${sellStepSize.toFixed(2)}) -> SL $${safeTrailTarget.toFixed(2)} (+$${(sellPos.openPrice - safeTrailTarget).toFixed(2)})`;
                logs.push({
                  division: '[3. SELL TRAIL]',
                  message: `Dynamic ADX Trail SELL [${sellProfitCtrl.trailRegime}] (Profit +$${profitUsdDist.toFixed(2)} · Step $${sellStepSize.toFixed(2)}): SL dikunci di $${safeTrailTarget.toFixed(2)} (+$${(sellPos.openPrice - safeTrailTarget).toFixed(2)} profit terkunci)`,
                  type: 'success',
                });
              } else {
                teamOpsCounters.brokerErrorCount += 1;
                lastError = trRes.error || 'Gagal Dynamic ADX Trail SL SELL';
              }
            } else {
              engineState.lastTrailStatus = `SELL ${sellProfitCtrl.trailRegime} terkunci di $${sellPos.sl.toFixed(2)} (Step $${sellStepSize.toFixed(2)})`;
            }
          } else {
            engineState.lastTrailStatus = `SELL ${sellProfitCtrl.trailRegime} siaga (+$${profitUsdDist.toFixed(2)} / $${sellStepSize.toFixed(2)})`;
          }
        }
      }
      // 9. MEJA 6 CHECK & UNIFIED STATE VALIDATOR: CROSS-REFERENSI ATURAN AI AUDITOR TERBARU VS PENDING OCO/FLIP AKTIF + AUTO UPDATE HARGA/JARAK/MODE
      else {
        let cancelledDueToInvalidation = false;
        let currentIndicators = effectiveIndicators;
        let scoutReplacedPendingCount = 0;

        // PROACTIVE MEJA 4 SCOUT -> AI AUDITOR -> MEJA 1 OCO PENDING REPLACEMENT (FLAT ONLY)
        // Jika Meja 4 mengonfirmasi Reversal/Pullback berlawanan dengan pending OCO lama (mis. 6-TF Bearish tapi FLIP Bullish),
        // AI Auditor langsung batalkan pending lama tanpa jeda 60 detik agar Meja 1 segera memasang OCO searah FLIP.
        if (initialScoutEval.approvedToCommandOco && pendingOrders.length > 0 && !initialScoutEval.pendingMatchesTarget) {
          const oldOrdersToReplace = [...pendingOrders];
          const replaceResults = await Promise.all(
            oldOrdersToReplace.map((po) =>
              cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, po.id)
            )
          );
          const replacedIds = new Set<string>();
          const replacedLabels: string[] = [];
          replaceResults.forEach((cr, idx) => {
            const po = oldOrdersToReplace[idx];
            if (cr.ok) {
              replacedIds.add(po.id);
              cancelledPendingIds.push(po.id);
              delete engineState.pendingOrderTimestamps[po.id];
              removeOrderFromActivePendingConfig(engineState, po.id);
              replacedLabels.push(`${po.orderType} #${po.id}`);
            }
          });
          if (replacedIds.size > 0) {
            scoutReplacedPendingCount = replacedIds.size;
            pendingOrders = pendingOrders.filter((po) => !replacedIds.has(po.id));
            if (pendingOrders.length === 0) {
              engineState.lastOcoPlacedAt = 0;
              engineState.pendingOcoBias = undefined;
              engineState.activePendingConfig = null;
              engineState.pendingReanalyzeUntil = 0;
            }
            logs.push({
              division: '[7. AI AUDITOR]',
              message: `[OVERRIDE GANTI PENDING OCO] Membatalkan ${replacedLabels.join(' & ')} atas laporan Meja 4 (${initialScoutEval.snapshot.proactiveMode} ${initialScoutEval.snapshot.targetBias}) agar Meja 1 langsung memasang ${initialScoutEval.snapshot.targetBias === 'BULLISH' ? 'BUY LIMIT + BUY STOP' : 'SELL LIMIT + SELL STOP'}.`,
              type: 'cyber',
            });
          }
        }

        const preValidation = validateAuditorAgainstActivePendingConfig({
          engineState,
          pendingOrders,
          indicators: currentIndicators,
          liveBid,
          liveAsk,
          minStopLevel,
          now,
        });

        if (engineState.pendingRulesUpdateRefresh || preValidation.hasDiscrepancy) {
          engineState.pendingReanalyzeUntil = 0;
          cachedGoldSpot.expiresAt = 0;
          cachedAdxSnapshot.expiresAt = 0;
          currentIndicators = await fetchM15IndicatorsSnapshot(
            engineState.learning.currentAdxThreshold,
            activeSessionCfg,
            postTickResolved.activeOrderMode,
            postTickResolved.activeAdxOperator,
            postTickResolved.activeBiasMandate,
            (liveBid + liveAsk) / 2
          );
          effectiveIndicators = currentIndicators;

          const reconcileRes = await reconcilePendingOrdersWithAuditorValidator({
            engineState,
            gatewayUrl,
            apiKey,
            secretKey,
            accountId,
            pendingOrders,
            indicators: currentIndicators,
            liveBid,
            liveAsk,
            minStopLevel,
            now,
          });
          logs.push(...reconcileRes.logs);
          if (reconcileRes.cancelledOrderIds.length > 0) {
            cancelledPendingIds.push(...reconcileRes.cancelledOrderIds);
          }
          if (reconcileRes.errors.length > 0 && !lastError) {
            lastError = reconcileRes.errors[0];
          }
          if (reconcileRes.updatedOrders.length > 0) {
            audioEvents.radarBreakout = true;
            const updAdaptiveSl = computeAdaptiveM1SlUsd(currentIndicators.adxM1);
            const updSlPriceDist = Number(Math.max(1.2, updAdaptiveSl.slUsd).toFixed(2));
            for (const upd of reconcileRes.updatedOrders) {
              const matchedPo = pendingOrders.find((p) => p.id === upd.newOrderId);
              const updVol = Math.max(0.01, Number(matchedPo?.volume) || effectiveLotSize);
              placedPendingOrders.push({
                orderId: upd.newOrderId,
                direction: upd.orderType.startsWith('BUY') ? 'BUY' : 'SELL',
                orderType: upd.orderType,
                price: upd.newPrice,
                sl: upd.orderType.startsWith('BUY')
                  ? Number((upd.newPrice - updSlPriceDist).toFixed(2))
                  : Number((upd.newPrice + updSlPriceDist).toFixed(2)),
                tp: upd.orderType.startsWith('BUY')
                  ? Number((upd.newPrice + upd.newDistanceUsd * 2).toFixed(2))
                  : Number((upd.newPrice - upd.newDistanceUsd * 2).toFixed(2)),
                volume: updVol,
                createdAt: new Date(engineState.pendingOrderTimestamps[upd.newOrderId] || now).toISOString(),
              });
            }
            toasts.push({
              type: 'INFO',
              message: `OCO AUTO-UPDATE HARGA/JARAK (${reconcileRes.updatedOrders.length} ORDER)`,
              subMessage: `Aturan AI Auditor ${activeWitaSession} (${reconcileRes.validation.targetOrderMode} · ATR ${activeSessionCfg.atrMult.toFixed(1)}x) diterapkan langsung tanpa restart loop.`,
              tag: '[STATE VALIDATOR // MEJA 1]',
            });
          }
          if (reconcileRes.validation.recommendedAction === 'SWITCH_ORDER_TYPE' && pendingOrders.length === 0) {
            toasts.push({
              type: 'INFO',
              message: `OCO SWITCH MODE -> ${reconcileRes.validation.targetOrderMode}`,
              subMessage: `AI Auditor mengalihkan sesi ${activeWitaSession} ke OCO ${reconcileRes.validation.targetOrderMode}. Memasang order baru otomatis.`,
              tag: '[STATE VALIDATOR // SWITCH MODE]',
            });
          }
          if (reconcileRes.validation.recommendedAction === 'CANCEL_DISALLOWED' && pendingOrders.length === 0) {
            cancelledDueToInvalidation = true;
            nextCondition = 'PAUSED_ADX';
            const cancelledByAiIndicator = reconcileRes.validation.reasons.some(
              (r) => r.includes('COOLDOWN') || r.includes('PAUSE_SIDE')
            );
            nextActiveDesk = cancelledByAiIndicator ? 7 : 1;
            nextStatusLabel = cancelledByAiIndicator
              ? `AI INDICATOR BATALKAN PENDING: ${reconcileRes.validation.reasons[0] || 'COOLDOWN/PAUSE_SIDE'}`
              : `OCO DIBATALKAN RULES AI ${activeWitaSession}: ${currentIndicators.antiFakeoutShortLabel}`;
          }
        } else {
          engineState.lastValidationResult = preValidation;
        }

        const activeIndicators = currentIndicators;
        evaluateLiveProactiveScout(activeIndicators, pendingOrders);
        const activeAdxPassed = Boolean(activeIndicators.entryAllowed);

        if (pendingOrders.length > 0) {
          let maxPendingAgeMs = 0;
          for (const po of pendingOrders) {
            const firstSeen = engineState.pendingOrderTimestamps[po.id] ?? now;
            const ageMs = Math.max(0, now - firstSeen);
            if (ageMs > maxPendingAgeMs) maxPendingAgeMs = ageMs;
          }

          // Lindungi pending OCO hasil Override Meja 4 FLIP maupun AI Indicator News dari Pre-Fill Cancel berbasis bias 6-TF Top-Down lama
          const isOverridePendingProtected =
            engineState.activePendingConfig?.origin === 'PROACTIVE_SCOUT_OVERRIDE' &&
            (engineState.activePendingConfig.overrideBias === 'BULLISH' ||
              engineState.activePendingConfig.overrideBias === 'BEARISH');
          const isNewsOverridePendingProtected =
            engineState.activePendingConfig?.origin === 'NEWS_AI_OVERRIDE' &&
            (engineState.activePendingConfig.overrideBias === 'BULLISH' ||
              engineState.activePendingConfig.overrideBias === 'BEARISH');
          const overrideDirBias = engineState.activePendingConfig?.overrideBias;
          const activeNewsSteeringPreFill = resolveActiveNewsOcoSteering(now);

          // Cek apakah keselarasan Top-Down 6-TF melemah atau Effective Bias (Live 6-TF + Mandat AI / News AI) berbalik arah sebelum Pending Order tereksekusi
          const diCrossoverOpposite = isOverridePendingProtected
            ? (activeIndicators.downTopFlip.downTopBias !== 'CHOPPY' &&
                activeIndicators.downTopFlip.downTopBias !== overrideDirBias) ||
              (activeIndicators.downTopFlip.alignedLowerTfCount === 0 &&
                activeIndicators.downTopFlip.downTopScore < 20)
            : isNewsOverridePendingProtected
              ? !activeNewsSteeringPreFill.isSteeringDirection ||
                activeNewsSteeringPreFill.steeredBias !== overrideDirBias
              : (engineState.pendingOcoBias === 'BULLISH' && activeIndicators.effectiveBias !== 'BULLISH') ||
                (engineState.pendingOcoBias === 'BEARISH' && activeIndicators.effectiveBias !== 'BEARISH');

          let invalidationReason = '';
          if (isOverridePendingProtected) {
            if (diCrossoverOpposite) {
              invalidationReason =
                activeIndicators.downTopFlip.alignedLowerTfCount === 0
                  ? `Ignisi Down-Top Meja 4 (${overrideDirBias}) padam (0/3 TF bawah M1–M15) sebelum pending override tersentuh`
                  : `Down-Top Meja 4 berbalik arah (${overrideDirBias} -> ${activeIndicators.downTopFlip.downTopBias}) sebelum pending override tersentuh`;
            }
          } else if (isNewsOverridePendingProtected) {
            if (diCrossoverOpposite) {
              invalidationReason = activeNewsSteeringPreFill.isSteeringDirection
                ? `Arah AI Indicator News berubah (${overrideDirBias} -> ${activeNewsSteeringPreFill.steeredBias}) sebelum pending news tersentuh`
                : `Jendela katalis Forex Factory (${overrideDirBias}) berakhir sebelum pending news tersentuh`;
            }
          } else if (!activeIndicators.entryAllowed) {
            invalidationReason = activeIndicators.antiFakeoutReason;
          } else if (diCrossoverOpposite) {
            invalidationReason = `Bias Efektif berubah (${engineState.pendingOcoBias} -> ${activeIndicators.effectiveBias}, Mandat AI ${postTickResolved.activeBiasMandate}, Skor ${activeIndicators.topDown.totalScore}/100)`;
          } else if (
            activeTeamParams.meja6Cleaner.preFillCancelStrictness === 'STRICT' &&
            !activeIndicators.topDown.microGatePassed
          ) {
            invalidationReason = `[MEJA 6 STRICT] Momentum Mikro (M5/M1) melemah sebelum pending tersentuh`;
          }

          const shouldExpire5m = maxPendingAgeMs >= meja6ExpiryMs;
          // Order Override (Meja 4 FLIP / News AI) TIDAK PERNAH dibatalkan oleh Pre-Fill Cancel;
          // hanya diperbarui harga/jaraknya hingga tereksekusi atau kadaluarsa normal Meja 6 (shouldExpire5m).
          const shouldCancelPreFill =
            !shouldExpire5m &&
            !isOverridePendingProtected &&
            !isNewsOverridePendingProtected &&
            Boolean(invalidationReason) &&
            (activeTeamParams.meja6Cleaner.preFillCancelStrictness !== 'RELAXED' ||
              diCrossoverOpposite ||
              !activeIndicators.entryAllowed);

          if (shouldExpire5m || shouldCancelPreFill) {
            const ordersToCancel = [...pendingOrders];
            const cancelResults = await Promise.all(
              ordersToCancel.map((po) => cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, po.id))
            );
            const cancelledSet = new Set<string>();
            const cancelledNames: string[] = [];
            let firstCancelError = '';

            cancelResults.forEach((cr, idx) => {
              const po = ordersToCancel[idx];
              if (cr.ok) {
                cancelledSet.add(po.id);
                cancelledPendingIds.push(po.id);
                delete engineState.pendingOrderTimestamps[po.id];
                removeOrderFromActivePendingConfig(engineState, po.id);
                cancelledNames.push(`${po.orderType} #${po.id}`);
              } else if (!firstCancelError) {
                firstCancelError = cr.error || `Gagal hapus ${po.orderType} #${po.id}`;
              }
            });

            if (cancelledSet.size > 0) {
              pendingOrders = pendingOrders.filter((po) => !cancelledSet.has(po.id));
              if (pendingOrders.length === 0) {
                engineState.lastOcoPlacedAt = 0;
                engineState.pendingOcoBias = undefined;
                engineState.activePendingConfig = null;
                persistAccountActivePendingConfig(accountId, null);
                engineState.pendingReanalyzeUntil = now + meja6ReanalyzeMs;
                teamOpsCounters.reanalyzeCycles += 1;
                cachedGoldSpot.expiresAt = 0;
                cachedAdxSnapshot.expiresAt = 0;
              }
              if (shouldExpire5m) {
                teamOpsCounters.expiredPendingCount += 1;
                teamOpsCounters.updatedAt = new Date().toISOString();
                const mins = Math.floor(maxPendingAgeMs / 60000);
                const secs = Math.floor((maxPendingAgeMs % 60000) / 1000);
                logs.push({
                  division: '[6. JURNAL & LAPORAN]',
                  message: `[MEJA 6 AUTO-DEL ${activeTeamParams.meja6Cleaner.pendingExpiryMinutes}M] ${cancelledNames.join(' & ')} tidak tereksekusi (${mins}m ${secs}s) -> dihapus otomatis. Jeda ${activeTeamParams.meja6Cleaner.reanalyzeDelaySec}s analisa ulang sebelum Meja 1 buka OCO baru.`,
                  type: 'warning',
                });
                toasts.push({
                  type: 'WARN',
                  message: `PENDING EXPIRED (>${activeTeamParams.meja6Cleaner.pendingExpiryMinutes} MENIT)`,
                  subMessage: `${cancelledSet.size} Pending Order dihapus Meja 6. Jeda ${activeTeamParams.meja6Cleaner.reanalyzeDelaySec}s analisa ulang harga terbaru.`,
                  tag: `[MEJA 6 // JEDA ${activeTeamParams.meja6Cleaner.reanalyzeDelaySec}s]`,
                });
              } else {
                teamOpsCounters.preFillCancelCount += 1;
                teamOpsCounters.updatedAt = new Date().toISOString();
                cancelledDueToInvalidation = true;
                nextCondition = 'PAUSED_ADX';
                nextActiveDesk = 6;
                nextStatusLabel = `PRE-FILL CANCEL: ${invalidationReason}`;
                logs.push({
                  division: '[6. JURNAL & LAPORAN]',
                  message: `[MEJA 6 PRE-FILL CANCEL] ${cancelledNames.join(' & ')} dibatalkan sebelum tersentuh karena ${invalidationReason}. Jeda ${activeTeamParams.meja6Cleaner.reanalyzeDelaySec}s analisa ulang aktif.`,
                  type: 'warning',
                });
                toasts.push({
                  type: 'WARN',
                  message: 'PENDING ORDER DIBATALKAN (PRE-FILL GUARD)',
                  subMessage: `${invalidationReason}. Jeda ${activeTeamParams.meja6Cleaner.reanalyzeDelaySec}s analisa ulang aktif.`,
                  tag: '[MEJA 6 // ANTI-FAKEOUT]',
                });
              }
            }

            if (firstCancelError) {
              teamOpsCounters.brokerErrorCount += 1;
              lastError = firstCancelError;
              logs.push({
                division: '[6. JURNAL & LAPORAN]',
                message: `[MEJA 6 CANCEL PENDING] Gagal menghapus pending: ${firstCancelError}`,
                type: 'error',
              });
            }
          }
        }

        // 10. KONDISI 0: BELUM ADA POSISI & BELUM ADA PENDING -> DIRECTIONAL DUAL-ENTRY OCO (BULLISH: BUY_LIMIT+BUY_STOP | BEARISH: SELL_LIMIT+SELL_STOP)
        // Termasuk OTORITAS OVERRIDE 6-TF dari Meja 4 (FLIP Down-Top) via AI Auditor (Meja 7) -> Meja 1 OCO!
        if (pendingOrders.length === 0 && !cancelledDueToInvalidation) {
          const finalScoutEval = evaluateLiveProactiveScout(activeIndicators, pendingOrders);
          const useProactiveScoutOverride =
            finalScoutEval.approvedToCommandOco &&
            (finalScoutEval.snapshot.targetBias === 'BULLISH' ||
              finalScoutEval.snapshot.targetBias === 'BEARISH');
          const newsSteering = resolveActiveNewsOcoSteering(now);
          const useNewsDirectionOverride =
            !useProactiveScoutOverride &&
            newsSteering.isSteeringDirection &&
            (newsSteering.steeredBias === 'BULLISH' || newsSteering.steeredBias === 'BEARISH');
          const executionBias: EffectiveDirectionalBias = useProactiveScoutOverride
            ? finalScoutEval.snapshot.targetBias
            : useNewsDirectionOverride && newsSteering.steeredBias
              ? newsSteering.steeredBias
              : activeIndicators.effectiveBias;

          const remReanalyzeMs = engineState.pendingReanalyzeUntil - now;
          const isSidePaused =
            (executionBias === 'BULLISH' && meja2Cfg.cautionMode === 'PAUSE_SIDE') ||
            (executionBias === 'BEARISH' && meja3Cfg.cautionMode === 'PAUSE_SIDE');
          const structureGateBlocked =
            !useProactiveScoutOverride &&
            !useNewsDirectionOverride &&
            (activeTeamParams.meja1Oco.requireStructureConfluence ||
              activeTeamParams.meja1Oco.structureAnchorPriority === 'CONFLUENCE_ONLY') &&
            activeIndicators.marketStructure.confluenceStatus === 'COUNTER_ZONE_WARNING';
          const reversalOpposesExecution =
            activeIndicators.pullbackReversal.reversalDirection === 'NONE' ||
            activeIndicators.pullbackReversal.reversalDirection !== activeIndicators.effectiveBias;
          const aiSweepOrReversalTrapBlocked =
            !useProactiveScoutOverride &&
            !useNewsDirectionOverride &&
            ((activeIndicators.liquiditySweep.adxDmsConfirmed &&
              activeIndicators.liquiditySweep.opposesEffectiveBias &&
              activeIndicators.liquiditySweep.confidenceScore >= 64) ||
              (reversalOpposesExecution &&
                (activeIndicators.pullbackReversal.takeProfitAction === 'REVERSAL_ALERT' ||
                  Boolean(activeIndicators.pullbackReversal.protectedLevelBreached))) ||
              (activeIndicators.pullbackReversal.phase === 'REVERSAL_CONFIRMED' &&
                activeIndicators.pullbackReversal.reversalDirection !== 'NONE' &&
                activeIndicators.pullbackReversal.reversalDirection !== activeIndicators.effectiveBias));

          // Hak VETO hanya di AI Indikator (Meja 5 hanya menganalisis & melapor; tidak ada blokir ganda)
          const aiVolatilityEmergencyVeto = Boolean(
            activeIndicators.atrVolatilitySynergy?.blocksNewEntry
          );

          if (aiVolatilityEmergencyVeto) {
            const liveM5Guard = activeIndicators.atrVolatilitySynergy?.meja5AtrGuard;
            const liveAtrM15 = liveM5Guard?.liveAtrM15 ?? cachedPrecisionBarsSnapshot.atrM15;
            const emergencyCeil = liveM5Guard?.adaptiveCeilingUsd ?? 16.0;
            nextCondition = 'PAUSED_ADX';
            nextActiveDesk = 7;
            nextStatusLabel = `VETO AI INDIKATOR (DARURAT ATR): $${liveAtrM15.toFixed(2)} / $${emergencyCeil.toFixed(2)}`;
            logs.push({
              division: '[7. AI INDICATOR]',
              message: `[VETO AI INDIKATOR] Menahan OCO ${executionBias} berdasarkan laporan Meja 5 — ${activeIndicators.atrVolatilitySynergy?.blockReason || `ATR(M15) $${liveAtrM15.toFixed(2)} melewati batas darurat $${emergencyCeil.toFixed(2)}`}`,
              type: 'warning',
            });
          } else if (!useProactiveScoutOverride && engineState.pendingReanalyzeUntil > 0 && remReanalyzeMs > REANALYZE_TICK_JITTER_MS) {
            const remSec = Math.max(1, Math.ceil(remReanalyzeMs / 1000));
            nextCondition = 'IDLE';
            nextActiveDesk = 6;
            nextStatusLabel = `JEDA ANALISA ULANG (${remSec}s) · CARI HARGA TERBARU`;
            logs.push({
              division: '[1. OCO SETUP]',
              message: `Jeda ${activeTeamParams.meja6Cleaner.reanalyzeDelaySec}s analisa ulang pasca Auto-Del Meja 6 (${remSec}s lagi) — menahan pembukaan order untuk mencari harga terbaru.`,
              type: 'info',
            });
          } else if (
            !useProactiveScoutOverride &&
            !useNewsDirectionOverride &&
            (!activeAdxPassed || !activeIndicators.entryAllowed || executionBias === 'HOLD')
          ) {
            if (activeIndicators.biasAlignmentStatus === 'CONFLICT') {
              teamOpsCounters.biasConflictBlocks += 1;
            }
            if (justFinishedReanalyze) {
              logs.push({
                division: '[1. OCO SETUP]',
                message: `[MEJA 1 RE-ANALYZE] Jeda analisa ulang selesai. Harga terbaru Bid $${liveBid.toFixed(2)} / Ask $${liveAsk.toFixed(2)}.`,
                type: 'info',
              });
            }
            nextCondition = 'PAUSED_ADX';
            nextActiveDesk = 1;
            nextStatusLabel = `${activeIndicators.antiFakeoutShortLabel} · Rules AI ${activeWitaSession}`;
            logs.push({
              division: '[1. OCO SETUP]',
              message: `[ATURAN AI AUDITOR ${activeWitaSession}] ${activeIndicators.antiFakeoutReason}`,
              type: 'warning',
            });
          } else if (aiSweepOrReversalTrapBlocked) {
            nextCondition = 'PAUSED_ADX';
            nextActiveDesk = 1;
            const trapMsg = activeIndicators.liquiditySweep.opposesEffectiveBias
              ? activeIndicators.liquiditySweep.summaryLabel
              : activeIndicators.pullbackReversal.summaryLabel;
            nextStatusLabel = `MEJA 1 ANTI-TRAP AI INDICATOR: ${trapMsg}`;
            logs.push({
              division: '[1. OCO SETUP]',
              message: `[MEJA 1 PATUH AI INDICATOR] Menahan OCO ${activeIndicators.effectiveBias} untuk mencegah jebakan lawan arah: ${trapMsg}.`,
              type: 'warning',
            });
          } else if (structureGateBlocked) {
            nextCondition = 'PAUSED_ADX';
            nextActiveDesk = 1;
            const zoneMsg = activeIndicators.marketStructure.opposingZoneLabel
              ? `Zona lawan dekat: ${activeIndicators.marketStructure.opposingZoneLabel}`
              : `Struktur HH/HL/LH/LL (${activeIndicators.marketStructure.structureBias}) berlawanan dengan bias ${activeIndicators.effectiveBias}`;
            nextStatusLabel = `MEJA 1 FILTER STRUKTUR: ${zoneMsg}`;
            logs.push({
              division: '[1. OCO SETUP]',
              message: `[MEJA 1 STRUCTURE CONFLUENCE GUARD] Menahan OCO ${activeIndicators.effectiveBias} — ${zoneMsg}.`,
              type: 'warning',
            });
          } else if (isSidePaused) {
            nextCondition = 'PAUSED_ADX';
            nextActiveDesk = executionBias === 'BULLISH' ? 2 : 3;
            nextStatusLabel = `MEJA ${executionBias === 'BULLISH' ? '2 BUY' : '3 SELL'} DIJEDA AI AUDITOR (PAUSE_SIDE)`;
            logs.push({
              division: executionBias === 'BULLISH' ? '[2. BUY TRAIL]' : '[3. SELL TRAIL]',
              message: `[PERINTAH AI AUDITOR] Sisi ${executionBias === 'BULLISH' ? 'BUY (Meja 2)' : 'SELL (Meja 3)'} dalam mode PAUSE_SIDE untuk menghentikan pola kesalahan berulang.`,
              type: 'warning',
            });
          } else {
            const targetOrderMode: OcoOrderMode = postTickResolved.activeOrderMode;
            const targetBiasMandate: BiasMandate = postTickResolved.activeBiasMandate;
            const isBullishBias = executionBias === 'BULLISH';
            const dirSide: 'BUY' | 'SELL' = isBullishBias ? 'BUY' : 'SELL';
            const bracketTitle = isBullishBias ? 'BUY LIMIT + BUY STOP' : 'SELL LIMIT + SELL STOP';

            if (justFinishedReanalyze && !useProactiveScoutOverride) {
              logs.push({
                division: '[1. OCO SETUP]',
                message: `[MEJA 1 RE-ANALYZE] Jeda analisa ulang selesai! Harga terbaru Bid $${liveBid.toFixed(2)} / Ask $${liveAsk.toFixed(2)} -> memasang OCO Searah Bias ${executionBias} (${bracketTitle}).`,
                type: 'cyber',
              });
            }

            nextCondition = 'KONDISI_0_OCO_ACTIVE';
            nextActiveDesk = 1;
            // Recompute directional structural precision when FLIP Override or AI News Direction differs from 6-TF bias
            let ocoLimitBaseDist = activeIndicators.limitLegDistanceUsd;
            let ocoStopBaseDist = activeIndicators.stopLegDistanceUsd;
            if (
              (useProactiveScoutOverride || useNewsDirectionOverride) &&
              executionBias !== activeIndicators.effectiveBias
            ) {
              const overrideOcoPrecision = computeStructuralPrecisionSnapshot({
                effectiveBias: executionBias,
                momentumPhase: activeIndicators.topDown.momentumPhase,
                baseLimitDistUsd: activeIndicators.ocoDistanceUsd,
                baseStopDistUsd: activeIndicators.ocoDistanceUsd,
                meja1Cfg: activeTeamParams.meja1Oco,
                marketStructure: activeIndicators.marketStructure,
                spotPrice: (liveBid + liveAsk) / 2,
              });
              ocoLimitBaseDist = overrideOcoPrecision.recommendedLimitDistUsd;
              ocoStopBaseDist = overrideOcoPrecision.recommendedStopDistUsd;
            }
            const newsLimitMult = newsSteering.isSteeringDistance ? newsSteering.limitDistanceMult : 1;
            const newsStopMult = newsSteering.isSteeringDistance ? newsSteering.stopDistanceMult : 1;
            const limitDist = Math.min(
              18,
              Math.max(
                minStopLevel,
                Number(
                  (ocoLimitBaseDist * activeTeamParams.meja1Oco.limitLegMult * newsLimitMult).toFixed(2)
                )
              )
            );
            const stopDist = Math.min(
              18,
              Math.max(
                minStopLevel,
                Number(
                  (ocoStopBaseDist * activeTeamParams.meja1Oco.stopLegMult * newsStopMult).toFixed(2)
                )
              )
            );

            if (newsSteering.isActivelySteeringOco) {
              logs.push({
                division: '[1. OCO SETUP]',
                message: `[AI INDICATOR NEWS -> MEJA 1 OCO] Katalis "${newsSteering.primaryCatalystTitle}" (${newsSteering.xauBias} ${newsSteering.confidence}% · Vol ${newsSteering.volatilityLevel}): ${
                  useNewsDirectionOverride
                    ? `Arah OCO diarahkan otomatis ${activeIndicators.effectiveBias} -> ${executionBias} (${bracketTitle})`
                    : useProactiveScoutOverride
                      ? `Prioritas FLIP Override ${executionBias} tetap dijaga`
                      : `Arah mengikuti teknikal ${executionBias}`
                } · Jarak OCO LIM ${newsLimitMult.toFixed(2)}x ($${limitDist.toFixed(2)}) / STP ${newsStopMult.toFixed(2)}x ($${stopDist.toFixed(2)}).`,
                type: 'cyber',
              });
            }

            const limitOrderType: 'BUY_LIMIT' | 'SELL_LIMIT' = isBullishBias ? 'BUY_LIMIT' : 'SELL_LIMIT';
            const stopOrderType: 'BUY_STOP' | 'SELL_STOP' = isBullishBias ? 'BUY_STOP' : 'SELL_STOP';
            const limitPrice = isBullishBias
              ? Number((liveBid - limitDist).toFixed(2))
              : Number((liveAsk + limitDist).toFixed(2));
            const stopPrice = isBullishBias
              ? Number((liveAsk + stopDist).toFixed(2))
              : Number((liveBid - stopDist).toFixed(2));

            const limitRoleLabel = isBullishBias
              ? `Buy Limit (Pullback${activeIndicators.priorityLeg === 'LIMIT' ? ' · Prioritas' : ''})`
              : `Sell Limit (Pullback${activeIndicators.priorityLeg === 'LIMIT' ? ' · Prioritas' : ''})`;
            const stopRoleLabel = isBullishBias
              ? `Buy Stop (Breakout${activeIndicators.priorityLeg === 'STOP' ? ' · Prioritas' : ''})`
              : `Sell Stop (Breakout${activeIndicators.priorityLeg === 'STOP' ? ' · Prioritas' : ''})`;

            const sideSlMult = isBullishBias ? meja2Cfg.slScaleMult : meja3Cfg.slScaleMult;
            const sideCautionMode = isBullishBias ? meja2Cfg.cautionMode : meja3Cfg.cautionMode;
            const adaptiveM1Sl = computeScaledAdaptiveSlUsd(activeIndicators.adxM1, sideSlMult);
            const ocoSetupGrade = evaluateServerSetupQualityGrade({
              indicators: activeIndicators,
              liveSpread,
              meja5: activeTeamParams.meja5Risk,
            });
            const ocoLotAudit = computeServerAdaptiveLotAudit({
              equityIdr: liveEquityIdr,
              manualBaseBalanceIdr: baseBalanceIdr,
              capitalSource: liveCapital.source,
              rawExnessBalance: liveCapital.rawBalance,
              rawExnessCurrency: liveCapital.currency,
              plan: latestSyncedCompoundingPlan,
              effectiveSlUsd: adaptiveM1Sl.slUsd,
              usdIdrRate: usdIdr,
              setupGrade: ocoSetupGrade,
              meja5: activeTeamParams.meja5Risk,
              aiContext: {
                auditorCooldownActive: activeAuditorCooldownUntil > now,
                sideCautionMode,
                biasAlignmentStatus: activeIndicators.biasAlignmentStatus,
                marketStructure: activeIndicators.marketStructure,
              },
            });
            liveLotAudit = ocoLotAudit;
            const ocoExecutionLot = ocoLotAudit.finalLot;

            const scoutModeTag = useProactiveScoutOverride
              ? finalScoutEval.snapshot.overridesTopDown6Tf
                ? `OVERRIDE 6-TF ${finalScoutEval.snapshot.topDownBiasBeforeOverride}→FLIP ${executionBias}`
                : `SCOUT ${finalScoutEval.snapshot.proactiveMode} ${executionBias}`
              : useNewsDirectionOverride
                ? `NEWS AI ${executionBias} (${newsSteering.confidence}%)`
                : newsSteering.isSteeringDistance
                  ? `OCO ${executionBias} · NEWS DIST ${newsLimitMult.toFixed(2)}x/${newsStopMult.toFixed(2)}x`
                  : `OCO ${executionBias}`;
            nextStatusLabel = `KONDISI 0: ${scoutModeTag} (${isBullishBias ? `BL -$${limitDist.toFixed(2)} / BS +$${stopDist.toFixed(2)}` : `SL +$${limitDist.toFixed(2)} / SS -$${stopDist.toFixed(2)}`}) · ${ocoExecutionLot.toFixed(2)} LOT (${ocoLotAudit.setupGrade}${ocoLotAudit.aPlusBoostApplied ? ` · AI ${ocoLotAudit.aiLotMultiplier.toFixed(2)}x` : ''})`;

            const [limitRes, stopRes] = await Promise.all([
              placeBrokerOrderBackend(gatewayUrl, apiKey, secretKey, accountId, {
                type: limitOrderType,
                volume: ocoExecutionLot,
                price: limitPrice,
              }),
              placeBrokerOrderBackend(gatewayUrl, apiKey, secretKey, accountId, {
                type: stopOrderType,
                volume: ocoExecutionLot,
                price: stopPrice,
              }),
            ]);

            if (limitRes.ok && stopRes.ok) {
              teamOpsCounters.ocoPlaced += 1;
              if (
                activeIndicators.precision.limitAnchorSource !== 'ATR_FALLBACK' ||
                activeIndicators.precision.stopAnchorSource !== 'ATR_FALLBACK'
              ) {
                teamOpsCounters.swingSnapPlaced += 1;
              }
              teamOpsCounters.consecutiveFlipCount = 0;
              teamOpsCounters.updatedAt = new Date().toISOString();
              engineState.reanchorCountCycle = 0;
              engineState.lastReanchorAt = now;
              engineState.lastReanchorReason = useProactiveScoutOverride
                ? `Mandat FLIP Scout (${finalScoutEval.snapshot.proactiveMode}): ${activeIndicators.downTopFlip.structureTrigger}`
                : `Jangkar awal: LIM ${activeIndicators.precision.limitAnchorSource} / STP ${activeIndicators.precision.stopAnchorSource}`;
              engineState.profitRuntime.reanchorCountCycle = 0;
              engineState.profitRuntime.lastReanchorReason = engineState.lastReanchorReason;
              audioEvents.radarBreakout = true;
              const placedAtMs = Date.now();
              const createdIso = new Date(placedAtMs).toISOString();
              const limitOrderId = limitRes.orderId || `${isBullishBias ? 'BL' : 'SL'}-${placedAtMs}`;
              const stopOrderId = stopRes.orderId || `${isBullishBias ? 'BS' : 'SS'}-${placedAtMs}`;
              const adaptiveSlPriceDist = Number(Math.max(1.2, adaptiveM1Sl.slUsd).toFixed(2));
              engineState.lastOcoPlacedAt = placedAtMs;
              engineState.pendingOcoBias = isBullishBias ? 'BULLISH' : 'BEARISH';
              engineState.orderMode = targetOrderMode;
              engineState.biasMandate = targetBiasMandate;
              engineState.pendingOrderTimestamps[limitOrderId] = placedAtMs;
              engineState.pendingOrderTimestamps[stopOrderId] = placedAtMs;
              engineState.activePendingConfig = buildActivePendingOrderConfig({
                directiveId: activeDirective?.id || '',
                updatedAt: authoritativeTs || placedAtMs,
                session: activeWitaSession,
                orderMode: targetOrderMode,
                adxOperator: postTickResolved.activeAdxOperator,
                biasMandate: targetBiasMandate,
                effectiveBias: executionBias,
                sessionParams: activeSessionCfg,
                dmsBias: isBullishBias ? 'BULLISH' : 'BEARISH',
                ocoDistanceUsd: activeIndicators.ocoDistanceUsd,
                buyStopDistanceUsd: ocoStopBaseDist,
                sellStopDistanceUsd: ocoLimitBaseDist,
                limitLegDistanceUsd: ocoLimitBaseDist,
                stopLegDistanceUsd: ocoStopBaseDist,
                anchorBid: liveBid,
                anchorAsk: liveAsk,
                origin: useProactiveScoutOverride
                  ? 'PROACTIVE_SCOUT_OVERRIDE'
                  : useNewsDirectionOverride
                    ? 'NEWS_AI_OVERRIDE'
                    : 'TOP_DOWN_OCO',
                overrideBias: useProactiveScoutOverride || useNewsDirectionOverride ? executionBias : null,
                authorizedBy: useProactiveScoutOverride
                  ? 'AI_INDICATOR'
                  : useNewsDirectionOverride
                    ? 'NEWS_AI'
                    : 'TOP_DOWN_6TF',
                entries: [
                  {
                    orderId: limitOrderId,
                    orderType: limitOrderType,
                    price: limitPrice,
                    distanceUsd: limitDist,
                    volume: ocoExecutionLot,
                    source: 'OCO',
                    placedAt: placedAtMs,
                  },
                  {
                    orderId: stopOrderId,
                    orderType: stopOrderType,
                    price: stopPrice,
                    distanceUsd: stopDist,
                    volume: ocoExecutionLot,
                    source: 'OCO',
                    placedAt: placedAtMs,
                  },
                ],
              });
              persistAccountActivePendingConfig(accountId, engineState.activePendingConfig);
              placedPendingOrders.push(
                {
                  orderId: limitOrderId,
                  direction: dirSide,
                  orderType: limitOrderType,
                  price: limitPrice,
                  sl: isBullishBias
                    ? Number((limitPrice - adaptiveSlPriceDist).toFixed(2))
                    : Number((limitPrice + adaptiveSlPriceDist).toFixed(2)),
                  tp: isBullishBias
                    ? Number((limitPrice + limitDist * 2).toFixed(2))
                    : Number((limitPrice - limitDist * 2).toFixed(2)),
                  volume: ocoExecutionLot,
                  createdAt: createdIso,
                },
                {
                  orderId: stopOrderId,
                  direction: dirSide,
                  orderType: stopOrderType,
                  price: stopPrice,
                  sl: isBullishBias
                    ? Number((stopPrice - adaptiveSlPriceDist).toFixed(2))
                    : Number((stopPrice + adaptiveSlPriceDist).toFixed(2)),
                  tp: isBullishBias
                    ? Number((stopPrice + stopDist * 2).toFixed(2))
                    : Number((stopPrice - stopDist * 2).toFixed(2)),
                  volume: ocoExecutionLot,
                  createdAt: createdIso,
                }
              );

              if (useProactiveScoutOverride) {
                const scoutSnap = finalScoutEval.snapshot;
                const scoutModeLabel: 'REVERSAL' | 'PULLBACK' =
                  scoutSnap.proactiveMode === 'PULLBACK' ? 'PULLBACK' : 'REVERSAL';
                engineState.lastProactiveScoutOcoAt = placedAtMs;
                engineState.lastProactiveScoutDir = dirSide;
                engineState.lastFlipInfo = `${scoutModeLabel} SCOUT ${executionBias}${scoutSnap.overridesTopDown6Tf ? ` (AI Indikator Valid · Override 6-TF ${scoutSnap.topDownBiasBeforeOverride})` : ' (AI Indikator Valid)'} -> OCO ${bracketTitle}`;

                const relayObj: ScoutRelayEvent = {
                  id: `SCOUT-RELAY-${placedAtMs}`,
                  timestamp: createdIso,
                  mode: scoutModeLabel,
                  direction: dirSide,
                  overridesTopDown6Tf: scoutSnap.overridesTopDown6Tf,
                  topDownBiasBeforeOverride: scoutSnap.topDownBiasBeforeOverride,
                  replacedPendingCount: scoutReplacedPendingCount,
                  triggerSummary: `${activeIndicators.downTopFlip.structureTrigger} · Skor Down-Top ${activeIndicators.downTopFlip.downTopScore}/${activeIndicators.downTopFlip.minRequiredScore}`,
                  meja4Report: scoutSnap.overridesTopDown6Tf
                    ? `⚡ FLIP ${executionBias}! Down-Top M1–M15 lolos (${activeIndicators.downTopFlip.downTopScore}/${activeIndicators.downTopFlip.minRequiredScore})`
                    : `⚡ ${scoutModeLabel} ${executionBias}! Down-Top + ${activeIndicators.downTopFlip.structureTrigger}`,
                  auditorCommand: `✅ VALID AI INDIKATOR! Eksekusi ${isBullishBias ? 'BUY LIMIT+STOP' : 'SELL LIMIT+STOP'}!`,
                  meja1Ack:
                    scoutReplacedPendingCount > 0
                      ? `🫡 Ganti ${scoutReplacedPendingCount} pending → OCO ${dirSide} (Terkunci AI Indikator)!`
                      : `🫡 Siap! OCO ${dirSide} aktif & terkunci otorisasi AI Indikator!`,
                };
                scoutRelayEvent = relayObj;
                engineState.lastScoutRelayEvent = relayObj;

                const topDownRefLog = scoutSnap.topDownBiasBeforeOverride || 'HOLD';
                logs.push(
                  {
                    division: '[4. FLIP TRIGGER]',
                    message: `[MEJA 4 FLIP → MEJA 7 AI INDICATOR] Skor Down-Top M1–M15 (${activeIndicators.downTopFlip.downTopScore}/${activeIndicators.downTopFlip.minRequiredScore}) lolos ambang batas (${executionBias} · ${activeIndicators.downTopFlip.structureTriggerDetail}) → Mengirim hasil analisa ke Meja 7 (AI Indikator) untuk validasi.`,
                    type: 'cyber',
                  },
                  {
                    division: '[7. AI INDICATOR]',
                    message: scoutSnap.overridesTopDown6Tf
                      ? `[AI INDICATOR VALID · TERUSKAN KE OCO] Analisa FLIP ${executionBias} dari Meja 4 dinyatakan VALID (Down-Top lolos) → Menerbitkan Otorisasi Resmi ke Meja 1 untuk eksekusi ${bracketTitle} (mengesampingkan ADX Top-Down ${topDownRefLog}).`
                      : `[AI INDICATOR VALID · TERUSKAN KE OCO] Analisa FLIP ${executionBias} dari Meja 4 dinyatakan VALID (Down-Top lolos) → Memerintahkan Meja 1 eksekusi ${bracketTitle}.`,
                    type: 'cyber',
                  },
                  {
                    division: '[1. OCO SETUP]',
                    message: `[OCO EKSEKUSI PERINTAH AI INDICATOR · ${executionBias} · ${bracketTitle}${scoutReplacedPendingCount > 0 ? ` · GANTI ${scoutReplacedPendingCount} PENDING LAMA` : ''}] ${limitRoleLabel} @ $${limitPrice.toFixed(2)} & ${stopRoleLabel} @ $${stopPrice.toFixed(2)} | Lot ${ocoExecutionLot.toFixed(2)} · SL M1 -$${adaptiveM1Sl.slUsd.toFixed(2)} · Terkunci Otorisasi AI Indikator (kebal pembatalan ADX berlawanan).`,
                    type: 'success',
                  }
                );
                toasts.push({
                  type: 'INFO',
                  message: `M4 FLIP → M7 AI INDICATOR VALID → OCO ${bracketTitle}`,
                  subMessage: `Down-Top ${activeIndicators.downTopFlip.downTopScore}/${activeIndicators.downTopFlip.minRequiredScore} (${activeIndicators.downTopFlip.structureTrigger})${scoutReplacedPendingCount > 0 ? ` · Mengganti ${scoutReplacedPendingCount} pending lama` : ''}.`,
                  tag: '[ESTAFET M4 → M7 → M1]',
                });
              } else {
                const placedOpSym = formatAdxOp(postTickResolved.activeAdxOperator);
                const sessionFilterTag = activeIndicators.sessionBiasFilter
                  ? ` · AI Sesi ${activeIndicators.sessionBiasFilter.regimeLabel} (${activeIndicators.sessionBiasFilter.rawBiasMandate}->${activeIndicators.sessionBiasFilter.filteredBiasMandate} · Cocok ${activeIndicators.sessionBiasFilter.structureMatchScore}/100)`
                  : '';
                logs.push({
                  division: '[1. OCO SETUP]',
                  message: `[OCO SEARAH BIAS ${executionBias} · ${bracketTitle}] ${limitRoleLabel} (${isBullishBias ? `-$${limitDist.toFixed(2)} < Bid` : `+$${limitDist.toFixed(2)} > Ask`} @ $${limitPrice.toFixed(2)}) & ${stopRoleLabel} (${isBullishBias ? `+$${stopDist.toFixed(2)} > Ask` : `-$${stopDist.toFixed(2)} < Bid`} @ $${stopPrice.toFixed(2)}) | Fase ${activeIndicators.topDown.momentumPhase} (Base $${activeIndicators.ocoDistanceUsd.toFixed(2)} · Prioritas ${activeIndicators.priorityLeg}) | Mandat AI ${targetBiasMandate}${sessionFilterTag} · Skor 6-TF ${activeIndicators.topDown.totalScore}/${activeIndicators.topDown.minScoreRequired} · ADX H4 ${activeIndicators.adx14.toFixed(1)} (${placedOpSym}${activeSessionCfg.adxH4}) · SL Adaptif M1 -$${adaptiveM1Sl.slUsd.toFixed(2)} · Lot ${ocoExecutionLot.toFixed(2)} [${ocoLotAudit.aiAuditorVerdict} · Progres 1M ${ocoLotAudit.targetProgressPct?.toFixed(2) ?? '0.00'}%]`,
                  type: 'success',
                });
              }
            } else {
              teamOpsCounters.rollbackCount += 1;
              teamOpsCounters.brokerErrorCount += 1;
              teamOpsCounters.updatedAt = new Date().toISOString();
              // Rollback jika hanya satu kaki yang berhasil terpasang agar prinsip OCO tetap terjaga
              if (limitRes.ok && limitRes.orderId) {
                await cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, limitRes.orderId);
              }
              if (stopRes.ok && stopRes.orderId) {
                await cancelBrokerPendingBackend(gatewayUrl, apiKey, secretKey, accountId, stopRes.orderId);
              }
              lastError = limitRes.error || stopRes.error || `Gagal memasang bracket ${bracketTitle} bersamaan`;
              lastRawResponse = limitRes.rawResponse || stopRes.rawResponse || '';
              logs.push({
                division: '[1. OCO SETUP]',
                message: `Gagal pasang OCO Searah Bias ${bracketTitle}: ${lastError}`,
                type: 'error',
              });
            }
          }
        }
        // 11. OCO ALREADY ARMED & WAITING FILL (< meja6ExpiryMs)
        else if (pendingOrders.length > 0) {
          let maxAgeMs = 0;
          for (const po of pendingOrders) {
            const age = Math.max(0, now - (engineState.pendingOrderTimestamps[po.id] ?? now));
            if (age > maxAgeMs) maxAgeMs = age;
          }
          const remSecTotal = Math.max(0, Math.ceil((meja6ExpiryMs - maxAgeMs) / 1000));
          const remMin = Math.floor(remSecTotal / 60);
          const remSec = String(remSecTotal % 60).padStart(2, '0');
          const armedIsBull = pendingOrders.every((po) => String(po.orderType || '').toUpperCase().startsWith('BUY'));
          const armedIsBear = pendingOrders.every((po) => String(po.orderType || '').toUpperCase().startsWith('SELL'));
          const armedOverrideTag =
            engineState.activePendingConfig?.origin === 'PROACTIVE_SCOUT_OVERRIDE'
              ? 'FLIP OVERRIDE '
              : engineState.activePendingConfig?.origin === 'NEWS_AI_OVERRIDE'
                ? 'NEWS AI '
                : '';
          const armedOrdersCfg = Object.values(engineState.activePendingConfig?.orders || {});
          const armedLimitDist =
            armedOrdersCfg.find((o) => String(o.orderType).includes('LIMIT'))?.distanceUsd ??
            activeIndicators.limitLegDistanceUsd;
          const armedStopDist =
            armedOrdersCfg.find((o) => String(o.orderType).includes('STOP'))?.distanceUsd ??
            activeIndicators.stopLegDistanceUsd;
          const armedLabel = armedIsBull
            ? `BUY LIMIT -$${armedLimitDist.toFixed(2)} + BUY STOP +$${armedStopDist.toFixed(2)}`
            : armedIsBear
              ? `SELL LIMIT +$${armedLimitDist.toFixed(2)} + SELL STOP -$${armedStopDist.toFixed(2)}`
              : `${activeIndicators.ocoBracketPairLabel}`;

          nextCondition = 'KONDISI_0_OCO_ACTIVE';
          nextActiveDesk = 1;
          nextStatusLabel = `${armedOverrideTag}OCO ${armedIsBull ? 'BULLISH' : armedIsBear ? 'BEARISH' : activeIndicators.effectiveBias} (${armedLabel}) · AUTO-DEL ${remMin}:${remSec}`;
        }
      }
    }
  }

  if (accountData.balance !== null) {
    engineState.lastBalanceIdr = accountData.balance;
  }

  const effectiveCooldownUntil = activeAuditorCooldownUntil;

  const effectiveAdxPassed = Boolean(effectiveIndicators.entryAllowed);

  // Pelacakan Konflik Berulang (Mandat Bias AI Sesi vs Live 6-TF) -> Picu Evaluasi Ulang Otomatis AI Auditor (Meja 7)
  const CONFLICT_AUTO_AUDIT_TICKS = 3;
  const CONFLICT_AUTO_AUDIT_COOLDOWN_MS = 90 * 1000; // Anti-spam responsif: maks 1x tiap 90 detik
  let conflictAutoAuditTrigger: {
    session: TradingSessionKey;
    currentMandate: BiasMandate;
    live6TfBias: DmsBias;
    live6TfScore: number;
    consecutiveTicks: number;
    reason: string;
    triggeredAt: string;
  } | null = null;

  const isBiasMandateConflictNow =
    positions.length === 0 &&
    !meetingPauseActive &&
    activeAuditorCooldownUntil <= now &&
    effectiveIndicators.biasAlignmentStatus === 'CONFLICT' &&
    (postTickResolved.activeBiasMandate === 'BULLISH_ONLY' ||
      postTickResolved.activeBiasMandate === 'BEARISH_ONLY');

  if (isBiasMandateConflictNow) {
    const conflictSig = `${activeWitaSession}:${postTickResolved.activeBiasMandate}:${effectiveIndicators.topDown.consensusBias}`;
    if (engineState.lastConflictSignature === conflictSig) {
      engineState.consecutiveBiasConflictTicks += 1;
    } else {
      engineState.lastConflictSignature = conflictSig;
      engineState.consecutiveBiasConflictTicks = 1;
    }
    const cooldownElapsed =
      now - (engineState.lastConflictAutoAuditAt || 0) >= CONFLICT_AUTO_AUDIT_COOLDOWN_MS;
    if (
      engineState.consecutiveBiasConflictTicks >= CONFLICT_AUTO_AUDIT_TICKS &&
      cooldownElapsed &&
      Boolean(getGeminiClient())
    ) {
      const triggeredTicks = engineState.consecutiveBiasConflictTicks;
      engineState.lastConflictAutoAuditAt = now;
      engineState.consecutiveBiasConflictTicks = 0;
      conflictAutoAuditTrigger = {
        session: activeWitaSession,
        currentMandate: postTickResolved.activeBiasMandate,
        live6TfBias: effectiveIndicators.topDown.consensusBias,
        live6TfScore: effectiveIndicators.topDown.totalScore,
        consecutiveTicks: triggeredTicks,
        reason: effectiveIndicators.antiFakeoutShortLabel,
        triggeredAt: new Date(now).toISOString(),
      };
      logs.push({
        division: '[7. AI AUDITOR]',
        message: `[AUTO-EVALUASI KONFLIK BERULANG] Mandat ${postTickResolved.activeBiasMandate} bentrok dengan 6-TF ${effectiveIndicators.topDown.consensusBias} (Skor ${effectiveIndicators.topDown.totalScore}/100) selama ${triggeredTicks} siklus beruntun di sesi ${activeWitaSession} -> Memicu evaluasi ulang otomatis Meja 7 untuk menyelaraskan mandat sesi.`,
        type: 'cyber',
      });
    }
  } else if (effectiveIndicators.biasAlignmentStatus !== 'CONFLICT') {
    engineState.consecutiveBiasConflictTicks = 0;
    engineState.lastConflictSignature = '';
  }

  // Auto-Evaluasi Meja 7 saat 2x loss beruntun agar belajar cepat dari kesalahan tanpa menunggu trade ke-5
  const LOSS_STREAK_AUTO_AUDIT_COOLDOWN_MS = 10 * 60 * 1000;
  let lossStreakAutoAuditTrigger: {
    session: TradingSessionKey;
    consecutiveLosses: number;
    lastMeetingSummary: string;
    reason: string;
    triggeredAt: string;
  } | null = null;
  if (
    !conflictAutoAuditTrigger &&
    positions.length === 0 &&
    !meetingPauseActive &&
    activeAuditorCooldownUntil <= now &&
    engineState.learning.consecutiveLosses >= 2 &&
    now - engineState.lastLossStreakAutoAuditAt >= LOSS_STREAK_AUTO_AUDIT_COOLDOWN_MS &&
    Boolean(getGeminiClient())
  ) {
    engineState.lastLossStreakAutoAuditAt = now;
    const lastMeetSummary = engineState.meetingSession?.mistakeSummary
      ? `${engineState.meetingSession.mistakeSummary} | Sintesis: ${engineState.meetingSession.aiSynthesis}`
      : 'Belum ada notulen rapat 30s terakhir';
    lossStreakAutoAuditTrigger = {
      session: activeWitaSession,
      consecutiveLosses: engineState.learning.consecutiveLosses,
      lastMeetingSummary: lastMeetSummary.slice(0, 260),
      reason: `${engineState.learning.consecutiveLosses}x LOSS beruntun terdeteksi di sesi ${activeWitaSession} -> Meja 7 wajib audit akar kesalahan Meja 1–6 dan perbarui aturan belajar.`,
      triggeredAt: new Date(now).toISOString(),
    };
    logs.push({
      division: '[7. AI AUDITOR]',
      message: `[AUTO-EVALUASI BELAJAR KESALAHAN] ${engineState.learning.consecutiveLosses}x LOSS beruntun di sesi ${activeWitaSession} -> Memicu audit root-cause Meja 7 secara otomatis untuk memperbaiki logika Meja 1–6.`,
      type: 'cyber',
    });
  }

  // Auto-Kalibrasi Manajemen Risiko SL- / SL BE / SL+ saat pola SL berubah signifikan
  const SL_PATTERN_AUTO_AUDIT_COOLDOWN_MS = 10 * 60 * 1000;
  let slPatternAutoAuditTrigger: {
    session: TradingSessionKey;
    patternCode: 'BE_STREAK_EARLY' | 'SL_PLUS_LOW_CAPTURE' | 'SL_MINUS_SIDE_DRIFT';
    affectedSide: 'BUY' | 'SELL' | 'ALL';
    summary: string;
    reason: string;
    triggeredAt: string;
  } | null = null;
  if (
    !conflictAutoAuditTrigger &&
    !lossStreakAutoAuditTrigger &&
    !meetingPauseActive &&
    activeAuditorCooldownUntil <= now &&
    now - engineState.lastSlPatternAutoAuditAt >= SL_PATTERN_AUTO_AUDIT_COOLDOWN_MS &&
    Boolean(getGeminiClient()) &&
    Array.isArray(engineState.recentSlOutcomes) &&
    engineState.recentSlOutcomes.length >= 2
  ) {
    const outcomes = engineState.recentSlOutcomes;
    const last2 = outcomes.slice(-2);
    const last4 = outcomes.slice(-4);
    const latestAt = outcomes[outcomes.length - 1]?.at || 0;
    const recentWinsWithCapture = outcomes.filter(
      (o) => o.status === 'WIN' && typeof o.capturePct === 'number'
    );
    const avgRecentCapture =
      recentWinsWithCapture.length >= 2
        ? Math.round(
            recentWinsWithCapture.reduce((s, o) => s + (o.capturePct ?? 0), 0) /
              recentWinsWithCapture.length
          )
        : 100;
    const buyLossesLast4 = last4.filter((o) => o.direction === 'BUY' && o.status === 'LOSS').length;
    const sellLossesLast4 = last4.filter((o) => o.direction === 'SELL' && o.status === 'LOSS').length;

    let detectedPattern: 'BE_STREAK_EARLY' | 'SL_PLUS_LOW_CAPTURE' | 'SL_MINUS_SIDE_DRIFT' | null =
      null;
    let affectedSide: 'BUY' | 'SELL' | 'ALL' = 'ALL';
    let patternSummary = '';
    let patternReason = '';

    if (last2.length === 2 && last2.every((o) => o.status === 'BE')) {
      detectedPattern = 'BE_STREAK_EARLY';
      affectedSide = last2[0].direction === last2[1].direction ? last2[0].direction : 'ALL';
      patternSummary = `2x SL BE beruntun (${affectedSide}) — pemicu SL BE terlalu cepat memotong runner.`;
      patternReason = `Pola 2x SL BE beruntun terdeteksi di sesi ${activeWitaSession} (${affectedSide}) -> Meja 7 wajib kalibrasi beTriggerAtrMult, minBeHoldSec, & beLockBufferUsd untuk Meja BUY/SELL.`;
    } else if (recentWinsWithCapture.length >= 2 && avgRecentCapture < 45) {
      detectedPattern = 'SL_PLUS_LOW_CAPTURE';
      const lastWinDir = recentWinsWithCapture[recentWinsWithCapture.length - 1]?.direction || 'ALL';
      affectedSide =
        recentWinsWithCapture.every((o) => o.direction === lastWinDir) ? lastWinDir : 'ALL';
      patternSummary = `Avg Runner Capture SL+ turun ke ${avgRecentCapture}% (<45%) pada ${recentWinsWithCapture.length} trade profit.`;
      patternReason = `Efisiensi Trailing SL+ rendah (capture ${avgRecentCapture}%) di sesi ${activeWitaSession} -> Meja 7 wajib perbarui stepTrailUsd, trailLockFactor, dan expansion/exhaustion multiplier.`;
    } else if (buyLossesLast4 >= 2 || sellLossesLast4 >= 2) {
      detectedPattern = 'SL_MINUS_SIDE_DRIFT';
      affectedSide =
        buyLossesLast4 >= 2 && sellLossesLast4 >= 2
          ? 'ALL'
          : buyLossesLast4 >= 2
            ? 'BUY'
            : 'SELL';
      const lossCountSide = Math.max(buyLossesLast4, sellLossesLast4);
      patternSummary = `${lossCountSide}x SL- LOSS dari 4 trade terakhir pada sisi ${affectedSide}.`;
      patternReason = `Pergeseran pola SL- LOSS (${lossCountSide}/4 pada sisi ${affectedSide}) di sesi ${activeWitaSession} -> Meja 7 wajib kalibrasi ulang slScaleMult & cutLossDelaySec serta sinkronkan ke posisi berjalan & baru.`;
    }

    if (detectedPattern) {
      const sig = `${detectedPattern}:${affectedSide}:${latestAt}`;
      if (sig !== engineState.lastSlPatternSignature) {
        engineState.lastSlPatternSignature = sig;
        engineState.lastSlPatternAutoAuditAt = now;
        slPatternAutoAuditTrigger = {
          session: activeWitaSession,
          patternCode: detectedPattern,
          affectedSide,
          summary: patternSummary,
          reason: patternReason,
          triggeredAt: new Date(now).toISOString(),
        };
        logs.push({
          division: '[7. AI AUDITOR]',
          message: `[AUTO-KALIBRASI SL-/BE/SL+] ${patternSummary} -> Memicu audit Meja 7 untuk memperbarui aturan risiko Meja BUY & SELL.`,
          type: 'cyber',
        });
      }
    }
  }

  const tickDeskCompliance = buildDeskCommandComplianceMatrix({
    indicators: effectiveIndicators,
    teamParams: postTickResolved.teamDeskParams,
    lotAudit: liveLotAudit,
    liveExnessCapital: liveCapital,
    meetingSession: engineState.meetingSession,
    liveSpread,
    activeSession: activeWitaSession,
    activePendingConfig: engineState.activePendingConfig,
    lastValidationResult: engineState.lastValidationResult ?? null,
  });

  // 8B. Anti-Deadlock Guard (15m Auto-Downgrade Mandat Terblokir -> AUTO_6TF + 15m/25% OCO Auto-Decay)
  const tickNewsSnap = getEnrichedMeja6NewsIntelSnapshot(now, {
    spotPrice: (liveBid + liveAsk) / 2,
    activeSession: activeWitaSession,
    effectiveBias: effectiveIndicators.effectiveBias,
    dmsBias: effectiveIndicators.dmsBias,
    structureBias: effectiveIndicators.marketStructure?.structureBias,
    adxH4: effectiveIndicators.adx14,
    adxM15: effectiveIndicators.adxM15,
    diDiffM15: effectiveIndicators.diDiff,
    atrM15: effectiveIndicators.atrVolatilitySynergy?.atrM15 ?? cachedPrecisionBarsSnapshot.atrM15 ?? 2.5,
    opposingLiquiditySweepActive: Boolean(
      effectiveIndicators.liquiditySweep &&
        effectiveIndicators.liquiditySweep.sweepType !== 'NONE' &&
        effectiveIndicators.liquiditySweep.opposesEffectiveBias
    ),
    opposingSweepLabel:
      effectiveIndicators.liquiditySweep &&
      effectiveIndicators.liquiditySweep.sweepType !== 'NONE' &&
      effectiveIndicators.liquiditySweep.opposesEffectiveBias
        ? effectiveIndicators.liquiditySweep.summaryLabel
        : null,
  });
  const tickSessionTargetsSnap = getDualSessionTargetSnapshot(activeWitaSession, now);
  const tickAntiDeadlockRes = evaluateAntiDeadlockAndAutoDecay({
    nowMs: now,
    resolved: postTickResolved,
    indicators: effectiveIndicators,
    isWeekendWita: wita.isWeekend,
    isOcoSessionLocked: Boolean(tickSessionTargetsSnap.oco.locked),
    hasOpenOrPendingOco: positions.length > 0 || pendingOrders.length > 0,
    hasNewsHalt: Boolean(
      tickNewsSnap?.activeCatalystEvents?.some(
        (ev) => ev.impact === 'High' && Math.abs(ev.minutesUntilRelease) <= 15
      )
    ),
    placedEntryNow: placedPendingOrders.length > 0,
  });
  for (const adLog of tickAntiDeadlockRes.emittedLogs) {
    logs.push(adLog);
  }
  const finalTickResolved = tickAntiDeadlockRes.mutatedRules
    ? resolveActiveAuditorRules(now)
    : postTickResolved;
  const finalTickSessionCfg = finalTickResolved.activeSessionParams;

  // 9. ICT-DMS RING SQUAD (Parallel Live Exness Execution · Intraday M15 Independen · Auto-Decay 15m · Mandatory AI Indicator VETO)
  const m15TfTick = effectiveIndicators.topDown?.timeframes?.find((t) => t.tf === 'M15');
  const tickOcoBiasReason = effectiveIndicators.topDown
    ? `6-TF ${effectiveIndicators.topDown.totalScore}/${effectiveIndicators.topDown.minScoreRequired} · ${effectiveIndicators.topDown.consensusBias}`
    : `Bias OCO ${effectiveIndicators.effectiveBias}`;
  const tickGeminiSyncMeta = buildGeminiAuditorSyncMeta(finalTickResolved);
  const ringTickRes = await evaluateAndRunRingSquad({
    nowMs: now,
    m15Bars: cachedStructureBars.M15,
    bid: liveBid,
    ask: liveAsk,
    spread: liveSpread,
    observedBrokerSpreadUsd: Number(
      Math.max(
        FIXED_RISK_SPREAD_USD,
        liveAsk > liveBid ? Number((liveAsk - liveBid).toFixed(2)) : spot.spread || FIXED_RISK_SPREAD_USD
      ).toFixed(2)
    ),
    ocoEffectiveBias: effectiveIndicators.effectiveBias,
    ocoBiasReason: tickOcoBiasReason,
    ocoBiasMandate: finalTickResolved.activeBiasMandate,
    ocoBiasAlignmentStatus: effectiveIndicators.biasAlignmentStatus,
    ocoStructureOpposingBlocked: Boolean(effectiveIndicators.marketStructure?.opposingZoneBlocking),
    adxM15: m15TfTick?.adx ?? effectiveIndicators.adxM15 ?? 0,
    adxM15Slope: m15TfTick?.adxSlope ?? effectiveIndicators.adxM15Slope ?? 0,
    plusDiM15: m15TfTick?.plusDi ?? effectiveIndicators.plusDi14 ?? 0,
    minusDiM15: m15TfTick?.minusDi ?? effectiveIndicators.minusDi14 ?? 0,
    atrM15: effectiveIndicators.atrVolatilitySynergy?.atrM15 ?? cachedPrecisionBarsSnapshot.atrM15 ?? 2.5,
    adxThresholdM15: finalTickSessionCfg.adxM15 ?? 15,
    diffThresholdM15: finalTickSessionCfg.diffM15 ?? 1.5,
    adxOperator: finalTickResolved.activeAdxOperator,
    sessionParams6Tf: finalTickSessionCfg,
    topDown6Tf: effectiveIndicators.topDown ?? null,
    macroMicroBias: effectiveIndicators.topDown?.macroMicroBias ?? null,
    geminiAuditorSyncMeta: tickGeminiSyncMeta,
    marketStructure: effectiveIndicators.marketStructure ?? null,
    pullbackReversal: effectiveIndicators.pullbackReversal ?? null,
    liquiditySweep: effectiveIndicators.liquiditySweep ?? null,
    equityIdr: liveEquityIdr,
    baseBalanceIdr,
    usdIdrRate: usdIdr,
    freeMargin: accountData.freeMargin,
    accountCurrency: accountData.currency,
    sessionClock: serverSessionClock,
    atrVolatilitySynergy: effectiveIndicators.atrVolatilitySynergy,
    newsIntel: tickNewsSnap,
    auditorCooldownActive: activeAuditorCooldownUntil > now,
    buyCautionMode: finalTickResolved.teamDeskParams.meja2Buy.cautionMode,
    sellCautionMode: finalTickResolved.teamDeskParams.meja3Sell.cautionMode,
    isWeekendWita: wita.isWeekend,
    allBrokerPositions,
    recentClosedDeals: recentClosed,
    allowLiveExecution: !wita.isWeekend,
    placeLiveMarketOrder: async ({ direction, volume, sl, tp, comment }) =>
      placeBrokerOrderBackend(gatewayUrl, apiKey, secretKey, accountId, {
        type: direction,
        volume,
        sl,
        tp,
        comment,
      }),
    modifyLivePositionSl: async ({ positionId, sl, tp }) =>
      modifyBrokerSlBackend(gatewayUrl, apiKey, secretKey, accountId, positionId, sl, tp),
    closeLivePosition: async ({ positionId }) =>
      closeBrokerPositionBackend(gatewayUrl, apiKey, secretKey, accountId, positionId),
  });
  for (const rLog of ringTickRes.emittedLogs) {
    logs.push({
      division: rLog.division,
      message: rLog.message,
      type: rLog.type,
    });
  }
  const tickAntiDeadlockSnapshot: AuditorAntiDeadlockSnapshot = {
    ...tickAntiDeadlockRes.snapshot,
    ringSquadGuard: ringTickRes.snapshot.antiDeadlock,
  };
  antiDeadlockRuntime.lastSnapshot = tickAntiDeadlockSnapshot;
  const tickDualTeamApprovalRes = evaluateAiAuditorDualTeamApproval({
    nowMs: now,
    resolved: finalTickResolved,
    indicators: effectiveIndicators,
    ringSquadSnapshot: ringTickRes.snapshot,
    isWeekendWita: wita.isWeekend,
    isOcoSessionLocked: Boolean(tickSessionTargetsSnap.oco.locked),
    auditorCooldownActive: activeAuditorCooldownUntil > now,
    newsIntel: tickNewsSnap,
  });
  for (const apLog of tickDualTeamApprovalRes.emittedLogs) {
    logs.push(apLog);
  }

  return res.json({
    success: true,
    gatewayUrl,
    accessPoint: activeAccessPoint,
    gatewayDiagnostic,
    account: accountData,
    quote: { bid: liveBid, ask: liveAsk, spread: liveSpread },
    indicators: {
      ...effectiveIndicators,
      currentAdxThreshold: engineState.learning.currentAdxThreshold,
      consecutiveWins: engineState.learning.consecutiveWins,
      consecutiveLosses: engineState.learning.consecutiveLosses,
    },
    positions: allBrokerPositions,
    pendingOrders,
    placedPendingOrders,
    newlyActivatedPositions,
    cancelledPendingIds,
    closedRecords,
    recentClosed,
    brokerCashflows,
    usdIdr,
    logs,
    toasts,
    alertPulse,
    audioEvents,
    engine: {
      condition: nextCondition,
      statusLabel: nextStatusLabel,
      activeDesk: nextActiveDesk,
      activeSession: activeWitaSession,
      activeSessionParams: finalTickSessionCfg,
      allSessionParams: finalTickResolved.sessionParams,
      teamDeskParams: finalTickResolved.teamDeskParams,
      auditorUpdatedAt:
        finalTickResolved.authoritativeUpdatedAt > 0
          ? new Date(finalTickResolved.authoritativeUpdatedAt).toISOString()
          : undefined,
      activeOrderMode: finalTickResolved.activeOrderMode,
      sessionOrderModes: finalTickResolved.sessionOrderModes,
      activeAdxOperator: finalTickResolved.activeAdxOperator,
      sessionAdxOperators: finalTickResolved.sessionAdxOperators,
      activeBiasMandate: finalTickResolved.activeBiasMandate,
      sessionBiasMandates: finalTickResolved.sessionBiasMandates,
      effectiveBias: effectiveIndicators.effectiveBias,
      biasAlignmentStatus: effectiveIndicators.biasAlignmentStatus,
      priorityLeg: effectiveIndicators.priorityLeg,
      ocoBracketPairLabel: effectiveIndicators.ocoBracketPairLabel,
      limitLegDistanceUsd: effectiveIndicators.limitLegDistanceUsd,
      stopLegDistanceUsd: effectiveIndicators.stopLegDistanceUsd,
      adaptiveSlUsd: effectiveIndicators.adaptiveSlUsd,
      adaptiveSlTierLabel: effectiveIndicators.adaptiveSlTierLabel,
      lotSize: liveLotAudit.finalLot,
      baseBalanceIdr,
      nextScaleTargetIdr: liveLotAudit.nextScaleTargetIdr ?? scale.nextTargetBalanceIdr,
      adxPassed: effectiveAdxPassed,
      entryAllowed: effectiveIndicators.entryAllowed,
      flipsLastHour: engineState.flipTimestamps.length,
      flipTimestamps: engineState.flipTimestamps,
      cooldownUntil: effectiveCooldownUntil,
      auditorCooldownUntil: activeAuditorCooldownUntil,
      lastBeStatus: engineState.lastBeStatus,
      lastTrailStatus: engineState.lastTrailStatus,
      lastFlipInfo: engineState.lastFlipInfo,
      lastError,
      lastRawResponse,
      precision: effectiveIndicators.precision,
      marketStructure: effectiveIndicators.marketStructure,
      pullbackReversal: effectiveIndicators.pullbackReversal,
      liquiditySweep: effectiveIndicators.liquiditySweep,
      downTopFlip: effectiveIndicators.downTopFlip,
      atrVolatilitySynergy: effectiveIndicators.atrVolatilitySynergy,
      scoutRelayEvent,
      lastScoutRelayEvent: engineState.lastScoutRelayEvent,
      flipVetoEvent,
      lastFlipVetoEvent: engineState.lastFlipVetoEvent ?? lastGlobalFlipVetoEvent,
      recentFlipVetoes: recentFlipVetoesHistory,
      sharpBrief: effectiveIndicators.sharpBrief,
      liveExnessCapital: liveCapital,
      meetingSession: engineState.meetingSession,
      deskCompliance: tickDeskCompliance,
      profitRuntime: engineState.profitRuntime,
      sessionClock: serverSessionClock,
      sessionBiasFilter: effectiveIndicators.sessionBiasFilter,
      lotAudit: liveLotAudit,
      newsIntel: tickNewsSnap,
      ringSquad: ringTickRes.snapshot,
      sessionTargets: getDualSessionTargetSnapshot(activeWitaSession, now),
      antiDeadlock: tickAntiDeadlockSnapshot,
      macroMicroBias: effectiveIndicators.topDown?.macroMicroBias,
      dualTeamEntryApproval: tickDualTeamApprovalRes.snapshot,
      witaTimeLabel: wita.displayLabel,
      conflictAutoAuditTrigger,
      lossStreakAutoAuditTrigger,
      slPatternAutoAuditTrigger,
      auditorValidation: engineState.lastValidationResult
        ? {
            hasDiscrepancy: engineState.lastValidationResult.hasDiscrepancy,
            recommendedAction: engineState.lastValidationResult.recommendedAction,
            reasons: engineState.lastValidationResult.reasons,
            flipRulesAligned: engineState.lastValidationResult.flipRulesAligned,
            targetSession: engineState.lastValidationResult.targetSession,
            targetOrderMode: engineState.lastValidationResult.targetOrderMode,
            targetAdxOperator: engineState.lastValidationResult.targetAdxOperator,
            targetBiasMandate: engineState.lastValidationResult.targetBiasMandate,
            targetEffectiveBias: engineState.lastValidationResult.targetEffectiveBias,
            targetBuyDistanceUsd: engineState.lastValidationResult.targetBuyDistanceUsd,
            targetSellDistanceUsd: engineState.lastValidationResult.targetSellDistanceUsd,
            targetLimitLegDistanceUsd: engineState.lastValidationResult.targetLimitLegDistanceUsd,
            targetStopLegDistanceUsd: engineState.lastValidationResult.targetStopLegDistanceUsd,
            updatedOrdersCount: engineState.lastValidationResult.updates.length,
          }
        : undefined,
    },
  });
  });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      statusCode: 500,
      errorLabel: '500 Internal Server Error',
      message: err?.message || 'Terjadi kesalahan internal saat menjalankan siklus OCO engine.',
    });
  }
});

// ==========================================
// 4. MEJA 7: AI AUDITOR GEMINI SESSION-BASED OPTIMIZATION
// ==========================================
app.get('/api/auditor/status', (_req: Request, res: Response) => {
  const nowStatusMs = Date.now();
  const resolved = resolveActiveAuditorRules(nowStatusMs);
  const sessionClock = getServerGlobalSessionClock(new Date(nowStatusMs));
  res.json({
    success: true,
    serverKeyConfigured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
    activeSession: resolved.activeSession,
    sessionClock,
    compoundingPlan: latestSyncedCompoundingPlan,
    manualBaseBalanceIdr: latestManualBaseBalanceIdr,
    activeSessionParams: resolved.activeSessionParams,
    allSessionParams: resolved.sessionParams,
    activeOrderMode: resolved.activeOrderMode,
    sessionOrderModes: resolved.sessionOrderModes,
    activeAdxOperator: resolved.activeAdxOperator,
    sessionAdxOperators: resolved.sessionAdxOperators,
    activeBiasMandate: resolved.activeBiasMandate,
    sessionBiasMandates: resolved.sessionBiasMandates,
    teamDeskParams: resolved.teamDeskParams,
    deskDirectives: resolved.deskDirectives,
    slRiskDirectives: resolved.slRiskDirectives,
    teamLessons: resolved.teamLessons,
    retroEvaluations: resolved.retroEvaluations,
    teamTelemetry: buildCombinedTeamTelemetry([]),
    auditorCooldownUntil: resolved.auditorCooldownUntil,
    latestDirective: resolved.activeDirective,
    antiDeadlock: buildAntiDeadlockStatusSnapshot(
      resolved,
      nowStatusMs,
      getLatestRingSquadSnapshot()?.antiDeadlock
    ),
    dualTeamEntryApproval: latestDualTeamEntryApproval,
    updatedAt:
      resolved.authoritativeUpdatedAt > 0
        ? new Date(resolved.authoritativeUpdatedAt).toISOString()
        : '',
    lessons: auditorLessonMemory.slice(0, 12),
    crossDeskLearning: latestCrossDeskLearning,
  });
});

app.post('/api/auditor/sync', async (req: Request, res: Response) => {
  const incoming = sanitizeServerAllSessionParams(req.body?.sessionParams);
  const hasOrderModesField = Boolean(req.body?.sessionOrderModes && typeof req.body.sessionOrderModes === 'object');
  const incomingOrderModes = hasOrderModesField
    ? sanitizeServerAllSessionOrderModes(req.body.sessionOrderModes)
    : latestSyncedOrderModes;
  const hasAdxOperatorsField = Boolean(req.body?.sessionAdxOperators && typeof req.body.sessionAdxOperators === 'object');
  const incomingAdxOperators = hasAdxOperatorsField
    ? sanitizeServerAllSessionAdxOperators(req.body.sessionAdxOperators)
    : latestSyncedAdxOperators;
  const hasBiasMandatesField = Boolean(req.body?.sessionBiasMandates && typeof req.body.sessionBiasMandates === 'object');
  const incomingBiasMandates = hasBiasMandatesField
    ? sanitizeServerAllSessionBiasMandates(req.body.sessionBiasMandates)
    : latestSyncedBiasMandates;
  const hasTeamDeskParamsField = Boolean(req.body?.teamDeskParams && typeof req.body.teamDeskParams === 'object');
  const incomingTeamDeskParams = hasTeamDeskParamsField
    ? sanitizeServerTeamDeskParams(req.body.teamDeskParams, latestSyncedTeamDeskParams)
    : latestSyncedTeamDeskParams;
  const hasDeskDirectivesField = Boolean(req.body?.deskDirectives && typeof req.body.deskDirectives === 'object');
  const incomingDeskDirectives = hasDeskDirectivesField
    ? sanitizeServerDeskDirectives(req.body.deskDirectives, latestSyncedDeskDirectives)
    : latestSyncedDeskDirectives;
  const hasSlRiskDirectivesField = Boolean(
    req.body?.slRiskDirectives && typeof req.body.slRiskDirectives === 'object'
  );
  const incomingSlRiskDirectives = hasSlRiskDirectivesField
    ? sanitizeServerSlRiskDirectives(req.body.slRiskDirectives, latestSyncedSlRiskDirectives)
    : latestSyncedSlRiskDirectives;
  const hasCompoundingPlanField = Boolean(req.body?.compoundingPlan && typeof req.body.compoundingPlan === 'object');
  const incomingCompoundingPlan = hasCompoundingPlanField
    ? sanitizeServerCompoundingPlan(req.body.compoundingPlan, latestSyncedCompoundingPlan)
    : latestSyncedCompoundingPlan;
  const incomingManualBaseIdr = Number(req.body?.baseBalanceIdr);
  const hasExplicitManualBase = Number.isFinite(incomingManualBaseIdr) && incomingManualBaseIdr > 0;
  const accountId = String(req.body?.accountId || '').trim();
  const now = Date.now();
  const incomingUpdatedAt = parseTimestampMs(req.body?.updatedAt);
  const forceReset = Boolean(req.body?.forceReset);
  const preserveLessons = Boolean(req.body?.preserveLessons);

  // Sync manual Base Modal (Scale x3 anchor) independently of AI directive timestamps
  let manualBaseChanged = false;
  if (hasExplicitManualBase && !forceReset) {
    const roundedBase = Math.max(10_000, Math.round(incomingManualBaseIdr));
    if (roundedBase !== latestManualBaseBalanceIdr) {
      latestManualBaseBalanceIdr = roundedBase;
      manualBaseChanged = true;
    }
    if (!hasCompoundingPlanField && latestSyncedCompoundingPlan.startingCapitalIdr !== roundedBase) {
      latestSyncedCompoundingPlan = {
        ...latestSyncedCompoundingPlan,
        startingCapitalIdr: roundedBase,
        updatedAt: new Date(now).toISOString(),
      };
      manualBaseChanged = true;
    }
  }

  // Allow compoundingPlan user edits to sync cleanly independently of AI directive timestamps
  if (hasCompoundingPlanField && !forceReset) {
    const incomingPlanTs = parseTimestampMs(incomingCompoundingPlan.updatedAt);
    const currentPlanTs = parseTimestampMs(latestSyncedCompoundingPlan.updatedAt);
    if (incomingPlanTs >= currentPlanTs || currentPlanTs <= 0) {
      latestSyncedCompoundingPlan = {
        ...incomingCompoundingPlan,
        updatedAt: incomingCompoundingPlan.updatedAt || new Date(now).toISOString(),
      };
      if (!hasExplicitManualBase && incomingCompoundingPlan.startingCapitalIdr > 0) {
        latestManualBaseBalanceIdr = Math.max(10_000, Math.round(incomingCompoundingPlan.startingCapitalIdr));
      }
      manualBaseChanged = true;
    }
  }
  // Always ingest Firebase trade history for cross-desk XAUUSD learning even if client params are older/uninitialized
  if (Array.isArray(req.body?.learningTrades) && req.body.learningTrades.length > 0) {
    const computedProfile = computeCrossDeskLearningProfile(req.body.learningTrades);
    if (computedProfile) {
      latestCrossDeskLearning = computedProfile;
      manualBaseChanged = true;
    }
  }
  if (manualBaseChanged) {
    savePersistedAuditorSharedState();
  }

  const resolved = resolveActiveAuditorRules(now);
  const authoritativeTs = resolved.authoritativeUpdatedAt;
  const hasIncomingSessionParams = Boolean(req.body?.sessionParams && typeof req.body.sessionParams === 'object');
  const isStaleOrUninitializedClient =
    !forceReset &&
    authoritativeTs > 0 &&
    (!hasIncomingSessionParams || incomingUpdatedAt <= 0 || incomingUpdatedAt < authoritativeTs - 500);

  // Jangan izinkan snapshot klien kosong/default/lama menimpa parameter ADX multi-TF sesi atau directive AI Auditor backend
  if (isStaleOrUninitializedClient) {
    return res.json({
      success: true,
      activeSession: resolved.activeSession,
      sessionClock: getServerGlobalSessionClock(new Date(now)),
      compoundingPlan: latestSyncedCompoundingPlan,
      sessionParams: resolved.sessionParams,
      activeOrderMode: resolved.activeOrderMode,
      sessionOrderModes: resolved.sessionOrderModes,
      activeAdxOperator: resolved.activeAdxOperator,
      sessionAdxOperators: resolved.sessionAdxOperators,
      activeBiasMandate: resolved.activeBiasMandate,
      sessionBiasMandates: resolved.sessionBiasMandates,
      teamDeskParams: resolved.teamDeskParams,
      deskDirectives: resolved.deskDirectives,
      slRiskDirectives: resolved.slRiskDirectives,
      teamLessons: resolved.teamLessons,
      retroEvaluations: resolved.retroEvaluations,
      auditorCooldownUntil: resolved.auditorCooldownUntil,
      latestDirective: resolved.activeDirective,
      updatedAt: new Date(authoritativeTs).toISOString(),
      lessons: auditorLessonMemory.slice(0, 12),
      crossDeskLearning: latestCrossDeskLearning,
      keptNewerDirective: true,
    });
  }

  const hasCooldownField = req.body && Object.prototype.hasOwnProperty.call(req.body, 'auditorCooldownUntil');
  const rawAuditorCooldown = Number(req.body?.auditorCooldownUntil);
  const clampedAuditorCooldown =
    Number.isFinite(rawAuditorCooldown) && rawAuditorCooldown > now
      ? Math.min(now + 5 * 60 * 1000, rawAuditorCooldown)
      : 0;

  if (!forceReset && req.body?.directive && typeof req.body.directive === 'object') {
    const incomingDirective = sanitizeAuditorDirectiveState(
      {
        ...req.body.directive,
        sessionParams: req.body.directive.sessionParams ?? incoming,
        orderModes: req.body.directive.orderModes ?? (hasOrderModesField ? incomingOrderModes : undefined),
        adxOperators: req.body.directive.adxOperators ?? (hasAdxOperatorsField ? incomingAdxOperators : undefined),
        biasMandates: req.body.directive.biasMandates ?? (hasBiasMandatesField ? incomingBiasMandates : undefined),
        teamDeskParams: req.body.directive.teamDeskParams ?? (hasTeamDeskParamsField ? incomingTeamDeskParams : undefined),
        deskDirectives: req.body.directive.deskDirectives ?? (hasDeskDirectivesField ? incomingDeskDirectives : undefined),
        slRiskDirectives: req.body.directive.slRiskDirectives ?? (hasSlRiskDirectivesField ? incomingSlRiskDirectives : undefined),
      },
      now
    );
    if (
      incomingDirective &&
      (!latestAuditorDirective || incomingDirective.issuedAt > latestAuditorDirective.issuedAt)
    ) {
      latestAuditorDirective = incomingDirective;
    }
  }

  if (hasCooldownField) {
    latestSyncedAuditorCooldownUntil = clampedAuditorCooldown;
    if (clampedAuditorCooldown === 0 && latestAuditorDirective) {
      latestAuditorDirective = { ...latestAuditorDirective, cooldownUntil: 0 };
    }
  }
  if (Array.isArray(req.body?.lessons) && !forceReset && req.body.lessons.length > auditorLessonMemory.length) {
    auditorLessonMemory = (req.body.lessons as AuditorLessonRecord[])
      .filter((x) => x && typeof x === 'object' && typeof x.id === 'string')
      .slice(0, 20);
  }
  if (Array.isArray(req.body?.teamLessons) && !forceReset) {
    const cleanedTeamLessons = (req.body.teamLessons as unknown[])
      .map((item) => sanitizeServerTeamLesson(item))
      .filter((item): item is TeamLessonRecord => item !== null)
      .slice(0, 24);
    if (cleanedTeamLessons.length > 0 || req.body?.replaceTeamLessons === true) {
      teamLongTermLessons = cleanedTeamLessons;
    }
  }
  if (Array.isArray(req.body?.retroEvaluations) && !forceReset) {
    const cleanedRetros = (req.body.retroEvaluations as unknown[])
      .map((item) => sanitizeServerRetroEvaluation(item))
      .filter((item): item is DirectiveRetroEvaluation => item !== null)
      .slice(0, 10);
    if (cleanedRetros.length > 0) {
      directiveRetroEvaluations = cleanedRetros;
    }
  }

  const currSessSync = getWitaTradingSession(new Date(now));
  const effectiveOrderModes = forceReset ? { ...DEFAULT_SESSION_ORDER_MODES } : incomingOrderModes;
  const effectiveAdxOperators = forceReset ? { ...DEFAULT_SESSION_ADX_OPERATORS } : incomingAdxOperators;
  const effectiveBiasMandates = forceReset
    ? { ...DEFAULT_SESSION_BIAS_MANDATES }
    : enforceServerActiveSessionBiasMandates(incomingBiasMandates, currSessSync);
  const effectiveTeamDeskParams = forceReset ? sanitizeServerTeamDeskParams(DEFAULT_TEAM_DESK_PARAMS) : incomingTeamDeskParams;
  const effectiveDeskDirectives = forceReset ? { ...DEFAULT_DESK_DIRECTIVES } : incomingDeskDirectives;
  const effectiveSlRiskDirectives = forceReset
    ? sanitizeServerSlRiskDirectives(DEFAULT_SL_RISK_DIRECTIVES)
    : incomingSlRiskDirectives;

  const paramsChanged = !areSessionOcoParamsEqual(latestSyncedSessionParams, incoming);
  const orderModesChanged = !areSessionOrderModesEqual(latestSyncedOrderModes, effectiveOrderModes);
  const adxOperatorsChanged = !areSessionAdxOperatorsEqual(latestSyncedAdxOperators, effectiveAdxOperators);
  const biasMandatesChanged = !areSessionBiasMandatesEqual(latestSyncedBiasMandates, effectiveBiasMandates);
  const teamParamsChanged = !areTeamDeskParamsEqual(latestSyncedTeamDeskParams, effectiveTeamDeskParams);

  if (forceReset) {
    latestAuditorDirective = null;
    latestSyncedAuditorCooldownUntil = 0;
    auditorLessonMemory = [];
    latestSyncedOrderModes = { ...DEFAULT_SESSION_ORDER_MODES };
    latestSyncedAdxOperators = { ...DEFAULT_SESSION_ADX_OPERATORS };
    latestSyncedBiasMandates = { ...DEFAULT_SESSION_BIAS_MANDATES };
    latestSyncedTeamDeskParams = sanitizeServerTeamDeskParams(DEFAULT_TEAM_DESK_PARAMS);
    latestSyncedDeskDirectives = { ...DEFAULT_DESK_DIRECTIVES };
    latestSyncedSlRiskDirectives = sanitizeServerSlRiskDirectives(DEFAULT_SL_RISK_DIRECTIVES);
    if (!preserveLessons) {
      teamLongTermLessons = [];
    }
    directiveRetroEvaluations = [];
    lastDirectiveBaseline = null;
    teamOpsCounters = createEmptyTeamOpsCounters();
    latestSyncedUpdatedAt = now;
    resetAntiDeadlockTimers(now, true);
  } else {
    if (hasOrderModesField) {
      latestSyncedOrderModes = effectiveOrderModes;
    }
    if (hasAdxOperatorsField) {
      latestSyncedAdxOperators = effectiveAdxOperators;
    }
    if (hasBiasMandatesField) {
      latestSyncedBiasMandates = effectiveBiasMandates;
    }
    if (hasTeamDeskParamsField) {
      latestSyncedTeamDeskParams = effectiveTeamDeskParams;
    }
    if (hasDeskDirectivesField) {
      latestSyncedDeskDirectives = effectiveDeskDirectives;
    }
    if (hasSlRiskDirectivesField) {
      latestSyncedSlRiskDirectives = effectiveSlRiskDirectives;
    }
    latestSyncedUpdatedAt = Math.max(latestSyncedUpdatedAt, incomingUpdatedAt || now);
  }

  latestSyncedSessionParams = incoming;
  savePersistedAuditorSharedState();

  const currSess = getWitaTradingSession(new Date(now));
  const syncToState = (st: AccountBackendEngineState) => {
    st.sessionParams = incoming;
    st.sessionOrderModes = latestSyncedOrderModes;
    st.orderMode = latestSyncedOrderModes[currSess];
    st.sessionAdxOperators = latestSyncedAdxOperators;
    st.adxOperator = latestSyncedAdxOperators[currSess];
    st.sessionBiasMandates = latestSyncedBiasMandates;
    st.biasMandate = latestSyncedBiasMandates[currSess];
    st.activeSession = currSess;
    st.learning.currentAdxThreshold = incoming[currSess].adxH4;
    if (paramsChanged || orderModesChanged || adxOperatorsChanged || biasMandatesChanged || teamParamsChanged || forceReset) {
      st.pendingRulesUpdateRefresh = true;
    }
    if (hasCooldownField || forceReset) st.auditorCooldownUntil = clampedAuditorCooldown;
    if (forceReset) st.lastAppliedDirectiveId = '';
  };

  if (accountId && accountEngineStates.has(accountId)) {
    syncToState(accountEngineStates.get(accountId)!);
  } else {
    for (const st of accountEngineStates.values()) {
      syncToState(st);
    }
  }
  cachedAdxSnapshot.expiresAt = 0;
  const pendingReconciliation =
    !forceReset && (paramsChanged || orderModesChanged || adxOperatorsChanged || biasMandatesChanged || teamParamsChanged || hasCooldownField)
      ? await tryAutoReconcileAccountAfterAudit(accountId || undefined)
      : [];
  res.json({
    success: true,
    activeSession: currSess,
    sessionClock: getServerGlobalSessionClock(new Date(now)),
    compoundingPlan: latestSyncedCompoundingPlan,
    sessionParams: incoming,
    activeOrderMode: latestSyncedOrderModes[currSess],
    sessionOrderModes: latestSyncedOrderModes,
    activeAdxOperator: latestSyncedAdxOperators[currSess],
    sessionAdxOperators: latestSyncedAdxOperators,
    activeBiasMandate: latestSyncedBiasMandates[currSess],
    sessionBiasMandates: latestSyncedBiasMandates,
    teamDeskParams: latestSyncedTeamDeskParams,
    deskDirectives: latestSyncedDeskDirectives,
    slRiskDirectives: latestSyncedSlRiskDirectives,
    teamLessons: teamLongTermLessons.slice(0, 24),
    retroEvaluations: directiveRetroEvaluations.slice(0, 10),
    auditorCooldownUntil: clampedAuditorCooldown,
    latestDirective: latestAuditorDirective,
    updatedAt: latestSyncedUpdatedAt > 0 ? new Date(latestSyncedUpdatedAt).toISOString() : '',
    crossDeskLearning: latestCrossDeskLearning,
    pendingReconciliation,
  });
});

app.post('/api/ledger/reset-pnl-keep-learning', (_req: Request, res: Response) => {
  const now = Date.now();
  for (const st of accountEngineStates.values()) {
    st.learning = {
      ...st.learning,
      consecutiveWins: 0,
      consecutiveLosses: 0,
    };
    st.recentSlOutcomes = [];
    st.lastSlPatternSignature = '';
    st.lastLossStreakAutoAuditAt = 0;
    st.flipTimestamps = [];
    st.cooldownUntil = 0;
  }
  // Strictly preserve all learned session ADX params, modes, operators, mandates,
  // teamDeskParams (Meja 1-6), deskDirectives, slRiskDirectives, teamLongTermLessons,
  // directiveRetroEvaluations, auditorLessonMemory, and latestCrossDeskLearning.
  savePersistedAuditorSharedState();
  const resolved = resolveActiveAuditorRules(now);
  res.json({
    success: true,
    resetAt: new Date(now).toISOString(),
    preservedLessonsCount: teamLongTermLessons.length + auditorLessonMemory.length,
    activeSession: resolved.activeSession,
    crossDeskLearning: latestCrossDeskLearning,
  });
});

app.post('/api/auditor/team-telemetry', (req: Request, res: Response) => {
  const rawTrades = Array.isArray(req.body?.trades) ? req.body.trades : [];
  const resolved = resolveActiveAuditorRules();
  const teamTelemetry = buildCombinedTeamTelemetry(rawTrades);
  return res.json({
    success: true,
    teamTelemetry,
    teamDeskParams: resolved.teamDeskParams,
    deskDirectives: resolved.deskDirectives,
    teamLessons: resolved.teamLessons,
    retroEvaluations: resolved.retroEvaluations,
    updatedAt:
      resolved.authoritativeUpdatedAt > 0
        ? new Date(resolved.authoritativeUpdatedAt).toISOString()
        : teamTelemetry.updatedAt,
  });
});

app.delete('/api/auditor/lessons/:id', (req: Request, res: Response) => {
  const targetId = String(req.params?.id || '').trim();
  if (!targetId) {
    return res.status(400).json({ success: false, message: 'ID pelajaran tidak valid.' });
  }
  const beforeLen = teamLongTermLessons.length;
  teamLongTermLessons = teamLongTermLessons.filter((item) => item.id !== targetId);
  const removed = teamLongTermLessons.length < beforeLen;
  if (removed) {
    latestSyncedUpdatedAt = Date.now();
    savePersistedAuditorSharedState();
  }
  return res.json({
    success: true,
    removed,
    teamLessons: teamLongTermLessons.slice(0, 24),
    updatedAt: latestSyncedUpdatedAt > 0 ? new Date(latestSyncedUpdatedAt).toISOString() : new Date().toISOString(),
  });
});

app.post('/api/auditor/validate-pending', (req: Request, res: Response) => {
  const accountId = String(req.body?.accountId || '').trim();
  const pendingOrders = Array.isArray(req.body?.pendingOrders) ? req.body.pendingOrders : [];
  const now = Date.now();
  const resolved = resolveActiveAuditorRules(now);
  const liveBid = Number(req.body?.bid) > 100 ? Number(req.body.bid) : cachedGoldSpot.bid || 2685.4;
  const liveAsk = Number(req.body?.ask) > 100 ? Number(req.body.ask) : cachedGoldSpot.ask || 2685.6;

  const activeConfigModes = req.body?.activeConfigOrderModes
    ? sanitizeServerAllSessionOrderModes(req.body.activeConfigOrderModes)
    : resolved.sessionOrderModes;
  const activeConfigAdxOperators = req.body?.activeConfigAdxOperators
    ? sanitizeServerAllSessionAdxOperators(req.body.activeConfigAdxOperators)
    : resolved.sessionAdxOperators;
  const activeConfigBiasMandates = req.body?.activeConfigBiasMandates
    ? sanitizeServerAllSessionBiasMandates(req.body.activeConfigBiasMandates)
    : resolved.sessionBiasMandates;

  const engineState: AccountBackendEngineState =
    (accountId && accountEngineStates.get(accountId)) || {
      hasSyncedOnce: false,
      prevOpenPositions: [],
      positionOpenedAt: {},
      autoClosedTimestamps: {},
      pendingOrderTimestamps: {},
      lastOcoPlacedAt: 0,
      pendingReanalyzeUntil: 0,
      lastBalanceIdr: null,
      flipTimestamps: [],
      cooldownUntil: 0,
      auditorCooldownUntil: resolved.auditorCooldownUntil,
      lastAppliedDirectiveId: resolved.activeDirective?.id || '',
      pendingRulesUpdateRefresh: false,
      activePendingConfig: null,
      learning: {
        currentAdxThreshold: resolved.activeSessionParams.adxH4,
        consecutiveWins: 0,
        consecutiveLosses: 0,
      },
      sessionParams: sanitizeServerAllSessionParams(req.body?.activeConfigSessionParams ?? resolved.sessionParams),
      sessionOrderModes: activeConfigModes,
      orderMode: activeConfigModes[resolved.activeSession],
      sessionAdxOperators: activeConfigAdxOperators,
      adxOperator: activeConfigAdxOperators[resolved.activeSession],
      sessionBiasMandates: activeConfigBiasMandates,
      biasMandate: activeConfigBiasMandates[resolved.activeSession],
      activeSession: resolved.activeSession,
      lastBeStatus: '',
      lastTrailStatus: '',
      lastFlipInfo: '',
      partialTpTakenByPosId: {},
      peakProfitUsdByPosId: {},
      reanchorCountCycle: 0,
      lastReanchorAt: 0,
      lastReanchorReason: '',
      profitRuntime: {
        trailRegime: 'BALANCED',
        effectiveTrailStepUsd: 1.5,
        smartBeThresholdUsd: 0.8,
        partialTpStatus: 'IDLE',
        partialTpTargetDistUsd: 0,
        reanchorCountCycle: 0,
        lastReanchorReason: '',
      },
      meetingSession: null,
      lastProactiveScoutOcoAt: 0,
      lastProactiveScoutDir: null,
      lastScoutRelayEvent: null,
      lastFlipVetoEvent: null,
      consecutiveBiasConflictTicks: 0,
      lastConflictSignature: '',
      lastConflictAutoAuditAt: 0,
      lastLossStreakAutoAuditAt: 0,
      recentSlOutcomes: [],
      lastSlPatternAutoAuditAt: 0,
      lastSlPatternSignature: '',
    };

  if (req.body?.activePendingConfig && typeof req.body.activePendingConfig === 'object') {
    engineState.activePendingConfig = req.body.activePendingConfig as ActivePendingOrderConfig;
  }

  const indSource = req.body?.indicators || cachedAdxSnapshot;
  const computed = computeDynamicStopOcoParams({
    adxH4: Number(indSource.adx14 ?? indSource.adxH4 ?? cachedAdxSnapshot.adx14),
    adxH4Prev: Number(indSource.adxH4Prev ?? cachedAdxSnapshot.adxH4Prev),
    adxH4Slope: Number(indSource.adxH4Slope ?? cachedAdxSnapshot.adxH4Slope),
    diPlusH4: Number(indSource.diPlusH4 ?? cachedAdxSnapshot.diPlusH4),
    diMinusH4: Number(indSource.diMinusH4 ?? cachedAdxSnapshot.diMinusH4),
    diDiffH4: Number(indSource.diDiffH4 ?? cachedAdxSnapshot.diDiffH4),
    adxH1: Number(indSource.adxH1 ?? cachedAdxSnapshot.adxH1),
    adxH1Prev: Number(indSource.adxH1Prev ?? cachedAdxSnapshot.adxH1Prev),
    diPlusH1: Number(indSource.diPlusH1 ?? cachedAdxSnapshot.diPlusH1),
    diMinusH1: Number(indSource.diMinusH1 ?? cachedAdxSnapshot.diMinusH1),
    adxM30: Number(indSource.adxM30 ?? cachedAdxSnapshot.adxM30),
    adxM30Prev: Number(indSource.adxM30Prev ?? cachedAdxSnapshot.adxM30Prev),
    diPlusM30: Number(indSource.diPlusM30 ?? cachedAdxSnapshot.diPlusM30),
    diMinusM30: Number(indSource.diMinusM30 ?? cachedAdxSnapshot.diMinusM30),
    adxM15: Number(indSource.adxM15 ?? cachedAdxSnapshot.adxM15),
    adxM15Prev: Number(indSource.adxM15Prev ?? cachedAdxSnapshot.adxM15Prev),
    adxM15Slope: Number(indSource.adxM15Slope ?? cachedAdxSnapshot.adxM15Slope),
    adxM5: Number(indSource.adxM5 ?? cachedAdxSnapshot.adxM5),
    adxM5Prev: Number(indSource.adxM5Prev ?? cachedAdxSnapshot.adxM5Prev),
    diPlusM5: Number(indSource.diPlusM5 ?? cachedAdxSnapshot.diPlusM5),
    diMinusM5: Number(indSource.diMinusM5 ?? cachedAdxSnapshot.diMinusM5),
    adxM1: Number(indSource.adxM1 ?? cachedAdxSnapshot.adxM1),
    adxM1Prev: Number(indSource.adxM1Prev ?? cachedAdxSnapshot.adxM1Prev),
    diPlusM1: Number(indSource.diPlusM1 ?? cachedAdxSnapshot.diPlusM1),
    diMinusM1: Number(indSource.diMinusM1 ?? cachedAdxSnapshot.diMinusM1),
    plusDi14: Number(indSource.plusDi14 ?? cachedAdxSnapshot.plusDi14),
    plusDi14Prev: Number(indSource.plusDi14Prev ?? cachedAdxSnapshot.plusDi14Prev),
    minusDi14: Number(indSource.minusDi14 ?? cachedAdxSnapshot.minusDi14),
    minusDi14Prev: Number(indSource.minusDi14Prev ?? cachedAdxSnapshot.minusDi14Prev),
    adxThreshold: resolved.activeSessionParams.adxH4,
    sessionParams: resolved.activeSessionParams,
    orderMode: resolved.activeOrderMode,
    adxOperator: resolved.activeAdxOperator,
    biasMandate: resolved.activeBiasMandate,
  });

  const snapshotForValidation: Omit<StopOcoSignalSnapshot, 'expiresAt'> = {
    ...cachedAdxSnapshot,
    ...indSource,
    ...computed,
  };

  const validation = validateAuditorAgainstActivePendingConfig({
    engineState,
    pendingOrders,
    indicators: snapshotForValidation,
    liveBid,
    liveAsk,
    now,
  });

  return res.json({
    success: true,
    validation,
  });
});

const handleAuditorTestRequest = async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/json');
  try {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(400).json({
        success: false,
        message: 'GEMINI_API_KEY belum terpasang di Settings > Secrets AI Studio pada server.',
      });
    }
    const rawModel = req.body?.model ?? req.query?.model;
    const requestedModel = sanitizeServerAuditorModel(rawModel);
    const startedAt = Date.now();

    const raceWithTimeout = async <T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> => {
      // Prevent late post-timeout rejections from becoming unhandledRejection in Node 22
      promise.catch(() => {});
      let timerId: NodeJS.Timeout | undefined;
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timerId = setTimeout(() => reject(new Error(`TIMEOUT_${label}`)), timeoutMs);
      });
      try {
        return await Promise.race([promise, timeoutPromise]);
      } finally {
        if (timerId) clearTimeout(timerId);
      }
    };

    const runGeneratePing = async (targetModel: AuditorModelId, timeoutMs: number) => {
      const thinkingLevel =
        targetModel === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
      return raceWithTimeout(
        ai.models.generateContent({
          model: targetModel,
          contents: 'Reply with 2 words: KONEKSI OK',
          config: {
            thinkingConfig: { thinkingLevel },
          },
        }),
        timeoutMs,
        targetModel
      );
    };

    const isTransientErr = (err: any): boolean => {
      const msg = String(err?.message || err || '');
      const status = Number(err?.status || err?.code || 0);
      return (
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        msg.startsWith('TIMEOUT_') ||
        /500|502|503|504|UNAVAILABLE|DEADLINE_EXCEEDED|high demand|fetch failed|ECONNRESET|ETIMEDOUT/i.test(
          msg
        )
      );
    };

    // Bounded total deadline (~16.5s max) so Gemini 4 Hydrogen + flash-lite fallback finish reliably
    let usedModel: AuditorModelId = requestedModel;
    let response;
    try {
      response = await runGeneratePing(requestedModel, 9000);
    } catch (firstErr: any) {
      if (!isTransientErr(firstErr)) throw firstErr;
      // Exponential backoff (600ms) + try alternate fast model within remaining budget
      await new Promise((r) => setTimeout(r, 600));
      const remainingMs = Math.max(6000, 16500 - (Date.now() - startedAt));
      const fallbackModel: AuditorModelId =
        requestedModel === 'gemini-3.1-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';
      usedModel = fallbackModel;
      response = await runGeneratePing(fallbackModel, remainingMs);
    }

    const reply = String(response.text || '').trim();
    const latencyMs = Date.now() - startedAt;
    return res.json({
      success: true,
      model: usedModel,
      requestedModel,
      fallbackUsed: usedModel !== requestedModel,
      latencyMs,
      reply: reply || 'KONEKSI OK',
    });
  } catch (err: any) {
    const rawMsg = String(err?.message || err || 'Gagal menguji koneksi Gemini API.');
    const status = Number(err?.status || err?.code || 0);
    const isAuthErr =
      status === 400 ||
      status === 403 ||
      /API_KEY_INVALID|PERMISSION_DENIED|API key not valid/i.test(rawMsg);
    const isNotFoundErr = status === 404 || /NOT_FOUND/i.test(rawMsg);
    const isQuotaErr = status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(rawMsg);
    const isHighDemandErr = status === 503 || /503|UNAVAILABLE|high demand/i.test(rawMsg);
    const isTimeoutErr = rawMsg.startsWith('TIMEOUT_') || /DEADLINE_EXCEEDED|ETIMEDOUT/i.test(rawMsg);

    const httpStatus = isAuthErr
      ? 400
      : isNotFoundErr
        ? 404
        : isQuotaErr
          ? 429
          : isHighDemandErr
            ? 503
            : 502;

    const cleanMessage = isAuthErr
      ? 'GEMINI_API_KEY tidak valid atau tidak memiliki izin. Silakan periksa di Settings > Secrets.'
      : isNotFoundErr
        ? 'Model Gemini tidak ditemukan atau tidak didukung (404).'
        : isQuotaErr
          ? 'Kuota Gemini API sedang penuh (429). Silakan coba sesaat lagi atau cek API key di Settings > Secrets.'
          : isHighDemandErr
            ? 'Server Gemini sedang mengalami lonjakan trafik sementara (503 High Demand). API Key aktif — silakan coba klik Test Koneksi AI lagi beberapa detik lagi.'
            : isTimeoutErr
              ? 'Server Gemini sedang sibuk dan melebihi batas waktu uji cepat. Silakan coba ulangi beberapa detik lagi.'
              : rawMsg.slice(0, 220);

    return res.status(httpStatus).json({
      success: false,
      message: cleanMessage,
    });
  }
};

app.post('/api/auditor/test', handleAuditorTestRequest);
app.get('/api/auditor/test', handleAuditorTestRequest);

function classifyTradeEngineSource(t: any): 'OCO' | 'FLIP' {
  const div = String(t?.divisionRef || '').toUpperCase();
  const ord = String(t?.orderType || '').toUpperCase();
  const notes = String(t?.notes || '').toUpperCase();
  if (
    div.includes('4.') ||
    div.includes('FLIP') ||
    ord.includes('FLIP') ||
    notes.includes('KONDISI 3') ||
    notes.includes('MEJA 4 FLIP') ||
    notes.includes('FLIP PUNISH')
  ) {
    return 'FLIP';
  }
  return 'OCO';
}

function resolveTradeWitaSession(dateStr: unknown): TradingSessionKey {
  const parsed = typeof dateStr === 'string' && dateStr.trim() ? new Date(dateStr) : null;
  if (parsed && Number.isFinite(parsed.getTime())) {
    return getWitaTradingSession(parsed);
  }
  return getWitaTradingSession();
}

function describeSessionParamDeltas(
  prev: AllSessionOcoParams,
  next: AllSessionOcoParams,
  prevModes?: AllSessionOrderModes,
  nextModes?: AllSessionOrderModes,
  prevOps?: AllSessionAdxOperators,
  nextOps?: AllSessionAdxOperators,
  prevBias?: AllSessionBiasMandates,
  nextBias?: AllSessionBiasMandates
): string {
  const sessions: TradingSessionKey[] = ['Asia', 'London', 'NewYork'];
  const fields: Array<{ k: keyof SessionOcoParams; dec: number }> = [
    { k: 'adxH4', dec: 0 },
    { k: 'adxH1', dec: 0 },
    { k: 'adxM30', dec: 0 },
    { k: 'adxM15', dec: 0 },
    { k: 'adxM5', dec: 0 },
    { k: 'adxM1', dec: 0 },
    { k: 'diffH4', dec: 1 },
    { k: 'diffH1', dec: 1 },
    { k: 'diffM30', dec: 1 },
    { k: 'diffM15', dec: 1 },
    { k: 'diffM5', dec: 1 },
    { k: 'diffM1', dec: 1 },
    { k: 'minScore', dec: 0 },
    { k: 'atrMult', dec: 1 },
  ];
  const parts: string[] = [];
  for (const s of sessions) {
    const diffs: string[] = [];
    if (prevBias && nextBias && prevBias[s] !== nextBias[s]) {
      diffs.push(`bias:${prevBias[s]}->${nextBias[s]}`);
    }
    if (prevModes && nextModes && prevModes[s] !== nextModes[s]) {
      diffs.push(`mode:${prevModes[s]}->${nextModes[s]}`);
    }
    if (prevOps && nextOps && prevOps[s] !== nextOps[s]) {
      diffs.push(`adxOp:${formatAdxOp(prevOps[s])}->${formatAdxOp(nextOps[s])}`);
    }
    for (const { k, dec } of fields) {
      const a = Number(prev[s]?.[k] ?? 0);
      const b = Number(next[s]?.[k] ?? 0);
      if (Math.abs(b - a) >= 0.01) {
        diffs.push(`${k}:${a.toFixed(dec)}->${b.toFixed(dec)}`);
      }
    }
    if (diffs.length > 0) {
      parts.push(`${s}[${diffs.join(',')}]`);
    }
  }
  return parts.length > 0 ? parts.join(' | ') : 'Tidak ada perubahan angka parameter';
}

function classifyTradeOrderKind(t: any): 'LIMIT' | 'STOP' | 'FLIP' | 'OTHER' {
  const ord = String(t?.orderType || '').toUpperCase();
  const notes = String(t?.notes || '').toUpperCase();
  if (ord.includes('LIMIT') || notes.includes('BUY_LIMIT') || notes.includes('SELL_LIMIT')) return 'LIMIT';
  if (ord.includes('STOP') || notes.includes('BUY_STOP') || notes.includes('SELL_STOP')) return 'STOP';
  if (ord.includes('FLIP') || notes.includes('FLIP')) return 'FLIP';
  return 'OTHER';
}

function buildAuditorForensics(rawTrades: any[], lessonHistory: AuditorLessonRecord[]) {
  const normalizedTrades = rawTrades.slice(0, 15).map((t: any, idx: number) => {
    const sourceEngine = classifyTradeEngineSource(t);
    const orderKind = classifyTradeOrderKind(t);
    const session = resolveTradeWitaSession(t?.date);
    const status = String(t?.status || '-').toUpperCase();
    const direction = String(t?.direction || '-').toUpperCase();
    const pnlIdr = Math.round(Number(t?.pnlIdr || 0));
    const entry = Number(t?.entry || 0);
    const closePrice = Number(t?.closePrice || 0);
    const sl = Number(t?.sl || 0);
    const moveUsd = entry > 0 && closePrice > 0 ? Number((closePrice - entry).toFixed(2)) : 0;
    const rawNote = String(t?.notes || '').replace(/\s+/g, ' ').slice(0, 90);
    return {
      no: idx + 1,
      waktu: String(t?.date || '-'),
      sesi: session,
      mesin: sourceEngine,
      tipeOrder: orderKind,
      arah: direction,
      hasil: status,
      pnlIdr,
      entry,
      closePrice,
      sl,
      moveUsd,
      catatan: rawNote,
    };
  });

  const last5 = normalizedTrades.slice(0, 5);
  let winCount = 0;
  let beCount = 0;
  let lossCount = 0;
  let netPnlIdr = 0;
  let ocoTotal = 0;
  let ocoWins = 0;
  let ocoBe = 0;
  let ocoLosses = 0;
  let ocoNetPnlIdr = 0;
  let flipTotal = 0;
  let flipWins = 0;
  let flipBe = 0;
  let flipLosses = 0;
  let flipNetPnlIdr = 0;

  const stopOrderStats = { total: 0, win: 0, be: 0, loss: 0, netPnlIdr: 0 };
  const limitOrderStats = { total: 0, win: 0, be: 0, loss: 0, netPnlIdr: 0 };

  const sessionStats: Record<TradingSessionKey, { total: number; win: number; be: number; loss: number; netPnlIdr: number }> = {
    Asia: { total: 0, win: 0, be: 0, loss: 0, netPnlIdr: 0 },
    London: { total: 0, win: 0, be: 0, loss: 0, netPnlIdr: 0 },
    NewYork: { total: 0, win: 0, be: 0, loss: 0, netPnlIdr: 0 },
  };

  for (const t of last5) {
    netPnlIdr += t.pnlIdr;
    const st = sessionStats[t.sesi];
    st.total++;
    st.netPnlIdr += t.pnlIdr;
    if (t.hasil === 'WIN') {
      winCount++;
      st.win++;
    } else if (t.hasil === 'BE') {
      beCount++;
      st.be++;
    } else {
      lossCount++;
      st.loss++;
    }

    if (t.tipeOrder === 'STOP') {
      stopOrderStats.total++;
      stopOrderStats.netPnlIdr += t.pnlIdr;
      if (t.hasil === 'WIN') stopOrderStats.win++;
      else if (t.hasil === 'BE') stopOrderStats.be++;
      else stopOrderStats.loss++;
    } else if (t.tipeOrder === 'LIMIT') {
      limitOrderStats.total++;
      limitOrderStats.netPnlIdr += t.pnlIdr;
      if (t.hasil === 'WIN') limitOrderStats.win++;
      else if (t.hasil === 'BE') limitOrderStats.be++;
      else limitOrderStats.loss++;
    }

    if (t.mesin === 'FLIP') {
      flipTotal++;
      flipNetPnlIdr += t.pnlIdr;
      if (t.hasil === 'WIN') flipWins++;
      else if (t.hasil === 'BE') flipBe++;
      else flipLosses++;
    } else {
      ocoTotal++;
      ocoNetPnlIdr += t.pnlIdr;
      if (t.hasil === 'WIN') ocoWins++;
      else if (t.hasil === 'BE') ocoBe++;
      else ocoLosses++;
    }
  }

  let alternatingLossPairs = 0;
  for (let i = 0; i < last5.length - 1; i++) {
    const a = last5[i];
    const b = last5[i + 1];
    if (a.hasil !== 'WIN' && b.hasil !== 'WIN' && a.arah !== b.arah) {
      alternatingLossPairs++;
    }
  }

  let dominantErrorPattern = 'MIXED_PERFORMANCE';
  if (flipLosses >= 2 && flipLosses >= ocoLosses) {
    dominantErrorPattern = 'FLIP_WHIPSAW';
  } else if (ocoLosses >= 2) {
    dominantErrorPattern = 'OCO_FAKEOUT_BREAKOUT';
  } else if (alternatingLossPairs >= 2 && lossCount >= 2) {
    dominantErrorPattern = 'CHOPPY_ALTERNATING';
  } else if (beCount >= 2 && winCount <= 1) {
    dominantErrorPattern = 'BE_NO_FOLLOWTHROUGH';
  } else if (lossCount === 0 && winCount >= 3) {
    dominantErrorPattern = 'STRONG_TREND_CAPTURE';
  }

  const context15 = {
    total: normalizedTrades.length,
    wins: normalizedTrades.filter((t) => t.hasil === 'WIN').length,
    be: normalizedTrades.filter((t) => t.hasil === 'BE').length,
    losses: normalizedTrades.filter((t) => t.hasil === 'LOSS').length,
    ocoLosses15: normalizedTrades.filter((t) => t.mesin === 'OCO' && t.hasil === 'LOSS').length,
    flipLosses15: normalizedTrades.filter((t) => t.mesin === 'FLIP' && t.hasil === 'LOSS').length,
    netPnl15: normalizedTrades.reduce((s, t) => s + t.pnlIdr, 0),
  };

  const prevLesson = lessonHistory[0];
  let prevAdjustmentVerdict: AuditorAdjustmentVerdict = 'INITIAL';
  let selfCorrectionWarning = 'Belum ada riwayat audit sebelumnya — ini evaluasi baseline.';
  if (prevLesson) {
    const netImproved = netPnlIdr > prevLesson.netPnlIdr;
    const lossReduced = lossCount < prevLesson.lossCount;
    const winImproved = winCount > prevLesson.winCount;
    const repeatedEngineError =
      (prevLesson.flipLossCount >= 2 && flipLosses >= 2) ||
      (prevLesson.ocoLossCount >= 2 && ocoLosses >= 2);

    if (lossReduced || (winImproved && netPnlIdr >= prevLesson.netPnlIdr) || (netImproved && netPnlIdr > 0 && !repeatedEngineError)) {
      prevAdjustmentVerdict = 'IMPROVED';
      selfCorrectionWarning = `VALIDASI POSITIF: Audit lalu mengubah (${prevLesson.appliedAdjustments}) dan hasil MEMBAIK (Win ${prevLesson.winCount}->${winCount}, Loss ${prevLesson.lossCount}->${lossCount}, PnL ${prevLesson.netPnlIdr}->${netPnlIdr}). Pertahankan arah optimasi ini.`;
    } else if (lossCount > prevLesson.lossCount || (lossCount >= 3 && !netImproved) || repeatedEngineError) {
      prevAdjustmentVerdict = 'REPEATED_MISTAKE';
      selfCorrectionWarning = `PERINGATAN KESALAHAN BERULANG: Audit lalu mengubah (${prevLesson.appliedAdjustments}) dengan pelajaran "${prevLesson.learnedRule}", NAMUN hasil MEMBURUK/TERULANG (Win ${prevLesson.winCount}->${winCount}, Loss ${prevLesson.lossCount}->${lossCount}, OCO Loss ${ocoLosses}, FLIP Loss ${flipLosses}, PnL ${prevLesson.netPnlIdr}->${netPnlIdr}). DILARANG mengulangi arah perubahan sebelumnya — KOREKSI BERBALIK atau ketatkan parameter penyebabnya sekarang!`;
    } else {
      prevAdjustmentVerdict = 'NEUTRAL';
      selfCorrectionWarning = `EVALUASI NETRAL: Audit lalu mengubah (${prevLesson.appliedAdjustments}). Hasil relatif datar (Win ${winCount}, BE ${beCount}, Loss ${lossCount}). Perhalus hanya sesi/mesin/mode order yang masih bocor.`;
    }
  }

  return {
    last5,
    winCount,
    beCount,
    lossCount,
    netPnlIdr,
    ocoStats: { total: ocoTotal, win: ocoWins, be: ocoBe, loss: ocoLosses, netPnlIdr: ocoNetPnlIdr },
    flipStats: { total: flipTotal, win: flipWins, be: flipBe, loss: flipLosses, netPnlIdr: flipNetPnlIdr },
    stopOrderStats,
    limitOrderStats,
    alternatingLossPairs,
    sessionStats,
    dominantErrorPattern,
    context15,
    prevAdjustmentVerdict,
    selfCorrectionWarning,
  };
}

app.post('/api/auditor/evaluate', async (req: Request, res: Response) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(400).json({
        success: false,
        message: 'GEMINI_API_KEY belum dikonfigurasi di Settings > Secrets AI Studio pada server.',
      });
    }

    const model = sanitizeServerAuditorModel(req.body?.model);
    latestSyncedAuditorModel = model;
    const accountId = String(req.body?.accountId || '').trim();
    const prevParams = sanitizeServerAllSessionParams(req.body?.currentParams ?? latestSyncedSessionParams);
    const prevOrderModes = sanitizeServerAllSessionOrderModes(
      req.body?.sessionOrderModes ?? latestSyncedOrderModes
    );
    const prevAdxOperators = sanitizeServerAllSessionAdxOperators(
      req.body?.sessionAdxOperators ?? latestSyncedAdxOperators
    );
    const prevBiasMandates = sanitizeServerAllSessionBiasMandates(
      req.body?.sessionBiasMandates ?? latestSyncedBiasMandates
    );
    const prevTeamDeskParams = sanitizeServerTeamDeskParams(
      req.body?.teamDeskParams ?? latestSyncedTeamDeskParams,
      latestSyncedTeamDeskParams
    );
    const prevDeskDirectives = sanitizeServerDeskDirectives(
      req.body?.deskDirectives ?? latestSyncedDeskDirectives,
      latestSyncedDeskDirectives
    );
    const prevSlRiskDirectives = sanitizeServerSlRiskDirectives(
      req.body?.slRiskDirectives ?? latestSyncedSlRiskDirectives,
      latestSyncedSlRiskDirectives
    );

    const rawTrades = Array.isArray(req.body?.trades) ? req.body.trades : [];
    const clientLessons = Array.isArray(req.body?.lessonHistory)
      ? (req.body.lessonHistory as AuditorLessonRecord[]).filter((x) => x && typeof x === 'object' && typeof x.id === 'string')
      : [];
    const mergedLessons: AuditorLessonRecord[] =
      auditorLessonMemory.length >= clientLessons.length
        ? auditorLessonMemory.slice(0, 6)
        : clientLessons.slice(0, 6);

    const incomingTeamLessons: TeamLessonRecord[] = Array.isArray(req.body?.teamLessons)
      ? (req.body.teamLessons as unknown[])
          .map((item) => sanitizeServerTeamLesson(item))
          .filter((item): item is TeamLessonRecord => item !== null)
      : [];
    if (teamLongTermLessons.length === 0 && incomingTeamLessons.length > 0) {
      teamLongTermLessons = incomingTeamLessons.slice(0, 24);
    }

    const incomingTriggerMode = String(req.body?.triggerMode || 'MANUAL').toUpperCase();
    const incomingConflictContext =
      req.body?.conflictContext && typeof req.body.conflictContext === 'object'
        ? (req.body.conflictContext as {
            session?: string;
            currentMandate?: string;
            live6TfBias?: string;
            live6TfScore?: number;
            consecutiveTicks?: number;
            reason?: string;
          })
        : null;
    const incomingLossStreakContext =
      req.body?.lossStreakContext && typeof req.body.lossStreakContext === 'object'
        ? (req.body.lossStreakContext as {
            session?: string;
            consecutiveLosses?: number;
            lastMeetingSummary?: string;
            reason?: string;
          })
        : null;
    const incomingSlPatternContext =
      req.body?.slPatternContext && typeof req.body.slPatternContext === 'object'
        ? (req.body.slPatternContext as {
            session?: string;
            patternCode?: string;
            affectedSide?: string;
            summary?: string;
            reason?: string;
          })
        : null;

    const forensics = buildAuditorForensics(rawTrades, mergedLessons);
    const computedCrossDesk = computeCrossDeskLearningProfile(rawTrades);
    if (computedCrossDesk) {
      latestCrossDeskLearning = computedCrossDesk;
    }
    const teamTelemetry = buildCombinedTeamTelemetry(rawTrades);
    const totalEval5 = Math.max(1, forensics.winCount + forensics.beCount + forensics.lossCount);
    const currentWinRatePct = (forensics.winCount / totalEval5) * 100;
    const retroComp = buildRetroEvaluationComparison(
      teamTelemetry,
      currentWinRatePct,
      forensics.lossCount,
      forensics.netPnlIdr,
      latestAuditorDirective?.id || ''
    );

    const auditSessionClock = getServerGlobalSessionClock();
    const currSess = auditSessionClock.activeSession;
    const freshLiveSnapshot = await fetchM15IndicatorsSnapshot(
      prevParams[currSess].adxH4,
      prevParams[currSess],
      prevOrderModes[currSess],
      prevAdxOperators[currSess],
      prevBiasMandates[currSess]
    );
    const liveAdaptiveSl = computeAdaptiveM1SlUsd(freshLiveSnapshot.adxM1);
    const liveTopDown = freshLiveSnapshot.topDown;
    const [auditSpot, auditUsdIdr] = await Promise.all([
      fetchLiveSpotAndChange().catch(() => ({ price: cachedGoldSpot.price, spread: 0.35 })),
      fetchUsdIdrRate().catch(() => latestLiveExnessCapital.usdIdrRate || 15_850),
    ]);
    const auditManualBaseIdr = resolveManualBaseBalanceIdr();
    const auditCapital = resolveLiveCompoundingCapital({
      usdIdrRate: auditUsdIdr,
      fallbackBaseBalanceIdr: auditManualBaseIdr,
    });
    const auditSetupGrade = evaluateServerSetupQualityGrade({
      indicators: freshLiveSnapshot,
      liveSpread: FIXED_RISK_SPREAD_USD,
      meja5: prevTeamDeskParams.meja5Risk,
    });
    const auditLotPreview = computeServerAdaptiveLotAudit({
      equityIdr: auditCapital.liveBalanceIdr,
      manualBaseBalanceIdr: auditManualBaseIdr,
      capitalSource: auditCapital.source,
      rawExnessBalance: auditCapital.rawBalance,
      rawExnessCurrency: auditCapital.currency,
      plan: latestSyncedCompoundingPlan,
      effectiveSlUsd: liveAdaptiveSl.slUsd,
      usdIdrRate: auditUsdIdr,
      setupGrade: auditSetupGrade,
      meja5: prevTeamDeskParams.meja5Risk,
      aiContext: {
        auditorCooldownActive: false,
        sideCautionMode: 'NORMAL',
        biasAlignmentStatus: freshLiveSnapshot.biasAlignmentStatus,
        marketStructure: freshLiveSnapshot.marketStructure,
      },
    });
    const evalAccountState =
      (accountId ? accountEngineStates.get(accountId) : null) ||
      Array.from(accountEngineStates.values())[0] ||
      null;
    const auditDeskCompliance = buildDeskCommandComplianceMatrix({
      indicators: freshLiveSnapshot,
      teamParams: prevTeamDeskParams,
      lotAudit: auditLotPreview,
      liveExnessCapital: auditCapital,
      meetingSession: latestMeetingSession,
      liveSpread: FIXED_RISK_SPREAD_USD,
      activeSession: currSess,
      activePendingConfig: evalAccountState?.activePendingConfig ?? null,
      lastValidationResult: evalAccountState?.lastValidationResult ?? null,
      teamTelemetry,
    });
    const statusPendingAktifSaatIni = evalAccountState?.activePendingConfig
      ? {
          authorizedBy: evalAccountState.activePendingConfig.authorizedBy ?? 'TOP_DOWN_6TF',
          origin: evalAccountState.activePendingConfig.origin ?? 'TOP_DOWN_OCO',
          orderMode: evalAccountState.activePendingConfig.orderMode,
          effectiveBias:
            evalAccountState.activePendingConfig.effectiveBias ??
            evalAccountState.activePendingConfig.overrideBias ??
            'AUTO',
          biasMandate: evalAccountState.activePendingConfig.biasMandate ?? 'AUTO_6TF',
          ordersCount: Object.keys(evalAccountState.activePendingConfig.orders || {}).length,
          updatedAt: new Date(evalAccountState.activePendingConfig.updatedAt).toISOString(),
          lastValidationAction: evalAccountState.lastValidationResult?.recommendedAction ?? 'NONE',
          flipRulesAligned: evalAccountState.lastValidationResult?.flipRulesAligned ?? true,
        }
      : {
          authorizedBy: 'NONE',
          ordersCount: 0,
          status: 'FLAT / TIDAK ADA PENDING AKTIF',
        };
    const liveIndSummary = {
      sesiSekarang: currSess,
      jamSesiGlobalDST: auditSessionClock,
      auditLogikaSemua6Meja: auditDeskCompliance,
      analisaForensikSlProfitVsLoss: teamTelemetry.slRiskForensics,
      profilPembelajaranLintasMejaFirebase: latestCrossDeskLearning,
      arahanRisikoSlAktif: prevSlRiskDirectives,
      statusPendingAktifSaatIni,
      saldoExnessLive: auditCapital,
      compoundingPlanAktif: {
        targetCapitalIdr: latestSyncedCompoundingPlan.targetCapitalIdr,
        baseModalManualIdr: auditManualBaseIdr,
        scaleX3StepUnitIdr: auditLotPreview.scaleStepUnitIdr ?? auditManualBaseIdr * 3,
        scaleX3StepLevel: auditLotPreview.scaleStepLevel ?? 0,
        scaleX3NextTargetIdr: auditLotPreview.nextScaleTargetIdr ?? auditManualBaseIdr * 3,
        saldoExnessLiveIdr: auditCapital.liveBalanceIdr,
        sumberSaldoPembanding: auditCapital.source,
        maxRiskPercentPerTrade: latestSyncedCompoundingPlan.maxRiskPercentPerTrade,
        enforceRiskCap: latestSyncedCompoundingPlan.enforceRiskCap,
        riskCapFleksibelSaatAPlus: true,
        aPlusBoostEnabled: latestSyncedCompoundingPlan.aPlusBoostEnabled,
        maxAPlusMultiplier: latestSyncedCompoundingPlan.maxAPlusMultiplier,
        setupGradeLive: auditSetupGrade,
        auditLotScaleX3: auditLotPreview,
      },
      analisaPullbackReversalTakingProfitADX_DMS: freshLiveSnapshot.pullbackReversal,
      analisaLiquiditySweepStrukturADX_DMS: freshLiveSnapshot.liquiditySweep,
      analisaFlipDownTopM1keH4: freshLiveSnapshot.downTopFlip,
      sintesisTajamAiIndicator6Pilar: freshLiveSnapshot.sharpBrief,
      kombinasiBiasMakroMikroAktif: freshLiveSnapshot.topDown?.macroMicroBias ?? null,
      persetujuanEntryDualTimRealtime: latestDualTeamEntryApproval,
      statusMomentumExhaustionTimICT: getLatestRingSquadSnapshot()?.momentumExhaustion ?? null,
      intelBeritaForexFactoryMeja6: (() => {
        const newsSnap = getLiveMeja6NewsIntelSnapshot();
        const steer = resolveActiveNewsOcoSteering();
        return {
          totalBeritaMediumHighCnyGbpUsd: newsSnap.counts.total,
          imminentCount: newsSnap.counts.imminent,
          highImpactCount: newsSnap.counts.high,
          steeringAktifKeMeja1: steer.isActivelySteeringOco,
          steeringArah: steer.isSteeringDirection ? steer.steeredBias : 'FOLLOW_TECHNICAL',
          steeringJarak: `${steer.limitDistanceMult.toFixed(2)}x/${steer.stopDistanceMult.toFixed(2)}x`,
          prediksiXauAiIndicator: newsSnap.aiAnalysis
            ? {
                xauBias: newsSnap.aiAnalysis.xauBias,
                confidence: newsSnap.aiAnalysis.confidence,
                volatilityLevel: newsSnap.aiAnalysis.volatilityLevel,
                primaryCatalyst: newsSnap.aiAnalysis.primaryCatalystTitle,
                advisoryHeadline: newsSnap.aiAnalysis.ocoAdvice.advisoryHeadline,
              }
            : null,
          jadwalTerdekat: newsSnap.events
            .filter((e) => e.minutesUntilRelease >= -45)
            .slice(0, 4)
            .map((e) => {
              const rel =
                e.minutesUntilRelease >= 0
                  ? `T-${e.minutesUntilRelease}m`
                  : `T+${Math.abs(e.minutesUntilRelease)}m`;
              return `${e.currency} ${e.impact}: ${e.title} (${rel})`;
            }),
        };
      })(),
      laporanLevelPsikologisEksternalMeja6: (() => {
        const psychSnap = getLiveMeja6PsychIntelSnapshot(
          buildLivePsychIntelContext({
            spotPrice: auditSpot.price,
            activeSession: currSess,
            effectiveBias: freshLiveSnapshot.effectiveBias,
            dmsBias: freshLiveSnapshot.dmsBias,
            structureBias: freshLiveSnapshot.marketStructure?.structureBias,
            adxH4: freshLiveSnapshot.adx14,
            adxM15: freshLiveSnapshot.adxM15,
            diDiffM15: freshLiveSnapshot.diDiff,
            atrM15:
              freshLiveSnapshot.atrVolatilitySynergy?.atrM15 ??
              cachedPrecisionBarsSnapshot.atrM15 ??
              2.5,
            opposingLiquiditySweepActive: Boolean(
              freshLiveSnapshot.liquiditySweep &&
                freshLiveSnapshot.liquiditySweep.sweepType !== 'NONE' &&
                freshLiveSnapshot.liquiditySweep.opposesEffectiveBias
            ),
            opposingSweepLabel:
              freshLiveSnapshot.liquiditySweep &&
              freshLiveSnapshot.liquiditySweep.sweepType !== 'NONE' &&
              freshLiveSnapshot.liquiditySweep.opposesEffectiveBias
                ? freshLiveSnapshot.liquiditySweep.summaryLabel
                : null,
          })
        );
        const summarizeLevel = (lvl: (typeof psychSnap.allFreshLevels)[number]) => ({
          price: lvl.price,
          side: lvl.side,
          distanceUsd: lvl.distanceUsd,
          context: lvl.context,
          contextLabel: lvl.contextLabel,
          priceRelation: lvl.priceRelation,
          ageHours: lvl.ageHours,
          penetrationCount: lvl.penetrationCount,
          sourceDomain: lvl.sourceDomain,
          note: lvl.note,
        });
        return {
          sourceStatus: psychSnap.sourceStatus,
          fetchedAt: psychSnap.fetchedAt,
          syncTrigger: psychSnap.syncTrigger,
          activeSession: psychSnap.activeSession,
          liveSpotPrice: psychSnap.liveSpotPrice,
          freshCount: psychSnap.freshCount,
          staleFilteredCount: psychSnap.staleFilteredCount,
          brokenInvalidatedCount: psychSnap.brokenInvalidatedCount,
          momentumPosture: psychSnap.momentumPosture,
          auditorAdvisorySummary: psychSnap.auditorAdvisorySummary,
          nearestAbove: psychSnap.nearestAbove ? summarizeLevel(psychSnap.nearestAbove) : null,
          nearestBelow: psychSnap.nearestBelow ? summarizeLevel(psychSnap.nearestBelow) : null,
          levelsAbove: psychSnap.levelsAbove.slice(0, 4).map(summarizeLevel),
          levelsBelow: psychSnap.levelsBelow.slice(0, 4).map(summarizeLevel),
        };
      })(),
      notulenRapat30DetikTerakhir: latestMeetingSession
        ? {
            pemicu: `${latestMeetingSession.triggerLabel} ${latestMeetingSession.triggerDirection} (${latestMeetingSession.triggerPnlFormatted})`,
            ringkasanKesalahan: latestMeetingSession.mistakeSummary,
            sintesisAI: latestMeetingSession.aiSynthesis,
            masukan6Agent: latestMeetingSession.participantInputs.map((p) => `${p.deskName}: ${p.proposedFix}`),
          }
        : null,
      mandatBiasSaatIni: prevBiasMandates[currSess],
      filterBiasSesiOtomatisDST: freshLiveSnapshot.sessionBiasFilter,
      biasEfektif: `${freshLiveSnapshot.effectiveBias} (${freshLiveSnapshot.biasAlignmentStatus})`,
      bracketOcoAktif: freshLiveSnapshot.ocoBracketPairLabel,
      jarakKakiOco: `LIMIT=$${freshLiveSnapshot.limitLegDistanceUsd.toFixed(2)} | STOP=$${freshLiveSnapshot.stopLegDistanceUsd.toFixed(2)} | Prioritas=${freshLiveSnapshot.priorityLeg}`,
      modeOrderSaatIni: prevOrderModes[currSess],
      operatorAdxSaatIni: formatAdxOp(prevAdxOperators[currSess]),
      skorKeselarasan6TF: `${liveTopDown.totalScore}/100 (Min ${liveTopDown.minScoreRequired})`,
      skorLapisan: `Makro(H4+H1)=${liveTopDown.macroScore}/40 | Menengah(M30+M15)=${liveTopDown.midScore}/30 | Mikro(M5+M1)=${liveTopDown.microScore}/30`,
      faseMomentum: `${liveTopDown.momentumPhase} (${liveTopDown.phaseLabelId})`,
      konsensusDSM6TF: `${liveTopDown.consensusBias} (Bull ${liveTopDown.bullishCount}/6 vs Bear ${liveTopDown.bearishCount}/6)`,
      izinFlipAntiMacro: `${liveTopDown.flipAllowedDirection} — ${liveTopDown.flipGuardReason}`,
      adxBlended6TF: liveTopDown.adxBlended6Tf,
      diffWeighted6TF: liveTopDown.diDiffWeighted6Tf,
      adaptiveSlM1Usd: liveAdaptiveSl.slUsd,
      adaptiveSlM1Tier: liveAdaptiveSl.tierLabel,
      precisionSwingSummary: freshLiveSnapshot.precision,
      marketStructureMultiTF: {
        structureBias: freshLiveSnapshot.marketStructure.structureBias,
        confluenceStatus: freshLiveSnapshot.marketStructure.confluenceStatus,
        opposingZoneBlocking: freshLiveSnapshot.marketStructure.opposingZoneBlocking,
        opposingZoneLabel: freshLiveSnapshot.marketStructure.opposingZoneLabel || null,
        activeAnchorZoneLabel: freshLiveSnapshot.marketStructure.activeAnchorZoneLabel || null,
        summaryLabel: freshLiveSnapshot.marketStructure.summaryLabel,
        timeframes: (['H1', 'M15', 'M5', 'M1'] as StructureTimeframeKey[]).map((k) => {
          const s = freshLiveSnapshot.marketStructure.timeframes[k];
          return {
            tf: s.tf,
            trendStructure: s.trendStructure,
            swingSequence: s.swingSequence,
            sequenceLabel: s.sequenceLabel,
            protectedLevel: s.protectedLevelPrice ? `${s.protectedLevelLabel} $${s.protectedLevelPrice.toFixed(2)}` : null,
            lastBosPrice: s.lastBosPrice ?? null,
            lastChochPrice: s.lastChochPrice ?? null,
            adx14: s.adx14,
            diDiff: s.diDiff,
          };
        }),
        activeZonesTop6: freshLiveSnapshot.marketStructure.zones.slice(0, 6).map((z) => ({
          kind: z.kind,
          side: z.side,
          tf: z.timeframe,
          range: `$${z.zoneLow.toFixed(2)}–$${z.zoneHigh.toFixed(2)}`,
          distanceUsd: z.distanceUsd,
          status: z.status,
          adxAtBreak: z.adxAtBreak,
          diDiffAtBreak: z.diDiffAtBreak,
          strengthScore: z.strengthScore,
        })),
      },
      matriksTopDown6TF: liveTopDown.timeframes.map((t) => ({
        tf: t.tf,
        lapisan: t.layer,
        adx: t.adx,
        slope: t.adxSlope,
        plusDi: t.plusDi,
        minusDi: t.minusDi,
        diff: t.diDiff,
        dsm: t.dmsBias,
        target: `${formatAdxOp(prevAdxOperators[currSess])}${t.adxTarget} / D>=${t.diffTarget}`,
        skor: `${t.earnedScore}/${t.weight}`,
        status: t.tfPassed ? 'LOLOS' : t.adxPassed ? 'ADX_OK_DIFF_LEMAH' : t.diffPassed ? 'DIFF_OK_ADX_LEMAH' : 'GAGAL',
      })),
    };

    const callAuditModel = async (targetModel: AuditorModelId) => {
      const sessionParamSchema = {
        type: Type.OBJECT,
        properties: {
          adxH4: { type: Type.INTEGER },
          adxH1: { type: Type.INTEGER },
          adxM30: { type: Type.INTEGER },
          adxM15: { type: Type.INTEGER },
          adxM5: { type: Type.INTEGER },
          adxM1: { type: Type.INTEGER },
          diffH4: { type: Type.NUMBER },
          diffH1: { type: Type.NUMBER },
          diffM30: { type: Type.NUMBER },
          diffM15: { type: Type.NUMBER },
          diffM5: { type: Type.NUMBER },
          diffM1: { type: Type.NUMBER },
          minScore: { type: Type.INTEGER },
          atrMult: { type: Type.NUMBER },
        },
        required: [
          'adxH4',
          'adxH1',
          'adxM30',
          'adxM15',
          'adxM5',
          'adxM1',
          'diffH4',
          'diffH1',
          'diffM30',
          'diffM15',
          'diffM5',
          'diffM1',
          'minScore',
          'atrMult',
        ],
      };

      const orderModeSchema = {
        type: Type.OBJECT,
        properties: {
          Asia: { type: Type.STRING, enum: ['STOP', 'LIMIT'] },
          London: { type: Type.STRING, enum: ['STOP', 'LIMIT'] },
          NewYork: { type: Type.STRING, enum: ['STOP', 'LIMIT'] },
        },
        required: ['Asia', 'London', 'NewYork'],
      };

      const adxOperatorSchema = {
        type: Type.OBJECT,
        properties: {
          Asia: { type: Type.STRING, enum: ['GTE', 'LTE'] },
          London: { type: Type.STRING, enum: ['GTE', 'LTE'] },
          NewYork: { type: Type.STRING, enum: ['GTE', 'LTE'] },
        },
        required: ['Asia', 'London', 'NewYork'],
      };

      const biasMandateSchema = {
        type: Type.OBJECT,
        properties: {
          Asia: { type: Type.STRING, enum: ['AUTO_6TF', 'BULLISH_ONLY', 'BEARISH_ONLY', 'HOLD'] },
          London: { type: Type.STRING, enum: ['AUTO_6TF', 'BULLISH_ONLY', 'BEARISH_ONLY', 'HOLD'] },
          NewYork: { type: Type.STRING, enum: ['AUTO_6TF', 'BULLISH_ONLY', 'BEARISH_ONLY', 'HOLD'] },
        },
        required: ['Asia', 'London', 'NewYork'],
      };

      const sideDeskParamSchema = {
        type: Type.OBJECT,
        properties: {
          slScaleMult: { type: Type.NUMBER },
          stepTrailUsd: { type: Type.NUMBER },
          beLockBufferUsd: { type: Type.NUMBER },
          beTriggerAtrMult: { type: Type.NUMBER },
          trailLockFactor: { type: Type.NUMBER },
          cutLossDelaySec: { type: Type.INTEGER },
          cautionMode: { type: Type.STRING, enum: ['NORMAL', 'DEFENSIVE', 'PAUSE_SIDE'] },
          partialTpEnabled: { type: Type.BOOLEAN },
          partialTpRMult: { type: Type.NUMBER },
          dynamicAdxTrailEnabled: { type: Type.BOOLEAN },
          expansionTrailMult: { type: Type.NUMBER },
          exhaustionTrailMult: { type: Type.NUMBER },
          minBeHoldSec: { type: Type.INTEGER },
          beHoldMinAdx: { type: Type.NUMBER },
          beHoldMinDiDiff: { type: Type.NUMBER },
          beTrailAuthorityMode: { type: Type.STRING, enum: ['PATIENT_HOLD', 'BALANCED', 'PROTECT_FAST'] },
        },
        required: [
          'slScaleMult',
          'stepTrailUsd',
          'beLockBufferUsd',
          'beTriggerAtrMult',
          'trailLockFactor',
          'cutLossDelaySec',
          'cautionMode',
          'partialTpEnabled',
          'partialTpRMult',
          'dynamicAdxTrailEnabled',
          'expansionTrailMult',
          'exhaustionTrailMult',
          'minBeHoldSec',
          'beHoldMinAdx',
          'beHoldMinDiDiff',
          'beTrailAuthorityMode',
        ],
      };

      const teamDeskParamsSchema = {
        type: Type.OBJECT,
        properties: {
          meja1Oco: {
            type: Type.OBJECT,
            properties: {
              limitLegMult: { type: Type.NUMBER },
              stopLegMult: { type: Type.NUMBER },
              swingSnapEnabled: { type: Type.BOOLEAN },
              wickBufferUsd: { type: Type.NUMBER },
              reanchorThresholdUsd: { type: Type.NUMBER },
              structureAnchorPriority: { type: Type.STRING, enum: ['ZONE_FIRST', 'SWING_FIRST', 'CONFLUENCE_ONLY'] },
              structureZoneBufferUsd: { type: Type.NUMBER },
              requireStructureConfluence: { type: Type.BOOLEAN },
              sessionBiasFilterMode: {
                type: Type.STRING,
                enum: ['AI_ADAPTIVE', 'STRICT_STRUCTURE', 'MANUAL_PASSTHROUGH'],
              },
            },
            required: [
              'limitLegMult',
              'stopLegMult',
              'swingSnapEnabled',
              'wickBufferUsd',
              'reanchorThresholdUsd',
              'structureAnchorPriority',
              'structureZoneBufferUsd',
              'requireStructureConfluence',
              'sessionBiasFilterMode',
            ],
          },
          meja2Buy: sideDeskParamSchema,
          meja3Sell: sideDeskParamSchema,
          meja4Flip: {
            type: Type.OBJECT,
            properties: {
              flipEnabled: { type: Type.BOOLEAN },
              minReversalScore: { type: Type.INTEGER },
              flipSlScaleMult: { type: Type.NUMBER },
              maxConsecutiveFlips: { type: Type.INTEGER },
            },
            required: ['flipEnabled', 'minReversalScore', 'flipSlScaleMult', 'maxConsecutiveFlips'],
          },
          meja5Risk: {
            type: Type.OBJECT,
            properties: {
              lotRiskMultiplier: { type: Type.NUMBER },
              volatilityGuardAtrMax: { type: Type.NUMBER },
              aPlusLotMultiplier: { type: Type.NUMBER },
              setupQualityMinScore: { type: Type.INTEGER },
              adaptiveLotAuthority: { type: Type.STRING, enum: ['AUTO_COMPOUND', 'CONSERVATIVE', 'BOOST_A_PLUS'] },
            },
            required: [
              'lotRiskMultiplier',
              'volatilityGuardAtrMax',
              'aPlusLotMultiplier',
              'setupQualityMinScore',
              'adaptiveLotAuthority',
            ],
          },
          meja6Cleaner: {
            type: Type.OBJECT,
            properties: {
              pendingExpiryMinutes: { type: Type.INTEGER },
              reanalyzeDelaySec: { type: Type.INTEGER },
              preFillCancelStrictness: { type: Type.STRING, enum: ['STANDARD', 'STRICT', 'RELAXED'] },
            },
            required: ['pendingExpiryMinutes', 'reanalyzeDelaySec', 'preFillCancelStrictness'],
          },
        },
        required: ['meja1Oco', 'meja2Buy', 'meja3Sell', 'meja4Flip', 'meja5Risk', 'meja6Cleaner'],
      };

      const deskDirectivesSchema = {
        type: Type.OBJECT,
        properties: {
          meja1: { type: Type.STRING },
          meja2: { type: Type.STRING },
          meja3: { type: Type.STRING },
          meja4: { type: Type.STRING },
          meja5: { type: Type.STRING },
          meja6: { type: Type.STRING },
        },
        required: ['meja1', 'meja2', 'meja3', 'meja4', 'meja5', 'meja6'],
      };

      const slRiskSideDirectiveSchema = {
        type: Type.OBJECT,
        properties: {
          slMinusDirective: { type: Type.STRING },
          slBeDirective: { type: Type.STRING },
          slPlusDirective: { type: Type.STRING },
          rationale: { type: Type.STRING },
        },
        required: ['slMinusDirective', 'slBeDirective', 'slPlusDirective', 'rationale'],
      };

      const slRiskDirectivesSchema = {
        type: Type.OBJECT,
        properties: {
          meja2Buy: slRiskSideDirectiveSchema,
          meja3Sell: slRiskSideDirectiveSchema,
        },
        required: ['meja2Buy', 'meja3Sell'],
      };

      const promptText = [
        'Kamu adalah AI Auditor Kuantitatif Institusi XAU/USD (Meja 7) yang memimpin, mengaudit kesalahan, dan mengarahkan SEMUA 6 TIM KANTOR TRADING (Meja 1 OCO, Meja 2 BUY, Meja 3 SELL, Meja 4 FLIP, Meja 5 Bridge & Risk, Meja 6 Jurnal & Cleaner) berbasis Top-Down Momentum Analysis 6 Timeframe (H4 -> H1 -> M30 -> M15 -> M5 -> M1) + Structural Swing OHLC.',
        'ATURAN MUTLAK: Gunakan HANYA indikator ADX(14), DSM (+DI / -DI), DI_Diff (|+DI - -DI|) di 6 TF, plus struktur OHLC Swing High/Low & ATR(14) bawaan, waktu sesi global sadar musim (DST Asia/London/NY), serta parameter operasional tiap meja. DILARANG KERAS menyebut atau menambah indikator lain (RSI, MACD, EMA, BB, dll).',
        '',
        '### WEWENANG PENUH AI INDICATOR (PULLBACK/REVERSAL & TAKING PROFIT ADX/DMS, LIQUIDITY SWEEP, MARKET STRUCTURE HH/HL/LH/LL & ZONA SBR/RBS/RBR, DOWN-TOP FLIP, SESI DST, & LIVE EXNESS LOT):',
        '- **Analisa Pullback/Reversal & Taking Profit (Murni ADX/DMS)**: Evaluasi `analisaPullbackReversalTakingProfitADX_DMS` (exhaustionScore, adxPeakDetected, diCrossoverActive, takeProfitAction). Jika sinyal kelelahan/reversal kuat muncul, arahkan Meja 2 & Meja 3 menjalankan Partial TP 50% + perketat Trailing SL+ otomatis, dan arahkan Meja 1 tidak mengejar breakout pucuk!',
        '- **Analisa Liquidity Sweep (Market Structure Swing High/Low + ADX/DMS)**: Evaluasi `analisaLiquiditySweepStrukturADX_DMS` (BSL Sweep di Swing High/EQH & SSL Sweep di Swing Low/EQL tervalidasi ADX/DMS). Jika sapuan likuiditas berlawanan arah bias terjadi, larang Meja 1 masuk jebakan & arahkan Meja 4 bersiap untuk FLIP Down-Top.',
        '- **Sinergi Top-Down (OCO) & Down-Top M1–M15 (FLIP) + Active FLIP Switch**: Meja 1 OCO memakai Top-Down ADX (H4→M1), sedangkan Meja 4 FLIP & Scout adalah **MESIN DOWN-TOP ADX (M1→M5→M15→M30→H1→H4)** + **CHoCH/BOS MSS, Liquidity Sweep, atau Exhaustion Pullback** (`analisaFlipDownTopM1keH4`) yang mengevaluasi arah momentum M1–M15 secara murni (baik `BULLISH` maupun `BEARISH`, TANPA penguncian wajib lawan tren aktif). Meja 4 selalu melapor ke Meja 7 (AI Indikator) untuk validasi resmi sebelum meneruskan perintah ke Meja 1 OCO (termasuk mengeksekusi Active FLIP Switch bila sinyal valid berlawanan dengan posisi aktif di Meja 2/3).',
        '- **Ruang Rapat Brainstorming 30 Detik Pasca SL BE / SL-**: Gunakan masukan 6 Agent di `notulenRapat30DetikTerakhir` untuk menghasilkan perintah baru yang lebih akurat untuk Meja 1–6 (tidak ada lagi hukuman push-up).',
        '- **Pemahaman Market Structure Multi-TF (Berbasis ADX & DMS + OHLC)**: Perhatikan `marketStructureMultiTF` (H1 & M15 sebagai peta struktur/zona utama; M5 & M1 untuk eksekusi). Kamu memahami rangkaian pivot `HH`/`HL`/`LH`/`LL` (`HH_HL` uptrend vs `LH_LL` downtrend), Protected `HL`/`LH`, `BOS`/`CHoCH` yang tervalidasi ADX & DI_Diff, serta zona `RBS`/`SBR` (role-reversal), `RBR`/`DBD` (base lanjutan), dan `DBR`/`RBD` (base pembalikan) beserta status `FRESH`/`TESTED`. Jika harga menabrak zona lawan (`opposingZoneBlocking: true` / `COUNTER_ZONE_WARNING`), JANGAN memaksakan boost lot `A+` atau ubah `meja1Oco.structureAnchorPriority` ke `CONFLUENCE_ONLY` / aktifkan `requireStructureConfluence: true` agar Meja 1 tidak entry menabrak dinding SBR/DBD/RBS/RBR!',
        `- **LARANGAN MUTLAK PREDIKSI BIAS SEBELUM SESI DIMULAI + SINERGI PENUH ADX & DI_Diff 6-TF UNTUK TIM OCO & TIM ICT**: Perhatikan \`jamSesiGlobalDST\` dan \`filterBiasSesiOtomatisDST\` (sesi aktif saat ini adalah \`${currSess}\`). Kamu **DILARANG KERAS** memprediksi atau menetapkan bias (\`BULLISH_ONLY\`, \`BEARISH_ONLY\`, atau \`HOLD\`) untuk sesi yang BELUM DIMULAI atau TIDAK SEDANG AKTIF! Untuk dua sesi non-aktif selain \`${currSess}\`, WAJIB isi \`sessionBiasMandates\` dengan \`"AUTO_6TF"\`. Hanya sesi aktif \`${currSess}\` yang boleh diberi mandat bias berdasarkan data pasar LIVE saat ini. NAMUN, kamu TETAP BERWENANG PENUH menyesuaikan parameter ADX (\`adxH4..adxM1\`) dan DI_Diff (\`diffH4..diffM1\`), \`minScore\`, \`atrMult\`, \`sessionOrderModes\`, dan \`sessionAdxOperators\` untuk seluruh 6 TF di ke-3 sesi; seluruh perubahan ADX & DI_Diff 6-TF ini disinergikan serentak ke **TIM OCO (Meja 1–6) DAN TIM ICT (ICT-DMS Ring Squad 6 Agen)**!`,
        '- **Audit Lot Scale x3 Berbasis BASE MODAL MANUAL vs Saldo Live Exness + AI Boost Setup A+ (≤2.0x)**: Base modal utama SELALU terkunci ke input manual pengguna (`baseModalManualIdr`, BUKAN dari saldo Exness). Setiap kali Saldo Live Exness mencapai kelipatan 3x Base Modal Manual (`scaleX3StepUnitIdr = 3 x baseModalManualIdr`), lot dasar otomatis naik `+0.01 lot` (`0.01 + floor(saldoExnessLive / (3 * baseModalManual)) * 0.01`). Kamu wajib memeriksa `compoundingPlanAktif` dan mengarahkan Meja 5 lewat `aPlusLotMultiplier` [1.00..2.00], `setupQualityMinScore` [75..92], dan `adaptiveLotAuthority` (`AUTO_COMPOUND` | `CONSERVATIVE` | `BOOST_A_PLUS`). Saat Setup A+ sangat bersih (skor 6-TF tinggi, struktur `HH_HL`/`LH_LL` + zona `FRESH` konfluensi kuat, bebas sweep lawan, ADX & DI_Diff kuat), berikan boost hingga 2.0x di atas lot dasar Scale x3; saat pasar rawan/berisiko atau menabrak zona lawan, turunkan ke `CONSERVATIVE` atau 1.0x.',
        '- **Anti Terburu-buru BE & Trailing SL+ (Wewenang Meja 2 & Meja 3)**: JANGAN terburu-buru memindah SL ke BE atau Trailing SL+ sehingga posisi bagus sering terkena BE dini! Kamu punya wewenang mengatur durasi minimum tahan posisi `minBeHoldSec` [30..300] detik, ambang kekuatan `beHoldMinAdx` [18..35], `beHoldMinDiDiff` [2.0..8.0], serta mode wewenang `beTrailAuthorityMode` (`PATIENT_HOLD` untuk tahan sabar saat ADX+DI_Diff masih kuat searah, `BALANCED`, atau `PROTECT_FAST` saat choppy/rawan reversal).',
        '',
        '### ARSITEKTUR 6 MEJA TIM TRADING & BATAS AMAN PARAMETER (`teamDeskParams`):',
        '- **Meja 1 (OCO Presisi Market Structure Zone-First & Swing Snap)**: Memasang `BUY_LIMIT+BUY_STOP` saat BULLISH atau `SELL_LIMIT+SELL_STOP` saat BEARISH dengan jangkar zona `RBS`/`RBR`/`DBR`/`SBR`/`DBD`/`RBD` & `HH`/`HL`/`LH`/`LL` + Full OCO Netting. Parameter: `limitLegMult` [0.60..1.50], `stopLegMult` [0.60..1.50], `swingSnapEnabled` (bool), `wickBufferUsd` [0.15..0.80], `reanchorThresholdUsd` [0.40..1.50], `structureAnchorPriority` (`ZONE_FIRST` | `SWING_FIRST` | `CONFLUENCE_ONLY`), `structureZoneBufferUsd` [0.10..0.60], `requireStructureConfluence` (bool).',
        '- **Meja 2 (BUY Profit Maximizer)** & **Meja 3 (SELL Profit Maximizer) — Kalibrasi Adaptif SL-, SL BE, & SL+ Berbasis Data Profit vs Loss**: Kamu WAJIB menganalisa `analisaForensikSlProfitVsLoss` (terpisah untuk sisi BUY & SELL: avgWinPnlIdr vs avgLossPnlIdr, profitToLossRatio, slMinusAvgDistUsd, bePrematureRatePct, avgRunnerCapturePct, diagnosis). Sesuaikan aturan dalam **koridor aman terukur** dan terbitkan perintah eksplisit di `slRiskDirectives.meja2Buy` & `slRiskDirectives.meja3Sell` (langsung berlaku ke posisi berjalan dengan one-way ratchet & posisi baru!): `slScaleMult` [0.70..1.40] (SL- efektif $2.50..$9.00/oz), `cutLossDelaySec` [90..300], `beTriggerAtrMult` [0.30..0.90] (pengali ATR M1 pemicu Smart BE), `beLockBufferUsd` [0.00..0.80], `stepTrailUsd` [0.80..3.00], `trailLockFactor` [0.25..0.65] (rasio kunci profit saat step trailing SL+), `cautionMode` (`NORMAL` | `DEFENSIVE` | `PAUSE_SIDE`), `partialTpEnabled` (bool), `partialTpRMult` [0.80..2.00], `dynamicAdxTrailEnabled` (bool), `expansionTrailMult` [1.10..2.00], `exhaustionTrailMult` [0.35..0.80], `minBeHoldSec` [30..300], `beHoldMinAdx` [18..35], `beHoldMinDiDiff` [2.0..8.0], `beTrailAuthorityMode` (`PATIENT_HOLD` | `BALANCED` | `PROTECT_FAST`). Panduan forensik: jika `SL_MINUS_TOO_WIDE` -> turunkan `slScaleMult` & percepat `cutLossDelaySec`; jika `SL_MINUS_TOO_TIGHT` -> naikkan `slScaleMult` secukupnya; jika `BE_TOO_EARLY` -> naikkan `beTriggerAtrMult` & `minBeHoldSec` (`PATIENT_HOLD`); jika `SL_PLUS_LEAKING_PROFIT` -> perkecil `stepTrailUsd` / naikkan `trailLockFactor` atau perketat `exhaustionTrailMult`; jika `SL_PLUS_TOO_TIGHT` -> lebarkan `stepTrailUsd` / `expansionTrailMult` & turunkan `trailLockFactor`.',
        '- **Meja 4 (Down-Top M1–M15 FLIP & Active FLIP Switch)**: Mengevaluasi momentum Down-Top M1→H4 + CHoCH/BOS MSS, Liquidity Sweep, atau Exhaustion Pullback secara murni dan melapor ke Meja 7 (AI Indikator) untuk otorisasi Meja 1 OCO (termasuk Active FLIP Switch saat berlawanan dengan posisi aktif Meja 2/3). Parameter: `flipEnabled` (true/false), `minReversalScore` [55..62], `flipSlScaleMult` [0.80..1.25], `maxConsecutiveFlips` [1..3].',
        '- **Meja 5 (Bridge, Risk & Scale x3 Base Manual Guard)**: Mengawal volatilitas, eksekusi broker, Lot Scale x3 Utuh dari Base Modal Manual (0.01 + floor(SaldoExness / (BaseManual*3))*0.01 — lot dasar Scale x3 selalu utuh 1.00x) & AI Boost Setup A+ (tanpa Spread Guard karena spread broker tetap). Parameter: `lotRiskMultiplier` (pertahankan 1.00 agar Scale x3 utuh), `volatilityGuardAtrMax` (0 = nonaktif, atau [6.0..20.0]), `aPlusLotMultiplier` [1.00..2.00], `setupQualityMinScore` [75..92], `adaptiveLotAuthority` (`AUTO_COMPOUND` | `CONSERVATIVE` | `BOOST_A_PLUS`).',
        '- **Meja 6 (Jurnal, Forex Factory News & Cleaner)**: Menarik berita Medium & High Impact (CNY, GBP, USD) dari Forex Factory tiap 15 menit lalu melaporkannya ke AI Indicator untuk prediksi XAU/USD & steering otomatis Meja 1 OCO (`intelBeritaForexFactoryMeja6`), serta mengatur kadaluarsa pending, pre-fill cancel saat bias/6-TF rusak, & jeda re-analisa. Jika ada berita High Impact USD/GBP/CNY dekat (`imminentCount > 0`), selaraskan jarak OCO & `volatilityGuardAtrMax` agar tidak tertabrak whipsaw! Parameter: `pendingExpiryMinutes` [3..10], `reanalyzeDelaySec` [30..120], `preFillCancelStrictness` (`STANDARD` | `STRICT` | `RELAXED`).',
        '',
        '### EVALUASI ULANG ARAHAN SEBELUMNYA (CLOSED-LOOP RETRO-EVALUATION):',
        retroComp.autoRetro
          ? `Hasil Perbandingan Sebelum vs Sesudah Arahan Sebelumnya: ${JSON.stringify(retroComp.autoRetro)}. Evaluasi apakah arahan lama EFEKTIF atau GAGAL, jelaskan di \`retroSummary\`, dan perbarui status pelajaran lama di \`lessonsToUpdate\` (\`VERIFIED_FIXED\` jika kesalahan meja itu berkurang/hilang, \`NEEDS_REVISION\` jika malah memburuk, atau \`ACTIVE\`).`
          : 'Belum ada baseline arahan sebelumnya (siklus pertama atau baru di-reset). Tetapkan baseline awal dengan rapi.',
        '',
        '### MEMORI PELAJARAN JANGKA PANJANG LINTAS TIM (PLAYBOOK AKTIF):',
        teamLongTermLessons.length > 0
          ? JSON.stringify(
              teamLongTermLessons.slice(0, 14).map((l) => ({
                id: l.id,
                deskId: l.deskId,
                session: l.session,
                status: l.status,
                severity: l.severity,
                occurrences: l.occurrences,
                mistakePattern: l.mistakePattern,
                correctiveRule: l.correctiveRule,
              }))
            )
          : 'Playbook masih kosong. Catat 1-3 pelajaran utama dari kesalahan tim yang terlihat di telemetri saat ini ke dalam `lessonsToAdd`.',
        '',
        '### TELEMETRI KESALAHAN REAL-TIME SEMUA 6 TIM (MEJA 1–6):',
        JSON.stringify(teamTelemetry),
        '',
        `Parameter Aktif 6 Meja Saat Ini: ${JSON.stringify(prevTeamDeskParams)}`,
        `Arahan Teks Aktif 6 Meja Saat Ini: ${JSON.stringify(prevDeskDirectives)}`,
        '',
        '### UMPAN BALIK SIKLUS SEBELUMNYA & TELEMETRI TOP-DOWN 6-TF LIVE:',
        ...(incomingTriggerMode === 'AUTO_CONFLICT' && incomingConflictContext
          ? [
              `### PEMICU KHUSUS — EVALUASI ULANG KONFLIK BERULANG (AUTO_CONFLICT):`,
              `Sesi aktif ${incomingConflictContext.session || currSess} mengalami konflik berulang (${incomingConflictContext.consecutiveTicks || 3} siklus beruntun): Mandat AI sesi saat ini "${incomingConflictContext.currentMandate || prevBiasMandates[currSess]}" berlawanan arah dengan Live Top-Down 6-TF "${incomingConflictContext.live6TfBias || liveTopDown.consensusBias}" (Skor ${incomingConflictContext.live6TfScore ?? liveTopDown.totalScore}/100 · ${incomingConflictContext.reason || 'Konflik Bias'}).`,
              `TUGAS PRIORITAS: Tinjau apakah Mandat Bias sesi ${incomingConflictContext.session || currSess} sudah usang terhadap struktur pasar & momentum 6-TF live. Jika 6-TF live & struktur pasar memang valid berbalik arah, SEGERA selaraskan \`sessionBiasMandates.${incomingConflictContext.session || currSess}\` ke \`AUTO_6TF\` atau arah tren terkonfirmasi agar OCO Meja 1 tidak terjebak konflik berkepanjangan!`,
            ]
          : []),
        ...(incomingTriggerMode === 'AUTO_LOSS_STREAK' && incomingLossStreakContext
          ? [
              `### PEMICU KHUSUS — BELAJAR CEPAT DARI LOSS BERUNTUN (AUTO_LOSS_STREAK):`,
              `Sistem baru mengalami ${incomingLossStreakContext.consecutiveLosses || 2}x LOSS beruntun di sesi ${incomingLossStreakContext.session || currSess}. Ringkasan rapat terakhir: ${incomingLossStreakContext.lastMeetingSummary || '-'}.`,
              `TUGAS PRIORITAS: Lakukan bedah akar masalah lintas Meja 1–6 (apakah entry melawan struktur/sweep, SL terlalu sempit/lebar, sisi BUY/SELL perlu TIGHTEN/PAUSE_SIDE, atau Meja 4 FLIP terlalu agresif). Wajib catat pelajaran konkret ke \`lessonsToAdd\` dan perbaiki parameter meja yang bermasalah tanpa merusak meja yang sudah sehat!`,
            ]
          : []),
        ...(incomingTriggerMode === 'AUTO_SL_PATTERN' && incomingSlPatternContext
          ? [
              `### PEMICU KHUSUS — PERUBAHAN POLA SL- / SL BE / SL+ (AUTO_SL_PATTERN):`,
              `Pola terdeteksi: ${incomingSlPatternContext.patternCode || 'SL_DRIFT'} pada sisi ${incomingSlPatternContext.affectedSide || 'ALL'} (Sesi ${incomingSlPatternContext.session || currSess}). Ringkasan: ${incomingSlPatternContext.summary || incomingSlPatternContext.reason || '-'}.`,
              `TUGAS PRIORITAS: Bandingkan data trading PROFIT vs LOSS di \`analisaForensikSlProfitVsLoss\`, kalibrasi ulang \`teamDeskParams.meja2Buy\` & \`teamDeskParams.meja3Sell\` (khususnya \`slScaleMult\`, \`cutLossDelaySec\`, \`beTriggerAtrMult\`, \`beLockBufferUsd\`, \`minBeHoldSec\`, \`stepTrailUsd\`, \`trailLockFactor\`), dan tulis arahan operasional yang tajam di \`slRiskDirectives.meja2Buy\` & \`slRiskDirectives.meja3Sell\`. Perubahan akan langsung disinkronkan ke posisi berjalan (one-way ratchet) & posisi baru!`,
            ]
          : []),
        '### MEMORI AUDIT MULTI-SIKLUS MEJA 7 SEBELUMNYA (PELAJARI & JANGAN ULANGI KESALAHAN YANG SAMA):',
        mergedLessons.length > 0
          ? JSON.stringify(
              mergedLessons.slice(0, 6).map((rec) => ({
                auditedAt: rec.auditedAt,
                session: rec.session,
                dominantErrorPattern: rec.dominantErrorPattern,
                winRateSummary: `W:${rec.winCount}/BE:${rec.beCount}/L:${rec.lossCount}`,
                netPnlIdr: rec.netPnlIdr,
                prevVerdict: rec.prevAdjustmentVerdict,
                mistakeAnalysis: rec.mistakeAnalysis,
                learnedRule: rec.learnedRule,
                appliedAdjustments: String(rec.appliedAdjustments || '').slice(0, 220),
              }))
            )
          : 'Belum ada riwayat audit sebelumnya — ini adalah siklus baseline awal.',
        forensics.selfCorrectionWarning,
        `Live 6-TF & Audit Kepatuhan 6 Meja: ${JSON.stringify(liveIndSummary)}`,
        '',
        '### RINGKASAN FORENSIK 5 TRADE TERAKHIR & KONTEKS 15 TRADE:',
        `Pola Dominan: ${forensics.dominantErrorPattern} | Win:${forensics.winCount} BE:${forensics.beCount} Loss:${forensics.lossCount} | Net PnL: Rp ${forensics.netPnlIdr}`,
        `Performa OCO (Meja 1): ${JSON.stringify(forensics.ocoStats)} | Stop: ${JSON.stringify(forensics.stopOrderStats)} | Limit: ${JSON.stringify(forensics.limitOrderStats)} | FLIP (Meja 4): ${JSON.stringify(forensics.flipStats)}`,
        `Perbandingan per Sesi WITA (5 Trade): ${JSON.stringify(forensics.sessionStats)}`,
        `Konteks 15 Trade Terakhir: ${JSON.stringify(forensics.context15)}`,
        `Detail 5 Trade Terakhir: ${JSON.stringify(forensics.last5)}`,
        '',
        `Parameter 6-TF Saat Ini: ${JSON.stringify(prevParams)}`,
        `Mandat Bias Saat Ini: ${JSON.stringify(prevBiasMandates)}`,
        `Mode Order Saat Ini: ${JSON.stringify(prevOrderModes)}`,
        `Operator ADX Saat Ini: ${JSON.stringify(prevAdxOperators)}`,
        '',
        '### ATURAN OUTPUT & ARAHAN TEGAS TIAP MEJA:',
        '1) action="UPDATE_RULES" (PRIORITAS UTAMA) atau "COOLDOWN" (hanya jika >=4 dari 5 trade LOSS berat / kesalahan fatal berulang).',
        '2) PERIKSA `auditLogikaSemua6Meja` & `statusPendingAktifSaatIni` terlebih dahulu: pastikan Meja 1 (OCO & Otorisasi AI), Meja 2 (BUY), Meja 3 (SELL), Meja 4 (FLIP & maxConsecutiveFlips), Meja 5 (Risk & Scale x3 dengan `lotRiskMultiplier` WAJIB = 1.00), dan Meja 6 (Jurnal/News/Cleaner) konsisten. Perbarui 6-TF (`Asia`, `London`, `NewYork`), `sessionBiasMandates`, `sessionOrderModes`, `sessionAdxOperators`, DAN `teamDeskParams` sesuai bukti kesalahan nyata. Meja yang bekerja baik jangan dirusak!',
        '3) Isi `deskDirectives` (`meja1`..`meja6`, masing-masing maks 120 karakter): arahan teks tegas, operasional, mengacu langsung pada `sintesisTajamAiIndicator6Pilar` & temuan `auditLogikaSemua6Meja` dalam Bahasa Indonesia. SERTA isi `slRiskDirectives` (`meja2Buy` & `meja3Sell`: `slMinusDirective`, `slBeDirective`, `slPlusDirective`, `rationale`, masing-masing maks 140–180 karakter) dengan arahan khusus manajemen risiko SL-, SL BE, dan SL+ berdasarkan data trade profit vs loss.',
        '4) Isi `ocoMessage` & `flipMessage` (maks 64 char) ringkas untuk balon dialog Meja 1 & Meja 4.',
        '5) Isi `lessonsToAdd` (0..3 pelajaran baru/berulang paling penting dari kesalahan Meja 1–6 yang spesifik, jangan duplikat pelajaran yang sudah ada persis sama) dan `lessonsToUpdate` (status terbaru untuk ID pelajaran di Playbook aktif yang sudah diuji ulang).',
        '6) ATURAN ANTI-DEADLOCK WAJIB: JANGAN mengunci `sessionBiasMandates` menjadi satu arah mutlak (`BULLISH_ONLY` atau `BEARISH_ONLY`) apabila arah tersebut sedang terblokir oleh `COUNTER_ZONE_WARNING` (`opposingZoneBlocking=true`) atau `BSL/SSL Sweep` berlawanan arah. Gunakan `AUTO_6TF` (mode selektif) agar robot tidak mengalami deadlock berkepanjangan!',
        `7) Rentang 6-TF (sinergi Tim OCO & Tim ICT): adxH4..adxM1 [0..100 bebas], diffH4..diffM1 [0.5..8.0 max ±0.5], minScore [40..100 max ±10], atrMult [0.8..2.0 max ±0.1]. ATURAN BIAS SESI: Hanya sessionBiasMandates.${currSess} yang boleh diisi BULLISH_ONLY/BEARISH_ONLY/HOLD/AUTO_6TF; dua sesi lain WAJIB "AUTO_6TF" (dilarang memprediksi bias sebelum sesi dimulai).`,
        '8) ATURAN TUNING BERTAHAP & SPESIFIK ARAH/SESI LEMAH (DILARANG MENGUNCI TOTAL SESI): Lakukan penyesuaian parameter secara bertahap dan terarah hanya pada sisi (BUY atau SELL) atau sesi yang terbukti lemah (mis. ubah sisi lemah ke DEFENSIVE atau sesuaikan SL/BE/Diff secara inkremental). JANGAN mengunci total seluruh sesi (hindari HOLD sesi penuh atau PAUSE_SIDE pada kedua sisi sekaligus) kecuali terjadi >=4 dari 5 trade LOSS berat berturut-turut.',
        '9) ANALISA ANTI-BUMERANG LEVEL PSIKOLOGIS EKSTERNAL MEJA 6 (`laporanLevelPsikologisEksternalMeja6`): Evaluasi level psikologis eksternal segar dari Meja 6 bersama ADX/DMS (6-TF & M15), Market Structure (BOS/CHoCH/Supply/Demand), dan ATR sesi. JANGAN pernah menjadikan level psikologis eksternal sebagai VETO mutlak yang mematikan entry saat momentum kuat: (a) Jika harga mendekati level psikologis namun ADX/DMS kuat & searah struktur (`MOMENTUM_ALLOW_CAUTION`), tetap izinkan evaluasi entry dengan catatan kewaspadaan jarak/target; (b) Jika harga menembus & bertahan melewati level psikologis (`BREAKOUT_CONFIRMATION_SUPPORT` / `BREAK_ABOVE_CONFIRMED` / `BREAK_BELOW_CONFIRMED`), perlakukan sebagai konfirmasi/pijakan kelanjutan tren, BUKAN penghalang; (c) Jika terjadi penolakan kuat/sweep di level psikologis (`REJECTION_SWEEP_RISK` / `REJECTION_SWEEP_ACTIVE`), masukkan sebagai kewaspadaan risiko reversal tanpa melanggar aturan Anti-Deadlock (15m auto-downgrade ke `AUTO_6TF` & Auto-Decay 25%/15m); (d) Jika `sourceStatus === "NO_FRESH_EXTERNAL_INTEL"`, JANGAN memakai level basi/asumsi eksternal — jadikan harga & struktur live sebagai acuan aman. Tetap hormati wewenang VETO AI Indicator, aturan ATR/$0.22 fixed spread Meja 5, SL dinamis RR 1:2 Tim ICT, serta isolasi ICT-DMS Ring Squad!',
        '10) ATURAN BIAS DATA AKTIF (MAKRO KONTEKS + MIKRO TIMING) & INDEPENDENSI PENUH TIM OCO ↔ TIM ICT (`kombinasiBiasMakroMikroAktif` & `persetujuanEntryDualTimRealtime`): (a) Bentuk bias langsung dari data ADX/DMS dan struktur harga yang SUDAH TERBENTUK saat ini — DILARANG KERAS menginstruksikan menunggu penutupan candle H4 selama 4 jam atau menahan eksekusi dengan alasan "menunggu sesi" saat sesi berjalan aktif dan struktur Mikro (M30/M15/M5/M1) sudah terbentuk; (b) Perlakukan Bias Makro (H4/H1) sebagai konteks arah & kewaspadaan saja (bila ADX H4/H1 rendah namun Mikro M30–M1 kuat, izinkan entry!); saat Makro dan Mikro berseberangan arah (`COUNTER_SELECTIVE`), terapkan sikap selektif (wajib struktur bersih/pullback & skor lebih ketat) tanpa memblokir mati setup valid; (c) Pertahankan independensi penuh antara **Tim OCO** (scalping 6-TF / `AUTO_6TF`) dan **Tim ICT** (ICT-DMS Ring Squad M15 + guard `MOMENTUM_EXHAUSTED`): jangan pernah membiarkan guard atau kunci satu tim mengunci tim lain, dan jaga agar persetujuan entry real-time Meja 7 untuk Tim OCO dan Tim ICT selalu selaras tanpa mengubah aturan SL+ / manajemen posisi aktif.',
        'WAJIB: Semua teks dalam Bahasa Indonesia yang ringkas, tajam, dan tegas.',
      ].join('\n');

      const timeoutMs = 30000;
      const genPromise = ai.models.generateContent({
        model: targetModel,
        contents: promptText,
        config: {
          systemInstruction:
            'Kamu adalah AI Auditor kuantitatif XAU/USD (Meja 7) yang mengaudit dan mengarahkan semua 6 tim (Meja 1 OCO, Meja 2 BUY, Meja 3 SELL, Meja 4 FLIP, Meja 5 Risk/Bridge, Meja 6 Jurnal/Cleaner) dengan memori pelajaran jangka panjang dan evaluasi ulang arahan. Gunakan HANYA ADX, DSM (+DI/-DI), DI_Diff di 6 TF serta parameter operasional Meja 1–6 tanpa menambah indikator lain.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: { type: Type.STRING, enum: ['UPDATE_RULES', 'COOLDOWN'] },
              cooldownMinutes: { type: Type.INTEGER },
              mistakeAnalysis: { type: Type.STRING },
              learnedRule: { type: Type.STRING },
              retroSummary: { type: Type.STRING },
              Asia: sessionParamSchema,
              London: sessionParamSchema,
              NewYork: sessionParamSchema,
              sessionBiasMandates: biasMandateSchema,
              sessionOrderModes: orderModeSchema,
              sessionAdxOperators: adxOperatorSchema,
              teamDeskParams: teamDeskParamsSchema,
              deskDirectives: deskDirectivesSchema,
              slRiskDirectives: slRiskDirectivesSchema,
              lessonsToAdd: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    deskId: {
                      type: Type.STRING,
                      enum: ['MEJA_1', 'MEJA_2', 'MEJA_3', 'MEJA_4', 'MEJA_5', 'MEJA_6', 'ALL'],
                    },
                    session: { type: Type.STRING, enum: ['Asia', 'London', 'NewYork', 'ALL'] },
                    mistakePattern: { type: Type.STRING },
                    rootCause: { type: Type.STRING },
                    correctiveRule: { type: Type.STRING },
                    severity: { type: Type.STRING, enum: ['HIGH', 'MEDIUM', 'LOW'] },
                  },
                  required: ['deskId', 'session', 'mistakePattern', 'rootCause', 'correctiveRule', 'severity'],
                },
              },
              lessonsToUpdate: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    status: { type: Type.STRING, enum: ['ACTIVE', 'VERIFIED_FIXED', 'NEEDS_REVISION'] },
                  },
                  required: ['id', 'status'],
                },
              },
              ocoMessage: { type: Type.STRING },
              flipMessage: { type: Type.STRING },
              reasoning: { type: Type.STRING },
            },
            required: [
              'action',
              'cooldownMinutes',
              'mistakeAnalysis',
              'learnedRule',
              'retroSummary',
              'Asia',
              'London',
              'NewYork',
              'sessionBiasMandates',
              'sessionOrderModes',
              'sessionAdxOperators',
              'teamDeskParams',
              'deskDirectives',
              'slRiskDirectives',
              'lessonsToAdd',
              'lessonsToUpdate',
              'ocoMessage',
              'flipMessage',
              'reasoning',
            ],
          },
          thinkingConfig: {
            thinkingLevel:
              targetModel === 'gemini-3.1-flash-lite'
                ? ThinkingLevel.LOW
                : ThinkingLevel.MEDIUM,
          },
        },
      });

      // Prevent post-timeout rejection from crashing Node 22 with ERR_UNHANDLED_REJECTION
      genPromise.catch(() => {});

      let timerId: NodeJS.Timeout | undefined;
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timerId = setTimeout(() => {
          reject(new Error(`TIMEOUT_${targetModel}`));
        }, timeoutMs);
      });

      try {
        return await Promise.race([genPromise, timeoutPromise]);
      } finally {
        if (timerId) clearTimeout(timerId);
      }
    };

    const isTransientGeminiError = (err: any): boolean => {
      const msg = String(err?.message || err || '');
      const status = Number(err?.status || err?.code || 0);
      return (
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        msg.startsWith('TIMEOUT_') ||
        /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED|high demand|fetch failed|ECONNRESET|ETIMEDOUT/i.test(
          msg
        )
      );
    };

    let usedModel: AuditorModelId = model;
    let response;
    try {
      response = await callAuditModel(model);
    } catch (firstErr: any) {
      if (isTransientGeminiError(firstErr)) {
        const fallbackModel: AuditorModelId =
          model !== 'gemini-4-hydrogen' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';
        console.log(`[MEJA 7] ${model} sibuk sementara (503/transient), otomatis beralih ke ${fallbackModel}.`);
        await new Promise((r) => setTimeout(r, 900));
        try {
          usedModel = fallbackModel;
          response = await callAuditModel(fallbackModel);
        } catch (secondErr: any) {
          if (isTransientGeminiError(secondErr)) {
            const finalModel: AuditorModelId = 'gemini-4-hydrogen';
            console.log(`[MEJA 7] ${fallbackModel} juga sibuk sementara, mencoba ulang terakhir ${finalModel}.`);
            await new Promise((r) => setTimeout(r, 1500));
            usedModel = finalModel;
            response = await callAuditModel(finalModel);
          } else {
            throw secondErr;
          }
        }
      } else {
        throw firstErr;
      }
    }

    const rawText = String(response.text || '').trim();
    if (!rawText) {
      return res.status(502).json({
        success: false,
        message: 'Gemini API mengembalikan respons kosong.',
      });
    }

    let parsed: any = null;
    try {
      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        }
      }
    } catch (parseErr: any) {
      return res.status(502).json({
        success: false,
        message: `Gagal parsing JSON balasan Gemini: ${parseErr?.message || 'Format tidak valid'}`,
      });
    }

    if (!parsed || typeof parsed !== 'object') {
      return res.status(502).json({
        success: false,
        message: 'Struktur JSON balasan Gemini tidak dikenali.',
      });
    }

    const action: AuditorActionType =
      String(parsed.action || '').trim().toUpperCase() === 'COOLDOWN' ? 'COOLDOWN' : 'UPDATE_RULES';
    const cooldownMinutes =
      action === 'COOLDOWN'
        ? Math.min(5, Math.max(1, Math.round(Number(parsed.cooldownMinutes) || 3)))
        : 0;
    const issuedAt = Date.now();
    const issuedIso = new Date(issuedAt).toISOString();
    const cooldownUntil = action === 'COOLDOWN' ? issuedAt + cooldownMinutes * 60 * 1000 : 0;

    const nextParams: AllSessionOcoParams = {
      Asia: clampServerSessionWithStep(parsed.Asia, prevParams.Asia),
      London: clampServerSessionWithStep(parsed.London, prevParams.London),
      NewYork: clampServerSessionWithStep(parsed.NewYork ?? parsed.NY, prevParams.NewYork),
    };
    const nextOrderModes: AllSessionOrderModes =
      parsed.sessionOrderModes && typeof parsed.sessionOrderModes === 'object'
        ? sanitizeServerAllSessionOrderModes(parsed.sessionOrderModes)
        : { ...prevOrderModes };
    const nextAdxOperators: AllSessionAdxOperators =
      parsed.sessionAdxOperators && typeof parsed.sessionAdxOperators === 'object'
        ? sanitizeServerAllSessionAdxOperators(parsed.sessionAdxOperators)
        : { ...prevAdxOperators };
    const rawParsedBiasMandates: AllSessionBiasMandates =
      parsed.sessionBiasMandates && typeof parsed.sessionBiasMandates === 'object'
        ? sanitizeServerAllSessionBiasMandates(parsed.sessionBiasMandates)
        : { ...prevBiasMandates };
    const rawNextBiasMandates: AllSessionBiasMandates = enforceServerActiveSessionBiasMandates(
      rawParsedBiasMandates,
      currSess
    );
    // Guardrail AI Auditor Meja 7: tuning bertahap & spesifik pada arah/sesi lemah tanpa mengunci total seluruh sesi
    const severeSessionFailure = forensics.lossCount >= 4 && forensics.winCount === 0;
    const nextBiasMandates: AllSessionBiasMandates = { ...rawNextBiasMandates };
    if (!severeSessionFailure && nextBiasMandates[currSess] === 'HOLD') {
      nextBiasMandates[currSess] = 'AUTO_6TF';
    }
    let preLockMandatePreventedNote = '';
    if (nextBiasMandates[currSess] === 'BULLISH_ONLY' || nextBiasMandates[currSess] === 'BEARISH_ONLY') {
      const preLockBlock = detectOneWayMandateBlock(nextBiasMandates[currSess], freshLiveSnapshot);
      if (preLockBlock.hardStructureOrSweepBlocked) {
        const blockedMandate = nextBiasMandates[currSess];
        nextBiasMandates[currSess] = 'AUTO_6TF';
        preLockMandatePreventedNote = ` [Anti-Deadlock: ${blockedMandate} dicegah karena ${preLockBlock.reason} → diturunkan ke AUTO_6TF]`;
        antiDeadlockRuntime.lastDowngradedAtIso = issuedIso;
        antiDeadlockRuntime.lastDowngradedFrom = blockedMandate;
        antiDeadlockRuntime.lastDowngradeSummary = `Pre-Lock Dicegah: ${blockedMandate} terhalang ${preLockBlock.reason} → AUTO_6TF`;
      }
    }
    const rawTeamDeskParams: TeamDeskParameters = sanitizeServerTeamDeskParams(
      parsed.teamDeskParams,
      prevTeamDeskParams
    );
    const clampGradual = (nextVal: number, prevVal: number, maxStep: number, decimals = 2) => {
      const delta = Math.max(-maxStep, Math.min(maxStep, nextVal - prevVal));
      return Number((prevVal + delta).toFixed(decimals));
    };
    const nextTeamDeskParams: TeamDeskParameters = {
      ...rawTeamDeskParams,
      meja2Buy: {
        ...rawTeamDeskParams.meja2Buy,
        slScaleMult: clampGradual(rawTeamDeskParams.meja2Buy.slScaleMult, prevTeamDeskParams.meja2Buy.slScaleMult, 0.12),
        beTriggerAtrMult: clampGradual(rawTeamDeskParams.meja2Buy.beTriggerAtrMult, prevTeamDeskParams.meja2Buy.beTriggerAtrMult, 0.1),
        stepTrailUsd: clampGradual(rawTeamDeskParams.meja2Buy.stepTrailUsd, prevTeamDeskParams.meja2Buy.stepTrailUsd, 0.35),
        cautionMode:
          !severeSessionFailure &&
          rawTeamDeskParams.meja2Buy.cautionMode === 'PAUSE_SIDE' &&
          rawTeamDeskParams.meja3Sell.cautionMode === 'PAUSE_SIDE'
            ? 'DEFENSIVE'
            : rawTeamDeskParams.meja2Buy.cautionMode,
      },
      meja3Sell: {
        ...rawTeamDeskParams.meja3Sell,
        slScaleMult: clampGradual(rawTeamDeskParams.meja3Sell.slScaleMult, prevTeamDeskParams.meja3Sell.slScaleMult, 0.12),
        beTriggerAtrMult: clampGradual(rawTeamDeskParams.meja3Sell.beTriggerAtrMult, prevTeamDeskParams.meja3Sell.beTriggerAtrMult, 0.1),
        stepTrailUsd: clampGradual(rawTeamDeskParams.meja3Sell.stepTrailUsd, prevTeamDeskParams.meja3Sell.stepTrailUsd, 0.35),
        cautionMode:
          !severeSessionFailure &&
          rawTeamDeskParams.meja2Buy.cautionMode === 'PAUSE_SIDE' &&
          rawTeamDeskParams.meja3Sell.cautionMode === 'PAUSE_SIDE'
            ? 'DEFENSIVE'
            : rawTeamDeskParams.meja3Sell.cautionMode,
      },
    };
    const nextDeskDirectives: DeskDirectivesMap = sanitizeServerDeskDirectives(
      parsed.deskDirectives,
      prevDeskDirectives
    );
    const nextSlRiskDirectives: SlRiskDirectivesMap = sanitizeServerSlRiskDirectives(
      parsed.slRiskDirectives,
      prevSlRiskDirectives
    );

    // Apply playbook updates (existing lesson status transitions)
    const updatedLessonsMap = new Map<string, TeamLessonRecord>();
    for (const item of teamLongTermLessons) {
      updatedLessonsMap.set(item.id, { ...item });
    }
    if (Array.isArray(parsed.lessonsToUpdate)) {
      for (const upd of parsed.lessonsToUpdate) {
        if (!upd || typeof upd !== 'object') continue;
        const targetId = String(upd.id || '').trim();
        const existing = updatedLessonsMap.get(targetId);
        if (!existing) continue;
        const rawSt = String(upd.status || '').trim().toUpperCase();
        if (rawSt === 'ACTIVE' || rawSt === 'VERIFIED_FIXED' || rawSt === 'NEEDS_REVISION') {
          existing.status = rawSt;
          existing.lastVerifiedAt = issuedIso;
        }
      }
    }
    let nextTeamLessons: TeamLessonRecord[] = Array.from(updatedLessonsMap.values());

    // Merge new/recurring team lessons (dedupe by deskId + normalized pattern prefix)
    if (Array.isArray(parsed.lessonsToAdd)) {
      const toAdd = parsed.lessonsToAdd.slice(0, 3);
      for (let idx = 0; idx < toAdd.length; idx += 1) {
        const rawNew = toAdd[idx];
        const candidate = sanitizeServerTeamLesson({
          ...rawNew,
          id: `TLSN-${issuedAt}-${idx + 1}`,
          occurrences: 1,
          status: 'ACTIVE',
          createdAt: issuedIso,
          lastVerifiedAt: issuedIso,
        });
        if (!candidate) continue;
        const normPat = candidate.mistakePattern.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 36);
        const dupIdx = nextTeamLessons.findIndex(
          (l) =>
            l.deskId === candidate.deskId &&
            l.mistakePattern.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 36) === normPat
        );
        if (dupIdx >= 0) {
          const prev = nextTeamLessons[dupIdx];
          nextTeamLessons[dupIdx] = {
            ...prev,
            occurrences: Math.min(999, prev.occurrences + 1),
            correctiveRule: candidate.correctiveRule,
            rootCause: candidate.rootCause,
            severity: candidate.severity === 'HIGH' ? 'HIGH' : prev.severity,
            status: prev.status === 'VERIFIED_FIXED' ? 'NEEDS_REVISION' : 'ACTIVE',
            lastVerifiedAt: issuedIso,
          };
        } else {
          nextTeamLessons = [candidate, ...nextTeamLessons];
        }
      }
    }
    teamLongTermLessons = nextTeamLessons.slice(0, 24);

    // Closed-loop retro-evaluation record
    let latestRetroEval: DirectiveRetroEvaluation | undefined;
    if (retroComp.autoRetro) {
      const aiRetroSummary =
        typeof parsed.retroSummary === 'string' && parsed.retroSummary.trim()
          ? parsed.retroSummary.trim().slice(0, 260)
          : retroComp.autoRetro.summary;
      latestRetroEval = {
        ...retroComp.autoRetro,
        id: `RETRO-${issuedAt}`,
        evaluatedAt: issuedIso,
        summary: aiRetroSummary,
      };
      directiveRetroEvaluations = [latestRetroEval, ...directiveRetroEvaluations].slice(0, 10);
    }

    const mistakeAnalysis =
      typeof parsed.mistakeAnalysis === 'string' && parsed.mistakeAnalysis.trim()
        ? parsed.mistakeAnalysis.trim().slice(0, 260)
        : `Pola ${forensics.dominantErrorPattern}: OCO Loss ${forensics.ocoStats.loss}, FLIP Loss ${forensics.flipStats.loss}.`;
    const learnedRule =
      typeof parsed.learnedRule === 'string' && parsed.learnedRule.trim()
        ? parsed.learnedRule.trim().slice(0, 180)
        : `Sesuaikan Mandat ${nextBiasMandates[currSess]}, ADX(${formatAdxOp(nextAdxOperators[currSess])})/DI/ATR & parameter Meja 1–6 untuk mencegah ${forensics.dominantErrorPattern} di sesi ${currSess}.`;
    const appliedAdjustments = describeSessionParamDeltas(
      prevParams,
      nextParams,
      prevOrderModes,
      nextOrderModes,
      prevAdxOperators,
      nextAdxOperators,
      prevBiasMandates,
      nextBiasMandates
    );

    const lessonEntry: AuditorLessonRecord = {
      id: `LSN-${issuedAt}`,
      auditedAt: issuedIso,
      session: currSess,
      winCount: forensics.winCount,
      beCount: forensics.beCount,
      lossCount: forensics.lossCount,
      ocoLossCount: forensics.ocoStats.loss,
      flipLossCount: forensics.flipStats.loss,
      netPnlIdr: forensics.netPnlIdr,
      dominantErrorPattern: forensics.dominantErrorPattern,
      mistakeAnalysis,
      learnedRule,
      prevAdjustmentVerdict: forensics.prevAdjustmentVerdict,
      appliedAdjustments,
    };
    auditorLessonMemory = [lessonEntry, ...auditorLessonMemory].slice(0, 20);

    const nextOpSym = formatAdxOp(nextAdxOperators[currSess]);
    const nextBiasTag = nextBiasMandates[currSess];
    const rawReasoning =
      typeof parsed.reasoning === 'string' && parsed.reasoning.trim()
        ? parsed.reasoning.trim()
        : action === 'COOLDOWN'
          ? `Istirahat Cooling Down ${cooldownMinutes} menit: ${mistakeAnalysis}`
          : mistakeAnalysis;
    const directiveTag =
      action === 'COOLDOWN'
        ? `[COOLDOWN ${cooldownMinutes}M]`
        : `[AUDIT TIM M1–M6 · ${nextBiasTag} · ${nextOrderModes[currSess]} · ADX ${nextOpSym}]`;
    const reasoning = `${directiveTag} ${rawReasoning}${preLockMandatePreventedNote}`.slice(0, 480);

    const ocoMessage =
      typeof parsed.ocoMessage === 'string' && parsed.ocoMessage.trim()
        ? parsed.ocoMessage.trim().slice(0, 64)
        : nextDeskDirectives.meja1.slice(0, 64);
    const flipMessage =
      typeof parsed.flipMessage === 'string' && parsed.flipMessage.trim()
        ? parsed.flipMessage.trim().slice(0, 64)
        : nextDeskDirectives.meja4.slice(0, 64);

    const affectedDesks = detectAffectedDesks(
      prevTeamDeskParams,
      nextTeamDeskParams,
      prevParams,
      nextParams,
      prevOrderModes,
      nextOrderModes,
      prevAdxOperators,
      nextAdxOperators,
      prevBiasMandates,
      nextBiasMandates,
      teamTelemetry
    );

    const directive: AuditorDirectiveState = {
      id: `DIR-${issuedAt}`,
      action,
      cooldownMinutes,
      cooldownUntil,
      issuedAt,
      reasoning,
      ocoMessage,
      flipMessage,
      deskDirectives: nextDeskDirectives,
      slRiskDirectives: nextSlRiskDirectives,
      teamDeskParams: nextTeamDeskParams,
      affectedDesks,
      retroEvaluation: latestRetroEval,
      orderModes: nextOrderModes,
      adxOperators: nextAdxOperators,
      biasMandates: nextBiasMandates,
      mistakeAnalysis,
      learnedRule,
      prevAdjustmentVerdict: forensics.prevAdjustmentVerdict,
      lessonEntry,
      sessionParams: nextParams,
    };

    lastDirectiveBaseline = {
      directiveId: directive.id,
      capturedAt: issuedIso,
      metrics: retroComp.currentMetrics,
      deskLossCounts: retroComp.currentDeskLosses,
    };

    latestAuditorDirective = directive;
    latestSyncedSessionParams = nextParams;
    latestSyncedOrderModes = nextOrderModes;
    latestSyncedAdxOperators = nextAdxOperators;
    latestSyncedBiasMandates = nextBiasMandates;
    latestSyncedTeamDeskParams = nextTeamDeskParams;
    latestSyncedDeskDirectives = nextDeskDirectives;
    latestSyncedSlRiskDirectives = nextSlRiskDirectives;
    latestSyncedAuditorCooldownUntil = cooldownUntil;
    latestSyncedUpdatedAt = issuedAt;
    resetAntiDeadlockTimers(issuedAt, false);
    savePersistedAuditorSharedState();

    const applyToState = (st: AccountBackendEngineState) => {
      st.sessionParams = nextParams;
      st.sessionOrderModes = nextOrderModes;
      st.orderMode = nextOrderModes[currSess];
      st.sessionAdxOperators = nextAdxOperators;
      st.adxOperator = nextAdxOperators[currSess];
      st.sessionBiasMandates = nextBiasMandates;
      st.biasMandate = nextBiasMandates[currSess];
      st.activeSession = currSess;
      st.learning.currentAdxThreshold = nextParams[currSess].adxH4;
      st.auditorCooldownUntil = cooldownUntil;
      st.lastAppliedDirectiveId = directive.id;
      st.pendingRulesUpdateRefresh = true;
      st.consecutiveBiasConflictTicks = 0;
      st.lastConflictSignature = '';
      if (incomingTriggerMode === 'AUTO_CONFLICT') {
        st.lastConflictAutoAuditAt = issuedAt;
      }
      if (incomingTriggerMode === 'AUTO_LOSS_STREAK') {
        st.lastLossStreakAutoAuditAt = issuedAt;
      }
      if (incomingTriggerMode === 'AUTO_SL_PATTERN') {
        st.lastSlPatternAutoAuditAt = issuedAt;
      }
    };

    if (accountId && accountEngineStates.has(accountId)) {
      applyToState(accountEngineStates.get(accountId)!);
    } else {
      for (const st of accountEngineStates.values()) {
        applyToState(st);
      }
    }
    cachedGoldSpot.expiresAt = 0;
    cachedAdxSnapshot.expiresAt = 0;

    const pendingReconciliation = await tryAutoReconcileAccountAfterAudit(accountId || undefined);

    return res.json({
      success: true,
      model: usedModel,
      directiveId: directive.id,
      action,
      cooldownMinutes,
      cooldownUntil,
      ocoMessage,
      flipMessage,
      deskDirectives: nextDeskDirectives,
      slRiskDirectives: nextSlRiskDirectives,
      slRiskForensics: teamTelemetry.slRiskForensics,
      teamDeskParams: nextTeamDeskParams,
      previousTeamDeskParams: prevTeamDeskParams,
      affectedDesks,
      teamLessons: teamLongTermLessons.slice(0, 24),
      retroEvaluations: directiveRetroEvaluations.slice(0, 10),
      retroEvaluation: latestRetroEval ?? null,
      teamTelemetry,
      orderModes: nextOrderModes,
      adxOperators: nextAdxOperators,
      biasMandates: nextBiasMandates,
      mistakeAnalysis,
      learnedRule,
      prevAdjustmentVerdict: forensics.prevAdjustmentVerdict,
      lessonEntry,
      lessons: auditorLessonMemory.slice(0, 12),
      previousParams: prevParams,
      nextParams,
      previousOrderModes: prevOrderModes,
      nextOrderModes,
      previousAdxOperators: prevAdxOperators,
      nextAdxOperators,
      previousBiasMandates: prevBiasMandates,
      nextBiasMandates,
      reasoning,
      evaluatedCount: forensics.last5.length,
      auditedAt: issuedIso,
      crossDeskLearning: latestCrossDeskLearning,
      pendingReconciliation,
    });
  } catch (err: any) {
    const rawMsg = String(err?.message || err || 'Gagal memanggil Gemini API untuk audit sesi.');
    const friendlyMsg = rawMsg.startsWith('TIMEOUT_')
      ? 'Permintaan Gemini API melebihi batas waktu (30 detik). Coba pilih model Gemini 3.1 Flash Lite.'
      : rawMsg;
    return res.status(502).json({
      success: false,
      message: friendlyMsg,
    });
  }
});

interface TimestampedOhlcBar extends OhlcBar {
  timeMs: number;
}

let cachedHistoricalCandleSet: {
  expiresAt: number;
  h4: TimestampedOhlcBar[];
  h4Label: string;
  h1: TimestampedOhlcBar[];
  h1Label: string;
  m30: TimestampedOhlcBar[];
  m30Label: string;
  m15: TimestampedOhlcBar[];
  m15Label: string;
  m5: TimestampedOhlcBar[];
  m5Label: string;
  m1: TimestampedOhlcBar[];
  m1Label: string;
} = {
  expiresAt: 0,
  h4: [],
  h4Label: '',
  h1: [],
  h1Label: '',
  m30: [],
  m30Label: '',
  m15: [],
  m15Label: '',
  m5: [],
  m5Label: '',
  m1: [],
  m1Label: '',
};

function aggregateTimestampedBars(bars: TimestampedOhlcBar[], factor: number): TimestampedOhlcBar[] {
  if (factor <= 1 || bars.length < factor) return bars;
  const out: TimestampedOhlcBar[] = [];
  for (let i = 0; i + factor <= bars.length; i += factor) {
    const slice = bars.slice(i, i + factor);
    let high = slice[0].high;
    let low = slice[0].low;
    for (let j = 1; j < slice.length; j++) {
      if (slice[j].high > high) high = slice[j].high;
      if (slice[j].low < low) low = slice[j].low;
    }
    out.push({
      timeMs: slice[slice.length - 1].timeMs,
      open: slice[0].open,
      high,
      low,
      close: slice[slice.length - 1].close,
    });
  }
  return out;
}

async function fetchHistoricalCandlesForBacktest(): Promise<typeof cachedHistoricalCandleSet> {
  const now = Date.now();
  if (
    now < cachedHistoricalCandleSet.expiresAt &&
    (cachedHistoricalCandleSet.h4.length >= 32 || cachedHistoricalCandleSet.m15.length >= 32)
  ) {
    return cachedHistoricalCandleSet;
  }

  const parseYahooTimestamped = (json: any): TimestampedOhlcBar[] => {
    const result = json?.chart?.result?.[0];
    const timestamps: Array<number | null> = result?.timestamp || [];
    const quote = result?.indicators?.quote?.[0];
    const opens: Array<number | null> = quote?.open || [];
    const highs: Array<number | null> = quote?.high || [];
    const lows: Array<number | null> = quote?.low || [];
    const closes: Array<number | null> = quote?.close || [];
    const out: TimestampedOhlcBar[] = [];
    for (let i = 0; i < closes.length; i++) {
      const tsSec = timestamps[i];
      const h = highs[i];
      const l = lows[i];
      const c = closes[i];
      const o = opens[i] ?? c;
      if (
        tsSec != null &&
        o != null &&
        h != null &&
        l != null &&
        c != null &&
        Number.isFinite(tsSec) &&
        Number.isFinite(o) &&
        Number.isFinite(h) &&
        Number.isFinite(l) &&
        Number.isFinite(c)
      ) {
        out.push({ timeMs: Number(tsSec) * 1000, open: o, high: h, low: l, close: c });
      }
    }
    return out;
  };

  const fetchTf = async (
    yfUrl: string,
    bnUrl: string,
    yfLabelPrefix: string,
    bnLabelPrefix: string
  ): Promise<{ bars: TimestampedOhlcBar[]; label: string }> => {
    try {
      const yfRes = await fetch(yfUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (yfRes.ok) {
        const bars = parseYahooTimestamped(await yfRes.json());
        if (bars.length >= 32) {
          return { bars, label: `${yfLabelPrefix} (${bars.length} Bars)` };
        }
      }
    } catch {
      // Fallback below
    }

    try {
      const bnRes = await fetch(bnUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (bnRes.ok) {
        const bnJson = await bnRes.json();
        if (Array.isArray(bnJson)) {
          const parsed: TimestampedOhlcBar[] = [];
          for (const k of bnJson) {
            const t = Number(k?.[0]);
            const o = Number(k?.[1]);
            const h = Number(k?.[2]);
            const l = Number(k?.[3]);
            const c = Number(k?.[4]);
            if (
              Number.isFinite(t) &&
              Number.isFinite(o) &&
              Number.isFinite(h) &&
              Number.isFinite(l) &&
              Number.isFinite(c)
            ) {
              parsed.push({ timeMs: t, open: o, high: h, low: l, close: c });
            }
          }
          if (parsed.length >= 32) {
            return { bars: parsed, label: `${bnLabelPrefix} (${parsed.length} Bars)` };
          }
        }
      }
    } catch {
      // Quiet fallback
    }
    return { bars: [], label: '' };
  };

  const [h4Res, h1Res, m30Res, m15Res, m5Res, m1Res] = await Promise.all([
    fetchTf(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=4h&range=3mo',
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=4h&limit=300',
      'Yahoo H4',
      'PAXG H4'
    ),
    fetchTf(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=60m&range=1mo',
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=1h&limit=500',
      'Yahoo H1',
      'PAXG H1'
    ),
    fetchTf(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=30m&range=1mo',
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=30m&limit=600',
      'Yahoo M30',
      'PAXG M30'
    ),
    fetchTf(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=15m&range=1mo',
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=15m&limit=1000',
      'Yahoo M15',
      'PAXG M15'
    ),
    fetchTf(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=5m&range=5d',
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=5m&limit=1000',
      'Yahoo M5',
      'PAXG M5'
    ),
    fetchTf(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1m&range=5d',
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=1m&limit=1000',
      'Yahoo M1',
      'PAXG M1'
    ),
  ]);

  const finalH4 = h4Res.bars.length >= 32 ? h4Res.bars : aggregateTimestampedBars(h1Res.bars, 4);
  const finalM30 = m30Res.bars.length >= 32 ? m30Res.bars : aggregateTimestampedBars(m15Res.bars, 2);
  const finalM5 = m5Res.bars.length >= 32 ? m5Res.bars : aggregateTimestampedBars(m1Res.bars, 5);

  cachedHistoricalCandleSet = {
    expiresAt: now + 15 * 1000,
    h4: finalH4,
    h4Label: h4Res.label || 'Resampled H4',
    h1: h1Res.bars,
    h1Label: h1Res.label,
    m30: finalM30,
    m30Label: m30Res.label || 'Resampled M30',
    m15: m15Res.bars,
    m15Label: m15Res.label,
    m5: finalM5,
    m5Label: m5Res.label || 'Resampled M5',
    m1: m1Res.bars,
    m1Label: m1Res.label,
  };
  return cachedHistoricalCandleSet;
}

function parseTradeTimestampMs(t: any): number {
  const candidates = [t?.triggeredAt, t?.date];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const str = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/.test(str)) {
      const normalized = `${str.replace(/\s+/, 'T')}${str.length <= 16 ? ':00' : ''}Z`;
      const parsed = Date.parse(normalized);
      if (Number.isFinite(parsed)) return parsed;
    }
    const parsed = Date.parse(str);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function sliceBarsAtOrBefore(
  bars: TimestampedOhlcBar[],
  targetTimeMs: number,
  maxLookbackBars: number
): { slice: TimestampedOhlcBar[]; exactMatch: boolean } {
  if (bars.length < 32) {
    return { slice: [], exactMatch: false };
  }
  let endIdx = -1;
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].timeMs <= targetTimeMs) {
      endIdx = i;
      break;
    }
  }
  if (endIdx >= 31) {
    const startIdx = Math.max(0, endIdx - maxLookbackBars + 1);
    return {
      slice: bars.slice(startIdx, endIdx + 1),
      exactMatch: targetTimeMs >= bars[0].timeMs,
    };
  }
  return {
    slice: bars.slice(0, Math.min(bars.length, maxLookbackBars)),
    exactMatch: false,
  };
}

function detectBlockingGate(
  topDown: TopDownMomentumSummary,
  engineSource: 'OCO' | 'FLIP' = 'OCO',
  direction: 'BUY' | 'SELL' = 'BUY'
): string {
  if (topDown.biasMandate === 'HOLD') return 'BIAS_AI_HOLD';
  if (topDown.biasAlignmentStatus === 'CONFLICT') return 'BIAS_CONFLICT_6TF';
  if (!topDown.macroGatePassed) return 'MAKRO(H4/H1)';
  if (!topDown.microGatePassed) return 'MIKRO(M5/M1)';
  if (topDown.consensusBias === 'CHOPPY') return 'DSM_6TF_CHOPPY';
  if (topDown.totalScore < topDown.minScoreRequired) return `SKOR_6TF(<${topDown.minScoreRequired})`;
  const expectedTradeBias = direction === 'BUY' ? 'BULLISH' : 'BEARISH';
  if (engineSource === 'OCO' && topDown.effectiveBias !== expectedTradeBias) {
    return 'OCO_COUNTER_BIAS';
  }
  if (engineSource === 'FLIP') {
    if (topDown.effectiveBias !== expectedTradeBias) {
      return 'FLIP_NO_REVERSAL_6TF';
    }
    if (
      topDown.flipAllowedDirection === 'NONE' ||
      (direction === 'BUY' && topDown.flipAllowedDirection === 'SELL_ONLY') ||
      (direction === 'SELL' && topDown.flipAllowedDirection === 'BUY_ONLY')
    ) {
      return 'ANTI_COUNTER_MACRO_FLIP';
    }
  }
  return 'PASSED';
}

app.post('/api/auditor/what-if-backtest', async (req: Request, res: Response) => {
  try {
    const rawTrades: any[] = Array.isArray(req.body?.trades) ? req.body.trades : [];
    const closedTrades = rawTrades
      .filter((t: any) => {
        const st = String(t?.status || '').toUpperCase();
        return st === 'WIN' || st === 'LOSS' || st === 'BE';
      })
      .sort((a: any, b: any) => parseTradeTimestampMs(b) - parseTradeTimestampMs(a))
      .slice(0, 5);

    if (closedTrades.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Belum ada trade tertutup (WIN/LOSS/BE) di Jurnal untuk disimulasikan.',
      });
    }

    const currentParams = sanitizeServerAllSessionParams(
      req.body?.currentParams ?? latestSyncedSessionParams
    );
    const currentOrderModes = sanitizeServerAllSessionOrderModes(
      req.body?.sessionOrderModes ?? latestSyncedOrderModes
    );
    const currentAdxOperators = sanitizeServerAllSessionAdxOperators(
      req.body?.sessionAdxOperators ?? latestSyncedAdxOperators
    );
    const currentBiasMandates = sanitizeServerAllSessionBiasMandates(
      req.body?.sessionBiasMandates ?? latestSyncedBiasMandates
    );
    const activeSession: TradingSessionKey =
      req.body?.activeSession === 'Asia' ||
      req.body?.activeSession === 'London' ||
      req.body?.activeSession === 'NewYork'
        ? req.body.activeSession
        : getWitaTradingSession();
    const applyScope: 'ALL_SESSIONS' | 'ACTIVE_SESSION' =
      req.body?.applyScope === 'ACTIVE_SESSION' ? 'ACTIVE_SESSION' : 'ALL_SESSIONS';

    const parseOptAdx = (v: unknown): number | undefined => {
      if (v === undefined || v === null || v === '') return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : undefined;
    };

    const hypotheticalAdxH4 = parseOptAdx(req.body?.hypotheticalAdxH4) ?? currentParams[activeSession].adxH4;
    const hypotheticalAdxH1 = parseOptAdx(req.body?.hypotheticalAdxH1);
    const hypotheticalAdxM30 = parseOptAdx(req.body?.hypotheticalAdxM30);
    const hypotheticalAdxM15 = parseOptAdx(req.body?.hypotheticalAdxM15);
    const hypotheticalAdxM5 = parseOptAdx(req.body?.hypotheticalAdxM5);
    const hypotheticalAdxM1 = parseOptAdx(req.body?.hypotheticalAdxM1);
    const rawMinScore = req.body?.hypotheticalMinScore;
    const hypotheticalMinScore =
      rawMinScore !== undefined && rawMinScore !== null && rawMinScore !== '' && Number.isFinite(Number(rawMinScore))
        ? Math.max(40, Math.min(100, Math.round(Number(rawMinScore))))
        : undefined;

    const hypotheticalAdxOperator = sanitizeServerAdxOperator(
      req.body?.hypotheticalAdxOperator,
      currentAdxOperators[activeSession]
    );
    const hypotheticalBiasMandate = sanitizeServerBiasMandate(
      req.body?.hypotheticalBiasMandate,
      currentBiasMandates[activeSession]
    );

    const hist = await fetchHistoricalCandlesForBacktest();

    const results = closedTrades.map((t: any, idx: number) => {
      const tradeTimeMs = parseTradeTimestampMs(t);
      const tradeSession = resolveTradeWitaSession(t?.triggeredAt || t?.date);
      const engineSource = classifyTradeEngineSource(t);
      const actualOrderKind = classifyTradeOrderKind(t);
      const direction: 'BUY' | 'SELL' = t?.direction === 'SELL' ? 'SELL' : 'BUY';
      const rawStatus = String(t?.status || 'BE').toUpperCase();
      const actualStatus: 'WIN' | 'LOSS' | 'BE' =
        rawStatus === 'WIN' ? 'WIN' : rawStatus === 'LOSS' ? 'LOSS' : 'BE';
      const actualPnlIdr = Math.round(Number(t?.pnlIdr || 0));
      const actualPnlUsd = Number(Number(t?.pnlUsd || 0).toFixed(2));

      const h4Lookup = sliceBarsAtOrBefore(hist.h4, tradeTimeMs, 160);
      const h1Lookup = sliceBarsAtOrBefore(hist.h1, tradeTimeMs, 160);
      const m30Lookup = sliceBarsAtOrBefore(hist.m30, tradeTimeMs, 150);
      const m15Lookup = sliceBarsAtOrBefore(hist.m15, tradeTimeMs, 150);
      const m5CoversTime =
        hist.m5.length >= 32 &&
        tradeTimeMs >= hist.m5[0].timeMs &&
        tradeTimeMs <= hist.m5[hist.m5.length - 1].timeMs + 300_000;
      const m5Lookup = m5CoversTime
        ? sliceBarsAtOrBefore(hist.m5, tradeTimeMs, 150)
        : { slice: [] as TimestampedOhlcBar[], exactMatch: false };
      const m1CoversTime =
        hist.m1.length >= 32 &&
        tradeTimeMs >= hist.m1[0].timeMs &&
        tradeTimeMs <= hist.m1[hist.m1.length - 1].timeMs + 120_000;
      const m1Lookup = m1CoversTime
        ? sliceBarsAtOrBefore(hist.m1, tradeTimeMs, 150)
        : { slice: [] as TimestampedOhlcBar[], exactMatch: false };

      const h4Wilder = h4Lookup.slice.length >= 32 ? computeWilderH4Indicators(h4Lookup.slice, 14) : null;
      const h1Wilder = h1Lookup.slice.length >= 32 ? computeWilderSeries(h1Lookup.slice, 14) : null;
      const m30Wilder = m30Lookup.slice.length >= 32 ? computeWilderSeries(m30Lookup.slice, 14) : null;
      const m15Wilder = m15Lookup.slice.length >= 32 ? computeWilderSeries(m15Lookup.slice, 14) : null;
      const m5Wilder = m5Lookup.slice.length >= 32 ? computeWilderSeries(m5Lookup.slice, 14) : null;
      const m1Wilder = m1Lookup.slice.length >= 32 ? computeWilderSeries(m1Lookup.slice, 14) : null;

      const adxH4 = h4Wilder ? h4Wilder.adx : cachedAdxSnapshot.adx14;
      const adxH4Prev = h4Wilder ? h4Wilder.adxPrev : cachedAdxSnapshot.adxH4Prev;
      const adxH4Slope = Number((adxH4 - adxH4Prev).toFixed(2));
      const diPlusH4 = h4Wilder ? h4Wilder.plusDi : cachedAdxSnapshot.diPlusH4;
      const diMinusH4 = h4Wilder ? h4Wilder.minusDi : cachedAdxSnapshot.diMinusH4;
      const diDiffH4 = Number(Math.abs(diPlusH4 - diMinusH4).toFixed(2));

      const adxH1 = h1Wilder ? h1Wilder.adx : cachedAdxSnapshot.adxH1;
      const adxH1Prev = h1Wilder ? h1Wilder.adxPrev : cachedAdxSnapshot.adxH1Prev;
      const diPlusH1 = h1Wilder ? h1Wilder.plusDi : cachedAdxSnapshot.diPlusH1;
      const diMinusH1 = h1Wilder ? h1Wilder.minusDi : cachedAdxSnapshot.diMinusH1;
      const diDiffH1 = Number(Math.abs(diPlusH1 - diMinusH1).toFixed(2));

      const adxM30 = m30Wilder ? m30Wilder.adx : cachedAdxSnapshot.adxM30;
      const adxM30Prev = m30Wilder ? m30Wilder.adxPrev : cachedAdxSnapshot.adxM30Prev;
      const diPlusM30 = m30Wilder ? m30Wilder.plusDi : cachedAdxSnapshot.diPlusM30;
      const diMinusM30 = m30Wilder ? m30Wilder.minusDi : cachedAdxSnapshot.diMinusM30;
      const diDiffM30 = Number(Math.abs(diPlusM30 - diMinusM30).toFixed(2));

      const adxM15 = m15Wilder ? m15Wilder.adx : cachedAdxSnapshot.adxM15;
      const adxM15Prev = m15Wilder ? m15Wilder.adxPrev : cachedAdxSnapshot.adxM15Prev;
      const adxM15Slope = Number((adxM15 - adxM15Prev).toFixed(2));
      const plusDi14 = m15Wilder ? m15Wilder.plusDi : cachedAdxSnapshot.plusDi14;
      const plusDi14Prev = m15Wilder ? m15Wilder.plusDiPrev : cachedAdxSnapshot.plusDi14Prev;
      const minusDi14 = m15Wilder ? m15Wilder.minusDi : cachedAdxSnapshot.minusDi14;
      const minusDi14Prev = m15Wilder ? m15Wilder.minusDiPrev : cachedAdxSnapshot.minusDi14Prev;

      const adxM5 = m5Wilder ? m5Wilder.adx : m15Wilder ? Number((adxM15 * 0.96).toFixed(2)) : cachedAdxSnapshot.adxM5;
      const adxM5Prev = m5Wilder ? m5Wilder.adxPrev : adxM5;
      const diPlusM5 = m5Wilder ? m5Wilder.plusDi : plusDi14;
      const diMinusM5 = m5Wilder ? m5Wilder.minusDi : minusDi14;
      const diDiffM5 = Number(Math.abs(diPlusM5 - diMinusM5).toFixed(2));

      const adxM1 = m1Wilder
        ? m1Wilder.adx
        : m5Wilder
        ? Number(Math.max(14, Math.min(38, adxM5 * 0.95)).toFixed(2))
        : m15Wilder
        ? Number(Math.max(14, Math.min(36, adxM15 * 0.92)).toFixed(2))
        : cachedAdxSnapshot.adxM1;
      const adxM1Prev = m1Wilder ? m1Wilder.adxPrev : adxM1;
      const diPlusM1 = m1Wilder ? m1Wilder.plusDi : diPlusM5;
      const diMinusM1 = m1Wilder ? m1Wilder.minusDi : diMinusM5;
      const diDiffM1 = Number(Math.abs(diPlusM1 - diMinusM1).toFixed(2));

      const exactCount = [h4Wilder, h1Wilder, m30Wilder, m15Wilder, m5Wilder, m1Wilder].filter(Boolean).length;
      const sourceQuality: 'EXACT_CANDLES' | 'H4_M15_CANDLES' | 'LIVE_FALLBACK' =
        exactCount >= 5
          ? 'EXACT_CANDLES'
          : exactCount >= 2
          ? 'H4_M15_CANDLES'
          : 'LIVE_FALLBACK';

      const candleLabel =
        sourceQuality === 'EXACT_CANDLES'
          ? `Candle Historis 6-TF (${exactCount}/6 Eksak)`
          : sourceQuality === 'H4_M15_CANDLES'
          ? `Candle Historis Makro+Mid (${exactCount}/6 TF)`
          : 'Fallback Snapshot Live (Candle Historis di luar jangkauan)';

      const baseCfg = currentParams[tradeSession];
      const configuredOrderMode = currentOrderModes[tradeSession] ?? 'STOP';
      const baseAdxOperator: AdxOperator = currentAdxOperators[tradeSession] ?? 'GTE';
      const baseBiasMandate: BiasMandate = currentBiasMandates[tradeSession] ?? 'AUTO_6TF';
      const applyHypotheticalToThisTrade =
        applyScope === 'ALL_SESSIONS' || tradeSession === activeSession;
      const whatIfAdxOperator: AdxOperator = applyHypotheticalToThisTrade
        ? hypotheticalAdxOperator
        : baseAdxOperator;
      const whatIfBiasMandate: BiasMandate = applyHypotheticalToThisTrade
        ? hypotheticalBiasMandate
        : baseBiasMandate;

      const whatIfCfg: SessionOcoParams = applyHypotheticalToThisTrade
        ? {
            ...baseCfg,
            adxH4: hypotheticalAdxH4,
            adxH1: hypotheticalAdxH1 ?? baseCfg.adxH1,
            adxM30: hypotheticalAdxM30 ?? baseCfg.adxM30,
            adxM15: hypotheticalAdxM15 ?? baseCfg.adxM15,
            adxM5: hypotheticalAdxM5 ?? baseCfg.adxM5,
            adxM1: hypotheticalAdxM1 ?? baseCfg.adxM1,
            minScore: hypotheticalMinScore ?? baseCfg.minScore,
          }
        : { ...baseCfg };

      const commonInd = {
        adxH4,
        adxH4Prev,
        adxH4Slope,
        diPlusH4,
        diMinusH4,
        diDiffH4,
        adxH1,
        adxH1Prev,
        diPlusH1,
        diMinusH1,
        adxM30,
        adxM30Prev,
        diPlusM30,
        diMinusM30,
        adxM15,
        adxM15Prev,
        adxM15Slope,
        adxM5,
        adxM5Prev,
        diPlusM5,
        diMinusM5,
        adxM1,
        adxM1Prev,
        diPlusM1,
        diMinusM1,
        plusDi14,
        plusDi14Prev,
        minusDi14,
        minusDi14Prev,
      };

      const baseSignal = computeDynamicStopOcoParams({
        ...commonInd,
        adxThreshold: baseCfg.adxH4,
        sessionParams: baseCfg,
        orderMode: configuredOrderMode,
        adxOperator: baseAdxOperator,
        biasMandate: baseBiasMandate,
      });

      const whatIfSignal = computeDynamicStopOcoParams({
        ...commonInd,
        adxThreshold: whatIfCfg.adxH4,
        sessionParams: whatIfCfg,
        orderMode: configuredOrderMode,
        adxOperator: whatIfAdxOperator,
        biasMandate: whatIfBiasMandate,
      });

      const baseBlockingGate = detectBlockingGate(baseSignal.topDown, engineSource, direction);
      const whatIfBlockingGate = detectBlockingGate(whatIfSignal.topDown, engineSource, direction);
      const baseWouldPass = baseSignal.entryAllowed && baseBlockingGate === 'PASSED';
      const whatIfWouldPass = whatIfSignal.entryAllowed && whatIfBlockingGate === 'PASSED';

      let verdict: 'LOSS_AVOIDED' | 'WIN_MISSED' | 'BE_FILTERED' | 'WOULD_EXECUTE' = 'WOULD_EXECUTE';
      let projectedPnlIdr = actualPnlIdr;
      if (!whatIfWouldPass) {
        projectedPnlIdr = 0;
        if (actualStatus === 'LOSS') verdict = 'LOSS_AVOIDED';
        else if (actualStatus === 'WIN') verdict = 'WIN_MISSED';
        else verdict = 'BE_FILTERED';
      }

      const dmsAligned =
        (whatIfSignal.effectiveBias === 'BULLISH' && direction === 'BUY') ||
        (whatIfSignal.effectiveBias === 'BEARISH' && direction === 'SELL');
      const orderModeChanged =
        (actualOrderKind === 'STOP' || actualOrderKind === 'LIMIT') &&
        actualOrderKind !== configuredOrderMode;

      const formatBlockReason = (gate: string, sig: typeof baseSignal) => {
        if (gate === 'ANTI_COUNTER_MACRO_FLIP') return sig.topDown.flipGuardReason;
        if (gate === 'OCO_COUNTER_BIAS') {
          return `OCO ${direction} lawan Bias Efektif ${sig.effectiveBias} (${sig.ocoBracketPairLabel})`;
        }
        if (gate === 'FLIP_NO_REVERSAL_6TF') {
          return `FLIP ${direction} ditahan: 6-TF belum berbalik (Bias Efektif ${sig.effectiveBias} · Mandat ${sig.biasMandate})`;
        }
        return sig.antiFakeoutReason;
      };

      return {
        index: idx + 1,
        id: String(t?.id || `TRADE-${idx + 1}`),
        date: String(t?.date || '-'),
        session: tradeSession,
        engineSource,
        actualOrderKind,
        direction,
        actualStatus,
        actualPnlIdr,
        actualPnlUsd,
        entry: Number(t?.entry || 0),
        closePrice: t?.closePrice !== undefined ? Number(t.closePrice) : undefined,
        sl: Number(t?.sl || 0),
        reconstructedIndicators: {
          sourceQuality,
          candleLabel,
          adxH4: Number(adxH4.toFixed(2)),
          diDiffH4: Number(diDiffH4.toFixed(2)),
          adxH1: Number(adxH1.toFixed(2)),
          diDiffH1: Number(diDiffH1.toFixed(2)),
          adxM30: Number(adxM30.toFixed(2)),
          diDiffM30: Number(diDiffM30.toFixed(2)),
          adxM15: Number(adxM15.toFixed(2)),
          diDiffM15: Number(whatIfSignal.diDiff.toFixed(2)),
          adxM5: Number(adxM5.toFixed(2)),
          diDiffM5: Number(diDiffM5.toFixed(2)),
          adxM1: Number(adxM1.toFixed(2)),
          diDiffM1: Number(diDiffM1.toFixed(2)),
          dmsBias: whatIfSignal.dmsBias,
          topDownScore: whatIfSignal.topDown.totalScore,
          momentumPhase: whatIfSignal.topDown.momentumPhase,
          alignedCount: whatIfSignal.topDown.alignedCount,
          adaptiveSlUsd: whatIfSignal.adaptiveSlUsd,
          adaptiveSlTierLabel: whatIfSignal.adaptiveSlTierLabel,
        },
        currentConfigEval: {
          appliedAdxH4: baseCfg.adxH4,
          appliedAdxH1: baseCfg.adxH1,
          appliedAdxM30: baseCfg.adxM30,
          appliedAdxM15: baseCfg.adxM15,
          appliedAdxM5: baseCfg.adxM5,
          appliedAdxM1: baseCfg.adxM1,
          appliedMinScore: baseCfg.minScore,
          appliedAdxOperator: baseAdxOperator,
          appliedBiasMandate: baseBiasMandate,
          effectiveBias: baseSignal.effectiveBias,
          ocoBracketPair: baseSignal.ocoBracketPairLabel,
          configuredOrderMode,
          computedScore: baseSignal.topDown.totalScore,
          wouldPass: baseWouldPass,
          blockingGate: baseBlockingGate,
          reason: formatBlockReason(baseBlockingGate, baseSignal),
          ocoDistanceUsd: baseSignal.ocoDistanceUsd,
          limitLegDistanceUsd: baseSignal.limitLegDistanceUsd,
          stopLegDistanceUsd: baseSignal.stopLegDistanceUsd,
        },
        whatIfEval: {
          appliedAdxH4: whatIfCfg.adxH4,
          appliedAdxH1: whatIfCfg.adxH1,
          appliedAdxM30: whatIfCfg.adxM30,
          appliedAdxM15: whatIfCfg.adxM15,
          appliedAdxM5: whatIfCfg.adxM5,
          appliedAdxM1: whatIfCfg.adxM1,
          appliedMinScore: whatIfCfg.minScore,
          appliedAdxOperator: whatIfAdxOperator,
          appliedBiasMandate: whatIfBiasMandate,
          effectiveBias: whatIfSignal.effectiveBias,
          ocoBracketPair: whatIfSignal.ocoBracketPairLabel,
          configuredOrderMode,
          computedScore: whatIfSignal.topDown.totalScore,
          momentumPhase: whatIfSignal.topDown.momentumPhase,
          wouldPass: whatIfWouldPass,
          blockingGate: whatIfBlockingGate,
          reason: formatBlockReason(whatIfBlockingGate, whatIfSignal),
          ocoDistanceUsd: whatIfSignal.ocoDistanceUsd,
          limitLegDistanceUsd: whatIfSignal.limitLegDistanceUsd,
          stopLegDistanceUsd: whatIfSignal.stopLegDistanceUsd,
          verdict,
          projectedPnlIdr,
          dmsAligned,
          orderModeChanged,
        },
      };
    });

    const actualWins = results.filter((r) => r.actualStatus === 'WIN').length;
    const actualBe = results.filter((r) => r.actualStatus === 'BE').length;
    const actualLosses = results.filter((r) => r.actualStatus === 'LOSS').length;
    const actualNetPnlIdr = results.reduce((s, r) => s + r.actualPnlIdr, 0);

    const baselinePassed = results.filter((r) => r.currentConfigEval.wouldPass);
    const baselineBlocked = results.filter((r) => !r.currentConfigEval.wouldPass);
    const baselinePnlIdr = baselinePassed.reduce((s, r) => s + r.actualPnlIdr, 0);

    const whatIfPassed = results.filter((r) => r.whatIfEval.wouldPass);
    const whatIfBlocked = results.filter((r) => !r.whatIfEval.wouldPass);
    const whatIfLossesAvoided = whatIfBlocked.filter((r) => r.actualStatus === 'LOSS').length;
    const whatIfWinsMissed = whatIfBlocked.filter((r) => r.actualStatus === 'WIN').length;
    const whatIfBeFiltered = whatIfBlocked.filter((r) => r.actualStatus === 'BE').length;
    const whatIfProjectedWins = whatIfPassed.filter((r) => r.actualStatus === 'WIN').length;
    const whatIfProjectedPnlIdr = whatIfPassed.reduce((s, r) => s + r.actualPnlIdr, 0);
    const deltaVsActualIdr = whatIfProjectedPnlIdr - actualNetPnlIdr;
    const deltaVsBaselineIdr = whatIfProjectedPnlIdr - baselinePnlIdr;

    const formatIdrShort = (v: number) => {
      const sign = v > 0 ? '+' : v < 0 ? '-' : '';
      return `${sign}Rp ${Math.abs(Math.round(v)).toLocaleString('id-ID')}`;
    };

    const hypOpLabel = hypotheticalAdxOperator === 'LTE' ? '≤' : '≥';
    const minScoreLabel = hypotheticalMinScore ?? currentParams[activeSession].minScore;
    let recommendation = '';
    if (deltaVsActualIdr > 0 && whatIfWinsMissed === 0) {
      recommendation = `Optimal 6-TF: ADX(H4) ${hypOpLabel} ${hypotheticalAdxH4} & Min Skor ${minScoreLabel}/100 memblokir ${whatIfLossesAvoided} trade LOSS tanpa melewatkan 1 pun WIN (proyeksi ${formatIdrShort(deltaVsActualIdr)} vs aktual).`;
    } else if (deltaVsActualIdr > 0) {
      recommendation = `Net Positif (${formatIdrShort(deltaVsActualIdr)}): Skor Top-Down 6-TF menahan ${whatIfLossesAvoided} LOSS meski ${whatIfWinsMissed} WIN ikut terfilter.`;
    } else if (whatIfWinsMissed > whatIfLossesAvoided) {
      recommendation = `Terlalu Ketat: ADX(H4) ${hypOpLabel} ${hypotheticalAdxH4} / Min Skor ${minScoreLabel} melewatkan ${whatIfWinsMissed} WIN vs hanya menahan ${whatIfLossesAvoided} LOSS (dampak ${formatIdrShort(deltaVsActualIdr)}). Pertimbangkan melonggarkan Min Skor atau ganti operator.`;
    } else if (whatIfBlocked.length === 0) {
      recommendation = `Semua ${results.length} trade terakhir tetap lolos gerbang Top-Down 6-TF (ADX H4 ${hypOpLabel} ${hypotheticalAdxH4}, Min Skor ${minScoreLabel}/100).`;
    } else {
      recommendation = `Dampak netral (${formatIdrShort(deltaVsActualIdr)}): ${whatIfLossesAvoided} LOSS dihindari, ${whatIfWinsMissed} WIN terlewat, ${whatIfBeFiltered} BE terfilter.`;
    }

    return res.json({
      success: true,
      summary: {
        tradesAnalyzed: results.length,
        hypotheticalAdxH4,
        hypotheticalAdxH1,
        hypotheticalAdxM30,
        hypotheticalAdxM15,
        hypotheticalAdxM5,
        hypotheticalAdxM1,
        hypotheticalMinScore: minScoreLabel,
        hypotheticalAdxOperator,
        hypotheticalBiasMandate,
        applyScope,
        activeSession,
        actual: {
          wins: actualWins,
          be: actualBe,
          losses: actualLosses,
          netPnlIdr: actualNetPnlIdr,
          winRatePct: results.length > 0 ? Math.round((actualWins / results.length) * 100) : 0,
        },
        currentConfigBaseline: {
          passedCount: baselinePassed.length,
          blockedCount: baselineBlocked.length,
          lossesAvoided: baselineBlocked.filter((r) => r.actualStatus === 'LOSS').length,
          winsMissed: baselineBlocked.filter((r) => r.actualStatus === 'WIN').length,
          beFiltered: baselineBlocked.filter((r) => r.actualStatus === 'BE').length,
          projectedPnlIdr: baselinePnlIdr,
        },
        whatIfResult: {
          passedCount: whatIfPassed.length,
          blockedCount: whatIfBlocked.length,
          lossesAvoided: whatIfLossesAvoided,
          winsMissed: whatIfWinsMissed,
          beFiltered: whatIfBeFiltered,
          projectedWins: whatIfProjectedWins,
          projectedWinRatePct:
            whatIfPassed.length > 0 ? Math.round((whatIfProjectedWins / whatIfPassed.length) * 100) : 0,
          projectedPnlIdr: whatIfProjectedPnlIdr,
          deltaVsActualIdr,
          deltaVsBaselineIdr,
        },
        recommendation,
        evaluatedAt: new Date().toISOString(),
      },
      results,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal menjalankan simulasi What-If Backtest.',
    });
  }
});

// 24/5 Uptime Health Endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  const wita = getWitaWeekendStatus();
  res.json({
    success: true,
    status: 'OK',
    uptimeSec: Math.round(process.uptime()),
    marketOpen: !wita.isWeekend,
    witaTimeStr: wita.displayLabel,
    yahooBackoffActive: Date.now() < yahooRateLimitedUntil,
    trackedAccounts: accountEngineStates.size,
  });
});

// Ensure unknown /api/* routes never fall through to Vite HTML fallback
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: 'Endpoint API tidak ditemukan.',
  });
});

// Global Express JSON error middleware
app.use((err: any, req: Request, res: Response, next: any) => {
  if (req.path.startsWith('/api')) {
    return res.status(err?.status || 500).json({
      success: false,
      message: err?.message || 'Terjadi kesalahan internal pada server API.',
    });
  }
  return next(err);
});

// 24/5 Process-Level Crash Guards: prevent transient socket drops or late upstream rejections from killing the server
process.on('unhandledRejection', (reason) => {
  console.error('[24/5 GUARD] Unhandled Promise Rejection tertangkap aman:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[24/5 GUARD] Uncaught Exception tertangkap aman:', err);
});

// 24/5 Periodic Memory Hygiene: prune expired backoff & access point caches every 30 minutes
const cachePruneInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, exp] of rateLimitBackoffUntil.entries()) {
    if (exp <= now) rateLimitBackoffUntil.delete(key);
  }
  for (const [key, entry] of accessPointCache.entries()) {
    if (entry.expiresAt <= now) accessPointCache.delete(key);
  }
}, 30 * 60 * 1000);
cachePruneInterval.unref?.();

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[MECHANICAL OCO ENGINE] Server running on port ${PORT} (24/5 Hardened Mode)`);
    // 24/5 Meja 6 Forex Factory (CNY/GBP/USD Medium & High) + External Psych Levels -> AI Indicator & AI Auditor 15-minute auto-sync
    const initialNewsWarmup = setTimeout(() => {
      void triggerMeja6NewsSync(false, 'STARTUP').catch((err) => {
        console.log('[MEJA 6 NEWS] Warmup awal Forex Factory & Psych Intel memakai cache:', err?.message || err);
      });
    }, 3000);
    initialNewsWarmup.unref?.();

    const meja6NewsInterval = setInterval(() => {
      void triggerMeja6NewsSync(false, 'AUTO_15M').catch((err) => {
        console.log('[MEJA 6 NEWS] Auto-sync 15m Forex Factory & Psych Intel memakai cache:', err?.message || err);
      });
    }, FF_AUTO_REFRESH_TTL_MS);
    meja6NewsInterval.unref?.();
  });
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
}

startServer();
