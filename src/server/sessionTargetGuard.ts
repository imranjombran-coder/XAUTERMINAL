import fs from 'fs';
import path from 'path';
import type {
  DualSessionTargetSnapshot,
  SessionTargetLockReason,
  SessionTargetShadowObservation,
  SessionTargetTeamKey,
  SessionTargetTeamSnapshot,
  TerminalLog,
  TradingSessionKey,
} from '../types/terminal.ts';

export const DEFAULT_SESSION_MAX_LOSS_IDR = 250_000;
export const DEFAULT_SESSION_TARGET_PROFIT_IDR = 500_000;
export const STAY_AWAKE_STATUS_LABEL = 'Standby / Market Watching 👀';
const STAY_AWAKE_LOG_INTERVAL_MS = 30_000;
const MAX_SHADOW_OBSERVATIONS = 25;
const STATE_FILE_PATH = path.resolve(process.cwd(), '.session-target-guard.json');

interface PersistedTeamGuardState {
  team: SessionTargetTeamKey;
  teamLabel: string;
  sessionName: TradingSessionKey;
  sessionInstanceKey: string;
  maxLossIdr: number;
  targetProfitIdr: number;
  realizedPnlIdr: number;
  floatingPnlIdr: number;
  unlockBaselineIdr: number;
  locked: boolean;
  lockReason: SessionTargetLockReason;
  lockedAt: string | null;
  unlockCount: number;
  recordedClosedIds: string[];
  recordedClosedPnlById: Record<string, number>;
  lastStayAwakeLogLine: string;
  lastStayAwakeLogAtMs: number;
  lastStayAwakeFingerprint: string;
  shadowObservations: SessionTargetShadowObservation[];
  updatedAt: string;
}

interface PersistedDualGuardState {
  activeSession: TradingSessionKey;
  sessionInstanceKey: string;
  oco: PersistedTeamGuardState;
  ict: PersistedTeamGuardState;
  updatedAt: string;
}

export interface SessionTargetLogEvent {
  division: string;
  message: string;
  type: TerminalLog['type'];
}

export interface ExnessReconcileDealInput {
  id: string;
  positionId?: string;
  dealId?: string;
  orderId?: string;
  profit?: number;
  profitIdr?: number;
  profitUsd?: number;
  closedAtMs?: number;
  closedAt?: string;
  isCloseDeal?: boolean;
  comment?: string;
}

export interface ExnessReconcilePositionInput {
  id: string;
  profit?: number;
  profitUsd?: number;
  comment?: string;
}

export function convertBrokerAmountToIdr(
  rawAmount: number,
  accountCurrency: string,
  usdIdrRate: number
): number {
  if (!Number.isFinite(rawAmount)) return 0;
  const cur = String(accountCurrency || 'IDR').trim().toUpperCase();
  const safeRate = Math.max(1000, Number(usdIdrRate) || 15850);
  if (cur === 'IDR') return Math.round(rawAmount);
  if (cur === 'USC' || cur === 'CENT') return Math.round((rawAmount / 100) * safeRate);
  return Math.round(rawAmount * safeRate);
}

export function formatIdrSigned(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  const absFormatted = Math.abs(rounded).toLocaleString('id-ID');
  if (rounded > 0) return `+Rp ${absFormatted}`;
  if (rounded < 0) return `-Rp ${absFormatted}`;
  return 'Rp 0';
}

export function formatIdrUnsigned(amount: number): string {
  const rounded = Math.abs(Math.round(Number(amount) || 0));
  return `Rp ${rounded.toLocaleString('id-ID')}`;
}

export function getSessionDisplayName(session: TradingSessionKey): string {
  if (session === 'NewYork') return 'New York';
  return session;
}

/**
 * Computes a stable session instance key using the EXISTING WITA session name.
 * Shifts by -7 hours WITA so an overnight London (16:00-00:30) or NewYork (20:00-06:00)
 * session never falsely resets at 00:00 WITA midnight while the same session is still running.
 */
