import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import fs from 'fs';
import path from 'path';
import type {
  ExternalPsychIntelSourceStatus,
  ExternalPsychLevelContext,
  ExternalPsychLevelItem,
  ExternalPsychLevelPriceRelation,
  ExternalPsychMomentumPosture,
  Meja6ExternalPsychIntelSnapshot,
  TradingSessionKey,
} from '../types/terminal.ts';

const CACHE_FILE_PATH = path.resolve(process.cwd(), '.meja6-psych-levels-cache.json');

export const PSYCH_AUTO_REFRESH_TTL_MS = 15 * 60 * 1000; // Mengikuti siklus auto-sync 15 menit Meja 6
const PSYCH_MIN_UPSTREAM_INTERVAL_MS = 4 * 60 * 1000; // Guard anti-spam upstream
const MAX_INTEL_AGE_HOURS = 24; // Buang berita/level eksternal yang lebih tua dari 24 jam (STALE)
const MAX_FUTURE_SKEW_MS = 2 * 60 * 60 * 1000;
const DEDUPE_PRICE_GAP_USD = 1.5;

export interface PsychOhlcBar {
  open: number;
  high: number;
  low: number;
  close: number;
  timeSec?: number;
}

export interface LiveXauContextForPsychIntel {
  spotPrice: number;
  activeSession: TradingSessionKey;
  effectiveBias?: string;
  dmsBias?: string;
  structureBias?: string;
  adxH4?: number;
  adxM15?: number;
  diDiffM15?: number;
  atrM15?: number;
  recentM15Bars?: PsychOhlcBar[];
  recentH1Bars?: PsychOhlcBar[];
  opposingLiquiditySweepActive?: boolean;
  opposingSweepLabel?: string | null;
  witaTimeLabel?: string;
}

interface StoredRawExternalLevel {
  id: string;
  price: number;
  context: ExternalPsychLevelContext;
  sourceTitle: string;
  sourceDomain: string;
  sourceUrl: string;
  publishedAt: string | null;
  publishedAtMs: number;
  note: string;
}

interface StoredSourceRef {
  title: string;
  url: string;
  domain: string;
  publishedAt: string | null;
}

interface PersistedPsychIntelState {
  fetchedAtMs: number;
  lastUpstreamAttemptMs: number;
  lastSyncedSession: TradingSessionKey | null;
  syncTrigger: Meja6ExternalPsychIntelSnapshot['syncTrigger'];
  spotPriceAtSync: number;
  modelUsed: string;
  staleFilteredCount: number;
  rawLevels: StoredRawExternalLevel[];
  sources: StoredSourceRef[];
  lastError: string;
}

let state: PersistedPsychIntelState = {
  fetchedAtMs: 0,
  lastUpstreamAttemptMs: 0,
  lastSyncedSession: null,
  syncTrigger: 'STARTUP',
  spotPriceAtSync: 0,
  modelUsed: 'gemini-4-hydrogen',
  staleFilteredCount: 0,
  rawLevels: [],
  sources: [],
  lastError: '',
};

let inflightSyncPromise: Promise<Meja6ExternalPsychIntelSnapshot> | null = null;

function loadPersistedCache(): void {
  try {
    if (!fs.existsSync(CACHE_FILE_PATH)) return;
    const raw = fs.readFileSync(CACHE_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedPsychIntelState>;
    if (!parsed || typeof parsed !== 'object') return;
    state = {
      ...state,
      fetchedAtMs: Number(parsed.fetchedAtMs) || 0,
      lastUpstreamAttemptMs: Number(parsed.lastUpstreamAttemptMs) || 0,
      lastSyncedSession:
        parsed.lastSyncedSession === 'Asia' ||
        parsed.lastSyncedSession === 'London' ||
        parsed.lastSyncedSession === 'NewYork'
          ? parsed.lastSyncedSession
          : null,
      syncTrigger:
        parsed.syncTrigger === 'STARTUP' ||
        parsed.syncTrigger === 'SESSION_CHANGE' ||
        parsed.syncTrigger === 'AUTO_15M' ||
        parsed.syncTrigger === 'MANUAL_NEWS_SYNC'
          ? parsed.syncTrigger
          : 'STARTUP',
      spotPriceAtSync: Number(parsed.spotPriceAtSync) || 0,
      modelUsed: typeof parsed.modelUsed === 'string' ? parsed.modelUsed : 'gemini-4-hydrogen',
      staleFilteredCount: Number(parsed.staleFilteredCount) || 0,
      rawLevels: Array.isArray(parsed.rawLevels) ? parsed.rawLevels.slice(0, 24) : [],
      sources: Array.isArray(parsed.sources) ? parsed.sources.slice(0, 12) : [],
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : '',
    };
  } catch {
    // Non-fatal fallback
  }
}

function savePersistedCache(): void {
  try {
    fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Non-fatal in read-only environments
  }
}

loadPersistedCache();

function extractDomain(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return 'external';
  }
}

