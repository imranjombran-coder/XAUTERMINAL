import type {
  AiAuditorLearningBundle,
  AiAuditorState,
  AllSessionAdxOperators,
  AllSessionBiasMandates,
  AllSessionOrderModes,
  AuditorDirective,
  AuditorLesson,
  CapitalEntry,
  CompoundingPlanConfig,
  DualSessionTargetSnapshot,
  SessionTargetLockReason,
  SessionTargetTeamSnapshot,
  TradeRecord,
  TradingSessionKey,
} from '../types/terminal';
import {
  ExnessConfig,
  STORAGE_KEYS,
  clearStoredExnessConfig,
  getStoredAiAuditorLearningBundle,
  getStoredAiAuditorState,
  getStoredAuditorDirective,
  getStoredAuditorLessons,
  getStoredCapitalEntries,
  getStoredCompoundingPlan,
  getStoredExnessConfig,
  getStoredSessionAdxOperators,
  getStoredSessionBiasMandates,
  getStoredSessionOrderModes,
  getStoredTrades,
  normalizeAiAuditorLearningBundle,
  normalizeAiAuditorState,
  sanitizeAllSessionAdxOperators,
  sanitizeAllSessionBiasMandates,
  sanitizeAllSessionOrderModes,
  sanitizeCompoundingPlan,
  saveStoredAiAuditorLearningBundle,
  saveStoredAiAuditorState,
  saveStoredAuditorDirective,
  saveStoredAuditorLessons,
  saveStoredBaseBalanceIdr,
  saveStoredCapitalEntries,
  saveStoredCompoundingPlan,
  saveStoredExnessConfig,
  saveStoredSessionAdxOperators,
  saveStoredSessionBiasMandates,
  saveStoredSessionOrderModes,
  saveStoredTrades,
} from './storage';

export const LOCAL_DB_KEYS = {
  ...STORAGE_KEYS,
  SESSION_TARGETS: 'xauusd_session_targets_v1',
  LAST_SAVED_AT: 'xauusd_local_db_last_saved_at_v1',
  LEDGER_RESET_CUTOFF: 'xauusd_ledger_reset_cutoff_v1',
} as const;

export const LOCAL_DB_BACKUP_VERSION = '1.0';
export const LOCAL_DB_BACKUP_APP_NAME = 'XAUUSD Institutional Trading Floor';

type SaveListener = (savedAtIso: string) => void;
const saveListeners = new Set<SaveListener>();
let lastSavedAtCache: string | null = null;

function isBrowserStorageAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function safeLocalGetString(key: string, fallback = ''): string {
  if (!isBrowserStorageAvailable()) return fallback;
  try {
    const val = window.localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

export function safeLocalSetString(key: string, value: string, emitSaved = true): boolean {
  if (!isBrowserStorageAvailable()) return false;
  try {
    window.localStorage.setItem(key, value);
    if (emitSaved) {
      touchLocalDbSavedAt();
    }
    return true;
  } catch {
    return false;
  }
}

export function safeLocalRemove(key: string, emitSaved = false): boolean {
  if (!isBrowserStorageAvailable()) return false;
  try {
    window.localStorage.removeItem(key);
    if (emitSaved) {
      touchLocalDbSavedAt();
    }
    return true;
  } catch {
    return false;
  }
}

export function safeLocalGetJson<T>(key: string, fallback: T): T {
  if (!isBrowserStorageAvailable()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== undefined && parsed !== null ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

export function safeLocalSetJson<T>(key: string, value: T, emitSaved = true): boolean {
  if (!isBrowserStorageAvailable()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    if (emitSaved) {
      touchLocalDbSavedAt();
    }
    return true;
  } catch {
    return false;
  }
}

export function getLastLocalSavedAt(): string | null {
  if (lastSavedAtCache) return lastSavedAtCache;
  const stored = safeLocalGetString(LOCAL_DB_KEYS.LAST_SAVED_AT, '');
  if (stored) {
    lastSavedAtCache = stored;
    return stored;
  }
  return null;
}

export function touchLocalDbSavedAt(isoTimestamp?: string): string {
  const ts = isoTimestamp || new Date().toISOString();
  lastSavedAtCache = ts;
  if (isBrowserStorageAvailable()) {
    try {
      window.localStorage.setItem(LOCAL_DB_KEYS.LAST_SAVED_AT, ts);
    } catch {
      // ignore storage quota/privacy mode restrictions
    }
  }
  saveListeners.forEach((listener) => {
    try {
      listener(ts);
    } catch {
      // ignore subscriber errors
    }
  });
  return ts;
}

export function subscribeLocalDbSavedAt(listener: SaveListener): () => void {
  saveListeners.add(listener);
  return () => {
    saveListeners.delete(listener);
  };
}

// --- Session Target Status (sessionPnL & Lock) Persistence ---

export interface PersistedSessionTeamTarget {
  team: 'oco' | 'ict';
  teamLabel: string;
  sessionName: TradingSessionKey;
  sessionInstanceKey: string;
  maxLossIdr: number;
  targetProfitIdr: number;
  realizedPnlIdr: number;
  floatingPnlIdr: number;
  sessionPnlIdr: number;
  unlockBaselineIdr: number;
  locked: boolean;
  lockReason: SessionTargetLockReason;
  lockedAt: string | null;
  unlockCount: number;
  updatedAt: string;
}

export interface PersistedSessionTargetsState {
  activeSession: TradingSessionKey;
  sessionInstanceKey: string;
  oco: PersistedSessionTeamTarget;
  ict: PersistedSessionTeamTarget;
  updatedAt: string;
}

function normalizeSessionKey(raw: unknown): TradingSessionKey {
  const val = String(raw || '').trim();
  if (val === 'Asia' || val === 'London' || val === 'NewYork') return val;
  return 'London';
}

function normalizeLockReason(raw: unknown): SessionTargetLockReason {
  if (raw === 'PROFIT_TARGET' || raw === 'TARGET_PROFIT') return 'PROFIT_TARGET';
  if (raw === 'LOSS_LIMIT' || raw === 'LIMIT_LOSS') return 'LOSS_LIMIT';
  return null;
}

function sanitizeTeamTarget(
  raw: any,
  team: 'oco' | 'ict',
  fallbackSession: TradingSessionKey,
  fallbackInstanceKey: string
): PersistedSessionTeamTarget {
  const safeNum = (v: unknown, fb = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n) : fb;
  };
  const realizedPnlIdr = safeNum(raw?.realizedPnlIdr, 0);
  const floatingPnlIdr = safeNum(raw?.floatingPnlIdr, 0);
  const rawSessionPnl = raw?.sessionPnL !== undefined ? raw.sessionPnL : raw?.sessionPnlIdr;
  const sessionPnlIdr =
    rawSessionPnl !== undefined
      ? safeNum(rawSessionPnl, realizedPnlIdr + floatingPnlIdr)
      : realizedPnlIdr + floatingPnlIdr;
  const maxLossRaw = safeNum(raw?.maxLossIdr, 250_000);
  const targetProfitRaw = safeNum(raw?.targetProfitIdr, 500_000);
  return {
    team,
    teamLabel: team === 'oco' ? 'Tim OCO' : 'Tim ICT',
    sessionName: normalizeSessionKey(raw?.sessionName || fallbackSession),
    sessionInstanceKey:
      typeof raw?.sessionInstanceKey === 'string' && raw.sessionInstanceKey.trim()
        ? raw.sessionInstanceKey.trim()
        : fallbackInstanceKey,
    maxLossIdr: Math.max(50_000, Math.min(50_000_000, maxLossRaw)),
    targetProfitIdr: Math.max(50_000, Math.min(100_000_000, targetProfitRaw)),
    realizedPnlIdr,
    floatingPnlIdr,
    sessionPnlIdr,
    unlockBaselineIdr: safeNum(raw?.unlockBaselineIdr, 0),
    locked: Boolean(raw?.locked),
    lockReason: normalizeLockReason(raw?.lockReason),
    lockedAt: typeof raw?.lockedAt === 'string' && raw.lockedAt.trim() ? raw.lockedAt : null,
    unlockCount: Math.max(0, safeNum(raw?.unlockCount, 0)),
    updatedAt:
      typeof raw?.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt
        : new Date().toISOString(),
  };
}

export function toPersistedSessionTargets(
  snapshot: DualSessionTargetSnapshot | PersistedSessionTargetsState | null | undefined
): PersistedSessionTargetsState | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const activeSession = normalizeSessionKey((snapshot as any).activeSession);
  const instanceKey =
    typeof (snapshot as any).sessionInstanceKey === 'string' && (snapshot as any).sessionInstanceKey.trim()
      ? (snapshot as any).sessionInstanceKey.trim()
      : `${new Date().toISOString().slice(0, 10)}_${activeSession}`;
  const ocoRaw = (snapshot as any).oco as Partial<SessionTargetTeamSnapshot> | undefined;
  const ictRaw = (snapshot as any).ict as Partial<SessionTargetTeamSnapshot> | undefined;
  if (!ocoRaw && !ictRaw) return null;
  return {
    activeSession,
    sessionInstanceKey: instanceKey,
    oco: sanitizeTeamTarget(ocoRaw || {}, 'oco', activeSession, instanceKey),
    ict: sanitizeTeamTarget(ictRaw || {}, 'ict', activeSession, instanceKey),
    updatedAt:
      typeof (snapshot as any).updatedAt === 'string' && (snapshot as any).updatedAt.trim()
        ? (snapshot as any).updatedAt
        : new Date().toISOString(),
  };
}

export function loadStoredSessionTargets(): PersistedSessionTargetsState | null {
  const raw = safeLocalGetJson<any>(LOCAL_DB_KEYS.SESSION_TARGETS, null);
  return toPersistedSessionTargets(raw);
}

export function saveStoredSessionTargets(
  snapshot: DualSessionTargetSnapshot | PersistedSessionTargetsState | null
): PersistedSessionTargetsState | null {
  if (!snapshot) return null;
  const normalized = toPersistedSessionTargets(snapshot);
  if (!normalized) return null;
  safeLocalSetJson(LOCAL_DB_KEYS.SESSION_TARGETS, normalized, true);
  return normalized;
}

export function clearStoredSessionTargets(): void {
  safeLocalRemove(LOCAL_DB_KEYS.SESSION_TARGETS, true);
}

// --- Unified Domain Read / Write Wrappers (always try-catch + emit savedAt) ---

export const localDb = {
  // 1. Jurnal Trade (Meja 6)
  getTrades(): TradeRecord[] {
    try {
      return getStoredTrades();
    } catch {
      return [];
    }
  },
  saveTrades(trades: TradeRecord[]): void {
    try {
      saveStoredTrades(trades);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },

  // 2. Buku Kas & Compounding Plan
  getCapitalEntries(): CapitalEntry[] {
    try {
      return getStoredCapitalEntries();
    } catch {
      return [];
    }
  },
  saveCapitalEntries(entries: CapitalEntry[]): void {
    try {
      saveStoredCapitalEntries(entries);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },
  getCompoundingPlan(): CompoundingPlanConfig {
    try {
      return getStoredCompoundingPlan();
    } catch {
      return sanitizeCompoundingPlan({});
    }
  },
  saveCompoundingPlan(plan: CompoundingPlanConfig): void {
    try {
      saveStoredCompoundingPlan(plan);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },

  // 3. Pengaturan API Exness (Gemini API Key tetap aman di Server Secrets)
  getExnessConfig(): ExnessConfig {
    try {
      return getStoredExnessConfig();
    } catch {
      return {
        apiKey: '',
        secretKey: '',
        accountId: '',
        baseUrl: 'https://api.exness.com',
        baseBalanceIdr: 150000,
      };
    }
  },
  saveExnessConfig(config: ExnessConfig): void {
    try {
      saveStoredExnessConfig(config);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },
  clearExnessConfig(): void {
    try {
      clearStoredExnessConfig();
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },

  // 4. Parameter Meja 7 (ADX, DMS, ATR, Playbook, Order Modes, Operators, Bias Mandates)
  getAuditorState(): AiAuditorState {
    try {
      return getStoredAiAuditorState();
    } catch {
      return normalizeAiAuditorState({});
    }
  },
  saveAuditorState(state: AiAuditorState): void {
    try {
      saveStoredAiAuditorState(state);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },
  getLearningBundle(): AiAuditorLearningBundle {
    try {
      return getStoredAiAuditorLearningBundle();
    } catch {
      return normalizeAiAuditorLearningBundle({});
    }
  },
  saveLearningBundle(bundle: AiAuditorLearningBundle): void {
    try {
      saveStoredAiAuditorLearningBundle(bundle);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },
  getSessionOrderModes(): AllSessionOrderModes {
    try {
      return getStoredSessionOrderModes();
    } catch {
      return sanitizeAllSessionOrderModes({});
    }
  },
  saveSessionOrderModes(modes: AllSessionOrderModes): void {
    try {
      saveStoredSessionOrderModes(modes);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },
  getSessionAdxOperators(): AllSessionAdxOperators {
    try {
      return getStoredSessionAdxOperators();
    } catch {
      return sanitizeAllSessionAdxOperators({});
    }
  },
  saveSessionAdxOperators(ops: AllSessionAdxOperators): void {
    try {
      saveStoredSessionAdxOperators(ops);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },
  getSessionBiasMandates(): AllSessionBiasMandates {
    try {
      return getStoredSessionBiasMandates();
    } catch {
      return sanitizeAllSessionBiasMandates({});
    }
  },
  saveSessionBiasMandates(mandates: AllSessionBiasMandates): void {
    try {
      saveStoredSessionBiasMandates(mandates);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },
  getAuditorLessons(): AuditorLesson[] {
    try {
      return getStoredAuditorLessons();
    } catch {
      return [];
    }
  },
  saveAuditorLessons(lessons: AuditorLesson[]): void {
    try {
      saveStoredAuditorLessons(lessons);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },
  getAuditorDirective(): AuditorDirective | null {
    try {
      return getStoredAuditorDirective();
    } catch {
      return null;
    }
  },
  saveAuditorDirective(directive: AuditorDirective | null): void {
    try {
      saveStoredAuditorDirective(directive);
      touchLocalDbSavedAt();
    } catch {
      // ignore storage failure
    }
  },

  // 5. Status Target Sesi (sessionPnL & status Lock)
  getSessionTargets(): PersistedSessionTargetsState | null {
    return loadStoredSessionTargets();
  },
  saveSessionTargets(
    snapshot: DualSessionTargetSnapshot | PersistedSessionTargetsState | null
  ): PersistedSessionTargetsState | null {
    return saveStoredSessionTargets(snapshot);
  },
  clearSessionTargets(): void {
    clearStoredSessionTargets();
  },
};

// --- Full JSON Backup & Restore ---

export interface LocalDbBackupData {
  trades: TradeRecord[];
  capitalEntries: CapitalEntry[];
  compoundingPlan: CompoundingPlanConfig;
  exnessConfig: ExnessConfig;
  auditorState: AiAuditorState;
  learningBundle: AiAuditorLearningBundle;
  sessionOrderModes: AllSessionOrderModes;
  sessionAdxOperators: AllSessionAdxOperators;
  sessionBiasMandates: AllSessionBiasMandates;
  auditorLessons: AuditorLesson[];
  auditorDirective: AuditorDirective | null;
  sessionTargets: PersistedSessionTargetsState | null;
}

export interface LocalDbBackupPayload {
  version: string;
  appName: string;
  storageEngine: 'localStorage';
  exportedAt: string;
  geminiKeyPolicy: 'server-secrets-only';
  data: LocalDbBackupData;
}

export interface LocalDbBackupSummary {
  exportedAt: string;
  version: string;
  tradesCount: number;
  closedTradesCount: number;
  capitalEntriesCount: number;
  exnessAccountId: string;
  hasExnessApiKey: boolean;
  aiModel: string;
  teamLessonsCount: number;
  ocoSessionPnlIdr: number;
  ocoLocked: boolean;
  ictSessionPnlIdr: number;
  ictLocked: boolean;
}

export interface LocalDbStorageOverview {
  tradesCount: number;
  capitalEntriesCount: number;
  exnessAccountId: string;
  hasExnessApiKey: boolean;
  aiModel: string;
  teamLessonsCount: number;
  ocoSessionPnlIdr: number;
  ocoLocked: boolean;
  ictSessionPnlIdr: number;
  ictLocked: boolean;
  lastSavedAt: string | null;
}

export function getLocalDbStorageOverview(): LocalDbStorageOverview {
  const trades = localDb.getTrades();
  const capitalEntries = localDb.getCapitalEntries();
  const exnessConfig = localDb.getExnessConfig();
  const auditorState = localDb.getAuditorState();
  const learningBundle = localDb.getLearningBundle();
  const sessionTargets = localDb.getSessionTargets();
  return {
    tradesCount: trades.length,
    capitalEntriesCount: capitalEntries.length,
    exnessAccountId: exnessConfig.accountId || '',
    hasExnessApiKey: Boolean(exnessConfig.apiKey),
    aiModel: auditorState.aiModel,
    teamLessonsCount: learningBundle.teamLessons.length,
    ocoSessionPnlIdr: sessionTargets?.oco.sessionPnlIdr ?? 0,
    ocoLocked: Boolean(sessionTargets?.oco.locked),
    ictSessionPnlIdr: sessionTargets?.ict.sessionPnlIdr ?? 0,
    ictLocked: Boolean(sessionTargets?.ict.locked),
    lastSavedAt: getLastLocalSavedAt(),
  };
}

export function buildLocalDbBackupPayload(
  liveSessionTargets?: DualSessionTargetSnapshot | null
): LocalDbBackupPayload {
  const resolvedSessionTargets =
    toPersistedSessionTargets(liveSessionTargets) ?? localDb.getSessionTargets();

  return {
    version: LOCAL_DB_BACKUP_VERSION,
    appName: LOCAL_DB_BACKUP_APP_NAME,
    storageEngine: 'localStorage',
    exportedAt: new Date().toISOString(),
    geminiKeyPolicy: 'server-secrets-only',
    data: {
      trades: localDb.getTrades(),
      capitalEntries: localDb.getCapitalEntries(),
      compoundingPlan: localDb.getCompoundingPlan(),
      exnessConfig: localDb.getExnessConfig(),
      auditorState: localDb.getAuditorState(),
      learningBundle: localDb.getLearningBundle(),
      sessionOrderModes: localDb.getSessionOrderModes(),
      sessionAdxOperators: localDb.getSessionAdxOperators(),
      sessionBiasMandates: localDb.getSessionBiasMandates(),
      auditorLessons: localDb.getAuditorLessons(),
      auditorDirective: localDb.getAuditorDirective(),
      sessionTargets: resolvedSessionTargets,
    },
  };
}

export function downloadLocalDbBackupJson(
  liveSessionTargets?: DualSessionTargetSnapshot | null
): { ok: boolean; filename: string; payload: LocalDbBackupPayload; error?: string } {
  const payload = buildLocalDbBackupPayload(liveSessionTargets);
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}`;
  const filename = `xauusd-floor-backup-${stamp}.json`;

  try {
    const jsonText = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true, filename, payload };
  } catch (err: any) {
    return {
      ok: false,
      filename,
      payload,
      error: err?.message || 'Gagal membuat file unduhan backup JSON.',
    };
  }
}

function sanitizeImportedTrade(raw: any, index: number): TradeRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || `IMP-${Date.now()}-${index}`).trim();
  const statusRaw = String(raw.status || 'OPEN').toUpperCase();
  const validStatuses = new Set(['PENDING', 'PENDING ORDER', 'ACTIVE', 'OPEN', 'WIN', 'LOSS', 'BE']);
  const status = (validStatuses.has(statusRaw) ? statusRaw : 'OPEN') as TradeRecord['status'];
  const safeNum = (v: unknown, fb = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fb;
  };
  return {
    id,
    date: String(raw.date || new Date().toISOString().replace('T', ' ').slice(0, 16)),
    direction: raw.direction === 'SELL' ? 'SELL' : 'BUY',
    entry: safeNum(raw.entry, 0),
    sl: safeNum(raw.sl, 0),
    tp: safeNum(raw.tp, 0),
    closePrice: safeNum(raw.closePrice, 0) > 0 ? safeNum(raw.closePrice, 0) : undefined,
    slDistanceUsd: safeNum(raw.slDistanceUsd, 0),
    tpDistanceUsd: safeNum(raw.tpDistanceUsd, 0),
    rrRatio: safeNum(raw.rrRatio, 0),
    lotSize: Math.max(0.01, safeNum(raw.lotSize, 0.01)),
    status,
    pnlUsd: safeNum(raw.pnlUsd, 0),
    pnlIdr: Math.round(safeNum(raw.pnlIdr, 0)),
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    divisionRef: typeof raw.divisionRef === 'string' ? raw.divisionRef : undefined,
    orderType: typeof raw.orderType === 'string' ? raw.orderType : undefined,
    positionId: typeof raw.positionId === 'string' ? raw.positionId : undefined,
    externalOrderId: typeof raw.externalOrderId === 'string' ? raw.externalOrderId : undefined,
    triggeredAt: typeof raw.triggeredAt === 'string' ? raw.triggeredAt : undefined,
  };
}

function sanitizeImportedCapitalEntry(raw: any, index: number): CapitalEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || `CAP-IMP-${Date.now()}-${index}`).trim();
  const typeRaw = String(raw.type || 'DEPOSIT').toUpperCase();
  const type = (
    typeRaw === 'DEPOSIT' || typeRaw === 'WITHDRAW' || typeRaw === 'BASE_BALANCE'
      ? typeRaw
      : 'DEPOSIT'
  ) as CapitalEntry['type'];
  const amt = Math.round(Number(raw.amountIdr));
  if (!Number.isFinite(amt) || amt <= 0) return null;
  return {
    id,
    date: String(raw.date || new Date().toISOString().replace('T', ' ').slice(0, 16)),
    type,
    amountIdr: amt,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
  };
}

export function parseLocalDbBackupJson(rawText: string):
  | { ok: true; payload: LocalDbBackupPayload; summary: LocalDbBackupSummary }
  | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Isi file bukan objek JSON yang valid.' };
    }
    const dataNode =
      parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;

    const hasKnownSection =
      Array.isArray(dataNode.trades) ||
      Array.isArray(dataNode.capitalEntries) ||
      (dataNode.exnessConfig && typeof dataNode.exnessConfig === 'object') ||
      (dataNode.auditorState && typeof dataNode.auditorState === 'object') ||
      (dataNode.learningBundle && typeof dataNode.learningBundle === 'object') ||
      (dataNode.sessionTargets && typeof dataNode.sessionTargets === 'object');

    if (!hasKnownSection) {
      return {
        ok: false,
        error:
          'Struktur file backup tidak dikenali. Pastikan file berasal dari tombol "Download Backup (JSON)" aplikasi ini.',
      };
    }

    const trades: TradeRecord[] = Array.isArray(dataNode.trades)
      ? dataNode.trades
          .map((item: any, i: number) => sanitizeImportedTrade(item, i))
          .filter((item: TradeRecord | null): item is TradeRecord => item !== null)
      : [];

    const capitalEntries: CapitalEntry[] = Array.isArray(dataNode.capitalEntries)
      ? dataNode.capitalEntries
          .map((item: any, i: number) => sanitizeImportedCapitalEntry(item, i))
          .filter((item: CapitalEntry | null): item is CapitalEntry => item !== null)
      : [];

    const rawExness =
      dataNode.exnessConfig && typeof dataNode.exnessConfig === 'object'
        ? dataNode.exnessConfig
        : {};
    const parsedBaseBal = Number(rawExness.baseBalanceIdr);
    const exnessConfig: ExnessConfig = {
      apiKey: typeof rawExness.apiKey === 'string' ? rawExness.apiKey.trim() : '',
      secretKey: typeof rawExness.secretKey === 'string' ? rawExness.secretKey.trim() : '',
      accountId: typeof rawExness.accountId === 'string' ? rawExness.accountId.trim() : '',
      baseUrl:
        typeof rawExness.baseUrl === 'string' && rawExness.baseUrl.trim()
          ? rawExness.baseUrl.trim().replace(/\/+$/, '')
          : 'https://api.exness.com',
      baseBalanceIdr:
        Number.isFinite(parsedBaseBal) && parsedBaseBal > 0 ? Math.round(parsedBaseBal) : 150000,
    };

    const auditorState = normalizeAiAuditorState(dataNode.auditorState || {});
    const learningBundle = normalizeAiAuditorLearningBundle(dataNode.learningBundle || {});
    const compoundingPlan = sanitizeCompoundingPlan(dataNode.compoundingPlan || {});
    const sessionOrderModes = sanitizeAllSessionOrderModes(
      dataNode.sessionOrderModes || auditorState.sessionOrderModes || {}
    );
    const sessionAdxOperators = sanitizeAllSessionAdxOperators(
      dataNode.sessionAdxOperators || auditorState.sessionAdxOperators || {}
    );
    const sessionBiasMandates = sanitizeAllSessionBiasMandates(
      dataNode.sessionBiasMandates || auditorState.sessionBiasMandates || {}
    );
    const auditorLessons: AuditorLesson[] = Array.isArray(dataNode.auditorLessons)
      ? dataNode.auditorLessons.filter((l: any) => l && typeof l === 'object' && l.id)
      : Array.isArray(auditorState.auditorLessons)
        ? auditorState.auditorLessons
        : [];
    const auditorDirective: AuditorDirective | null =
      dataNode.auditorDirective && typeof dataNode.auditorDirective === 'object'
        ? (dataNode.auditorDirective as AuditorDirective)
        : null;
    const sessionTargets = toPersistedSessionTargets(dataNode.sessionTargets);

    const payload: LocalDbBackupPayload = {
      version: typeof parsed.version === 'string' ? parsed.version : LOCAL_DB_BACKUP_VERSION,
      appName: typeof parsed.appName === 'string' ? parsed.appName : LOCAL_DB_BACKUP_APP_NAME,
      storageEngine: 'localStorage',
      exportedAt:
        typeof parsed.exportedAt === 'string' && parsed.exportedAt.trim()
          ? parsed.exportedAt
          : new Date().toISOString(),
      geminiKeyPolicy: 'server-secrets-only',
      data: {
        trades,
        capitalEntries,
        compoundingPlan,
        exnessConfig,
        auditorState,
        learningBundle,
        sessionOrderModes,
        sessionAdxOperators,
        sessionBiasMandates,
        auditorLessons,
        auditorDirective,
        sessionTargets,
      },
    };

    const closedTradesCount = trades.filter(
      (t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE'
    ).length;

    const summary: LocalDbBackupSummary = {
      exportedAt: payload.exportedAt,
      version: payload.version,
      tradesCount: trades.length,
      closedTradesCount,
      capitalEntriesCount: capitalEntries.length,
      exnessAccountId: exnessConfig.accountId,
      hasExnessApiKey: Boolean(exnessConfig.apiKey),
      aiModel: auditorState.aiModel,
      teamLessonsCount: learningBundle.teamLessons.length,
      ocoSessionPnlIdr: sessionTargets?.oco.sessionPnlIdr ?? 0,
      ocoLocked: Boolean(sessionTargets?.oco.locked),
      ictSessionPnlIdr: sessionTargets?.ict.sessionPnlIdr ?? 0,
      ictLocked: Boolean(sessionTargets?.ict.locked),
    };

    return { ok: true, payload, summary };
  } catch (err: any) {
    return {
      ok: false,
      error: `File JSON rusak atau gagal dibaca: ${err?.message || 'Format tidak valid.'}`,
    };
  }
}

export function applyLocalDbBackupPayload(payload: LocalDbBackupPayload): {
  ok: boolean;
  data: LocalDbBackupData;
  error?: string;
} {
  const { data } = payload;
  try {
    // Ensure ledger auto-reset flag is marked done so restored trades are never wiped on reload
    safeLocalSetString('xauusd_auto_ledger_reset_local_v2', 'done', false);
    safeLocalSetString(LOCAL_DB_KEYS.LEDGER_RESET_CUTOFF, '0', false);

    saveStoredTrades(data.trades);
    saveStoredCapitalEntries(data.capitalEntries);
    saveStoredCompoundingPlan(data.compoundingPlan);
    saveStoredExnessConfig(data.exnessConfig);
    if (data.exnessConfig.baseBalanceIdr > 0) {
      saveStoredBaseBalanceIdr(data.exnessConfig.baseBalanceIdr);
    }
    saveStoredAiAuditorState(data.auditorState);
    saveStoredAiAuditorLearningBundle(data.learningBundle);
    saveStoredSessionOrderModes(data.sessionOrderModes);
    saveStoredSessionAdxOperators(data.sessionAdxOperators);
    saveStoredSessionBiasMandates(data.sessionBiasMandates);
    saveStoredAuditorLessons(data.auditorLessons);
    saveStoredAuditorDirective(data.auditorDirective);

    if (data.sessionTargets) {
      safeLocalSetJson(LOCAL_DB_KEYS.SESSION_TARGETS, data.sessionTargets, false);
    } else {
      safeLocalRemove(LOCAL_DB_KEYS.SESSION_TARGETS, false);
    }

    touchLocalDbSavedAt();
    return { ok: true, data };
  } catch (err: any) {
    return {
      ok: false,
      data,
      error: err?.message || 'Gagal menulis data backup ke LocalStorage browser.',
    };
  }
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadTradesJournalCsv(
  trades: TradeRecord[],
  resolveRowMeta?: (trade: TradeRecord) => { moveUsd: string; correlationLabel: string }
): { ok: boolean; filename: string; error?: string } {
  const filename = `xauusd_jurnal_trade_${new Date().toISOString().slice(0, 10)}.csv`;
  try {
    const headers = [
      'ID',
      'Date',
      'Direction',
      'Entry USD',
      'SL USD',
      'Close/TP USD',
      'Lot',
      'Status',
      'PnL USD',
      'PnL IDR',
      'Move USD',
      'Volatility Correlation',
      'Notes',
    ];
    const rows = trades.map((t) => {
      const meta = resolveRowMeta
        ? resolveRowMeta(t)
        : {
            moveUsd:
              t.closePrice && t.entry ? Math.abs(t.closePrice - t.entry).toFixed(2) : '0.00',
            correlationLabel: 'Baseline',
          };
      return [
        escapeCsvCell(t.id),
        escapeCsvCell(t.date),
        escapeCsvCell(t.direction),
        escapeCsvCell(t.entry),
        escapeCsvCell(t.sl),
        escapeCsvCell(t.closePrice ?? t.tp),
        escapeCsvCell(t.lotSize),
        escapeCsvCell(t.status),
        escapeCsvCell(t.pnlUsd),
        escapeCsvCell(t.pnlIdr),
        escapeCsvCell(meta.moveUsd),
        escapeCsvCell(meta.correlationLabel),
        escapeCsvCell(t.notes || ''),
      ].join(',');
    });

    // Prefix UTF-8 BOM so Microsoft Excel opens Indonesian characters & columns cleanly
    const csvText = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true, filename };
  } catch (err: any) {
    return {
      ok: false,
      filename,
      error: err?.message || 'Gagal mengekspor Jurnal CSV.',
    };
  }
}