export function buildSessionInstanceKey(session: TradingSessionKey, nowMs: number = Date.now()): string {
  const shifted = new Date(nowMs - 7 * 3600_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(shifted);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}:${session}`;
}

function createDefaultTeamState(
  team: SessionTargetTeamKey,
  session: TradingSessionKey,
  instanceKey: string,
  nowIso: string
): PersistedTeamGuardState {
  return {
    team,
    teamLabel: team === 'oco' ? 'Tim OCO' : 'Tim ICT',
    sessionName: session,
    sessionInstanceKey: instanceKey,
    maxLossIdr: DEFAULT_SESSION_MAX_LOSS_IDR,
    targetProfitIdr: DEFAULT_SESSION_TARGET_PROFIT_IDR,
    realizedPnlIdr: 0,
    floatingPnlIdr: 0,
    unlockBaselineIdr: 0,
    locked: false,
    lockReason: null,
    lockedAt: null,
    unlockCount: 0,
    recordedClosedIds: [],
    recordedClosedPnlById: {},
    lastStayAwakeLogLine: '',
    lastStayAwakeLogAtMs: 0,
    lastStayAwakeFingerprint: '',
    shadowObservations: [],
    updatedAt: nowIso,
  };
}

function sanitizeRecordedClosedPnlMap(rawMap: unknown, allowedIds: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!rawMap || typeof rawMap !== 'object') return out;
  const allowedSet = new Set(allowedIds);
  for (const [k, v] of Object.entries(rawMap as Record<string, unknown>)) {
    const cleanKey = String(k || '').trim();
    const num = Number(v);
    if (cleanKey && Number.isFinite(num) && (allowedSet.size === 0 || allowedSet.has(cleanKey))) {
      out[cleanKey] = Math.round(num);
    }
  }
  return out;
}

function sanitizeTeamState(
  raw: any,
  team: SessionTargetTeamKey,
  fallbackSession: TradingSessionKey,
  fallbackKey: string,
  nowIso: string
): PersistedTeamGuardState {
  const base = createDefaultTeamState(team, fallbackSession, fallbackKey, nowIso);
  if (!raw || typeof raw !== 'object') return base;
  const maxLoss = Number(raw.maxLossIdr);
  const targetProfit = Number(raw.targetProfitIdr);
  const realized = Number(raw.realizedPnlIdr);
  const floating = Number(raw.floatingPnlIdr);
  const baseline = Number(raw.unlockBaselineIdr);
  const recordedIds = Array.isArray(raw.recordedClosedIds)
    ? raw.recordedClosedIds.filter((id: unknown) => typeof id === 'string').slice(-120)
    : [];
  return {
    team,
    teamLabel: team === 'oco' ? 'Tim OCO' : 'Tim ICT',
    sessionName:
      raw.sessionName === 'Asia' || raw.sessionName === 'London' || raw.sessionName === 'NewYork'
        ? raw.sessionName
        : fallbackSession,
    sessionInstanceKey:
      typeof raw.sessionInstanceKey === 'string' && raw.sessionInstanceKey.includes(':')
        ? raw.sessionInstanceKey
        : fallbackKey,
    maxLossIdr:
      Number.isFinite(maxLoss) && maxLoss >= 50_000 && maxLoss <= 50_000_000
        ? Math.round(maxLoss)
        : DEFAULT_SESSION_MAX_LOSS_IDR,
    targetProfitIdr:
      Number.isFinite(targetProfit) && targetProfit >= 50_000 && targetProfit <= 100_000_000
        ? Math.round(targetProfit)
        : DEFAULT_SESSION_TARGET_PROFIT_IDR,
    realizedPnlIdr: Number.isFinite(realized) ? Math.round(realized) : 0,
    floatingPnlIdr: Number.isFinite(floating) ? Math.round(floating) : 0,
    unlockBaselineIdr: Number.isFinite(baseline) ? Math.round(baseline) : 0,
    locked: Boolean(raw.locked),
    lockReason:
      raw.lockReason === 'PROFIT_TARGET' || raw.lockReason === 'LOSS_LIMIT'
        ? raw.lockReason
        : null,
    lockedAt: typeof raw.lockedAt === 'string' ? raw.lockedAt : null,
    unlockCount: Number.isFinite(Number(raw.unlockCount)) ? Math.max(0, Math.round(Number(raw.unlockCount))) : 0,
    recordedClosedIds: recordedIds,
    recordedClosedPnlById: sanitizeRecordedClosedPnlMap(raw.recordedClosedPnlById, recordedIds),
    lastStayAwakeLogLine: typeof raw.lastStayAwakeLogLine === 'string' ? raw.lastStayAwakeLogLine : '',
    lastStayAwakeLogAtMs: Number.isFinite(Number(raw.lastStayAwakeLogAtMs))
      ? Number(raw.lastStayAwakeLogAtMs)
      : 0,
    lastStayAwakeFingerprint:
      typeof raw.lastStayAwakeFingerprint === 'string' ? raw.lastStayAwakeFingerprint : '',
    shadowObservations: Array.isArray(raw.shadowObservations)
      ? raw.shadowObservations.slice(0, MAX_SHADOW_OBSERVATIONS)
      : [],
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso,
  };
}

function loadInitialState(): PersistedDualGuardState {
  const nowIso = new Date().toISOString();
  const defaultSession: TradingSessionKey = 'Asia';
  const defaultKey = buildSessionInstanceKey(defaultSession);
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE_PATH, 'utf8'));
      const activeSession: TradingSessionKey =
        parsed?.activeSession === 'Asia' ||
        parsed?.activeSession === 'London' ||
        parsed?.activeSession === 'NewYork'
          ? parsed.activeSession
          : defaultSession;
      const sessionInstanceKey =
        typeof parsed?.sessionInstanceKey === 'string' && parsed.sessionInstanceKey.includes(':')
          ? parsed.sessionInstanceKey
          : buildSessionInstanceKey(activeSession);
      return {
        activeSession,
        sessionInstanceKey,
        oco: sanitizeTeamState(parsed?.oco, 'oco', activeSession, sessionInstanceKey, nowIso),
        ict: sanitizeTeamState(parsed?.ict, 'ict', activeSession, sessionInstanceKey, nowIso),
        updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : nowIso,
      };
    }
  } catch {
    // Ignore malformed file and initialize cleanly
  }
  return {
    activeSession: defaultSession,
    sessionInstanceKey: defaultKey,
    oco: createDefaultTeamState('oco', defaultSession, defaultKey, nowIso),
    ict: createDefaultTeamState('ict', defaultSession, defaultKey, nowIso),
    updatedAt: nowIso,
  };
}

let guardState: PersistedDualGuardState = loadInitialState();

function persistGuardState(): void {
  const tmpPath = `${STATE_FILE_PATH}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(guardState, null, 2), 'utf8');
    fs.renameSync(tmpPath, STATE_FILE_PATH);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failure
    }
    try {
      fs.writeFileSync(STATE_FILE_PATH, JSON.stringify(guardState, null, 2), 'utf8');
    } catch {
      // Non-fatal persistence failure
    }
  }
}