function normalizeContext(raw: unknown, price: number, spotPrice: number): ExternalPsychLevelContext {
  const s = String(raw || '').trim().toUpperCase();
  if (s.includes('SWEEP') || s.includes('LIQUID') || s.includes('STOP_HUNT')) {
    return 'LIQUIDITY_SWEEP';
  }
  if (s.includes('PROFIT') || s.includes('TAKE') || s.includes('TARGET') || s.includes('TP')) {
    return 'PROFIT_TAKING';
  }
  if (s.includes('RESIST') || s.includes('SUPPLY') || s.includes('CEILING') || s.includes('SELL_ZONE')) {
    return 'RESISTANCE_SUPPLY';
  }
  if (s.includes('SUPPORT') || s.includes('DEMAND') || s.includes('FLOOR') || s.includes('BUY_ZONE')) {
    return 'SUPPORT_DEMAND';
  }
  if (s.includes('PSYCH') || s.includes('ROUND') || s.includes('PIVOT') || Math.abs(price % 50) <= 1) {
    return 'PSYCH_ROUND_PIVOT';
  }
  return price >= spotPrice ? 'RESISTANCE_SUPPLY' : 'SUPPORT_DEMAND';
}

function formatContextLabel(ctx: ExternalPsychLevelContext): string {
  switch (ctx) {
    case 'RESISTANCE_SUPPLY':
      return 'Resistance / Supply';
    case 'SUPPORT_DEMAND':
      return 'Support / Demand';
    case 'LIQUIDITY_SWEEP':
      return 'Likuiditas / Sweep';
    case 'PROFIT_TAKING':
      return 'Target Profit-Taking';
    case 'PSYCH_ROUND_PIVOT':
    default:
      return 'Level Psikologis Kunci';
  }
}

function parsePublishedTimestampMs(raw: unknown, nowMs: number): { iso: string | null; ms: number } {
  const str = String(raw || '').trim();
  if (!str) return { iso: null, ms: 0 };

  // Handle relative hints if model returns e.g. "2 hours ago" or "today"
  const relHours = str.match(/(\d+(?:\.\d+)?)\s*(?:hour|hr|jam)/i);
  if (relHours) {
    const h = Number(relHours[1]);
    if (Number.isFinite(h) && h >= 0 && h <= 72) {
      const ms = nowMs - Math.round(h * 3600 * 1000);
      return { iso: new Date(ms).toISOString(), ms };
    }
  }
  const relMins = str.match(/(\d+)\s*(?:min|menit)/i);
  if (relMins) {
    const m = Number(relMins[1]);
    if (Number.isFinite(m) && m >= 0 && m <= 1440) {
      const ms = nowMs - m * 60 * 1000;
      return { iso: new Date(ms).toISOString(), ms };
    }
  }

  // Date-only YYYY-MM-DD: treat as start of that UTC day (conservative so old days expire cleanly)
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const ms = Date.parse(`${str}T00:00:00Z`);
    if (Number.isFinite(ms) && ms > 0) {
      // If it matches today's UTC date, anchor to recent session hour (nowMs - 2h) so same-day articles aren't falsely marked >24h old at 23:00 UTC
      const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
      if (str === todayUtc) {
        const sameDayMs = Math.max(ms, nowMs - 2 * 60 * 60 * 1000);
        return { iso: new Date(sameDayMs).toISOString(), ms: sameDayMs };
      }
      return { iso: new Date(ms).toISOString(), ms };
    }
  }

  const parsed = Date.parse(str);
  if (Number.isFinite(parsed) && parsed > 0) {
    return { iso: new Date(parsed).toISOString(), ms: parsed };
  }
  return { iso: null, ms: 0 };
}

function isFreshTimestamp(publishedAtMs: number, nowMs: number): { fresh: boolean; ageHours: number | null } {
  if (!Number.isFinite(publishedAtMs) || publishedAtMs <= 0) {
    return { fresh: false, ageHours: null };
  }
  if (publishedAtMs > nowMs + MAX_FUTURE_SKEW_MS) {
    return { fresh: false, ageHours: null };
  }
  const ageMs = Math.max(0, nowMs - publishedAtMs);
  const ageHours = Number((ageMs / (3600 * 1000)).toFixed(1));
  return {
    fresh: ageHours <= MAX_INTEL_AGE_HOURS,
    ageHours,
  };
}

