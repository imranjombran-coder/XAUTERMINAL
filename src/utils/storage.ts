import {
  AdaptiveLotAuditSnapshot,
  AdaptiveLotAuthorityMode,
  AdxOperator,
  AiAuditorLearningBundle,
  AiAuditorState,
  AllSessionAdxOperators,
  AllSessionBiasMandates,
  AllSessionBiasPredictions,
  AllSessionOcoParams,
  AllSessionOrderModes,
  AuditorDirective,
  AuditorLesson,
  AuditorModelId,
  BeTrailAuthorityMode,
  BiasMandate,
  CapitalEntry,
  CompoundingPlanConfig,
  DeskCautionMode,
  DeskDirectivesMap,
  DirectiveRetroEvaluation,
  DmsBias,
  GlobalSessionClockSnapshot,
  Meja5RiskTeamParams,
  OcoOrderMode,
  PreFillStrictness,
  RetroEvalVerdict,
  SessionBiasFilterMode,
  SessionBiasPredictionEntry,
  SessionBiasPredictionSource,
  SessionOcoParams,
  SetupQualityGrade,
  SlRiskDirectivesMap,
  StructureAnchorPriority,
  TeamDeskId,
  TeamDeskParameters,
  TeamLessonDeskScope,
  TeamLessonRecord,
  TeamLessonSeverity,
  TeamLessonStatus,
  TeamMistakeTelemetry,
  TradeRecord,
  TradingSessionKey,
} from '../types/terminal';

export const OCO_CONSTANTS = {
  SYMBOL: 'XAUUSD',
  LOT_BASE: 0.01,
  STATIC_BASE_OCO: 2.1,
  DYNAMIC_OCO_STRONG: 1.25,
  DYNAMIC_OCO_MEDIUM: 1.6,
  DYNAMIC_OCO_MODERATE: 2.1,
  MIN_ADX: 33,
  MIN_ADX_M15: 15,
  MIN_ADX_M1: 18,
  MAX_ADX: 100,
  MIN_DI_DIFF: 1.5,
  STANDARD_DI_DIFF: 2.5,
  STEP_TRAIL_TRIGGER_USD: 1.5,
  PENDING_EXPIRY_MS: 4 * 60 * 1000, // 4 menit auto-delete pending order di Meja 6
  ADAPTIVE_SL_MIN_USD: 3.0, // Batas bawah SL- adaptif saat ADX(M1) lemah
  ADAPTIVE_SL_MAX_USD: 7.5, // Batas atas SL- adaptif saat ADX(M1) tren kuat
  MAX_FLIPS_PER_HOUR: 4, // Maksimal 4x Flip dalam 1 jam
  FLIP_WINDOW_MS: 60 * 60 * 1000, // Rolling window 1 jam untuk hitungan Flip
  COOLDOWN_MINUTES: 0,
  COOLDOWN_MS: 0, // Tidak ada cooling down setelah close posisi
  LOOP_INTERVAL_MS: 8000, // Loop mekanis cepat 8 detik
  BE_BUFFER_USD: 0, // True Break-Even (SL tepat di harga Entry, 0 buffer)
  DEFAULT_EXNESS_BASE_URL: 'https://api.exness.com',
};

export function computeAdaptiveM1SlUsd(adxM1: number): {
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

export function computeDmsAndAsymmetricOco(
  plusDi14: number,
  minusDi14: number,
  adxH4 = 24.2,
  adxM15 = 22.8,
  adxM15Slope = 0,
  sessionParams?: Partial<SessionOcoParams>
): {
  diDiff: number;
  dmsBias: DmsBias;
  staticBaseOcoUsd: number;
  buyStopDistanceUsd: number;
  sellStopDistanceUsd: number;
} {
  const diDiff = Number(Math.abs(plusDi14 - minusDi14).toFixed(2));
  const adxEff = 0.6 * adxH4 + 0.4 * adxM15;
  const minDiDiffM15 = Number(sessionParams?.diffM15 ?? OCO_CONSTANTS.MIN_DI_DIFF);
  const atrMult = Number(sessionParams?.atrMult ?? 1.0);

  let rawBaseOcoUsd = OCO_CONSTANTS.DYNAMIC_OCO_MODERATE;
  if (adxEff > 35 && adxM15Slope > 0) {
    rawBaseOcoUsd = OCO_CONSTANTS.DYNAMIC_OCO_STRONG;
  } else if (adxEff >= 30) {
    rawBaseOcoUsd = OCO_CONSTANTS.DYNAMIC_OCO_MEDIUM;
  }
  const staticBaseOcoUsd = Number((rawBaseOcoUsd * atrMult).toFixed(2));

  const defMult = diDiff >= 12 ? 2.0 : 1.5;

  let dmsBias: DmsBias = 'CHOPPY';
  if (diDiff >= minDiDiffM15) {
    dmsBias = plusDi14 > minusDi14 ? 'BULLISH' : 'BEARISH';
  }

  let buyStopDistanceUsd = staticBaseOcoUsd;
  let sellStopDistanceUsd = staticBaseOcoUsd;

  if (dmsBias === 'BULLISH' || (dmsBias === 'CHOPPY' && plusDi14 >= minusDi14)) {
    buyStopDistanceUsd = Number((staticBaseOcoUsd * 0.8).toFixed(2));
    sellStopDistanceUsd = Number((staticBaseOcoUsd * defMult).toFixed(2));
  } else {
    sellStopDistanceUsd = Number((staticBaseOcoUsd * 0.8).toFixed(2));
    buyStopDistanceUsd = Number((staticBaseOcoUsd * defMult).toFixed(2));
  }

  return {
    diDiff,
    dmsBias,
    staticBaseOcoUsd,
    buyStopDistanceUsd,
    sellStopDistanceUsd,
  };
}

export const STORAGE_KEYS = {
  EXNESS_API_KEY: 'exness_api_key_v1',
  EXNESS_SECRET_KEY: 'exness_secret_key_v1',
  EXNESS_ACCOUNT_ID: 'exness_account_id_v1',
  EXNESS_BASE_URL: 'exness_base_url_v1',
  OCO_BASE_BALANCE_IDR: 'baseBalance',
  OCO_FLIP_TIMESTAMPS: 'xauusd_oco_flip_timestamps_v1',
  OCO_COOLDOWN_UNTIL: 'xauusd_oco_cooldown_until_v1',
  OCO_ADAPTIVE_LEARNING: 'xauusd_oco_adaptive_learning_h4_adx33_v1',
  JOURNAL: 'xauusd_trading_journal_v2',
  CAPITAL_JOURNAL: 'xauusd_capital_journal_v1',
  SOUND_MUTED: 'xauusd_sound_muted_v1',
  KILL_SWITCH: 'xauusd_kill_switch_active',
  AI_AUDITOR_STATE: 'xauusd_ai_auditor_state_v1',
  AI_AUDITOR_DIRECTIVE: 'xauusd_ai_auditor_directive_v1',
  AI_AUDITOR_LESSONS: 'xauusd_ai_auditor_lessons_v1',
  AI_AUDITOR_ORDER_MODES: 'xauusd_ai_auditor_order_modes_v1',
  AI_AUDITOR_ADX_OPERATORS: 'xauusd_ai_auditor_adx_operators_v1',
  AI_AUDITOR_BIAS_MANDATES: 'xauusd_ai_auditor_bias_mandates_v1',
  AI_AUDITOR_BIAS_PREDICTIONS: 'xauusd_ai_auditor_bias_predictions_v1',
  AI_AUDITOR_LEARNING_BUNDLE: 'xauusd_ai_auditor_learning_bundle_v1',
  COMPOUNDING_PLAN: 'xauusd_compounding_plan_1m_v1',
};

export interface ExnessConfig {
  apiKey: string;
  secretKey: string;
  accountId: string;
  baseUrl: string;
  baseBalanceIdr: number;
}

/**
 * Parse angka saldo/balance dengan aman (mendukung format "1.000.000", "1,000,000", atau angka mentah)
 */
export function parseIdrBalanceNumber(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim().replace(/^Rp\s*/i, '');
  if (!trimmed) return 0;

  let normalized = trimmed;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(trimmed)) {
    normalized = trimmed.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed)) {
    normalized = trimmed.replace(/,/g, '');
  } else {
    normalized = trimmed.replace(/,/g, '');
  }

  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

export interface WitaMarketStatus {
  isWeekend: boolean;
  dayShort: string;
  dayNameId: string;
  timeStr: string;
  displayLabel: string;
}

export function getWitaMarketStatus(date: Date = new Date()): WitaMarketStatus {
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
    dayShort: weekday,
    dayNameId,
    timeStr,
    displayLabel: `${dayNameId}, ${timeStr}`,
  };
}

export function getStoredTrades(): TradeRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.JOURNAL);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => item && typeof item === 'object')
          .map((item) => ({
            ...item,
            id: String(item.id || `OCO-${Math.random().toString(36).slice(2, 8)}`),
            date: String(item.date || ''),
            direction: item.direction === 'SELL' ? 'SELL' : 'BUY',
            entry: Number(item.entry) || 0,
            sl: Number(item.sl) || 0,
            tp: Number(item.tp) || 0,
            closePrice: item.closePrice !== undefined ? Number(item.closePrice) || 0 : undefined,
            slDistanceUsd: Number(item.slDistanceUsd) || 0,
            tpDistanceUsd: Number(item.tpDistanceUsd) || 0,
            rrRatio: Number(item.rrRatio) || 0,
            lotSize: Number(item.lotSize) > 0 ? Number(item.lotSize) : 0.01,
            pnlIdr: Number(item.pnlIdr) || 0,
            pnlUsd: Number(item.pnlUsd) || 0,
            notes: typeof item.notes === 'string' ? item.notes : '',
          }));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveStoredTrades(trades: TradeRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.JOURNAL, JSON.stringify(trades));
  } catch (e) {
    console.error('Failed to save trades to localStorage', e);
  }
}

export function getStoredCapitalEntries(): CapitalEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CAPITAL_JOURNAL);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => item && typeof item === 'object')
          .map((item) => ({
            ...item,
            id: String(item.id || `CAP-${Math.random().toString(36).slice(2, 8)}`),
            date: String(item.date || ''),
            type: item.type === 'BASE_BALANCE' || item.type === 'WITHDRAW' ? item.type : 'DEPOSIT',
            amountIdr: Number(item.amountIdr) || 0,
            notes: typeof item.notes === 'string' ? item.notes : '',
          }));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveStoredCapitalEntries(entries: CapitalEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.CAPITAL_JOURNAL, JSON.stringify(entries));
  } catch (e) {
    console.error('Failed to save capital entries to localStorage', e);
  }
}

export function getStoredSoundMuted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.SOUND_MUTED) === 'true';
  } catch {
    return false;
  }
}

export function saveStoredSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SOUND_MUTED, String(muted));
  } catch {
    // ignore
  }
}

export function getStoredExnessConfig(): ExnessConfig {
  try {
    const rawBase = parseIdrBalanceNumber(
      localStorage.getItem(STORAGE_KEYS.OCO_BASE_BALANCE_IDR)
    );
    const storedUrl = (localStorage.getItem(STORAGE_KEYS.EXNESS_BASE_URL) || '').trim().replace(/\/+$/, '');
    const effectiveUrl =
      !storedUrl ||
      storedUrl === 'https://my.exness-trade.pro' ||
      storedUrl === 'https://my.exness-trade.pro/webtrading'
        ? OCO_CONSTANTS.DEFAULT_EXNESS_BASE_URL
        : storedUrl;
    return {
      apiKey: localStorage.getItem(STORAGE_KEYS.EXNESS_API_KEY) || '',
      secretKey: localStorage.getItem(STORAGE_KEYS.EXNESS_SECRET_KEY) || '',
      accountId: localStorage.getItem(STORAGE_KEYS.EXNESS_ACCOUNT_ID) || '',
      baseUrl: effectiveUrl,
      baseBalanceIdr: rawBase > 0 ? rawBase : 150000,
    };
  } catch {
    return {
      apiKey: '',
      secretKey: '',
      accountId: '',
      baseUrl: OCO_CONSTANTS.DEFAULT_EXNESS_BASE_URL,
      baseBalanceIdr: 150000,
    };
  }
}