export function flushSessionTargetGuardNow(): void {
  guardState.updatedAt = new Date().toISOString();
  persistGuardState();
}

function toTeamSnapshot(team: PersistedTeamGuardState): SessionTargetTeamSnapshot {
  const sessionPnL = Math.round(team.realizedPnlIdr + team.floatingPnlIdr);
  const effectivePnlIdr = Math.round(sessionPnL - team.unlockBaselineIdr);
  return {
    team: team.team,
    teamLabel: team.teamLabel,
    sessionName: team.sessionName,
    sessionInstanceKey: team.sessionInstanceKey,
    maxLossIdr: team.maxLossIdr,
    targetProfitIdr: team.targetProfitIdr,
    realizedPnlIdr: Math.round(team.realizedPnlIdr),
    floatingPnlIdr: Math.round(team.floatingPnlIdr),
    sessionPnL,
    unlockBaselineIdr: Math.round(team.unlockBaselineIdr),
    effectivePnlIdr,
    locked: team.locked,
    lockReason: team.lockReason,
    lockedAt: team.lockedAt,
    unlockCount: team.unlockCount,
    stayAwakeStatusLabel: team.locked ? STAY_AWAKE_STATUS_LABEL : 'Aktif Trading',
    lastStayAwakeLogLine: team.lastStayAwakeLogLine,
    lastStayAwakeLogAt:
      team.lastStayAwakeLogAtMs > 0 ? new Date(team.lastStayAwakeLogAtMs).toISOString() : null,
    shadowObservations: team.shadowObservations.slice(0, MAX_SHADOW_OBSERVATIONS),
    updatedAt: team.updatedAt,
  };
}

/**
 * Ensures both teams follow the existing WITA session schedule and automatically reset
 * sessionPnL to 0 and unlock whenever the active session rolls over.
 */
export function syncSessionTargetRollover(
  activeSession: TradingSessionKey,
  nowMs: number = Date.now()
): { rolledOver: boolean; logs: SessionTargetLogEvent[] } {
  const nextInstanceKey = buildSessionInstanceKey(activeSession, nowMs);
  const logs: SessionTargetLogEvent[] = [];
  let rolledOver = false;
  const nowIso = new Date(nowMs).toISOString();

  (['oco', 'ict'] as const).forEach((teamKey) => {
    const team = guardState[teamKey];
    if (team.sessionInstanceKey !== nextInstanceKey) {
      const wasLocked = team.locked;
      const prevSession = team.sessionName;
      team.sessionName = activeSession;
      team.sessionInstanceKey = nextInstanceKey;
      team.realizedPnlIdr = 0;
      team.floatingPnlIdr = 0;
      team.unlockBaselineIdr = 0;
      team.locked = false;
      team.lockReason = null;
      team.lockedAt = null;
      team.unlockCount = 0;
      team.recordedClosedIds = [];
      team.recordedClosedPnlById = {};
      team.lastStayAwakeLogLine = '';
      team.lastStayAwakeLogAtMs = 0;
      team.lastStayAwakeFingerprint = '';
      team.shadowObservations = [];
      team.updatedAt = nowIso;
      rolledOver = true;

      const divTag = teamKey === 'oco' ? '[SESSION TARGET · OCO]' : '[RING-SESSION TARGET · ICT]';
      logs.push({
        division: divTag,
        message: `Pergantian Sesi ${getSessionDisplayName(prevSession)} → ${getSessionDisplayName(activeSession)}: sessionPnL ${team.teamLabel} di-reset ke Rp 0${wasLocked ? ' & Session Lock otomatis dibuka.' : '.'} (Limit -${formatIdrUnsigned(team.maxLossIdr)} | Target +${formatIdrUnsigned(team.targetProfitIdr)})`,
        type: 'cyber',
      });
    }
  });

  if (rolledOver || guardState.activeSession !== activeSession || guardState.sessionInstanceKey !== nextInstanceKey) {
    guardState.activeSession = activeSession;
    guardState.sessionInstanceKey = nextInstanceKey;
    guardState.updatedAt = nowIso;
    persistGuardState();
  }

  return { rolledOver, logs };
}

export function getDualSessionTargetSnapshot(
  activeSession?: TradingSessionKey,
  nowMs: number = Date.now()
): DualSessionTargetSnapshot {
  if (activeSession) {
    syncSessionTargetRollover(activeSession, nowMs);
  }
  return {
    activeSession: guardState.activeSession,
    sessionInstanceKey: guardState.sessionInstanceKey,
    oco: toTeamSnapshot(guardState.oco),
    ict: toTeamSnapshot(guardState.ict),
    updatedAt: guardState.updatedAt,
  };
}

export function isTeamSessionLocked(teamKey: SessionTargetTeamKey): boolean {
  return Boolean(guardState[teamKey].locked);
}