function analyzeLevelAgainstRecentBars(
  levelPrice: number,
  spotPrice: number,
  recentBars: PsychOhlcBar[],
  atrM15: number
): {
  penetrationCount: number;
  invalidatedByChurn: boolean;
  breakoutConfirmed: boolean;
  breakoutDir: 'ABOVE' | 'BELOW' | null;
  rejectionSweepDetected: boolean;
} {
  const bars = recentBars.slice(-24);
  if (bars.length < 3) {
    return {
      penetrationCount: 0,
      invalidatedByChurn: false,
      breakoutConfirmed: false,
      breakoutDir: null,
      rejectionSweepDetected: false,
    };
  }

  const buffer = Math.max(0.45, Math.min(1.5, atrM15 * 0.18));
  let penetrationCount = 0;
  let lastSide = 0;
  for (const b of bars) {
    if (!Number.isFinite(b.high) || !Number.isFinite(b.low) || !Number.isFinite(b.close)) continue;
    const piercedThrough = b.low < levelPrice - buffer && b.high > levelPrice + buffer;
    const closeSide = b.close > levelPrice + buffer ? 1 : b.close < levelPrice - buffer ? -1 : 0;
    if (piercedThrough) {
      penetrationCount += 1;
    } else if (closeSide !== 0 && lastSide !== 0 && closeSide !== lastSide) {
      penetrationCount += 1;
    }
    if (closeSide !== 0) lastSide = closeSide;
  }

  // Repeatedly crossed >= 3 times recently -> level is chewed/exhausted
  const invalidatedByChurn = penetrationCount >= 3;

  // Check clean BREAK & HOLD over last 2-3 M15 closes
  const last2 = bars.slice(-2);
  const priorSlice = bars.slice(-10, -2);
  const breakMargin = Math.max(0.75, Math.min(2.2, atrM15 * 0.28));

  const heldAbove =
    last2.length === 2 &&
    last2.every((b) => b.close >= levelPrice + breakMargin) &&
    priorSlice.some((b) => b.close <= levelPrice - breakMargin * 0.5) &&
    spotPrice >= levelPrice + breakMargin * 0.7;

  const heldBelow =
    last2.length === 2 &&
    last2.every((b) => b.close <= levelPrice - breakMargin) &&
    priorSlice.some((b) => b.close >= levelPrice + breakMargin * 0.5) &&
    spotPrice <= levelPrice - breakMargin * 0.7;

  const breakoutConfirmed = heldAbove || heldBelow;
  const breakoutDir: 'ABOVE' | 'BELOW' | null = heldAbove ? 'ABOVE' : heldBelow ? 'BELOW' : null;

  // Check strong wick rejection / sweep in last 2 bars at this psychological level
  const recent2 = bars.slice(-2);
  let rejectionSweepDetected = false;
  for (const b of recent2) {
    const range = Math.max(0.2, b.high - b.low);
    const upperWick = b.high - Math.max(b.open, b.close);
    const lowerWick = Math.min(b.open, b.close) - b.low;
    const sweptAboveAndClosedBelow =
      b.high >= levelPrice + 0.35 &&
      b.close <= levelPrice - 0.35 &&
      upperWick / range >= 0.42;
    const sweptBelowAndClosedAbove =
      b.low <= levelPrice - 0.35 &&
      b.close >= levelPrice + 0.35 &&
      lowerWick / range >= 0.42;
    if (sweptAboveAndClosedBelow || sweptBelowAndClosedAbove) {
      rejectionSweepDetected = true;
      break;
    }
  }

  return {
    penetrationCount,
    invalidatedByChurn,
    breakoutConfirmed,
    breakoutDir,
    rejectionSweepDetected,
  };
}