export function saveStoredBaseBalanceIdr(balanceIdr: number): number {
  const validBase =
    Number.isFinite(balanceIdr) && balanceIdr > 0 ? Math.round(balanceIdr) : 150000;
  try {
    localStorage.setItem(STORAGE_KEYS.OCO_BASE_BALANCE_IDR, String(validBase));
  } catch (e) {
    console.error('Failed to save baseBalance to localStorage', e);
  }
  return validBase;
}

export function saveStoredExnessConfig(config: ExnessConfig): void {
  try {
    localStorage.setItem(STORAGE_KEYS.EXNESS_API_KEY, config.apiKey.trim());
    localStorage.setItem(STORAGE_KEYS.EXNESS_SECRET_KEY, config.secretKey.trim());
    localStorage.setItem(STORAGE_KEYS.EXNESS_ACCOUNT_ID, config.accountId.trim());
    const cleanUrl = (config.baseUrl || OCO_CONSTANTS.DEFAULT_EXNESS_BASE_URL)
      .trim()
      .replace(/\/+$/, '');
    localStorage.setItem(
      STORAGE_KEYS.EXNESS_BASE_URL,
      cleanUrl || OCO_CONSTANTS.DEFAULT_EXNESS_BASE_URL
    );
    saveStoredBaseBalanceIdr(config.baseBalanceIdr);
  } catch (e) {
    console.error('Failed to save Exness config', e);
  }
}

export function clearStoredExnessConfig(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.EXNESS_API_KEY);
    localStorage.removeItem(STORAGE_KEYS.EXNESS_SECRET_KEY);
    localStorage.removeItem(STORAGE_KEYS.EXNESS_ACCOUNT_ID);
    localStorage.removeItem(STORAGE_KEYS.EXNESS_BASE_URL);
  } catch (e) {
    console.error('Failed to clear Exness config', e);
  }
}

export function getStoredFlipTimestamps(): number[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.OCO_FLIP_TIMESTAMPS);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        const cutoff = Date.now() - OCO_CONSTANTS.FLIP_WINDOW_MS;
        return arr.filter((t) => typeof t === 'number' && t > cutoff);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveStoredFlipTimestamps(timestamps: number[]): void {
  try {
    const cutoff = Date.now() - OCO_CONSTANTS.FLIP_WINDOW_MS;
    const recent = timestamps.filter((t) => typeof t === 'number' && t > cutoff);
    localStorage.setItem(STORAGE_KEYS.OCO_FLIP_TIMESTAMPS, JSON.stringify(recent));
  } catch {
    // ignore
  }
}

export function getStoredCooldownUntil(): number {
  try {
    // Hanya izinkan cooldown aktif jika berasal dari arahan AI Auditor (maks 5 menit), hapus sisa cooldown pasca close
    const directive = getStoredAuditorDirective();
    if (directive && directive.action === 'COOLDOWN' && directive.cooldownUntil > Date.now()) {
      return Math.min(Date.now() + 5 * 60 * 1000, directive.cooldownUntil);
    }
    localStorage.removeItem(STORAGE_KEYS.OCO_COOLDOWN_UNTIL);
    return 0;
  } catch {
    return 0;
  }
}

export function saveStoredCooldownUntil(untilMs: number): void {
  try {
    const directive = getStoredAuditorDirective();
    if (directive && directive.action === 'COOLDOWN' && untilMs > Date.now()) {
      localStorage.setItem(
        STORAGE_KEYS.OCO_COOLDOWN_UNTIL,
        String(Math.min(Date.now() + 5 * 60 * 1000, untilMs))
      );
    } else {
      localStorage.removeItem(STORAGE_KEYS.OCO_COOLDOWN_UNTIL);
    }
  } catch {
    // ignore
  }
}

export interface AdaptiveLearningState {
  version?: 'h4_adx33';
  currentAdxThreshold: number;
  consecutiveWins: number;
  consecutiveLosses: number;
}

export function getStoredAdaptiveLearning(): AdaptiveLearningState {
  try {
    // Purge legacy threshold storage keys
    localStorage.removeItem('xauusd_oco_adaptive_learning_v4');
    localStorage.removeItem('xauusd_oco_adaptive_learning_v5');
    localStorage.removeItem('xauusd_oco_adaptive_learning_adx18_v1');
    localStorage.removeItem('xauusd_oco_adaptive_learning_h1_adx25_v1');
    localStorage.removeItem('xauusd_oco_adaptive_learning_h4_adx25_v1');
    const raw = localStorage.getItem(STORAGE_KEYS.OCO_ADAPTIVE_LEARNING);
    if (raw) {
      const parsed = JSON.parse(raw);
      const thr = Number(parsed?.currentAdxThreshold);
      const wins = Number(parsed?.consecutiveWins);
      const losses = Number(parsed?.consecutiveLosses ?? parsed?.consecutiveLossBe);
      if (parsed?.version === 'h4_adx33' && Number.isFinite(thr) && thr >= 0 && thr <= 100) {
        return {
          version: 'h4_adx33',
          currentAdxThreshold: Math.round(thr),
          consecutiveWins: Number.isFinite(wins) && wins >= 0 ? Math.floor(wins) : 0,
          consecutiveLosses: Number.isFinite(losses) && losses >= 0 ? Math.floor(losses) : 0,
        };
      }
    }
  } catch {
    // ignore
  }
  return {
    version: 'h4_adx33',
    currentAdxThreshold: 33,
    consecutiveWins: 0,
    consecutiveLosses: 0,
  };
}

export function saveStoredAdaptiveLearning(state: AdaptiveLearningState): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.OCO_ADAPTIVE_LEARNING,
      JSON.stringify({
        version: 'h4_adx33',
        currentAdxThreshold: Math.min(100, Math.max(0, Math.round(state.currentAdxThreshold))),
        consecutiveWins: Math.max(0, Math.floor(state.consecutiveWins)),
        consecutiveLosses: Math.max(0, Math.floor(state.consecutiveLosses)),
      })
    );
  } catch {
    // ignore
  }
}

export function toAccountIdr(
  balance: number | null | undefined,
  currency?: string,
  usdIdrRate = 15_850
): number | null {
  if (balance === null || balance === undefined || !Number.isFinite(balance) || balance <= 0) {
    return null;
  }
  const curr = (currency || 'IDR').toUpperCase();
  const safeRate = Number.isFinite(usdIdrRate) && usdIdrRate > 1_000 ? usdIdrRate : 15_850;
  if (curr === 'USD') {
    return Math.round(balance * safeRate);
  }
  if (curr === 'USC' || curr === 'CENT') {
    return Math.round((balance / 100) * safeRate);
  }
  return Math.round(balance);
}

export function computeScaledLot(
  currentBalanceIdr: number | null,
  baseBalanceIdr: number
): {
  lotSize: number;
  nextTargetBalanceIdr: number;
  scaleStepUnitIdr: number;
  scaleStepLevel: number;
  safeBase: number;
} {
  const safeBase =
    Number.isFinite(baseBalanceIdr) && baseBalanceIdr > 0
      ? Math.round(baseBalanceIdr)
      : 150000;
  const scaleStepUnitIdr = safeBase * 3;

  if (!currentBalanceIdr || !Number.isFinite(currentBalanceIdr) || currentBalanceIdr <= 0) {
    return {
      lotSize: OCO_CONSTANTS.LOT_BASE,
      nextTargetBalanceIdr: scaleStepUnitIdr,
      scaleStepUnitIdr,
      scaleStepLevel: 0,
      safeBase,
    };
  }

  const scaleStepLevel = Math.max(0, Math.floor(currentBalanceIdr / scaleStepUnitIdr));
  const rawLot = OCO_CONSTANTS.LOT_BASE + scaleStepLevel * OCO_CONSTANTS.LOT_BASE;
  const lotSize = Math.max(OCO_CONSTANTS.LOT_BASE, Number(rawLot.toFixed(2)));
  const nextTargetBalanceIdr = (scaleStepLevel + 1) * scaleStepUnitIdr;

  return {
    lotSize,
    nextTargetBalanceIdr,
    scaleStepUnitIdr,
    scaleStepLevel,
    safeBase,
  };
}

export function formatRupiahPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const isNegative = safe < 0;
  const formatted = Math.abs(safe).toLocaleString('id-ID');
  return `${isNegative ? '-' : ''}Rp ${formatted}`;
}

export function formatSignedRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
  const formatted = Math.abs(safe).toLocaleString('id-ID');
  return `${sign}Rp ${formatted}`;
}

export function formatRupiah(amount: number): string {
  return formatRupiahPlain(amount);
}

export function formatUsd(amount: number, decimals = 2): string {
  const isNegative = amount < 0;
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(amount));
  return isNegative ? `-${formatted}` : formatted;
}

// ==========================================
// MEJA 7: AI AUDITOR SESSION-BASED OPTIMIZATION
// ==========================================

export const FACTORY_SESSION_PARAM: SessionOcoParams = {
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

export const DEFAULT_ALL_SESSION_PARAMS: AllSessionOcoParams = {
  Asia: { ...FACTORY_SESSION_PARAM },
  London: { ...FACTORY_SESSION_PARAM },
  NewYork: { ...FACTORY_SESSION_PARAM },
};

export const DEFAULT_ALL_SESSION_ORDER_MODES: AllSessionOrderModes = {
  Asia: 'STOP',
  London: 'STOP',
  NewYork: 'STOP',
};

export const DEFAULT_ALL_SESSION_ADX_OPERATORS: AllSessionAdxOperators = {
  Asia: 'GTE',
  London: 'GTE',
  NewYork: 'GTE',
};

export const DEFAULT_ALL_SESSION_BIAS_MANDATES: AllSessionBiasMandates = {
  Asia: 'AUTO_6TF',
  London: 'AUTO_6TF',
  NewYork: 'AUTO_6TF',
};

export function sanitizeOrderMode(raw: unknown, fallback: OcoOrderMode = 'STOP'): OcoOrderMode {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'LIMIT') return 'LIMIT';
  if (upper === 'STOP') return 'STOP';
  return fallback;
}

export function sanitizeAllSessionOrderModes(
  raw: unknown,
  fallback: AllSessionOrderModes = DEFAULT_ALL_SESSION_ORDER_MODES
): AllSessionOrderModes {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw
    : {}) as Partial<AllSessionOrderModes> & { NY?: unknown };
  return {
    Asia: sanitizeOrderMode(src.Asia, fallback.Asia),
    London: sanitizeOrderMode(src.London, fallback.London),
    NewYork: sanitizeOrderMode(src.NewYork ?? src.NY, fallback.NewYork),
  };
}

export function sanitizeAdxOperator(raw: unknown, fallback: AdxOperator = 'GTE'): AdxOperator {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'LTE' || upper === '<=' || upper === '≤') return 'LTE';
  if (upper === 'GTE' || upper === '>=' || upper === '≥') return 'GTE';
  return fallback;
}

export function sanitizeAllSessionAdxOperators(
  raw: unknown,
  fallback: AllSessionAdxOperators = DEFAULT_ALL_SESSION_ADX_OPERATORS
): AllSessionAdxOperators {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw
    : {}) as Partial<AllSessionAdxOperators> & { NY?: unknown };
  return {
    Asia: sanitizeAdxOperator(src.Asia, fallback.Asia),
    London: sanitizeAdxOperator(src.London, fallback.London),
    NewYork: sanitizeAdxOperator(src.NewYork ?? src.NY, fallback.NewYork),
  };
}

export function sanitizeBiasMandate(
  raw: unknown,
  fallback: BiasMandate = 'AUTO_6TF'
): BiasMandate {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'BULLISH_ONLY' || upper === 'BULLISH' || upper === 'BUY_ONLY') return 'BULLISH_ONLY';
  if (upper === 'BEARISH_ONLY' || upper === 'BEARISH' || upper === 'SELL_ONLY') return 'BEARISH_ONLY';
  if (upper === 'HOLD' || upper === 'NEUTRAL' || upper === 'PAUSE') return 'HOLD';
  if (upper === 'AUTO_6TF' || upper === 'AUTO') return 'AUTO_6TF';
  return fallback;
}