export function getTeamSessionTargetSnapshot(teamKey: SessionTargetTeamKey): SessionTargetTeamSnapshot {
  return toTeamSnapshot(guardState[teamKey]);
}

/**
 * Records realized PnL (in IDR) for a closed position belonging strictly to the specified team.
 * Deduplicated by positionId/ticketId so a closed trade is never counted twice,
 * while supporting authoritative settlement updates when Exness deal history arrives.
 */
export function recordTeamClosedTradePnlIdr(params: {
  team: SessionTargetTeamKey;
  positionId: string;
  pnlIdr: number;
  activeSession: TradingSessionKey;
  nowMs?: number;
  allowUpdateIfSettled?: boolean;
}): { added: boolean; updated: boolean; teamSnapshot: SessionTargetTeamSnapshot } {
  const nowMs = params.nowMs ?? Date.now();
  syncSessionTargetRollover(params.activeSession, nowMs);

  const team = guardState[params.team];
  const cleanId = String(params.positionId || '').trim();
  const safePnlIdr = Number.isFinite(params.pnlIdr) ? Math.round(params.pnlIdr) : 0;

  if (cleanId && team.recordedClosedIds.includes(cleanId)) {
    const prevKnown = team.recordedClosedPnlById[cleanId];
    if (
      params.allowUpdateIfSettled &&
      typeof prevKnown === 'number' &&
      Number.isFinite(prevKnown) &&
      prevKnown !== safePnlIdr
    ) {
      const delta = safePnlIdr - prevKnown;
      team.recordedClosedPnlById[cleanId] = safePnlIdr;
      team.realizedPnlIdr = Math.round(team.realizedPnlIdr + delta);
      team.updatedAt = new Date(nowMs).toISOString();
      guardState.updatedAt = team.updatedAt;
      persistGuardState();
      return { added: false, updated: true, teamSnapshot: toTeamSnapshot(team) };
    }
    return { added: false, updated: false, teamSnapshot: toTeamSnapshot(team) };
  }

  if (cleanId) {
    team.recordedClosedIds = [...team.recordedClosedIds.slice(-119), cleanId];
    team.recordedClosedPnlById[cleanId] = safePnlIdr;
  }
  team.realizedPnlIdr = Math.round(team.realizedPnlIdr + safePnlIdr);
  team.updatedAt = new Date(nowMs).toISOString();
  guardState.updatedAt = team.updatedAt;
  persistGuardState();
  return { added: true, updated: false, teamSnapshot: toTeamSnapshot(team) };
}

/**
 * Updates live floating PnL (in IDR) for a team and evaluates whether the team just breached
 * its Max Loss (-Rp 250.000) or Target Profit (+Rp 500.000) threshold.
 */
export function evaluateTeamSessionTarget(params: {
  team: SessionTargetTeamKey;
  floatingPnlIdr: number;
  activeSession: TradingSessionKey;
  nowMs?: number;
}): {
  locked: boolean;
  justLocked: boolean;
  lockReason: SessionTargetLockReason;
  lockAlertLog: SessionTargetLogEvent | null;
  teamSnapshot: SessionTargetTeamSnapshot;
} {
  const nowMs = params.nowMs ?? Date.now();
  syncSessionTargetRollover(params.activeSession, nowMs);

  const team = guardState[params.team];
  const nextFloating = Number.isFinite(params.floatingPnlIdr) ? Math.round(params.floatingPnlIdr) : 0;
  const floatingChanged = team.floatingPnlIdr !== nextFloating;
  team.floatingPnlIdr = nextFloating;

  const sessionPnL = Math.round(team.realizedPnlIdr + team.floatingPnlIdr);
  const effectivePnl = Math.round(sessionPnL - team.unlockBaselineIdr);

  let justLocked = false;
  let lockAlertLog: SessionTargetLogEvent | null = null;
  const nowIso = new Date(nowMs).toISOString();

  if (!team.locked) {
    if (effectivePnl <= -team.maxLossIdr) {
      team.locked = true;
      team.lockReason = 'LOSS_LIMIT';
      team.lockedAt = nowIso;
      justLocked = true;
    } else if (effectivePnl >= team.targetProfitIdr) {
      team.locked = true;
      team.lockReason = 'PROFIT_TARGET';
      team.lockedAt = nowIso;
      justLocked = true;
    }
  }

  if (justLocked) {
    const sessDisplay = getSessionDisplayName(params.activeSession);
    const reasonDetail =
      team.lockReason === 'PROFIT_TARGET'
        ? `Target Profit +${formatIdrUnsigned(team.targetProfitIdr)} tercapai (${formatIdrSigned(sessionPnL)})`
        : `Limit Loss -${formatIdrUnsigned(team.maxLossIdr)} tersentuh (${formatIdrSigned(sessionPnL)})`;
    const divTag = params.team === 'oco' ? '[SESSION LOCK · OCO]' : '[RING-SESSION LOCK · ICT]';
    lockAlertLog = {
      division: divTag,
      message: `🎯 TARGET SESI ${sessDisplay.toUpperCase()} TERCAPAI / LIMIT LOSS. EKSEKUSI DIBLOKIR. [${team.teamLabel}: ${reasonDetail} · Pending dibatalkan & posisi aktif Force Close · Mode Stay Awake aktif]`,
      type: team.lockReason === 'PROFIT_TARGET' ? 'success' : 'error',
    };
    team.updatedAt = nowIso;
    guardState.updatedAt = nowIso;
    persistGuardState();
  } else if (floatingChanged) {
    team.updatedAt = nowIso;
    guardState.updatedAt = nowIso;
    persistGuardState();
  }

  return {
    locked: team.locked,
    justLocked,
    lockReason: team.lockReason,
    lockAlertLog,
    teamSnapshot: toTeamSnapshot(team),
  };
}