function parseJsonObjectFromModelText(rawText: string): any | null {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return null;

  // Try direct JSON parse first
  try {
    return JSON.parse(cleaned);
  } catch {
    // Try fenced ```json ... ```
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // continue
      }
    }
    // Try outermost braces
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function fetchExternalPsychLevelsViaGeminiSearch(
  marketCtx: LiveXauContextForPsychIntel,
  nowMs: number
): Promise<{
  levels: StoredRawExternalLevel[];
  sources: StoredSourceRef[];
  staleFilteredCount: number;
  modelUsed: string;
  error: string;
}> {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      levels: [],
      sources: [],
      staleFilteredCount: 0,
      modelUsed: 'none',
      error: 'GEMINI_API_KEY tidak tersedia untuk pencarian level psikologis eksternal.',
    };
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const nowIso = new Date(nowMs).toISOString();
  const todayUtc = nowIso.slice(0, 10);
  const safeSpot = Number.isFinite(marketCtx.spotPrice) && marketCtx.spotPrice > 100 ? marketCtx.spotPrice : 0;
  const maxBandUsd = safeSpot > 0 ? Math.max(120, Math.round(safeSpot * 0.045)) : 150;
  const minPriceBand = safeSpot > 0 ? Math.round(safeSpot - maxBandUsd) : 1800;
  const maxPriceBand = safeSpot > 0 ? Math.round(safeSpot + maxBandUsd) : 6000;

  const prompt = [
    `Cari berita & analisa teknikal terbaru HARI INI (${todayUtc}, waktu UTC saat ini ${nowIso}, sesi trading aktif ${marketCtx.activeSession}) untuk XAU/USD (Spot Gold) di sekitar harga live $${safeSpot > 0 ? safeSpot.toFixed(2) : 'terbaru'}.`,
    'Fokus sumber berita finansial & analisa teknikal pasar emas terpercaya yang terbit dalam 24 jam terakhir (FXStreet, Kitco, DailyFX, Investing.com, Reuters, Bloomberg, ActionForex, TradingView News).',
    'Ekstrak daftar level psikologis dan level harga kunci XAU/USD di ATAS dan di BAWAH harga live saat ini beserta konteksnya:',
    '- RESISTANCE_SUPPLY (area resistance/supply kunci)',
    '- SUPPORT_DEMAND (area support/demand kunci)',
    '- LIQUIDITY_SWEEP (area likuiditas, stop-hunt, atau sweep)',
    '- PROFIT_TAKING (area target profit-taking institusional)',
    '- PSYCH_ROUND_PIVOT (angka bulat psikologis kunci misal kelipatan $50/$100 yang sedang disorot analis hari ini)',
    '',
    'ATURAN KETAT ANTI-DATA BASI:',
    `1) HANYA sertakan level dari artikel/laporan yang diterbitkan dalam 24 JAM TERAKHIR (maksimal umur 24 jam sebelum ${nowIso}). JANGAN gunakan artikel lama/usang!`,
    `2) HANYA sertakan level harga XAU/USD yang relevan dengan harga live saat ini (rentang masuk akal $${minPriceBand} sampai $${maxPriceBand}).`,
    '3) Jika tidak ditemukan artikel segar (<24 jam) yang menyebutkan level kunci relevan, kembalikan array "levels": [] (kosong). DILARANG mengarang harga atau tanggal!',
    '',
    'Balas HANYA dalam format JSON valid berikut (tanpa teks tambahan di luar JSON):',
    '{',
    '  "levels": [',
    '    {',
    '      "price": 3050.0,',
    '      "context": "RESISTANCE_SUPPLY" | "SUPPORT_DEMAND" | "LIQUIDITY_SWEEP" | "PROFIT_TAKING" | "PSYCH_ROUND_PIVOT",',
    '      "publishedAt": "ISO-8601 timestamp artikel sumber, mis. 2026-11-27T08:30:00Z",',
    '      "sourceTitle": "Judul singkat sumber/analisa",',
    '      "sourceUrl": "URL artikel sumber jika ada",',
    '      "note": "Konteks singkat dalam Bahasa Indonesia maks 95 karakter"',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const modelsToTry: Array<'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'> = [
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
  ];
  let lastErr: unknown = null;
  let usedModelLabel = 'gemini-4-hydrogen (Google Search)';

  for (const modelName of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: {
            thinkingLevel:
              modelName === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
          },
        },
      });
      usedModelLabel = `${modelName} (Google Search)`;

      const rawText = response.text ?? '';
      const groundingChunks =
        (response.candidates?.[0]?.groundingMetadata?.groundingChunks as Array<{
          web?: { uri?: string; title?: string };
        }> | undefined) ?? [];

      const groundingSources: StoredSourceRef[] = [];
      const seenUrls = new Set<string>();
      for (const ch of groundingChunks) {
        const uri = String(ch?.web?.uri || '').trim();
        const title = String(ch?.web?.title || '').trim();
        if (!uri || seenUrls.has(uri)) continue;
        seenUrls.add(uri);
        groundingSources.push({
          title: title || extractDomain(uri),
          url: uri,
          domain: extractDomain(uri),
          publishedAt: null,
        });
      }

      const parsed = parseJsonObjectFromModelText(rawText);
      const rawItems: any[] = Array.isArray(parsed?.levels) ? parsed.levels : [];

      let staleFilteredCount = 0;
      const validLevels: StoredRawExternalLevel[] = [];

      for (let i = 0; i < rawItems.length; i += 1) {
        const item = rawItems[i];
        if (!item || typeof item !== 'object') continue;
        const price = Number(item.price);
        if (!Number.isFinite(price) || price <= 0) continue;

        // Range reasonableness check against live spot price
        if (safeSpot > 0 && Math.abs(price - safeSpot) > maxBandUsd) {
          staleFilteredCount += 1;
          continue;
        }

        const { iso: publishedAt, ms: publishedAtMs } = parsePublishedTimestampMs(item.publishedAt, nowMs);
        const freshness = isFreshTimestamp(publishedAtMs, nowMs);
        if (!freshness.fresh) {
          staleFilteredCount += 1;
          continue;
        }

        const roundedPrice = Number(price.toFixed(2));
        const matchedGrounding =
          groundingSources.find(
            (g) =>
              (item.sourceUrl && g.url === String(item.sourceUrl).trim()) ||
              (item.sourceTitle &&
                g.title.toLowerCase().includes(String(item.sourceTitle).toLowerCase().slice(0, 18)))
          ) || groundingSources[i % Math.max(1, groundingSources.length)];

        const sourceUrl = String(item.sourceUrl || matchedGrounding?.url || '').trim();
        const sourceTitle = String(item.sourceTitle || matchedGrounding?.title || 'Intel Pasar Emas').slice(0, 80);
        const sourceDomain = sourceUrl ? extractDomain(sourceUrl) : matchedGrounding?.domain || 'web-intel';
        const context = normalizeContext(item.context, roundedPrice, safeSpot);
        const note = String(item.note || formatContextLabel(context)).trim().slice(0, 110);

        // Deduplicate within $1.50 (keep fresher item)
        const dupIdx = validLevels.findIndex((lv) => Math.abs(lv.price - roundedPrice) < DEDUPE_PRICE_GAP_USD);
        const candidate: StoredRawExternalLevel = {
          id: `psych-${Math.round(roundedPrice * 100)}-${i}`,
          price: roundedPrice,
          context,
          sourceTitle,
          sourceDomain,
          sourceUrl,
          publishedAt,
          publishedAtMs,
          note,
        };
        if (dupIdx >= 0) {
          if (candidate.publishedAtMs > validLevels[dupIdx].publishedAtMs) {
            validLevels[dupIdx] = candidate;
          }
        } else {
          validLevels.push(candidate);
        }

        if (sourceUrl && !seenUrls.has(sourceUrl)) {
          seenUrls.add(sourceUrl);
          groundingSources.push({
            title: sourceTitle,
            url: sourceUrl,
            domain: sourceDomain,
            publishedAt,
          });
        }
      }

      return {
        levels: validLevels.slice(0, 12),
        sources: groundingSources.slice(0, 8),
        staleFilteredCount,
        modelUsed: usedModelLabel,
        error: '',
      };
    } catch (err: any) {
      lastErr = err;
    }
  }

  return {
    levels: [],
    sources: [],
    staleFilteredCount: 0,
    modelUsed: usedModelLabel,
    error: formatPsychSyncError(lastErr),
  };
}

