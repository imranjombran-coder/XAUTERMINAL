import fs from 'fs';
import path from 'path';
import type {
  ActiveMacroMicroBiasAlignment,
  ActiveMacroMicroBiasSnapshot,
  AdxOperator,
  AiAuditorTeamEntryDecision,
  AtrVolatilitySynergySnapshot,
  BiasMandate,
  DeskCautionMode,
  DmsBias,
  GlobalSessionClockSnapshot,
  HtfContextGuardSnapshot,
  IctDmsRingSquadSnapshot,
  LiquiditySweepSnapshot,
  MarketStructureSnapshot,
  Meja6NewsIntelSnapshot,
  MomentumPhase,
  PullbackReversalSnapshot,
  RingSquadA6MetricReport,
  RingSquadActiveTrade,
  RingSquadAgent1QnaSession,
  RingSquadAgentId,
  RingSquadAgentSnapshot,
  RingSquadAgentStatus,
  RingSquadAiGuardTier,
  RingSquadAiVetoGate,
  RingSquadAntiDeadlockGuardSnapshot,
  RingSquadAuditRecord,
  RingSquadBiasDirection,
  RingSquadDynamicRiskPlan,
  RingSquadLampColor,
  RingSquadLogEntry,
  RingSquadMarketStructureSynergy,
  RingSquadMomentumExhaustionSnapshot,
  RingSquadMomentumExhaustionStatus,
  RingSquadSixTfSynergy,
  RingSquadSixTfTimeframeSync,
  RingSquadSlAnchorType,
  RingSquadSlValidationStatus,
  RingSquadSynergyMode,
  SessionOcoParams,
  TerminalLog,
  TopDownMomentumSummary,
  TopDownTimeframeKey,
  TradingSessionKey,
} from '../types/terminal.ts';
import {
  evaluateTeamSessionTarget,
  recordTeamClosedTradePnlIdr,
  recordTeamStayAwakeTick,
  STAY_AWAKE_STATUS_LABEL,
} from './sessionTargetGuard.ts';

export interface RingOhlcBar {
  open: number;
  high: number;
  low: number;
  close: number;
  timeSec?: number;
}

export interface RingBrokerPosition {
  id: string;
  symbol?: string;
  direction: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  currentPrice?: number;
  sl: number;
  tp: number;
  profit?: number;
  profitUsd?: number;
  openTime?: string;
  comment?: string;
}

export interface RingBrokerClosedDeal {
  id: string;
  positionId?: string;
  dealId?: string;
  orderId?: string;
  direction?: 'BUY' | 'SELL';
  volume?: number;
  openPrice?: number;
  closePrice?: number;
  profit?: number;
  profitIdr?: number;
  profitUsd?: number;
  closedAt?: string;
  closedAtMs?: number;
  isCloseDeal?: boolean;
  comment?: string;
}

export interface RingOrderExecutorResult {
  ok: boolean;
  orderId?: string;
  error?: string;
}