/**
 * Authoritatively reconciles BOTH Tim OCO & Tim ICT Session Target PnL (Realized + Floating)
 * directly from Exness closed deal history + live open positions for the active WITA session.
 * - Sums multiple partial-close deals belonging to the same positionId cleanly.
 * - Backfills missed closes (e.g., fast closes, manual Exness closes, standby sync, server restart).
 * - Corrects earlier estimated PnL (Position Snapshot / Force Close estimate) once Exness settles the deal.
 * - Keeps Tim OCO & Tim ICT strictly isolated.
 */
export function reconcileSessionFromExnessLogs(params: {
  activeSession: TradingSessionKey;
  sessionStartMs: number;
  recentClosedDeals: ExnessReconcileDealInput[];
  openPositions: ExnessReconcilePositionInput[];
  accountCurrency: string;
  usdIdrRate: number;
  isIctEntity: (item: { id?: string; positionId?: string; orderId?: string; comment?: string }) => boolean;
  nowMs?: number;
}): {
  snapshot: DualSessionTargetSnapshot;
  updatedDealsCount: number;
  newDealsCount: number;
  logs: SessionTargetLogEvent[];
} {
  const nowMs = params.nowMs ?? Date.now();
  const rollover = syncSessionTargetRollover(params.activeSession, nowMs);
  const logs: SessionTargetLogEvent[] = [...rollover.logs];
  const nowIso = new Date(nowMs).toISOString();

  // Group current-session Exness close deals by team -> positionId (deduplicating sub-deals by dealId)
  const teamPosDeals: Record<
    SessionTargetTeamKey,
    Map<string, { pnlIdr: number; seenDealIds: Set<string>; dealCount: number }>
  > = {
    oco: new Map(),
    ict: new Map(),
  };

  const deals = Array.isArray(params.recentClosedDeals) ? params.recentClosedDeals : [];
  for (const deal of deals) {
    if (!deal || typeof deal !== 'object') continue;
    const closedAtMs =
      typeof deal.closedAtMs === 'number' && Number.isFinite(deal.closedAtMs) && deal.closedAtMs > 0
        ? deal.closedAtMs
        : deal.closedAt
          ? Date.parse(String(deal.closedAt)) || 0
          : 0;
    // Only include deals settled inside the current WITA session window
    if (closedAtMs <= 0 || closedAtMs < params.sessionStartMs) {
      continue;
    }

    const dealPnlIdr =
      typeof deal.profitIdr === 'number' && Number.isFinite(deal.profitIdr)
        ? Math.round(deal.profitIdr)
        : convertBrokerAmountToIdr(
            Number(deal.profit ?? 0),
            params.accountCurrency,
            params.usdIdrRate
          );
    const isClose = Boolean(deal.isCloseDeal) || Math.abs(dealPnlIdr) > 0;
    if (!isClose) continue;

    const posKey = String(deal.positionId || deal.id || deal.orderId || deal.dealId || '').trim();
    if (!posKey) continue;
    const subDealKey = String(deal.dealId || `${posKey}:${closedAtMs}:${dealPnlIdr}`).trim();

    const teamKey: SessionTargetTeamKey = params.isIctEntity({
      id: posKey,
      positionId: deal.positionId || posKey,
      orderId: deal.orderId,
      comment: deal.comment,
    })
      ? 'ict'
      : 'oco';

    const existingGroup = teamPosDeals[teamKey].get(posKey);
    if (!existingGroup) {
      teamPosDeals[teamKey].set(posKey, {
        pnlIdr: dealPnlIdr,
        seenDealIds: new Set([subDealKey]),
        dealCount: 1,
      });
    } else if (!existingGroup.seenDealIds.has(subDealKey)) {
      existingGroup.seenDealIds.add(subDealKey);
      existingGroup.pnlIdr = Math.round(existingGroup.pnlIdr + dealPnlIdr);
      existingGroup.dealCount += 1;
    }
  }

  let newDealsCount = 0;
  let updatedDealsCount = 0;
  let stateDirty = false;

  (['oco', 'ict'] as const).forEach((teamKey) => {
    const team = guardState[teamKey];
    const exnessMap = teamPosDeals[teamKey];
    if (exnessMap.size === 0) return;

    // Check if legacy state had recordedClosedIds without per-ID PnL breakdown,
    // and whether Exness log covers ALL of them (so we can safely align to 100% exact Exness total).
    const hasUnmappedLegacyIds = team.recordedClosedIds.some(
      (id) => team.recordedClosedPnlById[id] === undefined
    );
    const allRecordedPresentInExness =
      team.recordedClosedIds.length > 0 &&
      team.recordedClosedIds.every((id) => exnessMap.has(id));

    if (hasUnmappedLegacyIds && allRecordedPresentInExness) {
      let exactSum = 0;
      const nextIds: string[] = [];
      const nextPnlById: Record<string, number> = {};
      for (const [posId, grp] of exnessMap.entries()) {
        if (!team.recordedClosedIds.includes(posId)) {
          newDealsCount += 1;
        }
        nextIds.push(posId);
        nextPnlById[posId] = grp.pnlIdr;
        exactSum += grp.pnlIdr;
      }
      if (
        team.realizedPnlIdr !== Math.round(exactSum) ||
        nextIds.length !== team.recordedClosedIds.length
      ) {
        updatedDealsCount += 1;
      }
      team.recordedClosedIds = nextIds.slice(-120);
      team.recordedClosedPnlById = nextPnlById;
      team.realizedPnlIdr = Math.round(exactSum);
      team.updatedAt = nowIso;
      stateDirty = true;
      return;
    }

    // Incremental + authoritative settlement adjustment per positionId
    for (const [posId, grp] of exnessMap.entries()) {
      if (!team.recordedClosedIds.includes(posId)) {
        team.recordedClosedIds = [...team.recordedClosedIds.slice(-119), posId];
        team.recordedClosedPnlById[posId] = grp.pnlIdr;
        team.realizedPnlIdr = Math.round(team.realizedPnlIdr + grp.pnlIdr);
        team.updatedAt = nowIso;
        newDealsCount += 1;
        stateDirty = true;
      } else {
        const prevVal = team.recordedClosedPnlById[posId];
        if (typeof prevVal === 'number' && Number.isFinite(prevVal) && prevVal !== grp.pnlIdr) {
          const delta = grp.pnlIdr - prevVal;
          team.recordedClosedPnlById[posId] = grp.pnlIdr;
          team.realizedPnlIdr = Math.round(team.realizedPnlIdr + delta);
          team.updatedAt = nowIso;
          updatedDealsCount += 1;
          stateDirty = true;
        }
      }
    }
  });

  if (stateDirty) {
    guardState.updatedAt = nowIso;
    persistGuardState();
  }

  // Update live floating PnL for BOTH Tim OCO & Tim ICT from Exness open positions
  const openList = Array.isArray(params.openPositions) ? params.openPositions : [];
  let ocoFloatingIdr = 0;
  let ictFloatingIdr = 0;
  for (const pos of openList) {
    if (!pos || !pos.id) continue;
    const posPnlIdr = convertBrokerAmountToIdr(
      Number(pos.profit ?? pos.profitUsd ?? 0),
      params.accountCurrency,
      params.usdIdrRate
    );
    if (params.isIctEntity({ id: pos.id, positionId: pos.id, comment: pos.comment })) {
      ictFloatingIdr += posPnlIdr;
    } else {
      ocoFloatingIdr += posPnlIdr;
    }
  }

  const ocoEval = evaluateTeamSessionTarget({
    team: 'oco',
    floatingPnlIdr: ocoFloatingIdr,
    activeSession: params.activeSession,
    nowMs,
  });
  if (ocoEval.lockAlertLog) logs.push(ocoEval.lockAlertLog);

  const ictEval = evaluateTeamSessionTarget({
    team: 'ict',
    floatingPnlIdr: ictFloatingIdr,
    activeSession: params.activeSession,
    nowMs,
  });
  if (ictEval.lockAlertLog) logs.push(ictEval.lockAlertLog);

  return {
    snapshot: getDualSessionTargetSnapshot(params.activeSession, nowMs),
    updatedDealsCount,
    newDealsCount,
    logs,
  };
}