export function sanitizeAllSessionBiasMandates(
  raw: unknown,
  fallback: AllSessionBiasMandates = DEFAULT_ALL_SESSION_BIAS_MANDATES
): AllSessionBiasMandates {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw
    : {}) as Partial<AllSessionBiasMandates> & { NY?: unknown };
  return {
    Asia: sanitizeBiasMandate(src.Asia, fallback.Asia),
    London: sanitizeBiasMandate(src.London, fallback.London),
    NewYork: sanitizeBiasMandate(src.NewYork ?? src.NY, fallback.NewYork),
  };
}

/**
 * Pertahankan mandat bias & prediksi pra-sesi di ketiga sesi (Asia, London, NewYork)
 * tanpa menghapus prediksi sesi yang belum dimulai.
 */
export function enforceActiveSessionBiasMandates(
  mandates: AllSessionBiasMandates,
  _activeSession: TradingSessionKey = getWitaTradingSession()
): AllSessionBiasMandates {
  return sanitizeAllSessionBiasMandates(mandates);
}

export function sanitizeSessionBiasPredictionSource(
  raw: unknown,
  fallback: SessionBiasPredictionSource = 'DEFAULT'
): SessionBiasPredictionSource {
  const s = String(raw || '').trim().toUpperCase();
  if (
    s === 'AI_AUDITOR' ||
    s === 'NEWS_AND_CARRYOVER' ||
    s === 'LIVE_ACTIVE' ||
    s === 'ANTI_DEADLOCK' ||
    s === 'DEFAULT'
  ) {
    return s;
  }
  return fallback;
}

export function getDefaultSessionBiasPredictionEntry(
  mandate: BiasMandate = 'AUTO_6TF',
  isPreSessionPrediction = true
): SessionBiasPredictionEntry {
  return {
    mandate,
    source: 'DEFAULT',
    basisSummary: isPreSessionPrediction ? 'Menunggu data berita & sesi' : 'Evaluasi live 6-TF',
    rationale: isPreSessionPrediction
      ? 'Belum ada katalis berita atau carryover sesi sebelumnya yang dominan; sementara mengikuti AUTO 6-TF.'
      : 'Mengikuti momentum live 6-TF sesi berjalan.',
    catalystLabel: null,
    confidence: 50,
    isPreSessionPrediction,
    updatedAt: '',
  };
}

export function getDefaultSessionBiasPredictions(
  activeSession: TradingSessionKey = getWitaTradingSession()
): AllSessionBiasPredictions {
  return {
    Asia: getDefaultSessionBiasPredictionEntry('AUTO_6TF', activeSession !== 'Asia'),
    London: getDefaultSessionBiasPredictionEntry('AUTO_6TF', activeSession !== 'London'),
    NewYork: getDefaultSessionBiasPredictionEntry('AUTO_6TF', activeSession !== 'NewYork'),
  };
}

export function sanitizeAllSessionBiasPredictions(
  raw: unknown,
  fallback?: AllSessionBiasPredictions,
  activeSession: TradingSessionKey = getWitaTradingSession()
): AllSessionBiasPredictions {
  const base = fallback ?? getDefaultSessionBiasPredictions(activeSession);
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<
    Record<TradingSessionKey | 'NY', unknown>
  >;
  const sanitizeOne = (
    rawItem: unknown,
    fbItem: SessionBiasPredictionEntry,
    sessKey: TradingSessionKey
  ): SessionBiasPredictionEntry => {
    const obj = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>;
    const confNum = Number(obj.confidence);
    return {
      mandate: sanitizeBiasMandate(obj.mandate, fbItem.mandate),
      source: sanitizeSessionBiasPredictionSource(obj.source, fbItem.source),
      basisSummary:
        typeof obj.basisSummary === 'string' && obj.basisSummary.trim()
          ? obj.basisSummary.trim().slice(0, 64)
          : fbItem.basisSummary,
      rationale:
        typeof obj.rationale === 'string' && obj.rationale.trim()
          ? obj.rationale.trim().slice(0, 220)
          : fbItem.rationale,
      catalystLabel:
        typeof obj.catalystLabel === 'string' && obj.catalystLabel.trim()
          ? obj.catalystLabel.trim().slice(0, 96)
          : null,
      confidence: Number.isFinite(confNum) ? Math.max(0, Math.min(100, Math.round(confNum))) : fbItem.confidence,
      isPreSessionPrediction:
        typeof obj.isPreSessionPrediction === 'boolean'
          ? obj.isPreSessionPrediction
          : sessKey !== activeSession,
      updatedAt:
        typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
          ? obj.updatedAt.trim().slice(0, 64)
          : fbItem.updatedAt,
    };
  };
  return {
    Asia: sanitizeOne(src.Asia, base.Asia, 'Asia'),
    London: sanitizeOne(src.London, base.London, 'London'),
    NewYork: sanitizeOne(src.NewYork ?? src.NY, base.NewYork, 'NewYork'),
  };
}

export function formatBiasMandateLabel(mandate?: BiasMandate): string {
  if (mandate === 'BULLISH_ONLY') return 'BULLISH ONLY (BL+BS)';
  if (mandate === 'BEARISH_ONLY') return 'BEARISH ONLY (SL+SS)';
  if (mandate === 'HOLD') return 'HOLD / TAHAN';
  return 'AUTO 6-TF';
}

export function formatAdxOperatorSymbol(op?: AdxOperator): '≥' | '≤' {
  return op === 'LTE' ? '≤' : '≥';
}

export function passesAdxCondition(
  liveValue: number,
  threshold: number,
  operator: AdxOperator = 'GTE'
): boolean {
  return operator === 'LTE' ? liveValue <= threshold : liveValue >= threshold;
}

export const AUDITOR_PARAM_LIMITS = {
  adxH4: { min: 0, max: 100, step: 100, label: 'ADX(H4)' },
  adxH1: { min: 0, max: 100, step: 100, label: 'ADX(H1)' },
  adxM30: { min: 0, max: 100, step: 100, label: 'ADX(M30)' },
  adxM15: { min: 0, max: 100, step: 100, label: 'ADX(M15)' },
  adxM5: { min: 0, max: 100, step: 100, label: 'ADX(M5)' },
  adxM1: { min: 0, max: 100, step: 100, label: 'ADX(M1)' },
  diffH4: { min: 0.5, max: 8.0, step: 0.5, label: 'DIFF(H4)' },
  diffH1: { min: 0.5, max: 8.0, step: 0.5, label: 'DIFF(H1)' },
  diffM30: { min: 0.5, max: 8.0, step: 0.5, label: 'DIFF(M30)' },
  diffM15: { min: 0.5, max: 8.0, step: 0.5, label: 'DIFF(M15)' },
  diffM5: { min: 0.5, max: 8.0, step: 0.5, label: 'DIFF(M5)' },
  diffM1: { min: 0.5, max: 8.0, step: 0.5, label: 'DIFF(M1)' },
  minScore: { min: 40, max: 100, step: 10, label: 'Min Skor 6-TF' },
  atrMult: { min: 0.8, max: 2.0, step: 0.1, label: 'ATR Mult' },
} as const;

export const AUDITOR_MODEL_OPTIONS: Array<{
  id: AuditorModelId;
  label: string;
  description: string;
}> = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Flash · Direkomendasikan)',
    description: 'Model cepat & stabil terbaru untuk audit JSON multi-sesi',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite (Ultra Cepat)',
    description: 'Latensi paling rendah untuk evaluasi cepat 5 trade',
  },
];

export function sanitizeAuditorModel(model: unknown): AuditorModelId {
  return model === 'gemini-3.1-flash-lite' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
}

function getTimeZoneClockParts(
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

function formatWitaHourRange(startHourWita: number, endHourWita: number): string {
  const fmt = (h: number) => {
    const norm = ((h % 24) + 24) % 24;
    const hh = Math.floor(norm);
    const mm = Math.round((norm - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  };
  return `${fmt(startHourWita)}-${fmt(endHourWita)} WITA`;
}

/**
 * Mesin Sesi Global Sadar Musim (DST-Aware):
 * Membaca jam lokal asli Tokyo (JST), London (BST/GMT), dan New York (EDT/EST)
 * lalu menerjemahkan jendela aktifnya secara dinamis ke WITA (UTC+8).
 */
export function getGlobalSessionClock(date: Date = new Date()): GlobalSessionClockSnapshot {
  const tokyo = getTimeZoneClockParts(date, 'Asia/Tokyo');
  const london = getTimeZoneClockParts(date, 'Europe/London');
  const ny = getTimeZoneClockParts(date, 'America/New_York');
  const wita = getTimeZoneClockParts(date, 'Asia/Makassar');

  // London: GMT = UTC+0 (0m), BST (Summer DST) = UTC+1 (+60m)
  const londonDstActive = london.offsetMinutes >= 30;
  const londonTzAbbr: 'BST' | 'GMT' = londonDstActive ? 'BST' : 'GMT';

  // New York: EST = UTC-5 (-300m), EDT (Summer DST) = UTC-4 (-240m)
  const newYorkDstActive = ny.offsetMinutes >= -270;
  const newYorkTzAbbr: 'EDT' | 'EST' = newYorkDstActive ? 'EDT' : 'EST';

  // Konversi jam buka/tutup resmi ke WITA (UTC+8):
  // Asia/Tokyo: 09:00-17:00 JST (UTC+9) -> 08:00-16:00 WITA (tetap sepanjang tahun)
  // London: 08:00-16:30 lokal -> Summer (BST UTC+1): 15:00-23:30 WITA | Winter (GMT UTC+0): 16:00-00:30 WITA
  // New York: 08:00-17:00 lokal -> Summer (EDT UTC-4): 20:00-05:00 WITA | Winter (EST UTC-5): 21:00-06:00 WITA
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

  // Prioritas sesi dominan XAUUSD:
  // NY buka (termasuk Overlap London-NY) -> 'NewYork'
  // London buka (sebelum NY buka) -> 'London'
  // Selain itu (pagi-siang WITA) -> 'Asia'
  let activeSession: TradingSessionKey = 'Asia';
  if (isNyOpen) {
    activeSession = 'NewYork';
  } else if (isLondonOpen) {
    activeSession = 'London';
  } else {
    // Di luar jam bursa utama (mis. 05:00-08:00 WITA atau setelah NY tutup), cek jam WITA terdekat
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
    Asia: formatWitaHourRange(8, londonStartWita),
    London: formatWitaHourRange(londonStartWita, londonEndWita),
    NewYork: formatWitaHourRange(nyStartWita, nyEndWita),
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

export function getWitaTradingSession(date: Date = new Date()): TradingSessionKey {
  return getGlobalSessionClock(date).activeSession;
}

export function getSessionTimeRangeLabel(
  session: TradingSessionKey,
  date: Date = new Date()
): string {
  const clock = getGlobalSessionClock(date);
  return clock.sessionWindowsWita[session];
}

// ==========================================
// COMPOUNDING Rp 1 MILIAR & ADAPTIVE LOT ENGINE
// ==========================================

export const COMPOUNDING_MILESTONES_IDR: number[] = [
  500_000,
  1_000_000,
  2_500_000,
  5_000_000,
  10_000_000,
  25_000_000,
  50_000_000,
  100_000_000,
  250_000_000,
  500_000_000,
  1_000_000_000,
];

export const DEFAULT_COMPOUNDING_PLAN: CompoundingPlanConfig = {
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

export function sanitizeCompoundingPlan(
  raw: unknown,
  fallback: CompoundingPlanConfig = DEFAULT_COMPOUNDING_PLAN
): CompoundingPlanConfig {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, any>;
  const clampSafe = (val: unknown, fb: number, min: number, max: number, dec = 2) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fb;
    const c = Math.max(min, Math.min(max, n));
    const f = Math.pow(10, dec);
    return Math.round(c * f) / f;
  };
  return {
    targetCapitalIdr: Math.round(
      clampSafe(src.targetCapitalIdr, fallback.targetCapitalIdr, 1_000_000, 100_000_000_000, 0)
    ),
    startingCapitalIdr: Math.round(
      clampSafe(src.startingCapitalIdr, fallback.startingCapitalIdr, 50_000, 10_000_000_000, 0)
    ),
    lotPerMillionIdr: clampSafe(src.lotPerMillionIdr, fallback.lotPerMillionIdr, 0.005, 0.2, 3),
    maxRiskPercentPerTrade: clampSafe(
      src.maxRiskPercentPerTrade,
      fallback.maxRiskPercentPerTrade,
      1,
      50,
      1
    ),
    enforceRiskCap:
      typeof src.enforceRiskCap === 'boolean' ? src.enforceRiskCap : fallback.enforceRiskCap,
    aPlusBoostEnabled:
      typeof src.aPlusBoostEnabled === 'boolean'
        ? src.aPlusBoostEnabled
        : fallback.aPlusBoostEnabled,
    maxAPlusMultiplier: clampSafe(src.maxAPlusMultiplier, fallback.maxAPlusMultiplier, 1.0, 2.0, 2),
    manualLotOverride: clampSafe(src.manualLotOverride, fallback.manualLotOverride, 0, 100, 2),
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt.slice(0, 64) : fallback.updatedAt,
  };
}

export function getStoredCompoundingPlan(): CompoundingPlanConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.COMPOUNDING_PLAN);
    if (raw) {
      return sanitizeCompoundingPlan(JSON.parse(raw), DEFAULT_COMPOUNDING_PLAN);
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_COMPOUNDING_PLAN };
}

export function saveStoredCompoundingPlan(plan: CompoundingPlanConfig): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.COMPOUNDING_PLAN,
      JSON.stringify(sanitizeCompoundingPlan(plan))
    );
  } catch {
    // ignore
  }
}