export interface RingSquadEvalContext {
  nowMs?: number;
  m15Bars: RingOhlcBar[];
  bid: number;
  ask: number;
  spread: number;
  observedBrokerSpreadUsd?: number;
  /** Konteks bias 6-TF aktif (disinergikan dengan ADX/DMS M15 & Market Structure AI Indikator) */
  ocoEffectiveBias: 'BULLISH' | 'BEARISH' | 'HOLD';
  ocoBiasReason?: string;
  ocoBiasMandate?: BiasMandate;
  ocoBiasAlignmentStatus?: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  ocoStructureOpposingBlocked?: boolean;
  adxM15: number;
  adxM15Slope?: number;
  plusDiM15: number;
  minusDiM15: number;
  atrM15: number;
  adxThresholdM15?: number;
  diffThresholdM15?: number;
  adxOperator?: AdxOperator;
  sessionParams6Tf?: SessionOcoParams;
  topDown6Tf?: TopDownMomentumSummary | null;
  macroMicroBias?: ActiveMacroMicroBiasSnapshot | null;
  geminiAuditorSyncMeta?: {
    syncedAt: string | null;
    modelUsed: string | null;
    directiveSummary: string;
  };
  marketStructure?: MarketStructureSnapshot | null;
  pullbackReversal?: PullbackReversalSnapshot | null;
  liquiditySweep?: LiquiditySweepSnapshot | null;
  equityIdr: number;
  baseBalanceIdr: number;
  usdIdrRate: number;
  freeMargin?: number | null;
  accountCurrency?: string;
  sessionClock?: GlobalSessionClockSnapshot;
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  auditorCooldownActive?: boolean;
  buyCautionMode?: DeskCautionMode;
  sellCautionMode?: DeskCautionMode;
  isWeekendWita?: boolean;
  meja7FailClosed?: boolean;
  meja7FailClosedReason?: string;
  htfContext?: HtfContextGuardSnapshot | null;
  allBrokerPositions?: RingBrokerPosition[];
  pendingOcoOrders?: Array<{
    id?: string;
    orderType?: string;
    type?: string;
    direction?: string;
    comment?: string;
  }>;
  crossTeamNettingEvaluator?: (candidateDirection: 'BUY' | 'SELL') => {
    blocked: boolean;
    opposingTeam: string;
    reason: string;
  };
  recentClosedDeals?: RingBrokerClosedDeal[];
  allowLiveExecution?: boolean;
  placeLiveMarketOrder?: (params: {
    direction: 'BUY' | 'SELL';
    volume: number;
    sl: number;
    tp: number;
    comment?: string;
  }) => Promise<RingOrderExecutorResult>;
  modifyLivePositionSl?: (params: {
    positionId: string;
    sl: number;
    tp?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  closeLivePosition?: (params: {
    positionId: string;
    reason: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

const FIXED_SPREAD_USD = 0.22;
const BE_LOCK_OFFSET_USD = 0.25; // Menutup spread tetap $0.22 USD dengan bantalan aman $0.03
const RR_RATIO = 2.0; // Kunci RR 1:2 mutlak (TP_Distance = 2 x SL_Distance)
const BASE_RISK_USD_PER_LEVEL = 10; // Risiko USD stabil per trade (Lv.1 = $10, Lv.2 = $20, dst.)
const EARLY_CUT_ADX_THRESHOLD = 22;
const VETO_SPIKE_RATIO_THRESHOLD = 1.8;
const STRONG_CONFLUENCE_SPIKE_TOLERANCE_MAX = 1.95; // Toleransi tipis spike baseline (+0.15x) khusus konfluensi kuat
const EXTREME_SPIKE_RATIO_HARD_VETO = 2.05; // Spike benar-benar ekstrem selalu VETO KERAS
const MAX_CAPPABLE_SL_ATR_MULT = 3.25; // Anchor OB/Sweep terlalu lebar tetap di-cap ke 1.5x ATR bila struktur valid (tolak hanya jika > 3.25x ATR atau struktur tidak valid)
const QNA_DURATION_MS = 90_000; // Sesi QnA 90 detik Agent 1 <-> AI Indikator
const QNA_COOLDOWN_MS = 5 * 60_000; // Cooldown 5 menit antar sesi QnA
const RING_ORDER_COMMENT = 'ICT_RING_SQUAD';
const RING_TICKET_ISOLATION_TAG = 'ICT-DMS-RING' as const;
const BASE_MIN_CONFLUENCE = 60;
const RING_BOOST_DECAY_INTERVAL_MS = 15 * 60_000; // Auto-Decay setiap 15 menit (1 candle M15) tanpa entry
const RING_BOOST_DECAY_STEP_RATIO = 0.25; // Longgarkan 25% per siklus kembali ke baseline (0)
const EXHAUSTION_AUTO_RELEASE_MS = 15 * 60_000; // Anti-Deadlock 15 menit (selaras 1 candle M15 & AUTO_6TF)
const EXHAUSTION_RELEASE_COOLDOWN_MS = 3 * 60_000; // Grace 3 menit pasca auto-release agar tidak flapping
const EXHAUSTION_DR_EXTREME_PCT = 78; // Ujung atas/bawah Dealing Range M15 (22% zona kejar ekstrem)
const EXHAUSTION_ANCHOR_ATR_MULT = 1.5; // Menggunakan batas jarak struktur 1.5x ATR yang sudah ada di Ring Squad
const EXHAUSTION_IMPULSE_ATR_MULT = 1.8; // Ekstensi jarak ayunan dari swing origin M15
const STATE_FILE_PATH = path.resolve(process.cwd(), '.ring-squad-state.json');
let lastLoggedRingMacroMicroSig = '';
let lastLoggedRetraceWaitSig = '';

interface PersistedRingSquadState {
  enabled: boolean;
  lastBias: RingSquadBiasDirection;
  biasChangedAt: string;
  activeTrade: RingSquadActiveTrade | null;
  pendingBrokerMatchAtMs: number;
  pendingExpectedDirection: 'BUY' | 'SELL' | null;
  pendingExpectedLot: number;
  pendingExpectedSl: number;
  pendingExpectedTp: number;
  trackedTicketIds: string[];
  stats: {
    totalTrades: number;
    wins: number;
    losses: number;
    be: number;
    netPnlUsd: number;
    consecutiveLosses: number;
  };
  adaptiveMinScoreBoost: number;
  adaptiveGuardNote: string;
  lastEntryAtMs: number;
  lastBoostDecayAtMs: number;
  boostDecaySteps: number;
  lastBoostDecayAtIso: string | null;
  reviewHoldUntilMs: number;
  lastReviewBubble: string | null;
  postLossCooldownUntilMs: number;
  lastOrderAttemptAtMs: number;
  lastEarlyCutAttemptAtMs: number;
  lastVetoLogSig: string;
  lastProposalLogSig: string;
  lastSlCapLogSig: string;
  lastToleranceLogSig: string;
  exhaustionActive: boolean;
  exhaustedDirection: 'BUY' | 'SELL' | null;
  exhaustedSinceMs: number;
  exhaustedCooldownUntilMs: number;
  lastExhaustionRecoveryNote: string;
  lastExhaustionHoldLogSig: string;
  lastQnaSessionKey: string;
  lastQnaStructureSig: string;
  qnaSessionId: string;
  qnaTriggerReason: string;
  qnaStartedAtMs: number;
  qnaEndsAtMs: number;
  qnaCooldownUntilMs: number;
  lastQnaEndLoggedId: string;
  recentAudits: RingSquadAuditRecord[];
  recentLogs: RingSquadLogEntry[];
  lastExecutionError: string;
  lastStableRrRatio: number | null;
  lastStableAvgRange20Usd: number | null;
  rrCandidateRatio: number | null;
  rrCandidateCandleSec: number;
  rrCandidateConfirmCount: number;
}

function createDefaultPersistedState(): PersistedRingSquadState {
  const nowIso = new Date().toISOString();
  return {
    enabled: false,
    lastBias: 'NEUTRAL',
    biasChangedAt: nowIso,
    activeTrade: null,
    pendingBrokerMatchAtMs: 0,
    pendingExpectedDirection: null,
    pendingExpectedLot: 0.01,
    pendingExpectedSl: 0,
    pendingExpectedTp: 0,
    trackedTicketIds: [],
    stats: {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      be: 0,
      netPnlUsd: 0,
      consecutiveLosses: 0,
    },
    adaptiveMinScoreBoost: 0,
    adaptiveGuardNote:
      'Mode Intraday M15 aktif: sinergi 6-TF ADX/DMS + Market Structure AI Indikator, SL dinamis (Sweep→OB→FVG) + RR 1:2, Auto-Lot risiko stabil, BE Entry±$0.25 di 1.0x SL, dan Early Cut DI Cross (ADX > 22).',
    lastEntryAtMs: 0,
    lastBoostDecayAtMs: 0,
    boostDecaySteps: 0,
    lastBoostDecayAtIso: null,
    reviewHoldUntilMs: 0,
    lastReviewBubble: null,
    postLossCooldownUntilMs: 0,
    lastOrderAttemptAtMs: 0,
    lastEarlyCutAttemptAtMs: 0,
    lastVetoLogSig: '',
    lastProposalLogSig: '',
    lastSlCapLogSig: '',
    lastToleranceLogSig: '',
    exhaustionActive: false,
    exhaustedDirection: null,
    exhaustedSinceMs: 0,
    exhaustedCooldownUntilMs: 0,
    lastExhaustionRecoveryNote: '',
    lastExhaustionHoldLogSig: '',
    lastQnaSessionKey: '',
    lastQnaStructureSig: '',
    qnaSessionId: '',
    qnaTriggerReason: '',
    qnaStartedAtMs: 0,
    qnaEndsAtMs: 0,
    qnaCooldownUntilMs: 0,
    lastQnaEndLoggedId: '',
    recentAudits: [],
    recentLogs: [],
    lastExecutionError: '',
    lastStableRrRatio: null,
    lastStableAvgRange20Usd: null,
    rrCandidateRatio: null,
    rrCandidateCandleSec: 0,
    rrCandidateConfirmCount: 0,
  };
}

let state: PersistedRingSquadState = loadPersistedState();
let latestSnapshot: IctDmsRingSquadSnapshot | null = null;

function loadPersistedState(): PersistedRingSquadState {
  const fallback = createDefaultPersistedState();
  try {
    if (!fs.existsSync(STATE_FILE_PATH)) return fallback;
    const raw = fs.readFileSync(STATE_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      ...fallback,
      ...parsed,
      stats: {
        ...fallback.stats,
        ...(parsed.stats || {}),
      },
      trackedTicketIds: Array.isArray(parsed.trackedTicketIds)
        ? parsed.trackedTicketIds.slice(-30)
        : [],
      recentAudits: Array.isArray(parsed.recentAudits) ? parsed.recentAudits.slice(0, 30) : [],
      recentLogs: Array.isArray(parsed.recentLogs) ? parsed.recentLogs.slice(-60) : [],
    };
  } catch {
    return fallback;
  }
}

function savePersistedState(): void {
  const tmpPath = `${STATE_FILE_PATH}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STATE_FILE_PATH);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    try {
      fs.writeFileSync(STATE_FILE_PATH, JSON.stringify(state, null, 2), 'utf-8');
    } catch {
      // Non-fatal in read-only environments
    }
  }
}

export function flushRingSquadStateNow(): void {
  savePersistedState();
}

function makeLogId(): string {
  return `ring-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function pushRingLog(
  division: string,
  message: string,
  type: TerminalLog['type'] = 'info',
  outBatch?: RingSquadLogEntry[]
): RingSquadLogEntry {
  const entry: RingSquadLogEntry = {
    id: makeLogId(),
    timestamp: new Date().toLocaleTimeString('id-ID'),
    division,
    message,
    type,
  };
  state.recentLogs = [...state.recentLogs.slice(-59), entry];
  if (outBatch) outBatch.push(entry);
  return entry;
}

/**
 * 3x Capital Compounding Tier Scale:
 * Lv.1 = $10 risk target (base 0.01 lot equiv). When equity reaches 3x base modal -> Lv.2 ($20 risk), 6x -> Lv.3 ($30 risk), etc.
 */
export function computeRingSquadCompoundingLot(
  equityIdr: number,
  baseBalanceIdr: number
): { lotSize: number; scaleLevel: number; nextTargetIdr: number } {
  const safeBase =
    Number.isFinite(Number(baseBalanceIdr)) && Number(baseBalanceIdr) > 0
      ? Math.max(50_000, Math.round(Number(baseBalanceIdr)))
      : 150_000;
  const safeEquity =
    Number.isFinite(Number(equityIdr)) && Number(equityIdr) > 0 ? Number(equityIdr) : 0;
  const stepUnit = safeBase * 3;
  const extraSteps = safeEquity >= stepUnit ? Math.floor(safeEquity / stepUnit) : 0;
  const scaleLevel = 1 + extraSteps;
  const lotSize = Number(Math.min(5.0, Math.max(0.01, scaleLevel * 0.01)).toFixed(2));
  const nextTargetIdr = Math.round(scaleLevel * stepUnit);
  return { lotSize, scaleLevel, nextTargetIdr };
}

/**
 * Helper to convert USD amount to price distance (kept exported for compatibility)
 */
export function computeFixedUsdPriceDistance(lotSize: number, usdAmount: number): number {
  const safeLot = Math.max(0.01, Number(lotSize) || 0.01);
  const rawDist = usdAmount / (100 * safeLot);
  return Number(Math.max(0.6, Math.min(30, rawDist)).toFixed(2));
}

/**
 * Risk-Stabilized Auto-Lot Sizing for Dynamic Structural SL:
 * Automatically scales lot size so USD risk per trade stays stable at targetRiskUsd.
 */
function computeRiskStabilizedLot(targetRiskUsd: number, slDistanceUsd: number): number {
  const safeRisk = Math.max(5, Number(targetRiskUsd) || BASE_RISK_USD_PER_LEVEL);
  const safeSlDist = Math.max(0.5, Number(slDistanceUsd) || 2.5);
  const rawLot = safeRisk / (safeSlDist * 100);
  const floored = Math.floor(rawLot * 100) / 100;
  return Number(Math.max(0.01, Math.min(5.0, floored)).toFixed(2));
}

function lampFromStatus(status: RingSquadAgentStatus): RingSquadLampColor {
  switch (status) {
    case 'SIGNAL_READY':
      return 'AMBER';
    case 'APPROVED':
      return 'EMERALD';
    case 'REJECTED':
      return 'ROSE';
    case 'IN_TRADE':
      return 'CYAN';
    case 'REVIEWING':
      return 'INDIGO';
    default:
      return 'SLATE';
  }
}

export function isRingSquadEnabled(): boolean {
  return state.enabled;
}

export function setRingSquadEnabled(enabled: boolean): {
  enabled: boolean;
  logEntry: RingSquadLogEntry;
  snapshot: IctDmsRingSquadSnapshot | null;
} {
  state.enabled = Boolean(enabled);
  const logEntry = pushRingLog(
    '[RING-SQUAD]',
    state.enabled
      ? 'ICT-DMS Ring Squad DIAKTIFKAN (Mode Intraday M15 · Tiket Terisolasi "ICT-DMS-RING" · SL Dinamis RR 1:2 · Auto-Lot Risiko Stabil · Spread Tetap $0.22).'
      : 'ICT-DMS Ring Squad DINONAKTIFKAN (Mode Observasi Intraday M15 — eksekusi order live dihentikan).',
    state.enabled ? 'cyber' : 'warning'
  );
  savePersistedState();
  if (latestSnapshot) {
    latestSnapshot = {
      ...latestSnapshot,
      enabled: state.enabled,
      recentLogs: state.recentLogs.slice(-40),
      updatedAt: new Date().toISOString(),
    };
  }
  return { enabled: state.enabled, logEntry, snapshot: latestSnapshot };
}

export function getLatestRingSquadSnapshot(): IctDmsRingSquadSnapshot | null {
  return latestSnapshot;
}

/**
 * Checks whether an Exness broker position belongs to ICT-DMS Ring Squad ("ICT-DMS-RING" / ICT_RING_SQUAD)
 * so Tim OCO (Meja 2 BUY, Meja 3 SELL, Meja 4 FLIP & background reconciler)
 * NEVER modifies, partial-closes, or closes any Tim ICT position.
 */
export function isRingSquadBrokerPosition(pos: RingBrokerPosition): boolean {
  if (!pos || !pos.id) return false;
  if (state.activeTrade && state.activeTrade.ticketId === pos.id) return true;
  if (state.trackedTicketIds.includes(pos.id)) return true;

  // Layer 1: Order comment fingerprint from broker
  const commentUpper = String(pos.comment || '').toUpperCase();
  if (
    commentUpper.includes('ICT_RING') ||
    commentUpper.includes('RING_SQUAD') ||
    commentUpper.includes('ICT-DMS-RING')
  ) {
    if (!state.trackedTicketIds.includes(pos.id)) {
      state.trackedTicketIds = [...state.trackedTicketIds.slice(-29), pos.id];
      savePersistedState();
    }
    return true;
  }

  // Layer 2: Match newly-filled broker position right after market order placement (operation_id != position_id)
  if (
    state.pendingBrokerMatchAtMs > 0 &&
    Date.now() - state.pendingBrokerMatchAtMs <= 180_000 &&
    state.pendingExpectedDirection === pos.direction
  ) {
    const lotMatch = Math.abs((pos.volume || 0) - state.pendingExpectedLot) <= 0.005;
    const slMatch =
      state.pendingExpectedSl > 0 &&
      pos.sl > 0 &&
      Math.abs(pos.sl - state.pendingExpectedSl) <= 3.5;
    const tpMatch =
      state.pendingExpectedTp > 0 &&
      pos.tp > 0 &&
      Math.abs(pos.tp - state.pendingExpectedTp) <= 4.5;
    if (lotMatch && (slMatch || tpMatch)) {
      if (!state.trackedTicketIds.includes(pos.id)) {
        state.trackedTicketIds = [...state.trackedTicketIds.slice(-29), pos.id];
      }
      if (state.activeTrade) {
        const entryP = pos.openPrice || state.activeTrade.entryPrice;
        const slP = pos.sl || state.activeTrade.slPrice;
        const tpP = pos.tp || state.activeTrade.tpPrice;
        const slDist =
          state.activeTrade.slDistanceUsd ||
          (entryP > 0 && slP > 0 ? Number(Math.abs(entryP - slP).toFixed(2)) : 0);
        const beTrig =
          entryP > 0 && slDist > 0
            ? Number((pos.direction === 'BUY' ? entryP + slDist : entryP - slDist).toFixed(2))
            : entryP > 0 && tpP > 0
              ? Number((entryP + (tpP - entryP) * 0.5).toFixed(2))
              : state.activeTrade.beTriggerPrice;
        const beLock =
          entryP > 0
            ? Number(
                (pos.direction === 'BUY'
                  ? entryP + BE_LOCK_OFFSET_USD
                  : entryP - BE_LOCK_OFFSET_USD
                ).toFixed(2)
              )
            : state.activeTrade.beLockPrice;
        state.activeTrade = {
          ...state.activeTrade,
          ticketId: pos.id,
          entryPrice: entryP,
          slPrice: slP,
          tpPrice: tpP,
          slDistanceUsd: slDist || state.activeTrade.slDistanceUsd,
          beTriggerPrice: beTrig,
          beLockPrice: beLock,
        };
      }
      state.pendingBrokerMatchAtMs = 0;
      savePersistedState();
      return true;
    }
  }

  // Layer 3: Fallback protection when activeTrade exists with unlinked broker ticket (e.g. after BE moved SL or restart)
  if (state.activeTrade && state.activeTrade.direction === pos.direction) {
    const lotMatch = Math.abs((pos.volume || 0) - state.activeTrade.lotSize) <= 0.005;
    const tpMatch =
      pos.tp > 0 &&
      state.activeTrade.tpPrice > 0 &&
      Math.abs(pos.tp - state.activeTrade.tpPrice) <= 4.5;
    const entryMatch =
      pos.openPrice > 0 &&
      state.activeTrade.entryPrice > 0 &&
      Math.abs(pos.openPrice - state.activeTrade.entryPrice) <= 3.5;
    if (lotMatch && tpMatch && entryMatch) {
      if (!state.trackedTicketIds.includes(pos.id)) {
        state.trackedTicketIds = [...state.trackedTicketIds.slice(-29), pos.id];
      }
      state.activeTrade = {
        ...state.activeTrade,
        ticketId: pos.id,
        entryPrice: pos.openPrice || state.activeTrade.entryPrice,
        slPrice: pos.sl || state.activeTrade.slPrice,
        tpPrice: pos.tp || state.activeTrade.tpPrice,
      };
      savePersistedState();
      return true;
    }
  }

  return false;
}

/**
 * Checks whether a closed Exness deal or open position belongs to ICT-DMS Ring Squad
 * (by active trade ticketId, tracked ticketIds, or order comment tag).
 */
export function isRingSquadBrokerDeal(item: {
  id?: string;
  positionId?: string;
  orderId?: string;
  comment?: string;
}): boolean {
  if (!item) return false;
  const candidateIds = [item.positionId, item.id, item.orderId]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  for (const cid of candidateIds) {
    if (state.activeTrade && state.activeTrade.ticketId === cid) return true;
    if (state.trackedTicketIds.includes(cid)) return true;
  }
  const commentUpper = String(item.comment || '').toUpperCase();
  if (
    commentUpper.includes('ICT_RING') ||
    commentUpper.includes('RING_SQUAD') ||
    commentUpper.includes('ICT-DMS-RING')
  ) {
    const primaryId = candidateIds[0];
    if (primaryId && !state.trackedTicketIds.includes(primaryId)) {
      state.trackedTicketIds = [...state.trackedTicketIds.slice(-29), primaryId];
      savePersistedState();
    }
    return true;
  }
  return false;
}

function estimateFloatingUsd(
  pos: RingBrokerPosition,
  usdIdrRate: number,
  currency: string
): number {
  const safeRate = Math.max(1000, Number(usdIdrRate) || 15850);
  const raw = Number(pos.profit ?? 0);
  const cur = (currency || 'IDR').toUpperCase();
  if (Number.isFinite(raw) && raw !== 0) {
    if (cur === 'USD') return Number(raw.toFixed(2));
    if (cur === 'USC' || cur === 'CENT') return Number((raw / 100).toFixed(2));
    return Number((raw / safeRate).toFixed(2));
  }
  if (
    cur === 'USD' &&
    typeof pos.profitUsd === 'number' &&
    Number.isFinite(pos.profitUsd) &&
    pos.profitUsd !== 0
  ) {
    return Number(pos.profitUsd.toFixed(2));
  }
  if (pos.currentPrice && pos.openPrice && pos.volume) {
    const diff =
      pos.direction === 'BUY' ? pos.currentPrice - pos.openPrice : pos.openPrice - pos.currentPrice;
    return Number((diff * pos.volume * 100).toFixed(2));
  }
  return 0;
}

function resolveSessionKillzone(sessionClock?: GlobalSessionClockSnapshot): {
  activeSession: string;
  killzoneActive: boolean;
  killzoneLabel: string;
} {
  if (!sessionClock) {
    return {
      activeSession: 'London',
      killzoneActive: true,
      killzoneLabel: 'Active M15 Intraday Window',
    };
  }
  if (sessionClock.isLondonNyOverlap) {
    return {
      activeSession: 'Overlap',
      killzoneActive: true,
      killzoneLabel: 'London–NY Overlap Killzone (Likuiditas Puncak)',
    };
  }
  if (sessionClock.activeSession === 'London') {
    return {
      activeSession: 'London',
      killzoneActive: true,
      killzoneLabel: 'London Killzone (Ekspansi Intraday M15)',
    };
  }
  if (sessionClock.activeSession === 'NewYork') {
    return {
      activeSession: 'NewYork',
      killzoneActive: true,
      killzoneLabel: 'New York Killzone (Ayunan Momentum M15)',
    };
  }
  return {
    activeSession: 'Asia',
    killzoneActive: Boolean(sessionClock.isAsiaLondonOverlap),
    killzoneLabel: sessionClock.isAsiaLondonOverlap
      ? 'Asia–London Transition Killzone'
      : 'Asia Range Session (Selektif Intraday M15)',
  };
}

function passesAdxOp(liveVal: number, threshold: number, op: AdxOperator): boolean {
  return op === 'LTE' ? liveVal <= threshold : liveVal >= threshold;
}

/**
 * 3-Layer Intraday Bias & Market Structure Synergy:
 * Combines ADX/DMS M15 + 6-TF context + AI Indicator Market Structure (HH/HL/LH/LL, BOS/CHoCH, SBR/RBS, Demand/Supply).
 * - If M15 aligns with 6-TF / Market Structure -> FULL_CONFLUENCE (full priority).
 * - If 6-TF is HOLD/TRANSITION while M15 ADX & DI_Diff pass and structure is clean -> M15_INTRADAY_QUALIFIED (normal min score, never blindly locked).
 */
function resolveIntradayBiasAndStructureSynergy(params: {
  ocoEffectiveBias: 'BULLISH' | 'BEARISH' | 'HOLD';
  ocoBiasReason?: string;
  ocoBiasMandate?: BiasMandate;
  ocoBiasAlignmentStatus?: 'ALIGNED' | 'CONFLICT' | 'HOLD';
  sessionAtrSafe?: boolean;
  activeSessionLabel?: string;
  adxM15: number;
  plusDiM15: number;
  minusDiM15: number;
  diDiffM15: number;
  adxThresholdM15: number;
  diffThresholdM15: number;
  adxOperator: AdxOperator;
  marketStructure?: MarketStructureSnapshot | null;
}): {
  bias: RingSquadBiasDirection;
  biasReason: string;
  synergyBonus: number;
  marketStructureSynergy: RingSquadMarketStructureSynergy;
  decoupledFromOcoLock: boolean;
  bypassedOcoConstraint: string | null;
} {
  const {
    ocoEffectiveBias,
    ocoBiasReason,
    ocoBiasMandate,
    ocoBiasAlignmentStatus,
    sessionAtrSafe = false,
    activeSessionLabel = 'Sesi Aktif',
    adxM15,
    plusDiM15,
    minusDiM15,
    diDiffM15,
    adxThresholdM15,
    diffThresholdM15,
    adxOperator,
    marketStructure,
  } = params;

  const m15AdxPassed = passesAdxOp(adxM15, adxThresholdM15, adxOperator);
  const m15DiffPassed = diDiffM15 >= diffThresholdM15;
  const m15MomentumQualified = m15AdxPassed && m15DiffPassed;
  const m15RawBias: RingSquadBiasDirection =
    plusDiM15 > minusDiM15 ? 'BUY' : minusDiM15 > plusDiM15 ? 'SELL' : 'NEUTRAL';
  const m15EffectiveBias: RingSquadBiasDirection = m15MomentumQualified ? m15RawBias : 'NEUTRAL';

  const msBias = marketStructure?.structureBias ?? 'NEUTRAL';
  const msDir: RingSquadBiasDirection =
    msBias === 'BULLISH' ? 'BUY' : msBias === 'BEARISH' ? 'SELL' : 'NEUTRAL';
  const m15Struct = marketStructure?.timeframes?.M15;
  const h1Struct = marketStructure?.timeframes?.H1;
  const activePatternParts: string[] = [];
  if (m15Struct?.swingSequence && m15Struct.swingSequence !== 'MIXED') {
    activePatternParts.push(`M15 ${m15Struct.swingSequence}`);
  }
  if (m15Struct?.trendStructure && m15Struct.trendStructure !== 'RANGE') {
    activePatternParts.push(m15Struct.trendStructure);
  }
  if (h1Struct?.swingSequence && h1Struct.swingSequence !== 'MIXED') {
    activePatternParts.push(`H1 ${h1Struct.swingSequence}`);
  }
  const activePattern =
    activePatternParts.length > 0 ? activePatternParts.join(' · ') : 'Struktur Konsolidasi';

  const activeZone =
    marketStructure?.activeAnchorZoneLabel ||
    (msDir === 'BUY' && marketStructure?.nearestDemandZone
      ? `${marketStructure.nearestDemandZone.kind} $${marketStructure.nearestDemandZone.zoneLow.toFixed(1)}–$${marketStructure.nearestDemandZone.zoneHigh.toFixed(1)}`
      : msDir === 'SELL' && marketStructure?.nearestSupplyZone
        ? `${marketStructure.nearestSupplyZone.kind} $${marketStructure.nearestSupplyZone.zoneLow.toFixed(1)}–$${marketStructure.nearestSupplyZone.zoneHigh.toFixed(1)}`
        : marketStructure?.nearestDemandZone
          ? `Demand ${marketStructure.nearestDemandZone.kind} $${marketStructure.nearestDemandZone.zoneLow.toFixed(1)}`
          : marketStructure?.nearestSupplyZone
            ? `Supply ${marketStructure.nearestSupplyZone.kind} $${marketStructure.nearestSupplyZone.zoneHigh.toFixed(1)}`
            : 'Zona Netral');

  const opposingZoneBlocking = Boolean(marketStructure?.opposingZoneBlocking);
  const opposingZoneLabel = marketStructure?.opposingZoneLabel;
  const sixTfDir: RingSquadBiasDirection =
    ocoEffectiveBias === 'BULLISH' ? 'BUY' : ocoEffectiveBias === 'BEARISH' ? 'SELL' : 'NEUTRAL';
  const opSym = adxOperator === 'LTE' ? '≤' : '≥';
  const ocoNote = (ocoBiasReason || '').trim();
  const isOcoOneWayMandate =
    ocoBiasMandate === 'BULLISH_ONLY' || ocoBiasMandate === 'BEARISH_ONLY';
  const m15StructDir: RingSquadBiasDirection =
    m15Struct?.trendStructure === 'BOS_BULL' ||
    m15Struct?.trendStructure === 'CHOCH_BULL' ||
    m15Struct?.swingSequence === 'HH_HL'
      ? 'BUY'
      : m15Struct?.trendStructure === 'BOS_BEAR' ||
          m15Struct?.trendStructure === 'CHOCH_BEAR' ||
          m15Struct?.swingSequence === 'LH_LL'
        ? 'SELL'
        : msDir;

  let bias: RingSquadBiasDirection = 'NEUTRAL';
  let synergyMode: RingSquadSynergyMode = 'STANDBY';
  let synergyBonus = 0;
  let biasReason = '';
  let summary = '';
  let decoupledFromOcoLock = false;
  let bypassedOcoConstraint: string | null = null;

  if (sixTfDir !== 'NEUTRAL') {
    // 6-TF has clear direction
    const m15HardOpposite = m15EffectiveBias !== 'NEUTRAL' && m15EffectiveBias !== sixTfDir;
    const msAligned = msDir === sixTfDir || msDir === 'NEUTRAL';
    if (m15HardOpposite && isOcoOneWayMandate && sessionAtrSafe && m15StructDir === m15EffectiveBias) {
      // Anti-Deadlock Isolation: Mandat 1-arah lama dari audit OCO tidak boleh mengunci setup intraday M15 yang selaras struktur & ATR aman!
      bias = m15EffectiveBias;
      synergyMode = 'M15_INTRADAY_QUALIFIED';
      synergyBonus = 3;
      decoupledFromOcoLock = true;
      bypassedOcoConstraint = `Mandat 1-arah OCO (${ocoBiasMandate}) dilepas di ${activeSessionLabel} karena struktur M15 (${activePattern}) & ATR aman mendukung ${m15EffectiveBias}`;
      biasReason = `Anti-Deadlock Intraday M15 ${m15EffectiveBias}: Mandat 1-arah lama OCO (${ocoBiasMandate}) dilepas karena M15 ADX ${adxM15.toFixed(1)} · Diff ${diDiffM15.toFixed(1)} + struktur ${activePattern} & ATR ${activeSessionLabel} aman`;
      summary = `M15 DECOUPLED ${m15EffectiveBias} · Bebas Lock ${ocoBiasMandate} · ${activePattern}`;
    } else if (
      m15HardOpposite &&
      sessionAtrSafe &&
      m15StructDir === m15EffectiveBias &&
      !opposingZoneBlocking
    ) {
      // Active-Data Micro vs Macro Selective Mode: allow valid clean M15 structure selectively without hard-blocking Tim ICT
      bias = m15EffectiveBias;
      synergyMode = 'M15_INTRADAY_QUALIFIED';
      synergyBonus = 0;
      biasReason = `Selektif Intraday M15 ${m15EffectiveBias} (berseberangan konteks 6-TF ${ocoEffectiveBias}): M15 ADX ${adxM15.toFixed(1)} · Diff ${diDiffM15.toFixed(1)} + struktur bersih ${activePattern} di ${activeSessionLabel}`;
      summary = `M15 SELEKTIF ${m15EffectiveBias} (Lawan 6-TF ${ocoEffectiveBias}) · Wajib Struktur Bersih · ${activePattern}`;
    } else if (m15HardOpposite && msDir !== sixTfDir) {
      bias = 'NEUTRAL';
      synergyMode = 'CONFLICT_HOLD';
      biasReason = `Konflik Arah: 6-TF ${ocoEffectiveBias} bertabrakan dengan ADX/DMS M15 ${m15EffectiveBias} tanpa konfirmasi struktur bersih (ADX ${adxM15.toFixed(1)} · Diff ${diDiffM15.toFixed(1)})`;
      summary = `CONFLICT HOLD · 6-TF ${ocoEffectiveBias} vs M15 ${m15EffectiveBias} · Struktur ${activePattern}`;
    } else if (m15EffectiveBias === sixTfDir && msAligned) {
      bias = sixTfDir;
      synergyMode = 'FULL_CONFLUENCE';
      synergyBonus = msDir === sixTfDir ? 8 : 5;
      biasReason = `Konfluensi Penuh ${sixTfDir}: ADX/DMS M15 (${adxM15.toFixed(1)}${opSym}${adxThresholdM15} · Diff ${diDiffM15.toFixed(1)}) + 6-TF ${ocoEffectiveBias} + Market Structure (${activePattern})${ocoNote ? ` · ${ocoNote}` : ''}`;
      summary = `FULL CONFLUENCE ${sixTfDir} · M15 + 6-TF + ${activePattern} (${activeZone})`;
    } else if (m15RawBias === sixTfDir || msDir === sixTfDir) {
      bias = sixTfDir;
      synergyMode = msDir === sixTfDir ? 'FULL_CONFLUENCE' : 'M15_INTRADAY_QUALIFIED';
      synergyBonus = msDir === sixTfDir ? 6 : 2;
      biasReason = `Sinergi Intraday ${sixTfDir}: 6-TF ${ocoEffectiveBias} + Struktur AI Indikator (${activePattern}) · M15 ADX ${adxM15.toFixed(1)} / Diff ${diDiffM15.toFixed(1)}`;
      summary = `${synergyMode === 'FULL_CONFLUENCE' ? 'FULL CONFLUENCE' : 'M15 QUALIFIED'} ${sixTfDir} · 6-TF ${ocoEffectiveBias} · ${activePattern}`;
    } else {
      bias = sixTfDir;
      synergyMode = 'M15_INTRADAY_QUALIFIED';
      synergyBonus = 0;
      biasReason = `Konteks 6-TF ${ocoEffectiveBias} aktif · memantau dorongan M15 (${adxM15.toFixed(1)}${opSym}${adxThresholdM15} · Diff ${diDiffM15.toFixed(1)}≥${diffThresholdM15.toFixed(1)})`;
      summary = `M15 QUALIFIED ${sixTfDir} · Data aktif M15 searah 6-TF (${activePattern})`;
    }
  } else {
    // 6-TF is HOLD / TRANSITION (atau terkunci Mandat 1-Arah lama OCO) — DO NOT blindly lock Ring Squad if M15 ADX/DI_Diff & structure are clean!
    if (m15EffectiveBias !== 'NEUTRAL') {
      const msHardOpposite = msDir !== 'NEUTRAL' && msDir !== m15EffectiveBias && opposingZoneBlocking;
      const ocoWasLockedByMandate =
        isOcoOneWayMandate || ocoBiasAlignmentStatus === 'CONFLICT' || ocoBiasMandate === 'HOLD';
      if (msHardOpposite) {
        bias = 'NEUTRAL';
        synergyMode = 'CONFLICT_HOLD';
        biasReason = `6-TF HOLD/TRANSITION · M15 ${m15EffectiveBias} terhalang zona lawan Market Structure (${opposingZoneLabel || activeZone})`;
        summary = `CONFLICT HOLD · M15 ${m15EffectiveBias} menabrak ${opposingZoneLabel || 'Zona Lawan'}`;
      } else if (msDir === m15EffectiveBias) {
        bias = m15EffectiveBias;
        synergyMode = 'FULL_CONFLUENCE';
        synergyBonus = 6;
        if (ocoWasLockedByMandate && sessionAtrSafe) {
          decoupledFromOcoLock = true;
          bypassedOcoConstraint = `Mandat OCO (${ocoBiasMandate || 'CONFLICT'}) dilepas di ${activeSessionLabel} — M15 & struktur searah ${m15EffectiveBias}`;
        }
        biasReason = `Konfluensi Intraday ${m15EffectiveBias}: ${decoupledFromOcoLock ? `bebas lock OCO (${ocoBiasMandate}), ` : '6-TF HOLD/TRANSITION, '}ADX/DMS M15 (${adxM15.toFixed(1)}${opSym}${adxThresholdM15} · Diff ${diDiffM15.toFixed(1)}) selaras Market Structure (${activePattern})`;
        summary = `${decoupledFromOcoLock ? 'DECOUPLED ' : ''}FULL CONFLUENCE ${m15EffectiveBias} (M15 + Market Structure · 6-TF Transisi)`;
      } else {
        // User confirmed choice #2: Normal minimum confluence score when M15 ADX & DI_Diff pass
        bias = m15EffectiveBias;
        synergyMode = 'M15_INTRADAY_QUALIFIED';
        synergyBonus = 0;
        if (ocoWasLockedByMandate && sessionAtrSafe) {
          decoupledFromOcoLock = true;
          bypassedOcoConstraint = `Mandat OCO (${ocoBiasMandate || 'CONFLICT'}) dilepas di ${activeSessionLabel} — M15 ADX/DI_Diff valid ${m15EffectiveBias}`;
        }
        biasReason = `Intraday M15 Qualified ${m15EffectiveBias}: ${decoupledFromOcoLock ? `bebas lock OCO (${ocoBiasMandate}), ` : '6-TF HOLD/TRANSITION, '}ADX M15 (${adxM15.toFixed(1)}${opSym}${adxThresholdM15}) & DI_Diff (${diDiffM15.toFixed(1)}≥${diffThresholdM15.toFixed(1)}) lolos · evaluasi skor normal aktif`;
        summary = `${decoupledFromOcoLock ? 'DECOUPLED ' : ''}M15 INTRADAY QUALIFIED ${m15EffectiveBias} · 6-TF Transisi · Skor Min Normal`;
      }
    } else {
      bias = 'NEUTRAL';
      synergyMode = 'STANDBY';
      biasReason = `Standby Intraday M15: 6-TF HOLD/TRANSITION & M15 belum lolos ambang (ADX ${adxM15.toFixed(1)} vs ${opSym}${adxThresholdM15} · Diff ${diDiffM15.toFixed(1)} vs ≥${diffThresholdM15.toFixed(1)})`;
      summary = `STANDBY · Menunggu ADX/DI_Diff M15 atau konsensus 6-TF (${activePattern})`;
    }
  }

  return {
    bias,
    biasReason,
    synergyBonus,
    decoupledFromOcoLock,
    bypassedOcoConstraint,
    marketStructureSynergy: {
      synergyMode,
      m15Bias: m15EffectiveBias,
      sixTfBias: ocoEffectiveBias,
      marketStructureBias: msBias,
      activePattern,
      activeZone,
      opposingZoneBlocking,
      opposingZoneLabel,
      summary,
    },
  };
}

/**
 * Pure M15 ICT Technical Analyzer for Agents 1–5
 */
function analyzeM15IctStructure(params: {
  bars: RingOhlcBar[];
  spotPrice: number;
  atrM15: number;
  bias: RingSquadBiasDirection;
  killzoneActive: boolean;
  killzoneLabel: string;
}) {
  const { bars, spotPrice, bias, killzoneActive, killzoneLabel } = params;
  const safeAtr = Math.max(0.8, Number(params.atrM15) || 2.5);
  const recent = bars.slice(-32);

  if (recent.length < 8 || spotPrice <= 0) {
    return {
      dealingRange: null,
      sweepMss: {
        detected: false,
        type: 'NONE',
        levelPrice: null as number | null,
        sweepExtremePrice: null as number | null,
        mssConfirmed: false,
        summary: 'Menunggu candle M15 mencukupi (>=8 bar)',
      },
      orderBlock: {
        detected: false,
        side: 'NONE' as const,
        low: null as number | null,
        high: null as number | null,
        retesting: false,
        summary: 'Belum ada Order Block M15 valid',
      },
      fvg: {
        detected: false,
        side: 'NONE' as const,
        low: null as number | null,
        high: null as number | null,
        tapped: false,
        summary: 'Belum ada Fair Value Gap M15 aktif',
      },
      ote: {
        inZone: false,
        inSweetOte: false,
        retracementPct: 50,
        killzoneAligned: killzoneActive,
        summary: 'Menunggu Dealing Range M15',
      },
      confluenceScore: 0,
      setupSummary: 'Menunggu data M15',
    };
  }

  // 1. Agent 1: Dealing Range M15 (last 24 bars)
  const drBars = recent.slice(-24);
  let drHigh = -Infinity;
  let drLow = Infinity;
  for (const b of drBars) {
    if (b.high > drHigh) drHigh = b.high;
    if (b.low < drLow) drLow = b.low;
  }
  const drSpan = Math.max(0.5, drHigh - drLow);
  const equilibrium = Number(((drHigh + drLow) / 2).toFixed(2));
  const pctFromLow = Math.max(0, Math.min(100, ((spotPrice - drLow) / drSpan) * 100));
  const retracementForBias =
    bias === 'BUY'
      ? Number((100 - pctFromLow).toFixed(1))
      : bias === 'SELL'
        ? Number(pctFromLow.toFixed(1))
        : Number(pctFromLow.toFixed(1));
  const zone: 'DISCOUNT' | 'PREMIUM' | 'EQUILIBRIUM' =
    spotPrice < equilibrium - drSpan * 0.04
      ? 'DISCOUNT'
      : spotPrice > equilibrium + drSpan * 0.04
        ? 'PREMIUM'
        : 'EQUILIBRIUM';

  const dealingRange = {
    high: Number(drHigh.toFixed(2)),
    low: Number(drLow.toFixed(2)),
    equilibrium,
    zone,
    retracementPct: retracementForBias,
  };

  // 2. Agent 2: Liquidity Sweep (Stop Hunt) & Market Structure Shift (MSS) on M15
  let sweepDetected = false;
  let mssConfirmed = false;
  let sweepLevel: number | null = null;
  let sweepExtremePrice: number | null = null;
  let sweepType = 'NONE';
  let sweepSummary = 'Memindai sapuan likuiditas & MSS M15...';

  if (bias === 'BUY' || bias === 'SELL') {
    const priorPoolBars = recent.slice(0, -5);
    const probeBars = recent.slice(-6);
    if (priorPoolBars.length >= 4 && probeBars.length >= 3) {
      const priorLow = Math.min(...priorPoolBars.map((b) => b.low));
      const priorHigh = Math.max(...priorPoolBars.map((b) => b.high));
      const lastBar = probeBars[probeBars.length - 1];
      const prev2High = Math.max(...probeBars.slice(0, -1).map((b) => b.high));
      const prev2Low = Math.min(...probeBars.slice(0, -1).map((b) => b.low));

      if (bias === 'BUY') {
        const sweepingBar = probeBars.find(
          (b) => b.low < priorLow && b.close > priorLow - safeAtr * 0.1
        );
        const microLow = Math.min(...recent.slice(-12, -3).map((b) => b.low));
        const microSweepBar = probeBars.find(
          (b) => b.low < microLow && b.close > microLow && b.close > b.open
        );
        const matched = sweepingBar || microSweepBar;
        if (matched) {
          sweepDetected = true;
          sweepLevel = Number((sweepingBar ? priorLow : microLow).toFixed(2));
          sweepExtremePrice = Number(matched.low.toFixed(2));
          sweepType = 'SSL_SWEEP_BULLISH';
        }
        const minorSwingHigh = Math.max(...recent.slice(-8, -2).map((b) => b.high));
        if (spotPrice > minorSwingHigh || lastBar.close > minorSwingHigh || lastBar.close > prev2High) {
          mssConfirmed = true;
        }
        sweepSummary =
          sweepDetected && mssConfirmed
            ? `SSL Sweep @$${sweepLevel?.toFixed(2)} (Low $${sweepExtremePrice?.toFixed(2)}) + Bullish MSS M15`
            : sweepDetected
              ? `SSL Sweep @$${sweepLevel?.toFixed(2)} terdeteksi · menunggu MSS M15`
              : mssConfirmed
                ? `Bullish MSS M15 aktif (struktur naik searah +DI)`
                : `Menunggu SSL Sweep di bawah $${priorLow.toFixed(2)} / Bullish MSS`;
      } else {
        const sweepingBar = probeBars.find(
          (b) => b.high > priorHigh && b.close < priorHigh + safeAtr * 0.1
        );
        const microHigh = Math.max(...recent.slice(-12, -3).map((b) => b.high));
        const microSweepBar = probeBars.find(
          (b) => b.high > microHigh && b.close < microHigh && b.close < b.open
        );
        const matched = sweepingBar || microSweepBar;
        if (matched) {
          sweepDetected = true;
          sweepLevel = Number((sweepingBar ? priorHigh : microHigh).toFixed(2));
          sweepExtremePrice = Number(matched.high.toFixed(2));
          sweepType = 'BSL_SWEEP_BEARISH';
        }
        const minorSwingLow = Math.min(...recent.slice(-8, -2).map((b) => b.low));
        if (spotPrice < minorSwingLow || lastBar.close < minorSwingLow || lastBar.close < prev2Low) {
          mssConfirmed = true;
        }
        sweepSummary =
          sweepDetected && mssConfirmed
            ? `BSL Sweep @$${sweepLevel?.toFixed(2)} (High $${sweepExtremePrice?.toFixed(2)}) + Bearish MSS M15`
            : sweepDetected
              ? `BSL Sweep @$${sweepLevel?.toFixed(2)} terdeteksi · menunggu MSS M15`
              : mssConfirmed
                ? `Bearish MSS M15 aktif (struktur turun searah -DI)`
                : `Menunggu BSL Sweep di atas $${priorHigh.toFixed(2)} / Bearish MSS`;
      }
    }
  } else {
    sweepSummary = 'Standby — menunggu konfirmasi sinergi M15 + 6-TF/Struktur';
  }

  // 3. Agent 3: Order Block Executor (prioritaskan OB segar & masih dalam jangkauan struktur aktif <= 3.25x ATR)
  let obDetected = false;
  let obSide: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  let obLow: number | null = null;
  let obHigh: number | null = null;
  let obRetesting = false;
  let obSummary = 'Memindai Order Block M15...';

  if (bias === 'BUY' || bias === 'SELL') {
    const maxRelevantObDistUsd = safeAtr * 3.25;
    let fallbackDistantOb: { side: 'BULLISH' | 'BEARISH'; low: number; high: number } | null = null;

    const findOb = (minImpulseMult: number, minIndex: number) => {
      for (let i = recent.length - 3; i >= minIndex; i--) {
        const candle = recent[i];
        const next1 = recent[i + 1];
        const next2 = recent[i + 2];
        const impulseBody =
          Math.abs(next1.close - next1.open) + Math.abs(next2.close - next2.open) * 0.5;
        if (bias === 'BUY') {
          const isBearishOrigin = candle.close <= candle.open;
          const isBullDisplacement =
            next1.close > next1.open &&
            next1.close > candle.high &&
            impulseBody >= safeAtr * minImpulseMult;
          if (isBearishOrigin && isBullDisplacement) {
            const brokenLater = recent
              .slice(i + 2)
              .some((later) => later.close < candle.low - safeAtr * 0.15);
            if (brokenLater) continue;
            const distFromSpot = Math.max(0, spotPrice - candle.low);
            const candidate = {
              side: 'BULLISH' as const,
              low: Number(candle.low.toFixed(2)),
              high: Number(candle.high.toFixed(2)),
            };
            if (distFromSpot <= maxRelevantObDistUsd) {
              return candidate;
            }
            if (!fallbackDistantOb) fallbackDistantOb = candidate;
          }
        } else {
          const isBullishOrigin = candle.close >= candle.open;
          const isBearDisplacement =
            next1.close < next1.open &&
            next1.close < candle.low &&
            impulseBody >= safeAtr * minImpulseMult;
          if (isBullishOrigin && isBearDisplacement) {
            const brokenLater = recent
              .slice(i + 2)
              .some((later) => later.close > candle.high + safeAtr * 0.15);
            if (brokenLater) continue;
            const distFromSpot = Math.max(0, candle.high - spotPrice);
            const candidate = {
              side: 'BEARISH' as const,
              low: Number(candle.low.toFixed(2)),
              high: Number(candle.high.toFixed(2)),
            };
            if (distFromSpot <= maxRelevantObDistUsd) {
              return candidate;
            }
            if (!fallbackDistantOb) fallbackDistantOb = candidate;
          }
        }
      }
      return null;
    };

    const matchedOb =
      findOb(0.7, 2) ||
      findOb(0.45, Math.max(2, recent.length - 14)) ||
      fallbackDistantOb;

    if (matchedOb) {
      obDetected = true;
      obSide = matchedOb.side;
      obLow = matchedOb.low;
      obHigh = matchedOb.high;
    }

    if (obDetected && obLow !== null && obHigh !== null) {
      const pad = Math.min(0.65, Math.max(0.18, safeAtr * 0.12));
      obRetesting = spotPrice >= obLow - pad && spotPrice <= obHigh + pad;
      obSummary = obRetesting
        ? `RETEST ${obSide} OB M15 [$${obLow.toFixed(2)}–$${obHigh.toFixed(2)}] aktif!`
        : `${obSide} OB M15 [$${obLow.toFixed(2)}–$${obHigh.toFixed(2)}] · menunggu retest`;
    } else {
      obSummary = `Belum ada ${bias === 'BUY' ? 'Bullish' : 'Bearish'} OB M15 pasca displacement`;
    }
  } else {
    obSummary = 'Standby — menunggu arah sinergi Intraday M15';
  }

  // 4. Agent 4: Fair Value Gap (FVG / iFVG) Sniper (hanya FVG aktif yang belum dijebol/diinvalidasi & dalam jangkauan struktur)
  let fvgDetected = false;
  let fvgSide: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  let fvgLow: number | null = null;
  let fvgHigh: number | null = null;
  let fvgTapped = false;
  let fvgSummary = 'Memindai Fair Value Gap (FVG/iFVG) M15...';

  if (bias === 'BUY' || bias === 'SELL') {
    const minGapUsd = Math.max(0.18, safeAtr * 0.12);
    const maxRelevantFvgDistUsd = safeAtr * 3.25;
    let fallbackDistantFvg: { side: 'BULLISH' | 'BEARISH'; low: number; high: number } | null = null;

    for (let i = recent.length - 1; i >= 2; i--) {
      const c1 = recent[i - 2];
      const c2 = recent[i - 1];
      const c3 = recent[i];
      const c2Body = Math.abs(c2.close - c2.open);
      if (bias === 'BUY') {
        const gap = c3.low - c1.high;
        if (gap >= minGapUsd && c2.close > c2.open && c2Body >= safeAtr * 0.45) {
          const lowVal = Number(c1.high.toFixed(2));
          const highVal = Number(c3.low.toFixed(2));
          const brokenLater = recent
            .slice(i + 1)
            .some((later) => later.close < lowVal - safeAtr * 0.12);
          if (brokenLater) continue;
          const distFromSpot = Math.max(0, spotPrice - lowVal);
          const candidate = { side: 'BULLISH' as const, low: lowVal, high: highVal };
          if (distFromSpot <= maxRelevantFvgDistUsd) {
            fvgDetected = true;
            fvgSide = candidate.side;
            fvgLow = candidate.low;
            fvgHigh = candidate.high;
            break;
          }
          if (!fallbackDistantFvg) fallbackDistantFvg = candidate;
        }
      } else {
        const gap = c1.low - c3.high;
        if (gap >= minGapUsd && c2.close < c2.open && c2Body >= safeAtr * 0.45) {
          const lowVal = Number(c3.high.toFixed(2));
          const highVal = Number(c1.low.toFixed(2));
          const brokenLater = recent
            .slice(i + 1)
            .some((later) => later.close > highVal + safeAtr * 0.12);
          if (brokenLater) continue;
          const distFromSpot = Math.max(0, highVal - spotPrice);
          const candidate = { side: 'BEARISH' as const, low: lowVal, high: highVal };
          if (distFromSpot <= maxRelevantFvgDistUsd) {
            fvgDetected = true;
            fvgSide = candidate.side;
            fvgLow = candidate.low;
            fvgHigh = candidate.high;
            break;
          }
          if (!fallbackDistantFvg) fallbackDistantFvg = candidate;
        }
      }
    }
    if (!fvgDetected && fallbackDistantFvg) {
      fvgDetected = true;
      fvgSide = fallbackDistantFvg.side;
      fvgLow = fallbackDistantFvg.low;
      fvgHigh = fallbackDistantFvg.high;
    }
    if (fvgDetected && fvgLow !== null && fvgHigh !== null) {
      const pad = Math.min(0.65, Math.max(0.18, safeAtr * 0.12));
      fvgTapped = spotPrice >= fvgLow - pad && spotPrice <= fvgHigh + pad;
      fvgSummary = fvgTapped
        ? `TAP ${fvgSide} FVG M15 [$${fvgLow.toFixed(2)}–$${fvgHigh.toFixed(2)}] siap eksekusi!`
        : `${fvgSide} FVG M15 [$${fvgLow.toFixed(2)}–$${fvgHigh.toFixed(2)}] terbuka`;
    } else {
      fvgSummary = `Belum ada ${bias === 'BUY' ? 'Bullish' : 'Bearish'} FVG M15 terbuka`;
    }
  } else {
    fvgSummary = 'Standby — menunggu arah sinergi Intraday M15';
  }

  // 5. Agent 5: OTE (Discount/Premium 61.8–79%) & Session Killzone Specialist
  const inSweetOte = retracementForBias >= 58 && retracementForBias <= 82;
  const inDirectionalHalf =
    (bias === 'BUY' && zone === 'DISCOUNT') || (bias === 'SELL' && zone === 'PREMIUM');
  const inOteZone = bias !== 'NEUTRAL' && (inSweetOte || inDirectionalHalf);
  const oteSummary =
    bias === 'NEUTRAL'
      ? `Sesi ${killzoneLabel} · menunggu arah Intraday M15`
      : inSweetOte
        ? `OTE Optimal ${retracementForBias.toFixed(1)}% (${zone}) · ${killzoneLabel}`
        : inDirectionalHalf
          ? `Zona ${zone} (${retracementForBias.toFixed(1)}%) searah ${bias} · ${killzoneLabel}`
          : `Harga di luar ${bias === 'BUY' ? 'Discount' : 'Premium'} (${retracementForBias.toFixed(1)}%) · tunggu pullback`;

  // Structured ICT Confluence Score (0..100)
  let score = 0;
  const setupTags: string[] = [];
  if (bias !== 'NEUTRAL') {
    score += 24; // Agent 1: Verified Intraday Synergy Bias
    if (sweepDetected && mssConfirmed) {
      score += 24;
      setupTags.push('Sweep+MSS');
    } else if (sweepDetected || mssConfirmed) {
      score += 14;
      setupTags.push(sweepDetected ? 'Sweep' : 'MSS');
    }
    if (obDetected && obRetesting) {
      score += 22;
      setupTags.push('OB-Retest');
    } else if (obDetected) {
      score += 8;
    }
    if (fvgDetected && fvgTapped) {
      score += 20;
      setupTags.push('FVG-Tap');
    } else if (fvgDetected) {
      score += 8;
    }
    if (inSweetOte) {
      score += 18;
      setupTags.push('OTE');
    } else if (inDirectionalHalf) {
      score += 10;
      setupTags.push(zone === 'DISCOUNT' ? 'Discount' : 'Premium');
    }
    if (killzoneActive) {
      score += 8;
      setupTags.push('Killzone');
    }
  }
  const confluenceScore = Math.min(100, score);
  const setupSummary =
    setupTags.length > 0
      ? `${bias} Intraday M15 [${setupTags.join(' + ')}]`
      : `${bias} Intraday M15 Scanning`;

  return {
    dealingRange,
    sweepMss: {
      detected: sweepDetected,
      type: sweepType,
      levelPrice: sweepLevel,
      sweepExtremePrice,
      mssConfirmed,
      summary: sweepSummary,
    },
    orderBlock: {
      detected: obDetected,
      side: obSide,
      low: obLow,
      high: obHigh,
      retesting: obRetesting,
      summary: obSummary,
    },
    fvg: {
      detected: fvgDetected,
      side: fvgSide,
      low: fvgLow,
      high: fvgHigh,
      tapped: fvgTapped,
      summary: fvgSummary,
    },
    ote: {
      inZone: inOteZone,
      inSweetOte,
      retracementPct: retracementForBias,
      killzoneAligned: killzoneActive,
      summary: oteSummary,
    },
    confluenceScore,
    setupSummary,
  };
}

export interface DynamicRrHysteresisState {
  lastStableRrRatio: number | null;
  lastStableAvgRange20Usd: number | null;
  rrCandidateRatio: number | null;
  rrCandidateCandleSec: number;
  rrCandidateConfirmCount: number;
}

export interface CalculateDynamicRrResult {
  rrRatio: number;
  tpDistanceUsd: number;
  avgRange20Usd: number;
  sessionTpCapUsd: number;
  rrMode: 'EXPANSION_2X_PLUS' | 'ADAPTIVE_CAPPED' | 'HYSTERESIS_HELD' | 'BLOCKED_SAFETY_FLOOR';
  rrHysteresisHeld: boolean;
  rrSafetyFloorBlocked: boolean;
  rrRationale: string;
  nextHysteresisState: DynamicRrHysteresisState;
}

const RR_SAFETY_FLOOR = 1.2;
const RR_HYSTERESIS_DELTA_THRESHOLD = 0.15;
const RR_HYSTERESIS_CONFIRM_CANDLES = 2;

/**
 * Dynamic RR Calculator for Tim ICT Ring Squad (Agent 6):
 * 1. Safety Floor Absolut 1.2x: jika 1.2x SL > 80% rata-rata range 20 candle M15 -> BLOKIR ENTRY ICT sepenuhnya.
 * 2. Session-Aware Cap: Asia ($10–$12) vs London/NewYork/Overlap ($15–$20), jaga RR 2.0x+ saat ekspansi London/NY.
 * 3. Hysteresis Anti-Flicker: jangan ubah RR dari level stabil kecuali perubahan range > 15% DAN bertahan >= 2 candle M15.
 */
export function calculateDynamicRR(params: {
  slDistanceUsd: number;
  atrM15: number;
  m15Bars?: RingOhlcBar[];
  avgRange20UsdOverride?: number;
  activeSession?: string;
  momentumPhase?: MomentumPhase;
  adxM15?: number;
  latestCandleSec?: number;
  hysteresisState?: DynamicRrHysteresisState;
}): CalculateDynamicRrResult {
  const safeSl = Math.max(0.5, Number(params.slDistanceUsd) || 1.5);
  const safeAtr = Math.max(0.8, Number(params.atrM15) || 2.5);
  const bars20 = Array.isArray(params.m15Bars) ? params.m15Bars.slice(-20) : [];

  let avgRange20Usd: number;
  if (
    typeof params.avgRange20UsdOverride === 'number' &&
    Number.isFinite(params.avgRange20UsdOverride) &&
    params.avgRange20UsdOverride > 0
  ) {
    avgRange20Usd = Number(params.avgRange20UsdOverride.toFixed(2));
  } else if (bars20.length > 0) {
    const sumRange = bars20.reduce((acc, b) => acc + Math.max(0, Number(b.high) - Number(b.low)), 0);
    avgRange20Usd = Number(Math.max(1.0, sumRange / bars20.length).toFixed(2));
  } else {
    avgRange20Usd = Number(Math.max(2.0, safeAtr * 1.15).toFixed(2));
  }

  const latestCandleSec =
    typeof params.latestCandleSec === 'number' && Number.isFinite(params.latestCandleSec)
      ? Math.floor(params.latestCandleSec)
      : bars20.length > 0 && typeof bars20[bars20.length - 1].timeSec === 'number'
        ? Math.floor(bars20[bars20.length - 1].timeSec!)
        : Math.floor(Date.now() / (15 * 60_000)) * (15 * 60);

  const sessionLower = String(params.activeSession || '').toLowerCase();
  const isAsiaSession =
    sessionLower.includes('asia') ||
    sessionLower.includes('tokyo') ||
    sessionLower.includes('sydney');

  const maxRangeCapacityUsd = Number((avgRange20Usd * 0.8).toFixed(2));
  const sessionTpCapUsd = isAsiaSession
    ? Number(Math.max(10, Math.min(12, maxRangeCapacityUsd)).toFixed(2))
    : Number(Math.max(15, Math.min(20, maxRangeCapacityUsd)).toFixed(2));

  const prevHyst: DynamicRrHysteresisState = params.hysteresisState ?? {
    lastStableRrRatio: null,
    lastStableAvgRange20Usd: null,
    rrCandidateRatio: null,
    rrCandidateCandleSec: 0,
    rrCandidateConfirmCount: 0,
  };

  // 1. SAFETY FLOOR ABSOLUT 1.2x (selalu diprioritaskan sebelum hysteresis — nol entry dengan RR < 1.2x)
  const minFloorTpUsd = Number((safeSl * RR_SAFETY_FLOOR).toFixed(2));
  if (minFloorTpUsd > maxRangeCapacityUsd) {
    const infeasibleRr = Number(Math.max(0.1, maxRangeCapacityUsd / safeSl).toFixed(2));
    return {
      rrRatio: infeasibleRr,
      tpDistanceUsd: maxRangeCapacityUsd,
      avgRange20Usd,
      sessionTpCapUsd,
      rrMode: 'BLOCKED_SAFETY_FLOOR',
      rrHysteresisHeld: false,
      rrSafetyFloorBlocked: true,
      rrRationale: `RR_BELOW_SAFETY_FLOOR: 1.2× SL ($${minFloorTpUsd.toFixed(2)}) > 80% AvgRange20 M15 ($${maxRangeCapacityUsd.toFixed(2)} dari $${avgRange20Usd.toFixed(2)}) — pasar terlalu sempit, entry ICT DIBLOKIR.`,
      nextHysteresisState: { ...prevHyst },
    };
  }

  // 2. Hitung Raw Target RR Adaptif sesuai kapasitas range 80% & Session-Aware TP Cap
  const effectiveTpCeilingUsd = Math.min(maxRangeCapacityUsd, sessionTpCapUsd);
  const adxM15 = Number(params.adxM15) || 0;
  const isExpansionMajor = !isAsiaSession && params.momentumPhase === 'EXPANSION';

  let rawCandidateRr = RR_RATIO;
  let rawMode: 'EXPANSION_2X_PLUS' | 'ADAPTIVE_CAPPED' = 'EXPANSION_2X_PLUS';

  if (safeSl * 2.0 <= effectiveTpCeilingUsd) {
    if (isExpansionMajor && adxM15 >= 40 && safeSl * 2.2 <= effectiveTpCeilingUsd) {
      rawCandidateRr = 2.2;
    } else {
      rawCandidateRr = 2.0;
    }
    rawMode = 'EXPANSION_2X_PLUS';
  } else {
    const rawFeasible = Math.floor((effectiveTpCeilingUsd / safeSl) * 10) / 10;
    if (isAsiaSession) {
      // Sesi Asia: turunkan adaptif ke 1.5x (atau floor 1.2x) dengan cap $10–$12
      rawCandidateRr = rawFeasible >= 1.5 ? 1.5 : Math.max(RR_SAFETY_FLOOR, rawFeasible);
    } else {
      // Sesi London / NY / Overlap: turunkan adaptif (mis. 1.8x / 1.5x) sesuai cap $15–$20
      rawCandidateRr = Math.max(RR_SAFETY_FLOOR, Math.min(1.9, rawFeasible));
    }
    rawCandidateRr = Number(rawCandidateRr.toFixed(2));
    rawMode = 'ADAPTIVE_CAPPED';
  }

  // 3. Hysteresis Anti-Flicker: jangan ubah RR stabil kecuali ΔRange > 15% DAN bertahan >= 2 candle M15
  let finalRr = rawCandidateRr;
  let finalMode: CalculateDynamicRrResult['rrMode'] = rawMode;
  let rrHysteresisHeld = false;
  let nextHysteresisState: DynamicRrHysteresisState;
  let rrRationale = '';

  const hasPrevStable =
    prevHyst.lastStableRrRatio !== null &&
    prevHyst.lastStableAvgRange20Usd !== null &&
    prevHyst.lastStableAvgRange20Usd > 0;

  if (!hasPrevStable) {
    nextHysteresisState = {
      lastStableRrRatio: finalRr,
      lastStableAvgRange20Usd: avgRange20Usd,
      rrCandidateRatio: null,
      rrCandidateCandleSec: 0,
      rrCandidateConfirmCount: 0,
    };
    rrRationale =
      rawMode === 'EXPANSION_2X_PLUS'
        ? `Dynamic RR ${finalRr.toFixed(1)}× (${isAsiaSession ? 'Asia' : params.activeSession || 'Major'} · Cap $${sessionTpCapUsd.toFixed(2)} · 80% AvgRange20 $${maxRangeCapacityUsd.toFixed(2)}).`
        : `Dynamic RR Adaptif ${finalRr.toFixed(1)}× (2.0× melampaui batas $${effectiveTpCeilingUsd.toFixed(2)} · Cap ${isAsiaSession ? 'Asia $10–$12' : 'Major $15–$20'}).`;
  } else if (Math.abs(rawCandidateRr - prevHyst.lastStableRrRatio!) < 0.05) {
    finalRr = prevHyst.lastStableRrRatio!;
    nextHysteresisState = {
      lastStableRrRatio: finalRr,
      lastStableAvgRange20Usd: prevHyst.lastStableAvgRange20Usd,
      rrCandidateRatio: null,
      rrCandidateCandleSec: 0,
      rrCandidateConfirmCount: 0,
    };
    rrRationale = `Dynamic RR stabil ${finalRr.toFixed(1)}× (AvgRange20 $${avgRange20Usd.toFixed(2)} · Cap $${sessionTpCapUsd.toFixed(2)}).`;
  } else {
    const prevStableRr = prevHyst.lastStableRrRatio!;
    const prevStableRange = prevHyst.lastStableAvgRange20Usd!;
    const rangeDeltaPct = Math.abs(avgRange20Usd - prevStableRange) / prevStableRange;

    if (rangeDeltaPct <= RR_HYSTERESIS_DELTA_THRESHOLD) {
      finalRr = prevStableRr;
      finalMode = 'HYSTERESIS_HELD';
      rrHysteresisHeld = true;
      nextHysteresisState = {
        lastStableRrRatio: prevStableRr,
        lastStableAvgRange20Usd: prevStableRange,
        rrCandidateRatio: null,
        rrCandidateCandleSec: 0,
        rrCandidateConfirmCount: 0,
      };
      rrRationale = `Hysteresis Hold RR ${finalRr.toFixed(1)}× (ΔRange ${(rangeDeltaPct * 100).toFixed(1)}% ≤ 15% dari baseline $${prevStableRange.toFixed(2)} — cegah flicker).`;
    } else {
      const sameShiftDir =
        prevHyst.rrCandidateRatio !== null &&
        Math.sign(rawCandidateRr - prevStableRr) === Math.sign(prevHyst.rrCandidateRatio - prevStableRr);
      let nextConfirmCount = 1;
      if (sameShiftDir) {
        nextConfirmCount =
          latestCandleSec !== prevHyst.rrCandidateCandleSec
            ? prevHyst.rrCandidateConfirmCount + 1
            : Math.max(1, prevHyst.rrCandidateConfirmCount);
      }

      if (nextConfirmCount >= RR_HYSTERESIS_CONFIRM_CANDLES) {
        finalRr = rawCandidateRr;
        finalMode = rawMode;
        rrHysteresisHeld = false;
        nextHysteresisState = {
          lastStableRrRatio: finalRr,
          lastStableAvgRange20Usd: avgRange20Usd,
          rrCandidateRatio: null,
          rrCandidateCandleSec: 0,
          rrCandidateConfirmCount: 0,
        };
        rrRationale = `Dynamic RR beralih ke ${finalRr.toFixed(1)}× (ΔRange ${(rangeDeltaPct * 100).toFixed(1)}% > 15% terkonfirmasi ${nextConfirmCount} candle M15 · Cap $${sessionTpCapUsd.toFixed(2)}).`;
      } else {
        finalRr = prevStableRr;
        finalMode = 'HYSTERESIS_HELD';
        rrHysteresisHeld = true;
        nextHysteresisState = {
          lastStableRrRatio: prevStableRr,
          lastStableAvgRange20Usd: prevStableRange,
          rrCandidateRatio: rawCandidateRr,
          rrCandidateCandleSec: latestCandleSec,
          rrCandidateConfirmCount: nextConfirmCount,
        };
        rrRationale = `Hysteresis Hold RR ${finalRr.toFixed(1)}× (ΔRange ${(rangeDeltaPct * 100).toFixed(1)}% > 15% baru ${nextConfirmCount}/${RR_HYSTERESIS_CONFIRM_CANDLES} candle M15 — kandidat ${rawCandidateRr.toFixed(1)}× ditahan cegah flicker).`;
      }
    }
  }

  let tpDistanceUsd = Number((safeSl * finalRr).toFixed(2));
  if (finalMode === 'ADAPTIVE_CAPPED' && tpDistanceUsd > effectiveTpCeilingUsd && effectiveTpCeilingUsd >= minFloorTpUsd) {
    tpDistanceUsd = Number(effectiveTpCeilingUsd.toFixed(2));
    finalRr = Number(Math.max(RR_SAFETY_FLOOR, tpDistanceUsd / safeSl).toFixed(2));
  }

  return {
    rrRatio: finalRr,
    tpDistanceUsd,
    avgRange20Usd,
    sessionTpCapUsd,
    rrMode: finalMode,
    rrHysteresisHeld,
    rrSafetyFloorBlocked: false,
    rrRationale,
    nextHysteresisState,
  };
}

/**
 * Dynamic Structural SL + Adaptive Dynamic RR (Safety Floor 1.2x + Hysteresis + Session Cap) + Risk-Stabilized Auto-Lot Plan (Agent 6 Validation)
 * Anchor priority:
 *  - Standar: Swing Sweep -> Order Block -> FVG
 *  - Anchor Relaxation (ADX M15 > 35 & EXPANSION) / Expansion Override OTE (35–50%): (Sweep OR OB OR FVG)
 * Buffer: (0.25 x ATR M15 + $0.22 fixed spread)
 */
export function buildDynamicStructuralRiskPlan(params: {
  bias: RingSquadBiasDirection;
  bid: number;
  ask: number;
  atrM15: number;
  scaleLevel: number;
  ict: ReturnType<typeof analyzeM15IctStructure>;
  marketStructure?: MarketStructureSnapshot | null;
  hasValidStructureAndConfluence: boolean;
  activeTrade: RingSquadActiveTrade | null;
  adxM15: number;
  plusDiM15: number;
  minusDiM15: number;
  momentumPhase?: MomentumPhase;
  m15Bars?: RingOhlcBar[];
  activeSession?: string;
  expansionOverrideOteActive?: boolean;
  htfContext?: HtfContextGuardSnapshot | null;
  hysteresisState?: DynamicRrHysteresisState;
  onUpdateHysteresisState?: (next: DynamicRrHysteresisState) => void;
}): RingSquadDynamicRiskPlan {
  const {
    bias,
    bid,
    ask,
    atrM15,
    scaleLevel,
    ict,
    marketStructure,
    hasValidStructureAndConfluence,
    activeTrade,
    adxM15,
    plusDiM15,
    minusDiM15,
    momentumPhase,
    m15Bars,
    activeSession,
    expansionOverrideOteActive = false,
    htfContext,
    hysteresisState,
    onUpdateHysteresisState,
  } = params;
  const safeAtr = Math.max(0.8, Number(atrM15) || 2.5);
  const bufferUsd = Number((0.25 * safeAtr + FIXED_SPREAD_USD).toFixed(2));
  const minAtrPureUsd = Number((0.5 * safeAtr).toFixed(2));
  const minAtrSlUsd = Number((0.5 * safeAtr + FIXED_SPREAD_USD).toFixed(2));
  const maxAtrSlUsd = Number((1.5 * safeAtr).toFixed(2));
  const maxCappableRawUsd = Number((MAX_CAPPABLE_SL_ATR_MULT * safeAtr).toFixed(2));
  const targetRiskUsd = Number((BASE_RISK_USD_PER_LEVEL * Math.max(1, scaleLevel)).toFixed(2));

  const entryRef = bias === 'BUY' ? (ask || bid) : bias === 'SELL' ? (bid || ask) : (bid + ask) / 2;
  const anchorRelaxationActive = Boolean(adxM15 > 35 && momentumPhase === 'EXPANSION');

  let anchorType: RingSquadSlAnchorType = 'NONE';
  let anchorPrice: number | null = null;

  if ((bias === 'BUY' || bias === 'SELL') && entryRef > 0) {
    const isProtective = (price: number | null | undefined): price is number =>
      price !== null &&
      price !== undefined &&
      Number.isFinite(price) &&
      ((bias === 'BUY' && price < entryRef) || (bias === 'SELL' && price > entryRef));

    const sweepCandidate = ict.sweepMss.detected
      ? ict.sweepMss.sweepExtremePrice ?? ict.sweepMss.levelPrice
      : null;
    const obCandidate = ict.orderBlock.detected
      ? bias === 'BUY'
        ? ict.orderBlock.low
        : ict.orderBlock.high
      : null;
    const fvgCandidate = ict.fvg.detected
      ? bias === 'BUY'
        ? ict.fvg.low
        : ict.fvg.high
      : null;

    if (anchorRelaxationActive || expansionOverrideOteActive) {
      // Anchor Relaxation (ADX M15 > 35 & EXPANSION): (Sweep OR OB OR FVG) — FVG/OB tunggal valid langsung menjadi anchor Grade A
      const relaxedCandidates: Array<{
        type: RingSquadSlAnchorType;
        price: number;
        slDist: number;
        inIdealBand: boolean;
        priorityWeight: number;
      }> = [];
      const addRelaxed = (type: RingSquadSlAnchorType, rawPrice: number | null | undefined, priorityWeight: number) => {
        if (!isProtective(rawPrice)) return;
        const price = Number(rawPrice.toFixed(2));
        const slDist = Number(
          Math.max(0.05, bias === 'BUY' ? entryRef - (price - bufferUsd) : price + bufferUsd - entryRef).toFixed(2)
        );
        const inIdealBand = slDist >= minAtrPureUsd && slDist <= maxAtrSlUsd;
        relaxedCandidates.push({ type, price, slDist, inIdealBand, priorityWeight });
      };

      // Saat Expansion Override OTE (35–50%) aktif, prioritaskan FVG/OB fresh di area tersebut sebagai anchor SL alternatif
      if (expansionOverrideOteActive) {
        addRelaxed('FVG', fvgCandidate, ict.fvg.tapped ? 1 : 2);
        addRelaxed('OB', obCandidate, ict.orderBlock.retesting ? 1 : 2);
        addRelaxed('SWEEP', sweepCandidate, 3);
      } else {
        addRelaxed('FVG', fvgCandidate, ict.fvg.tapped ? 1 : 2);
        addRelaxed('OB', obCandidate, ict.orderBlock.retesting ? 1 : 2);
        addRelaxed('SWEEP', sweepCandidate, 2);
      }

      if (relaxedCandidates.length > 0) {
        relaxedCandidates.sort((a, b) => {
          if (a.inIdealBand !== b.inIdealBand) return a.inIdealBand ? -1 : 1;
          if (a.priorityWeight !== b.priorityWeight) return a.priorityWeight - b.priorityWeight;
          return a.slDist - b.slDist;
        });
        anchorType = relaxedCandidates[0].type;
        anchorPrice = relaxedCandidates[0].price;
      }
    } else {
      // Mode Standar: Prioritas Hierarki Sweep -> Order Block -> FVG
      if (isProtective(sweepCandidate)) {
        anchorType = 'SWEEP';
        anchorPrice = Number(sweepCandidate.toFixed(2));
      }
      if (anchorType === 'NONE' && isProtective(obCandidate)) {
        anchorType = 'OB';
        anchorPrice = Number(obCandidate.toFixed(2));
      }
      if (anchorType === 'NONE' && isProtective(fvgCandidate)) {
        anchorType = 'FVG';
        anchorPrice = Number(fvgCandidate.toFixed(2));
      }
    }
  }

  let rawSlDistanceUsd = Number((0.85 * safeAtr + FIXED_SPREAD_USD).toFixed(2));
  let slDistanceUsd = rawSlDistanceUsd;
  let slValidationStatus: RingSquadSlValidationStatus = 'NO_ANCHOR';
  let slValidationNote = anchorRelaxationActive
    ? `Menunggu anchor struktur M15 (Relaksasi ADX>35 EXPANSION: Sweep / OB / FVG) · Estimasi SL $${slDistanceUsd.toFixed(2)}.`
    : `Menunggu anchor struktur M15 (Prioritas: Sweep → OB → FVG) · Estimasi SL $${slDistanceUsd.toFixed(2)}.`;
  let cappedFromRawSlUsd: number | undefined;
  let adjustedAnchorLabel: string | null = null;

  if (anchorType !== 'NONE' && anchorPrice !== null && entryRef > 0) {
    const rawDist =
      bias === 'BUY'
        ? entryRef - (anchorPrice - bufferUsd)
        : anchorPrice + bufferUsd - entryRef;
    rawSlDistanceUsd = Number(Math.max(0.05, rawDist).toFixed(2));

    if (rawSlDistanceUsd < minAtrPureUsd) {
      slDistanceUsd = minAtrSlUsd;
      slValidationStatus = 'WIDENED_MIN_ATR';
      slValidationNote = `Anchor ${anchorType}${anchorRelaxationActive ? ' [Relaksasi]' : ''} ($${anchorPrice.toFixed(2)}) jarak awal $${rawSlDistanceUsd.toFixed(2)} < 0.5× ATR ($${minAtrPureUsd.toFixed(2)}) → A6 lebarkan ke min $${slDistanceUsd.toFixed(2)} (0.5× ATR + $0.22).`;
    } else if (rawSlDistanceUsd > maxAtrSlUsd) {
      // Cari struktur/zona protektif terdekat yang valid dalam rentang [0.5x ATR, 1.5x ATR] sebelum cap langsung ke 1.5x ATR
      const nearerCandidates: Array<{ label: string; price: number; slDist: number }> = [];
      const pushCandidate = (label: string, price: number | null | undefined) => {
        if (price === null || price === undefined || !Number.isFinite(price) || price <= 0) return;
        const onProtectiveSide = bias === 'BUY' ? price < entryRef : price > entryRef;
        if (!onProtectiveSide) return;
        const d = Number(
          (bias === 'BUY' ? entryRef - (price - bufferUsd) : price + bufferUsd - entryRef).toFixed(2)
        );
        if (d >= minAtrPureUsd && d <= maxAtrSlUsd) {
          nearerCandidates.push({ label, price: Number(price.toFixed(2)), slDist: d });
        }
      };

      if (anchorType !== 'OB' && ict.orderBlock.detected) {
        pushCandidate('OB M15', bias === 'BUY' ? ict.orderBlock.low : ict.orderBlock.high);
      }
      if (anchorType !== 'FVG' && ict.fvg.detected) {
        pushCandidate('FVG M15', bias === 'BUY' ? ict.fvg.low : ict.fvg.high);
      }
      if (bias === 'BUY' && marketStructure?.nearestDemandZone) {
        pushCandidate(
          `Zona ${marketStructure.nearestDemandZone.kind}`,
          marketStructure.nearestDemandZone.zoneLow
        );
      } else if (bias === 'SELL' && marketStructure?.nearestSupplyZone) {
        pushCandidate(
          `Zona ${marketStructure.nearestSupplyZone.kind}`,
          marketStructure.nearestSupplyZone.zoneHigh
        );
      }
      const m15Protected = marketStructure?.timeframes?.M15?.protectedLevelPrice;
      if (m15Protected) {
        pushCandidate('Protected Swing M15', m15Protected);
      }

      nearerCandidates.sort((a, b) => b.slDist - a.slDist); // Pilih struktur valid terdalam yang masih <= 1.5x ATR agar tetap protektif
      const bestNearer = nearerCandidates[0] || null;

      if (hasValidStructureAndConfluence && bestNearer) {
        cappedFromRawSlUsd = rawSlDistanceUsd;
        adjustedAnchorLabel = `${bestNearer.label} ($${bestNearer.price.toFixed(2)})`;
        slDistanceUsd = bestNearer.slDist;
        slValidationStatus = 'CAPPED_MAX_ATR';
        slValidationNote = `CAPPED A6: Anchor ${anchorType} ($${anchorPrice.toFixed(2)}) jarak $${rawSlDistanceUsd.toFixed(2)} > 1.5× ATR → disesuaikan ke struktur terdekat ${bestNearer.label} ($${bestNearer.price.toFixed(2)} · SL $${slDistanceUsd.toFixed(2)} / ${(slDistanceUsd / safeAtr).toFixed(2)}× ATR).`;
      } else if (hasValidStructureAndConfluence && rawSlDistanceUsd <= maxCappableRawUsd) {
        cappedFromRawSlUsd = rawSlDistanceUsd;
        adjustedAnchorLabel = `Cap Plafon 1.50× ATR ($${maxAtrSlUsd.toFixed(2)})`;
        slDistanceUsd = maxAtrSlUsd;
        slValidationStatus = 'CAPPED_MAX_ATR';
        slValidationNote = `CAPPED A6: Anchor ${anchorType} ($${anchorPrice.toFixed(2)}) jarak awal $${rawSlDistanceUsd.toFixed(2)} > 1.5× ATR → dibatasi ke plafon $${slDistanceUsd.toFixed(2)} (1.50× ATR M15 · Auto-Lot terukur).`;
      } else {
        slDistanceUsd = rawSlDistanceUsd;
        slValidationStatus = 'REJECTED_MAX_ATR';
        slValidationNote = `REJECTED A6: Anchor ${anchorType} ($${anchorPrice.toFixed(2)}) + buffer menghasilkan SL $${rawSlDistanceUsd.toFixed(2)} > batas aman (${hasValidStructureAndConfluence ? `>${MAX_CAPPABLE_SL_ATR_MULT.toFixed(2)}× ATR` : 'struktur/konfluensi belum valid'}).`;
      }
    } else {
      slDistanceUsd = rawSlDistanceUsd;
      slValidationStatus = 'VALID';
      slValidationNote = `VALID A6: Anchor ${anchorType}${anchorRelaxationActive ? ' [Relaksasi EXPANSION]' : ''} ($${anchorPrice.toFixed(2)}) + buffer $${bufferUsd.toFixed(2)} → SL $${slDistanceUsd.toFixed(2)} (${(slDistanceUsd / safeAtr).toFixed(2)}× ATR M15).`;
    }
  }

  // Dynamic RR (Safety Floor 1.2x + Hysteresis Anti-Flicker + Session-Aware Cap)
  const dynamicRr = calculateDynamicRR({
    slDistanceUsd,
    atrM15: safeAtr,
    m15Bars,
    activeSession,
    momentumPhase,
    adxM15,
    hysteresisState,
  });
  if (onUpdateHysteresisState) {
    onUpdateHysteresisState(dynamicRr.nextHysteresisState);
  }

  const tpDistanceUsd = dynamicRr.tpDistanceUsd;
  const slToAtrRatio = Number((slDistanceUsd / safeAtr).toFixed(2));
  const calculatedLot = computeRiskStabilizedLot(targetRiskUsd, slDistanceUsd);
  if (dynamicRr.rrSafetyFloorBlocked) {
    slValidationNote = `${dynamicRr.rrRationale} (${slValidationNote})`;
  }

  // Early Cut signal evaluation on active position: +DI/-DI M15 crosses against position with ADX > 22
  let earlyCutSignalActive = false;
  let earlyCutSummary = `Siaga Early Cut: potong awal bila +DI/-DI M15 berbalik melawan posisi dengan ADX > ${EARLY_CUT_ADX_THRESHOLD}.`;
  if (activeTrade) {
    const diReversedAgainstPos =
      (activeTrade.direction === 'BUY' && minusDiM15 > plusDiM15) ||
      (activeTrade.direction === 'SELL' && plusDiM15 > minusDiM15);
    if (diReversedAgainstPos && adxM15 > EARLY_CUT_ADX_THRESHOLD) {
      earlyCutSignalActive = true;
      earlyCutSummary = `SINYAL EARLY CUT AKTIF: ${activeTrade.direction} dilawan cross DI M15 (+DI ${plusDiM15.toFixed(1)} vs -DI ${minusDiM15.toFixed(1)}) dengan ADX ${adxM15.toFixed(1)} > ${EARLY_CUT_ADX_THRESHOLD}.`;
    } else {
      earlyCutSummary = `Monitor ${activeTrade.direction}: +DI ${plusDiM15.toFixed(1)} / -DI ${minusDiM15.toFixed(1)} · ADX ${adxM15.toFixed(1)} (Early Cut aktif jika cross lawan & ADX > ${EARLY_CUT_ADX_THRESHOLD}).`;
    }
  }

  // Passive Weekly Key Levels reference for TP target awareness / SL invalidation context (NEVER gates ICT entry)
  const w1Supports = htfContext?.weeklyKeyLevels?.support ?? [];
  const w1Resistances = htfContext?.weeklyKeyLevels?.resistance ?? [];
  const nearestW1ResDist =
    entryRef > 0 && w1Resistances.length > 0
      ? Number(Math.max(0, w1Resistances[0] - entryRef).toFixed(2))
      : null;
  const nearestW1SupDist =
    entryRef > 0 && w1Supports.length > 0
      ? Number(Math.max(0, entryRef - w1Supports[0]).toFixed(2))
      : null;
  const weeklyKeyLevelsRef =
    htfContext && (w1Supports.length > 0 || w1Resistances.length > 0)
      ? {
          support: w1Supports,
          resistance: w1Resistances,
          nearestResistanceUsd: nearestW1ResDist,
          nearestSupportUsd: nearestW1SupDist,
          note:
            bias === 'BUY' && nearestW1ResDist !== null
              ? `Referensi Pasif W1: Resistance terdekat $${w1Resistances[0].toFixed(2)} (+$${nearestW1ResDist.toFixed(2)} · acuan TP) · Support $${w1Supports[0]?.toFixed(2) ?? '-'}`
              : bias === 'SELL' && nearestW1SupDist !== null
                ? `Referensi Pasif W1: Support terdekat $${w1Supports[0].toFixed(2)} (-$${nearestW1SupDist.toFixed(2)} · acuan TP) · Resistance $${w1Resistances[0]?.toFixed(2) ?? '-'}`
                : `Referensi Pasif W1 S/R: Sup ${w1Supports[0]?.toFixed(2) ?? '-'} / Res ${w1Resistances[0]?.toFixed(2) ?? '-'} (non-blocking).`,
        }
      : undefined;

  return {
    anchorType,
    anchorPrice,
    bufferUsd,
    rawSlDistanceUsd,
    slDistanceUsd,
    tpDistanceUsd,
    rrRatio: dynamicRr.rrRatio,
    slToAtrRatio,
    minAtrSlUsd,
    maxAtrSlUsd,
    slValidationStatus,
    slValidationNote,
    cappedFromRawSlUsd,
    adjustedAnchorLabel,
    targetRiskUsd,
    calculatedLot,
    fixedSpreadUsd: FIXED_SPREAD_USD,
    beTriggerDistUsd: slDistanceUsd,
    beLockOffsetUsd: BE_LOCK_OFFSET_USD,
    earlyCutAdxThreshold: EARLY_CUT_ADX_THRESHOLD,
    earlyCutSignalActive,
    earlyCutSummary,
    rrMode: dynamicRr.rrMode,
    avgRange20Usd: dynamicRr.avgRange20Usd,
    sessionTpCapUsd: dynamicRr.sessionTpCapUsd,
    rrHysteresisHeld: dynamicRr.rrHysteresisHeld,
    rrSafetyFloorBlocked: dynamicRr.rrSafetyFloorBlocked,
    rrRationale: dynamicRr.rrRationale,
    anchorRelaxationActive,
    expansionOverrideOteActive,
    weeklyKeyLevelsRef,
  };
}

/**
 * Sinergi 6-TF ADX & DI_Diff AI Indikator (Meja 7) untuk Tim ICT (Ring Squad).
 */
function buildSixTfAdxDiffSynergy(params: {
  topDown6Tf?: TopDownMomentumSummary | null;
  sessionParams6Tf?: SessionOcoParams;
  adxOperator: AdxOperator;
  adxM15: number;
  diDiffM15: number;
  adxThresholdM15: number;
  diffThresholdM15: number;
  bias: RingSquadBiasDirection;
}): RingSquadSixTfSynergy {
  const {
    topDown6Tf,
    sessionParams6Tf,
    adxOperator,
    adxM15,
    diDiffM15,
    adxThresholdM15,
    diffThresholdM15,
    bias,
  } = params;

  const tfOrder: Array<{
    tf: TopDownTimeframeKey;
    adxKey: keyof SessionOcoParams;
    diffKey: keyof SessionOcoParams;
    defaultAdx: number;
    defaultDiff: number;
  }> = [
    { tf: 'H4', adxKey: 'adxH4', diffKey: 'diffH4', defaultAdx: 33, defaultDiff: 3.0 },
    { tf: 'H1', adxKey: 'adxH1', diffKey: 'diffH1', defaultAdx: 25, defaultDiff: 2.5 },
    { tf: 'M30', adxKey: 'adxM30', diffKey: 'diffM30', defaultAdx: 22, defaultDiff: 2.0 },
    { tf: 'M15', adxKey: 'adxM15', diffKey: 'diffM15', defaultAdx: adxThresholdM15, defaultDiff: diffThresholdM15 },
    { tf: 'M5', adxKey: 'adxM5', diffKey: 'diffM5', defaultAdx: 18, defaultDiff: 1.5 },
    { tf: 'M1', adxKey: 'adxM1', diffKey: 'diffM1', defaultAdx: 18, defaultDiff: 1.5 },
  ];

  const desiredDir = bias === 'BUY' ? 'BULLISH' : bias === 'SELL' ? 'BEARISH' : null;
  const rows: RingSquadSixTfTimeframeSync[] = tfOrder.map((spec) => {
    const tfData = topDown6Tf?.timeframes?.find((item) => item.tf === spec.tf);
    const targetAdx = Number(
      tfData?.adxTarget ?? sessionParams6Tf?.[spec.adxKey] ?? spec.defaultAdx
    );
    const targetDiff = Number(
      tfData?.diffTarget ?? sessionParams6Tf?.[spec.diffKey] ?? spec.defaultDiff
    );
    const liveAdx = Number(
      (tfData ? tfData.adx : spec.tf === 'M15' ? adxM15 : 0).toFixed(2)
    );
    const liveDiff = Number(
      (tfData ? tfData.diDiff : spec.tf === 'M15' ? diDiffM15 : 0).toFixed(2)
    );
    const adxPassed = tfData
      ? Boolean(tfData.adxPassed)
      : passesAdxOp(liveAdx, targetAdx, adxOperator);
    const diffPassed = tfData
      ? Boolean(tfData.diffPassed)
      : liveDiff >= targetDiff;
    const tfBias = tfData?.dmsBias ?? 'CHOPPY';
    const aligned = Boolean(
      adxPassed && diffPassed && (desiredDir ? tfBias === desiredDir : tfBias !== 'CHOPPY')
    );

    return {
      tf: spec.tf,
      adx: liveAdx,
      targetAdx,
      diDiff: liveDiff,
      targetDiff,
      adxPassed,
      diffPassed,
      bias: tfBias,
      aligned,
    };
  });

  const passedAdxCount = rows.filter((r) => r.adxPassed).length;
  const passedDiffCount = rows.filter((r) => r.diffPassed).length;
  const alignedCount = rows.filter((r) => r.aligned).length;
  const m15Row = rows.find((r) => r.tf === 'M15');
  const m15AdxPassed = Boolean(m15Row?.adxPassed);
  const m15DiffPassed = Boolean(m15Row?.diffPassed);
  const totalScore6Tf = Number(topDown6Tf?.totalScore ?? (m15AdxPassed && m15DiffPassed ? 65 : 40));
  const minScoreRequired6Tf = Number(
    topDown6Tf?.minScoreRequired ?? sessionParams6Tf?.minScore ?? 62
  );

  let status: RingSquadSixTfSynergy['status'] = 'PARTIAL_SYNC';
  let scoreDelta = 0;
  if (totalScore6Tf >= minScoreRequired6Tf && m15AdxPassed && m15DiffPassed && alignedCount >= 3) {
    status = 'SYNCED_STRONG';
    scoreDelta = 6;
  } else if (m15AdxPassed && m15DiffPassed) {
    status = 'PARTIAL_SYNC';
    scoreDelta = 2;
  } else if (totalScore6Tf < minScoreRequired6Tf && !m15AdxPassed && !m15DiffPassed) {
    status = 'WEAK_MOMENTUM';
    scoreDelta = -6;
  }

  const opSym = adxOperator === 'LTE' ? '≤' : '≥';
  const summary =
    status === 'SYNCED_STRONG'
      ? `Sinergi 6-TF AI Indikator KUAT (Skor ${totalScore6Tf}/${minScoreRequired6Tf} · ${alignedCount}/6 TF searah · M15 ADX ${adxM15.toFixed(1)}${opSym}${adxThresholdM15} & Diff ${diDiffM15.toFixed(1)}≥${diffThresholdM15.toFixed(1)}) → Bonus Konfluensi +6.`
      : status === 'WEAK_MOMENTUM'
        ? `Momentum 6-TF & M15 LEMAH (Skor ${totalScore6Tf}/${minScoreRequired6Tf} · M15 ADX ${adxM15.toFixed(1)} vs ${opSym}${adxThresholdM15} & Diff ${diDiffM15.toFixed(1)} vs ≥${diffThresholdM15.toFixed(1)}).`
        : `Sinergi Intraday M15 × 6-TF AKTIF (Skor 6-TF ${totalScore6Tf}/${minScoreRequired6Tf} · M15 ADX ${adxM15.toFixed(1)}${opSym}${adxThresholdM15} · Diff ${diDiffM15.toFixed(1)}≥${diffThresholdM15.toFixed(1)}).`;

  return {
    adxOperator,
    totalScore6Tf,
    minScoreRequired6Tf,
    passedAdxCount,
    passedDiffCount,
    alignedCount,
    m15AdxPassed,
    m15DiffPassed,
    status,
    scoreDelta,
    summary,
    timeframes: rows,
  };
}

/**
 * Resolve Exclusive AI Indicator ATR Volatility Guard Tier (Harmonized 100% with Meja 5 & AI Indicator):
 * - AMAN: Normal volatility, normal confluence threshold.
 * - WASPADA: Elevated volatility (or thin-edge ATR overshoot on strong confluence) -> tighten confluence (+6) WITHOUT blindly vetoing.
 * - VETO_KERAS: Truly extreme conditions (hard ceiling breached beyond tolerance OR extreme spike >= 2.05x / > 1.80x without strong confluence).
 */
function resolveAiIndicatorGuardTier(params: {
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  atrM15: number;
  strongProposalConfluence?: boolean;
}): {
  aiGuardTier: RingSquadAiGuardTier;
  unifiedAtrM15: number;
  rollingRatio: number;
  rollingBaselineAtrM15: number;
  ceilingUsd: number;
  shortTermCalmed: boolean;
  effectiveSpreadUsd: number;
  observedSpreadUsd: number;
  sessionMaxSpreadUsd: number;
  confluencePenalty: number;
  hardVolatilityVeto: boolean;
  hardVetoReason: string;
  atrToleranceApplied: boolean;
  toleranceNote?: string;
} {
  const { atrVolatilitySynergy, atrM15, strongProposalConfluence = false } = params;
  const m5Guard = atrVolatilitySynergy?.meja5AtrGuard;
  const unifiedAtrM15 = Number(
    (m5Guard?.liveAtrM15 ?? atrVolatilitySynergy?.atrM15 ?? atrM15).toFixed(2)
  );
  const rollingBaselineAtrM15 = Number(
    (m5Guard?.rollingBaselineAtrM15 ?? atrVolatilitySynergy?.activeRule?.baselineAtrM15 ?? 2.2).toFixed(2)
  );
  const rollingRatio = Number(
    (m5Guard?.rollingRatio ?? unifiedAtrM15 / Math.max(0.55, rollingBaselineAtrM15)).toFixed(2)
  );
  const ceilingUsd = Number(
    (m5Guard?.adaptiveCeilingUsd ?? atrVolatilitySynergy?.activeRule?.hardSpikeAtrM15 ?? 12).toFixed(2)
  );
  const shortTermCalmed = Boolean(m5Guard?.shortTermCalmed);
  const effectiveSpreadUsd = m5Guard?.effectiveSpreadUsd ?? FIXED_SPREAD_USD;
  const observedSpreadUsd = Number(
    Math.max(effectiveSpreadUsd, m5Guard?.observedBrokerSpreadUsd ?? effectiveSpreadUsd).toFixed(2)
  );
  const sessionMaxSpreadUsd = Number(
    (m5Guard?.sessionMaxSpreadUsd ?? atrVolatilitySynergy?.activeRule?.maxSpreadUsd ?? 0.75).toFixed(2)
  );

  // Volatilitas benar-benar ekstrem SELALU VETO KERAS tanpa kompromi
  const isTrulyExtreme =
    unifiedAtrM15 >= Number((ceilingUsd * 1.18).toFixed(2)) ||
    (rollingRatio >= EXTREME_SPIKE_RATIO_HARD_VETO && !shortTermCalmed);

  // Toleransi tipis (+8% plafon sesi & s.d. 1.95x rolling spike) khusus untuk proposal konfluensi kuat
  const ceilingForHardVeto = strongProposalConfluence
    ? Number((ceilingUsd * 1.08).toFixed(2))
    : ceilingUsd;
  const spikeThresholdForHardVeto = strongProposalConfluence
    ? STRONG_CONFLUENCE_SPIKE_TOLERANCE_MAX
    : VETO_SPIKE_RATIO_THRESHOLD;

  const isSpikeHardVeto = rollingRatio > spikeThresholdForHardVeto && !shortTermCalmed;
  const isCeilingHardVeto =
    unifiedAtrM15 >= ceilingForHardVeto && rollingRatio >= 1.65 && !shortTermCalmed;
  const m5HardBlockedBeyondTolerance =
    (m5Guard?.guardTier === 'BLOKIR' ||
      Boolean(atrVolatilitySynergy?.blocksNewEntry && atrVolatilitySynergy?.volatilityRegime === 'EXTREME_SPIKE')) &&
    (!strongProposalConfluence || isTrulyExtreme || isCeilingHardVeto || isSpikeHardVeto);

  if (isTrulyExtreme || isSpikeHardVeto || isCeilingHardVeto || m5HardBlockedBeyondTolerance) {
    const reason = isSpikeHardVeto
      ? `AI Indikator VETO KERAS: Spike ATR M15 $${unifiedAtrM15.toFixed(2)} (${rollingRatio.toFixed(2)}× > ${spikeThresholdForHardVeto.toFixed(2)}× baseline $${rollingBaselineAtrM15.toFixed(2)} · Plafon $${ceilingUsd.toFixed(2)} · Spread Tetap $${effectiveSpreadUsd.toFixed(2)}).`
      : `AI Indikator VETO KERAS (${m5Guard?.sessionKey || atrVolatilitySynergy?.activeProfileKey || 'Sesi'}): ATR M15 $${unifiedAtrM15.toFixed(2)} menembus batas VETO Keras $${ceilingUsd.toFixed(2)} (${rollingRatio.toFixed(2)}× baseline).`;
    return {
      aiGuardTier: 'VETO_KERAS',
      unifiedAtrM15,
      rollingRatio,
      rollingBaselineAtrM15,
      ceilingUsd,
      shortTermCalmed,
      effectiveSpreadUsd,
      observedSpreadUsd,
      sessionMaxSpreadUsd,
      confluencePenalty: 12,
      hardVolatilityVeto: true,
      hardVetoReason: reason,
      atrToleranceApplied: false,
    };
  }

  const thinEdgeAtrTolerance =
    Boolean(m5Guard?.atrToleranceApplied) ||
    (strongProposalConfluence &&
      !shortTermCalmed &&
      ((unifiedAtrM15 >= ceilingUsd && unifiedAtrM15 < ceilingForHardVeto) ||
        (rollingRatio > VETO_SPIKE_RATIO_THRESHOLD &&
          rollingRatio <= STRONG_CONFLUENCE_SPIKE_TOLERANCE_MAX)));

  if (thinEdgeAtrTolerance || m5Guard?.guardTier === 'WASPADA' || rollingRatio >= 1.38) {
    const toleranceNote = thinEdgeAtrTolerance
      ? `Toleransi tipis ATR sesi aktif (ATR $${unifiedAtrM15.toFixed(2)} vs plafon $${ceilingUsd.toFixed(2)} · Rolling ${rollingRatio.toFixed(2)}×) diterapkan untuk proposal konfluensi kuat → WASPADA (+6 skor, tanpa VETO kaku).`
      : m5Guard?.toleranceNote;
    return {
      aiGuardTier: 'WASPADA',
      unifiedAtrM15,
      rollingRatio,
      rollingBaselineAtrM15,
      ceilingUsd,
      shortTermCalmed,
      effectiveSpreadUsd,
      observedSpreadUsd,
      sessionMaxSpreadUsd,
      confluencePenalty: m5Guard?.ringSquadAdjustment?.extraMinConfluenceScore ?? 6,
      hardVolatilityVeto: false,
      hardVetoReason: '',
      atrToleranceApplied: thinEdgeAtrTolerance,
      toleranceNote,
    };
  }

  return {
    aiGuardTier: 'AMAN',
    unifiedAtrM15,
    rollingRatio,
    rollingBaselineAtrM15,
    ceilingUsd,
    shortTermCalmed,
    effectiveSpreadUsd,
    observedSpreadUsd,
    sessionMaxSpreadUsd,
    confluencePenalty: 0,
    hardVolatilityVeto: false,
    hardVetoReason: '',
    atrToleranceApplied: false,
  };
}

/**
 * Exclusive ICT-DMS Ring Squad Momentum Exhaustion Detector (M15 Intraday):
 * - Applies ONLY to new entry evaluation of Tim ICT (never touches open trades/SL+ or Tim OCO).
 * - Anti-false-positive: NEVER triggers on a single correction candle, single momentary wick, or extension alone.
 * - Requires BOTH:
 *   (1) Existing extension/distance reference (Dealing Range M15 extreme >= 78% OR directional run >= 1.8x ATR / > 1.5x ATR from anchor), AND
 *   (2) At least 2 aligned weakening signals across independent categories:
 *       A) ADX/DMS rolling over / DI_Diff narrowing
 *       B) Multi-bar candle body decay OR repeated / key-area rejection wicks
 *       C) Failed hold after breakout / opposing sweep / key opposing zone or psych rejection
 * - Blocks ONLY chasing entries in the exhausted direction; valid opposite-direction ICT setups remain allowed.
 * - Auto-releases when pullback/consolidation completes + healthy ADX/DMS resumes, when opposite direction takes over cleanly,
 *   or under the 15-minute Anti-Deadlock safety window.
 */
function evaluateRingSquadMomentumExhaustion(params: {
  bars: RingOhlcBar[];
  spotPrice: number;
  atrM15: number;
  bias: RingSquadBiasDirection;
  adxM15: number;
  adxM15Slope: number;
  plusDiM15: number;
  minusDiM15: number;
  diDiffM15: number;
  ict: ReturnType<typeof analyzeM15IctStructure>;
  sixTfSynergy: RingSquadSixTfSynergy;
  marketStructure?: MarketStructureSnapshot | null;
  marketStructureSynergy: RingSquadMarketStructureSynergy;
  pullbackReversal?: PullbackReversalSnapshot | null;
  liquiditySweep?: LiquiditySweepSnapshot | null;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  topDown6Tf?: TopDownMomentumSummary | null;
  nowMs: number;
  nowIso: string;
  emittedLogs: RingSquadLogEntry[];
}): RingSquadMomentumExhaustionSnapshot {
  const {
    bars,
    spotPrice,
    atrM15,
    bias,
    adxM15,
    adxM15Slope,
    plusDiM15,
    minusDiM15,
    diDiffM15,
    ict,
    sixTfSynergy,
    marketStructure,
    marketStructureSynergy,
    pullbackReversal,
    liquiditySweep,
    newsIntel,
    topDown6Tf,
    nowMs,
    nowIso,
    emittedLogs,
  } = params;

  const safeAtr = Math.max(0.8, Number(atrM15) || 2.5);
  const recent = Array.isArray(bars) ? bars.slice(-24) : [];

  // Determine the directional push being tested for exhaustion
  const rawDiDir: 'BUY' | 'SELL' | 'NONE' =
    diDiffM15 >= 1.5
      ? plusDiM15 > minusDiM15
        ? 'BUY'
        : minusDiM15 > plusDiM15
          ? 'SELL'
          : 'NONE'
      : 'NONE';

  // If exhaustion is currently active and M15 bias is neutral/same, evaluate recovery against the exhausted side;
  // if M15 bias already flipped cleanly to opposite, evaluate opposite-takeover recovery first.
  const evalDir: 'BUY' | 'SELL' | 'NONE' =
    state.exhaustionActive && state.exhaustedDirection
      ? bias === state.exhaustedDirection || bias === 'NEUTRAL'
        ? state.exhaustedDirection
        : bias
      : bias !== 'NEUTRAL'
        ? bias
        : rawDiDir;

  if (recent.length < 8 || spotPrice <= 0 || evalDir === 'NONE') {
    // Still honor 15-minute Anti-Deadlock release even if bars temporarily sparse
    if (state.exhaustionActive && state.exhaustedSinceMs > 0) {
      const elapsedMs = Math.max(0, nowMs - state.exhaustedSinceMs);
      if (elapsedMs >= EXHAUSTION_AUTO_RELEASE_MS) {
        const prevDir = state.exhaustedDirection;
        state.exhaustionActive = false;
        state.exhaustedDirection = null;
        state.exhaustedSinceMs = 0;
        state.exhaustedCooldownUntilMs = nowMs + EXHAUSTION_RELEASE_COOLDOWN_MS;
        state.lastExhaustionRecoveryNote = `Auto-Release 15m (${prevDir}): pendinginan selesai, siap evaluasi normal.`;
        pushRingLog(
          '[RING-EXHAUSTION]',
          `MOMENTUM_EXHAUSTED (${prevDir}) DILEPAS otomatis (Anti-Deadlock 15 menit) — Ring Squad kembali ke mode evaluasi normal.`,
          'cyber',
          emittedLogs
        );
        savePersistedState();
      }
    }
    const stillActive = state.exhaustionActive && state.exhaustedDirection !== null;
    const elapsedSec = stillActive && state.exhaustedSinceMs > 0
      ? Math.max(0, Math.floor((nowMs - state.exhaustedSinceMs) / 1000))
      : 0;
    return {
      status: stillActive ? 'MOMENTUM_EXHAUSTED' : 'NORMAL',
      exhaustedDirection: stillActive ? state.exhaustedDirection : null,
      blocksCurrentProposal: false,
      allowsOppositeDirection: true,
      extensionConfirmed: false,
      extensionRatioAtr: 0,
      dealingRangePct: 50,
      extensionSummary: 'Menunggu dorongan arah M15',
      weakeningCount: 0,
      weakeningSignals: [],
      activeElapsedSec: elapsedSec,
      autoReleaseThresholdSec: Math.round(EXHAUSTION_AUTO_RELEASE_MS / 1000),
      recoveryNote:
        state.lastExhaustionRecoveryNote ||
        'Momentum M15 normal · deteksi exhaustion siaga untuk entry baru Tim ICT.',
      summary: stillActive
        ? `MOMENTUM_EXHAUSTED (${state.exhaustedDirection}) · Menunggu pullback/konsolidasi atau Auto-Release 15m.`
        : 'NORMAL · Tidak ada kejenuhan momentum searah pada M15.',
      updatedAt: nowIso,
    };
  }

  // Helper to evaluate extension + 3 independent weakening categories for a specific direction
  const evaluateForDirection = (dir: 'BUY' | 'SELL') => {
    const dr = ict.dealingRange;
    const drSpan = dr ? Math.max(0.5, dr.high - dr.low) : 0;
    const rawPctFromLow = dr ? Math.max(0, Math.min(100, ((spotPrice - dr.low) / drSpan) * 100)) : 50;
    // Directional progress toward extreme (0% = origin, 100% = chasing extreme high for BUY / low for SELL)
    const directionalDrPct = Number((dir === 'BUY' ? rawPctFromLow : 100 - rawPctFromLow).toFixed(1));
    const drExtended = Boolean(
      dr && drSpan >= safeAtr * 1.2 && directionalDrPct >= EXHAUSTION_DR_EXTREME_PCT
    );

    const recent12 = recent.slice(-12);
    const swingOriginLow = Math.min(...recent12.map((b) => b.low));
    const swingOriginHigh = Math.max(...recent12.map((b) => b.high));
    const swingRunUsd =
      dir === 'BUY' ? Math.max(0, spotPrice - swingOriginLow) : Math.max(0, swingOriginHigh - spotPrice);
    const eqDistUsd = dr
      ? dir === 'BUY'
        ? Math.max(0, spotPrice - dr.equilibrium)
        : Math.max(0, dr.equilibrium - spotPrice)
      : 0;

    // Distance from nearest aligned structural anchor (reusing existing 1.5x ATR boundary)
    let anchorDistUsd = 0;
    if (dir === 'BUY') {
      const obEdge = ict.orderBlock.detected && ict.orderBlock.side === 'BULLISH' ? ict.orderBlock.high : null;
      const demEdge = marketStructure?.nearestDemandZone?.zoneHigh ?? null;
      const refAnchor = obEdge ?? demEdge;
      if (refAnchor !== null && spotPrice > refAnchor) {
        anchorDistUsd = spotPrice - refAnchor;
      }
    } else {
      const obEdge = ict.orderBlock.detected && ict.orderBlock.side === 'BEARISH' ? ict.orderBlock.low : null;
      const supEdge = marketStructure?.nearestSupplyZone?.zoneLow ?? null;
      const refAnchor = obEdge ?? supEdge;
      if (refAnchor !== null && refAnchor > spotPrice) {
        anchorDistUsd = refAnchor - spotPrice;
      }
    }

    const extensionRatioAtr = Number(
      (Math.max(swingRunUsd, anchorDistUsd, eqDistUsd * 1.5) / safeAtr).toFixed(2)
    );
    const atrExtended =
      (swingRunUsd >= safeAtr * EXHAUSTION_IMPULSE_ATR_MULT && eqDistUsd >= safeAtr * 0.7) ||
      (anchorDistUsd > safeAtr * EXHAUSTION_ANCHOR_ATR_MULT && directionalDrPct >= 68);
    const extensionConfirmed = drExtended || atrExtended;

    // Healthy Reload guard: NEVER mark healthy pullback into OTE/fresh aligned zone as exhausted
    const isHealthyReload = Boolean(
      pullbackReversal?.healthyReloadProtected && ict.ote.inZone && !drExtended
    );

    const weakeningSignals: string[] = [];

    // --- Signal Category A: ADX/DMS Deceleration / Compression ---
    const m5Tf = topDown6Tf?.timeframes?.find((t) => t.tf === 'M5');
    const m1Tf = topDown6Tf?.timeframes?.find((t) => t.tf === 'M1');
    const m5Slope = Number(pullbackReversal?.adxM5Slope ?? m5Tf?.adxSlope ?? 0);
    const m1Slope = Number(pullbackReversal?.adxM1Slope ?? m1Tf?.adxSlope ?? 0);
    const diVelocityM15 = Number(pullbackReversal?.diDiffVelocityM15 ?? 0);

    const adxRollingOver =
      adxM15Slope <= -0.25 ||
      (Boolean(pullbackReversal?.adxPeakDetected) && adxM15 >= 28 && adxM15Slope <= -0.1) ||
      (m5Slope <= -0.2 && m1Slope <= -0.25 && adxM15Slope <= 0);
    const diNarrowing =
      Boolean(pullbackReversal?.diCompressionActive) ||
      diVelocityM15 <= -0.8 ||
      (diDiffM15 <= 3.2 && adxM15Slope < -0.15);
    const pbDirOpposesOrStalls =
      Boolean(pullbackReversal) &&
      !isHealthyReload &&
      (pullbackReversal!.exhaustionScore >= 52 &&
        (pullbackReversal!.reversalDirection === 'NONE' ||
          (dir === 'BUY' && pullbackReversal!.reversalDirection === 'BEARISH') ||
          (dir === 'SELL' && pullbackReversal!.reversalDirection === 'BULLISH')));

    const adxDmsWeakening = adxRollingOver || diNarrowing || pbDirOpposesOrStalls;
    if (adxDmsWeakening) {
      const detail =
        adxRollingOver && diNarrowing
          ? `ADX M15 melandai (${adxM15Slope.toFixed(2)}) & +DI/-DI menyempit`
          : adxRollingOver
            ? `ADX/DMS mulai melandai (slope M15 ${adxM15Slope.toFixed(2)})`
            : diNarrowing
              ? `Selisih +DI/-DI menyempit (ΔDI ${diVelocityM15.toFixed(1)} · Diff ${diDiffM15.toFixed(1)})`
              : `Skor pelemahan ADX/DMS ${pullbackReversal?.exhaustionScore ?? 0}/100`;
      weakeningSignals.push(detail);
    }

    // --- Signal Category B: Multi-Bar Candle Body Decay OR Repeated/Key-Area Rejection Wicks ---
    // Immune to a single correction candle or a single momentary wick!
    const probe4 = recent.slice(-4);
    const priorImpulse4 = recent.slice(-8, -4);
    const avgBody = (arr: RingOhlcBar[]) =>
      arr.length === 0
        ? 0
        : arr.reduce((sum, b) => sum + Math.abs(b.close - b.open), 0) / arr.length;
    const recent2 = probe4.slice(-2);
    const recent2AvgBody = avgBody(recent2);
    const priorImpulseAvgBody = avgBody(priorImpulse4);
    const lastBar = probe4[probe4.length - 1];
    const prevBar = probe4[probe4.length - 2];

    const lastTwoNotStrongThrust =
      recent2.every((b) => Math.abs(b.close - b.open) < safeAtr * 0.72) &&
      (dir === 'BUY'
        ? !(lastBar.close > lastBar.open && Math.abs(lastBar.close - lastBar.open) >= safeAtr * 0.65 && lastBar.close >= prevBar.high)
        : !(lastBar.close < lastBar.open && Math.abs(lastBar.close - lastBar.open) >= safeAtr * 0.65 && lastBar.close <= prevBar.low));

    const sustainedBodyDecay =
      priorImpulseAvgBody >= safeAtr * 0.35 &&
      recent2AvgBody <= priorImpulseAvgBody * 0.55 &&
      lastTwoNotStrongThrust;

    let rejectionWickCount = 0;
    let maxRejectionRatio = 0;
    let maxRejectionWickUsd = 0;
    for (const b of probe4) {
      const range = Math.max(0.05, b.high - b.low);
      const opposingWick =
        dir === 'BUY'
          ? Math.max(0, b.high - Math.max(b.open, b.close))
          : Math.max(0, Math.min(b.open, b.close) - b.low);
      const ratio = opposingWick / range;
      if (ratio >= 0.42 && opposingWick >= safeAtr * 0.32) {
        rejectionWickCount += 1;
      }
      if (ratio > maxRejectionRatio) {
        maxRejectionRatio = ratio;
        maxRejectionWickUsd = opposingWick;
      }
    }

    const psychIntel = newsIntel?.psychLevelIntel;
    const nearFreshOpposingPsych = Boolean(
      psychIntel?.sourceStatus === 'EXTERNAL_FRESH' &&
        ((dir === 'BUY' &&
          psychIntel.nearestAbove &&
          psychIntel.nearestAbove.distanceUsd <= safeAtr * 0.85) ||
          (dir === 'SELL' &&
            psychIntel.nearestBelow &&
            psychIntel.nearestBelow.distanceUsd <= safeAtr * 0.85))
    );
    const atKeyArea = Boolean(
      marketStructure?.opposingZoneBlocking ||
        directionalDrPct >= 88 ||
        nearFreshOpposingPsych
    );
    const latestFailedNewCloseExtreme =
      dir === 'BUY' ? lastBar.close <= prevBar.high : lastBar.close >= prevBar.low;
    const keyAreaRejectionWick =
      atKeyArea &&
      maxRejectionRatio >= 0.52 &&
      maxRejectionWickUsd >= safeAtr * 0.5 &&
      latestFailedNewCloseExtreme;

    const candleRejectionWeakening =
      sustainedBodyDecay || rejectionWickCount >= 2 || keyAreaRejectionWick;
    if (candleRejectionWeakening) {
      const detail =
        rejectionWickCount >= 2
          ? `Rejection wick berulang (${rejectionWickCount}/4 bar M15)`
          : keyAreaRejectionWick
            ? `Rejection wick kuat di area kunci (${Math.round(maxRejectionRatio * 100)}% range)`
            : `Body candle M15 menyusut (${recent2AvgBody.toFixed(2)} vs impuls ${priorImpulseAvgBody.toFixed(2)})`;
      weakeningSignals.push(detail);
    }

    // --- Signal Category C: Failed Hold After Break / Opposing Sweep / Key Area Rejection ---
    const prior10 = recent.slice(-14, -4);
    let failedBreakAfterPoke = false;
    if (prior10.length >= 4) {
      if (dir === 'BUY') {
        const priorRefHigh = Math.max(...prior10.map((b) => b.high));
        const pokedAbove = probe4.some((b) => b.high > priorRefHigh);
        const failedToHold =
          lastBar.close < priorRefHigh &&
          prevBar.close <= priorRefHigh + safeAtr * 0.08 &&
          spotPrice < priorRefHigh;
        failedBreakAfterPoke = pokedAbove && failedToHold;
      } else {
        const priorRefLow = Math.min(...prior10.map((b) => b.low));
        const pokedBelow = probe4.some((b) => b.low < priorRefLow);
        const failedToHold =
          lastBar.close > priorRefLow &&
          prevBar.close >= priorRefLow - safeAtr * 0.08 &&
          spotPrice > priorRefLow;
        failedBreakAfterPoke = pokedBelow && failedToHold;
      }
    }

    const opposingSweepConfirmed = Boolean(
      liquiditySweep &&
        liquiditySweep.adxDmsConfirmed &&
        liquiditySweep.confidenceScore >= 60 &&
        ((dir === 'BUY' && liquiditySweep.sweepType === 'BEARISH_BSL_SWEEP') ||
          (dir === 'SELL' && liquiditySweep.sweepType === 'BULLISH_SSL_SWEEP'))
    );
    const psychRejectionOpposing = Boolean(
      psychIntel?.sourceStatus === 'EXTERNAL_FRESH' &&
        psychIntel.momentumPosture === 'REJECTION_SWEEP_RISK' &&
        nearFreshOpposingPsych
    );
    const opposingZoneHardBlock = Boolean(
      marketStructure?.opposingZoneBlocking &&
        ((dir === 'BUY' && Boolean(marketStructure.nearestSupplyZone)) ||
          (dir === 'SELL' && Boolean(marketStructure.nearestDemandZone)))
    );

    const failedBreakWeakening =
      failedBreakAfterPoke ||
      opposingSweepConfirmed ||
      psychRejectionOpposing ||
      opposingZoneHardBlock;
    if (failedBreakWeakening) {
      const detail = failedBreakAfterPoke
        ? `Gagal bertahan pasca break ${dir === 'BUY' ? 'High' : 'Low'} M15`
        : opposingSweepConfirmed
          ? `Sweep likuiditas lawan (${liquiditySweep?.sweepType})`
          : psychRejectionOpposing
            ? 'Penolakan/sweep pada level psikologis eksternal'
            : `Tertahan zona lawan (${marketStructure?.opposingZoneLabel || 'Supply/Demand'})`;
      weakeningSignals.push(detail);
    }

    const confirmedExhaustionNow =
      extensionConfirmed && weakeningSignals.length >= 2 && !isHealthyReload;

    const extensionSummary = extensionConfirmed
      ? `Ekstensi ${dir} ${extensionRatioAtr.toFixed(2)}× ATR · DR ${directionalDrPct.toFixed(0)}%`
      : `Jarak ${dir} ${extensionRatioAtr.toFixed(2)}× ATR · DR ${directionalDrPct.toFixed(0)}% (wajar)`;

    return {
      drExtended,
      atrExtended,
      extensionConfirmed,
      extensionRatioAtr,
      directionalDrPct,
      extensionSummary,
      isHealthyReload,
      adxDmsWeakening,
      candleRejectionWeakening,
      failedBreakWeakening,
      weakeningSignals,
      confirmedExhaustionNow,
    };
  };

  // Evaluate state machine transitions
  let activeDirection: 'BUY' | 'SELL' | null = state.exhaustionActive
    ? state.exhaustedDirection
    : null;
  let metrics = evaluateForDirection(activeDirection || evalDir);

  if (state.exhaustionActive && state.exhaustedDirection) {
    const heldDir = state.exhaustedDirection;
    const elapsedMs = Math.max(0, nowMs - (state.exhaustedSinceMs || nowMs));
    const oppositeTakeover =
      bias !== 'NEUTRAL' &&
      bias !== heldDir &&
      sixTfSynergy.m15AdxPassed &&
      sixTfSynergy.m15DiffPassed &&
      (marketStructureSynergy.synergyMode === 'FULL_CONFLUENCE' || ict.sweepMss.mssConfirmed);

    const pullbackCompleteAndHealthy =
      !metrics.drExtended &&
      (ict.ote.inZone || metrics.directionalDrPct <= 62) &&
      sixTfSynergy.m15AdxPassed &&
      sixTfSynergy.m15DiffPassed &&
      adxM15Slope >= -0.05 &&
      !metrics.adxDmsWeakening &&
      metrics.weakeningSignals.length <= 1;

    const antiDeadlock15mClear =
      elapsedMs >= EXHAUSTION_AUTO_RELEASE_MS &&
      (!metrics.confirmedExhaustionNow ||
        (sixTfSynergy.m15AdxPassed &&
          sixTfSynergy.m15DiffPassed &&
          !metrics.failedBreakWeakening));

    if (oppositeTakeover || pullbackCompleteAndHealthy || antiDeadlock15mClear) {
      const clearReason = oppositeTakeover
        ? `Arah struktur M15 berganti bersih ke ${bias} (setup lawan aktif)`
        : pullbackCompleteAndHealthy
          ? `Pullback/konsolidasi selesai (DR ${metrics.directionalDrPct.toFixed(0)}%) & ADX/DMS M15 kembali sehat`
          : `Anti-Deadlock 15 menit tercapai — pendinginan ${heldDir} dilepas otomatis`;

      state.exhaustionActive = false;
      state.exhaustedDirection = null;
      state.exhaustedSinceMs = 0;
      if (antiDeadlock15mClear) {
        state.exhaustedCooldownUntilMs = nowMs + EXHAUSTION_RELEASE_COOLDOWN_MS;
      }
      state.lastExhaustionRecoveryNote = clearReason;
      state.lastExhaustionHoldLogSig = '';
      pushRingLog(
        '[RING-EXHAUSTION]',
        `MOMENTUM_EXHAUSTED (${heldDir}) DILEPAS otomatis: ${clearReason}. Evaluasi entry baru Tim ICT kembali normal.`,
        'cyber',
        emittedLogs
      );
      savePersistedState();
      activeDirection = null;
      if (bias !== 'NEUTRAL' && bias !== heldDir) {
        metrics = evaluateForDirection(bias);
      }
    }
  } else {
    if (metrics.confirmedExhaustionNow && nowMs >= (state.exhaustedCooldownUntilMs || 0)) {
      const targetDir = evalDir as 'BUY' | 'SELL';
      const oppositeDir = targetDir === 'BUY' ? 'SELL' : 'BUY';
      state.exhaustionActive = true;
      state.exhaustedDirection = targetDir;
      state.exhaustedSinceMs = nowMs;
      state.lastExhaustionRecoveryNote = `Menunggu pullback/konsolidasi selesai + dorongan ADX/DMS sehat (atau Auto-Release 15m).`;
      pushRingLog(
        '[RING-EXHAUSTION]',
        `MOMENTUM_EXHAUSTED AKTIF (${targetDir}): ${metrics.extensionSummary} + ${metrics.weakeningSignals.length} konfirmasi pelemahan (${metrics.weakeningSignals.join(' · ')}). Entry baru Tim ICT arah ${targetDir} ditahan; setup valid arah ${oppositeDir} tetap diizinkan · posisi aktif & Tim OCO tidak diubah.`,
        'warning',
        emittedLogs
      );
      savePersistedState();
      activeDirection = targetDir;
    }
  }

  const isExhausted = Boolean(state.exhaustionActive && activeDirection);
  const status: RingSquadMomentumExhaustionStatus = isExhausted
    ? 'MOMENTUM_EXHAUSTED'
    : metrics.extensionConfirmed && metrics.weakeningSignals.length >= 1 && !metrics.isHealthyReload
      ? 'WATCH_EXTENSION'
      : 'NORMAL';

  const activeElapsedSec =
    isExhausted && state.exhaustedSinceMs > 0
      ? Math.max(0, Math.floor((nowMs - state.exhaustedSinceMs) / 1000))
      : 0;

  const blocksCurrentProposal = Boolean(
    isExhausted && activeDirection && bias !== 'NEUTRAL' && bias === activeDirection
  );

  const oppDirLabel = activeDirection === 'BUY' ? 'SELL' : 'BUY';
  const summary = isExhausted
    ? `MOMENTUM_EXHAUSTED (${activeDirection}) · ${metrics.extensionSummary} · Sinyal (${metrics.weakeningSignals.length}): ${metrics.weakeningSignals.join(' + ')} · Setup valid ${oppDirLabel} tetap diizinkan.`
    : status === 'WATCH_EXTENSION'
      ? `WASPADA EKSTENSI (${evalDir}) · ${metrics.extensionSummary} · Baru ${metrics.weakeningSignals.length}/2 sinyal pelemahan (belum menahan entry).`
      : `NORMAL · ${metrics.extensionSummary} · Dorongan M15 sehat untuk evaluasi entry ICT.`;

  return {
    status,
    exhaustedDirection: isExhausted ? activeDirection : null,
    blocksCurrentProposal,
    allowsOppositeDirection: true,
    extensionConfirmed: metrics.extensionConfirmed,
    extensionRatioAtr: metrics.extensionRatioAtr,
    dealingRangePct: metrics.directionalDrPct,
    extensionSummary: metrics.extensionSummary,
    weakeningCount: metrics.weakeningSignals.length,
    weakeningSignals: metrics.weakeningSignals,
    activeElapsedSec,
    autoReleaseThresholdSec: Math.round(EXHAUSTION_AUTO_RELEASE_MS / 1000),
    recoveryNote:
      isExhausted
        ? `Lepas otomatis saat pullback selesai + ADX/DMS sehat atau Anti-Deadlock 15m (${Math.floor(activeElapsedSec / 60)}m ${activeElapsedSec % 60}s / 15m).`
        : state.lastExhaustionRecoveryNote || 'Tidak ada penahanan momentum pada Tim ICT.',
    summary,
    updatedAt: nowIso,
  };
}

/**
 * Mandatory AI Indicator Exclusive Pre-Entry VETO Gate for ICT-DMS Ring Squad.
 * A6 Tim ICT is purely an analyst/reporter (ZERO VETO authority);
 * full VETO authority stays 100% with AI Indicator.
 */
function evaluateAiIndicatorVetoForRing(params: {
  proposalDirection: 'BUY' | 'SELL' | 'NONE';
  bias: RingSquadBiasDirection;
  marketStructureSynergy: RingSquadMarketStructureSynergy;
  dynamicRiskPlan: RingSquadDynamicRiskPlan;
  momentumExhaustion?: RingSquadMomentumExhaustionSnapshot;
  adxM15: number;
  adxThresholdM15: number;
  diffThresholdM15: number;
  adxOperator: AdxOperator;
  diDiffM15: number;
  sixTfAdxDiffSynergy: RingSquadSixTfSynergy;
  atrM15: number;
  observedBrokerSpreadUsd?: number;
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  auditorCooldownActive?: boolean;
  buyCautionMode?: DeskCautionMode;
  sellCautionMode?: DeskCautionMode;
  sessionAtrSafe?: boolean;
  oteInZone: boolean;
  oteRetracementPct: number;
  retraceTimingBlocked?: boolean;
  retraceTimingReason?: string;
  strongBreakoutBypass?: boolean;
  strongBreakoutNote?: string;
  strongProposalConfluence: boolean;
  isWeekendWita?: boolean;
  meja7FailClosed?: boolean;
  meja7FailClosedReason?: string;
  htfContext?: HtfContextGuardSnapshot | null;
  crossTeamNetting?: {
    blocked: boolean;
    opposingTeam: string;
    reason: string;
  } | null;
  nowIso: string;
}): RingSquadAiVetoGate & { bypassedOcoPauseSide?: boolean } {
  const {
    proposalDirection,
    bias,
    marketStructureSynergy,
    dynamicRiskPlan,
    momentumExhaustion,
    adxM15,
    adxThresholdM15,
    diffThresholdM15,
    adxOperator,
    diDiffM15,
    sixTfAdxDiffSynergy,
    atrM15,
    observedBrokerSpreadUsd,
    atrVolatilitySynergy,
    newsIntel,
    auditorCooldownActive,
    buyCautionMode,
    sellCautionMode,
    sessionAtrSafe = false,
    oteInZone,
    oteRetracementPct,
    retraceTimingBlocked = false,
    retraceTimingReason = '',
    strongBreakoutBypass = false,
    strongBreakoutNote,
    strongProposalConfluence,
    isWeekendWita,
    meja7FailClosed = false,
    meja7FailClosedReason = '',
    htfContext,
    crossTeamNetting = null,
    nowIso,
  } = params;

  const guard = resolveAiIndicatorGuardTier({
    atrVolatilitySynergy,
    atrM15,
    strongProposalConfluence,
  });

  // Fail-Closed Default Safe State: jika Meja 7 (AI Brain) offline/error/timeout -> VETO otomatis NO NEW ENTRY
  if (meja7FailClosed) {
    return {
      verdict: 'VETOED',
      proposedDirection: proposalDirection,
      biasAligned: false,
      atrSafe: false,
      sessionSafe: false,
      dangerZoneClear: false,
      aiGuardTier: 'VETO_KERAS',
      spikeRatioVsBaseline: guard.rollingRatio,
      confluencePenalty: guard.confluencePenalty,
      slValidationRejected: false,
      momentumExhaustedBlocked: false,
      vetoAuthority: 'MEJA_7_AI_INDICATOR',
      failClosedVeto: true,
      atrCeilingUsd: guard.ceilingUsd,
      effectiveSpreadUsd: guard.effectiveSpreadUsd,
      observedSpreadUsd: guard.observedSpreadUsd,
      sessionMaxSpreadUsd: guard.sessionMaxSpreadUsd,
      meja5GuardTier: atrVolatilitySynergy?.meja5AtrGuard?.guardTier,
      meja5GuardAdjustmentSummary: atrVolatilitySynergy?.meja5AtrGuard?.ringSquadAdjustment?.summary,
      reasons: [
        meja7FailClosedReason ||
          'AI Brain Offline — Safe Mode (NO NEW ENTRY): Meja 7 menerapkan Fail-Closed VETO otomatis untuk entry baru Tim ICT.',
      ],
      headline: 'FAIL-CLOSED VETO MEJA 7 · AI BRAIN OFFLINE (NO NEW ENTRY)',
      checkedAt: nowIso,
    };
  }

  // HTF Monthly Context Hard Block (MN ADX > 30 melawan arah proposal Tim ICT)
  const htfBlocksIctDirection = Boolean(
    htfContext &&
      htfContext.monthlyBias !== 'CHOPPY' &&
      htfContext.monthlyAdx > 30 &&
      ((proposalDirection === 'BUY' && !htfContext.allowsLongs) ||
        (proposalDirection === 'SELL' && !htfContext.allowsShorts))
  );
  if (htfBlocksIctDirection && htfContext) {
    return {
      verdict: 'VETOED',
      proposedDirection: proposalDirection,
      biasAligned: false,
      atrSafe: true,
      sessionSafe: true,
      dangerZoneClear: false,
      aiGuardTier: 'VETO_KERAS',
      spikeRatioVsBaseline: guard.rollingRatio,
      confluencePenalty: guard.confluencePenalty,
      slValidationRejected: false,
      momentumExhaustedBlocked: false,
      vetoAuthority: 'MEJA_7_AI_INDICATOR',
      failClosedVeto: false,
      atrCeilingUsd: guard.ceilingUsd,
      effectiveSpreadUsd: guard.effectiveSpreadUsd,
      observedSpreadUsd: guard.observedSpreadUsd,
      sessionMaxSpreadUsd: guard.sessionMaxSpreadUsd,
      meja5GuardTier: atrVolatilitySynergy?.meja5AtrGuard?.guardTier,
      meja5GuardAdjustmentSummary: atrVolatilitySynergy?.meja5AtrGuard?.ringSquadAdjustment?.summary,
      reasons: [
        `HTF Context Block: Proposal ICT ${proposalDirection} ditahan melawan tren Monthly kuat (${htfContext.monthlyBias} ADX ${htfContext.monthlyAdx.toFixed(1)} > 30).`,
      ],
      headline: `HTF CONTEXT BLOCK · TREN MONTHLY ${htfContext.monthlyBias} (ADX ${htfContext.monthlyAdx.toFixed(1)})`,
      checkedAt: nowIso,
    };
  }

  // Global Cross-Tim Netting (Anti-Hedge): tahan mutlak jika Tim OCO memiliki posisi/pending aktif di arah berlawanan
  if (crossTeamNetting?.blocked && (proposalDirection === 'BUY' || proposalDirection === 'SELL')) {
    return {
      verdict: 'VETOED',
      proposedDirection: proposalDirection,
      biasAligned: false,
      atrSafe: true,
      sessionSafe: true,
      dangerZoneClear: false,
      aiGuardTier: 'VETO_KERAS',
      spikeRatioVsBaseline: guard.rollingRatio,
      confluencePenalty: guard.confluencePenalty,
      slValidationRejected: false,
      momentumExhaustedBlocked: false,
      vetoAuthority: 'MEJA_7_AI_INDICATOR',
      failClosedVeto: false,
      atrCeilingUsd: guard.ceilingUsd,
      effectiveSpreadUsd: guard.effectiveSpreadUsd,
      observedSpreadUsd: guard.observedSpreadUsd,
      sessionMaxSpreadUsd: guard.sessionMaxSpreadUsd,
      meja5GuardTier: atrVolatilitySynergy?.meja5AtrGuard?.guardTier,
      meja5GuardAdjustmentSummary: atrVolatilitySynergy?.meja5AtrGuard?.ringSquadAdjustment?.summary,
      reasons: [crossTeamNetting.reason],
      headline: `CROSS-TIM NETTING BLOCK · ANTI-HEDGE (${proposalDirection} vs ${crossTeamNetting.opposingTeam || 'Tim OCO'})`,
      checkedAt: nowIso,
    };
  }
  const m5Guard = atrVolatilitySynergy?.meja5AtrGuard;
  const m5RingAdj = m5Guard?.ringSquadAdjustment;
  const effectiveObservedSpread = Number(
    Math.max(
      guard.effectiveSpreadUsd,
      Number.isFinite(observedBrokerSpreadUsd) && (observedBrokerSpreadUsd as number) > 0
        ? Number(observedBrokerSpreadUsd)
        : guard.observedSpreadUsd
    ).toFixed(2)
  );
  const spreadToleranceCapUsd = Number((guard.sessionMaxSpreadUsd * 1.15).toFixed(2));
  const spreadExtremeCapUsd = Number(Math.max(1.25, guard.sessionMaxSpreadUsd * 1.25).toFixed(2));

  if (proposalDirection === 'NONE') {
    const standbyReasons: string[] = [
      'Menunggu proposal setup Intraday M15 (Sweep/OB/FVG + RR 1:2) dari Agent 1–6 untuk diverifikasi AI Indikator.',
    ];
    if (guard.aiGuardTier === 'VETO_KERAS') {
      standbyReasons.unshift(guard.hardVetoReason);
    } else if (guard.aiGuardTier === 'WASPADA') {
      standbyReasons.unshift(
        guard.toleranceNote ||
          `AI Indikator Guard WASPADA (ATR $${guard.unifiedAtrM15.toFixed(2)}/$${guard.ceilingUsd.toFixed(2)} · ${guard.rollingRatio.toFixed(2)}× baseline · Spread Tetap $${guard.effectiveSpreadUsd.toFixed(2)}): konfluensi diperketat +${guard.confluencePenalty} pts tanpa blokir penuh.`
      );
    }
    if (retraceTimingBlocked && retraceTimingReason) {
      standbyReasons.unshift(retraceTimingReason);
    }
    if (momentumExhaustion?.status === 'MOMENTUM_EXHAUSTED') {
      standbyReasons.unshift(momentumExhaustion.summary);
    }
    if (dynamicRiskPlan.slValidationStatus === 'REJECTED_MAX_ATR') {
      standbyReasons.unshift(dynamicRiskPlan.slValidationNote);
    } else if (dynamicRiskPlan.slValidationStatus === 'CAPPED_MAX_ATR') {
      standbyReasons.unshift(dynamicRiskPlan.slValidationNote);
    }
    return {
      verdict: 'STANDBY',
      proposedDirection: 'NONE',
      biasAligned: bias !== 'NEUTRAL',
      atrSafe: !guard.hardVolatilityVeto,
      sessionSafe: !isWeekendWita && !auditorCooldownActive,
      dangerZoneClear:
        !marketStructureSynergy.opposingZoneBlocking &&
        !(momentumExhaustion?.status === 'MOMENTUM_EXHAUSTED' && momentumExhaustion.blocksCurrentProposal),
      aiGuardTier: guard.aiGuardTier,
      spikeRatioVsBaseline: guard.rollingRatio,
      confluencePenalty: guard.confluencePenalty,
      slValidationRejected: dynamicRiskPlan.slValidationStatus === 'REJECTED_MAX_ATR',
      momentumExhaustedBlocked: Boolean(momentumExhaustion?.blocksCurrentProposal),
      toleranceApplied: guard.atrToleranceApplied,
      toleranceNote: guard.toleranceNote,
      atrCeilingUsd: guard.ceilingUsd,
      effectiveSpreadUsd: guard.effectiveSpreadUsd,
      observedSpreadUsd: effectiveObservedSpread,
      sessionMaxSpreadUsd: guard.sessionMaxSpreadUsd,
      meja5GuardTier: m5Guard?.guardTier,
      meja5GuardAdjustmentSummary: m5RingAdj?.summary,
      reasons: standbyReasons,
      headline:
        guard.aiGuardTier === 'VETO_KERAS'
          ? 'STANDBY · AI INDIKATOR VETO KERAS AKTIF'
          : momentumExhaustion?.status === 'MOMENTUM_EXHAUSTED'
            ? `STANDBY · MOMENTUM_EXHAUSTED (${momentumExhaustion.exhaustedDirection})`
            : retraceTimingBlocked
              ? `STANDBY · MENUNGGU PULLBACK ${bias === 'BUY' ? 'DISCOUNT/OTE' : 'PREMIUM/OTE'} (${oteRetracementPct.toFixed(1)}%)`
              : guard.aiGuardTier === 'WASPADA'
                ? `STANDBY · AI GUARD WASPADA (+${guard.confluencePenalty} SKOR)`
                : 'STANDBY · AI GUARD AMAN · SIAP INTRADAY M15',
      checkedAt: nowIso,
    };
  }

  const reasons: string[] = [];
  const toleranceNotes: string[] = [];
  if (guard.atrToleranceApplied && guard.toleranceNote) {
    toleranceNotes.push(guard.toleranceNote);
  }
  let biasAligned = true;
  let atrSafe = true;
  let sessionSafe = true;
  let dangerZoneClear = true;
  const slValidationRejected = dynamicRiskPlan.slValidationStatus === 'REJECTED_MAX_ATR';

  // 1. Synergy Bias + M15 ADX/DI_Diff Check
  if (bias === 'NEUTRAL' || proposalDirection !== bias) {
    biasAligned = false;
    reasons.push(
      `Sinergi Bias Intraday M15 (${bias}) tidak selaras dengan proposal ${proposalDirection}.`
    );
  }
  if (!sixTfAdxDiffSynergy.m15AdxPassed || !sixTfAdxDiffSynergy.m15DiffPassed) {
    const opSym = adxOperator === 'LTE' ? '≤' : '≥';
    biasAligned = false;
    reasons.push(
      `[ADX/DMS M15] ADX ${adxM15.toFixed(1)} (target ${opSym}${adxThresholdM15}) atau DI_Diff ${diDiffM15.toFixed(1)} (target ≥${diffThresholdM15.toFixed(1)}) belum lolos syarat Intraday M15.`
    );
  }
  if (slValidationRejected) {
    atrSafe = false;
    reasons.push(dynamicRiskPlan.slValidationNote);
  }
  if (dynamicRiskPlan.rrSafetyFloorBlocked) {
    atrSafe = false;
    reasons.push(
      dynamicRiskPlan.rrRationale ||
        'RR_BELOW_SAFETY_FLOOR: 1.2× SL melampaui 80% AvgRange20 M15 — entry ICT diblokir.'
    );
  }

  // 2. Exclusive AI Indicator Volatility & Spread Guard (Harmonized with Meja 5)
  if (guard.hardVolatilityVeto) {
    atrSafe = false;
    reasons.push(guard.hardVetoReason);
  }

  // Spread Guard Selaras Sesi: toleransi tipis (+15%) untuk konfluensi kuat; blokir bila benar-benar ekstrem
  if (effectiveObservedSpread > spreadExtremeCapUsd) {
    atrSafe = false;
    reasons.push(
      `AI Indikator VETO SPREAD EKSTREM: Spread teramati $${effectiveObservedSpread.toFixed(2)} melewati batas ekstrem sesi $${spreadExtremeCapUsd.toFixed(2)} (Plafon sesi $${guard.sessionMaxSpreadUsd.toFixed(2)}).`
    );
  } else if (effectiveObservedSpread > guard.sessionMaxSpreadUsd) {
    if (strongProposalConfluence && effectiveObservedSpread <= spreadToleranceCapUsd) {
      toleranceNotes.push(
        `Toleransi tipis spread sesi ($${effectiveObservedSpread.toFixed(2)} vs plafon $${guard.sessionMaxSpreadUsd.toFixed(2)} · batas toleransi $${spreadToleranceCapUsd.toFixed(2)}) diterima untuk proposal konfluensi kuat.`
      );
    } else {
      atrSafe = false;
      reasons.push(
        `AI Indikator VETO SPREAD SESI: Spread teramati $${effectiveObservedSpread.toFixed(2)} > plafon sesi $${guard.sessionMaxSpreadUsd.toFixed(2)}.`
      );
    }
  }

  // 3. Core Session / Cooldown / Side Caution Rule Checks
  if (isWeekendWita) {
    sessionSafe = false;
    reasons.push('Pasar akhir pekan tutup (WITA).');
  }
  if (auditorCooldownActive) {
    sessionSafe = false;
    reasons.push('AI Indikator sedang memberlakukan Cooldown pasca evaluasi risiko.');
  }
  let bypassedOcoPauseSide = false;
  if (
    (proposalDirection === 'BUY' && buyCautionMode === 'PAUSE_SIDE') ||
    (proposalDirection === 'SELL' && sellCautionMode === 'PAUSE_SIDE')
  ) {
    const canBypassPauseSideForSafeIntraday =
      sessionAtrSafe &&
      !marketStructureSynergy.opposingZoneBlocking &&
      sixTfAdxDiffSynergy.m15AdxPassed &&
      sixTfAdxDiffSynergy.m15DiffPassed;
    if (canBypassPauseSideForSafeIntraday) {
      bypassedOcoPauseSide = true;
    } else {
      sessionSafe = false;
      reasons.push(`Sisi ${proposalDirection} sedang berstatus PAUSE_SIDE oleh AI Auditor.`);
    }
  }

  // 4. Core Danger Area Rules (High-Impact News <= 15m, Hard Opposing Structure Zone, Extreme Chasing)
  const imminentHighNews = (newsIntel?.activeCatalystEvents || []).find(
    (ev) => ev.impact === 'High' && Math.abs(ev.minutesUntilRelease) <= 15
  );
  if (imminentHighNews) {
    dangerZoneClear = false;
    reasons.push(
      `Area Bahaya News High-Impact (${imminentHighNews.currency}: ${imminentHighNews.title}).`
    );
  }
  if (marketStructureSynergy.opposingZoneBlocking && marketStructureSynergy.synergyMode !== 'FULL_CONFLUENCE') {
    dangerZoneClear = false;
    reasons.push(
      `Market Structure AI Indikator: harga menabrak zona lawan (${marketStructureSynergy.opposingZoneLabel || 'SBR/RBS/Supply/Demand Lawan'}).`
    );
  }
  if (retraceTimingBlocked) {
    dangerZoneClear = false;
    reasons.push(
      retraceTimingReason ||
        `Peta Struktur ICT M15: harga belum masuk zona ${proposalDirection === 'BUY' ? 'DISCOUNT/OTE + Retest OB/FVG' : 'PREMIUM/OTE + Retest OB/FVG'} (OTE ${oteRetracementPct.toFixed(1)}%). Tunggu pullback/retest.`
    );
  } else if (!oteInZone && guard.aiGuardTier === 'WASPADA') {
    dangerZoneClear = false;
    reasons.push(
      `AI Guard WASPADA: harga wajib masuk zona ${proposalDirection === 'BUY' ? 'Discount/OTE' : 'Premium/OTE'} Peta Struktur ICT M15 sebelum entry.`
    );
  }

  let momentumExhaustedBlocked = false;
  if (
    momentumExhaustion?.status === 'MOMENTUM_EXHAUSTED' &&
    momentumExhaustion.exhaustedDirection === proposalDirection
  ) {
    momentumExhaustedBlocked = true;
    dangerZoneClear = false;
    const oppDir = proposalDirection === 'BUY' ? 'SELL' : 'BUY';
    reasons.push(
      `MOMENTUM_EXHAUSTED (${proposalDirection}): Pergerakan ${proposalDirection} sudah jenuh (${momentumExhaustion.extensionSummary}; konfirmasi: ${momentumExhaustion.weakeningSignals.join(' + ')}). Entry baru arah ${proposalDirection} ditahan; setup valid arah ${oppDir} tetap diizinkan.`
    );
  }

  const combinedToleranceNote = toleranceNotes.length > 0 ? toleranceNotes.join(' | ') : undefined;
  const vetoed = !biasAligned || !atrSafe || !sessionSafe || !dangerZoneClear;
  if (vetoed) {
    const oppDir = proposalDirection === 'BUY' ? 'SELL' : 'BUY';
    return {
      verdict: 'VETOED',
      proposedDirection: proposalDirection,
      biasAligned,
      atrSafe,
      sessionSafe,
      dangerZoneClear,
      aiGuardTier: guard.aiGuardTier,
      spikeRatioVsBaseline: guard.rollingRatio,
      confluencePenalty: guard.confluencePenalty,
      slValidationRejected,
      momentumExhaustedBlocked,
      toleranceApplied: toleranceNotes.length > 0,
      toleranceNote: combinedToleranceNote,
      atrCeilingUsd: guard.ceilingUsd,
      effectiveSpreadUsd: guard.effectiveSpreadUsd,
      observedSpreadUsd: effectiveObservedSpread,
      sessionMaxSpreadUsd: guard.sessionMaxSpreadUsd,
      meja5GuardTier: m5Guard?.guardTier,
      meja5GuardAdjustmentSummary: m5RingAdj?.summary,
      vetoAuthority: 'MEJA_7_AI_INDICATOR',
      failClosedVeto: false,
      reasons,
      headline: momentumExhaustedBlocked
        ? `MOMENTUM_EXHAUSTED · TAHAN ${proposalDirection} M15 (${oppDir} DIIZINKAN)`
        : `VETO AI INDIKATOR (${guard.aiGuardTier}) · TOLAK ${proposalDirection} M15`,
      checkedAt: nowIso,
      bypassedOcoPauseSide,
    };
  }

  const slCapTag =
    dynamicRiskPlan.slValidationStatus === 'CAPPED_MAX_ATR' && dynamicRiskPlan.cappedFromRawSlUsd
      ? ` [SL Cap dari $${dynamicRiskPlan.cappedFromRawSlUsd.toFixed(2)}]`
      : '';
  const oppositeExhaustionNote =
    momentumExhaustion?.status === 'MOMENTUM_EXHAUSTED' &&
    momentumExhaustion.exhaustedDirection &&
    momentumExhaustion.exhaustedDirection !== proposalDirection
      ? ` · Setup arah berlawanan ${proposalDirection} diizinkan (sisi ${momentumExhaustion.exhaustedDirection} MOMENTUM_EXHAUSTED)`
      : '';
  const approvedReason =
    `AI Indikator APPROVED [${guard.aiGuardTier} · ATR $${guard.unifiedAtrM15.toFixed(2)}/$${guard.ceilingUsd.toFixed(2)} · ${guard.rollingRatio.toFixed(2)}× baseline · Spread $${guard.effectiveSpreadUsd.toFixed(2)}]: ` +
    `${marketStructureSynergy.synergyMode === 'FULL_CONFLUENCE' ? 'Konfluensi Penuh M15+6TF+Struktur' : 'Intraday M15 Qualified'}, ` +
    `SL Dinamis ${dynamicRiskPlan.anchorType}${dynamicRiskPlan.anchorRelaxationActive ? ' (Relaksasi)' : ''} $${dynamicRiskPlan.slDistanceUsd.toFixed(2)} (${dynamicRiskPlan.slToAtrRatio.toFixed(2)}× ATR)${slCapTag} · TP Dynamic RR 1:${dynamicRiskPlan.rrRatio.toFixed(1)} $${dynamicRiskPlan.tpDistanceUsd.toFixed(2)} · Lot ${dynamicRiskPlan.calculatedLot.toFixed(2)}.` +
    oppositeExhaustionNote +
    (combinedToleranceNote ? ` · ${combinedToleranceNote}` : '');

  return {
    verdict: 'APPROVED',
    proposedDirection: proposalDirection,
    biasAligned: true,
    atrSafe: true,
    sessionSafe: true,
    dangerZoneClear: true,
    aiGuardTier: guard.aiGuardTier,
    spikeRatioVsBaseline: guard.rollingRatio,
    confluencePenalty: guard.confluencePenalty,
    slValidationRejected: false,
    momentumExhaustedBlocked: false,
    toleranceApplied: toleranceNotes.length > 0,
    toleranceNote: combinedToleranceNote,
    atrCeilingUsd: guard.ceilingUsd,
    effectiveSpreadUsd: guard.effectiveSpreadUsd,
    observedSpreadUsd: effectiveObservedSpread,
    sessionMaxSpreadUsd: guard.sessionMaxSpreadUsd,
    meja5GuardTier: m5Guard?.guardTier,
    meja5GuardAdjustmentSummary: m5RingAdj?.summary,
    vetoAuthority: 'MEJA_7_AI_INDICATOR',
    failClosedVeto: false,
    reasons: [approvedReason],
    bypassedOcoPauseSide,
    headline: `APPROVED AI INDIKATOR (${guard.aiGuardTier}) · EKSEKUSI ${proposalDirection} RR 1:${dynamicRiskPlan.rrRatio.toFixed(1)}`,
    checkedAt: nowIso,
  };
}

/**
 * Timestamp-guarded 90-second Agent 1 <-> AI Indicator QnA State Machine.
 * Triggers ONLY when bias/structure changes OR session changes, with a strict 5-minute cooldown
 * so it NEVER retriggers repeatedly every tick/frame.
 */
function updateAgent1QnaSession(params: {
  nowMs: number;
  activeSession: string;
  bias: RingSquadBiasDirection;
  marketStructureSynergy: RingSquadMarketStructureSynergy;
  dynamicRiskPlan: RingSquadDynamicRiskPlan;
  sixTfSynergy: RingSquadSixTfSynergy;
  aiGuardTier: RingSquadAiGuardTier;
  emittedLogs: RingSquadLogEntry[];
}): RingSquadAgent1QnaSession {
  const {
    nowMs,
    activeSession,
    bias,
    marketStructureSynergy,
    dynamicRiskPlan,
    sixTfSynergy,
    aiGuardTier,
    emittedLogs,
  } = params;

  const structureSig = `${bias}|${marketStructureSynergy.synergyMode}|${marketStructureSynergy.marketStructureBias}|${marketStructureSynergy.activePattern}`;
  const isFirstInit = !state.lastQnaSessionKey && !state.lastQnaStructureSig;
  const sessionChanged = Boolean(state.lastQnaSessionKey && state.lastQnaSessionKey !== activeSession);
  const structureChanged = Boolean(state.lastQnaStructureSig && state.lastQnaStructureSig !== structureSig);

  const currentlyActive = state.qnaStartedAtMs > 0 && nowMs < state.qnaEndsAtMs;
  const cooldownExpired = nowMs >= state.qnaCooldownUntilMs;

  // Log completion once when 90s QnA finishes
  if (
    !currentlyActive &&
    state.qnaSessionId &&
    state.qnaEndsAtMs > 0 &&
    nowMs >= state.qnaEndsAtMs &&
    state.lastQnaEndLoggedId !== state.qnaSessionId
  ) {
    state.lastQnaEndLoggedId = state.qnaSessionId;
    pushRingLog(
      '[RING-A1 QNA]',
      `Sesi QnA 90 detik Agent 1 ↔ AI Indikator selesai (${state.qnaTriggerReason}). Agent 1 kembali ke Trading Ring · Cooldown 5 menit aktif.`,
      'info',
      emittedLogs
    );
    savePersistedState();
  }

  let didTrigger = false;
  if (!currentlyActive && cooldownExpired) {
    if (sessionChanged || structureChanged || (isFirstInit && bias !== 'NEUTRAL')) {
      const reason = sessionChanged
        ? `Ganti Sesi (${state.lastQnaSessionKey} → ${activeSession})`
        : structureChanged
          ? `Perubahan Bias/Struktur (${bias} · ${marketStructureSynergy.synergyMode})`
          : `Sinkronisasi Awal Intraday M15 (${bias} · ${activeSession})`;
      state.qnaSessionId = `qna-${nowMs}`;
      state.qnaTriggerReason = reason;
      state.qnaStartedAtMs = nowMs;
      state.qnaEndsAtMs = nowMs + QNA_DURATION_MS;
      state.qnaCooldownUntilMs = nowMs + QNA_DURATION_MS + QNA_COOLDOWN_MS;
      state.lastQnaSessionKey = activeSession;
      state.lastQnaStructureSig = structureSig;
      didTrigger = true;
      pushRingLog(
        '[RING-A1 QNA]',
        `Agent 1 berjalan ke Meja 7 (AI Indikator) untuk QnA sinkronisasi 90 detik · Pemicu: ${reason}.`,
        'cyber',
        emittedLogs
      );
      savePersistedState();
    }
  }

  // Keep baseline signatures recorded on first cold boot even when NEUTRAL so next shift triggers cleanly
  if (!didTrigger && isFirstInit) {
    state.lastQnaSessionKey = activeSession;
    state.lastQnaStructureSig = structureSig;
    savePersistedState();
  } else if (!didTrigger && !currentlyActive && (sessionChanged || structureChanged)) {
    // Update tracked signature silently while on 5-min cooldown
    state.lastQnaSessionKey = activeSession;
    state.lastQnaStructureSig = structureSig;
  }

  const active = state.qnaStartedAtMs > 0 && nowMs < state.qnaEndsAtMs;
  const elapsedMs = active ? Math.max(0, nowMs - state.qnaStartedAtMs) : 0;
  const remainingSec = active ? Math.max(0, Math.ceil((state.qnaEndsAtMs - nowMs) / 1000)) : 0;
  const cooldownRemainingSec = active
    ? 0
    : Math.max(0, Math.ceil((state.qnaCooldownUntilMs - nowMs) / 1000));

  // Alternating 10-second QnA turns (9 turns total over 90s)
  const turnIndex = active ? Math.min(8, Math.floor(elapsedMs / 10_000)) : 0;
  const speaker: 'AGENT_1' | 'AI_INDICATOR' = turnIndex % 2 === 0 ? 'AGENT_1' : 'AI_INDICATOR';

  const qnaScript: Array<{ a1: string; ai: string }> = [
    {
      a1: `Lapor M7: Bias M15 ${bias}, 6-TF ${marketStructureSynergy.sixTfBias} (${sixTfSynergy.totalScore6Tf} pts). Konfirmasi struktur?`,
      ai: `M7 Konfirmasi: Struktur ${marketStructureSynergy.activePattern} · Zona ${marketStructureSynergy.activeZone}.`,
    },
    {
      a1: `Cek sinergi: Mode ${marketStructureSynergy.synergyMode === 'FULL_CONFLUENCE' ? 'Konfluensi Penuh' : 'M15 Intraday Qualified'}, aman dievaluasi?`,
      ai:
        marketStructureSynergy.synergyMode === 'FULL_CONFLUENCE'
          ? `Prioritas PENUH untuk ${bias} M15! Selaras 6-TF & Market Structure.`
          : `6-TF transisi: tetap evaluasi Intraday ${bias} pakai skor normal asal ADX/Diff M15 lolos.`,
    },
    {
      a1: `Rencana A6: Anchor SL ${dynamicRiskPlan.anchorType} ($${dynamicRiskPlan.slDistanceUsd.toFixed(2)} · ${dynamicRiskPlan.slToAtrRatio.toFixed(2)}×ATR), TP RR 1:2 $${dynamicRiskPlan.tpDistanceUsd.toFixed(2)}.`,
      ai: `RR 1:2 terkunci! Lot stabil ${dynamicRiskPlan.calculatedLot.toFixed(2)}, BE Entry±$0.25 di 1.0×SL & Early Cut ADX>22.`,
    },
    {
      a1: `Bagaimana status ATR Guard sesi ${activeSession} dengan spread tetap $0.22?`,
      ai:
        aiGuardTier === 'VETO_KERAS'
          ? `VETO KERAS aktif di ${activeSession}! Tahan entry sampai spike ATR mereda.`
          : aiGuardTier === 'WASPADA'
            ? `Guard WASPADA: perketat konfluensi tanpa blokir penuh, wajib disiplin zona OTE.`
            : `Guard AMAN di ${activeSession}. Eksekusi Intraday M15 diizinkan penuh.`,
    },
    {
      a1: `Siap M7! Seluruh arahan sinergi & RR 1:2 diteruskan ke Agent 2–6 Ring Squad.`,
      ai: `Diterima Agent 1. Jaga isolasi tiket "ICT-DMS-RING" dan lapor tiap perubahan sesi.`,
    },
  ];

  const pairIdx = Math.min(qnaScript.length - 1, Math.floor(turnIndex / 2));
  const currentPair = qnaScript[pairIdx];
  const agent1Line = currentPair.a1;
  const aiIndicatorLine = currentPair.ai;
  const activeLine = speaker === 'AGENT_1' ? agent1Line : aiIndicatorLine;

  return {
    sessionId: state.qnaSessionId || 'idle',
    active,
    triggerReason: state.qnaTriggerReason || 'Menunggu perubahan bias/struktur atau sesi',
    startedAt: state.qnaStartedAtMs > 0 ? new Date(state.qnaStartedAtMs).toISOString() : '',
    endsAt: state.qnaEndsAtMs > 0 ? new Date(state.qnaEndsAtMs).toISOString() : '',
    cooldownUntil:
      state.qnaCooldownUntilMs > 0 ? new Date(state.qnaCooldownUntilMs).toISOString() : '',
    durationSec: Math.round(QNA_DURATION_MS / 1000),
    remainingSec,
    cooldownRemainingSec,
    turnIndex,
    speaker,
    agent1Line,
    aiIndicatorLine,
    activeLine,
  };
}

/**
 * Agent 6 Post-Trade Auditor: evaluates closed Ring Squad trades, detects error patterns,
 * updates adaptive squad rules, and reports findings back to AI Indicator.
 */
function runAgent6PostTradeAudit(params: {
  closedTrade: RingSquadActiveTrade;
  closePrice: number;
  pnlUsd: number;
  atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
  nowMs: number;
  emittedLogs: RingSquadLogEntry[];
}): RingSquadAuditRecord {
  const { closedTrade, closePrice, pnlUsd, atrVolatilitySynergy, nowMs, emittedLogs } = params;
  const outcome: 'WIN' | 'LOSS' | 'BE' =
    pnlUsd > 0.5 ? 'WIN' : pnlUsd < -0.5 ? 'LOSS' : 'BE';

  state.stats.totalTrades += 1;
  state.stats.netPnlUsd = Number((state.stats.netPnlUsd + pnlUsd).toFixed(2));
  if (outcome === 'WIN') {
    state.stats.wins += 1;
    state.stats.consecutiveLosses = 0;
    state.adaptiveMinScoreBoost = Math.max(0, state.adaptiveMinScoreBoost - 5);
    state.lastBoostDecayAtMs = nowMs;
  } else if (outcome === 'LOSS') {
    state.stats.losses += 1;
    state.stats.consecutiveLosses += 1;
    state.adaptiveMinScoreBoost = Math.min(18, state.adaptiveMinScoreBoost + 6);
    state.postLossCooldownUntilMs = nowMs + 3 * 60_000;
    state.lastBoostDecayAtMs = nowMs;
  } else {
    state.stats.be += 1;
  }

  const setup = closedTrade.setupSummary;
  let detectedMistakePattern = 'Eksekusi Intraday M15 RR 1:2 bersih searah sinergi ADX/DMS & struktur.';
  let adaptiveFeedback = 'Pertahankan anchor SL dinamis (Sweep→OB→FVG), auto-lot stabil, & BE Entry±$0.25.';

  if (outcome === 'LOSS') {
    if (!setup.includes('Sweep+MSS')) {
      detectedMistakePattern = 'Entry M15 dilakukan sebelum Liquidity Sweep + MSS terkonfirmasi ganda.';
      adaptiveFeedback =
        'Agent 2–4: Naikkan ambang konfluensi (+6) & pastikan Sweep+MSS rapi sebelum lapor AI Indikator.';
    } else if (!setup.includes('OTE')) {
      detectedMistakePattern = 'Lokasi entry kurang dalam di zona Optimal Trade Entry (Discount/Premium).';
      adaptiveFeedback =
        'Agent 5: Perketat penempatan di Discount/Premium OTE agar jarak SL dinamis tetap efisien (<1.5× ATR).';
    } else if (
      atrVolatilitySynergy &&
      atrVolatilitySynergy.atrVsSessionBaseline >= 1.35
    ) {
      detectedMistakePattern = `Volatilitas ATR M15 tinggi (${atrVolatilitySynergy.atrVsSessionBaseline.toFixed(2)}× baseline) memicu retest dalam pada struktur M15.`;
      adaptiveFeedback =
        'Agent 6 (Analis): Laporkan lonjakan ATR ke AI Indikator agar pengetatan WASPADA & auto-lot tetap terukur.';
    } else {
      detectedMistakePattern = 'Ayunan intraday M15 kehilangan dorongan +DI/-DI sebelum menyentuh 1.0× SL.';
      adaptiveFeedback =
        'Agent 1–6: Jeda evaluasi 3 menit & pastikan konfluensi Market Structure AI Indikator bersih.';
    }
    state.adaptiveGuardNote = adaptiveFeedback;
    state.lastReviewBubble = `Audit LOSS: ${detectedMistakePattern.slice(0, 42)}...`;
  } else if (outcome === 'WIN') {
    state.adaptiveGuardNote = `Blueprint WIN RR 1:2 +$${pnlUsd.toFixed(2)} (${setup}) terverifikasi. Skor min ${BASE_MIN_CONFLUENCE + state.adaptiveMinScoreBoost}.`;
    state.lastReviewBubble = `WIN +$${pnlUsd.toFixed(2)} (RR 1:2)! Lapor M7`;
  } else {
    state.lastReviewBubble = `Audit BE ($${pnlUsd.toFixed(2)} · Spread Covered) -> Lapor M7`;
  }

  state.reviewHoldUntilMs = nowMs + 45_000;

  const aiIndicatorAck =
    outcome === 'LOSS'
      ? `AI Indikator menerima audit LOSS Ring Squad: skor konfluensi disesuaikan bertahap (+${state.adaptiveMinScoreBoost} pts) tanpa mengunci sesi.`
      : `AI Indikator mencatat hasil ${outcome} (${pnlUsd >= 0 ? '+' : ''}$${pnlUsd.toFixed(2)}) ke memori Intraday M15.`;

  const record: RingSquadAuditRecord = {
    id: `audit-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    ticketId: closedTrade.ticketId,
    direction: closedTrade.direction,
    lotSize: closedTrade.lotSize,
    entryPrice: closedTrade.entryPrice,
    closePrice: Number(closePrice.toFixed(2)),
    outcome,
    pnlUsd: Number(pnlUsd.toFixed(2)),
    setupSummary: closedTrade.setupSummary,
    detectedMistakePattern,
    adaptiveFeedback,
    reportedToAiIndicator: true,
    aiIndicatorAck,
    auditedAt: new Date(nowMs).toISOString(),
  };

  state.recentAudits = [record, ...state.recentAudits].slice(0, 30);

  pushRingLog(
    '[RING-A6 AUDIT]',
    `Post-Trade ${outcome} (${closedTrade.direction} ${closedTrade.lotSize.toFixed(2)} lot · PnL ${pnlUsd >= 0 ? '+' : ''}$${pnlUsd.toFixed(2)}) · Pola: ${detectedMistakePattern} · Masukan Tim: ${adaptiveFeedback}`,
    outcome === 'WIN' ? 'success' : outcome === 'LOSS' ? 'warning' : 'info',
    emittedLogs
  );
  pushRingLog('[AI-IND ← RING-A6]', aiIndicatorAck, 'cyber', emittedLogs);

  savePersistedState();
  return record;
}

/**
 * Main Evaluation & Parallel Live Exness Execution Tick for ICT-DMS Ring Squad
 * (Mode Intraday M15 · Tiket Terisolasi "ICT-DMS-RING" · SL Dinamis + RR 1:2 · Spread Tetap $0.22 USD).
 */
export async function evaluateAndRunRingSquad(
  ctx: RingSquadEvalContext
): Promise<{
  snapshot: IctDmsRingSquadSnapshot;
  emittedLogs: RingSquadLogEntry[];
}> {
  const nowMs = ctx.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const emittedLogs: RingSquadLogEntry[] = [];

  const safeBid = Number.isFinite(ctx.bid) && ctx.bid > 0 ? ctx.bid : 0;
  const safeAsk = Number.isFinite(ctx.ask) && ctx.ask > 0 ? ctx.ask : safeBid;
  const safeAdxM15 = Number.isFinite(ctx.adxM15) ? ctx.adxM15 : 0;
  const safePlusDiM15 = Number.isFinite(ctx.plusDiM15) ? ctx.plusDiM15 : 0;
  const safeMinusDiM15 = Number.isFinite(ctx.minusDiM15) ? ctx.minusDiM15 : 0;
  // Samakan 100% referensi ATR M15 dengan Meja 5 & AI Indikator sebagai single source of truth
  const safeAtrM15 = Number(
    (
      ctx.atrVolatilitySynergy?.meja5AtrGuard?.liveAtrM15 ??
      ctx.atrVolatilitySynergy?.atrM15 ??
      (Number.isFinite(ctx.atrM15) && ctx.atrM15 > 0 ? ctx.atrM15 : 2.5)
    ).toFixed(2)
  );
  const observedBrokerSpreadUsd = Number(
    Math.max(
      FIXED_SPREAD_USD,
      Number.isFinite(ctx.observedBrokerSpreadUsd) && (ctx.observedBrokerSpreadUsd as number) > 0
        ? Number(ctx.observedBrokerSpreadUsd)
        : ctx.atrVolatilitySynergy?.meja5AtrGuard?.observedBrokerSpreadUsd ??
          (Number.isFinite(ctx.spread) && ctx.spread > 0 ? ctx.spread : FIXED_SPREAD_USD)
    ).toFixed(2)
  );

  const spotPrice = Number(((safeBid + safeAsk) / 2).toFixed(2));
  const adxThresholdM15 = Math.max(
    0,
    Math.min(100, Number(ctx.adxThresholdM15 ?? ctx.sessionParams6Tf?.adxM15 ?? 15))
  );
  const diffThresholdM15 = Math.max(
    0.5,
    Math.min(8.0, Number(ctx.diffThresholdM15 ?? ctx.sessionParams6Tf?.diffM15 ?? 1.5))
  );
  const adxOperator: AdxOperator = ctx.adxOperator === 'LTE' ? 'LTE' : 'GTE';
  const diDiffM15 = Number(Math.abs(safePlusDiM15 - safeMinusDiM15).toFixed(2));

  const kz = resolveSessionKillzone(ctx.sessionClock);
  const guardMeta = resolveAiIndicatorGuardTier({
    atrVolatilitySynergy: ctx.atrVolatilitySynergy,
    atrM15: safeAtrM15,
  });
  // Session-agnostic ATR safety: Tim ICT aktif di SEMUA sesi berjalan (Asia, London, Overlap, NY) selama ATR aman & bukan akhir pekan — tanpa status "menunggu sesi"!
  const sessionAtrSafe = !guardMeta.hardVolatilityVeto && !ctx.isWeekendWita;
  const activeSessionLabel = ctx.sessionClock?.isLondonNyOverlap
    ? 'Overlap London–NY'
    : kz.activeSession;

  // 1. Intraday M15 Bias + 6-TF + Market Structure AI Indikator Synergy (Independen dari lock 1-arah OCO di semua sesi aktif selama ATR aman)
  const biasSync = resolveIntradayBiasAndStructureSynergy({
    ocoEffectiveBias: ctx.ocoEffectiveBias || 'HOLD',
    ocoBiasReason: ctx.ocoBiasReason,
    ocoBiasMandate: ctx.ocoBiasMandate,
    ocoBiasAlignmentStatus: ctx.ocoBiasAlignmentStatus,
    sessionAtrSafe,
    activeSessionLabel,
    adxM15: safeAdxM15,
    plusDiM15: safePlusDiM15,
    minusDiM15: safeMinusDiM15,
    diDiffM15,
    adxThresholdM15,
    diffThresholdM15,
    adxOperator,
    marketStructure: ctx.marketStructure,
  });
  const {
    bias,
    biasReason,
    synergyBonus,
    marketStructureSynergy,
    decoupledFromOcoLock,
    bypassedOcoConstraint,
  } = biasSync;

  if (bias !== state.lastBias) {
    const prevBias = state.lastBias;
    state.lastBias = bias;
    state.biasChangedAt = nowIso;
    pushRingLog(
      '[RING-A1 SYNERGY]',
      `Sinkronisasi Intraday M15 (${marketStructureSynergy.synergyMode}): ${prevBias} → ${bias} · ${biasReason}`,
      bias === 'NEUTRAL' ? 'info' : 'cyber',
      emittedLogs
    );
    savePersistedState();
  }

  // 2. Capital Tier Scale (3x Rule) for Risk-Stabilized Target Risk USD
  const lotCalc = computeRingSquadCompoundingLot(ctx.equityIdr, ctx.baseBalanceIdr);
  const activeWitaSession: TradingSessionKey = ctx.sessionClock?.activeSession || 'Asia';
  const safeUsdIdrRate = Math.max(1000, Number(ctx.usdIdrRate) || 15850);
  let ictSessionLocked = false;
  let ictFloatingIdr = 0;

  // 3. Reconcile Live Open Isolated Position ("ICT-DMS-RING") + Independent Tim ICT Session Target Guard + Spread-Covered BE + Early Cut
  if (Array.isArray(ctx.allBrokerPositions)) {
    const liveRingPos = ctx.allBrokerPositions.find((p) => isRingSquadBrokerPosition(p)) || null;
    if (liveRingPos) {
      const floatingUsd = estimateFloatingUsd(
        liveRingPos,
        ctx.usdIdrRate,
        ctx.accountCurrency || 'IDR'
      );
      ictFloatingIdr = Math.round(floatingUsd * safeUsdIdrRate);
      const activeEntry = Number((liveRingPos.openPrice || state.activeTrade?.entryPrice || 0).toFixed(2));
      const activeSl = Number((liveRingPos.sl || state.activeTrade?.slPrice || 0).toFixed(2));
      const activeTp = Number((liveRingPos.tp || state.activeTrade?.tpPrice || 0).toFixed(2));
      const inferredSlDist =
        state.activeTrade?.slDistanceUsd && state.activeTrade.slDistanceUsd > 0
          ? state.activeTrade.slDistanceUsd
          : activeEntry > 0 && activeTp > 0
            ? Number((Math.abs(activeTp - activeEntry) / RR_RATIO).toFixed(2))
            : activeEntry > 0 && activeSl > 0
              ? Number(Math.abs(activeEntry - activeSl).toFixed(2))
              : Number((safeAtrM15 * 0.85 + FIXED_SPREAD_USD).toFixed(2));
      const inferredTpDist = Number((inferredSlDist * RR_RATIO).toFixed(2));
      const beTriggerPrice =
        activeEntry > 0 && inferredSlDist > 0
          ? Number(
              (liveRingPos.direction === 'BUY'
                ? activeEntry + inferredSlDist
                : activeEntry - inferredSlDist
              ).toFixed(2)
            )
          : undefined;
      const beLockPrice =
        activeEntry > 0
          ? Number(
              (liveRingPos.direction === 'BUY'
                ? activeEntry + BE_LOCK_OFFSET_USD
                : activeEntry - BE_LOCK_OFFSET_USD
              ).toFixed(2)
            )
          : undefined;

      const alreadyAtSpreadBe =
        activeEntry > 0 &&
        beLockPrice !== undefined &&
        ((liveRingPos.direction === 'BUY' && activeSl >= beLockPrice - 0.03) ||
          (liveRingPos.direction === 'SELL' && activeSl > 0 && activeSl <= beLockPrice + 0.03));

      const diReversedAgainstPos =
        (liveRingPos.direction === 'BUY' && safeMinusDiM15 > safePlusDiM15) ||
        (liveRingPos.direction === 'SELL' && safePlusDiM15 > safeMinusDiM15);
      const earlyCutSignalNow = diReversedAgainstPos && safeAdxM15 > EARLY_CUT_ADX_THRESHOLD;
      const earlyCutReason = earlyCutSignalNow
        ? `DI M15 berbalik melawan ${liveRingPos.direction} (+DI ${safePlusDiM15.toFixed(1)} vs -DI ${safeMinusDiM15.toFixed(1)}) dengan ADX ${safeAdxM15.toFixed(1)} > ${EARLY_CUT_ADX_THRESHOLD}`
        : undefined;

      if (state.activeTrade) {
        state.activeTrade = {
          ...state.activeTrade,
          ticketId: liveRingPos.id,
          entryPrice: activeEntry || state.activeTrade.entryPrice,
          slPrice: activeSl || state.activeTrade.slPrice,
          tpPrice: activeTp || state.activeTrade.tpPrice,
          slDistanceUsd: inferredSlDist,
          tpDistanceUsd: inferredTpDist,
          floatingUsd,
          beTriggerPrice,
          beLockPrice,
          beApplied: Boolean(state.activeTrade.beApplied || alreadyAtSpreadBe),
          beAppliedAt: state.activeTrade.beAppliedAt ?? (alreadyAtSpreadBe ? nowIso : null),
          earlyCutSignalActive: earlyCutSignalNow,
          earlyCutReason,
        };
      } else {
        const riskUsd = Number((inferredSlDist * (liveRingPos.volume || 0.01) * 100).toFixed(2));
        state.activeTrade = {
          ticketId: liveRingPos.id,
          direction: liveRingPos.direction,
          lotSize: liveRingPos.volume,
          entryPrice: activeEntry,
          slPrice: activeSl,
          tpPrice: activeTp,
          slUsd: riskUsd,
          tpUsd: Number((riskUsd * RR_RATIO).toFixed(2)),
          slDistanceUsd: inferredSlDist,
          tpDistanceUsd: inferredTpDist,
          openedAt: liveRingPos.openTime || nowIso,
          setupSummary: `${liveRingPos.direction} Intraday M15 (ICT-DMS-RING)`,
          confluenceScore: 75,
          floatingUsd,
          sessionLabel: ctx.sessionClock?.activeSession || 'Active',
          beTriggerPrice,
          beLockPrice,
          beApplied: alreadyAtSpreadBe,
          beAppliedAt: alreadyAtSpreadBe ? nowIso : null,
          earlyCutSignalActive: earlyCutSignalNow,
          earlyCutReason,
        };
      }

      // 3.0 Evaluate Independent Tim ICT Session Target (-Rp 250rb / +Rp 500rb) BEFORE Early Cut / BE / SL Modification
      const ictGuardInTrade = evaluateTeamSessionTarget({
        team: 'ict',
        floatingPnlIdr: ictFloatingIdr,
        activeSession: activeWitaSession,
        nowMs,
      });
      ictSessionLocked = ictGuardInTrade.locked;
      if (ictGuardInTrade.lockAlertLog) {
        pushRingLog(
          ictGuardInTrade.lockAlertLog.division,
          ictGuardInTrade.lockAlertLog.message,
          ictGuardInTrade.lockAlertLog.type,
          emittedLogs
        );
      }

      // 3.0B Force Close (Market Close) isolated ICT-DMS-RING position immediately upon Session Lock (Loss Limit OR Target Profit)
      let closedBySessionLock = false;
      if (
        ictSessionLocked &&
        ctx.allowLiveExecution &&
        ctx.closeLivePosition &&
        nowMs - state.lastEarlyCutAttemptAtMs >= 10_000
      ) {
        state.lastEarlyCutAttemptAtMs = nowMs;
        const lockLabel =
          ictGuardInTrade.lockReason === 'PROFIT_TARGET' ? 'TARGET PROFIT SESI' : 'LIMIT LOSS SESI';
        const fcRes = await ctx.closeLivePosition({
          positionId: liveRingPos.id,
          reason: `Session Lock Tim ICT (${lockLabel})`,
        });
        if (fcRes.ok) {
          closedBySessionLock = true;
          const closedSnapshot = state.activeTrade;
          state.activeTrade = null;
          state.pendingBrokerMatchAtMs = 0;
          recordTeamClosedTradePnlIdr({
            team: 'ict',
            positionId: liveRingPos.id,
            pnlIdr: ictFloatingIdr,
            activeSession: activeWitaSession,
            nowMs,
          });
          evaluateTeamSessionTarget({
            team: 'ict',
            floatingPnlIdr: 0,
            activeSession: activeWitaSession,
            nowMs,
          });
          pushRingLog(
            '[RING-SESSION LOCK]',
            `FORCE CLOSE TERISOLASI (${liveRingPos.direction} #${liveRingPos.id} · "ICT-DMS-RING") karena ${lockLabel} tercapai (Est. PnL ${floatingUsd >= 0 ? '+' : ''}$${floatingUsd.toFixed(2)}). Eksekusi Tim ICT diblokir hingga ganti sesi.`,
            ictGuardInTrade.lockReason === 'PROFIT_TARGET' ? 'success' : 'error',
            emittedLogs
          );
          if (closedSnapshot) {
            runAgent6PostTradeAudit({
              closedTrade: closedSnapshot,
              closePrice: spotPrice || activeEntry,
              pnlUsd: floatingUsd,
              atrVolatilitySynergy: ctx.atrVolatilitySynergy,
              nowMs,
              emittedLogs,
            });
          }
        } else {
          pushRingLog(
            '[RING-SESSION LOCK]',
            `Force Close Session Lock (${liveRingPos.direction} #${liveRingPos.id}) tertunda (${fcRes.error || 'broker sibuk'}) — dicoba ulang siklus berikutnya.`,
            'error',
            emittedLogs
          );
        }
      }

      // 3A. Early Cut: Close isolated Ring Squad ticket ONLY when +DI/-DI M15 crosses against position with ADX > 22 (Blocked during Session Lock)
      let closedByEarlyCut = false;
      if (
        !ictSessionLocked &&
        !closedBySessionLock &&
        earlyCutSignalNow &&
        ctx.allowLiveExecution &&
        ctx.closeLivePosition &&
        nowMs - state.lastEarlyCutAttemptAtMs >= 15_000
      ) {
        state.lastEarlyCutAttemptAtMs = nowMs;
        const cutRes = await ctx.closeLivePosition({
          positionId: liveRingPos.id,
          reason: earlyCutReason || 'Early Cut M15 DI Cross ADX > 22',
        });
        if (cutRes.ok) {
          closedByEarlyCut = true;
          const closedSnapshot = state.activeTrade;
          state.activeTrade = null;
          state.pendingBrokerMatchAtMs = 0;
          recordTeamClosedTradePnlIdr({
            team: 'ict',
            positionId: liveRingPos.id,
            pnlIdr: ictFloatingIdr,
            activeSession: activeWitaSession,
            nowMs,
          });
          const postCutEval = evaluateTeamSessionTarget({
            team: 'ict',
            floatingPnlIdr: 0,
            activeSession: activeWitaSession,
            nowMs,
          });
          ictSessionLocked = postCutEval.locked;
          if (postCutEval.lockAlertLog) {
            pushRingLog(
              postCutEval.lockAlertLog.division,
              postCutEval.lockAlertLog.message,
              postCutEval.lockAlertLog.type,
              emittedLogs
            );
          }
          pushRingLog(
            '[RING-EARLY CUT]',
            `EARLY CUT TERISOLASI (${liveRingPos.direction} #${liveRingPos.id} · "ICT-DMS-RING"): ${earlyCutReason} → Posisi ditutup lebih awal (Est. PnL ${floatingUsd >= 0 ? '+' : ''}$${floatingUsd.toFixed(2)}).`,
            'warning',
            emittedLogs
          );
          if (closedSnapshot) {
            runAgent6PostTradeAudit({
              closedTrade: closedSnapshot,
              closePrice: spotPrice || activeEntry,
              pnlUsd: floatingUsd,
              atrVolatilitySynergy: ctx.atrVolatilitySynergy,
              nowMs,
              emittedLogs,
            });
          }
        } else {
          pushRingLog(
            '[RING-EARLY CUT]',
            `Early Cut (${liveRingPos.direction} #${liveRingPos.id}) tertunda (${cutRes.error || 'broker sibuk'}) — dicoba ulang pada siklus berikutnya.`,
            'warning',
            emittedLogs
          );
        }
      }

      // 3B. Spread-Covered Auto-BE: move SL to Entry ± $0.25 when profit reaches 1.0 x SL_Distance (Blocked during Session Lock — ZERO SL modification to Exness)
      if (
        !ictSessionLocked &&
        !closedBySessionLock &&
        !closedByEarlyCut &&
        state.activeTrade &&
        !state.activeTrade.beApplied &&
        activeEntry > 0 &&
        beTriggerPrice !== undefined &&
        beLockPrice !== undefined &&
        ctx.modifyLivePositionSl
      ) {
        const reachedOneRByPrice =
          liveRingPos.direction === 'BUY'
            ? safeBid > 0 && safeBid >= beTriggerPrice
            : safeAsk > 0 && safeAsk <= beTriggerPrice;
        const reachedOneRByUsd =
          state.activeTrade.slUsd > 0 && floatingUsd >= state.activeTrade.slUsd;
        if (reachedOneRByPrice || reachedOneRByUsd) {
          const modRes = await ctx.modifyLivePositionSl({
            positionId: liveRingPos.id,
            sl: beLockPrice,
            tp: activeTp > 0 ? activeTp : undefined,
          });
          if (modRes.ok) {
            state.activeTrade = {
              ...state.activeTrade,
              slPrice: beLockPrice,
              beApplied: true,
              beAppliedAt: nowIso,
              beTriggerPrice,
              beLockPrice,
            };
            pushRingLog(
              '[RING-AUTO BE]',
              `AUTO-BE 1.0× SL AKTIF (${liveRingPos.direction} #${liveRingPos.id}): Profit menyentuh 1.0× SL (Trigger $${beTriggerPrice.toFixed(2)} · Floating +$${floatingUsd.toFixed(2)}) → SL digeser ke $${beLockPrice.toFixed(2)} (Entry ${liveRingPos.direction === 'BUY' ? '+' : '-'}$${BE_LOCK_OFFSET_USD.toFixed(2)} menutup spread tetap $${FIXED_SPREAD_USD.toFixed(2)} · TP RR 1:2 tetap $${activeTp.toFixed(2)}).`,
              'success',
              emittedLogs
            );
          } else {
            pushRingLog(
              '[RING-AUTO BE]',
              `Auto-BE 1.0× SL (${liveRingPos.direction} #${liveRingPos.id}) tertunda (${modRes.error || 'broker sibuk'}) — dicoba ulang siklus berikutnya.`,
              'warning',
              emittedLogs
            );
          }
        }
      }

      savePersistedState();
    } else if (state.activeTrade) {
      // Wait up to 25 seconds after order placement in case broker snapshot lags by 1 tick
      const openedMs = Date.parse(state.activeTrade.openedAt) || 0;
      const recentlySubmitted = openedMs > 0 && nowMs - openedMs < 25_000;
      if (!recentlySubmitted) {
        const closedTrade = state.activeTrade;
        const matchedDeals = (ctx.recentClosedDeals || []).filter(
          (d) =>
            (d.positionId && d.positionId === closedTrade.ticketId) ||
            (d.id && d.id === closedTrade.ticketId) ||
            (d.orderId && d.orderId === closedTrade.ticketId)
        );
        const closeOnlyDeals = matchedDeals.filter(
          (d) => d.isCloseDeal || Math.abs(Number(d.profitIdr ?? d.profit ?? 0)) > 0
        );
        const dealsForCalc = closeOnlyDeals.length > 0 ? closeOnlyDeals : matchedDeals;
        let closePrice = spotPrice;
        let pnlIdr = Math.round(closedTrade.floatingUsd * safeUsdIdrRate);
        let pnlUsd = closedTrade.floatingUsd;
        if (dealsForCalc.length > 0) {
          const seenSubIds = new Set<string>();
          let totalPnlIdr = 0;
          let latestClosePrice = 0;
          const cur = (ctx.accountCurrency || 'IDR').toUpperCase();
          for (const md of dealsForCalc) {
            const subKey = String(
              md.dealId || `${md.id}:${md.closedAtMs ?? md.closedAt ?? ''}:${md.profit ?? 0}`
            );
            if (seenSubIds.has(subKey)) continue;
            seenSubIds.add(subKey);
            if (md.closePrice && md.closePrice > 0 && latestClosePrice === 0) {
              latestClosePrice = md.closePrice;
            }
            if (typeof md.profitIdr === 'number' && Number.isFinite(md.profitIdr)) {
              totalPnlIdr += Math.round(md.profitIdr);
            } else if (typeof md.profit === 'number' && Number.isFinite(md.profit)) {
              totalPnlIdr +=
                cur === 'IDR'
                  ? Math.round(md.profit)
                  : cur === 'USC' || cur === 'CENT'
                    ? Math.round((md.profit / 100) * safeUsdIdrRate)
                    : Math.round(md.profit * safeUsdIdrRate);
            }
          }
          closePrice = latestClosePrice > 0 ? latestClosePrice : spotPrice;
          pnlIdr = Math.round(totalPnlIdr);
          pnlUsd = Number((pnlIdr / safeUsdIdrRate).toFixed(2));
        } else if (spotPrice > 0) {
          const diff =
            closedTrade.direction === 'BUY'
              ? spotPrice - closedTrade.entryPrice
              : closedTrade.entryPrice - spotPrice;
          pnlUsd = Number((diff * closedTrade.lotSize * 100).toFixed(2));
          pnlIdr = Math.round(pnlUsd * safeUsdIdrRate);
        }

        state.activeTrade = null;
        state.pendingBrokerMatchAtMs = 0;
        recordTeamClosedTradePnlIdr({
          team: 'ict',
          positionId: closedTrade.ticketId,
          pnlIdr,
          activeSession: activeWitaSession,
          nowMs,
          allowUpdateIfSettled: true,
        });
        runAgent6PostTradeAudit({
          closedTrade,
          closePrice,
          pnlUsd,
          atrVolatilitySynergy: ctx.atrVolatilitySynergy,
          nowMs,
          emittedLogs,
        });
      }
      const postCloseEval = evaluateTeamSessionTarget({
        team: 'ict',
        floatingPnlIdr: 0,
        activeSession: activeWitaSession,
        nowMs,
      });
      ictSessionLocked = postCloseEval.locked;
      if (postCloseEval.lockAlertLog) {
        pushRingLog(
          postCloseEval.lockAlertLog.division,
          postCloseEval.lockAlertLog.message,
          postCloseEval.lockAlertLog.type,
          emittedLogs
        );
      }
    } else {
      const idleEval = evaluateTeamSessionTarget({
        team: 'ict',
        floatingPnlIdr: 0,
        activeSession: activeWitaSession,
        nowMs,
      });
      ictSessionLocked = idleEval.locked;
      if (idleEval.lockAlertLog) {
        pushRingLog(
          idleEval.lockAlertLog.division,
          idleEval.lockAlertLog.message,
          idleEval.lockAlertLog.type,
          emittedLogs
        );
      }
    }
  } else {
    const feedEval = evaluateTeamSessionTarget({
      team: 'ict',
      floatingPnlIdr: 0,
      activeSession: activeWitaSession,
      nowMs,
    });
    ictSessionLocked = feedEval.locked;
  }

  // 4. Analyze M15 ICT Structure (Agents 1–5)
  const ict = analyzeM15IctStructure({
    bars: Array.isArray(ctx.m15Bars) ? ctx.m15Bars : [],
    spotPrice,
    atrM15: safeAtrM15,
    bias,
    killzoneActive: kz.killzoneActive,
    killzoneLabel: kz.killzoneLabel,
  });

  // 4B. Sinergi 6-TF ADX & DI_Diff dari AI Indikator
  const sixTfAdxDiffSynergy = buildSixTfAdxDiffSynergy({
    topDown6Tf: ctx.topDown6Tf,
    sessionParams6Tf: ctx.sessionParams6Tf,
    adxOperator,
    adxM15: safeAdxM15,
    diDiffM15,
    adxThresholdM15,
    diffThresholdM15,
    bias,
  });

  // 4C. Evaluasi Awal Peta Struktur ICT M15 Aktif (Dealing Range + OB + FVG + OTE + Expansion Override OTE 35–50%) & Validitas Konfluensi
  const drZone = ict.dealingRange?.zone ?? 'EQUILIBRIUM';
  const retracePct = ict.ote.retracementPct;
  const activeMomentumPhase: MomentumPhase =
    ctx.topDown6Tf?.momentumPhase ?? ctx.atrVolatilitySynergy?.adxMomentumPhase ?? 'CHOPPY';
  const expectedPdSide: 'BULLISH' | 'BEARISH' | 'NONE' =
    bias === 'BUY' ? 'BULLISH' : bias === 'SELL' ? 'BEARISH' : 'NONE';
  const obRetestValid = Boolean(
    expectedPdSide !== 'NONE' &&
      ict.orderBlock.detected &&
      ict.orderBlock.retesting &&
      ict.orderBlock.side === expectedPdSide
  );
  const fvgTapValid = Boolean(
    expectedPdSide !== 'NONE' &&
      ict.fvg.detected &&
      ict.fvg.tapped &&
      ict.fvg.side === expectedPdSide
  );
  const sweetOteSweepMssValid = Boolean(
    bias !== 'NEUTRAL' &&
      ict.ote.inSweetOte &&
      ict.sweepMss.detected &&
      ict.sweepMss.mssConfirmed
  );
  // Agent 5 Expansion Override OTE: saat ADX M15 > 40 & EXPANSION, izinkan entry di zona 35–50% dengan FVG/OB fresh sebagai trigger & anchor SL alternatif
  const inExpansionOteBand = retracePct >= 35 && retracePct <= 50;
  const expansionOverrideOteActive = Boolean(
    bias !== 'NEUTRAL' &&
      ict.dealingRange !== null &&
      safeAdxM15 > 40 &&
      activeMomentumPhase === 'EXPANSION' &&
      inExpansionOteBand &&
      (obRetestValid || fvgTapValid)
  );
  // Agent 6 Anchor Relaxation: saat ADX M15 > 35 & EXPANSION, FVG/OB tunggal valid layak Grade A tanpa wajib menunggu Sweep
  const anchorRelaxationActive = Boolean(
    safeAdxM15 > 35 && activeMomentumPhase === 'EXPANSION'
  );
  const mapZoneAligned = Boolean(
    bias !== 'NEUTRAL' &&
      ict.dealingRange !== null &&
      (expansionOverrideOteActive ||
        (bias === 'BUY' &&
          (drZone === 'DISCOUNT' ||
            ict.ote.inSweetOte ||
            (drZone === 'EQUILIBRIUM' && retracePct >= 48 && (obRetestValid || fvgTapValid)))) ||
        (bias === 'SELL' &&
          (drZone === 'PREMIUM' ||
            ict.ote.inSweetOte ||
            (drZone === 'EQUILIBRIUM' && retracePct >= 48 && (obRetestValid || fvgTapValid)))))
  );
  const mapPdArrayTriggered = obRetestValid || fvgTapValid || sweetOteSweepMssValid;
  const ictMapEntryAligned = mapZoneAligned && mapPdArrayTriggered;
  const hasEntryTrigger = ictMapEntryAligned;
  const expansionOteBonus = expansionOverrideOteActive ? 16 : 0;
  const anchorRelaxationBonus =
    anchorRelaxationActive && (obRetestValid || fvgTapValid) && !ict.sweepMss.detected ? 12 : 0;
  const effectiveConfluenceScore = Math.max(
    0,
    Math.min(
      100,
      ict.confluenceScore +
        Math.max(0, sixTfAdxDiffSynergy.scoreDelta) +
        synergyBonus +
        expansionOteBonus +
        anchorRelaxationBonus
    )
  );
  const baseThresholdBeforeGuard = Math.min(90, BASE_MIN_CONFLUENCE + state.adaptiveMinScoreBoost);
  const opposingZoneBlocksSetup =
    marketStructureSynergy.opposingZoneBlocking &&
    marketStructureSynergy.synergyMode !== 'FULL_CONFLUENCE';
  const hasValidStructureAndConfluence =
    bias !== 'NEUTRAL' &&
    hasEntryTrigger &&
    !opposingZoneBlocksSetup &&
    (marketStructureSynergy.synergyMode === 'FULL_CONFLUENCE' ||
      marketStructureSynergy.synergyMode === 'M15_INTRADAY_QUALIFIED') &&
    effectiveConfluenceScore >= baseThresholdBeforeGuard;
  const strongProposalConfluence =
    hasValidStructureAndConfluence &&
    sixTfAdxDiffSynergy.m15AdxPassed &&
    sixTfAdxDiffSynergy.m15DiffPassed &&
    effectiveConfluenceScore >= Math.max(70, baseThresholdBeforeGuard + 6) &&
    (marketStructureSynergy.synergyMode === 'FULL_CONFLUENCE' || sixTfAdxDiffSynergy.alignedCount >= 3);

  // Re-evaluate guard tier with strong-confluence awareness so Meja 5, AI Indikator & Ring Squad 100% selaras
  const effectiveGuardMeta = resolveAiIndicatorGuardTier({
    atrVolatilitySynergy: ctx.atrVolatilitySynergy,
    atrM15: safeAtrM15,
    strongProposalConfluence,
  });

  // 4C-2. Dynamic Structural SL Plan + Dynamic RR (Safety Floor 1.2x + Hysteresis + Session Cap) + Risk-Stabilized Auto-Lot (Agent 6 Validation)
  const dynamicRiskPlan = buildDynamicStructuralRiskPlan({
    bias,
    bid: safeBid,
    ask: safeAsk,
    atrM15: safeAtrM15,
    scaleLevel: lotCalc.scaleLevel,
    ict,
    marketStructure: ctx.marketStructure,
    hasValidStructureAndConfluence,
    activeTrade: state.activeTrade,
    adxM15: safeAdxM15,
    plusDiM15: safePlusDiM15,
    minusDiM15: safeMinusDiM15,
    momentumPhase: activeMomentumPhase,
    m15Bars: Array.isArray(ctx.m15Bars) ? ctx.m15Bars : [],
    activeSession: kz.activeSession,
    expansionOverrideOteActive,
    htfContext: ctx.htfContext ?? null,
    hysteresisState: {
      lastStableRrRatio: state.lastStableRrRatio,
      lastStableAvgRange20Usd: state.lastStableAvgRange20Usd,
      rrCandidateRatio: state.rrCandidateRatio,
      rrCandidateCandleSec: state.rrCandidateCandleSec,
      rrCandidateConfirmCount: state.rrCandidateConfirmCount,
    },
    onUpdateHysteresisState: (nextHyst) => {
      const changed =
        state.lastStableRrRatio !== nextHyst.lastStableRrRatio ||
        state.lastStableAvgRange20Usd !== nextHyst.lastStableAvgRange20Usd ||
        state.rrCandidateRatio !== nextHyst.rrCandidateRatio ||
        state.rrCandidateCandleSec !== nextHyst.rrCandidateCandleSec ||
        state.rrCandidateConfirmCount !== nextHyst.rrCandidateConfirmCount;
      if (changed) {
        state.lastStableRrRatio = nextHyst.lastStableRrRatio;
        state.lastStableAvgRange20Usd = nextHyst.lastStableAvgRange20Usd;
        state.rrCandidateRatio = nextHyst.rrCandidateRatio;
        state.rrCandidateCandleSec = nextHyst.rrCandidateCandleSec;
        state.rrCandidateConfirmCount = nextHyst.rrCandidateConfirmCount;
        savePersistedState();
      }
    },
  });

  // 4D. Auto-Decay 15 Menit (25% -> Baseline 0) untuk adaptiveMinScoreBoost Ring Squad saat pasar sepi entry
  let boostIdleElapsedSec = 0;
  if (!state.activeTrade && !ictSessionLocked && !ctx.isWeekendWita && state.adaptiveMinScoreBoost > 0) {
    const anchorMs = Math.max(
      state.lastEntryAtMs || 0,
      state.lastBoostDecayAtMs || 0,
      state.postLossCooldownUntilMs || 0
    );
    if (anchorMs <= 0) {
      state.lastBoostDecayAtMs = nowMs;
      savePersistedState();
    } else {
      const elapsedMs = Math.max(0, nowMs - anchorMs);
      boostIdleElapsedSec = Math.floor(elapsedMs / 1000);
      if (elapsedMs >= RING_BOOST_DECAY_INTERVAL_MS) {
        const prevBoost = state.adaptiveMinScoreBoost;
        const dropPts = Math.max(2, Math.ceil(prevBoost * RING_BOOST_DECAY_STEP_RATIO));
        const nextBoost = Math.max(0, prevBoost - dropPts);
        state.adaptiveMinScoreBoost = nextBoost;
        state.lastBoostDecayAtMs = nowMs;
        state.boostDecaySteps = (state.boostDecaySteps || 0) + 1;
        state.lastBoostDecayAtIso = nowIso;
        boostIdleElapsedSec = 0;
        state.adaptiveGuardNote =
          nextBoost === 0
            ? `Auto-Decay 15m selesai: skor minimum Ring Squad kembali ke baseline (${BASE_MIN_CONFLUENCE}) tanpa perlu Reset manual.`
            : `Auto-Decay 15m (-25%): boost skor dilonggarkan +${prevBoost} → +${nextBoost} pts (Min Skor ${BASE_MIN_CONFLUENCE + nextBoost}).`;
        pushRingLog(
          '[RING → AUTO-DECAY]',
          `Pelonggaran otomatis 15 menit (25%): adaptiveMinScoreBoost +${prevBoost} → +${nextBoost} pts (Min Skor ${BASE_MIN_CONFLUENCE + nextBoost}) agar setup M15 tidak mati suri saat pasar sepi.`,
          'cyber',
          emittedLogs
        );
        savePersistedState();
      }
    }
  }

  const a6MetricReport: RingSquadA6MetricReport = {
    role: 'PURE_ANALYST_NO_VETO',
    atrM15: effectiveGuardMeta.unifiedAtrM15,
    rollingBaselineAtrM15: effectiveGuardMeta.rollingBaselineAtrM15,
    rollingRatio: effectiveGuardMeta.rollingRatio,
    adaptiveCeilingUsd: effectiveGuardMeta.ceilingUsd,
    sessionKey: kz.activeSession,
    fixedSpreadUsd: effectiveGuardMeta.effectiveSpreadUsd,
    observedSpreadUsd: observedBrokerSpreadUsd,
    sessionMaxSpreadUsd: effectiveGuardMeta.sessionMaxSpreadUsd,
    targetRiskUsd: dynamicRiskPlan.targetRiskUsd,
    calculatedLot: dynamicRiskPlan.calculatedLot,
    slDistanceUsd: dynamicRiskPlan.slDistanceUsd,
    slToAtrRatio: dynamicRiskPlan.slToAtrRatio,
    summary: `Analis A6 (Tanpa Hak VETO): ATR M15 $${effectiveGuardMeta.unifiedAtrM15.toFixed(2)}/$${effectiveGuardMeta.ceilingUsd.toFixed(2)} (${effectiveGuardMeta.rollingRatio.toFixed(2)}× baseline $${effectiveGuardMeta.rollingBaselineAtrM15.toFixed(2)}) · Sesi ${kz.activeSession} · Spread Tetap $${effectiveGuardMeta.effectiveSpreadUsd.toFixed(2)} (Plafon $${effectiveGuardMeta.sessionMaxSpreadUsd.toFixed(2)}) · Auto-Lot ${dynamicRiskPlan.calculatedLot.toFixed(2)} (Risiko $${dynamicRiskPlan.targetRiskUsd.toFixed(0)} · SL ${dynamicRiskPlan.slToAtrRatio.toFixed(2)}× ATR · RR 1:2).`,
  };

  // 4E. Agent 1 <-> AI Indicator 90-Second QnA Session (Timestamp-guarded, 5m Cooldown)
  const qnaSession = updateAgent1QnaSession({
    nowMs,
    activeSession: kz.activeSession,
    bias,
    marketStructureSynergy,
    dynamicRiskPlan,
    sixTfSynergy: sixTfAdxDiffSynergy,
    aiGuardTier: effectiveGuardMeta.aiGuardTier,
    emittedLogs,
  });

  // 4F. Momentum Exhaustion Guard Khusus Tim ICT (Entry Baru Saja · Tidak Mengubah Posisi Terbuka / Tim OCO)
  const m15TfSlopeFallback = ctx.topDown6Tf?.timeframes?.find((t) => t.tf === 'M15')?.adxSlope;
  const effectiveAdxM15Slope = Number(
    (
      ctx.adxM15Slope ??
      ctx.pullbackReversal?.adxM15Slope ??
      m15TfSlopeFallback ??
      0
    ).toFixed(2)
  );
  const momentumExhaustion = evaluateRingSquadMomentumExhaustion({
    bars: Array.isArray(ctx.m15Bars) ? ctx.m15Bars : [],
    spotPrice,
    atrM15: effectiveGuardMeta.unifiedAtrM15,
    bias,
    adxM15: safeAdxM15,
    adxM15Slope: effectiveAdxM15Slope,
    plusDiM15: safePlusDiM15,
    minusDiM15: safeMinusDiM15,
    diDiffM15,
    ict,
    sixTfSynergy: sixTfAdxDiffSynergy,
    marketStructure: ctx.marketStructure,
    marketStructureSynergy,
    pullbackReversal: ctx.pullbackReversal,
    liquiditySweep: ctx.liquiditySweep,
    newsIntel: ctx.newsIntel,
    topDown6Tf: ctx.topDown6Tf,
    nowMs,
    nowIso,
    emittedLogs,
  });

  // 4G. Kombinasi Bias Makro (H4/H1 Konteks Kewaspadaan) vs. Bias Mikro M15 (Timing Aktif, Tanpa Tunggu Tutup H4 / Sesi)
  const h4TfInfo = ctx.topDown6Tf?.timeframes?.find((t) => t.tf === 'H4');
  const h1TfInfo = ctx.topDown6Tf?.timeframes?.find((t) => t.tf === 'H1');
  const resolvedMacroBias: DmsBias =
    ctx.macroMicroBias?.macroBias ??
    (h4TfInfo && h4TfInfo.dmsBias !== 'CHOPPY'
      ? h4TfInfo.dmsBias
      : h1TfInfo?.dmsBias ?? 'CHOPPY');
  const resolvedMacroAdxStrong =
    ctx.macroMicroBias?.macroAdxStrong ??
    Boolean(h4TfInfo?.adxPassed || h1TfInfo?.adxPassed);
  const ictDirectionAsDms: DmsBias =
    bias === 'BUY' ? 'BULLISH' : bias === 'SELL' ? 'BEARISH' : 'CHOPPY';
  const ictMicroMomentumStrong =
    bias !== 'NEUTRAL' && sixTfAdxDiffSynergy.m15AdxPassed && sixTfAdxDiffSynergy.m15DiffPassed;
  const ictCleanStructureOrPullbackMet = Boolean(
    ictMapEntryAligned &&
      !opposingZoneBlocksSetup &&
      (obRetestValid || fvgTapValid || sweetOteSweepMssValid)
  );
  const ictAlignmentMode: ActiveMacroMicroBiasAlignment =
    ictDirectionAsDms === 'CHOPPY'
      ? 'NEUTRAL'
      : resolvedMacroBias !== 'CHOPPY' && resolvedMacroBias !== ictDirectionAsDms
        ? 'COUNTER_SELECTIVE'
        : !resolvedMacroAdxStrong
          ? 'MICRO_ACTIVE_LOW_MACRO'
          : 'ALIGNED';
  const counterMacroSelectivePenalty = ictAlignmentMode === 'COUNTER_SELECTIVE' ? 6 : 0;
  const ictMacroMicroContext: ActiveMacroMicroBiasSnapshot = {
    macroBias: resolvedMacroBias,
    macroAdxStrong: resolvedMacroAdxStrong,
    microBias: ictDirectionAsDms,
    microMomentumStrong: ictMicroMomentumStrong,
    workingTimeframesAlignedCount:
      ctx.macroMicroBias?.workingTimeframesAlignedCount ??
      (ctx.topDown6Tf?.timeframes
        ? ctx.topDown6Tf.timeframes.filter(
            (t) =>
              (t.tf === 'M30' || t.tf === 'M15' || t.tf === 'M5' || t.tf === 'M1') &&
              t.dmsBias === ictDirectionAsDms
          ).length
        : ictMicroMomentumStrong
          ? 2
          : 0),
    alignmentMode: ictAlignmentMode,
    selectiveScorePenalty: counterMacroSelectivePenalty,
    cleanStructureOrPullbackMet: ictCleanStructureOrPullbackMet,
    activeDirection:
      ictDirectionAsDms === 'BULLISH'
        ? 'BULLISH'
        : ictDirectionAsDms === 'BEARISH'
          ? 'BEARISH'
          : 'HOLD',
    summary:
      ictAlignmentMode === 'ALIGNED'
        ? `SELARAS (${ictDirectionAsDms}): Makro H4/H1 (${resolvedMacroBias}) & Mikro M15 (${bias}) sejalan — prioritas penuh.`
        : ictAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO'
          ? `MIKRO AKTIF · MAKRO RENDAH (${bias}): ADX H4/H1 rendah (konteks kewaspadaan saja), timing M15 aktif diizinkan tanpa tunggu H4.`
          : ictAlignmentMode === 'COUNTER_SELECTIVE'
            ? `KONFLIK SELEKTIF: Makro ${resolvedMacroBias} vs Mikro M15 ${bias} — wajib struktur bersih/pullback & +${counterMacroSelectivePenalty} skor.`
            : `NETRAL: Data aktif M15 belum membentuk arah bersih.`,
  };

  const ringMacroMicroSig = `${ictMacroMicroContext.alignmentMode}|${ictMacroMicroContext.macroBias}|${ictMacroMicroContext.microBias}`;
  if (ringMacroMicroSig !== lastLoggedRingMacroMicroSig) {
    lastLoggedRingMacroMicroSig = ringMacroMicroSig;
    pushRingLog(
      '[RING-BIAS AKTIF]',
      ictMacroMicroContext.summary,
      ictAlignmentMode === 'COUNTER_SELECTIVE' ? 'warning' : 'cyber',
      emittedLogs
    );
  }

  // Confluence Score & Threshold (Selaras Makro+Mikro: normal saat ALIGNED/MICRO_ACTIVE_LOW_MACRO, +6 selektif saat COUNTER_SELECTIVE)
  const minRequiredScore = Math.min(
    90,
    BASE_MIN_CONFLUENCE +
      state.adaptiveMinScoreBoost +
      counterMacroSelectivePenalty +
      (effectiveGuardMeta.aiGuardTier === 'WASPADA' ? effectiveGuardMeta.confluencePenalty : 0)
  );
  const hasValidSlAnchor =
    dynamicRiskPlan.anchorType !== 'NONE' &&
    dynamicRiskPlan.slValidationStatus !== 'NO_ANCHOR';

  // 4H. Gerbang Wajib 1-ke-1 Peta Struktur ICT M15 Aktif (Dealing Range Zone + Order Block M15 / FVG M15 / Sweet OTE+Sweep)
  // Tanpa backdoor bypass: Tim ICT hanya boleh entry saat harga benar-benar berada di zona peta ICT M15 yang aktif.
  const strongBreakoutBypass = false;
  const strongBreakoutNote: string | undefined = undefined;
  const awaitingPullbackRetrace =
    bias !== 'NEUTRAL' && !state.activeTrade && !ictMapEntryAligned;

  const pendingMapTargets: string[] = [];
  if (ict.orderBlock.detected && ict.orderBlock.low !== null && ict.orderBlock.high !== null) {
    pendingMapTargets.push(`RETEST OB ($${ict.orderBlock.low.toFixed(2)}–$${ict.orderBlock.high.toFixed(2)})`);
  }
  if (ict.fvg.detected && ict.fvg.low !== null && ict.fvg.high !== null) {
    pendingMapTargets.push(`TAP FVG ($${ict.fvg.low.toFixed(2)}–$${ict.fvg.high.toFixed(2)})`);
  }
  pendingMapTargets.push('Sweet OTE 58–82% + Sweep/MSS');

  const requiredZoneLabel = bias === 'BUY' ? 'DISCOUNT/OTE' : 'PREMIUM/OTE';
  const retraceTimingReason = awaitingPullbackRetrace
    ? !ict.dealingRange
      ? `Menunggu Peta Struktur ICT M15 (${bias}): Dealing Range 24 bar M15 belum terbentuk.`
      : !mapZoneAligned
        ? `Menunggu Peta Struktur ICT M15 (${bias}): harga masih di zona ${drZone} (OTE ${retracePct.toFixed(1)}%), wajib masuk ${requiredZoneLabel} + ${pendingMapTargets.join(' / ')}.`
        : `Menunggu Trigger Peta Struktur ICT M15 (${bias} · ${drZone} ${retracePct.toFixed(1)}%): belum menyentuh ${pendingMapTargets.join(' / ')}.`
    : '';

  if (!state.activeTrade && bias !== 'NEUTRAL') {
    const retraceStateTag = awaitingPullbackRetrace
      ? `WAIT_MAP|${bias}|${drZone}|${mapZoneAligned ? 'NEED_PD' : 'WRONG_ZONE'}`
      : `MAP_READY|${bias}|${drZone}|${obRetestValid ? 'OB' : fvgTapValid ? 'FVG' : 'OTE_SWEEP'}`;
    if (retraceStateTag !== lastLoggedRetraceWaitSig) {
      lastLoggedRetraceWaitSig = retraceStateTag;
      if (awaitingPullbackRetrace) {
        pushRingLog(
          '[RING-A5 OTE]',
          `${retraceTimingReason} Agen Tim ICT ditahan menunggu pullback/retest sesuai Peta Struktur ICT M15.`,
          'info',
          emittedLogs
        );
      } else {
        const triggerLabel = obRetestValid
          ? `RETEST ${ict.orderBlock.side} OB`
          : fvgTapValid
            ? `TAP ${ict.fvg.side} FVG`
            : 'Sweet OTE + Sweep/MSS';
        pushRingLog(
          '[RING-A5 OTE]',
          `Peta Struktur ICT M15 TERPENUHI (${bias} · Zona ${drZone} · OTE ${retracePct.toFixed(1)}% · ${triggerLabel}): siap evaluasi konfluensi & AI Indikator.`,
          'cyber',
          emittedLogs
        );
      }
    }
  }

  const inPostLossCooldown = state.postLossCooldownUntilMs > nowMs;
  const selectiveStructurePassed =
    ictAlignmentMode !== 'COUNTER_SELECTIVE' || ictCleanStructureOrPullbackMet;
  const proposalReady =
    !ctx.meja7FailClosed &&
    !dynamicRiskPlan.rrSafetyFloorBlocked &&
    bias !== 'NEUTRAL' &&
    !state.activeTrade &&
    !inPostLossCooldown &&
    !awaitingPullbackRetrace &&
    ictMapEntryAligned &&
    effectiveConfluenceScore >= minRequiredScore &&
    hasEntryTrigger &&
    selectiveStructurePassed &&
    hasValidSlAnchor;
  const proposalDirection: 'BUY' | 'SELL' | 'NONE' =
    proposalReady && (bias === 'BUY' || bias === 'SELL') ? bias : 'NONE';

  const evaluateCrossTeamNettingForIctDir = (
    dir: 'BUY' | 'SELL'
  ): { blocked: boolean; opposingTeam: string; reason: string } => {
    if (ctx.crossTeamNettingEvaluator) {
      return ctx.crossTeamNettingEvaluator(dir);
    }
    const opposingDir = dir === 'BUY' ? 'SELL' : 'BUY';
    const opposingOpen = (ctx.allBrokerPositions || []).find((p) => {
      const pDir = String(p.direction || '').toUpperCase();
      return pDir === opposingDir && !isRingSquadBrokerPosition(p);
    });
    if (opposingOpen) {
      return {
        blocked: true,
        opposingTeam: 'Tim OCO',
        reason: `Cross-Tim Netting: Ditahan karena Tim OCO memiliki posisi ${opposingDir} aktif (Anti-Hedge)`,
      };
    }
    const opposingPending = (ctx.pendingOcoOrders || []).find((po) => {
      const rawType = String(po.direction || po.orderType || po.type || '').toUpperCase();
      const pDir = rawType.includes('BUY') ? 'BUY' : rawType.includes('SELL') ? 'SELL' : '';
      const cUp = String(po.comment || '').toUpperCase();
      const isRingPend =
        cUp.includes('ICT_RING') || cUp.includes('RING_SQUAD') || cUp.includes('ICT-DMS-RING');
      return pDir === opposingDir && !isRingPend;
    });
    if (opposingPending) {
      const ordLabel = String(opposingPending.orderType || opposingPending.type || opposingDir).toUpperCase();
      return {
        blocked: true,
        opposingTeam: 'Tim OCO',
        reason: `Cross-Tim Netting: Ditahan karena Tim OCO memiliki pending OCO ${ordLabel} (${opposingDir}) aktif (Anti-Hedge)`,
      };
    }
    return { blocked: false, opposingTeam: '', reason: '' };
  };

  const crossTeamNettingForProposal =
    proposalDirection === 'BUY' || proposalDirection === 'SELL'
      ? evaluateCrossTeamNettingForIctDir(proposalDirection)
      : bias === 'BUY' || bias === 'SELL'
        ? evaluateCrossTeamNettingForIctDir(bias)
        : { blocked: false, opposingTeam: '', reason: '' };
  const crossTeamNettingBlockedIct = Boolean(crossTeamNettingForProposal.blocked);

  // 5. Mandatory Exclusive AI Indicator Pre-Entry VETO Check (termasuk Fail-Closed Meja 7, Safety Floor RR 1.2x, Momentum Exhaustion & Timing Retrace khusus entry baru Tim ICT)
  const effectiveSessionAtrSafe = !effectiveGuardMeta.hardVolatilityVeto && !ctx.isWeekendWita;
  const aiGate = evaluateAiIndicatorVetoForRing({
    proposalDirection,
    bias,
    marketStructureSynergy,
    dynamicRiskPlan,
    momentumExhaustion,
    adxM15: safeAdxM15,
    adxThresholdM15,
    diffThresholdM15,
    adxOperator,
    diDiffM15,
    sixTfAdxDiffSynergy,
    atrM15: effectiveGuardMeta.unifiedAtrM15,
    observedBrokerSpreadUsd,
    atrVolatilitySynergy: ctx.atrVolatilitySynergy,
    newsIntel: ctx.newsIntel,
    auditorCooldownActive: ctx.auditorCooldownActive,
    buyCautionMode: ctx.buyCautionMode,
    sellCautionMode: ctx.sellCautionMode,
    sessionAtrSafe: effectiveSessionAtrSafe,
    oteInZone: ict.ote.inZone || expansionOverrideOteActive,
    oteRetracementPct: ict.ote.retracementPct,
    retraceTimingBlocked: awaitingPullbackRetrace,
    retraceTimingReason,
    strongBreakoutBypass,
    strongBreakoutNote,
    strongProposalConfluence,
    isWeekendWita: ctx.isWeekendWita,
    meja7FailClosed: Boolean(ctx.meja7FailClosed),
    meja7FailClosedReason: ctx.meja7FailClosedReason,
    htfContext: ctx.htfContext ?? null,
    crossTeamNetting:
      proposalDirection === 'BUY' || proposalDirection === 'SELL'
        ? crossTeamNettingForProposal
        : null,
    nowIso,
  });

  const htfMonthlyBlockedIct = Boolean(
    ctx.htfContext &&
      ctx.htfContext.monthlyBias !== 'CHOPPY' &&
      ctx.htfContext.monthlyAdx > 30 &&
      ((bias === 'BUY' && !ctx.htfContext.allowsLongs) ||
        (bias === 'SELL' && !ctx.htfContext.allowsShorts))
  );

  // 5A. Real-Time AI Auditor (Meja 7) Entry Approval Khusus Tim ICT (Tersinkronisasi dengan Audit Gemini, 100% Independen dari Lock Tim OCO)
  const ictAuditorApproved =
    !ctx.meja7FailClosed &&
    !htfMonthlyBlockedIct &&
    !crossTeamNettingBlockedIct &&
    !ictSessionLocked &&
    !ctx.isWeekendWita &&
    !momentumExhaustion.blocksCurrentProposal &&
    !awaitingPullbackRetrace &&
    !dynamicRiskPlan.rrSafetyFloorBlocked &&
    proposalReady &&
    aiGate.verdict === 'APPROVED' &&
    dynamicRiskPlan.slValidationStatus !== 'REJECTED_MAX_ATR';
  const ictAuditorSelective =
    ictAuditorApproved &&
    (ictAlignmentMode === 'COUNTER_SELECTIVE' || ictAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO');
  const ictAiAuditorApproval: AiAuditorTeamEntryDecision = {
    team: 'ICT',
    status: ictAuditorApproved
      ? ictAuditorSelective
        ? 'SELECTIVE_APPROVED'
        : 'APPROVED'
      : 'HELD',
    approved: ictAuditorApproved,
    selectiveMode:
      ictAlignmentMode === 'COUNTER_SELECTIVE' || ictAlignmentMode === 'MICRO_ACTIVE_LOW_MACRO',
    allowedDirection: ictAuditorApproved && (proposalDirection === 'BUY' || proposalDirection === 'SELL')
      ? proposalDirection
      : 'NONE',
    macroMicroMode: ictAlignmentMode,
    scoreLabel: `Konfluensi ${effectiveConfluenceScore}/${minRequiredScore} (M15 ADX ${safeAdxM15.toFixed(1)} · D ${diDiffM15.toFixed(1)} · OTE ${retracePct.toFixed(0)}%)`,
    reason: ctx.meja7FailClosed
      ? ctx.meja7FailClosedReason ||
        'AI Brain Offline — Safe Mode (NO NEW ENTRY): Meja 7 menahan entry baru Tim ICT.'
      : htfMonthlyBlockedIct && ctx.htfContext
        ? `HTF Context Block: Tim ICT ${bias} ditahan melawan tren Monthly kuat (${ctx.htfContext.monthlyBias} ADX ${ctx.htfContext.monthlyAdx.toFixed(1)} > 30).`
        : ictSessionLocked
          ? 'Target/Limit Sesi Tim ICT tercapai (Stay Awake aktif).'
          : state.activeTrade
            ? `Posisi aktif Tim ICT (${state.activeTrade.direction}) sedang dikelola SL+/BE/RR 1:2.`
            : crossTeamNettingBlockedIct
              ? crossTeamNettingForProposal.reason
              : momentumExhaustion.blocksCurrentProposal
                ? `MOMENTUM_EXHAUSTED (${momentumExhaustion.exhaustedDirection}): tahan kejar arah jenuh; arah berlawanan valid tetap diizinkan.`
                : awaitingPullbackRetrace
                  ? retraceTimingReason
                  : ictAuditorApproved
                    ? `DISETUJUI REAL-TIME ${proposalDirection} (${ictAlignmentMode}) · ${aiGate.headline}`
                    : aiGate.verdict === 'VETOED'
                      ? aiGate.reasons[0] || aiGate.headline
                      : bias === 'NEUTRAL'
                        ? biasReason
                        : !hasEntryTrigger
                          ? `Bias aktif ${bias} (${ictAlignmentMode}) · menunggu trigger bersih Sweep+MSS / OB Retest / FVG Tap M15.`
                          : effectiveConfluenceScore < minRequiredScore
                            ? `Konfluensi M15 ${effectiveConfluenceScore}/${minRequiredScore} (${ictAlignmentMode}) belum mencapai ambang.`
                            : aiGate.headline,
    geminiRuleNote:
      ctx.geminiAuditorSyncMeta?.directiveSummary ||
      `Sinkron M15 ADX ${adxOperator === 'LTE' ? '≤' : '≥'}${adxThresholdM15} / DI≥${diffThresholdM15.toFixed(1)} · Bebas lock OCO.`,
    isolatedFromOtherTeam: true,
    crossTeamNettingBlocked: !state.activeTrade && crossTeamNettingBlockedIct,
    opposingTeam:
      !state.activeTrade && crossTeamNettingBlockedIct
        ? ((crossTeamNettingForProposal.opposingTeam as 'Tim OCO' | 'Tim ICT Ring Squad' | '') || 'Tim OCO')
        : '',
    checkedAt: nowIso,
  };

  // Log deduplicated SL Cap adjustment (Agent 6) & Thin-Edge Tolerance (AI Indicator) without any toast pop-ups
  if (proposalReady && dynamicRiskPlan.slValidationStatus === 'CAPPED_MAX_ATR') {
    const capSig = `${proposalDirection}|${dynamicRiskPlan.anchorType}|${dynamicRiskPlan.rawSlDistanceUsd}|${dynamicRiskPlan.slDistanceUsd}|${Math.floor(nowMs / 180_000)}`;
    if (capSig !== state.lastSlCapLogSig) {
      state.lastSlCapLogSig = capSig;
      pushRingLog(
        '[RING-A6 SL-CAP]',
        `Penyesuaian SL Anchor ${dynamicRiskPlan.anchorType} ($${dynamicRiskPlan.rawSlDistanceUsd.toFixed(2)} → $${dynamicRiskPlan.slDistanceUsd.toFixed(2)} · ${dynamicRiskPlan.slToAtrRatio.toFixed(2)}× ATR · ${dynamicRiskPlan.adjustedAnchorLabel || 'Cap 1.50× ATR'}) agar setup ${proposalDirection} valid tetap terukur (RR 1:2 · Auto-Lot ${dynamicRiskPlan.calculatedLot.toFixed(2)}).`,
        'info',
        emittedLogs
      );
      savePersistedState();
    }
  }
  if (proposalReady && aiGate.toleranceApplied && aiGate.toleranceNote) {
    const tolSig = `${proposalDirection}|${aiGate.verdict}|${aiGate.toleranceNote}|${Math.floor(nowMs / 180_000)}`;
    if (tolSig !== state.lastToleranceLogSig) {
      state.lastToleranceLogSig = tolSig;
      pushRingLog(
        '[RING → AI-TOLERANSI]',
        `${aiGate.toleranceNote} (Verdict: ${aiGate.verdict} · Skor ${effectiveConfluenceScore}/${minRequiredScore}).`,
        'cyber',
        emittedLogs
      );
      savePersistedState();
    }
  }

  // Log VETO or Proposal Approval cleanly to CCTV (deduplicated)
  if (proposalReady && aiGate.verdict === 'VETOED') {
    const vetoSig = `${proposalDirection}|${aiGate.reasons.join('|')}`;
    if (vetoSig !== state.lastVetoLogSig) {
      state.lastVetoLogSig = vetoSig;
      pushRingLog(
        '[RING → AI-VETO]',
        `Proposal ${ict.setupSummary} (Skor ${effectiveConfluenceScore}/${minRequiredScore} · Anchor ${dynamicRiskPlan.anchorType} SL $${dynamicRiskPlan.slDistanceUsd.toFixed(2)}) DITOLAK AI Indikator [${effectiveGuardMeta.aiGuardTier}]: ${aiGate.reasons.join(' · ')}`,
        'warning',
        emittedLogs
      );
      savePersistedState();
    }
  } else if (proposalReady && aiGate.verdict === 'APPROVED') {
    const propSig = `${proposalDirection}|${ict.setupSummary}|${dynamicRiskPlan.anchorType}|${dynamicRiskPlan.slValidationStatus}|${Math.floor(nowMs / 60_000)}`;
    if (propSig !== state.lastProposalLogSig) {
      state.lastProposalLogSig = propSig;
      pushRingLog(
        '[RING → AI-IND]',
        `Agent 1–6 melapor ${ict.setupSummary} (Skor ${effectiveConfluenceScore}/${minRequiredScore}) → AI Indikator APPROVED [${effectiveGuardMeta.aiGuardTier}] · Anchor ${dynamicRiskPlan.anchorType}${dynamicRiskPlan.slValidationStatus === 'CAPPED_MAX_ATR' ? ' (SL CAPPED)' : ''} SL $${dynamicRiskPlan.slDistanceUsd.toFixed(2)} / TP RR 1:2 $${dynamicRiskPlan.tpDistanceUsd.toFixed(2)} · Auto-Lot ${dynamicRiskPlan.calculatedLot.toFixed(2)}.`,
        'cyber',
        emittedLogs
      );
      savePersistedState();
    }
  }

  // 5B. Stay Awake Logging & Meja 7 Shadow Audit while Tim ICT is Session Locked
  if (ictSessionLocked) {
    const h4Tf = ctx.topDown6Tf?.timeframes?.find((t) => t.tf === 'H4');
    const m1Tf = ctx.topDown6Tf?.timeframes?.find((t) => t.tf === 'M1');
    const proposedLabel =
      proposalReady && aiGate.verdict === 'APPROVED'
        ? `${proposalDirection} ${ict.setupSummary} (Skor ${effectiveConfluenceScore}/${minRequiredScore} · SL $${dynamicRiskPlan.slDistanceUsd.toFixed(2)} RR 1:2)`
        : `${bias} · Skor ${effectiveConfluenceScore}/${minRequiredScore} (${aiGate.verdict})`;
    const stayRes = recordTeamStayAwakeTick({
      team: 'ict',
      activeSession: activeWitaSession,
      spotPrice,
      adxH4: h4Tf?.adx ?? safeAdxM15,
      adxM15: safeAdxM15,
      adxM1: m1Tf?.adx ?? safeAdxM15,
      dmsBias: bias,
      diDiff: diDiffM15,
      atrM15: safeAtrM15,
      proposedSignal: proposedLabel,
      nowMs,
    });
    if (stayRes.emittedLog) {
      pushRingLog(
        stayRes.emittedLog.division,
        stayRes.emittedLog.message,
        stayRes.emittedLog.type,
        emittedLogs
      );
    }
  }

  // 6. Parallel Live Exness Execution (Max 1 Active Position per Isolated Ticket "ICT-DMS-RING" — BLOCKED during Tim ICT Session Lock, MOMENTUM_EXHAUSTED same direction, or awaiting pullback/retrace)
  let justExecutedNow = false;
  if (
    !ictSessionLocked &&
    !crossTeamNettingBlockedIct &&
    !momentumExhaustion.blocksCurrentProposal &&
    !awaitingPullbackRetrace &&
    state.enabled &&
    ctx.allowLiveExecution &&
    !state.activeTrade &&
    proposalReady &&
    aiGate.verdict === 'APPROVED' &&
    dynamicRiskPlan.slValidationStatus !== 'REJECTED_MAX_ATR' &&
    ctx.placeLiveMarketOrder &&
    nowMs - state.lastOrderAttemptAtMs >= 30_000
  ) {
    const curCode = (ctx.accountCurrency || 'USD').toUpperCase();
    const rateSafe = Math.max(1000, Number(ctx.usdIdrRate) || 15850);
    const freeMarginUsd =
      ctx.freeMargin === null || ctx.freeMargin === undefined || !Number.isFinite(ctx.freeMargin)
        ? null
        : curCode === 'USD'
          ? ctx.freeMargin
          : curCode === 'USC' || curCode === 'CENT'
            ? ctx.freeMargin / 100
            : ctx.freeMargin / rateSafe;
    const freeMarginOk = freeMarginUsd === null || freeMarginUsd >= 5;
    if (!freeMarginOk) {
      state.lastExecutionError = `Free margin tidak cukup ($${(freeMarginUsd ?? 0).toFixed(2)} USD < $5.00) untuk entry paralel "ICT-DMS-RING".`;
      pushRingLog('[RING-A6 RISK]', state.lastExecutionError, 'error', emittedLogs);
    } else if (safeBid <= 0 || safeAsk <= 0) {
      state.lastExecutionError = 'Harga live Bid/Ask XAUUSD tidak valid untuk eksekusi Ring Squad.';
      pushRingLog('[RING-A6 RISK]', state.lastExecutionError, 'error', emittedLogs);
    } else {
      state.lastOrderAttemptAtMs = nowMs;
      const entryRef = proposalDirection === 'BUY' ? safeAsk : safeBid;
      const slDist = dynamicRiskPlan.slDistanceUsd;
      const tpDist = dynamicRiskPlan.tpDistanceUsd;
      const execLot = dynamicRiskPlan.calculatedLot;
      const slPrice = Number(
        (proposalDirection === 'BUY' ? entryRef - slDist : entryRef + slDist).toFixed(2)
      );
      const tpPrice = Number(
        (proposalDirection === 'BUY' ? entryRef + tpDist : entryRef - tpDist).toFixed(2)
      );

      const execRes = await ctx.placeLiveMarketOrder({
        direction: proposalDirection as 'BUY' | 'SELL',
        volume: execLot,
        sl: slPrice,
        tp: tpPrice,
        comment: RING_ORDER_COMMENT,
      });

      if (execRes.ok) {
        justExecutedNow = true;
        state.lastEntryAtMs = nowMs;
        state.lastBoostDecayAtMs = nowMs;
        state.lastExecutionError = '';
        const ticketId = execRes.orderId || `ring-live-${nowMs}`;
        if (!state.trackedTicketIds.includes(ticketId)) {
          state.trackedTicketIds = [...state.trackedTicketIds.slice(-29), ticketId];
        }
        state.pendingBrokerMatchAtMs = nowMs;
        state.pendingExpectedDirection = proposalDirection as 'BUY' | 'SELL';
        state.pendingExpectedLot = execLot;
        state.pendingExpectedSl = slPrice;
        state.pendingExpectedTp = tpPrice;

        const entryRounded = Number(entryRef.toFixed(2));
        const beTriggerPrice = Number(
          (proposalDirection === 'BUY' ? entryRounded + slDist : entryRounded - slDist).toFixed(2)
        );
        const beLockPrice = Number(
          (proposalDirection === 'BUY'
            ? entryRounded + BE_LOCK_OFFSET_USD
            : entryRounded - BE_LOCK_OFFSET_USD
          ).toFixed(2)
        );
        const actualRiskUsd = Number((slDist * execLot * 100).toFixed(2));
        const actualRewardUsd = Number((tpDist * execLot * 100).toFixed(2));

        state.activeTrade = {
          ticketId,
          direction: proposalDirection as 'BUY' | 'SELL',
          lotSize: execLot,
          entryPrice: entryRounded,
          slPrice,
          tpPrice,
          slUsd: actualRiskUsd,
          tpUsd: actualRewardUsd,
          slDistanceUsd: slDist,
          tpDistanceUsd: tpDist,
          anchorType: dynamicRiskPlan.anchorType,
          openedAt: nowIso,
          setupSummary: ict.setupSummary,
          confluenceScore: effectiveConfluenceScore,
          floatingUsd: 0,
          sessionLabel: kz.activeSession,
          beApplied: false,
          beAppliedAt: null,
          beTriggerPrice,
          beLockPrice,
          earlyCutSignalActive: false,
        };
        pushRingLog(
          '[RING-EXEC LIVE]',
          `EKSEKUSI INTRADAY M15 "ICT-DMS-RING" ${proposalDirection} ${execLot.toFixed(2)} lot @$${entryRounded.toFixed(2)} · Anchor ${dynamicRiskPlan.anchorType} SL $${slPrice.toFixed(2)} (-$${actualRiskUsd.toFixed(2)}) · TP RR 1:2 $${tpPrice.toFixed(2)} (+$${actualRewardUsd.toFixed(2)}) · BE $${beLockPrice.toFixed(2)} @ $${beTriggerPrice.toFixed(2)} · Tiket #${ticketId}`,
          'success',
          emittedLogs
        );
        savePersistedState();
      } else {
        state.lastExecutionError = execRes.error || 'Gagal kirim order live Exness.';
        pushRingLog(
          '[RING-EXEC ERR]',
          `Order ${proposalDirection} ${execLot.toFixed(2)} lot gagal dikirim ke Exness: ${state.lastExecutionError}`,
          'error',
          emittedLogs
        );
        savePersistedState();
      }
    }
  }

  // 7. Build Real-Time 6-Agent Statuses, Lamp Colors & Above-Head Comment Bubbles
  const inTrade = Boolean(state.activeTrade);
  const isReviewing = state.reviewHoldUntilMs > nowMs && !inTrade;
  const isVetoed =
    (proposalReady && aiGate.verdict === 'VETOED' && !inTrade) ||
    (dynamicRiskPlan.slValidationStatus === 'REJECTED_MAX_ATR' && !inTrade);
  const isApproved = proposalReady && aiGate.verdict === 'APPROVED' && !inTrade;

  const agent1Status: RingSquadAgentStatus = qnaSession.active
    ? 'REVIEWING'
    : inTrade
      ? 'IN_TRADE'
      : bias === 'NEUTRAL' || awaitingPullbackRetrace
        ? 'SCANNING'
        : isVetoed
          ? 'REJECTED'
          : isApproved
            ? 'APPROVED'
            : 'SIGNAL_READY';

  const agent2Status: RingSquadAgentStatus = inTrade
    ? 'IN_TRADE'
    : awaitingPullbackRetrace
      ? 'SCANNING'
      : isVetoed && (ict.sweepMss.detected || ict.sweepMss.mssConfirmed)
        ? 'REJECTED'
        : isApproved && (ict.sweepMss.detected || ict.sweepMss.mssConfirmed)
          ? 'APPROVED'
          : ict.sweepMss.detected && ict.sweepMss.mssConfirmed
            ? 'SIGNAL_READY'
            : 'SCANNING';

  const agent3Status: RingSquadAgentStatus = inTrade
    ? 'IN_TRADE'
    : awaitingPullbackRetrace
      ? 'SCANNING'
      : isVetoed && ict.orderBlock.retesting
        ? 'REJECTED'
        : isApproved && ict.orderBlock.retesting
          ? 'APPROVED'
          : ict.orderBlock.retesting
            ? 'SIGNAL_READY'
            : 'SCANNING';

  const agent4Status: RingSquadAgentStatus = inTrade
    ? 'IN_TRADE'
    : awaitingPullbackRetrace
      ? 'SCANNING'
      : isVetoed && ict.fvg.tapped
        ? 'REJECTED'
        : isApproved && ict.fvg.tapped
          ? 'APPROVED'
          : ict.fvg.tapped
            ? 'SIGNAL_READY'
            : 'SCANNING';

  const agent5Status: RingSquadAgentStatus = inTrade
    ? 'IN_TRADE'
    : awaitingPullbackRetrace
      ? 'SCANNING'
      : isVetoed
        ? 'REJECTED'
        : isApproved
          ? 'APPROVED'
          : ict.ote.inZone && bias !== 'NEUTRAL'
            ? 'SIGNAL_READY'
            : 'SCANNING';

  // A6 is Pure Analyst & Metric Reporter (NO VETO right; only reports metrics & validates SL distance)
  const agent6Status: RingSquadAgentStatus = isReviewing
    ? 'REVIEWING'
    : inTrade
      ? 'IN_TRADE'
      : dynamicRiskPlan.slValidationStatus === 'REJECTED_MAX_ATR' || inPostLossCooldown
        ? 'REJECTED'
        : awaitingPullbackRetrace
          ? 'SCANNING'
          : isApproved
            ? 'APPROVED'
            : proposalReady
              ? 'SIGNAL_READY'
              : 'SCANNING';

  const biasChangedRecently = nowMs - (Date.parse(state.biasChangedAt) || 0) < 12_000;

  const agents: RingSquadAgentSnapshot[] = [
    {
      id: 1 as RingSquadAgentId,
      code: 'A1',
      name: 'Agent 1 · Intraday Synergy',
      role: 'Sinergi ADX/DMS M15 · 6-TF · Market Structure & QnA M7',
      shortRole: 'Sinergi M15/6-TF',
      status: agent1Status,
      lampColor: lampFromStatus(agent1Status),
      signalAligned: bias !== 'NEUTRAL' && !awaitingPullbackRetrace,
      headline: qnaSession.active
        ? `QnA M7 (${qnaSession.remainingSec}s)`
        : !inTrade && momentumExhaustion.status === 'MOMENTUM_EXHAUSTED' && momentumExhaustion.blocksCurrentProposal
          ? `MOMENTUM_EXHAUSTED (${momentumExhaustion.exhaustedDirection})`
          : awaitingPullbackRetrace
            ? `Tunggu Pullback (${bias})`
            : `${marketStructureSynergy.synergyMode === 'FULL_CONFLUENCE' ? 'Full Confl.' : marketStructureSynergy.synergyMode === 'M15_INTRADAY_QUALIFIED' ? 'M15 Intraday' : 'Standby'}: ${bias}`,
      detail:
        !inTrade && momentumExhaustion.status === 'MOMENTUM_EXHAUSTED'
          ? `${momentumExhaustion.summary} · ${biasReason}`
          : awaitingPullbackRetrace
            ? `${retraceTimingReason} · ${biasReason}`
            : `${biasReason} · ${marketStructureSynergy.summary}`,
      metricLabel: `M15 ADX ${safeAdxM15.toFixed(1)} · Diff ${diDiffM15.toFixed(1)} · 6-TF ${sixTfAdxDiffSynergy.alignedCount}/6`,
      commentBubble: qnaSession.active
        ? qnaSession.speaker === 'AGENT_1'
          ? qnaSession.agent1Line
          : `Mendengar M7 (${qnaSession.remainingSec}s)...`
        : !inTrade && momentumExhaustion.status === 'MOMENTUM_EXHAUSTED' && momentumExhaustion.blocksCurrentProposal
          ? `MOMENTUM_EXHAUSTED ${momentumExhaustion.exhaustedDirection}: tahan kejar!`
          : awaitingPullbackRetrace
            ? `Tunggu pullback ${bias === 'BUY' ? 'Discount/OTE' : 'Premium/OTE'}!`
            : biasChangedRecently
              ? `Sinergi Intraday -> ${bias}!`
              : inTrade
                ? state.activeTrade?.beApplied
                  ? `BE Aktif @ $${state.activeTrade.beLockPrice?.toFixed(2) ?? state.activeTrade.slPrice.toFixed(2)}`
                  : `Kawalan ${state.activeTrade?.direction} RR 1:2`
                : null,
      reportedToAi: qnaSession.active || proposalReady || inTrade,
      updatedAt: nowIso,
    },
    {
      id: 2 as RingSquadAgentId,
      code: 'A2',
      name: 'Agent 2 · Sweep/MSS',
      role: 'Liquidity Sweep (Prioritas Anchor SL #1) & MSS M15',
      shortRole: 'Sweep & MSS',
      status: agent2Status,
      lampColor: lampFromStatus(agent2Status),
      signalAligned: (ict.sweepMss.detected || ict.sweepMss.mssConfirmed) && !awaitingPullbackRetrace,
      headline: awaitingPullbackRetrace
        ? 'Tunggu Pullback/Retest'
        : ict.sweepMss.detected && ict.sweepMss.mssConfirmed
          ? 'Sweep + MSS Valid'
          : 'Scan Sweep/MSS',
      detail: ict.sweepMss.summary,
      metricLabel: ict.sweepMss.levelPrice ? `Pool $${ict.sweepMss.levelPrice.toFixed(2)}` : 'Scan Pool M15',
      commentBubble:
        agent2Status === 'SIGNAL_READY' || agent2Status === 'APPROVED'
          ? `Sweep+MSS ${bias}! Anchor #1`
          : null,
      reportedToAi: proposalReady && (ict.sweepMss.detected || ict.sweepMss.mssConfirmed),
      updatedAt: nowIso,
    },
    {
      id: 3 as RingSquadAgentId,
      code: 'A3',
      name: 'Agent 3 · Order Block',
      role: 'Order Block Executor (Prioritas Anchor SL #2)',
      shortRole: 'Order Block',
      status: agent3Status,
      lampColor: lampFromStatus(agent3Status),
      signalAligned: ict.orderBlock.retesting && !awaitingPullbackRetrace,
      headline: awaitingPullbackRetrace
        ? 'Tunggu Retest OB'
        : ict.orderBlock.retesting
          ? `${ict.orderBlock.side} OB Retest`
          : 'Scan Order Block',
      detail: ict.orderBlock.summary,
      metricLabel:
        ict.orderBlock.low && ict.orderBlock.high
          ? `OB $${ict.orderBlock.low.toFixed(1)}–$${ict.orderBlock.high.toFixed(1)}`
          : 'No OB M15',
      commentBubble:
        agent3Status === 'SIGNAL_READY' || agent3Status === 'APPROVED'
          ? `OB Retest ${bias}! Cek M7`
          : null,
      reportedToAi: proposalReady && ict.orderBlock.retesting,
      updatedAt: nowIso,
    },
    {
      id: 4 as RingSquadAgentId,
      code: 'A4',
      name: 'Agent 4 · FVG Sniper',
      role: 'FVG / Imbalance Sniper (Prioritas Anchor SL #3)',
      shortRole: 'FVG Sniper',
      status: agent4Status,
      lampColor: lampFromStatus(agent4Status),
      signalAligned: ict.fvg.tapped && !awaitingPullbackRetrace,
      headline: awaitingPullbackRetrace
        ? 'Tunggu Tap FVG'
        : ict.fvg.tapped
          ? `${ict.fvg.side} FVG Tap`
          : 'Scan FVG/iFVG',
      detail: ict.fvg.summary,
      metricLabel:
        ict.fvg.low && ict.fvg.high
          ? `FVG $${ict.fvg.low.toFixed(1)}–$${ict.fvg.high.toFixed(1)}`
          : 'No FVG M15',
      commentBubble:
        agent4Status === 'SIGNAL_READY' || agent4Status === 'APPROVED'
          ? `FVG Tap ${bias}! Lapor M7`
          : null,
      reportedToAi: proposalReady && ict.fvg.tapped,
      updatedAt: nowIso,
    },
    {
      id: 5 as RingSquadAgentId,
      code: 'A5',
      name: 'Agent 5 · OTE/Zone',
      role: 'OTE (Discount/Premium) & Killzone Intraday M15',
      shortRole: 'OTE & Killzone',
      status: agent5Status,
      lampColor: lampFromStatus(agent5Status),
      signalAligned: ict.ote.inZone || strongBreakoutBypass,
      headline: awaitingPullbackRetrace
        ? `Tunggu ${bias === 'BUY' ? 'Discount/OTE' : 'Premium/OTE'} (${retracePct.toFixed(1)}%)`
        : strongBreakoutBypass
          ? `Breakout Kuat ${bias} Valid`
          : ict.ote.inZone
            ? `OTE ${ict.ote.retracementPct.toFixed(0)}% Valid`
            : 'Filter OTE/Sesi',
      detail: awaitingPullbackRetrace ? retraceTimingReason : ict.ote.summary,
      metricLabel: `${kz.activeSession} · ${drZone} · OTE ${ict.ote.retracementPct.toFixed(1)}%`,
      commentBubble: awaitingPullbackRetrace
        ? `${drZone} (${retracePct.toFixed(1)}%) · Tunggu Pullback!`
        : agent5Status === 'APPROVED'
          ? strongBreakoutBypass
            ? `Breakout Kuat ${bias} OK!`
            : `OTE & ${kz.activeSession} OK!`
          : null,
      reportedToAi: proposalReady && (ict.ote.inZone || strongBreakoutBypass),
      updatedAt: nowIso,
    },
    {
      id: 6 as RingSquadAgentId,
      code: 'A6',
      name: 'Agent 6 · Analis Risiko',
      role: 'Analis Metrik & Validasi SL Dinamis (Tanpa Hak VETO)',
      shortRole: 'Analis & Lot RR 1:2',
      status: agent6Status,
      lampColor: lampFromStatus(agent6Status),
      signalAligned: agent6Status === 'APPROVED' || agent6Status === 'IN_TRADE',
      headline: isReviewing
        ? 'Audit Post-Trade'
        : dynamicRiskPlan.slValidationStatus === 'REJECTED_MAX_ATR'
          ? 'SL Melebihi Batas Aman'
          : dynamicRiskPlan.slValidationStatus === 'CAPPED_MAX_ATR'
            ? `SL Cap ${dynamicRiskPlan.slToAtrRatio.toFixed(2)}× ATR (RR 1:2)`
            : inTrade
              ? `Monitor RR 1:2 · BE ±$0.25`
              : `Analis · Auto-Lot ${dynamicRiskPlan.calculatedLot.toFixed(2)}`,
      detail: isReviewing
        ? state.adaptiveGuardNote
        : inPostLossCooldown
          ? `Jeda refleksi pasca-loss (${Math.ceil((state.postLossCooldownUntilMs - nowMs) / 1000)}s) · ${state.adaptiveGuardNote}`
          : `${dynamicRiskPlan.slValidationNote} · ${a6MetricReport.summary}`,
      metricLabel: `Lot ${dynamicRiskPlan.calculatedLot.toFixed(2)} · SL $${dynamicRiskPlan.slDistanceUsd.toFixed(2)} (${dynamicRiskPlan.slToAtrRatio.toFixed(2)}×ATR)`,
      commentBubble: isReviewing
        ? state.lastReviewBubble || 'Audit selesai -> Lapor M7'
        : dynamicRiskPlan.slValidationStatus === 'REJECTED_MAX_ATR'
          ? `REJECT: SL ${dynamicRiskPlan.slToAtrRatio.toFixed(2)}× ATR`
          : dynamicRiskPlan.slValidationStatus === 'CAPPED_MAX_ATR' && !inTrade
            ? `SL Cap $${dynamicRiskPlan.slDistanceUsd.toFixed(2)} (${dynamicRiskPlan.slToAtrRatio.toFixed(2)}×ATR)`
            : justExecutedNow
              ? `LIVE ${state.activeTrade?.direction} RR 1:2!`
              : inTrade && state.activeTrade?.earlyCutSignalActive
                ? 'EARLY CUT: DI Cross ADX>22!'
                : inPostLossCooldown
                  ? 'Jeda Audit Loss: Perketat OTE!'
                  : isApproved && !state.enabled
                    ? 'AI OK · Aktifkan Squad ON'
                    : null,
      reportedToAi: true,
      updatedAt: nowIso,
    },
  ];

  // Visual Stay Awake override for Tim ICT agents when Session Lock is active:
  // Keep all 6 agents stationed at their desks with "Standby / Market Watching 👀"
  const finalAgents: RingSquadAgentSnapshot[] = ictSessionLocked
    ? agents.map((ag) => ({
        ...ag,
        status: 'SCANNING' as RingSquadAgentStatus,
        lampColor: 'AMBER' as RingSquadLampColor,
        headline: STAY_AWAKE_STATUS_LABEL,
        commentBubble: STAY_AWAKE_STATUS_LABEL,
      }))
    : agents;

  const decided = state.stats.wins + state.stats.losses;
  const winRatePct = decided > 0 ? Math.round((state.stats.wins / decided) * 100) : 0;

  const snapshot: IctDmsRingSquadSnapshot = {
    enabled: state.enabled,
    timeframe: 'M15',
    tradingMode: 'INTRADAY_M15',
    ticketIsolationTag: RING_TICKET_ISOLATION_TAG,
    fixedSpreadUsd: FIXED_SPREAD_USD,
    bias,
    biasSource: 'M15_6TF_STRUCTURE_SYNERGY',
    biasChangedAt: state.biasChangedAt,
    biasReason,
    adxM15: Number(safeAdxM15.toFixed(2)),
    plusDiM15: Number(safePlusDiM15.toFixed(2)),
    minusDiM15: Number(safeMinusDiM15.toFixed(2)),
    diDiffM15,
    adxThresholdM15,
    diffThresholdM15,
    adxOperator,
    sixTfAdxDiffSynergy,
    marketStructureSynergy,
    dynamicRiskPlan,
    a6MetricReport,
    qnaSession: ictSessionLocked ? { ...qnaSession, active: false, remainingSec: 0 } : qnaSession,
    lotSize: dynamicRiskPlan.calculatedLot,
    lotScaleLevel: lotCalc.scaleLevel,
    nextLotTargetIdr: lotCalc.nextTargetIdr,
    fixedSlUsd: dynamicRiskPlan.targetRiskUsd,
    fixedTpUsd: Number((dynamicRiskPlan.targetRiskUsd * RR_RATIO).toFixed(2)),
    slPriceDistance: dynamicRiskPlan.slDistanceUsd,
    tpPriceDistance: dynamicRiskPlan.tpDistanceUsd,
    activeSession: kz.activeSession,
    killzoneActive: kz.killzoneActive,
    killzoneLabel: kz.killzoneLabel,
    dealingRange: ict.dealingRange,
    sweepMss: {
      detected: ict.sweepMss.detected,
      type: ict.sweepMss.type,
      levelPrice: ict.sweepMss.levelPrice,
      mssConfirmed: ict.sweepMss.mssConfirmed,
      summary: ict.sweepMss.summary,
    },
    orderBlock: ict.orderBlock,
    fvg: ict.fvg,
    ote: ict.ote,
    confluenceScore: effectiveConfluenceScore,
    minRequiredScore,
    proposalReady,
    proposalDirection,
    aiGate,
    activeTrade: state.activeTrade,
    agents: finalAgents,
    stats: {
      totalTrades: state.stats.totalTrades,
      wins: state.stats.wins,
      losses: state.stats.losses,
      be: state.stats.be,
      winRatePct,
      netPnlUsd: state.stats.netPnlUsd,
      consecutiveLosses: state.stats.consecutiveLosses,
    },
    adaptiveGuardNote: state.adaptiveGuardNote,
    adaptiveMinScoreBoost: state.adaptiveMinScoreBoost,
    momentumExhaustion,
    macroMicroContext: ictMacroMicroContext,
    aiAuditorApproval: ictAiAuditorApproval,
    antiDeadlock: {
      decoupledFromOcoLock: decoupledFromOcoLock || Boolean(aiGate.bypassedOcoPauseSide),
      sessionAtrSafe: effectiveSessionAtrSafe,
      activeSessionLabel,
      bypassedOcoConstraint:
        bypassedOcoConstraint ||
        (aiGate.bypassedOcoPauseSide
          ? `OCO PAUSE_SIDE diabaikan untuk M15 (${activeSessionLabel} · ATR ${effectiveGuardMeta.aiGuardTier})`
          : null),
      adaptiveMinScoreBoost: state.adaptiveMinScoreBoost,
      boostIdleElapsedSec,
      boostDecayIntervalSec: Math.round(RING_BOOST_DECAY_INTERVAL_MS / 1000),
      boostDecaySteps: state.boostDecaySteps || 0,
      lastBoostDecayAt: state.lastBoostDecayAtIso || null,
      momentumExhaustionStatus: momentumExhaustion.status,
      momentumExhaustionDirection: momentumExhaustion.exhaustedDirection,
      momentumExhaustionSummary: momentumExhaustion.summary,
      summary:
        momentumExhaustion.status === 'MOMENTUM_EXHAUSTED'
          ? `MOMENTUM_EXHAUSTED (${momentumExhaustion.exhaustedDirection}) · Tahan kejar ${momentumExhaustion.exhaustedDirection} (${momentumExhaustion.exhaustedDirection === 'BUY' ? 'SELL' : 'BUY'} diizinkan) · Auto-Release 15m`
          : decoupledFromOcoLock || aiGate.bypassedOcoPauseSide
            ? `Bebas lock OCO (${activeSessionLabel} · ATR ${effectiveGuardMeta.aiGuardTier}) · Boost +${state.adaptiveMinScoreBoost} pts`
            : state.adaptiveMinScoreBoost > 0
              ? `Auto-Decay 15m aktif (Boost +${state.adaptiveMinScoreBoost} pts · -25%/15m) · Sesi ${activeSessionLabel}`
              : `Baseline optimal (Min Skor ${BASE_MIN_CONFLUENCE}) · M15 Independen di ${activeSessionLabel}`,
    },
    recentAudits: state.recentAudits,
    recentLogs: state.recentLogs.slice(-40),
    lastExecutionError: state.lastExecutionError,
    updatedAt: nowIso,
  };

  latestSnapshot = snapshot;
  return { snapshot, emittedLogs };
}
