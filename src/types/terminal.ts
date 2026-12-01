export interface TradeRecord {
  id: string;
  date: string;
  direction: 'BUY' | 'SELL';
  orderType?: string;
  entry: number;
  sl: number;
  tp: number;
  closePrice?: number;
  slDistanceUsd: number;
  tpDistanceUsd: number;
  rrRatio: number;
  lotSize: number;
  status: 'PENDING' | 'PENDING ORDER' | 'ACTIVE' | 'OPEN' | 'WIN' | 'LOSS' | 'BE';
  pnlIdr: number;
  pnlUsd: number;
  notes: string;
  divisionRef?: string;
  externalOrderId?: string;
  positionId?: string;
  triggeredAt?: string;
}

export type CapitalEntryType = 'BASE_BALANCE' | 'DEPOSIT' | 'WITHDRAW';

export interface CapitalEntry {
  id: string;
  date: string;
  type: CapitalEntryType;
  amountIdr: number;
  notes: string;
}

export interface TerminalLog {
  id: string;
  timestamp: string;
  createdAtMs?: number;
  division: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error' | 'cyber';
}

export type DmsBias = 'BULLISH' | 'BEARISH' | 'CHOPPY';

export type TradingSessionKey = 'Asia' | 'London' | 'NewYork';

export type OcoOrderMode = 'STOP' | 'LIMIT';

export type AllSessionOrderModes = Record<TradingSessionKey, OcoOrderMode>;

export type AdxOperator = 'GTE' | 'LTE';

export type AllSessionAdxOperators = Record<TradingSessionKey, AdxOperator>;

export type BiasMandate = 'AUTO_6TF' | 'BULLISH_ONLY' | 'BEARISH_ONLY' | 'HOLD';

export type AllSessionBiasMandates = Record<TradingSessionKey, BiasMandate>;

export type SessionBiasPredictionSource =
  | 'AI_AUDITOR'
  | 'NEWS_AND_CARRYOVER'
  | 'LIVE_ACTIVE'
  | 'ANTI_DEADLOCK'
  | 'DEFAULT';

export interface SessionBiasPredictionEntry {
  mandate: BiasMandate;
  source: SessionBiasPredictionSource;
  basisSummary: string;
  rationale: string;
  catalystLabel: string | null;
  confidence: number;
  isPreSessionPrediction: boolean;
  updatedAt: string;
}

export type AllSessionBiasPredictions = Record<TradingSessionKey, SessionBiasPredictionEntry>;

export type EffectiveDirectionalBias = 'BULLISH' | 'BEARISH' | 'HOLD';

export type PriorityLeg = 'STOP' | 'LIMIT' | 'BALANCED';

export type AuditorModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export type TopDownTimeframeKey = 'H4' | 'H1' | 'M30' | 'M15' | 'M5' | 'M1';

export type MomentumPhase = 'EXPANSION' | 'PULLBACK' | 'TRANSITION' | 'CHOPPY';

export type FlipAllowedDirection = 'BOTH' | 'BUY_ONLY' | 'SELL_ONLY' | 'NONE';

export interface TimeframeIndicatorSnapshot {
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

export type ActiveMacroMicroBiasAlignment =
  | 'ALIGNED'
  | 'MICRO_ACTIVE_LOW_MACRO'
  | 'COUNTER_SELECTIVE'
  | 'NEUTRAL';

export interface ActiveMacroMicroBiasSnapshot {
  macroBias: DmsBias;
  macroAdxStrong: boolean;
  microBias: DmsBias;
  microMomentumStrong: boolean;
  workingTimeframesAlignedCount: number;
  alignmentMode: ActiveMacroMicroBiasAlignment;
  selectiveScorePenalty: number;
  cleanStructureOrPullbackMet: boolean;
  activeDirection: EffectiveDirectionalBias;
  summary: string;
}

export type AiAuditorTeamApprovalStatus = 'APPROVED' | 'SELECTIVE_APPROVED' | 'HELD';

export interface AiAuditorTeamEntryDecision {
  team: 'OCO' | 'ICT';
  status: AiAuditorTeamApprovalStatus;
  approved: boolean;
  selectiveMode: boolean;
  allowedDirection: 'BUY' | 'SELL' | 'NONE';
  macroMicroMode: ActiveMacroMicroBiasAlignment;
  scoreLabel: string;
  reason: string;
  geminiRuleNote: string;
  isolatedFromOtherTeam: boolean;
  crossTeamNettingBlocked?: boolean;
  opposingTeam?: 'Tim ICT Ring Squad' | 'Tim OCO' | '';
  checkedAt: string;
}

export interface AiAuditorDualTeamApprovalSnapshot {
  oco: AiAuditorTeamEntryDecision;
  ict: AiAuditorTeamEntryDecision;
  vetoAuthority?: 'MEJA_7_AI_INDICATOR';
  aiBrainStatus?: 'ONLINE' | 'DEGRADED' | 'OFFLINE_CIRCUIT_OPEN';
  failClosedActive?: boolean;
  failClosedReason?: string;
  circuitBreakerState?: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  geminiSyncedAt: string | null;
  geminiModelUsed: string | null;
  geminiDirectiveSummary: string;
  updatedAt: string;
}

export interface HtfContextGuardSnapshot {
  monthlyBias: DmsBias;
  monthlyAdx: number;
  weeklyKeyLevels: { support: number[]; resistance: number[] };
  dailyBias: DmsBias;
  dailyStructure: 'BOS_BULL' | 'BOS_BEAR' | 'CHOCH_BULL' | 'CHOCH_BEAR' | 'RANGE';