export function resolveCompoundingStageLabel(equityIdr: number, targetCapitalIdr: number): string {
  const safeTarget = Math.max(1_000_000, targetCapitalIdr);
  if (equityIdr >= safeTarget) return 'TARGET TERCAPAI (PROTEKSI)';
  const ratio = equityIdr / safeTarget;
  if (ratio < 0.01) return 'Tahap 1 · Akselerasi Awal';
  if (ratio < 0.1) return 'Tahap 2 · Pertumbuhan';
  if (ratio < 0.5) return 'Tahap 3 · Skala Institusi';
  return 'Tahap 4 · Final Sprint 1M';
}

export function computeAdaptiveCompoundingLot(params: {
  equityIdr: number;
  manualBaseBalanceIdr?: number;
  plan: CompoundingPlanConfig;
  effectiveSlUsd: number;
  usdIdrRate: number;
  setupGrade: SetupQualityGrade;
  meja5Params: Meja5RiskTeamParams;
  capitalSource?: 'EXNESS_LIVE' | 'FALLBACK_PLAN';
  rawExnessBalance?: number | null;
  rawExnessCurrency?: string;
  aiContext?: {
    auditorCooldownActive?: boolean;
    sideCautionMode?: 'NORMAL' | 'DEFENSIVE' | 'PAUSE_SIDE';
    biasAlignmentStatus?: 'ALIGNED' | 'CONFLICT' | 'HOLD';
    opposingZoneBlocking?: boolean;
  };
}): AdaptiveLotAuditSnapshot {
  const plan = sanitizeCompoundingPlan(params.plan);
  const manualBaseIdr =
    Number.isFinite(params.manualBaseBalanceIdr) && Number(params.manualBaseBalanceIdr) > 0
      ? Math.max(10_000, Math.round(Number(params.manualBaseBalanceIdr)))
      : Math.max(10_000, Math.round(plan.startingCapitalIdr || 150_000));
  const safeEquity = Math.max(10_000, Math.round(Number(params.equityIdr) || manualBaseIdr));
  const safeSl = Math.max(3.0, Math.min(7.5, Number(params.effectiveSlUsd) || 4.0));
  const safeRate = Math.max(10_000, Number(params.usdIdrRate) || 15_850);
  const m5 = params.meja5Params;
  const targetCapitalIdr = Math.max(1_000_000, plan.targetCapitalIdr);
  const targetReached = safeEquity >= targetCapitalIdr;
  const targetProgressPct = Number(Math.min(100, (safeEquity / targetCapitalIdr) * 100).toFixed(2));
  const compoundingStageLabel = resolveCompoundingStageLabel(safeEquity, targetCapitalIdr);
  const capitalSource = params.capitalSource ?? 'FALLBACK_PLAN';

  // 1. Base lot dihitung dari SCALE x3 modal manual yang diinput, dibandingkan terhadap Saldo Live Exness
  const scaleEval = computeScaledLot(safeEquity, manualBaseIdr);
  const rawBaseLot =
    plan.manualLotOverride > 0
      ? plan.manualLotOverride
      : scaleEval.lotSize;
  const adaptiveBaseLot = Math.max(0.01, Number(rawBaseLot.toFixed(2)));

  // 2. Risk calculation against Adaptive M1 SL distance
  //    In Scale x3 mode, scaleEval.lotSize is the guaranteed base lot (never crushed down by tight % cap or <1.0x multiplier)
  const riskPer001LotIdr = safeSl * 1 * safeRate; // 0.01 lot * 100 oz * safeSl USD * IDR
  const riskCappedLot = adaptiveBaseLot;

  // 3. Strict AI Auditor Verification Gate:
  //    - Normal setups hold 1.00x (exact Scale x3 base lot)
  //    - Boost up to 2.0x ONLY if Setup is A+ AND AI Auditor approves
  const aiCtx = params.aiContext;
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
  } else if (aiCtx?.opposingZoneBlocking) {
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

  // Hard invariant: never exceed 1.0x unless Setup is strictly A+ AND approved by AI Auditor
  if (params.setupGrade !== 'A+' || !aiAuditorApproved) {
    aiLotMultiplier = 1.0;
    aPlusBoostApplied = false;
  }
  aiLotMultiplier = Number(Math.max(1.0, Math.min(2.0, aiLotMultiplier)).toFixed(2));

  // Safety margin ceiling (≤ 65% single-trade equity risk) so Scale x3 base lot stays intact while preventing margin call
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
    capitalSource === 'EXNESS_LIVE'
      ? 'Saldo Live Exness'
      : 'Modal Manual (Offline)';
  const reasonParts: string[] = [];
  if (plan.manualLotOverride > 0) {
    reasonParts.push(`Manual ${plan.manualLotOverride.toFixed(2)} lot (Base Manual Rp ${manualBaseIdr.toLocaleString('id-ID')})`);
  } else {
    reasonParts.push(
      `Base Manual Rp ${manualBaseIdr.toLocaleString('id-ID')} · Scale x3 Lv.${scaleEval.scaleStepLevel} (${sourceTag} Rp ${safeEquity.toLocaleString('id-ID')} / Next Rp ${scaleEval.nextTargetBalanceIdr.toLocaleString('id-ID')}) -> ${adaptiveBaseLot.toFixed(2)} lot`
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
    targetCapitalIdr,
    targetProgressPct,
    targetReached,
    compoundingStageLabel,
    capitalSource,
    rawExnessBalance: params.rawExnessBalance ?? null,
    rawExnessCurrency: params.rawExnessCurrency,
    flexibleAPlusRiskCapUsed,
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
    aPlusBoostApplied,
    aiAuditorApproved,
    aiAuditorVerdict,
    reason: reasonParts.join(' · '),
  };
}

export interface CompoundingMilestoneRow {
  stage: number;
  targetEquityIdr: number;
  adaptiveLot: number;
  aPlusLot: number;
  riskPerSlIdr: number;
  riskPct: number;
  status: 'REACHED' | 'ACTIVE' | 'UPCOMING';
  estTradesToStage: number;
}

export function buildCompoundingRoadmap(params: {
  currentEquityIdr: number;
  manualBaseBalanceIdr?: number;
  plan: CompoundingPlanConfig;
  effectiveSlUsd: number;
  usdIdrRate: number;
  avgRewardUsd?: number;
  meja5Params: Meja5RiskTeamParams;
}): {
  progressPct: number;
  currentStageIndex: number;
  nextMilestoneIdr: number;
  rows: CompoundingMilestoneRow[];
} {
  const manualBaseIdr =
    Number.isFinite(params.manualBaseBalanceIdr) && Number(params.manualBaseBalanceIdr) > 0
      ? Math.max(10_000, Math.round(Number(params.manualBaseBalanceIdr)))
      : Math.max(10_000, Math.round(params.plan.startingCapitalIdr || 150_000));
  const safeEquity = Math.max(10_000, Math.round(params.currentEquityIdr || manualBaseIdr));
  const target = Math.max(1_000_000, params.plan.targetCapitalIdr);
  const milestones = COMPOUNDING_MILESTONES_IDR.filter((m) => m <= target);
  if (milestones[milestones.length - 1] !== target) {
    milestones.push(target);
  }
  const avgRewardUsd = Math.max(2.0, Number(params.avgRewardUsd) || params.effectiveSlUsd * 1.35);
  let activeAssigned = false;
  let currentStageIndex = 0;
  let nextMilestoneIdr = target;

  const rows: CompoundingMilestoneRow[] = milestones.map((milestone, idx) => {
    const baseEval = computeAdaptiveCompoundingLot({
      equityIdr: milestone,
      manualBaseBalanceIdr: manualBaseIdr,
      plan: params.plan,
      effectiveSlUsd: params.effectiveSlUsd,
      usdIdrRate: params.usdIdrRate,
      setupGrade: 'A',
      meja5Params: params.meja5Params,
    });
    const aPlusEval = computeAdaptiveCompoundingLot({
      equityIdr: milestone,
      manualBaseBalanceIdr: manualBaseIdr,
      plan: params.plan,
      effectiveSlUsd: params.effectiveSlUsd,
      usdIdrRate: params.usdIdrRate,
      setupGrade: 'A+',
      meja5Params: params.meja5Params,
    });

    let status: 'REACHED' | 'ACTIVE' | 'UPCOMING' = 'UPCOMING';
    if (safeEquity >= milestone) {
      status = 'REACHED';
      currentStageIndex = idx + 1;
    } else if (!activeAssigned) {
      status = 'ACTIVE';
      activeAssigned = true;
      nextMilestoneIdr = milestone;
    }

    const prevBaseline = idx === 0 ? Math.min(safeEquity, params.plan.startingCapitalIdr) : milestones[idx - 1];
    const startForCalc = status === 'ACTIVE' ? safeEquity : prevBaseline;
    const gapIdr = Math.max(0, milestone - startForCalc);
    const workingLot = Math.max(0.01, baseEval.finalLot);
    const estWinIdrPerTrade = Math.max(10_000, workingLot * 100 * avgRewardUsd * (params.usdIdrRate || 15_850));
    const estTradesToStage = gapIdr <= 0 ? 0 : Math.max(1, Math.ceil(gapIdr / estWinIdrPerTrade));

    return {
      stage: idx + 1,
      targetEquityIdr: milestone,
      adaptiveLot: baseEval.finalLot,
      aPlusLot: aPlusEval.finalLot,
      riskPerSlIdr: baseEval.estimatedRiskIdr,
      riskPct: baseEval.estimatedRiskPct,
      status,
      estTradesToStage,
    };
  });

  const progressPct = Number(Math.min(100, Math.max(0, (safeEquity / target) * 100)).toFixed(2));
  return {
    progressPct,
    currentStageIndex,
    nextMilestoneIdr,
    rows,
  };
}

function clampAndStepField(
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

export function sanitizeSessionParam(
  raw: unknown,
  base: SessionOcoParams = FACTORY_SESSION_PARAM
): SessionOcoParams {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw
    : {}) as Partial<SessionOcoParams>;
  return {
    adxH4: clampAndStepField(src.adxH4, base.adxH4 ?? FACTORY_SESSION_PARAM.adxH4, 0, 100, 100, 0),
    adxH1: clampAndStepField(src.adxH1, base.adxH1 ?? FACTORY_SESSION_PARAM.adxH1, 0, 100, 100, 0),
    adxM30: clampAndStepField(src.adxM30, base.adxM30 ?? FACTORY_SESSION_PARAM.adxM30, 0, 100, 100, 0),
    adxM15: clampAndStepField(src.adxM15, base.adxM15 ?? FACTORY_SESSION_PARAM.adxM15, 0, 100, 100, 0),
    adxM5: clampAndStepField(src.adxM5, base.adxM5 ?? FACTORY_SESSION_PARAM.adxM5, 0, 100, 100, 0),
    adxM1: clampAndStepField(src.adxM1, base.adxM1 ?? FACTORY_SESSION_PARAM.adxM1, 0, 100, 100, 0),
    diffH4: clampAndStepField(src.diffH4, base.diffH4 ?? FACTORY_SESSION_PARAM.diffH4, 0.5, 8.0, 7.5, 1),
    diffH1: clampAndStepField(src.diffH1, base.diffH1 ?? FACTORY_SESSION_PARAM.diffH1, 0.5, 8.0, 7.5, 1),
    diffM30: clampAndStepField(src.diffM30, base.diffM30 ?? FACTORY_SESSION_PARAM.diffM30, 0.5, 8.0, 7.5, 1),
    diffM15: clampAndStepField(src.diffM15, base.diffM15 ?? FACTORY_SESSION_PARAM.diffM15, 0.5, 8.0, 7.5, 1),
    diffM5: clampAndStepField(src.diffM5, base.diffM5 ?? FACTORY_SESSION_PARAM.diffM5, 0.5, 8.0, 7.5, 1),
    diffM1: clampAndStepField(src.diffM1, base.diffM1 ?? FACTORY_SESSION_PARAM.diffM1, 0.5, 8.0, 7.5, 1),
    minScore: clampAndStepField(src.minScore, base.minScore ?? FACTORY_SESSION_PARAM.minScore, 40, 100, 60, 0),
    atrMult: clampAndStepField(src.atrMult, base.atrMult ?? FACTORY_SESSION_PARAM.atrMult, 0.8, 2.0, 1.2, 1),
  };
}

export function sanitizeAllSessionParams(
  raw: unknown,
  defaultParams: AllSessionOcoParams = DEFAULT_ALL_SESSION_PARAMS
): AllSessionOcoParams {
  const safeDefault: AllSessionOcoParams = {
    Asia: sanitizeSessionParam(defaultParams?.Asia, DEFAULT_ALL_SESSION_PARAMS.Asia),
    London: sanitizeSessionParam(defaultParams?.London, DEFAULT_ALL_SESSION_PARAMS.London),
    NewYork: sanitizeSessionParam(defaultParams?.NewYork, DEFAULT_ALL_SESSION_PARAMS.NewYork),
  };
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw
    : {}) as Partial<AllSessionOcoParams> & { NY?: unknown };
  return {
    Asia:
      src.Asia && typeof src.Asia === 'object' && !Array.isArray(src.Asia)
        ? sanitizeSessionParam(src.Asia, safeDefault.Asia)
        : { ...safeDefault.Asia },
    London:
      src.London && typeof src.London === 'object' && !Array.isArray(src.London)
        ? sanitizeSessionParam(src.London, safeDefault.London)
        : { ...safeDefault.London },
    NewYork:
      src.NewYork && typeof src.NewYork === 'object' && !Array.isArray(src.NewYork)
        ? sanitizeSessionParam(src.NewYork, safeDefault.NewYork)
        : src.NY && typeof src.NY === 'object' && !Array.isArray(src.NY)
          ? sanitizeSessionParam(src.NY, safeDefault.NewYork)
          : { ...safeDefault.NewYork },
  };
}

