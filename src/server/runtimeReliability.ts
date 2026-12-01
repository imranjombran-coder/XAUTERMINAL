import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type {
  AiAuditorDualTeamApprovalSnapshot,
  AuditorModelId,
  FlipVetoEvent,
} from '../types/terminal.ts';

export type AiBrainHealthStatus = 'ONLINE' | 'DEGRADED' | 'OFFLINE_CIRCUIT_OPEN';
export type CircuitBreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface Meja5GuardReportRecord {
  sig: string;
  reportId: string;
  reportedToAiAt: string;
}

export interface BrokerReconciliationRecord {
  accountId: string;
  reconciledAt: string;
  brokerOpenCount: number;
  localTrackedBeforeCount: number;
  adoptedOpenPositions: string[];
  prunedStalePositions: string[];
  brokerPendingCount: number;
}

export interface BrokerTickHealthRecord {
  lastTickAtMs: number;
  lastTickAccountId: string;
  lastSuccessfulBrokerSyncAtMs: number;
  lastBrokerError: string;
  lastBrokerErrorAtMs: number;
  totalTicksProcessed: number;
  lastReconciliation: BrokerReconciliationRecord | null;
}

export interface PersistedAccountRecoverySnapshot {
  accountId: string;
  openPositionIds: string[];
  pendingOrderIds: string[];
  lastOcoPlacedAt: number;
  consecutiveWins: number;
  consecutiveLosses: number;
  savedAt: string;
}

/**
 * Atomic JSON write using temporary file + rename so crashes or SIGTERM mid-write
 * never corrupt persisted trading state on disk.
 */