function formatPsychSyncError(err: unknown): string {
  const raw = String((err as any)?.message || err || '').trim();
  const lower = raw.toLowerCase();
  if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted') || lower.includes('rate limit')) {
    return 'Kuota pencarian eksternal sementara penuh (429)';
  }
  if (lower.includes('timeout') || lower.includes('abort')) {
    return 'Timeout pencarian sumber eksternal';
  }
  if (lower.includes('api key') || lower.includes('unauthorized') || lower.includes('401') || lower.includes('403')) {
    return 'Kunci pencarian eksternal belum aktif';
  }
  if (lower.includes('fetch') || lower.includes('network') || lower.includes('econn') || lower.includes('enotfound')) {
    return 'Koneksi sumber eksternal sementara terganggu';
  }
  if (raw.startsWith('{') || raw.includes('"error"')) {
    return 'Sumber eksternal tidak tersedia sementara';
  }
  return (raw || 'Sumber eksternal belum tersedia').slice(0, 110);
}

export function shouldAutoSyncExternalPsychLevels(
  activeSession: TradingSessionKey,
  nowMs = Date.now()
): { needed: boolean; trigger: Meja6ExternalPsychIntelSnapshot['syncTrigger'] } {
  if (state.fetchedAtMs <= 0 && state.lastUpstreamAttemptMs <= 0) {
    return { needed: true, trigger: 'STARTUP' };
  }
  const minIntervalPassed = nowMs - state.lastUpstreamAttemptMs >= PSYCH_MIN_UPSTREAM_INTERVAL_MS;
  if (state.lastSyncedSession && state.lastSyncedSession !== activeSession && minIntervalPassed) {
    return { needed: true, trigger: 'SESSION_CHANGE' };
  }
  if (nowMs - state.fetchedAtMs >= PSYCH_AUTO_REFRESH_TTL_MS && minIntervalPassed) {
    return { needed: true, trigger: 'AUTO_15M' };
  }
  return { needed: false, trigger: 'AUTO_15M' };
}