export function clampSessionParamsWithStep(
  rawNext: unknown,
  prev: SessionOcoParams
): SessionOcoParams {
  const src = (rawNext && typeof rawNext === 'object' && !Array.isArray(rawNext)
    ? rawNext
    : {}) as Partial<SessionOcoParams>;
  return {
    adxH4: clampAndStepField(src.adxH4, prev.adxH4 ?? FACTORY_SESSION_PARAM.adxH4, 0, 100, 100, 0),
    adxH1: clampAndStepField(src.adxH1, prev.adxH1 ?? FACTORY_SESSION_PARAM.adxH1, 0, 100, 100, 0),
    adxM30: clampAndStepField(src.adxM30, prev.adxM30 ?? FACTORY_SESSION_PARAM.adxM30, 0, 100, 100, 0),
    adxM15: clampAndStepField(src.adxM15, prev.adxM15 ?? FACTORY_SESSION_PARAM.adxM15, 0, 100, 100, 0),
    adxM5: clampAndStepField(src.adxM5, prev.adxM5 ?? FACTORY_SESSION_PARAM.adxM5, 0, 100, 100, 0),
    adxM1: clampAndStepField(src.adxM1, prev.adxM1 ?? FACTORY_SESSION_PARAM.adxM1, 0, 100, 100, 0),
    diffH4: clampAndStepField(src.diffH4, prev.diffH4 ?? FACTORY_SESSION_PARAM.diffH4, 0.5, 8.0, 0.5, 1),
    diffH1: clampAndStepField(src.diffH1, prev.diffH1 ?? FACTORY_SESSION_PARAM.diffH1, 0.5, 8.0, 0.5, 1),
    diffM30: clampAndStepField(src.diffM30, prev.diffM30 ?? FACTORY_SESSION_PARAM.diffM30, 0.5, 8.0, 0.5, 1),
    diffM15: clampAndStepField(src.diffM15, prev.diffM15 ?? FACTORY_SESSION_PARAM.diffM15, 0.5, 8.0, 0.5, 1),
    diffM5: clampAndStepField(src.diffM5, prev.diffM5 ?? FACTORY_SESSION_PARAM.diffM5, 0.5, 8.0, 0.5, 1),
    diffM1: clampAndStepField(src.diffM1, prev.diffM1 ?? FACTORY_SESSION_PARAM.diffM1, 0.5, 8.0, 0.5, 1),
    minScore: clampAndStepField(src.minScore, prev.minScore ?? FACTORY_SESSION_PARAM.minScore, 40, 100, 10, 0),
    atrMult: clampAndStepField(src.atrMult, prev.atrMult ?? FACTORY_SESSION_PARAM.atrMult, 0.8, 2.0, 0.1, 1),
  };
}

export function getDefaultAiAuditorState(
  defaultParams: AllSessionOcoParams = DEFAULT_ALL_SESSION_PARAMS
): AiAuditorState {
  const safeDefault = sanitizeAllSessionParams(defaultParams, DEFAULT_ALL_SESSION_PARAMS);
  return {
    aiModel: 'gemini-4-hydrogen',
    currentParams: {
      Asia: { ...safeDefault.Asia },
      London: { ...safeDefault.London },
      NewYork: { ...safeDefault.NewYork },
    },
    previousParams: {
      Asia: { ...safeDefault.Asia },
      London: { ...safeDefault.London },
      NewYork: { ...safeDefault.NewYork },
    },
    reasoning: '',
    lastAuditAt: '',
    lastAuditedClosedCount: 0,
    // KRITIS: Default factory TIDAK boleh diberi timestamp sekarang agar tidak pernah menimpa
    // parameter ADX multi-TF yang sudah tersimpan di server atau Firebase saat tab baru dibuka!
    updatedAt: '',
  };
}

export function normalizeAiAuditorState(
  raw: unknown,
  defaultParams: AllSessionOcoParams = DEFAULT_ALL_SESSION_PARAMS
): AiAuditorState {
  const safeTemplate = sanitizeAllSessionParams(defaultParams, DEFAULT_ALL_SESSION_PARAMS);
  const fallback = getDefaultAiAuditorState(safeTemplate);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback;
  const obj = raw as Record<string, unknown>;
  const closedCount = Number(obj.lastAuditedClosedCount);

  const rawCurrent =
    obj.currentParams && typeof obj.currentParams === 'object' && !Array.isArray(obj.currentParams)
      ? (obj.currentParams as Partial<AllSessionOcoParams> & { NY?: Partial<SessionOcoParams> })
      : {};
  const mergedCurrent: AllSessionOcoParams = {
    Asia: {
      ...safeTemplate.Asia,
      ...(rawCurrent.Asia && typeof rawCurrent.Asia === 'object' && !Array.isArray(rawCurrent.Asia)
        ? rawCurrent.Asia
        : {}),
    },
    London: {
      ...safeTemplate.London,
      ...(rawCurrent.London && typeof rawCurrent.London === 'object' && !Array.isArray(rawCurrent.London)
        ? rawCurrent.London
        : {}),
    },
    NewYork: {
      ...safeTemplate.NewYork,
      ...((rawCurrent.NewYork && typeof rawCurrent.NewYork === 'object' && !Array.isArray(rawCurrent.NewYork)
        ? rawCurrent.NewYork
        : rawCurrent.NY && typeof rawCurrent.NY === 'object' && !Array.isArray(rawCurrent.NY)
          ? rawCurrent.NY
          : {}) as Partial<SessionOcoParams>),
    },
  };
  const currentParams = sanitizeAllSessionParams(mergedCurrent, safeTemplate);

  const rawPrevious: Partial<AllSessionOcoParams> & { NY?: Partial<SessionOcoParams> } =
    obj.previousParams && typeof obj.previousParams === 'object' && !Array.isArray(obj.previousParams)
      ? (obj.previousParams as Partial<AllSessionOcoParams> & { NY?: Partial<SessionOcoParams> })
      : currentParams;
  const mergedPrevious: AllSessionOcoParams = {
    Asia: {
      ...safeTemplate.Asia,
      ...(rawPrevious.Asia && typeof rawPrevious.Asia === 'object' && !Array.isArray(rawPrevious.Asia)
        ? rawPrevious.Asia
        : {}),
    },
    London: {
      ...safeTemplate.London,
      ...(rawPrevious.London && typeof rawPrevious.London === 'object' && !Array.isArray(rawPrevious.London)
        ? rawPrevious.London
        : {}),
    },
    NewYork: {
      ...safeTemplate.NewYork,
      ...((rawPrevious.NewYork && typeof rawPrevious.NewYork === 'object' && !Array.isArray(rawPrevious.NewYork)
        ? rawPrevious.NewYork
        : rawPrevious.NY && typeof rawPrevious.NY === 'object' && !Array.isArray(rawPrevious.NY)
          ? rawPrevious.NY
          : {}) as Partial<SessionOcoParams>),
    },
  };
  const previousParams = sanitizeAllSessionParams(mergedPrevious, safeTemplate);

  const sessionOrderModes =
    obj.sessionOrderModes && typeof obj.sessionOrderModes === 'object' && !Array.isArray(obj.sessionOrderModes)
      ? sanitizeAllSessionOrderModes(obj.sessionOrderModes)
      : undefined;
  const sessionAdxOperators =
    obj.sessionAdxOperators && typeof obj.sessionAdxOperators === 'object' && !Array.isArray(obj.sessionAdxOperators)
      ? sanitizeAllSessionAdxOperators(obj.sessionAdxOperators)
      : undefined;
  const sessionBiasMandates =
    obj.sessionBiasMandates && typeof obj.sessionBiasMandates === 'object' && !Array.isArray(obj.sessionBiasMandates)
      ? sanitizeAllSessionBiasMandates(obj.sessionBiasMandates)
      : undefined;
  const sessionBiasPredictions =
    obj.sessionBiasPredictions &&
    typeof obj.sessionBiasPredictions === 'object' &&
    !Array.isArray(obj.sessionBiasPredictions)
      ? sanitizeAllSessionBiasPredictions(obj.sessionBiasPredictions)
      : undefined;
  const auditorLessons = Array.isArray(obj.auditorLessons)
    ? (obj.auditorLessons as AuditorLesson[])
        .filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id.trim().length > 0)
        .slice(0, 20)
    : undefined;

  const lastAuditAt = typeof obj.lastAuditAt === 'string' ? obj.lastAuditAt.slice(0, 64) : '';
  const rawUpdatedAt = typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt.trim().slice(0, 64) : '';
  // Jika belum ada lastAuditAt maupun updatedAt valid, biarkan '' agar tidak mengaku lebih baru dari cloud/server
  const safeUpdatedAt = rawUpdatedAt || lastAuditAt || '';

  return {
    aiModel: sanitizeAuditorModel(obj.aiModel),
    currentParams,
    previousParams,
    ...(sessionOrderModes ? { sessionOrderModes } : {}),
    ...(sessionAdxOperators ? { sessionAdxOperators } : {}),
    ...(sessionBiasMandates ? { sessionBiasMandates } : {}),
    ...(sessionBiasPredictions ? { sessionBiasPredictions } : {}),
    ...(auditorLessons ? { auditorLessons } : {}),
    reasoning: typeof obj.reasoning === 'string' ? obj.reasoning.slice(0, 500) : '',
    lastAuditAt,
    lastAuditedClosedCount:
      Number.isFinite(closedCount) && closedCount >= 0 ? Math.floor(closedCount) : 0,
    updatedAt: safeUpdatedAt,
  };
}