/**
 * Stay Awake Telemetry & Meja 7 Shadow Audit Logger:
 * Runs while Session Lock is active so polling/calculations keep running and prints
 * "ADX X, DMS Y, OCO/ICT Z [TIDAK DIEKSEKUSI KARENA TARGET/LIMIT]" on signal change or every 30s.
 */
export function recordTeamStayAwakeTick(params: {
  team: SessionTargetTeamKey;
  activeSession: TradingSessionKey;
  spotPrice: number;
  adxH4: number;
  adxM15: number;
  adxM1: number;
  dmsBias: string;
  diDiff: number;
  atrM15: number;
  proposedSignal: string;
  nowMs?: number;
}): { emittedLog: SessionTargetLogEvent | null; observationAdded: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const team = guardState[params.team];
  if (!team.locked) {
    return { emittedLog: null, observationAdded: false };
  }

  const adxH4Str = Number.isFinite(params.adxH4) ? params.adxH4.toFixed(1) : '0.0';
  const adxM15Str = Number.isFinite(params.adxM15) ? params.adxM15.toFixed(1) : '0.0';
  const adxM1Str = Number.isFinite(params.adxM1) ? params.adxM1.toFixed(1) : '0.0';
  const diffStr = Number.isFinite(params.diDiff) ? params.diDiff.toFixed(1) : '0.0';
  const atrStr = Number.isFinite(params.atrM15) ? params.atrM15.toFixed(2) : '0.00';

  // Fingerprint detects meaningful signal transitions (bias / proposed signal / ADX band)
  const signalFingerprint = `${params.dmsBias}|${params.proposedSignal}|${Math.round(params.adxM15 / 3)}`;
  const elapsedMs = nowMs - team.lastStayAwakeLogAtMs;
  const shouldEmit =
    team.lastStayAwakeLogAtMs === 0 ||
    signalFingerprint !== team.lastStayAwakeFingerprint ||
    elapsedMs >= STAY_AWAKE_LOG_INTERVAL_MS;

  if (!shouldEmit) {
    return { emittedLog: null, observationAdded: false };
  }

  const nowIso = new Date(nowMs).toISOString();
  const strategyLabel = params.team === 'oco' ? 'OCO' : 'ICT';
  const line =
    params.team === 'oco'
      ? `ADX H4:${adxH4Str}/M15:${adxM15Str}/M1:${adxM1Str}, DMS ${params.dmsBias} (Diff ${diffStr}), ${strategyLabel} ${params.proposedSignal} [TIDAK DIEKSEKUSI KARENA TARGET/LIMIT]`
      : `ADX M15:${adxM15Str} (H4:${adxH4Str}), DMS ${params.dmsBias} (Diff ${diffStr} · ATR $${atrStr}), ${strategyLabel} ${params.proposedSignal} [TIDAK DIEKSEKUSI KARENA TARGET/LIMIT]`;

  team.lastStayAwakeLogAtMs = nowMs;
  team.lastStayAwakeFingerprint = signalFingerprint;
  team.lastStayAwakeLogLine = line;
  team.updatedAt = nowIso;

  // Record hypothetical Meja 7 (AI Auditor) shadow observation
  const observation: SessionTargetShadowObservation = {
    id: `shadow-${params.team}-${nowMs}`,
    timestamp: nowIso,
    team: params.team,
    session: params.activeSession,
    spotPrice: Number((params.spotPrice || 0).toFixed(2)),
    adxH4: Number(adxH4Str),
    adxM15: Number(adxM15Str),
    adxM1: Number(adxM1Str),
    dmsBias: params.dmsBias,
    diDiff: Number(diffStr),
    atrM15: Number(atrStr),
    proposedSignal: params.proposedSignal,
    lockReason: team.lockReason,
    note: `Meja 7 mencatat sinyal hipotetis ${team.teamLabel} saat ${STAY_AWAKE_STATUS_LABEL}: ${params.proposedSignal}`,
  };
  team.shadowObservations = [observation, ...team.shadowObservations].slice(
    0,
    MAX_SHADOW_OBSERVATIONS
  );
  guardState.updatedAt = nowIso;
  persistGuardState();

  const divTag = params.team === 'oco' ? '[STAY AWAKE · OCO]' : '[RING-STAY AWAKE · ICT]';
  return {
    emittedLog: {
      division: divTag,
      message: line,
      type: 'info',
    },
    observationAdded: true,
  };
}