export function getLiveMeja6PsychIntelSnapshot(
  marketCtx: LiveXauContextForPsychIntel,
  nowMs = Date.now()
): Meja6ExternalPsychIntelSnapshot {
  const safeSpot =
    Number.isFinite(marketCtx.spotPrice) && marketCtx.spotPrice > 100
      ? Number(marketCtx.spotPrice.toFixed(2))
      : state.spotPriceAtSync;
  const safeAtrM15 =
    Number.isFinite(marketCtx.atrM15) && (marketCtx.atrM15 ?? 0) > 0 ? Number(marketCtx.atrM15) : 2.5;
  const recentBars =
    Array.isArray(marketCtx.recentM15Bars) && marketCtx.recentM15Bars.length > 0
      ? marketCtx.recentM15Bars
      : Array.isArray(marketCtx.recentH1Bars)
        ? marketCtx.recentH1Bars
        : [];

  const maxReasonableBand = safeSpot > 0 ? Math.max(120, safeSpot * 0.045) : 150;
  let dynamicStaleCount = state.staleFilteredCount;
  let brokenInvalidatedCount = 0;

  const freshItems: ExternalPsychLevelItem[] = [];

  for (const raw of state.rawLevels) {
    const freshness = isFreshTimestamp(raw.publishedAtMs, nowMs);
    if (!freshness.fresh) {
      dynamicStaleCount += 1;
      continue;
    }
    if (safeSpot > 0 && Math.abs(raw.price - safeSpot) > maxReasonableBand) {
      dynamicStaleCount += 1;
      continue;
    }

    const barEval = analyzeLevelAgainstRecentBars(raw.price, safeSpot, recentBars, safeAtrM15);
    if (barEval.invalidatedByChurn) {
      brokenInvalidatedCount += 1;
      continue;
    }

    const signedDist = safeSpot > 0 ? Number((raw.price - safeSpot).toFixed(2)) : 0;
    const distanceUsd = Number(Math.abs(signedDist).toFixed(2));
    const side: 'ABOVE' | 'BELOW' = signedDist >= 0 ? 'ABOVE' : 'BELOW';

    let priceRelation: ExternalPsychLevelPriceRelation =
      distanceUsd <= 0.75 ? 'AT_SPOT' : side === 'ABOVE' ? 'ABOVE_SPOT' : 'BELOW_SPOT';
    if (barEval.rejectionSweepDetected) {
      priceRelation = 'REJECTION_SWEEP_ACTIVE';
    } else if (barEval.breakoutConfirmed && barEval.breakoutDir === 'ABOVE') {
      priceRelation = 'BREAK_ABOVE_CONFIRMED';
    } else if (barEval.breakoutConfirmed && barEval.breakoutDir === 'BELOW') {
      priceRelation = 'BREAK_BELOW_CONFIRMED';
    }

    freshItems.push({
      id: raw.id,
      price: raw.price,
      side,
      context: raw.context,
      contextLabel: formatContextLabel(raw.context),
      distanceUsd,
      signedDistanceUsd: signedDist,
      freshnessStatus: 'FRESH',
      priceRelation,
      breakoutConfirmed: barEval.breakoutConfirmed,
      rejectionSweepDetected: barEval.rejectionSweepDetected,
      penetrationCount: barEval.penetrationCount,
      sourceTitle: raw.sourceTitle,
      sourceDomain: raw.sourceDomain,
      sourceUrl: raw.sourceUrl || undefined,
      publishedAt: raw.publishedAt,
      ageHours: freshness.ageHours,
      note: raw.note,
    });
  }

  const levelsAbove = freshItems
    .filter((lv) => lv.side === 'ABOVE')
    .sort((a, b) => a.distanceUsd - b.distanceUsd)
    .slice(0, 5);
  const levelsBelow = freshItems
    .filter((lv) => lv.side === 'BELOW')
    .sort((a, b) => a.distanceUsd - b.distanceUsd)
    .slice(0, 5);
  const allFreshLevels = [...levelsAbove, ...levelsBelow].sort((a, b) => a.distanceUsd - b.distanceUsd);

  const nearestAbove = levelsAbove[0] ?? null;
  const nearestBelow = levelsBelow[0] ?? null;
  const nearestAny = allFreshLevels[0] ?? null;

  const sourceStatus: ExternalPsychIntelSourceStatus =
    allFreshLevels.length > 0 ? 'EXTERNAL_FRESH' : 'NO_FRESH_EXTERNAL_INTEL';

  // Anti-Boomerang Momentum & Breakout Posture Classification for Meja 7
  const adxH4 = Number(marketCtx.adxH4 ?? 0);
  const adxM15 = Number(marketCtx.adxM15 ?? 0);
  const diDiffM15 = Number(marketCtx.diDiffM15 ?? 0);
  const strongMomentumAligned =
    (adxM15 >= 20 && diDiffM15 >= 2.0) || (adxH4 >= 25 && marketCtx.effectiveBias !== 'HOLD');
  const nearThresholdUsd = Math.max(4.5, Number((safeAtrM15 * 1.45).toFixed(2)));

  let momentumPosture: ExternalPsychMomentumPosture = 'CLEAR_FALLBACK_LIVE_STRUCTURE';
  let auditorAdvisorySummary = '';

  if (sourceStatus === 'NO_FRESH_EXTERNAL_INTEL') {
    momentumPosture = 'CLEAR_FALLBACK_LIVE_STRUCTURE';
    auditorAdvisorySummary =
      'NO_FRESH_EXTERNAL_INTEL: Tidak ada level psikologis eksternal segar (<24j) yang relevan dengan harga live. AI Auditor (Meja 7) menggunakan acuan harga & Market Structure live sebagai fallback aman tanpa blocking.';
  } else {
    const activeRejection = allFreshLevels.find(
      (lv) => lv.rejectionSweepDetected && lv.distanceUsd <= nearThresholdUsd * 1.35
    );
    const activeBreakout = allFreshLevels.find(
      (lv) => lv.breakoutConfirmed && lv.distanceUsd <= nearThresholdUsd * 2.2
    );

    if (activeRejection || (nearestAny && nearestAny.distanceUsd <= nearThresholdUsd && marketCtx.opposingLiquiditySweepActive)) {
      const ref = activeRejection ?? nearestAny!;
      momentumPosture = 'REJECTION_SWEEP_RISK';
      auditorAdvisorySummary = `Penolakan/Sweep di level psikologis $${ref.price.toFixed(2)} (${ref.contextLabel}, jarak $${ref.distanceUsd.toFixed(2)}). Jadikan sinyal kewaspadaan risiko reversal di Meja 7 — tetap patuhi Anti-Deadlock 15m/25% tanpa mengunci total.`;
    } else if (activeBreakout) {
      momentumPosture = 'BREAKOUT_CONFIRMATION_SUPPORT';
      const dirTxt = activeBreakout.priceRelation === 'BREAK_ABOVE_CONFIRMED' ? 'BREAK ATAS' : 'BREAK BAWAH';
      auditorAdvisorySummary = `Harga menembus & bertahan melewati $${activeBreakout.price.toFixed(2)} (${dirTxt} · ${activeBreakout.contextLabel}). Perlakukan sebagai konfirmasi/pijakan kelanjutan tren — BUKAN penghalang entry.`;
    } else if (nearestAny && nearestAny.distanceUsd <= nearThresholdUsd && strongMomentumAligned) {
      momentumPosture = 'MOMENTUM_ALLOW_CAUTION';
      auditorAdvisorySummary = `Harga mendekati $${nearestAny.price.toFixed(2)} (${nearestAny.contextLabel}, jarak $${nearestAny.distanceUsd.toFixed(2)}), namun ADX/DMS kuat (H4 ${adxH4.toFixed(1)} · M15 ${adxM15.toFixed(1)} · Diff ${diDiffM15.toFixed(1)}) searah struktur. Tetap izinkan evaluasi entry dengan catatan kewaspadaan jarak/target — BUKAN VETO mutlak.`;
    } else {
      momentumPosture = 'MOMENTUM_ALLOW_CAUTION';
      const aboveTxt = nearestAbove ? `Res $${nearestAbove.price.toFixed(2)} (+$${nearestAbove.distanceUsd.toFixed(2)})` : 'Res -';
      const belowTxt = nearestBelow ? `Sup $${nearestBelow.price.toFixed(2)} (-$${nearestBelow.distanceUsd.toFixed(2)})` : 'Sup -';
      auditorAdvisorySummary = `Intel eksternal segar aktif (${allFreshLevels.length} level): ${aboveTxt} | ${belowTxt}. Gunakan sebagai peta jarak/target bersama ADX/DMS 6-TF, Market Structure & ATR sesi ${marketCtx.activeSession}.`;
    }
  }

  const fetchedAt = state.fetchedAtMs > 0 ? new Date(state.fetchedAtMs).toISOString() : null;
  const nextAutoRefreshAt =
    state.fetchedAtMs > 0 ? new Date(state.fetchedAtMs + PSYCH_AUTO_REFRESH_TTL_MS).toISOString() : null;

  const cleanLastError = state.lastError ? formatPsychSyncError(state.lastError) : '';
  const statusMessage =
    sourceStatus === 'EXTERNAL_FRESH'
      ? `EXTERNAL_FRESH: ${allFreshLevels.length} level psikologis segar aktif (${levelsAbove.length} atas · ${levelsBelow.length} bawah · disaring ${dynamicStaleCount} basi / ${brokenInvalidatedCount} tertembus berulang).`
      : cleanLastError
        ? `NO_FRESH_EXTERNAL_INTEL (${cleanLastError}) — fallback aman ke harga & struktur live.`
        : state.fetchedAtMs > 0
          ? `NO_FRESH_EXTERNAL_INTEL (disaring ${dynamicStaleCount} basi / ${brokenInvalidatedCount} tertembus) — fallback aman ke struktur live.`
          : 'Menunggu sinkronisasi otomatis perdana level psikologis eksternal XAU/USD...';

  return {
    sourceStatus,
    fetchedAt,
    nextAutoRefreshAt,
    activeSession: marketCtx.activeSession,
    spotPriceAtSync: state.spotPriceAtSync || safeSpot,
    liveSpotPrice: safeSpot,
    syncTrigger: state.syncTrigger,
    modelUsed: state.modelUsed,
    freshCount: allFreshLevels.length,
    staleFilteredCount: dynamicStaleCount,
    brokenInvalidatedCount,
    levelsAbove,
    levelsBelow,
    allFreshLevels,
    nearestAbove,
    nearestBelow,
    nearestAny,
    sources: state.sources,
    momentumPosture,
    auditorAdvisorySummary,
    statusMessage,
  };
}