export function getStoredAiAuditorState(): AiAuditorState {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_AUDITOR_STATE);
    if (!raw) return getDefaultAiAuditorState();
    return normalizeAiAuditorState(JSON.parse(raw));
  } catch {
    return getDefaultAiAuditorState();
  }
}

export function saveStoredAiAuditorState(state: AiAuditorState): void {
  try {
    localStorage.setItem(STORAGE_KEYS.AI_AUDITOR_STATE, JSON.stringify(state));
  } catch {
    // Ignore storage error
  }
}

export function getStoredAuditorDirective(): AuditorDirective | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_AUDITOR_DIRECTIVE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuditorDirective>;
    if (!parsed || typeof parsed !== 'object' || !parsed.id) return null;
    const now = Date.now();
    const action = parsed.action === 'COOLDOWN' ? 'COOLDOWN' : 'UPDATE_RULES';
    const cooldownMinutes =
      action === 'COOLDOWN'
        ? Math.min(5, Math.max(1, Math.round(Number(parsed.cooldownMinutes) || 3)))
        : 0;
    const rawUntil = Number(parsed.cooldownUntil) || 0;
    const cooldownUntil =
      action === 'COOLDOWN' && rawUntil > now
        ? Math.min(now + 5 * 60 * 1000, rawUntil)
        : 0;
    return {
      id: String(parsed.id),
      action,
      cooldownMinutes,
      cooldownUntil,
      issuedAt: typeof parsed.issuedAt === 'string' ? parsed.issuedAt : '',
      reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning : '',
      ocoMessage: typeof parsed.ocoMessage === 'string' ? parsed.ocoMessage : '',
      flipMessage: typeof parsed.flipMessage === 'string' ? parsed.flipMessage : '',
      deskDirectives:
        parsed.deskDirectives && typeof parsed.deskDirectives === 'object'
          ? sanitizeDeskDirectivesMap(parsed.deskDirectives)
          : undefined,
      teamDeskParams:
        parsed.teamDeskParams && typeof parsed.teamDeskParams === 'object'
          ? sanitizeTeamDeskParameters(parsed.teamDeskParams)
          : undefined,
      affectedDesks: Array.isArray(parsed.affectedDesks)
        ? (parsed.affectedDesks.filter((d): d is TeamDeskId => isValidTeamDeskId(d)) as TeamDeskId[])
        : undefined,
      retroEvaluation:
        parsed.retroEvaluation && typeof parsed.retroEvaluation === 'object'
          ? sanitizeRetroEvaluation(parsed.retroEvaluation) ?? undefined
          : undefined,
      orderModes:
        parsed.orderModes && typeof parsed.orderModes === 'object'
          ? sanitizeAllSessionOrderModes(parsed.orderModes)
          : undefined,
      adxOperators:
        parsed.adxOperators && typeof parsed.adxOperators === 'object'
          ? sanitizeAllSessionAdxOperators(parsed.adxOperators)
          : undefined,
      biasMandates:
        parsed.biasMandates && typeof parsed.biasMandates === 'object'
          ? sanitizeAllSessionBiasMandates(parsed.biasMandates)
          : undefined,
      tradesEvaluated: typeof parsed.tradesEvaluated === 'number' ? parsed.tradesEvaluated : undefined,
      mistakeAnalysis: typeof parsed.mistakeAnalysis === 'string' ? parsed.mistakeAnalysis : undefined,
      learnedRule: typeof parsed.learnedRule === 'string' ? parsed.learnedRule : undefined,
      prevAdjustmentVerdict:
        parsed.prevAdjustmentVerdict === 'IMPROVED' ||
        parsed.prevAdjustmentVerdict === 'REPEATED_MISTAKE' ||
        parsed.prevAdjustmentVerdict === 'NEUTRAL' ||
        parsed.prevAdjustmentVerdict === 'INITIAL'
          ? parsed.prevAdjustmentVerdict
          : undefined,
      lessonEntry:
        parsed.lessonEntry && typeof parsed.lessonEntry === 'object'
          ? (parsed.lessonEntry as AuditorLesson)
          : undefined,
    };
  } catch {
    return null;
  }
}

export function saveStoredAuditorDirective(directive: AuditorDirective | null): void {
  try {
    if (!directive) {
      localStorage.removeItem(STORAGE_KEYS.AI_AUDITOR_DIRECTIVE);
      return;
    }
    localStorage.setItem(STORAGE_KEYS.AI_AUDITOR_DIRECTIVE, JSON.stringify(directive));
  } catch {
    // Ignore storage error
  }
}

export function getStoredSessionOrderModes(): AllSessionOrderModes {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_AUDITOR_ORDER_MODES);
    if (!raw) return { ...DEFAULT_ALL_SESSION_ORDER_MODES };
    return sanitizeAllSessionOrderModes(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ALL_SESSION_ORDER_MODES };
  }
}

export function saveStoredSessionOrderModes(modes: AllSessionOrderModes): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.AI_AUDITOR_ORDER_MODES,
      JSON.stringify(sanitizeAllSessionOrderModes(modes))
    );
  } catch {
    // Ignore storage error
  }
}

export function getStoredSessionAdxOperators(): AllSessionAdxOperators {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_AUDITOR_ADX_OPERATORS);
    if (!raw) return { ...DEFAULT_ALL_SESSION_ADX_OPERATORS };
    return sanitizeAllSessionAdxOperators(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ALL_SESSION_ADX_OPERATORS };
  }
}

export function saveStoredSessionAdxOperators(ops: AllSessionAdxOperators): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.AI_AUDITOR_ADX_OPERATORS,
      JSON.stringify(sanitizeAllSessionAdxOperators(ops))
    );
  } catch {
    // Ignore storage error
  }
}

export function getStoredSessionBiasMandates(): AllSessionBiasMandates {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_AUDITOR_BIAS_MANDATES);
    if (!raw) return { ...DEFAULT_ALL_SESSION_BIAS_MANDATES };
    return enforceActiveSessionBiasMandates(sanitizeAllSessionBiasMandates(JSON.parse(raw)));
  } catch {
    return { ...DEFAULT_ALL_SESSION_BIAS_MANDATES };
  }
}

export function saveStoredSessionBiasMandates(mandates: AllSessionBiasMandates): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.AI_AUDITOR_BIAS_MANDATES,
      JSON.stringify(enforceActiveSessionBiasMandates(sanitizeAllSessionBiasMandates(mandates)))
    );
  } catch {
    // Ignore storage error
  }
}

export function getStoredSessionBiasPredictions(): AllSessionBiasPredictions {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_AUDITOR_BIAS_PREDICTIONS);
    if (!raw) return getDefaultSessionBiasPredictions();
    return sanitizeAllSessionBiasPredictions(JSON.parse(raw));
  } catch {
    return getDefaultSessionBiasPredictions();
  }
}

export function saveStoredSessionBiasPredictions(predictions: AllSessionBiasPredictions): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.AI_AUDITOR_BIAS_PREDICTIONS,
      JSON.stringify(sanitizeAllSessionBiasPredictions(predictions))
    );
  } catch {
    // Ignore storage error
  }
}

export function getStoredAuditorLessons(): AuditorLesson[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_AUDITOR_LESSONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object' && typeof item.id === 'string')
      .slice(0, 20) as AuditorLesson[];
  } catch {
    return [];
  }
}

export function saveStoredAuditorLessons(lessons: AuditorLesson[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.AI_AUDITOR_LESSONS, JSON.stringify(lessons.slice(0, 20)));
  } catch {
    // Ignore storage error
  }
}

// ==========================================
// ALL-TEAM LEARNING (MEJA 1-6) DEFAULTS & SANITIZERS
// ==========================================

export const TEAM_DESK_IDS: TeamDeskId[] = [
  'MEJA_1',
  'MEJA_2',
  'MEJA_3',
  'MEJA_4',
  'MEJA_5',
  'MEJA_6',
];

export const TEAM_DESK_LABELS: Record<TeamLessonDeskScope, string> = {
  ALL: 'Semua Tim',
  MEJA_1: 'Meja 1 (OCO)',
  MEJA_2: 'Meja 2 (BUY)',
  MEJA_3: 'Meja 3 (SELL)',
  MEJA_4: 'Meja 4 (FLIP)',
  MEJA_5: 'Meja 5 (Bridge & Risk)',
  MEJA_6: 'Meja 6 (Jurnal & Cleaner)',
};