  // Output keputusan filter (bukan skor entry)
  allowsLongs: boolean;       // true jika MN/W1/D1 tidak melarang BUY
  allowsShorts: boolean;      // true jika MN/W1/D1 tidak melarang SELL
  lotSizeModifier: number;    // 1.0 = normal, 0.75 = warm-up, 0.5 = hati-hati, 0.0 = block total
  minScoreBonus: number;      // Tambahan skor wajib jika lawan tren HTF
  contextLabel: string;       // Label deskriptif untuk dashboard
}

export interface TopDownMomentumSummary {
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
  biasMandate?: BiasMandate;
  effectiveBias?: EffectiveDirectionalBias;
  biasAlignmentStatus?: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  priorityLeg?: PriorityLeg;
  ocoBracketPairLabel?: string;
  sessionBiasFilter?: AiSessionBiasFilterSnapshot;
  macroMicroBias?: ActiveMacroMicroBiasSnapshot;
  earlyIgnitionActive?: boolean;
  earlyIgnitionReason?: string;
  autoAdaptedFromMandate?: BiasMandate | null;
}

export interface EngineFeedData {
  xauusd: number;
  xauusdChange: number;
  bid: number;
  ask: number;
  spread: number;
  priceSource?: string;
  usdIdr: number;
  adx14: number;
  adxH4Slope?: number;
  diDiffH4?: number;
  adxH1?: number;
  adxH1Slope?: number;
  diDiffH1?: number;
  adxM30?: number;
  adxM30Slope?: number;
  diDiffM30?: number;
  adxM15?: number;
  adxM15Slope?: number;
  adxM5?: number;
  adxM5Slope?: number;
  diDiffM5?: number;
  adxM1?: number;
  adxM1Slope?: number;
  diDiffM1?: number;
  adxEffective?: number;
  plusDi14: number;
  minusDi14: number;
  diDiff?: number;
  dmsBias?: DmsBias;
  topDown?: TopDownMomentumSummary;
  ocoDistanceUsd?: number;
  buyStopDistanceUsd?: number;
  sellStopDistanceUsd?: number;
  limitLegDistanceUsd?: number;
  stopLegDistanceUsd?: number;
  priorityLeg?: PriorityLeg;
  effectiveBias?: EffectiveDirectionalBias;
  biasAlignmentStatus?: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  ocoBracketPairLabel?: string;
  adaptiveSlUsd?: number;
  adaptiveSlTierLabel?: string;
  activeOrderMode?: OcoOrderMode;
  sessionOrderModes?: AllSessionOrderModes;
  activeAdxOperator?: AdxOperator;
  sessionAdxOperators?: AllSessionAdxOperators;
  activeBiasMandate?: BiasMandate;
  sessionBiasMandates?: AllSessionBiasMandates;
  sessionBiasPredictions?: AllSessionBiasPredictions;
  entryAllowed?: boolean;
  antiFakeoutReason?: string;
  adxSource: string;
  activeSession?: TradingSessionKey;
  activeSessionParams?: SessionOcoParams;
  precision?: StructuralPrecisionSnapshot;
  marketStructure?: MarketStructureSnapshot;
  pullbackReversal?: PullbackReversalSnapshot;
  liquiditySweep?: LiquiditySweepSnapshot;
  downTopFlip?: DownTopFlipSnapshot;
  htfContextGuard?: HtfContextGuardSnapshot;
  sharpBrief?: AiIndicatorSharpBrief;
  liveExnessCapital?: LiveExnessCapitalSnapshot;
  meetingSession?: MeetingRoomSessionState | null;
  deskCompliance?: DeskCommandComplianceMatrix;
  sessionClock?: GlobalSessionClockSnapshot;
  sessionBiasFilter?: AiSessionBiasFilterSnapshot;
  lotAudit?: AdaptiveLotAuditSnapshot;
  aiAgentBrief?: LiveAiIndicatorAgentBrief;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  recentVolatilityBars?: XauVolatilityBar[];
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  lastFlipVetoEvent?: FlipVetoEvent | null;
  recentFlipVetoes?: FlipVetoEvent[];
  ringSquad?: IctDmsRingSquadSnapshot;
  sessionTargets?: DualSessionTargetSnapshot;
  antiDeadlock?: AuditorAntiDeadlockSnapshot;
  macroMicroBias?: ActiveMacroMicroBiasSnapshot;
  dualTeamEntryApproval?: AiAuditorDualTeamApprovalSnapshot;
  allSessionParams?: AllSessionOcoParams;
  auditorUpdatedAt?: string;
  isWeekendWita?: boolean;
  witaTimeStr?: string;
  updatedAt: string;
}

export type SwingAnchorSource =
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

export type PrecisionGrade = 'OPTIMAL' | 'HIGH' | 'DEFENSIVE';

export type DynamicTrailRegime = 'EXPANSION_WIDE' | 'BALANCED' | 'EXHAUSTION_TIGHT';

export type StructureTimeframeKey = 'H1' | 'M15' | 'M5' | 'M1';

export type SwingPivotLabel = 'HH' | 'HL' | 'LH' | 'LL' | 'EQH' | 'EQL';

export type TrendStructureState =
  | 'BOS_BULL'
  | 'BOS_BEAR'
  | 'CHOCH_BULL'
  | 'CHOCH_BEAR'
  | 'RANGE';

export type SwingSequenceState = 'HH_HL' | 'LH_LL' | 'MIXED';

export type StructureZoneKind = 'RBS' | 'SBR' | 'RBR' | 'DBD' | 'RBD' | 'DBR';

export type StructureZoneStatus = 'FRESH' | 'TESTED' | 'BROKEN';

export type StructureAnchorPriority = 'ZONE_FIRST' | 'SWING_FIRST' | 'CONFLUENCE_ONLY';

export type StructureConfluenceStatus =
  | 'STRONG_CONFLUENCE'
  | 'PARTIAL_CONFLUENCE'
  | 'COUNTER_ZONE_WARNING'
  | 'NEUTRAL';

export interface SwingStructurePivot {
  label: SwingPivotLabel;
  kind: 'HIGH' | 'LOW';
  price: number;
  barsAgo: number;
  adxAtPivot: number;
  diDiffAtPivot: number;
}

export interface TimeframeStructureSnapshot {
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

export interface MarketStructureZone {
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

export interface MarketStructureSnapshot {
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

export interface StructuralPrecisionSnapshot {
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

export type BeTrailAuthorityMode = 'PATIENT_HOLD' | 'BALANCED' | 'PROTECT_FAST';

export type AdaptiveLotAuthorityMode = 'AUTO_COMPOUND' | 'CONSERVATIVE' | 'BOOST_A_PLUS';

export type SetupQualityGrade = 'A+' | 'A' | 'B' | 'DEFENSIVE';

export type SessionBiasFilterMode = 'AI_ADAPTIVE' | 'STRICT_STRUCTURE' | 'MANUAL_PASSTHROUGH';

export type SessionMomentumRegimeKey =
  | 'ASIA_BASE_RETEST'
  | 'LONDON_BREAKOUT_BOS'
  | 'LONDON_NY_OVERLAP_EXPANSION'
  | 'NEWYORK_CONTINUATION_REVERSAL';

export interface AiSessionBiasFilterSnapshot {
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

export type AgentCommandStance = 'EXECUTE' | 'STANDBY' | 'GUARD' | 'HOLD';

export interface LiveAgentTacticalOrder {
  deskId: TeamDeskId;
  stance: AgentCommandStance;
  headline: string;
  directive: string;
  keyMetrics: string;
}

export interface LiveAiIndicatorAgentBrief {
  generatedAt: string;
  overallRegime: string;
  confluenceSummary: string;
  confidenceScore: number;
  agents: Record<TeamDeskId, LiveAgentTacticalOrder>;
}

export interface GlobalSessionClockSnapshot {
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

export interface CompoundingPlanConfig {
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

export interface AdaptiveLotAuditSnapshot {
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

export type PullbackReversalPhase =
  | 'TREND_CONTINUATION'
  | 'PULLBACK_RELOAD'
  | 'EXHAUSTION_WARNING'
  | 'REVERSAL_CONFIRMED';

export type TakeProfitAction =
  | 'HOLD_RUNNER'
  | 'TIGHTEN_TRAIL'
  | 'PARTIAL_50_AND_TIGHTEN'
  | 'REVERSAL_ALERT';

export interface PullbackReversalSnapshot {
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

export type LiquiditySweepType = 'NONE' | 'BULLISH_SSL_SWEEP' | 'BEARISH_BSL_SWEEP';

export interface LiquiditySweepSnapshot {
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

export interface DownTopFlipStep {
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

export type ProactiveFlipScoutVerdict =
  | 'OVERRIDE_REQUEST'
  | 'APPROVED_OVERRIDE_OCO'
  | 'APPROVED_COMMAND_OCO'
  | 'HELD'
  | 'HELD_OPEN_POSITION'
  | 'HELD_SAME_DIRECTION'
  | 'HELD_MEETING_OR_COOLDOWN'
  | 'REJECTED_PAUSE_SIDE'
  | 'REJECTED_DANGEROUS_FLIP'
  | 'STANDBY';

export type VolatilityRegimeKey =
  | 'DEAD_CALM'
  | 'NORMAL_HEALTHY'
  | 'EXPANDING_TREND'
  | 'EXTREME_SPIKE';

export type AtrSynergyPosture =
  | 'SYNERGY_OPTIMAL'
  | 'SYNERGY_ADAPTIVE_WIDE'
  | 'SYNERGY_CAUTION'
  | 'BLOCK_EXTREME_SPIKE'
  | 'BLOCK_DEAD_MARKET';

export type SessionRuleProfileKey = 'Asia' | 'London' | 'NewYork' | 'Overlap';

export interface SessionAtrVolatilityRule {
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

export type Meja5AtrGuardTier = 'NORMAL' | 'WASPADA' | 'BLOKIR';

export interface Meja5AtrSessionRow {
  sessionKey: SessionRuleProfileKey;
  label: string;
  witaWindow: string;
  baseCeilingUsd: number;
  killzoneMultiplier: number;
  calibratedCeilingUsd: number;
  waspadaThresholdUsd: number;
  isActiveNow: boolean;
}

export interface Meja5OcoEntryAdjustment {
  action: 'STANDARD' | 'ADJUST_WIDEN' | 'BLOCK_ENTRY';
  extraOcoMult: number;
  extraSlMult: number;
  flipVetoDelta: number;
  summary: string;
}

export interface Meja5RingSquadAdjustment {
  action: 'STANDARD' | 'TIGHTEN_OTE_SCORE' | 'VETO_ENTRY';
  extraMinConfluenceScore: number;
  requireOteZone: boolean;
  summary: string;
}

export interface Meja5AdaptiveAtrGuardSnapshot {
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

export interface AtrVolatilitySynergySnapshot {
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
  meja5AuthorityRole?: 'RISK_ADVISORY_ONLY';
  vetoAuthority?: 'MEJA_7_AI_INDICATOR';
  syncedAt: string;
}

export interface FlipVetoPillarBreakdown {
  atrVolatilityRisk: number;
  counterAdxDmsRisk: number;
  sessionRisk: number;
}

export interface FlipVetoAssessment {
  isVetoed: boolean;
  dangerScore: number;
  vetoThreshold: number;
  hardVetoTriggered: boolean;
  hardVetoCode:
    | 'NONE'
    | 'EXTREME_ATR_SPIKE'
    | 'DEAD_MARKET_ATR'
    | 'COUNTER_STRONG_ADX_EXPANSION'
    | 'SESSION_WHIPSAW_RISK'
    | 'HTF_MONTHLY_BLOCK';
  pillars: FlipVetoPillarBreakdown;
  reasons: string[];
  shortHeadline: string;
  proposedDirection: 'BUY' | 'SELL' | 'NONE';
  evaluatedAt: string;
}

export interface FlipVetoEvent {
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

export interface ProactiveFlipScoutSnapshot {
  proactiveMode: 'REVERSAL' | 'PULLBACK' | 'STANDBY';
  proactiveTriggered: boolean;
  targetDirection: 'BUY' | 'SELL' | 'NONE';
  targetBias: EffectiveDirectionalBias;
  topDownBiasBeforeOverride: EffectiveDirectionalBias;
  overridesTopDown6Tf: boolean;
  overrideGateQualified?: boolean;
  auditorVerdict: ProactiveFlipScoutVerdict;
  auditorReason: string;
  triggerEvidence: string;
  vetoAssessment?: FlipVetoAssessment;
}

export interface ScoutRelayEvent {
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

export interface DownTopFlipSnapshot {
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

export type AiIndicatorTacticalPosture =
  | 'ATTACK_A_PLUS'
  | 'PRECISION_ENTRY'
  | 'PROTECT_PROFIT'
  | 'FLIP_STANDBY'
  | 'DEFENSIVE_HOLD';

export interface AiIndicatorPillarScores {
  topDown: number;
  structure: number;
  sessionMatch: number;
  momentumHealth: number;
  sweepAlignment: number;
  flipReadiness: number;
}

export interface AiIndicatorSharpBrief {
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

export interface LiveExnessCapitalSnapshot {
  rawBalance: number | null;
  rawEquity: number | null;
  currency: string;
  liveBalanceIdr: number;
  liveEquityIdr: number;
  usdIdrRate: number;
  source: 'EXNESS_LIVE' | 'FALLBACK_PLAN';
  syncedAt: string;
}

export interface MeetingAgentInput {
  deskId: 1 | 2 | 3 | 4 | 5 | 6;
  deskName: string;
  roleLabel: string;
  feedback: string;
  proposedFix: string;
}

export interface MeetingRoomSessionState {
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

export interface DeskComplianceItem {
  deskId: TeamDeskId;
  deskLabel: string;
  activeCommand: string;
  executionStatus: 'ENFORCED' | 'PAUSED_MEETING' | 'GUARDED' | 'STANDBY';
  evidence: string;
}

export interface DeskCommandComplianceMatrix {
  generatedAt: string;
  allCompliant: boolean;
  headline: string;
  items: DeskComplianceItem[];
}

export interface PatientBeTrailGateSnapshot {
  allowed: boolean;
  holdElapsedSec: number;
  requiredHoldSec: number;
  adxM1: number;
  diDiffM1: number;
  authorityMode: BeTrailAuthorityMode;
  windfallBypass: boolean;
  statusReason: string;
}

export interface ActiveProfitRuntimeSnapshot {
  trailRegime: DynamicTrailRegime;
  effectiveTrailStepUsd: number;
  smartBeThresholdUsd: number;
  effectiveBeLockBufferUsd?: number;
  partialTpStatus: 'IDLE' | 'READY' | 'EXECUTED_50PCT' | 'SINGLE_TICKET_001';
  partialTpTargetDistUsd: number;
  reanchorCountCycle: number;
  lastReanchorReason: string;
  beTrailGate?: PatientBeTrailGateSnapshot;
  earlyWarningTightened?: boolean;
  earlyWarningReason?: string;
  reverseTrailingActive?: boolean;
  reverseTrailingAdxGate?: number;
  reverseTrailToken?: 'REVERSE_TRAIL_OVERRIDE' | null;
  reverseTrailingOrderId?: string;
  reverseTrailingOrderType?: 'BUY_STOP' | 'SELL_STOP';
  reverseTrailingOrderPrice?: number;
}

export interface SessionOcoParams {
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

export interface AllSessionOcoParams {
  Asia: SessionOcoParams;
  London: SessionOcoParams;
  NewYork: SessionOcoParams;
}

export type AuditorActionType = 'UPDATE_RULES' | 'COOLDOWN';

export type AuditorAdjustmentVerdict = 'INITIAL' | 'IMPROVED' | 'REPEATED_MISTAKE' | 'NEUTRAL';

export type TeamDeskId = 'MEJA_1' | 'MEJA_2' | 'MEJA_3' | 'MEJA_4' | 'MEJA_5' | 'MEJA_6';

export type TeamLessonDeskScope = TeamDeskId | 'ALL';

export type DeskCautionMode = 'NORMAL' | 'DEFENSIVE' | 'PAUSE_SIDE';

export type PreFillStrictness = 'STANDARD' | 'STRICT' | 'RELAXED';

export type TeamLessonStatus = 'ACTIVE' | 'VERIFIED_FIXED' | 'NEEDS_REVISION';

export type TeamLessonSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export type RetroEvalVerdict = 'EFFECTIVE' | 'NEUTRAL' | 'INEFFECTIVE';

export interface Meja1OcoTeamParams {
  limitLegMult: number;
  stopLegMult: number;
  swingSnapEnabled: boolean;
  wickBufferUsd: number;
  reanchorThresholdUsd: number;
  structureAnchorPriority: StructureAnchorPriority;
  structureZoneBufferUsd: number;
  requireStructureConfluence: boolean;
  sessionBiasFilterMode?: SessionBiasFilterMode;
}

export interface MejaSideTeamParams {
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
}

export interface Meja4FlipTeamParams {
  flipEnabled: boolean;
  minReversalScore: number;
  flipSlScaleMult: number;
  maxConsecutiveFlips: number;
}

export interface Meja5RiskTeamParams {
  maxSpreadUsd: number;
  lotRiskMultiplier: number;
  volatilityGuardAtrMax: number;
  aPlusLotMultiplier: number;
  setupQualityMinScore: number;
  adaptiveLotAuthority: AdaptiveLotAuthorityMode;
}

export interface Meja6CleanerTeamParams {
  pendingExpiryMinutes: number;
  reanalyzeDelaySec: number;
  preFillCancelStrictness: PreFillStrictness;
}

export interface TeamDeskParameters {
  meja1Oco: Meja1OcoTeamParams;
  meja2Buy: MejaSideTeamParams;
  meja3Sell: MejaSideTeamParams;
  meja4Flip: Meja4FlipTeamParams;
  meja5Risk: Meja5RiskTeamParams;
  meja6Cleaner: Meja6CleanerTeamParams;
}

export interface DeskDirectivesMap {
  meja1: string;
  meja2: string;
  meja3: string;
  meja4: string;
  meja5: string;
  meja6: string;
}

export type SlRiskDiagnosisCode =
  | 'HEALTHY'
  | 'SL_MINUS_TOO_TIGHT'
  | 'SL_MINUS_HEAVY_LOSS'
  | 'BE_TOO_EARLY'
  | 'SL_PLUS_LEAKING_PROFIT'
  | 'INSUFFICIENT_DATA';

export interface SlRiskSideForensics {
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

export interface SlRiskForensicsSummary {
  buy: SlRiskSideForensics;
  sell: SlRiskSideForensics;
  combinedWinCount: number;
  combinedBeCount: number;
  combinedLossCount: number;
  updatedAt: string;
}

export interface SlRiskDeskDirective {
  slMinusDirective: string;
  slBeDirective: string;
  slPlusDirective: string;
  rationale: string;
}

export interface SlRiskDirectivesMap {
  meja2Buy: SlRiskDeskDirective;
  meja3Sell: SlRiskDeskDirective;
}

export interface TeamLessonRecord {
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

export interface RetroEvalMetricWindow {
  winRatePct: number;
  lossCount: number;
  netPnlIdr: number;
  expiredPendingCount: number;
  spreadBlockCount: number;
}

export interface DirectiveRetroEvaluation {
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

export interface TeamMistakeTelemetry {
  meja1: {
    ocoPlaced: number;
    rollbackCount: number;
    biasConflictBlocks: number;
    quickLossUnder3m: number;
    ocoLossCount: number;
    ocoWinCount: number;
    reanchorCount?: number;
    swingSnapPlaced?: number;
  };
  meja2: {
    totalTrades: number;
    winCount: number;
    beCount: number;
    lossCount: number;
    winRatePct: number;
    cutLossMinusCount: number;
    netPnlIdr: number;
    partialTpCount?: number;
    avgRunnerCapturePct?: number;
  };
  meja3: {
    totalTrades: number;
    winCount: number;
    beCount: number;
    lossCount: number;
    winRatePct: number;
    cutLossMinusCount: number;
    netPnlIdr: number;
    partialTpCount?: number;
    avgRunnerCapturePct?: number;
  };
  meja4: {
    flipExecuted: number;
    flipWinCount: number;
    flipLossCount: number;
    flipBlockedNoReversal: number;
    flipVetoedByAi?: number;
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

export interface AiAuditorLearningBundle {
  teamDeskParams: TeamDeskParameters;
  deskDirectives: DeskDirectivesMap;
  slRiskDirectives?: SlRiskDirectivesMap;
  teamLessons: TeamLessonRecord[];
  retroEvaluations: DirectiveRetroEvaluation[];
  updatedAt: string;
}

export interface AuditorLesson {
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

export interface AuditorDirective {
  id: string;
  action: AuditorActionType;
  cooldownMinutes: number;
  cooldownUntil: number;
  issuedAt: string;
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
  sessionBiasPredictions?: AllSessionBiasPredictions;
  tradesEvaluated?: number;
  mistakeAnalysis?: string;
  learnedRule?: string;
  prevAdjustmentVerdict?: AuditorAdjustmentVerdict;
  lessonEntry?: AuditorLesson;
}

export interface AuditorDeliveryStop {
  deskId: 1 | 2 | 3 | 4 | 5 | 6;
  speech: string;
  ack: string;
}

export interface AuditorDeliveryEvent {
  id: number;
  action: AuditorActionType;
  cooldownMinutes: number;
  ocoSpeech: string;
  flipSpeech: string;
  ocoAck: string;
  flipAck: string;
  stops?: AuditorDeliveryStop[];
}

export interface CrossDeskSessionPerf {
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

export interface CrossDeskLearningProfile {
  totalClosedTrades: number;
  wins?: number;
  be?: number;
  losses?: number;
  winRatePct: number;
  overallWinRatePct?: number;
  profitFactor: number;
  netPnlIdr: number;
  expectancyIdr: number;
  bySession: Record<TradingSessionKey, CrossDeskSessionPerf>;
  sessionPerf?: Record<TradingSessionKey, CrossDeskSessionPerf>;
  bySide: {
    BUY: CrossDeskSessionPerf;
    SELL: CrossDeskSessionPerf;
  };
  buyStats?: { total: number; wins: number; losses: number; netPnlIdr: number };
  sellStats?: { total: number; wins: number; losses: number; netPnlIdr: number };
  byEngine: {
    OCO: CrossDeskSessionPerf;
    FLIP: CrossDeskSessionPerf;
  };
  ocoStats?: { total: number; wins: number; losses: number; netPnlIdr: number };
  flipStats?: { total: number; wins: number; losses: number; netPnlIdr: number };
  bestSession: TradingSessionKey | 'NONE' | null;
  weakestSession: TradingSessionKey | 'NONE' | null;
  adaptiveGuidance: string;
  dominantWinEdge?: string;
  dominantLossPattern?: string;
  deskGuidance?: {
    meja1: string;
    meja2: string;
    meja3: string;
    meja4: string;
    meja5: string;
    meja6: string;
  };
  updatedAt: string;
}

export interface AiAuditorState {
  aiModel: AuditorModelId;
  currentParams: AllSessionOcoParams;
  previousParams: AllSessionOcoParams;
  sessionOrderModes?: AllSessionOrderModes;
  sessionAdxOperators?: AllSessionAdxOperators;
  sessionBiasMandates?: AllSessionBiasMandates;
  sessionBiasPredictions?: AllSessionBiasPredictions;
  auditorLessons?: AuditorLesson[];
  reasoning: string;
  lastAuditAt: string;
  lastAuditedClosedCount: number;
  updatedAt: string;
}

export interface ExnessAccountSummary {
  status: 'idle' | 'loading' | 'success' | 'error';
  balance: number | null;
  equity: number | null;
  freeMargin: number | null;
  currency: string;
  errorLabel?: string;
  errorMessage?: string;
  rawResponse?: string;
  attemptedUrl?: string;
  updatedAt?: string;
}

export interface ExnessOpenPosition {
  id: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  currentPrice?: number;
  sl: number;
  tp: number;
  profit?: number;
  profitUsd: number;
  openTime?: string;
}

export interface ExnessPendingOrder {
  id: string;
  symbol: string;
  orderType: 'BUY_STOP' | 'SELL_STOP' | 'BUY_LIMIT' | 'SELL_LIMIT';
  volume: number;
  price: number;
  sl: number;
  tp: number;
  createdAt?: string;
}

export interface ExnessClosedTrade {
  id: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  closePrice: number;
  sl: number;
  tp: number;
  profit?: number;
  profitUsd: number;
  closedAt: string;
}

export type OfficeMood = 'NEUTRAL' | 'PARTY' | 'MEETING';

export type EngineCondition =
  | 'IDLE'
  | 'MARKET_CLOSED_WEEKEND'
  | 'RATE_LIMITED_429'
  | 'PAUSED_ADX'
  | 'PAUSED_COOLDOWN'
  | 'PAUSED_MEETING'
  | 'API_ERROR'
  | 'KONDISI_0_OCO_ACTIVE'
  | 'KONDISI_1_BUY_TRAIL'
  | 'KONDISI_2_SELL_TRAIL'
  | 'KONDISI_3_FLIP_TRIGGER';

export interface OcoEngineSnapshot {
  isRunning: boolean;
  condition: EngineCondition;
  statusLabel: string;
  activeDesk: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  activeSession?: TradingSessionKey;
  activeSessionParams?: SessionOcoParams;
  activeOrderMode?: OcoOrderMode;
  sessionOrderModes?: AllSessionOrderModes;
  activeAdxOperator?: AdxOperator;
  sessionAdxOperators?: AllSessionAdxOperators;
  activeBiasMandate?: BiasMandate;
  sessionBiasMandates?: AllSessionBiasMandates;
  sessionBiasPredictions?: AllSessionBiasPredictions;
  effectiveBias?: EffectiveDirectionalBias;
  biasAlignmentStatus?: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  priorityLeg?: PriorityLeg;
  ocoBracketPairLabel?: string;
  adaptiveSlUsd?: number;
  adaptiveSlTierLabel?: string;
  lotSize: number;
  nextScaleTargetIdr: number;
  baseBalanceIdr: number;
  adx14: number;
  adxH4Slope?: number;
  diDiffH4?: number;
  adxH1?: number;
  adxH1Slope?: number;
  diDiffH1?: number;
  adxM30?: number;
  adxM30Slope?: number;
  diDiffM30?: number;
  adxM15?: number;
  adxM15Slope?: number;
  adxM5?: number;
  adxM5Slope?: number;
  diDiffM5?: number;
  adxM1?: number;
  adxM1Slope?: number;
  diDiffM1?: number;
  adxEffective?: number;
  plusDi14: number;
  minusDi14: number;
  diDiff: number;
  dmsBias: DmsBias;
  topDown?: TopDownMomentumSummary;
  adxPassed: boolean;
  entryAllowed?: boolean;
  antiFakeoutReason?: string;
  ocoDistanceUsd: number;
  buyStopDistanceUsd: number;
  sellStopDistanceUsd: number;
  limitLegDistanceUsd?: number;
  stopLegDistanceUsd?: number;
  currentAdxThreshold: number;
  consecutiveWins: number;
  consecutiveLosses: number;
  bid: number;
  ask: number;
  openPositions: ExnessOpenPosition[];
  pendingOrders: ExnessPendingOrder[];
  flipsLastHour: number;
  cooldownUntil: number;
  lastBeStatus: string;
  lastTrailStatus: string;
  lastFlipInfo: string;
  lastSyncAt: string;
  lastError: string;
  lastRawResponse?: string;
  precision?: StructuralPrecisionSnapshot;
  marketStructure?: MarketStructureSnapshot;
  pullbackReversal?: PullbackReversalSnapshot;
  liquiditySweep?: LiquiditySweepSnapshot;
  downTopFlip?: DownTopFlipSnapshot;
  scoutRelayEvent?: ScoutRelayEvent | null;
  lastScoutRelayEvent?: ScoutRelayEvent | null;
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  flipVetoEvent?: FlipVetoEvent | null;
  lastFlipVetoEvent?: FlipVetoEvent | null;
  recentFlipVetoes?: FlipVetoEvent[];
  sharpBrief?: AiIndicatorSharpBrief;
  liveExnessCapital?: LiveExnessCapitalSnapshot;
  meetingSession?: MeetingRoomSessionState | null;
  deskCompliance?: DeskCommandComplianceMatrix;
  profitRuntime?: ActiveProfitRuntimeSnapshot;
  sessionClock?: GlobalSessionClockSnapshot;
  sessionBiasFilter?: AiSessionBiasFilterSnapshot;
  lotAudit?: AdaptiveLotAuditSnapshot;
  aiAgentBrief?: LiveAiIndicatorAgentBrief;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  recentVolatilityBars?: XauVolatilityBar[];
  ringSquad?: IctDmsRingSquadSnapshot;
  sessionTargets?: DualSessionTargetSnapshot;
  antiDeadlock?: AuditorAntiDeadlockSnapshot;
  macroMicroBias?: ActiveMacroMicroBiasSnapshot;
  dualTeamEntryApproval?: AiAuditorDualTeamApprovalSnapshot;
  isWeekendWita: boolean;
  witaTimeLabel: string;
}

export interface WhatIfBacktestTradeResult {
  index: number;
  id: string;
  date: string;
  session: TradingSessionKey;
  engineSource: 'OCO' | 'FLIP';
  actualOrderKind: 'LIMIT' | 'STOP' | 'FLIP' | 'OTHER';
  direction: 'BUY' | 'SELL';
  actualStatus: 'WIN' | 'LOSS' | 'BE';
  actualPnlIdr: number;
  actualPnlUsd: number;
  entry: number;
  closePrice?: number;
  sl: number;
  reconstructedIndicators: {
    sourceQuality: 'EXACT_CANDLES' | 'H4_M15_CANDLES' | 'LIVE_FALLBACK';
    candleLabel: string;
    adxH4: number;
    diDiffH4: number;
    adxH1?: number;
    diDiffH1?: number;
    adxM30?: number;
    diDiffM30?: number;
    adxM15: number;
    diDiffM15: number;
    adxM5?: number;
    diDiffM5?: number;
    adxM1: number;
    diDiffM1?: number;
    dmsBias: DmsBias;
    topDownScore?: number;
    momentumPhase?: MomentumPhase;
    alignedCount?: number;
    adaptiveSlUsd: number;
    adaptiveSlTierLabel: string;
  };
  currentConfigEval: {
    appliedAdxH4: number;
    appliedAdxH1?: number;
    appliedAdxM30?: number;
    appliedAdxM15: number;
    appliedAdxM5?: number;
    appliedAdxM1: number;
    appliedMinScore?: number;
    appliedAdxOperator: AdxOperator;
    appliedBiasMandate?: BiasMandate;
    effectiveBias?: EffectiveDirectionalBias;
    ocoBracketPair?: string;
    configuredOrderMode: OcoOrderMode;
    computedScore?: number;
    wouldPass: boolean;
    blockingGate: string;
    reason: string;
    ocoDistanceUsd: number;
    limitLegDistanceUsd?: number;
    stopLegDistanceUsd?: number;
  };
  whatIfEval: {
    appliedAdxH4: number;
    appliedAdxH1?: number;
    appliedAdxM30?: number;
    appliedAdxM15: number;
    appliedAdxM5?: number;
    appliedAdxM1: number;
    appliedMinScore?: number;
    appliedAdxOperator: AdxOperator;
    appliedBiasMandate?: BiasMandate;
    effectiveBias?: EffectiveDirectionalBias;
    ocoBracketPair?: string;
    configuredOrderMode: OcoOrderMode;
    computedScore?: number;
    momentumPhase?: MomentumPhase;
    wouldPass: boolean;
    blockingGate: string;
    reason: string;
    ocoDistanceUsd: number;
    limitLegDistanceUsd?: number;
    stopLegDistanceUsd?: number;
    verdict: 'LOSS_AVOIDED' | 'WIN_MISSED' | 'BE_FILTERED' | 'WOULD_EXECUTE';
    projectedPnlIdr: number;
    dmsAligned: boolean;
    orderModeChanged: boolean;
  };
}

export interface WhatIfBacktestSummary {
  tradesAnalyzed: number;
  hypotheticalAdxH4: number;
  hypotheticalAdxH1?: number;
  hypotheticalAdxM30?: number;
  hypotheticalAdxM15?: number;
  hypotheticalAdxM5?: number;
  hypotheticalAdxM1?: number;
  hypotheticalMinScore?: number;
  hypotheticalAdxOperator: AdxOperator;
  hypotheticalBiasMandate?: BiasMandate;
  applyScope: 'ALL_SESSIONS' | 'ACTIVE_SESSION';
  activeSession: TradingSessionKey;
  actual: {
    wins: number;
    be: number;
    losses: number;
    netPnlIdr: number;
    winRatePct: number;
  };
  currentConfigBaseline: {
    passedCount: number;
    blockedCount: number;
    lossesAvoided: number;
    winsMissed: number;
    beFiltered: number;
    projectedPnlIdr: number;
  };
  whatIfResult: {
    passedCount: number;
    blockedCount: number;
    lossesAvoided: number;
    winsMissed: number;
    beFiltered: number;
    projectedWins: number;
    projectedWinRatePct: number;
    projectedPnlIdr: number;
    deltaVsActualIdr: number;
    deltaVsBaselineIdr: number;
  };
  recommendation: string;
  evaluatedAt: string;
}

export interface WhatIfBacktestResponse {
  success: boolean;
  summary: WhatIfBacktestSummary;
  results: WhatIfBacktestTradeResult[];
  message?: string;
}

export type ForexFactoryCurrency = 'CNY' | 'GBP' | 'USD';

export type ForexFactoryImpact = 'Medium' | 'High';

export interface EconomicNewsEvent {
  id: string;
  title: string;
  currency: ForexFactoryCurrency;
  impact: ForexFactoryImpact;
  rawDate: string;
  timestampMs: number;
  witaDateLabel: string;
  witaTimeLabel: string;
  forecast: string;
  previous: string;
  minutesUntilRelease: number;
  status: 'UPCOMING' | 'IMMINENT' | 'RELEASED';
}

export interface AiNewsXauOcoAdvice {
  directionOverride: 'BUY_ONLY' | 'SELL_ONLY' | 'FOLLOW_TECHNICAL';
  limitDistanceMult: number;
  stopDistanceMult: number;
  activeWindowMinutesBefore: number;
  activeWindowMinutesAfter: number;
  isActivelySteeringOco: boolean;
  isSteeringDirection: boolean;
  isSteeringDistance: boolean;
  advisoryHeadline: string;
  reason: string;
}

export interface AiNewsXauAnalysis {
  analyzedAt: string;
  modelUsed: string;
  source: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK';
  xauBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confidence: number;
  volatilityLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'EXTREME';
  primaryCatalystTitle: string;
  primaryCatalystCurrency: ForexFactoryCurrency | 'MIXED' | 'NONE';
  macroSummaryId: string;
  currencyImpacts: {
    USD: string;
    GBP: string;
    CNY: string;
  };
  ocoAdvice: AiNewsXauOcoAdvice;
}

export type ExternalPsychLevelContext =
  | 'RESISTANCE_SUPPLY'
  | 'SUPPORT_DEMAND'
  | 'LIQUIDITY_SWEEP'
  | 'PROFIT_TAKING'
  | 'PSYCH_ROUND_PIVOT';

export type ExternalPsychLevelPriceRelation =
  | 'ABOVE_SPOT'
  | 'BELOW_SPOT'
  | 'AT_SPOT'
  | 'BREAK_ABOVE_CONFIRMED'
  | 'BREAK_BELOW_CONFIRMED'
  | 'REJECTION_SWEEP_ACTIVE';

export interface ExternalPsychLevelItem {
  id: string;
  price: number;
  side: 'ABOVE' | 'BELOW';
  context: ExternalPsychLevelContext;
  contextLabel: string;
  distanceUsd: number;
  signedDistanceUsd: number;
  freshnessStatus: 'FRESH' | 'STALE';
  priceRelation: ExternalPsychLevelPriceRelation;
  breakoutConfirmed: boolean;
  rejectionSweepDetected: boolean;
  penetrationCount: number;
  sourceTitle: string;
  sourceDomain?: string;
  sourceUrl?: string;
  publishedAt: string | null;
  ageHours: number | null;
  note: string;
}

export type ExternalPsychIntelSourceStatus =
  | 'EXTERNAL_FRESH'
  | 'NO_FRESH_EXTERNAL_INTEL';

export type ExternalPsychMomentumPosture =
  | 'MOMENTUM_ALLOW_CAUTION'
  | 'BREAKOUT_CONFIRMATION_SUPPORT'
  | 'REJECTION_SWEEP_RISK'
  | 'CLEAR_FALLBACK_LIVE_STRUCTURE';

export interface Meja6ExternalPsychIntelSnapshot {
  sourceStatus: ExternalPsychIntelSourceStatus;
  fetchedAt: string | null;
  nextAutoRefreshAt: string | null;
  activeSession: TradingSessionKey;
  spotPriceAtSync: number;
  liveSpotPrice: number;
  syncTrigger: 'STARTUP' | 'SESSION_CHANGE' | 'AUTO_15M' | 'MANUAL_NEWS_SYNC';
  modelUsed: string;
  freshCount: number;
  staleFilteredCount: number;
  brokenInvalidatedCount: number;
  levelsAbove: ExternalPsychLevelItem[];
  levelsBelow: ExternalPsychLevelItem[];
  allFreshLevels: ExternalPsychLevelItem[];
  nearestAbove: ExternalPsychLevelItem | null;
  nearestBelow: ExternalPsychLevelItem | null;
  nearestAny: ExternalPsychLevelItem | null;
  sources: Array<{ title: string; url: string; domain: string; publishedAt: string | null }>;
  momentumPosture: ExternalPsychMomentumPosture;
  auditorAdvisorySummary: string;
  statusMessage: string;
}

export interface Meja6NewsIntelSnapshot {
  fetchedAt: string | null;
  nextAutoRefreshAt: string | null;
  lastUpstreamAttemptAt: string | null;
  feedSource: 'FF_JSON' | 'FF_XML' | 'CACHED_SNAPSHOT' | 'UNAVAILABLE';
  rateLimited: boolean;
  statusMessage: string;
  counts: {
    total: number;
    high: number;
    medium: number;
    USD: number;
    GBP: number;
    CNY: number;
    upcoming: number;
    imminent: number;
  };
  nextEvent: EconomicNewsEvent | null;
  activeCatalystEvents: EconomicNewsEvent[];
  events: EconomicNewsEvent[];
  aiAnalysis: AiNewsXauAnalysis | null;
  psychLevelIntel?: Meja6ExternalPsychIntelSnapshot | null;
}

export interface XauVolatilityBar {
  timeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  rangeUsd: number;
  bodyUsd: number;
  spikeRatio: number;
  isSpike: boolean;
}

// ==========================================
// ICT-DMS RING SQUAD (6-AGENT M15 TRADING RING)
// ==========================================

export type RingSquadAgentId = 1 | 2 | 3 | 4 | 5 | 6;

export type RingSquadAgentStatus =
  | 'SCANNING'
  | 'SIGNAL_READY'
  | 'APPROVED'
  | 'REJECTED'
  | 'IN_TRADE'
  | 'REVIEWING';

export type RingSquadBiasDirection = 'BUY' | 'SELL' | 'NEUTRAL';

export type RingSquadLampColor = 'SLATE' | 'AMBER' | 'EMERALD' | 'ROSE' | 'CYAN' | 'INDIGO';

export interface RingSquadAgentSnapshot {
  id: RingSquadAgentId;
  code: string;
  name: string;
  role: string;
  shortRole: string;
  status: RingSquadAgentStatus;
  lampColor: RingSquadLampColor;
  signalAligned: boolean;
  headline: string;
  detail: string;
  metricLabel: string;
  commentBubble: string | null;
  reportedToAi: boolean;
  updatedAt: string;
}

export type RingSquadSlAnchorType = 'SWEEP' | 'OB' | 'FVG' | 'NONE';

export type RingSquadSlValidationStatus =
  | 'VALID'
  | 'WIDENED_MIN_ATR'
  | 'CAPPED_MAX_ATR'
  | 'REJECTED_MAX_ATR'
  | 'NO_ANCHOR';

export type RingSquadSynergyMode =
  | 'FULL_CONFLUENCE'
  | 'M15_INTRADAY_QUALIFIED'
  | 'CONFLICT_HOLD'
  | 'STANDBY';

export type RingSquadAiGuardTier = 'AMAN' | 'WASPADA' | 'VETO_KERAS';

export interface RingSquadAiVetoGate {
  verdict: 'STANDBY' | 'APPROVED' | 'VETOED';
  proposedDirection: 'BUY' | 'SELL' | 'NONE';
  biasAligned: boolean;
  atrSafe: boolean;
  sessionSafe: boolean;
  dangerZoneClear: boolean;
  aiGuardTier?: RingSquadAiGuardTier;
  spikeRatioVsBaseline?: number;
  confluencePenalty?: number;
  slValidationRejected?: boolean;
  toleranceApplied?: boolean;
  toleranceNote?: string;
  atrCeilingUsd?: number;
  effectiveSpreadUsd?: number;
  observedSpreadUsd?: number;
  sessionMaxSpreadUsd?: number;
  meja5GuardTier?: Meja5AtrGuardTier;
  meja5GuardAdjustmentSummary?: string;
  momentumExhaustedBlocked?: boolean;
  vetoAuthority?: 'MEJA_7_AI_INDICATOR';
  failClosedVeto?: boolean;
  reasons: string[];
  headline: string;
  checkedAt: string;
}

export type RingSquadMomentumExhaustionStatus =
  | 'NORMAL'
  | 'WATCH_EXTENSION'
  | 'MOMENTUM_EXHAUSTED';

export interface RingSquadMomentumExhaustionSnapshot {
  status: RingSquadMomentumExhaustionStatus;
  exhaustedDirection: 'BUY' | 'SELL' | null;
  blocksCurrentProposal: boolean;
  allowsOppositeDirection: boolean;
  extensionConfirmed: boolean;
  extensionRatioAtr: number;
  dealingRangePct: number;
  extensionSummary: string;
  weakeningCount: number;
  weakeningSignals: string[];
  activeElapsedSec: number;
  autoReleaseThresholdSec: number;
  recoveryNote: string;
  summary: string;
  updatedAt: string;
}

export interface RingSquadActiveTrade {
  ticketId: string;
  direction: 'BUY' | 'SELL';
  lotSize: number;
  entryPrice: number;
  slPrice: number;
  tpPrice: number;
  slUsd: number;
  tpUsd: number;
  slDistanceUsd?: number;
  tpDistanceUsd?: number;
  anchorType?: RingSquadSlAnchorType;
  openedAt: string;
  setupSummary: string;
  confluenceScore: number;
  floatingUsd: number;
  sessionLabel: string;
  beApplied?: boolean;
  beAppliedAt?: string | null;
  beTriggerPrice?: number;
  beLockPrice?: number;
  earlyCutSignalActive?: boolean;
  earlyCutReason?: string;
}

export interface RingSquadAuditRecord {
  id: string;
  ticketId: string;
  direction: 'BUY' | 'SELL';
  lotSize: number;
  entryPrice: number;
  closePrice: number;
  outcome: 'WIN' | 'LOSS' | 'BE';
  pnlUsd: number;
  setupSummary: string;
  detectedMistakePattern: string;
  adaptiveFeedback: string;
  reportedToAiIndicator: boolean;
  aiIndicatorAck: string;
  auditedAt: string;
}

export interface RingSquadLogEntry {
  id: string;
  timestamp: string;
  division: string;
  message: string;
  type: TerminalLog['type'];
}

export interface RingSquadSixTfTimeframeSync {
  tf: TopDownTimeframeKey;
  adx: number;
  targetAdx: number;
  diDiff: number;
  targetDiff: number;
  adxPassed: boolean;
  diffPassed: boolean;
  bias: DmsBias;
  aligned: boolean;
}

export interface RingSquadSixTfSynergy {
  adxOperator: AdxOperator;
  totalScore6Tf: number;
  minScoreRequired6Tf: number;
  passedAdxCount: number;
  passedDiffCount: number;
  alignedCount: number;
  m15AdxPassed: boolean;
  m15DiffPassed: boolean;
  status: 'SYNCED_STRONG' | 'PARTIAL_SYNC' | 'WEAK_MOMENTUM';
  scoreDelta: number;
  summary: string;
  timeframes: RingSquadSixTfTimeframeSync[];
}

export interface RingSquadMarketStructureSynergy {
  synergyMode: RingSquadSynergyMode;
  m15Bias: RingSquadBiasDirection;
  sixTfBias: 'BULLISH' | 'BEARISH' | 'HOLD';
  marketStructureBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  activePattern: string;
  activeZone: string;
  opposingZoneBlocking: boolean;
  opposingZoneLabel?: string;
  summary: string;
}

export interface RingSquadDynamicRiskPlan {
  anchorType: RingSquadSlAnchorType;
  anchorPrice: number | null;
  bufferUsd: number;
  rawSlDistanceUsd: number;
  slDistanceUsd: number;
  tpDistanceUsd: number;
  rrRatio: number;
  slToAtrRatio: number;
  minAtrSlUsd: number;
  maxAtrSlUsd: number;
  slValidationStatus: RingSquadSlValidationStatus;
  slValidationNote: string;
  cappedFromRawSlUsd?: number;
  adjustedAnchorLabel?: string | null;
  targetRiskUsd: number;
  calculatedLot: number;
  fixedSpreadUsd: number;
  beTriggerDistUsd: number;
  beLockOffsetUsd: number;
  earlyCutAdxThreshold: number;
  earlyCutSignalActive: boolean;
  earlyCutSummary: string;
  rrMode?: 'EXPANSION_2X_PLUS' | 'ADAPTIVE_CAPPED' | 'HYSTERESIS_HELD' | 'BLOCKED_SAFETY_FLOOR';
  avgRange20Usd?: number;
  sessionTpCapUsd?: number;
  rrHysteresisHeld?: boolean;
  rrSafetyFloorBlocked?: boolean;
  rrRationale?: string;
  anchorRelaxationActive?: boolean;
  expansionOverrideOteActive?: boolean;
  weeklyKeyLevelsRef?: {
    support: number[];
    resistance: number[];
    nearestResistanceUsd: number | null;
    nearestSupportUsd: number | null;
    note: string;
  };
}

export interface RingSquadA6MetricReport {
  role: 'PURE_ANALYST_NO_VETO';
  atrM15: number;
  rollingBaselineAtrM15: number;
  rollingRatio: number;
  adaptiveCeilingUsd?: number;
  sessionKey: string;
  fixedSpreadUsd: number;
  observedSpreadUsd?: number;
  sessionMaxSpreadUsd?: number;
  targetRiskUsd: number;
  calculatedLot: number;
  slDistanceUsd: number;
  slToAtrRatio: number;
  summary: string;
}

export interface RingSquadAgent1QnaSession {
  sessionId: string;
  active: boolean;
  triggerReason: string;
  startedAt: string;
  endsAt: string;
  cooldownUntil: string;
  durationSec: number;
  remainingSec: number;
  cooldownRemainingSec: number;
  turnIndex: number;
  speaker: 'AGENT_1' | 'AI_INDICATOR';
  agent1Line: string;
  aiIndicatorLine: string;
  activeLine: string;
}

export interface IctDmsRingSquadSnapshot {
  enabled: boolean;
  timeframe: 'M15';
  tradingMode?: 'INTRADAY_M15';
  ticketIsolationTag?: 'ICT-DMS-RING';
  fixedSpreadUsd?: number;
  bias: RingSquadBiasDirection;
  biasSource?: 'TIM_OCO' | 'M15_6TF_STRUCTURE_SYNERGY';
  biasChangedAt: string;
  biasReason: string;
  adxM15: number;
  plusDiM15: number;
  minusDiM15: number;
  diDiffM15: number;
  adxThresholdM15: number;
  diffThresholdM15?: number;
  adxOperator?: AdxOperator;
  sixTfAdxDiffSynergy?: RingSquadSixTfSynergy;
  marketStructureSynergy?: RingSquadMarketStructureSynergy;
  dynamicRiskPlan?: RingSquadDynamicRiskPlan;
  a6MetricReport?: RingSquadA6MetricReport;
  qnaSession?: RingSquadAgent1QnaSession;
  lotSize: number;
  lotScaleLevel: number;
  nextLotTargetIdr: number;
  fixedSlUsd: number;
  fixedTpUsd: number;
  slPriceDistance: number;
  tpPriceDistance: number;
  activeSession: string;
  killzoneActive: boolean;
  killzoneLabel: string;
  dealingRange: {
    high: number;
    low: number;
    equilibrium: number;
    zone: 'DISCOUNT' | 'PREMIUM' | 'EQUILIBRIUM';
    retracementPct: number;
  } | null;
  sweepMss: {
    detected: boolean;
    type: string;
    levelPrice: number | null;
    mssConfirmed: boolean;
    summary: string;
  };
  orderBlock: {
    detected: boolean;
    side: 'BULLISH' | 'BEARISH' | 'NONE';
    low: number | null;
    high: number | null;
    retesting: boolean;
    summary: string;
  };
  fvg: {
    detected: boolean;
    side: 'BULLISH' | 'BEARISH' | 'NONE';
    low: number | null;
    high: number | null;
    tapped: boolean;
    summary: string;
  };
  ote: {
    inZone: boolean;
    inSweetOte?: boolean;
    retracementPct: number;
    killzoneAligned: boolean;
    summary: string;
  };
  confluenceScore: number;
  minRequiredScore: number;
  proposalReady: boolean;
  proposalDirection: 'BUY' | 'SELL' | 'NONE';
  aiGate: RingSquadAiVetoGate;
  activeTrade: RingSquadActiveTrade | null;
  agents: RingSquadAgentSnapshot[];
  stats: {
    totalTrades: number;
    wins: number;
    losses: number;
    be: number;
    winRatePct: number;
    netPnlUsd: number;
    consecutiveLosses: number;
  };
  adaptiveGuardNote: string;
  adaptiveMinScoreBoost: number;
  momentumExhaustion?: RingSquadMomentumExhaustionSnapshot;
  antiDeadlock?: RingSquadAntiDeadlockGuardSnapshot;
  macroMicroContext?: ActiveMacroMicroBiasSnapshot;
  aiAuditorApproval?: AiAuditorTeamEntryDecision;
  recentAudits: RingSquadAuditRecord[];
  recentLogs: RingSquadLogEntry[];
  lastExecutionError: string;
  updatedAt: string;
}

export interface RingSquadAntiDeadlockGuardSnapshot {
  decoupledFromOcoLock: boolean;
  sessionAtrSafe: boolean;
  activeSessionLabel: string;
  bypassedOcoConstraint: string | null;
  adaptiveMinScoreBoost: number;
  boostIdleElapsedSec: number;
  boostDecayIntervalSec: number;
  boostDecaySteps: number;
  lastBoostDecayAt: string | null;
  momentumExhaustionStatus?: RingSquadMomentumExhaustionStatus;
  momentumExhaustionDirection?: 'BUY' | 'SELL' | null;
  momentumExhaustionSummary?: string;
  summary: string;
}

export interface AuditorAntiDeadlockSnapshot {
  mandateGuard: {
    status: 'CLEAR' | 'BLOCKED_COUNTING' | 'AUTO_DOWNGRADED';
    activeSession: TradingSessionKey;
    currentMandate: BiasMandate;
    previousMandate?: BiasMandate | null;
    blockReason: string | null;
    blockedElapsedSec: number;
    thresholdSec: number;
    lastDowngradedAt: string | null;
    lastDowngradeSummary: string | null;
  };
  ocoAutoDecay: {
    status: 'AT_BASELINE' | 'COUNTING_IDLE' | 'DECAYING';
    activeSession: TradingSessionKey;
    tightParamCount: number;
    tightParamLabels: string[];
    idleElapsedSec: number;
    intervalSec: number;
    decayStepPct: number;
    totalDecaySteps: number;
    lastDecayAt: string | null;
    lastDecaySummary: string | null;
  };
  ringSquadGuard?: RingSquadAntiDeadlockGuardSnapshot;
  updatedAt: string;
}

export type SessionTargetTeamKey = 'oco' | 'ict';

export type SessionTargetLockReason = 'PROFIT_TARGET' | 'LOSS_LIMIT' | null;

export interface SessionTargetShadowObservation {
  id: string;
  timestamp: string;
  team: SessionTargetTeamKey;
  session: TradingSessionKey;
  spotPrice: number;
  adxH4: number;
  adxM15: number;
  adxM1: number;
  dmsBias: string;
  diDiff: number;
  atrM15: number;
  proposedSignal: string;
  lockReason: SessionTargetLockReason;
  note: string;
}

export interface SessionTargetTeamSnapshot {
  team: SessionTargetTeamKey;
  teamLabel: string;
  sessionName: TradingSessionKey;
  sessionInstanceKey: string;
  maxLossIdr: number;
  targetProfitIdr: number;
  realizedPnlIdr: number;
  floatingPnlIdr: number;
  sessionPnL: number;
  unlockBaselineIdr: number;
  effectivePnlIdr: number;
  locked: boolean;
  lockReason: SessionTargetLockReason;
  lockedAt: string | null;
  unlockCount: number;
  stayAwakeStatusLabel: string;
  lastStayAwakeLogLine: string;
  lastStayAwakeLogAt: string | null;
  shadowObservations: SessionTargetShadowObservation[];
  updatedAt: string;
}

export interface DualSessionTargetSnapshot {
  activeSession: TradingSessionKey;
  sessionInstanceKey: string;
  oco: SessionTargetTeamSnapshot;
  ict: SessionTargetTeamSnapshot;
  updatedAt: string;
}