export function updateTeamSessionTargetConfig(params: {
  team: SessionTargetTeamKey;
  maxLossIdr?: number;
  targetProfitIdr?: number;
  activeSession?: TradingSessionKey;
  nowMs?: number;
}): { ok: boolean; error?: string; snapshot: DualSessionTargetSnapshot; log?: SessionTargetLogEvent } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.activeSession) {
    syncSessionTargetRollover(params.activeSession, nowMs);
  }
  const team = guardState[params.team];

  if (params.maxLossIdr !== undefined) {
    const val = Math.round(Number(params.maxLossIdr));
    if (!Number.isFinite(val) || val < 50_000 || val > 50_000_000) {
      return {
        ok: false,
        error: 'Limit Loss harus antara Rp 50.000 hingga Rp 50.000.000.',
        snapshot: getDualSessionTargetSnapshot(undefined, nowMs),
      };
    }
    team.maxLossIdr = val;
  }

  if (params.targetProfitIdr !== undefined) {
    const val = Math.round(Number(params.targetProfitIdr));
    if (!Number.isFinite(val) || val < 50_000 || val > 100_000_000) {
      return {
        ok: false,
        error: 'Target Profit harus antara Rp 50.000 hingga Rp 100.000.000.',
        snapshot: getDualSessionTargetSnapshot(undefined, nowMs),
      };
    }
    team.targetProfitIdr = val;
  }

  const nowIso = new Date(nowMs).toISOString();
  team.updatedAt = nowIso;
  guardState.updatedAt = nowIso;
  persistGuardState();

  const divTag = params.team === 'oco' ? '[SESSION TARGET · OCO]' : '[RING-SESSION TARGET · ICT]';
  return {
    ok: true,
    snapshot: getDualSessionTargetSnapshot(undefined, nowMs),
    log: {
      division: divTag,
      message: `Konfigurasi Target Sesi ${team.teamLabel} diperbarui: Limit Loss -${formatIdrUnsigned(team.maxLossIdr)} | Target Profit +${formatIdrUnsigned(team.targetProfitIdr)}.`,
      type: 'cyber',
    },
  };
}