export const DEFAULT_TEAM_DESK_PARAMETERS: TeamDeskParameters = {
  meja1Oco: {
    limitLegMult: 1.0,
    stopLegMult: 1.0,
    swingSnapEnabled: true,
    wickBufferUsd: 0.3,
    reanchorThresholdUsd: 1.5,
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
    beHoldMinAdx: 24,
    beHoldMinDiDiff: 3.5,
    beTrailAuthorityMode: 'PATIENT_HOLD',
  },
  meja3Sell: {
    slScaleMult: 0.75,
    stepTrailUsd: 1.5,
    beLockBufferUsd: 0.8,
    beTriggerAtrMult: 0.45,
    trailLockFactor: 0.4,
    cutLossDelaySec: 180,
    cautionMode: 'NORMAL',
    partialTpEnabled: true,
    partialTpRMult: 1.2,
    dynamicAdxTrailEnabled: true,
    expansionTrailMult: 1.45,
    exhaustionTrailMult: 0.55,
    minBeHoldSec: 180,
    beHoldMinAdx: 24,
    beHoldMinDiDiff: 4.0,
    beTrailAuthorityMode: 'PATIENT_HOLD',
  },
  meja4Flip: {
    flipEnabled: true,
    minReversalScore: 60,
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

export const DEFAULT_SL_RISK_DIRECTIVES: SlRiskDirectivesMap = {
  meja2Buy: {
    slMinusDirective: 'SL- adaptif M1 x1.00 ($2.50–$9.00/oz) · cut-loss otomatis 180s bila minus.',
    slBeDirective: 'Smart BE aktif di 0.45x ATR M1 (+buffer $0.00) setelah Gerbang Sabar 90s.',
    slPlusDirective: 'Trailing SL+ Step $1.50 (kunci 40%) · longgar saat ekspansi, rapat saat jenuh.',
    rationale: 'Baseline awal Meja 2 BUY menunggu sampel data profit & loss terbaru.',
  },
  meja3Sell: {
    slMinusDirective: 'SL- adaptif M1 x0.75 ($2.50–$9.00/oz) · cut-loss otomatis 180s bila minus.',
    slBeDirective: 'Smart BE aktif di 0.45x ATR M1 (+buffer $0.80) setelah Gerbang Sabar 180s.',
    slPlusDirective: 'Trailing SL+ Step $1.50 (kunci 40%) · longgar saat ekspansi, rapat saat jenuh.',
    rationale: 'Parameter Meja 3 SELL diperketat berdasarkan evaluasi data live sesi Asia.',
  },
};

export const DEFAULT_DESK_DIRECTIVES: DeskDirectivesMap = {
  meja1: 'Pasang OCO searah bias 6-TF (atau Override AI Auditor dari FLIP) + struktur HH/HL/LH/LL & zona SBR/RBS/RBR.',
  meja2: 'BUY disiplin: SL Adaptif M1, Sabar BE/Trail (waktu+ADX+DI_Diff), Partial TP 50%.',
  meja3: 'SELL disiplin: SL Adaptif M1, Sabar BE/Trail (waktu+ADX+DI_Diff), Partial TP 50%.',
  meja4: 'Down-Top M1->H4 + CHoCH/BOS MSS, Sweep, atau Exhaustion Pullback: ikuti momentum M1-M15 -> validasi Meja 7 -> Meja 1 OCO / FLIP.',
  meja5: 'Hitung Lot Adaptif Compounding berbasis Saldo Exness Live, Risk Cap & AI Boost Setup A+ maks 2.0x.',
  meja6:
    'Tarik berita Forex Factory (CNY/GBP/USD Medium & High) tiap 15m -> lapor AI Indicator, bersihkan pending 4M, & sinkronkan deal Exness.',
};

export const DEFAULT_TEAM_TELEMETRY: TeamMistakeTelemetry = {
  meja1: {
    ocoPlaced: 0,
    rollbackCount: 0,
    biasConflictBlocks: 0,
    quickLossUnder3m: 0,
    ocoLossCount: 0,
    ocoWinCount: 0,
    reanchorCount: 0,
    swingSnapPlaced: 0,
  },
  meja2: {
    totalTrades: 0,
    winCount: 0,
    beCount: 0,
    lossCount: 0,
    winRatePct: 0,
    cutLossMinusCount: 0,
    netPnlIdr: 0,
    partialTpCount: 0,
    avgRunnerCapturePct: 0,
  },
  meja3: {
    totalTrades: 0,
    winCount: 0,
    beCount: 0,
    lossCount: 0,
    winRatePct: 0,
    cutLossMinusCount: 0,
    netPnlIdr: 0,
    partialTpCount: 0,
    avgRunnerCapturePct: 0,
  },
  meja4: {
    flipExecuted: 0,
    flipWinCount: 0,
    flipLossCount: 0,
    flipBlockedNoReversal: 0,
    consecutiveFlipCount: 0,
    netPnlIdr: 0,
  },
  meja5: {
    spreadBlockCount: 0,
    maxObservedSpreadUsd: 0,
    avgObservedSpreadUsd: 0,
    brokerErrorCount: 0,
    currentLossStreak: 0,
  },
  meja6: {
    expiredPendingCount: 0,
    preFillCancelCount: 0,
    reanalyzeCycles: 0,
  },
  updatedAt: '',
};

export function isValidTeamDeskId(raw: unknown): raw is TeamDeskId {
  return (
    raw === 'MEJA_1' ||
    raw === 'MEJA_2' ||
    raw === 'MEJA_3' ||
    raw === 'MEJA_4' ||
    raw === 'MEJA_5' ||
    raw === 'MEJA_6'
  );
}

function clampNum(raw: unknown, fallback: number, min: number, max: number, decimals = 2): number {
  const fbNum = Number(fallback);
  const safeFb = Number.isFinite(fbNum) ? Math.max(min, Math.min(max, fbNum)) : min;
  const n = Number(raw);
  const base = Number.isFinite(n) ? n : safeFb;
  const c = Math.max(min, Math.min(max, base));
  const f = Math.pow(10, decimals);
  return Math.round(c * f) / f;
}

function sanitizeCautionMode(raw: unknown, fallback: DeskCautionMode = 'NORMAL'): DeskCautionMode {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'DEFENSIVE' || s === 'PAUSE_SIDE' || s === 'NORMAL') return s;
  return fallback;
}

function sanitizePreFillStrictness(
  raw: unknown,
  fallback: PreFillStrictness = 'STANDARD'
): PreFillStrictness {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'STRICT' || s === 'RELAXED' || s === 'STANDARD') return s;
  return fallback;
}

function sanitizeBeTrailAuthorityMode(
  raw: unknown,
  fallback: BeTrailAuthorityMode = 'PATIENT_HOLD'
): BeTrailAuthorityMode {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'PATIENT_HOLD' || s === 'BALANCED' || s === 'PROTECT_FAST') return s;
  return fallback;
}

function sanitizeAdaptiveLotAuthority(
  raw: unknown,
  fallback: AdaptiveLotAuthorityMode = 'BOOST_A_PLUS'
): AdaptiveLotAuthorityMode {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'AUTO_COMPOUND' || s === 'CONSERVATIVE' || s === 'BOOST_A_PLUS') return s;
  return fallback;
}

function sanitizeStructureAnchorPriority(
  raw: unknown,
  fallback: StructureAnchorPriority = 'ZONE_FIRST'
): StructureAnchorPriority {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'ZONE_FIRST' || s === 'SWING_FIRST' || s === 'CONFLUENCE_ONLY') return s;
  return fallback;
}

export function sanitizeSessionBiasFilterMode(
  raw: unknown,
  fallback: SessionBiasFilterMode = 'AI_ADAPTIVE'
): SessionBiasFilterMode {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'AI_ADAPTIVE' || s === 'STRICT_STRUCTURE' || s === 'MANUAL_PASSTHROUGH') return s;
  return fallback;
}

export function sanitizeTeamDeskParameters(
  raw: unknown,
  fallback: TeamDeskParameters = DEFAULT_TEAM_DESK_PARAMETERS
): TeamDeskParameters {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, any>;
  const m1 = src.meja1Oco && typeof src.meja1Oco === 'object' ? src.meja1Oco : {};
  const m2 = src.meja2Buy && typeof src.meja2Buy === 'object' ? src.meja2Buy : {};
  const m3 = src.meja3Sell && typeof src.meja3Sell === 'object' ? src.meja3Sell : {};
  const m4 = src.meja4Flip && typeof src.meja4Flip === 'object' ? src.meja4Flip : {};
  const m5 = src.meja5Risk && typeof src.meja5Risk === 'object' ? src.meja5Risk : {};
  const m6 = src.meja6Cleaner && typeof src.meja6Cleaner === 'object' ? src.meja6Cleaner : {};
  const rawAtrGuard = Number(m5.volatilityGuardAtrMax);
  const safeAtrGuard =
    Number.isFinite(rawAtrGuard) && rawAtrGuard > 0
      ? clampNum(rawAtrGuard, 0, 6.0, 20.0, 1)
      : 0;

  return {
    meja1Oco: {
      limitLegMult: clampNum(m1.limitLegMult, fallback.meja1Oco.limitLegMult, 0.6, 1.5, 2),
      stopLegMult: clampNum(m1.stopLegMult, fallback.meja1Oco.stopLegMult, 0.6, 1.5, 2),
      swingSnapEnabled:
        typeof m1.swingSnapEnabled === 'boolean'
          ? m1.swingSnapEnabled
          : fallback.meja1Oco.swingSnapEnabled,
      wickBufferUsd: clampNum(m1.wickBufferUsd, fallback.meja1Oco.wickBufferUsd, 0.15, 0.8, 2),
      reanchorThresholdUsd: clampNum(
        m1.reanchorThresholdUsd,
        fallback.meja1Oco.reanchorThresholdUsd,
        1.5,
        3.0,
        2
      ),
      structureAnchorPriority: sanitizeStructureAnchorPriority(
        m1.structureAnchorPriority,
        fallback.meja1Oco.structureAnchorPriority
      ),
      structureZoneBufferUsd: clampNum(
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
      sessionBiasFilterMode: sanitizeSessionBiasFilterMode(
        m1.sessionBiasFilterMode,
        fallback.meja1Oco.sessionBiasFilterMode ?? 'AI_ADAPTIVE'
      ),
    },
    meja2Buy: {
      slScaleMult: clampNum(m2.slScaleMult, fallback.meja2Buy.slScaleMult, 0.7, 1.4, 2),
      stepTrailUsd: clampNum(m2.stepTrailUsd, fallback.meja2Buy.stepTrailUsd, 0.8, 3.0, 2),
      beLockBufferUsd: clampNum(m2.beLockBufferUsd, fallback.meja2Buy.beLockBufferUsd, 0.0, 0.8, 2),
      beTriggerAtrMult: clampNum(
        m2.beTriggerAtrMult,
        fallback.meja2Buy.beTriggerAtrMult ?? 0.45,
        0.3,
        0.9,
        2
      ),
      trailLockFactor: clampNum(
        m2.trailLockFactor,
        fallback.meja2Buy.trailLockFactor ?? 0.4,
        0.25,
        0.65,
        2
      ),
      cutLossDelaySec: Math.round(
        clampNum(m2.cutLossDelaySec, fallback.meja2Buy.cutLossDelaySec, 90, 300, 0)
      ),
      cautionMode: sanitizeCautionMode(m2.cautionMode, fallback.meja2Buy.cautionMode),
      partialTpEnabled:
        typeof m2.partialTpEnabled === 'boolean'
          ? m2.partialTpEnabled
          : fallback.meja2Buy.partialTpEnabled,
      partialTpRMult: clampNum(m2.partialTpRMult, fallback.meja2Buy.partialTpRMult, 0.8, 2.0, 2),
      dynamicAdxTrailEnabled:
        typeof m2.dynamicAdxTrailEnabled === 'boolean'
          ? m2.dynamicAdxTrailEnabled
          : fallback.meja2Buy.dynamicAdxTrailEnabled,
      expansionTrailMult: clampNum(
        m2.expansionTrailMult,
        fallback.meja2Buy.expansionTrailMult,
        1.1,
        2.0,
        2
      ),
      exhaustionTrailMult: clampNum(
        m2.exhaustionTrailMult,
        fallback.meja2Buy.exhaustionTrailMult,
        0.35,
        0.8,
        2
      ),
      minBeHoldSec: Math.round(clampNum(m2.minBeHoldSec, fallback.meja2Buy.minBeHoldSec, 30, 300, 0)),
      beHoldMinAdx: clampNum(m2.beHoldMinAdx, fallback.meja2Buy.beHoldMinAdx, 18, 35, 1),
      beHoldMinDiDiff: clampNum(m2.beHoldMinDiDiff, fallback.meja2Buy.beHoldMinDiDiff, 2.0, 8.0, 1),
      beTrailAuthorityMode: sanitizeBeTrailAuthorityMode(
        m2.beTrailAuthorityMode,
        fallback.meja2Buy.beTrailAuthorityMode
      ),
    },
    meja3Sell: {
      slScaleMult: clampNum(m3.slScaleMult, fallback.meja3Sell.slScaleMult, 0.7, 1.4, 2),
      stepTrailUsd: clampNum(m3.stepTrailUsd, fallback.meja3Sell.stepTrailUsd, 0.8, 3.0, 2),
      beLockBufferUsd: clampNum(m3.beLockBufferUsd, fallback.meja3Sell.beLockBufferUsd, 0.0, 0.8, 2),
      beTriggerAtrMult: clampNum(
        m3.beTriggerAtrMult,
        fallback.meja3Sell.beTriggerAtrMult ?? 0.45,
        0.3,
        0.9,
        2
      ),
      trailLockFactor: clampNum(
        m3.trailLockFactor,
        fallback.meja3Sell.trailLockFactor ?? 0.4,
        0.25,
        0.65,
        2
      ),
      cutLossDelaySec: Math.round(
        clampNum(m3.cutLossDelaySec, fallback.meja3Sell.cutLossDelaySec, 90, 300, 0)
      ),
      cautionMode: sanitizeCautionMode(m3.cautionMode, fallback.meja3Sell.cautionMode),
      partialTpEnabled:
        typeof m3.partialTpEnabled === 'boolean'
          ? m3.partialTpEnabled
          : fallback.meja3Sell.partialTpEnabled,
      partialTpRMult: clampNum(m3.partialTpRMult, fallback.meja3Sell.partialTpRMult, 0.8, 2.0, 2),
      dynamicAdxTrailEnabled:
        typeof m3.dynamicAdxTrailEnabled === 'boolean'
          ? m3.dynamicAdxTrailEnabled
          : fallback.meja3Sell.dynamicAdxTrailEnabled,
      expansionTrailMult: clampNum(
        m3.expansionTrailMult,
        fallback.meja3Sell.expansionTrailMult,
        1.1,
        2.0,
        2
      ),
      exhaustionTrailMult: clampNum(
        m3.exhaustionTrailMult,
        fallback.meja3Sell.exhaustionTrailMult,
        0.35,
        0.8,
        2
      ),
      minBeHoldSec: Math.round(clampNum(m3.minBeHoldSec, fallback.meja3Sell.minBeHoldSec, 30, 300, 0)),
      beHoldMinAdx: clampNum(m3.beHoldMinAdx, fallback.meja3Sell.beHoldMinAdx, 18, 35, 1),
      beHoldMinDiDiff: clampNum(m3.beHoldMinDiDiff, fallback.meja3Sell.beHoldMinDiDiff, 2.0, 8.0, 1),
      beTrailAuthorityMode: sanitizeBeTrailAuthorityMode(
        m3.beTrailAuthorityMode,
        fallback.meja3Sell.beTrailAuthorityMode
      ),
    },
    meja4Flip: {
      flipEnabled: typeof m4.flipEnabled === 'boolean' ? m4.flipEnabled : fallback.meja4Flip.flipEnabled,
      minReversalScore: Math.round(
        clampNum(m4.minReversalScore, fallback.meja4Flip.minReversalScore, 55, 62, 0)
      ),
      flipSlScaleMult: clampNum(m4.flipSlScaleMult, fallback.meja4Flip.flipSlScaleMult, 0.8, 1.25, 2),
      maxConsecutiveFlips: Math.round(
        clampNum(m4.maxConsecutiveFlips, fallback.meja4Flip.maxConsecutiveFlips, 1, 3, 0)
      ),
    },
    meja5Risk: {
      maxSpreadUsd: clampNum(m5.maxSpreadUsd, fallback.meja5Risk.maxSpreadUsd, 0.35, 1.5, 2),
      lotRiskMultiplier: clampNum(
        m5.lotRiskMultiplier,
        fallback.meja5Risk.lotRiskMultiplier,
        0.5,
        1.0,
        2
      ),
      volatilityGuardAtrMax: safeAtrGuard,
      aPlusLotMultiplier: clampNum(
        m5.aPlusLotMultiplier,
        fallback.meja5Risk.aPlusLotMultiplier,
        1.0,
        2.0,
        2
      ),
      setupQualityMinScore: Math.round(
        clampNum(m5.setupQualityMinScore, fallback.meja5Risk.setupQualityMinScore, 75, 92, 0)
      ),
      adaptiveLotAuthority: sanitizeAdaptiveLotAuthority(
        m5.adaptiveLotAuthority,
        fallback.meja5Risk.adaptiveLotAuthority
      ),
    },
    meja6Cleaner: {
      pendingExpiryMinutes: Math.round(
        clampNum(m6.pendingExpiryMinutes, fallback.meja6Cleaner.pendingExpiryMinutes, 3, 10, 0)
      ),
      reanalyzeDelaySec: Math.round(
        clampNum(m6.reanalyzeDelaySec, fallback.meja6Cleaner.reanalyzeDelaySec, 15, 120, 0)
      ),
      preFillCancelStrictness: sanitizePreFillStrictness(
        m6.preFillCancelStrictness,
        fallback.meja6Cleaner.preFillCancelStrictness
      ),
    },
  };
}

export function sanitizeDeskDirectivesMap(
  raw: unknown,
  fallback: DeskDirectivesMap = DEFAULT_DESK_DIRECTIVES
): DeskDirectivesMap {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown, fb: string) =>
    (typeof v === 'string' && v.trim() ? v.trim() : fb).slice(0, 140);
  return {
    meja1: pick(src.meja1, fallback.meja1),
    meja2: pick(src.meja2, fallback.meja2),
    meja3: pick(src.meja3, fallback.meja3),
    meja4: pick(src.meja4, fallback.meja4),
    meja5: pick(src.meja5, fallback.meja5),
    meja6: pick(src.meja6, fallback.meja6),
  };
}