export function writeJsonAtomicSync(filePath: string, payload: unknown): boolean {
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  try {
    const serialized = JSON.stringify(payload, null, 2);
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failure
    }
    try {
      fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Strict TypeScript Generic Map wrapper enforcing compile-time key/value safety
 * for all server runtime state containers.
 */
export class TypedStateMap<K extends string, V> {
  private readonly store = new Map<K, V>();

  get(key: K): V | undefined {
    return this.store.get(key);
  }

  getOrDefault(key: K, fallback: V): V {
    const existing = this.store.get(key);
    return existing !== undefined ? existing : fallback;
  }

  set(key: K, value: V): void {
    this.store.set(key, value);
  }

  update(key: K, updater: (prev: V | undefined) => V): V {
    const next = updater(this.store.get(key));
    this.store.set(key, next);
    return next;
  }

  has(key: K): boolean {
    return this.store.has(key);
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }

  entries(): Array<[K, V]> {
    return Array.from(this.store.entries());
  }

  values(): V[] {
    return Array.from(this.store.values());
  }

  toRecord(): Record<K, V> {
    const out = {} as Record<K, V>;
    for (const [k, v] of this.store.entries()) {
      out[k] = v;
    }
    return out;
  }

  loadFromRecord(record: Record<string, V> | null | undefined): void {
    this.store.clear();
    if (!record || typeof record !== 'object') return;
    for (const [k, v] of Object.entries(record)) {
      if (k && v !== undefined) {
        this.store.set(k as K, v);
      }
    }
  }
}

/**
 * Centralized, strictly typed runtime state manager replacing loose global mutable
 * variables across Meja 5 reporting, Flip Veto history, Meja 7 sync logs, pending configs,
 * and broker/reconciliation telemetry.
 */
export class ServerRuntimeStateStore<TPendingConfig extends object> {
  private readonly stateFilePath: string;
  private readonly meja5Reports = new TypedStateMap<'global', Meja5GuardReportRecord>();
  private forceNextMeja5ReportFlag = false;

  private readonly maxRecentFlipVetoes = 12;
  private lastGlobalFlipVetoEvent: FlipVetoEvent | null = null;
  private recentFlipVetoesHistory: FlipVetoEvent[] = [];
  private lastGlobalFlipVetoSig = '';
  private lastGlobalFlipVetoAt = 0;

  private latestDualTeamEntryApproval: AiAuditorDualTeamApprovalSnapshot | null = null;
  private latestSyncedAuditorModel: AuditorModelId = 'gemini-4-hydrogen';
  private lastLoggedActiveBiasSig = '';
  private lastLoggedDualApprovalSig = '';
  private lastLoggedCrossTeamNettingSig = '';

  private readonly pendingConfigsByAccount = new TypedStateMap<string, TPendingConfig>();
  private readonly accountRecoverySnapshots = new TypedStateMap<string, PersistedAccountRecoverySnapshot>();

  private brokerHealth: BrokerTickHealthRecord = {
    lastTickAtMs: 0,
    lastTickAccountId: '',
    lastSuccessfulBrokerSyncAtMs: 0,
    lastBrokerError: '',
    lastBrokerErrorAtMs: 0,
    totalTicksProcessed: 0,
    lastReconciliation: null,
  };

  constructor(stateFilePath = path.resolve(process.cwd(), '.runtime-reliability-state.json')) {
    this.stateFilePath = stateFilePath;
    this.meja5Reports.set('global', {
      sig: '',
      reportId: 'M5-ATR-INIT',
      reportedToAiAt: new Date().toISOString(),
    });
    this.loadCheckpointSync();
  }

  // --- Meja 5 Risk Analyst Reporting State (Atomic) ---
  markForceNextMeja5Report(): void {
    this.forceNextMeja5ReportFlag = true;
  }

  evaluateAndCommitMeja5Report(params: {
    reportSig: string;
    forceReport?: boolean;
    nowMs?: number;
  }): { record: Meja5GuardReportRecord; isNewReport: boolean } {
    const current = this.meja5Reports.getOrDefault('global', {
      sig: '',
      reportId: 'M5-ATR-INIT',
      reportedToAiAt: new Date().toISOString(),
    });
    const shouldEmit =
      Boolean(params.forceReport) ||
      this.forceNextMeja5ReportFlag ||
      params.reportSig !== current.sig;
    if (!shouldEmit) {
      return { record: current, isNewReport: false };
    }
    this.forceNextMeja5ReportFlag = false;
    const nowMs = params.nowMs ?? Date.now();
    const nextRecord: Meja5GuardReportRecord = {
      sig: params.reportSig,
      reportId: `M5-ATR-${nowMs}`,
      reportedToAiAt: new Date(nowMs).toISOString(),
    };
    this.meja5Reports.set('global', nextRecord);
    return { record: nextRecord, isNewReport: true };
  }

  // --- Meja 7 Flip Veto State ---
  getLastFlipVetoEvent(): FlipVetoEvent | null {
    return this.lastGlobalFlipVetoEvent;
  }

  getRecentFlipVetoes(): FlipVetoEvent[] {
    return this.recentFlipVetoesHistory.slice();
  }

  checkFlipVetoDuplicate(sig: string, nowMs: number, dedupeWindowMs = 18_000): FlipVetoEvent | null {
    if (
      this.lastGlobalFlipVetoEvent &&
      this.lastGlobalFlipVetoSig === sig &&
      nowMs - this.lastGlobalFlipVetoAt < dedupeWindowMs
    ) {
      return this.lastGlobalFlipVetoEvent;
    }
    return null;
  }

  commitFlipVetoEvent(event: FlipVetoEvent, sig: string, nowMs: number): void {
    this.lastGlobalFlipVetoEvent = event;
    this.lastGlobalFlipVetoSig = sig;
    this.lastGlobalFlipVetoAt = nowMs;
    this.recentFlipVetoesHistory = [event, ...this.recentFlipVetoesHistory].slice(
      0,
      this.maxRecentFlipVetoes
    );
  }

  clearFlipVetoes(): void {
    this.recentFlipVetoesHistory = [];
    this.lastGlobalFlipVetoEvent = null;
    this.lastGlobalFlipVetoSig = '';
    this.lastGlobalFlipVetoAt = 0;
  }

  // --- Meja 7 Dual-Team Approval & Log Dedupe State ---
  getLatestDualTeamApproval(): AiAuditorDualTeamApprovalSnapshot | null {
    return this.latestDualTeamEntryApproval;
  }

  setLatestDualTeamApproval(snapshot: AiAuditorDualTeamApprovalSnapshot): void {
    this.latestDualTeamEntryApproval = snapshot;
  }

  getLatestSyncedAuditorModel(): AuditorModelId {
    return this.latestSyncedAuditorModel;
  }

  setLatestSyncedAuditorModel(model: AuditorModelId): void {
    this.latestSyncedAuditorModel = model;
  }

  consumeBiasLogSignature(sig: string): boolean {
    if (sig === this.lastLoggedActiveBiasSig) return false;
    this.lastLoggedActiveBiasSig = sig;
    return true;
  }

  consumeDualApprovalLogSignature(sig: string): boolean {
    if (sig === this.lastLoggedDualApprovalSig) return false;
    this.lastLoggedDualApprovalSig = sig;
    return true;
  }

  consumeCrossTeamNettingLogSignature(sig: string): boolean {
    if (sig === this.lastLoggedCrossTeamNettingSig) return false;
    this.lastLoggedCrossTeamNettingSig = sig;
    return true;
  }

  // --- Account Pending Configs (TypedStateMap) ---
  getPendingConfig(accountId: string): TPendingConfig | null {
    const key = String(accountId || '').trim();
    if (!key) return null;
    return this.pendingConfigsByAccount.get(key) ?? null;
  }

  setPendingConfig(accountId: string, cfg: TPendingConfig | null): boolean {
    const key = String(accountId || '').trim();
    if (!key) return false;
    if (cfg) {
      this.pendingConfigsByAccount.set(key, cfg);
      return true;
    }
    return this.pendingConfigsByAccount.delete(key);
  }

  getAllPendingConfigsRecord(): Record<string, TPendingConfig> {
    return this.pendingConfigsByAccount.toRecord();
  }

  replaceAllPendingConfigs(record: Record<string, TPendingConfig>): void {
    this.pendingConfigsByAccount.loadFromRecord(record);
  }

  // --- Account Recovery & Broker Reconciliation Telemetry ---
  updateAccountRecoverySnapshot(snapshot: PersistedAccountRecoverySnapshot): void {
    const key = String(snapshot.accountId || '').trim();
    if (!key) return;
    this.accountRecoverySnapshots.set(key, snapshot);
  }

  getAccountRecoverySnapshot(accountId: string): PersistedAccountRecoverySnapshot | null {
    const key = String(accountId || '').trim();
    if (!key) return null;
    return this.accountRecoverySnapshots.get(key) ?? null;
  }

  recordTickSuccess(accountId: string, nowMs: number = Date.now()): void {
    this.brokerHealth.lastTickAtMs = nowMs;
    this.brokerHealth.lastTickAccountId = accountId;
    this.brokerHealth.lastSuccessfulBrokerSyncAtMs = nowMs;
    this.brokerHealth.totalTicksProcessed += 1;
  }

  recordBrokerError(message: string, nowMs: number = Date.now()): void {
    this.brokerHealth.lastBrokerError = String(message || 'Broker error').slice(0, 260);
    this.brokerHealth.lastBrokerErrorAtMs = nowMs;
  }

  recordReconciliation(rec: BrokerReconciliationRecord): void {
    this.brokerHealth.lastReconciliation = rec;
  }

  getBrokerHealthSnapshot(nowMs: number = Date.now()): BrokerTickHealthRecord & {
    lastTickAgeSec: number | null;
    lastBrokerSyncAgeSec: number | null;
  } {
    return {
      ...this.brokerHealth,
      lastTickAgeSec:
        this.brokerHealth.lastTickAtMs > 0
          ? Math.max(0, Math.round((nowMs - this.brokerHealth.lastTickAtMs) / 1000))
          : null,
      lastBrokerSyncAgeSec:
        this.brokerHealth.lastSuccessfulBrokerSyncAtMs > 0
          ? Math.max(0, Math.round((nowMs - this.brokerHealth.lastSuccessfulBrokerSyncAtMs) / 1000))
          : null,
    };
  }

  // --- Atomic Checkpoint Persistence for Graceful Shutdown & Crash Recovery ---
  saveCheckpointSync(): boolean {
    const payload = {
      version: 1,
      savedAt: new Date().toISOString(),
      latestSyncedAuditorModel: this.latestSyncedAuditorModel,
      accountRecoverySnapshots: this.accountRecoverySnapshots.toRecord(),
      lastReconciliation: this.brokerHealth.lastReconciliation,
      totalTicksProcessed: this.brokerHealth.totalTicksProcessed,
    };
    return writeJsonAtomicSync(this.stateFilePath, payload);
  }

  private loadCheckpointSync(): void {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (
        parsed?.latestSyncedAuditorModel === 'gemini-4-hydrogen' ||
        parsed?.latestSyncedAuditorModel === 'gemini-3.1-flash-lite'
      ) {
        this.latestSyncedAuditorModel = parsed.latestSyncedAuditorModel;
      }
      if (parsed?.accountRecoverySnapshots && typeof parsed.accountRecoverySnapshots === 'object') {
        this.accountRecoverySnapshots.loadFromRecord(parsed.accountRecoverySnapshots);
      }
      if (parsed?.lastReconciliation && typeof parsed.lastReconciliation === 'object') {
        this.brokerHealth.lastReconciliation = parsed.lastReconciliation;
      }
    } catch {
      // Non-fatal: start cleanly if checkpoint file does not exist or is malformed
    }
  }
}

/**
 * Non-Blocking Producer-Consumer Coalescing Queue per Account for high-frequency
 * tick endpoints (/api/exness/engine-tick).
 *
 * - Producer: If Consumer is idle, launches immediately. If Consumer is busy,
 *   replaces the single-slot latest buffer (superseding stale unstarted ticks so
 *   request backlog never piles up) and shares the fresh Consumer execution result
 *   with waiting callers.
 * - Consumer: Drains sequentially one tick at a time per account without blocking
 *   the HTTP event loop.
 */
interface BufferedTickEntry<T> {
  task: () => Promise<T>;
  enqueuedAtMs: number;
  waiters: Array<{ resolve: (value: T) => void; reject: (err: unknown) => void }>;
}

export interface TickQueueMetrics {
  activeConsumers: number;
  bufferedAccounts: number;
  totalProcessed: number;
  totalCoalescedSupersedes: number;
  lastProcessDurationMs: number;
}

export class TickCoalescingQueue {
  private readonly activeConsumers = new Set<string>();
  private readonly latestBuffer = new Map<string, BufferedTickEntry<unknown>>();
  private totalProcessed = 0;
  private totalCoalescedSupersedes = 0;
  private lastProcessDurationMs = 0;

  enqueue<T>(accountId: string, task: () => Promise<T>): Promise<T> {
    const key = String(accountId || 'default').trim() || 'default';
    return new Promise<T>((resolve, reject) => {
      if (!this.activeConsumers.has(key)) {
        this.activeConsumers.add(key);
        void this.runConsumer(key, {
          task: task as () => Promise<unknown>,
          enqueuedAtMs: Date.now(),
          waiters: [{ resolve: resolve as (v: unknown) => void, reject }],
        });
        return;
      }

      const existing = this.latestBuffer.get(key);
      if (existing) {
        // Supersede stale unstarted tick with latest payload while keeping caller promise attached
        this.totalCoalescedSupersedes += 1;
        existing.task = task as () => Promise<unknown>;
        existing.enqueuedAtMs = Date.now();
        existing.waiters.push({ resolve: resolve as (v: unknown) => void, reject });
      } else {
        this.latestBuffer.set(key, {
          task: task as () => Promise<unknown>,
          enqueuedAtMs: Date.now(),
          waiters: [{ resolve: resolve as (v: unknown) => void, reject }],
        });
      }
    });
  }

  private async runConsumer(key: string, initialEntry: BufferedTickEntry<unknown>): Promise<void> {
    let current: BufferedTickEntry<unknown> | undefined = initialEntry;
    try {
      while (current) {
        const startedAt = Date.now();
        try {
          const result = await current.task();
          this.totalProcessed += 1;
          this.lastProcessDurationMs = Date.now() - startedAt;
          for (const w of current.waiters) {
            w.resolve(result);
          }
        } catch (err) {
          this.lastProcessDurationMs = Date.now() - startedAt;
          for (const w of current.waiters) {
            w.reject(err);
          }
        }

        // Drain next latest buffered tick if Producer pushed one while Consumer was busy
        const nextBuffered = this.latestBuffer.get(key);
        if (nextBuffered) {
          this.latestBuffer.delete(key);
          current = nextBuffered;
        } else {
          current = undefined;
        }
      }
    } finally {
      this.activeConsumers.delete(key);
      // Race safety: if a new item arrived right before delete, restart consumer
      const trailing = this.latestBuffer.get(key);
      if (trailing && !this.activeConsumers.has(key)) {
        this.latestBuffer.delete(key);
        this.activeConsumers.add(key);
        void this.runConsumer(key, trailing);
      }
    }
  }

  getMetrics(): TickQueueMetrics {
    return {
      activeConsumers: this.activeConsumers.size,
      bufferedAccounts: this.latestBuffer.size,
      totalProcessed: this.totalProcessed,
      totalCoalescedSupersedes: this.totalCoalescedSupersedes,
      lastProcessDurationMs: this.lastProcessDurationMs,
    };
  }
}

/**
 * Gemini AI Circuit Breaker:
 * Trips to OPEN when >= 5 failures happen inside a 60-second sliding window,
 * suspending Gemini calls for 120 seconds before permitting a HALF_OPEN recovery probe.
 */
export interface GeminiCircuitBreakerSnapshot {
  state: CircuitBreakerState;
  aiBrainStatus: AiBrainHealthStatus;
  failuresInWindow: number;
  failureThreshold: number;
  windowMs: number;
  cooldownMs: number;
  openedAt: string | null;
  retryAfterMs: number;
  lastError: string;
  lastSuccessAt: string | null;
}

export class GeminiCircuitBreaker {
  private readonly failureThreshold: number;
  private readonly windowMs: number;
  private readonly cooldownMs: number;

  private state: CircuitBreakerState = 'CLOSED';
  private failureTimestamps: number[] = [];
  private openedAtMs = 0;
  private halfOpenProbeInFlight = false;
  private lastError = '';
  private lastSuccessAtMs = 0;

  constructor(opts?: { failureThreshold?: number; windowMs?: number; cooldownMs?: number }) {
    this.failureThreshold = opts?.failureThreshold ?? 5;
    this.windowMs = opts?.windowMs ?? 60_000;
    this.cooldownMs = opts?.cooldownMs ?? 120_000;
  }

  private pruneWindow(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    if (this.failureTimestamps.length > 0) {
      this.failureTimestamps = this.failureTimestamps.filter((ts) => ts >= cutoff);
    }
  }

  canExecute(nowMs: number = Date.now()): {
    allowed: boolean;
    isHalfOpenProbe: boolean;
    snapshot: GeminiCircuitBreakerSnapshot;
  } {
    this.pruneWindow(nowMs);
    if (this.state === 'CLOSED') {
      return { allowed: true, isHalfOpenProbe: false, snapshot: this.getSnapshot(nowMs) };
    }
    if (this.state === 'OPEN') {
      const elapsed = nowMs - this.openedAtMs;
      if (elapsed >= this.cooldownMs) {
        this.state = 'HALF_OPEN';
        this.halfOpenProbeInFlight = true;
        return { allowed: true, isHalfOpenProbe: true, snapshot: this.getSnapshot(nowMs) };
      }
      return { allowed: false, isHalfOpenProbe: false, snapshot: this.getSnapshot(nowMs) };
    }
    // HALF_OPEN: allow only one concurrent probe
    if (!this.halfOpenProbeInFlight) {
      this.halfOpenProbeInFlight = true;
      return { allowed: true, isHalfOpenProbe: true, snapshot: this.getSnapshot(nowMs) };
    }
    return { allowed: false, isHalfOpenProbe: false, snapshot: this.getSnapshot(nowMs) };
  }

  recordSuccess(nowMs: number = Date.now()): GeminiCircuitBreakerSnapshot {
    this.state = 'CLOSED';
    this.failureTimestamps = [];
    this.openedAtMs = 0;
    this.halfOpenProbeInFlight = false;
    this.lastError = '';
    this.lastSuccessAtMs = nowMs;
    return this.getSnapshot(nowMs);
  }

  recordFailure(
    reason: string,
    nowMs: number = Date.now()
  ): { trippedNow: boolean; snapshot: GeminiCircuitBreakerSnapshot } {
    this.pruneWindow(nowMs);
    this.lastError = String(reason || 'Gemini API failure').slice(0, 260);
    this.failureTimestamps.push(nowMs);

    const wasOpen = this.state === 'OPEN';
    if (this.state === 'HALF_OPEN') {
      this.state = 'OPEN';
      this.openedAtMs = nowMs;
      this.halfOpenProbeInFlight = false;
      return { trippedNow: true, snapshot: this.getSnapshot(nowMs) };
    }

    if (this.failureTimestamps.length >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openedAtMs = nowMs;
      this.halfOpenProbeInFlight = false;
      return { trippedNow: !wasOpen, snapshot: this.getSnapshot(nowMs) };
    }

    return { trippedNow: false, snapshot: this.getSnapshot(nowMs) };
  }

  getSnapshot(nowMs: number = Date.now()): GeminiCircuitBreakerSnapshot {
    this.pruneWindow(nowMs);
    let effectiveState = this.state;
    let retryAfterMs = 0;
    if (effectiveState === 'OPEN') {
      const remaining = this.cooldownMs - (nowMs - this.openedAtMs);
      if (remaining > 0) {
        retryAfterMs = remaining;
      } else {
        effectiveState = 'HALF_OPEN';
        retryAfterMs = 0;
      }
    }
    const aiBrainStatus: AiBrainHealthStatus =
      effectiveState === 'OPEN'
        ? 'OFFLINE_CIRCUIT_OPEN'
        : this.failureTimestamps.length >= 2 || effectiveState === 'HALF_OPEN'
          ? 'DEGRADED'
          : 'ONLINE';

    return {
      state: effectiveState,
      aiBrainStatus,
      failuresInWindow: this.failureTimestamps.length,
      failureThreshold: this.failureThreshold,
      windowMs: this.windowMs,
      cooldownMs: this.cooldownMs,
      openedAt: this.openedAtMs > 0 ? new Date(this.openedAtMs).toISOString() : null,
      retryAfterMs,
      lastError: this.lastError,
      lastSuccessAt: this.lastSuccessAtMs > 0 ? new Date(this.lastSuccessAtMs).toISOString() : null,
    };
  }
}

/**
 * Fail-Closed Default Safe State evaluator for Meja 7 (Sole VETO Authority).
 * Whenever Gemini Circuit Breaker is OPEN or Meja 7 evaluation errors/times out,
 * ALL new entries MUST default to NO NEW ENTRY (automatic VETO) — NEVER ALLOW.
 */
export function evaluateMeja7FailClosedState(params: {
  circuitBreaker: GeminiCircuitBreakerSnapshot;
  evaluationError?: string | null;
  evaluationTimedOut?: boolean;
}): {
  failClosedActive: boolean;
  aiBrainStatus: AiBrainHealthStatus;
  reason: string;
} {
  if (params.circuitBreaker.state === 'OPEN') {
    const retrySec = Math.max(1, Math.ceil(params.circuitBreaker.retryAfterMs / 1000));
    return {
      failClosedActive: true,
      aiBrainStatus: 'OFFLINE_CIRCUIT_OPEN',
      reason: `AI Brain Offline — Safe Mode (NO NEW ENTRY): Gemini Circuit Breaker OPEN (${params.circuitBreaker.failuresInWindow}/${params.circuitBreaker.failureThreshold} gagal dalam 60d · coba lagi ~${retrySec}d). Posisi aktif tetap dijaga SL+/BE.`,
    };
  }
  if (params.evaluationTimedOut) {
    return {
      failClosedActive: true,
      aiBrainStatus: 'DEGRADED',
      reason:
        'FAIL-CLOSED VETO (NO NEW ENTRY): Meja 7 AI Auditor timeout saat evaluasi keputusan. Entry baru ditahan otomatis sampai respons pulih.',
    };
  }
  if (params.evaluationError) {
    return {
      failClosedActive: true,
      aiBrainStatus: 'DEGRADED',
      reason: `FAIL-CLOSED VETO (NO NEW ENTRY): Error evaluasi Meja 7 (${String(params.evaluationError).slice(0, 120)}). Entry baru ditahan otomatis.`,
    };
  }
  return {
    failClosedActive: false,
    aiBrainStatus: params.circuitBreaker.aiBrainStatus,
    reason: '',
  };
}

/**
 * Rate-limited optional external alerting hook (Telegram Bot API and/or Webhook)
 * configured strictly via server environment variables. Safe no-op if unconfigured.
 */
export class CriticalAlertDispatcher {
  private readonly cooldownMs: number;
  private readonly lastSentByKey = new Map<string, number>();

  constructor(cooldownMs = 5 * 60_000) {
    this.cooldownMs = cooldownMs;
  }

  isConfigured(): boolean {
    const webhook = String(process.env.ALERT_WEBHOOK_URL || '').trim();
    const tgToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const tgChat = String(process.env.TELEGRAM_CHAT_ID || '').trim();
    return Boolean(webhook || (tgToken && tgChat));
  }

  async notify(alertKey: string, title: string, detail: string): Promise<boolean> {
    const nowMs = Date.now();
    const lastSent = this.lastSentByKey.get(alertKey) ?? 0;
    if (nowMs - lastSent < this.cooldownMs) return false;

    const webhook = String(process.env.ALERT_WEBHOOK_URL || '').trim();
    const tgToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const tgChat = String(process.env.TELEGRAM_CHAT_ID || '').trim();
    if (!webhook && !(tgToken && tgChat)) return false;

    this.lastSentByKey.set(alertKey, nowMs);
    const text = `[XAU TERMINAL 24/5 ALERT] ${title}\n${detail}\nWaktu: ${new Date(nowMs).toISOString()}`;

    const tasks: Promise<unknown>[] = [];
    if (webhook && /^https?:\/\//i.test(webhook)) {
      tasks.push(
        fetch(webhook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'xau-terminal',
            alertKey,
            title,
            detail,
            timestamp: new Date(nowMs).toISOString(),
          }),
          signal: AbortSignal.timeout(6000),
        }).catch(() => undefined)
      );
    }
    if (tgToken && tgChat) {
      tasks.push(
        fetch(`https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: tgChat,
            text,
          }),
          signal: AbortSignal.timeout(6000),
        }).catch(() => undefined)
      );
    }

    try {
      await Promise.allSettled(tasks);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Wraps an Express async route handler so rejected Promises always flow
 * to the Express JSON error middleware instead of hanging or crashing.
 */
export function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/**
 * Registers idempotent SIGTERM / SIGINT graceful shutdown hooks that atomically
 * flush all persisted trading states to disk before closing the HTTP server.
 */
export function registerGracefulShutdown(params: {
  flushCallbacks: Array<{ label: string; flush: () => void }>;
  closeHttpServer?: () => Promise<void>;
}): void {
  let shuttingDown = false;
  const handleSignal = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[24/5 GRACEFUL SHUTDOWN] Sinyal ${signal} diterima — menyimpan seluruh state trading ke disk...`);
    for (const item of params.flushCallbacks) {
      try {
        item.flush();
        console.log(`[24/5 GRACEFUL SHUTDOWN] Flush sukses: ${item.label}`);
      } catch (err: any) {
        console.error(`[24/5 GRACEFUL SHUTDOWN] Gagal flush ${item.label}:`, err?.message || err);
      }
    }
    const finalize = () => {
      console.log('[24/5 GRACEFUL SHUTDOWN] Server berhenti dengan aman.');
      process.exit(0);
    };
    if (params.closeHttpServer) {
      const safetyTimer = setTimeout(finalize, 4000);
      safetyTimer.unref?.();
      params.closeHttpServer().then(finalize, finalize);
    } else {
      finalize();
    }
  };

  process.once('SIGTERM', () => handleSignal('SIGTERM'));
  process.once('SIGINT', () => handleSignal('SIGINT'));
}