export async function syncExternalPsychLevelsIntel(options: {
  marketCtx: LiveXauContextForPsychIntel;
  trigger?: Meja6ExternalPsychIntelSnapshot['syncTrigger'];
  forceRefresh?: boolean;
}): Promise<Meja6ExternalPsychIntelSnapshot> {
  if (inflightSyncPromise) {
    return inflightSyncPromise;
  }

  const run = async (): Promise<Meja6ExternalPsychIntelSnapshot> => {
    const nowMs = Date.now();
    const { marketCtx, forceRefresh = false } = options;
    const autoCheck = shouldAutoSyncExternalPsychLevels(marketCtx.activeSession, nowMs);
    const trigger = options.trigger || autoCheck.trigger;
    const upstreamAllowed =
      state.lastUpstreamAttemptMs <= 0 ||
      nowMs - state.lastUpstreamAttemptMs >= PSYCH_MIN_UPSTREAM_INTERVAL_MS ||
      (forceRefresh && nowMs - state.lastUpstreamAttemptMs >= 45_000);

    const shouldFetch =
      (forceRefresh || autoCheck.needed) && upstreamAllowed;

    if (shouldFetch) {
      state.lastUpstreamAttemptMs = nowMs;
      state.syncTrigger = trigger;
      const res = await fetchExternalPsychLevelsViaGeminiSearch(marketCtx, nowMs);
      state.fetchedAtMs = nowMs;
      state.lastSyncedSession = marketCtx.activeSession;
      state.spotPriceAtSync =
        Number.isFinite(marketCtx.spotPrice) && marketCtx.spotPrice > 100
          ? Number(marketCtx.spotPrice.toFixed(2))
          : state.spotPriceAtSync;
      state.modelUsed = res.modelUsed;
      state.staleFilteredCount = res.staleFilteredCount;
      state.lastError = res.error;
      // Never retain stale levels if new search succeeded with fresh empty/filtered results; only keep fresh validated levels
      state.rawLevels = res.levels;
      state.sources = res.sources;
      savePersistedCache();
    }

    return getLiveMeja6PsychIntelSnapshot(marketCtx, Date.now());
  };

  inflightSyncPromise = run().finally(() => {
    inflightSyncPromise = null;
  });

  return inflightSyncPromise;
}