export function sanitizeSlRiskDirectivesMap(
  raw: unknown,
  fallback: SlRiskDirectivesMap = DEFAULT_SL_RISK_DIRECTIVES
): SlRiskDirectivesMap {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, any>;
  const normSide = (sideRaw: any, fb: SlRiskDirectivesMap['meja2Buy']) => {
    const s = sideRaw && typeof sideRaw === 'object' ? sideRaw : {};
    const pick = (v: unknown, d: string, maxLen = 150) =>
      (typeof v === 'string' && v.trim() ? v.trim() : d).slice(0, maxLen);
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

export function sanitizeTeamLessonRecord(raw: unknown): TeamLessonRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 64) : '';
  const mistakePattern =
    typeof o.mistakePattern === 'string' ? o.mistakePattern.trim().slice(0, 140) : '';
  const correctiveRule =
    typeof o.correctiveRule === 'string' ? o.correctiveRule.trim().slice(0, 180) : '';
  if (!id || !mistakePattern || !correctiveRule) return null;

  const rawDesk = String(o.deskId || 'ALL').trim().toUpperCase();
  const deskId: TeamLessonDeskScope = isValidTeamDeskId(rawDesk) ? rawDesk : 'ALL';
  const rawSess = String(o.session || 'ALL').trim();
  const session: TradingSessionKey | 'ALL' =
    rawSess === 'Asia' || rawSess === 'London' || rawSess === 'NewYork' ? rawSess : 'ALL';
  const rawSev = String(o.severity || 'MEDIUM').trim().toUpperCase();
  const severity: TeamLessonSeverity =
    rawSev === 'HIGH' || rawSev === 'LOW' ? rawSev : 'MEDIUM';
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

export function sanitizeRetroEvaluation(raw: unknown): DirectiveRetroEvaluation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, any>;
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 64) : '';
  if (!id) return null;
  const rawVerdict = String(o.verdict || 'NEUTRAL').trim().toUpperCase();
  const verdict: RetroEvalVerdict =
    rawVerdict === 'EFFECTIVE' || rawVerdict === 'INEFFECTIVE' ? rawVerdict : 'NEUTRAL';
  const normWin = (w: any) => ({
    winRatePct: clampNum(w?.winRatePct, 0, 0, 100, 1),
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
      ? o.improvedDesks.filter((d: unknown): d is TeamDeskId => isValidTeamDeskId(d)).slice(0, 6)
      : [],
    worsenedDesks: Array.isArray(o.worsenedDesks)
      ? o.worsenedDesks.filter((d: unknown): d is TeamDeskId => isValidTeamDeskId(d)).slice(0, 6)
      : [],
    summary: typeof o.summary === 'string' ? o.summary.trim().slice(0, 260) : '',
  };
}

export function getDefaultAiAuditorLearningBundle(): AiAuditorLearningBundle {
  return {
    teamDeskParams: sanitizeTeamDeskParameters(DEFAULT_TEAM_DESK_PARAMETERS),
    deskDirectives: { ...DEFAULT_DESK_DIRECTIVES },
    slRiskDirectives: sanitizeSlRiskDirectivesMap(DEFAULT_SL_RISK_DIRECTIVES),
    teamLessons: [],
    retroEvaluations: [],
    updatedAt: '',
  };
}

export function normalizeAiAuditorLearningBundle(raw: unknown): AiAuditorLearningBundle {
  const fb = getDefaultAiAuditorLearningBundle();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fb;
  const o = raw as Record<string, unknown>;
  const lessons = Array.isArray(o.teamLessons)
    ? o.teamLessons
        .map((item) => sanitizeTeamLessonRecord(item))
        .filter((x): x is TeamLessonRecord => Boolean(x))
        .slice(0, 24)
    : [];
  const retros = Array.isArray(o.retroEvaluations)
    ? o.retroEvaluations
        .map((item) => sanitizeRetroEvaluation(item))
        .filter((x): x is DirectiveRetroEvaluation => Boolean(x))
        .slice(0, 10)
    : [];
  return {
    teamDeskParams: sanitizeTeamDeskParameters(o.teamDeskParams, fb.teamDeskParams),
    deskDirectives: sanitizeDeskDirectivesMap(o.deskDirectives, fb.deskDirectives),
    slRiskDirectives: sanitizeSlRiskDirectivesMap(o.slRiskDirectives, fb.slRiskDirectives),
    teamLessons: lessons,
    retroEvaluations: retros,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt.slice(0, 64) : '',
  };
}

export function getStoredAiAuditorLearningBundle(): AiAuditorLearningBundle {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_AUDITOR_LEARNING_BUNDLE);
    if (!raw) return getDefaultAiAuditorLearningBundle();
    return normalizeAiAuditorLearningBundle(JSON.parse(raw));
  } catch {
    return getDefaultAiAuditorLearningBundle();
  }
}

export function saveStoredAiAuditorLearningBundle(bundle: AiAuditorLearningBundle): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.AI_AUDITOR_LEARNING_BUNDLE,
      JSON.stringify(normalizeAiAuditorLearningBundle(bundle))
    );
  } catch {
    // Ignore storage error
  }
}

/**
 * Recursively strips `undefined` values from objects/arrays before writing to Firestore
 * (Firestore SDK throws an error if any property value is `undefined`).
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

/**
 * Ensures Firestore document IDs match `^[a-zA-Z0-9_\-]+$` (max 64 chars) per firestore.rules.
 */
export function sanitizeFirestoreDocId(rawId: string, prefix = 'TRD-'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (cleaned.length > 0) return cleaned;
  return `${prefix}${Date.now()}`.slice(0, 64);
}

const isTerminalTradeStatus = (st?: string): boolean =>
  st === 'WIN' || st === 'LOSS' || st === 'BE';

/**
 * Smart Union Merge between Firestore cloudTrades and local trades:
 * - Never loses unsynced local trades upon login/hydration.
 * - Prefers terminal status (WIN/LOSS/BE) and realized PnL when both exist.
 * - Returns `toUploadToCloud` so local-only or fresher closed trades are automatically backfilled to Firebase.
 */
export function mergeTradeRecordsSmart(
  cloudTrades: TradeRecord[],
  localTrades: TradeRecord[]
): { merged: TradeRecord[]; toUploadToCloud: TradeRecord[] } {
  const byId = new Map<string, TradeRecord>();
  const posKeyToId = new Map<string, string>();
  const extKeyToId = new Map<string, string>();
  const cloudIds = new Set<string>();

  for (const ct of cloudTrades) {
    if (!ct || !ct.id) continue;
    byId.set(ct.id, ct);
    cloudIds.add(ct.id);
    if (ct.positionId) posKeyToId.set(String(ct.positionId), ct.id);
    if (ct.externalOrderId) extKeyToId.set(String(ct.externalOrderId), ct.id);
  }

  const toUploadToCloud: TradeRecord[] = [];

  for (const lt of localTrades) {
    if (!lt || !lt.id) continue;
    const matchId =
      (byId.has(lt.id) ? lt.id : null) ||
      (lt.positionId && posKeyToId.has(String(lt.positionId)) ? posKeyToId.get(String(lt.positionId))! : null) ||
      (lt.externalOrderId && extKeyToId.has(String(lt.externalOrderId))
        ? extKeyToId.get(String(lt.externalOrderId))!
        : null);

    if (!matchId) {
      byId.set(lt.id, lt);
      if (lt.positionId) posKeyToId.set(String(lt.positionId), lt.id);
      if (lt.externalOrderId) extKeyToId.set(String(lt.externalOrderId), lt.id);
      toUploadToCloud.push(lt);
      continue;
    }

    const existing = byId.get(matchId)!;
    const localMoreComplete =
      (isTerminalTradeStatus(lt.status) && !isTerminalTradeStatus(existing.status)) ||
      (existing.pnlIdr === 0 && lt.pnlIdr !== 0) ||
      (!existing.closePrice && Boolean(lt.closePrice && lt.closePrice > 0));

    if (localMoreComplete) {
      const upgraded: TradeRecord = {
        ...existing,
        ...lt,
        id: existing.id,
      };
      byId.set(existing.id, upgraded);
      toUploadToCloud.push(upgraded);
    } else if (!cloudIds.has(existing.id)) {
      toUploadToCloud.push(existing);
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) =>
    b.date > a.date ? 1 : b.date < a.date ? -1 : 0
  );
  return { merged, toUploadToCloud };
}