export function manualUnlockTeamSession(params: {
  team: SessionTargetTeamKey;
  activeSession?: TradingSessionKey;
  nowMs?: number;
}): { ok: boolean; snapshot: DualSessionTargetSnapshot; log: SessionTargetLogEvent } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.activeSession) {
    syncSessionTargetRollover(params.activeSession, nowMs);
  }
  const team = guardState[params.team];
  const currentSessionPnL = Math.round(team.realizedPnlIdr + team.floatingPnlIdr);

  // Set baseline offset to current sessionPnL so unlocking does not immediately re-lock on the next tick,
  // while preserving honest cumulative sessionPnL display on the dashboard!
  team.unlockBaselineIdr = currentSessionPnL;
  team.locked = false;
  team.lockReason = null;
  team.lockedAt = null;
  team.unlockCount += 1;
  team.lastStayAwakeLogAtMs = 0;
  team.lastStayAwakeFingerprint = '';
  const nowIso = new Date(nowMs).toISOString();
  team.updatedAt = nowIso;
  guardState.updatedAt = nowIso;
  persistGuardState();

  const divTag = params.team === 'oco' ? '[SESSION TARGET · OCO]' : '[RING-SESSION TARGET · ICT]';
  return {
    ok: true,
    snapshot: getDualSessionTargetSnapshot(undefined, nowMs),
    log: {
      division: divTag,
      message: `UNLOCK MANUAL ${team.teamLabel} di Sesi ${getSessionDisplayName(team.sessionName)}: Blokir dibuka (PnL Sesi saat ini ${formatIdrSigned(currentSessionPnL)} dijadikan baseline baru · Sisa ruang -${formatIdrUnsigned(team.maxLossIdr)} / +${formatIdrUnsigned(team.targetProfitIdr)}).`,
      type: 'warning',
    },
  };
}

export function restoreDualSessionTargetSnapshot(params: {
  sessionTargets: any;
  activeSession: TradingSessionKey;
  forceOverwrite?: boolean;
  nowMs?: number;
}): { ok: boolean; applied: boolean; snapshot: DualSessionTargetSnapshot; log?: SessionTargetLogEvent } {
  const nowMs = params.nowMs ?? Date.now();
  syncSessionTargetRollover(params.activeSession, nowMs);

  const incoming = params.sessionTargets;
  if (!incoming || typeof incoming !== 'object') {
    return { ok: false, applied: false, snapshot: getDualSessionTargetSnapshot(params.activeSession, nowMs) };
  }

  const currentInstanceKey = buildSessionInstanceKey(params.activeSession, nowMs);
  const incomingInstanceKey =
    typeof incoming.sessionInstanceKey === 'string' ? incoming.sessionInstanceKey.trim() : '';
  const sameSessionInstance = !incomingInstanceKey || incomingInstanceKey === currentInstanceKey;
  const forceOverwrite = Boolean(params.forceOverwrite);

  const applyTeam = (teamKey: SessionTargetTeamKey) => {
    const src = incoming[teamKey];
    if (!src || typeof src !== 'object') return;
    const dst = guardState[teamKey];

    const maxLossVal = Math.round(Number(src.maxLossIdr));
    if (Number.isFinite(maxLossVal) && maxLossVal >= 50_000 && maxLossVal <= 50_000_000) {
      dst.maxLossIdr = maxLossVal;
    }
    const targetProfitVal = Math.round(Number(src.targetProfitIdr));
    if (Number.isFinite(targetProfitVal) && targetProfitVal >= 50_000 && targetProfitVal <= 100_000_000) {
      dst.targetProfitIdr = targetProfitVal;
    }

    // Restore sessionPnL and Lock status if matching current active session or explicitly restoring a JSON backup
    if (sameSessionInstance || forceOverwrite) {
      const serverAlreadyHasActivity =
        dst.realizedPnlIdr !== 0 || dst.locked || dst.recordedClosedIds.length > 0;
      if (forceOverwrite || !serverAlreadyHasActivity) {
        const realized = Math.round(Number(src.realizedPnlIdr));
        if (Number.isFinite(realized)) dst.realizedPnlIdr = realized;
        const floating = Math.round(Number(src.floatingPnlIdr));
        if (Number.isFinite(floating)) dst.floatingPnlIdr = floating;
        const baseline = Math.round(Number(src.unlockBaselineIdr));
        if (Number.isFinite(baseline)) dst.unlockBaselineIdr = baseline;
        dst.locked = Boolean(src.locked);
        dst.lockReason =
          src.lockReason === 'PROFIT_TARGET' || src.lockReason === 'TARGET_PROFIT'
            ? 'PROFIT_TARGET'
            : src.lockReason === 'LOSS_LIMIT' || src.lockReason === 'LIMIT_LOSS'
              ? 'LOSS_LIMIT'
              : null;
        dst.lockedAt = typeof src.lockedAt === 'string' ? src.lockedAt : null;
        const unlockCnt = Math.round(Number(src.unlockCount));
        if (Number.isFinite(unlockCnt) && unlockCnt >= 0) dst.unlockCount = unlockCnt;
      }
    }
    dst.updatedAt = new Date(nowMs).toISOString();
  };

  applyTeam('oco');
  applyTeam('ict');
  guardState.updatedAt = new Date(nowMs).toISOString();
  persistGuardState();

  return {
    ok: true,
    applied: true,
    snapshot: getDualSessionTargetSnapshot(params.activeSession, nowMs),
    log: forceOverwrite
      ? {
          division: '[SESSION TARGET]',
          message: `Status Target Sesi (sessionPnL & Lock) dipulihkan dari Backup Lokal: Tim OCO ${formatIdrSigned(
            guardState.oco.realizedPnlIdr + guardState.oco.floatingPnlIdr
          )} (${guardState.oco.locked ? 'LOCKED' : 'AKTIF'}) | Tim ICT ${formatIdrSigned(
            guardState.ict.realizedPnlIdr + guardState.ict.floatingPnlIdr
          )} (${guardState.ict.locked ? 'LOCKED' : 'AKTIF'}).`,
          type: 'cyber',
        }
      : undefined,
  };
}
