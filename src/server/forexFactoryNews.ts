import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import fs from 'fs';
import path from 'path';
import type {
  AiNewsXauAnalysis,
  AiNewsXauOcoAdvice,
  EconomicNewsEvent,
  ForexFactoryCurrency,
  ForexFactoryImpact,
  Meja6NewsIntelSnapshot,
} from '../types/terminal.ts';

const FF_JSON_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const FF_XML_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.xml';
const CACHE_FILE_PATH = path.resolve(process.cwd(), '.ff-news-cache.json');

export const FF_AUTO_REFRESH_TTL_MS = 15 * 60 * 1000; // 15 menit (sesuai pilihan user)
const FF_MIN_UPSTREAM_INTERVAL_MS = 5 * 60 * 1000; // Guard ketat 5 menit agar patuh limit Forex Factory (2 req / 5m)
const FF_RATE_LIMIT_BACKOFF_MS = 10 * 60 * 1000; // Backoff 10 menit bila FF mengembalikan halaman rate-limit
const AI_AUTO_REANALYZE_TTL_MS = 15 * 60 * 1000; // Re-analisa AI otomatis minimal setiap 15 menit atau saat event berubah

const ALLOWED_CURRENCIES = new Set<ForexFactoryCurrency>(['CNY', 'GBP', 'USD']);

export interface LiveXauMarketContextForNews {
  spotPrice: number;
  activeSession: string;
  effectiveBias: string;
  dmsBias: string;
  adxH4: number;
  adxM15: number;
  adxM1: number;
  structureBias: string;
  witaTimeLabel: string;
}

interface RawStoredEvent {
  id: string;
  title: string;
  currency: ForexFactoryCurrency;
  impact: ForexFactoryImpact;
  rawDate: string;
  timestampMs: number;
  forecast: string;
  previous: string;
}

interface PersistedNewsCache {
  fetchedAtMs: number;
  lastUpstreamAttemptMs: number;
  feedSource: Meja6NewsIntelSnapshot['feedSource'];
  rateLimitedUntilMs: number;
  statusMessage: string;
  rawEvents: RawStoredEvent[];
  aiAnalysis: AiNewsXauAnalysis | null;
  lastAnalyzedEventSig: string;
}

let state: PersistedNewsCache = {
  fetchedAtMs: 0,
  lastUpstreamAttemptMs: 0,
  feedSource: 'UNAVAILABLE',
  rateLimitedUntilMs: 0,
  statusMessage: 'Menunggu sinkronisasi perdana kalender Forex Factory (CNY, GBP, USD)...',
  rawEvents: [],
  aiAnalysis: null,
  lastAnalyzedEventSig: '',
};

let inflightSyncPromise: Promise<Meja6NewsIntelSnapshot> | null = null;

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function normalizeCurrency(raw: unknown): ForexFactoryCurrency | null {
  const code = String(raw || '').trim().toUpperCase();
  if (code === 'CNY' || code === 'GBP' || code === 'USD') {
    return code;
  }
  return null;
}

function normalizeImpact(raw: unknown): ForexFactoryImpact | null {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'high' || val === 'red') return 'High';
  if (val === 'medium' || val === 'orange') return 'Medium';
  return null;
}

function formatWitaDateAndTime(timestampMs: number): {
  witaDateLabel: string;
  witaTimeLabel: string;
} {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return { witaDateLabel: '-', witaTimeLabel: 'Tentatif' };
  }
  const date = new Date(timestampMs);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Makassar',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const wdMap: Record<string, string> = {
    Mon: 'Sen',
    Tue: 'Sel',
    Wed: 'Rab',
    Thu: 'Kam',
    Fri: 'Jum',
    Sat: 'Sab',
    Sun: 'Min',
  };
  const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
  const day = parts.find((p) => p.type === 'day')?.value || '';
  const month = parts.find((p) => p.type === 'month')?.value || '';
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';

  return {
    witaDateLabel: `${wdMap[weekday] || weekday}, ${day} ${month}`,
    witaTimeLabel: `${hour === '24' ? '00' : hour}:${minute} WITA`,
  };
}

function parseXmlEventTimestamp(dateStr: string, timeStr: string): number {
  const cleanDate = decodeHtmlEntities(dateStr);
  const cleanTime = decodeHtmlEntities(timeStr).toLowerCase();
  // Format MM-DD-YYYY (Forex Factory XML uses US Eastern Time)
  const dm = cleanDate.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!dm) {
    const fallback = Date.parse(cleanDate);
    return Number.isFinite(fallback) ? fallback : 0;
  }
  const month = Number(dm[1]);
  const day = Number(dm[2]);
  const year = Number(dm[3]);

  let hour = 12;
  let minute = 0;
  const tm = cleanTime.match(/^(\d{1,2}):(\d{2})(am|pm)$/);
  if (tm) {
    hour = Number(tm[1]);
    minute = Number(tm[2]);
    const meridiem = tm[3];
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  }

  // Exact US Eastern DST rule: 2nd Sunday of March 02:00 -> 1st Sunday of November 02:00 (EDT = UTC-4, EST = UTC-5)
  const marchFirstDow = new Date(Date.UTC(year, 2, 1)).getUTCDay();
  const secondSundayMarch = 1 + ((7 - marchFirstDow) % 7) + 7;
  const novFirstDow = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSundayNov = 1 + ((7 - novFirstDow) % 7);

  const isEdt =
    (month > 3 && month < 11) ||
    (month === 3 && (day > secondSundayMarch || (day === secondSundayMarch && hour >= 2))) ||
    (month === 11 && (day < firstSundayNov || (day === firstSundayNov && hour < 2)));
  const offsetHours = isEdt ? 4 : 5;
  return Date.UTC(year, month - 1, day, hour + offsetHours, minute, 0);
}

function parseForexFactoryJson(text: string): RawStoredEvent[] {
  const trimmed = text.trim();
  if (
    !trimmed ||
    trimmed.startsWith('<') ||
    /request denied|exceeded the limit/i.test(trimmed)
  ) {
    throw new Error('FF_RATE_LIMITED_HTML');
  }
  const parsed = JSON.parse(trimmed);
  if (!Array.isArray(parsed)) {
    throw new Error('Format JSON Forex Factory tidak valid');
  }

  const out: RawStoredEvent[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < parsed.length; i += 1) {
    const item = parsed[i];
    if (!item || typeof item !== 'object') continue;
    const currency = normalizeCurrency(item.country);
    const impact = normalizeImpact(item.impact);
    if (!currency || !ALLOWED_CURRENCIES.has(currency) || !impact) continue;

    const title = decodeHtmlEntities(String(item.title || '')).slice(0, 140);
    if (!title) continue;
    const rawDate = String(item.date || '').trim();
    const timestampMs = Date.parse(rawDate);
    if (!Number.isFinite(timestampMs) || timestampMs <= 0) continue;

    const forecast = decodeHtmlEntities(String(item.forecast || '')).slice(0, 32);
    const previous = decodeHtmlEntities(String(item.previous || '')).slice(0, 32);
    const baseId = `${currency}-${timestampMs}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;
    const id = seenIds.has(baseId) ? `${baseId}-${i}` : baseId;
    seenIds.add(id);
    out.push({
      id,
      title,
      currency,
      impact,
      rawDate,
      timestampMs,
      forecast,
      previous,
    });
  }

  out.sort((a, b) => a.timestampMs - b.timestampMs);
  return out;
}

function extractXmlTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return match ? decodeHtmlEntities(match[1]) : '';
}

function parseForexFactoryXml(text: string): RawStoredEvent[] {
  const trimmed = text.trim();
  if (!trimmed || /request denied|exceeded the limit/i.test(trimmed)) {
    throw new Error('FF_RATE_LIMITED_HTML');
  }
  if (!/<event>/i.test(trimmed)) {
    throw new Error('XML Forex Factory tidak berisi tag <event>');
  }

  const out: RawStoredEvent[] = [];
  const seenIds = new Set<string>();
  let idx = 0;
  const matches = trimmed.matchAll(/<event>([\s\S]*?)<\/event>/gi);
  for (const m of matches) {
    idx += 1;
    const block = m[1];
    const currency = normalizeCurrency(extractXmlTag(block, 'country'));
    const impact = normalizeImpact(extractXmlTag(block, 'impact'));
    if (!currency || !ALLOWED_CURRENCIES.has(currency) || !impact) continue;

    const title = extractXmlTag(block, 'title').slice(0, 140);
    if (!title) continue;
    const dateStr = extractXmlTag(block, 'date');
    const timeStr = extractXmlTag(block, 'time');
    const timestampMs = parseXmlEventTimestamp(dateStr, timeStr);
    if (!Number.isFinite(timestampMs) || timestampMs <= 0) continue;

    const forecast = extractXmlTag(block, 'forecast').slice(0, 32);
    const previous = extractXmlTag(block, 'previous').slice(0, 32);
    const baseId = `${currency}-${timestampMs}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;
    const id = seenIds.has(baseId) ? `${baseId}-${idx}` : baseId;
    seenIds.add(id);
    out.push({
      id,
      title,
      currency,
      impact,
      rawDate: `${dateStr} ${timeStr}`.trim(),
      timestampMs,
      forecast,
      previous,
    });
  }

  out.sort((a, b) => a.timestampMs - b.timestampMs);
  return out;
}

function loadPersistedCache(): void {
  try {
    if (!fs.existsSync(CACHE_FILE_PATH)) return;
    const raw = fs.readFileSync(CACHE_FILE_PATH, 'utf-8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as Partial<PersistedNewsCache>;
    if (!parsed || typeof parsed !== 'object') return;
    const events = Array.isArray(parsed.rawEvents)
      ? parsed.rawEvents.filter(
          (e) =>
            e &&
            typeof e === 'object' &&
            normalizeCurrency(e.currency) !== null &&
            normalizeImpact(e.impact) !== null &&
            Number.isFinite(Number(e.timestampMs))
        )
      : [];
    state = {
      fetchedAtMs: Number(parsed.fetchedAtMs || 0),
      lastUpstreamAttemptMs: Number(parsed.lastUpstreamAttemptMs || 0),
      feedSource: parsed.feedSource || (events.length > 0 ? 'CACHED_SNAPSHOT' : 'UNAVAILABLE'),
      rateLimitedUntilMs: Number(parsed.rateLimitedUntilMs || 0),
      statusMessage: String(parsed.statusMessage || state.statusMessage),
      rawEvents: events,
      aiAnalysis: parsed.aiAnalysis || null,
      lastAnalyzedEventSig: String(parsed.lastAnalyzedEventSig || ''),
    };
  } catch {
    // Non-fatal: start fresh in memory
  }
}

function savePersistedCache(): void {
  try {
    fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Non-fatal in read-only or restricted disk environments
  }
}

loadPersistedCache();

function hydrateEvents(rawEvents: RawStoredEvent[], nowMs: number): EconomicNewsEvent[] {
  return rawEvents.map((ev) => {
    const minutesUntilRelease = Math.round((ev.timestampMs - nowMs) / 60000);
    let status: EconomicNewsEvent['status'] = 'UPCOMING';
    if (minutesUntilRelease < -45) {
      status = 'RELEASED';
    } else if (minutesUntilRelease <= 90) {
      status = 'IMMINENT';
    }
    const { witaDateLabel, witaTimeLabel } = formatWitaDateAndTime(ev.timestampMs);
    return {
      id: ev.id,
      title: ev.title,
      currency: ev.currency,
      impact: ev.impact,
      rawDate: ev.rawDate,
      timestampMs: ev.timestampMs,
      witaDateLabel,
      witaTimeLabel,
      forecast: ev.forecast,
      previous: ev.previous,
      minutesUntilRelease,
      status,
    };
  });
}

function evaluateDynamicOcoSteeringFlags(
  analysis: AiNewsXauAnalysis,
  events: EconomicNewsEvent[]
): AiNewsXauAnalysis {
  const beforeMin = clamp(Math.round(analysis.ocoAdvice.activeWindowMinutesBefore || 90), 30, 180);
  const afterMin = clamp(Math.round(analysis.ocoAdvice.activeWindowMinutesAfter || 45), 15, 90);
  const limitMult = Number(clamp(analysis.ocoAdvice.limitDistanceMult || 1.0, 0.75, 2.2).toFixed(2));
  const stopMult = Number(clamp(analysis.ocoAdvice.stopDistanceMult || 1.0, 0.75, 2.2).toFixed(2));

  const activeWindowEvents = events.filter(
    (ev) => ev.minutesUntilRelease >= -afterMin && ev.minutesUntilRelease <= beforeMin
  );
  const upcomingSameDay = events.filter(
    (ev) => ev.minutesUntilRelease > beforeMin && ev.minutesUntilRelease <= 180
  );
  const hasHighImpactNear = activeWindowEvents.some((ev) => ev.impact === 'High');

  const hasMeaningfulDistAdj = Math.abs(limitMult - 1) >= 0.04 || Math.abs(stopMult - 1) >= 0.04;
  const isSteeringDistance =
    hasMeaningfulDistAdj &&
    (activeWindowEvents.length > 0 ||
      upcomingSameDay.length > 0 ||
      analysis.volatilityLevel === 'HIGH' ||
      analysis.volatilityLevel === 'EXTREME');

  const isSteeringDirection =
    analysis.ocoAdvice.directionOverride !== 'FOLLOW_TECHNICAL' &&
    analysis.confidence >= 65 &&
    (activeWindowEvents.length > 0 ||
      (analysis.confidence >= 72 && upcomingSameDay.length > 0) ||
      (hasHighImpactNear && analysis.confidence >= 60));

  const isActivelySteeringOco = isSteeringDirection || isSteeringDistance;

  return {
    ...analysis,
    ocoAdvice: {
      ...analysis.ocoAdvice,
      limitDistanceMult: limitMult,
      stopDistanceMult: stopMult,
      activeWindowMinutesBefore: beforeMin,
      activeWindowMinutesAfter: afterMin,
      isSteeringDirection,
      isSteeringDistance,
      isActivelySteeringOco,
    },
  };
}

export function getLiveMeja6NewsIntelSnapshot(nowMs = Date.now()): Meja6NewsIntelSnapshot {
  const events = hydrateEvents(state.rawEvents, nowMs);
  const high = events.filter((e) => e.impact === 'High').length;
  const medium = events.filter((e) => e.impact === 'Medium').length;
  const usdCount = events.filter((e) => e.currency === 'USD').length;
  const gbpCount = events.filter((e) => e.currency === 'GBP').length;
  const cnyCount = events.filter((e) => e.currency === 'CNY').length;
  const upcoming = events.filter((e) => e.minutesUntilRelease > 0).length;

  const dynamicAnalysis = state.aiAnalysis
    ? evaluateDynamicOcoSteeringFlags(state.aiAnalysis, events)
    : null;

  const beforeMin = dynamicAnalysis?.ocoAdvice.activeWindowMinutesBefore ?? 90;
  const afterMin = dynamicAnalysis?.ocoAdvice.activeWindowMinutesAfter ?? 45;
  const activeCatalystEvents = events.filter(
    (ev) => ev.minutesUntilRelease >= -afterMin && ev.minutesUntilRelease <= beforeMin
  );
  const nextEvent =
    events.find((e) => e.minutesUntilRelease >= -15) ||
    events.find((e) => e.minutesUntilRelease > -45) ||
    null;

  const rateLimited = state.rateLimitedUntilMs > nowMs;
  const nextAutoRefreshMs =
    state.fetchedAtMs > 0 ? state.fetchedAtMs + FF_AUTO_REFRESH_TTL_MS : nowMs + FF_AUTO_REFRESH_TTL_MS;

  return {
    fetchedAt: state.fetchedAtMs > 0 ? new Date(state.fetchedAtMs).toISOString() : null,
    nextAutoRefreshAt: new Date(nextAutoRefreshMs).toISOString(),
    lastUpstreamAttemptAt:
      state.lastUpstreamAttemptMs > 0 ? new Date(state.lastUpstreamAttemptMs).toISOString() : null,
    feedSource: state.feedSource,
    rateLimited,
    statusMessage: rateLimited
      ? `Rate-limit sementara Forex Factory aktif — memakai cache valid (${events.length} berita CNY/GBP/USD).`
      : state.statusMessage,
    counts: {
      total: events.length,
      high,
      medium,
      USD: usdCount,
      GBP: gbpCount,
      CNY: cnyCount,
      upcoming,
      imminent: activeCatalystEvents.length,
    },
    nextEvent,
    activeCatalystEvents,
    events,
    aiAnalysis: dynamicAnalysis,
  };
}

export interface ActiveNewsOcoSteeringDecision {
  hasAnalysis: boolean;
  isActivelySteeringOco: boolean;
  isSteeringDirection: boolean;
  isSteeringDistance: boolean;
  steeredBias: 'BULLISH' | 'BEARISH' | null;
  limitDistanceMult: number;
  stopDistanceMult: number;
  xauBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confidence: number;
  volatilityLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'EXTREME';
  primaryCatalystTitle: string;
  headline: string;
  reason: string;
}

export function resolveActiveNewsOcoSteering(nowMs = Date.now()): ActiveNewsOcoSteeringDecision {
  const snap = getLiveMeja6NewsIntelSnapshot(nowMs);
  const ai = snap.aiAnalysis;
  if (!ai) {
    return {
      hasAnalysis: false,
      isActivelySteeringOco: false,
      isSteeringDirection: false,
      isSteeringDistance: false,
      steeredBias: null,
      limitDistanceMult: 1,
      stopDistanceMult: 1,
      xauBias: 'NEUTRAL',
      confidence: 0,
      volatilityLevel: 'LOW',
      primaryCatalystTitle: 'Belum ada analisa berita',
      headline: 'Ikuti bias teknikal 6-TF',
      reason: 'Analisa berita Forex Factory belum tersedia.',
    };
  }

  const adv = ai.ocoAdvice;
  const steeredBias: 'BULLISH' | 'BEARISH' | null = adv.isSteeringDirection
    ? adv.directionOverride === 'BUY_ONLY'
      ? 'BULLISH'
      : adv.directionOverride === 'SELL_ONLY'
        ? 'BEARISH'
        : null
    : null;

  return {
    hasAnalysis: true,
    isActivelySteeringOco: adv.isActivelySteeringOco,
    isSteeringDirection: adv.isSteeringDirection,
    isSteeringDistance: adv.isSteeringDistance,
    steeredBias,
    limitDistanceMult: adv.isSteeringDistance ? adv.limitDistanceMult : 1,
    stopDistanceMult: adv.isSteeringDistance ? adv.stopDistanceMult : 1,
    xauBias: ai.xauBias,
    confidence: ai.confidence,
    volatilityLevel: ai.volatilityLevel,
    primaryCatalystTitle: ai.primaryCatalystTitle,
    headline: adv.advisoryHeadline,
    reason: adv.reason,
  };
}

function buildDeterministicNewsAnalysis(
  events: EconomicNewsEvent[],
  marketCtx: LiveXauMarketContextForNews
): AiNewsXauAnalysis {
  const imminentHigh = events.filter((e) => e.status === 'IMMINENT' && e.impact === 'High');
  const imminentMedium = events.filter((e) => e.status === 'IMMINENT' && e.impact === 'Medium');
  const upcomingHigh = events.filter((e) => e.minutesUntilRelease > 0 && e.impact === 'High');
  const nextEv = events.find((e) => e.minutesUntilRelease >= -15) || events[0] || null;

  const usdCount = events.filter((e) => e.currency === 'USD').length;
  const gbpCount = events.filter((e) => e.currency === 'GBP').length;
  const cnyCount = events.filter((e) => e.currency === 'CNY').length;

  let volatilityLevel: AiNewsXauAnalysis['volatilityLevel'] = 'LOW';
  let limitMult = 1.0;
  let stopMult = 1.0;
  if (imminentHigh.length >= 2) {
    volatilityLevel = 'EXTREME';
    limitMult = 1.65;
    stopMult = 1.8;
  } else if (imminentHigh.length === 1) {
    volatilityLevel = 'HIGH';
    limitMult = 1.4;
    stopMult = 1.55;
  } else if (imminentMedium.length > 0) {
    volatilityLevel = 'MODERATE';
    limitMult = 1.18;
    stopMult = 1.25;
  } else if (upcomingHigh.length > 0) {
    volatilityLevel = 'MODERATE';
    limitMult = 1.1;
    stopMult = 1.12;
  }

  const techBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    marketCtx.effectiveBias === 'BULLISH'
      ? 'BULLISH'
      : marketCtx.effectiveBias === 'BEARISH'
        ? 'BEARISH'
        : 'NEUTRAL';

  const primaryTitle = nextEv ? `${nextEv.currency} ${nextEv.title} (${nextEv.impact})` : 'Tidak ada rilis Medium/High aktif';
  const primaryCcy = nextEv ? nextEv.currency : 'NONE';

  const raw: AiNewsXauAnalysis = {
    analyzedAt: new Date().toISOString(),
    modelUsed: 'deterministic-macro-fallback',
    source: 'DETERMINISTIC_FALLBACK',
    xauBias: techBias,
    confidence: imminentHigh.length > 0 ? 58 : 50,
    volatilityLevel,
    primaryCatalystTitle: primaryTitle,
    primaryCatalystCurrency: primaryCcy,
    macroSummaryId: nextEv
      ? `Mode cadangan aktif: ditemukan ${events.length} berita Medium/High (USD:${usdCount}, GBP:${gbpCount}, CNY:${cnyCount}). Katalis terdekat adalah ${primaryTitle} pada ${nextEv.witaDateLabel} ${nextEv.witaTimeLabel}. Jarak OCO dilebarkan terukur untuk meredam whipsaw rilis berita sambil mempertahankan arah teknikal ${marketCtx.effectiveBias}.`
      : `Tidak ada jadwal berita Medium/High CNY, GBP, atau USD yang mendekat saat ini. Meja 1 OCO berjalan dengan jarak normal mengikuti struktur teknikal XAU/USD.`,
    currencyImpacts: {
      USD:
        usdCount > 0
          ? `${usdCount} berita Medium/High USD terdeteksi — katalis utama DXY & yield AS yang berkorelasi negatif langsung dengan XAU/USD.`
          : 'Tidak ada rilis Medium/High USD pekan ini.',
      GBP:
        gbpCount > 0
          ? `${gbpCount} berita Medium/High GBP terdeteksi — memengaruhi likuiditas & lonjakan volatilitas sesi London pada XAU/USD.`
          : 'Tidak ada rilis Medium/High GBP pekan ini.',
      CNY:
        cnyCount > 0
          ? `${cnyCount} berita Medium/High CNY terdeteksi — memengaruhi ekspektasi permintaan emas fisik Tiongkok & sentimen sesi Asia.`
          : 'Tidak ada rilis Medium/High CNY pekan ini.',
    },
    ocoAdvice: {
      directionOverride: 'FOLLOW_TECHNICAL',
      limitDistanceMult: limitMult,
      stopDistanceMult: stopMult,
      activeWindowMinutesBefore: 90,
      activeWindowMinutesAfter: 45,
      isActivelySteeringOco: false,
      isSteeringDirection: false,
      isSteeringDistance: false,
      advisoryHeadline:
        imminentHigh.length > 0
          ? `Lebarkan jarak OCO (${limitMult.toFixed(2)}x/${stopMult.toFixed(2)}x) jelang ${primaryTitle}`
          : 'Ikuti arah teknikal 6-TF dengan jarak adaptif',
      reason:
        imminentHigh.length > 0
          ? 'Perlindungan otomatis terhadap lonjakan wick saat rilis High Impact CNY/GBP/USD.'
          : 'Belum ada konviksi makro ekstrem; OCO mengikuti sinyal teknikal utama.',
    },
  };

  return evaluateDynamicOcoSteeringFlags(raw, events);
}

async function runGeminiXauNewsAnalysis(
  events: EconomicNewsEvent[],
  marketCtx: LiveXauMarketContextForNews,
  preferredModel: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite' = 'gemini-4-hydrogen'
): Promise<AiNewsXauAnalysis> {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return buildDeterministicNewsAnalysis(events, marketCtx);
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  // Focus prompt payload on relevant window: recent (-180m) + upcoming events (max 28 events)
  const relevantEvents = events
    .filter((ev) => ev.minutesUntilRelease >= -180)
    .slice(0, 28)
    .map((ev) => ({
      currency: ev.currency,
      impact: ev.impact,
      title: ev.title,
      witaTime: `${ev.witaDateLabel} ${ev.witaTimeLabel}`,
      minutesUntilRelease: ev.minutesUntilRelease,
      status: ev.status,
      forecast: ev.forecast || 'N/A',
      previous: ev.previous || 'N/A',
    }));

  const fallbackEvents =
    relevantEvents.length > 0
      ? relevantEvents
      : events.slice(-12).map((ev) => ({
          currency: ev.currency,
          impact: ev.impact,
          title: ev.title,
          witaTime: `${ev.witaDateLabel} ${ev.witaTimeLabel}`,
          minutesUntilRelease: ev.minutesUntilRelease,
          status: ev.status,
          forecast: ev.forecast || 'N/A',
          previous: ev.previous || 'N/A',
        }));

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      xauBias: {
        type: Type.STRING,
        enum: ['BULLISH', 'BEARISH', 'NEUTRAL'],
      },
      confidence: { type: Type.NUMBER },
      volatilityLevel: {
        type: Type.STRING,
        enum: ['LOW', 'MODERATE', 'HIGH', 'EXTREME'],
      },
      primaryCatalystTitle: { type: Type.STRING },
      primaryCatalystCurrency: {
        type: Type.STRING,
        enum: ['USD', 'GBP', 'CNY', 'MIXED', 'NONE'],
      },
      macroSummaryId: { type: Type.STRING },
      currencyImpacts: {
        type: Type.OBJECT,
        properties: {
          USD: { type: Type.STRING },
          GBP: { type: Type.STRING },
          CNY: { type: Type.STRING },
        },
        required: ['USD', 'GBP', 'CNY'],
      },
      ocoAdvice: {
        type: Type.OBJECT,
        properties: {
          directionOverride: {
            type: Type.STRING,
            enum: ['BUY_ONLY', 'SELL_ONLY', 'FOLLOW_TECHNICAL'],
          },
          limitDistanceMult: { type: Type.NUMBER },
          stopDistanceMult: { type: Type.NUMBER },
          activeWindowMinutesBefore: { type: Type.NUMBER },
          activeWindowMinutesAfter: { type: Type.NUMBER },
          advisoryHeadline: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: [
          'directionOverride',
          'limitDistanceMult',
          'stopDistanceMult',
          'activeWindowMinutesBefore',
          'activeWindowMinutesAfter',
          'advisoryHeadline',
          'reason',
        ],
      },
    },
    required: [
      'xauBias',
      'confidence',
      'volatilityLevel',
      'primaryCatalystTitle',
      'primaryCatalystCurrency',
      'macroSummaryId',
      'currencyImpacts',
      'ocoAdvice',
    ],
  };

  const systemInstruction = [
    'Kamu adalah AI INDICATOR (Kepala Analis Makro & Teknikal XAU/USD) pada meja trading institusional.',
    'Meja 6 Jurnal baru saja menarik berita kalender ekonomi Forex Factory yang difilter ketat HANYA untuk berita Medium Impact dan High Impact pada mata uang CNY, GBP, dan USD.',
    'Kamu diberi KELELUASAAN ANALISA PENUH untuk memprediksi dampak berita tersebut terhadap XAU/USD (Emas) dan memberikan saran operasional konkret yang akan OTOMATIS mengubah jarak OCO serta arah OCO pada Meja 1 OCO.',
    'Pahami jalur transmisi makro terhadap XAU/USD:',
    '1. USD: Dampak paling dominan (inflasi CPI/PCE/PPI, tenaga kerja NFP/Claims, suku bunga The Fed, GDP, PMI). Data USD lebih lemah/dovish umumnya BULLISH XAU/USD; data USD lebih kuat/hawkish umumnya BEARISH XAU/USD.',
    '2. GBP: Memengaruhi sentimen risiko Eropa, yield global, dan lonjakan likuiditas/whipsaw Sesi London pada XAU/USD.',
    '3. CNY: Tiongkok adalah konsumen emas fisik terbesar & pembeli cadangan PBoC. Stimulus/data ekonomi kuat mendukung permintaan fisik & risk-on komoditas, sementara pelemahan ekstrem memicu safe-haven atau tekanan likuiditas sesi Asia.',
    'Aturan saran ke Meja 1 OCO:',
    '- `directionOverride`: pilih `BUY_ONLY` (Meja 1 memasang BUY LIMIT + BUY STOP) atau `SELL_ONLY` (Meja 1 memasang SELL LIMIT + SELL STOP) jika kamu punya proyeksi arah XAU/USD yang tegas menjelang/saat rilis berita penting (`confidence >= 65`). Pilih `FOLLOW_TECHNICAL` jika berita masih jauh/seimbang sehingga Meja 1 cukup mengikuti bias teknikal 6-TF.',
    '- `limitDistanceMult` dan `stopDistanceMult` (rentang WAJIB 0.75 sampai 2.20): lebarkan (`1.25 - 2.00`) saat menjelang berita High Impact/whipsaw agar pending OCO tidak terkena sapuan palsu; rapatkan (`0.80 - 0.95`) hanya jika tren makro bersih searah dan volatilitas terkendali; `1.00` bila netral.',
    '- `activeWindowMinutesBefore` (30-180) dan `activeWindowMinutesAfter` (15-90): jendela aktif berlakunya saran sebelum & sesudah rilis berita.',
    '- Seluruh narasi (`macroSummaryId`, `currencyImpacts`, `advisoryHeadline`, `reason`) HARUS ditulis dalam Bahasa Indonesia yang tajam, taktis, dan mudah dibaca trader.',
  ].join('\n');

  const userPayload = {
    waktuWitaSekarang: marketCtx.witaTimeLabel,
    konteksLiveXauUsd: {
      hargaSpot: marketCtx.spotPrice,
      sesiAktif: marketCtx.activeSession,
      biasTeknikal6Tf: marketCtx.effectiveBias,
      dmsBias: marketCtx.dmsBias,
      adxH4: marketCtx.adxH4,
      adxM15: marketCtx.adxM15,
      adxM1: marketCtx.adxM1,
      strukturPasar: marketCtx.structureBias,
    },
    totalBeritaTerfilterPekanIni: events.length,
    daftarBeritaForexFactory_CNY_GBP_USD_MediumHigh: fallbackEvents,
  };

  const modelsToTry: Array<'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'> =
    preferredModel === 'gemini-3.1-flash-lite'
      ? ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
      : ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

  let lastErr: unknown = null;
  for (const modelName of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: JSON.stringify(userPayload),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          ...(modelName === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });
      const text = String(response.text || '').trim();
      if (!text) throw new Error('Respon Gemini kosong');
      const parsed = JSON.parse(text);

      const xauBias: AiNewsXauAnalysis['xauBias'] =
        parsed.xauBias === 'BULLISH' || parsed.xauBias === 'BEARISH' ? parsed.xauBias : 'NEUTRAL';
      const volatilityLevel: AiNewsXauAnalysis['volatilityLevel'] =
        parsed.volatilityLevel === 'LOW' ||
        parsed.volatilityLevel === 'MODERATE' ||
        parsed.volatilityLevel === 'HIGH' ||
        parsed.volatilityLevel === 'EXTREME'
          ? parsed.volatilityLevel
          : 'MODERATE';
      const dirOverride: AiNewsXauOcoAdvice['directionOverride'] =
        parsed.ocoAdvice?.directionOverride === 'BUY_ONLY' ||
        parsed.ocoAdvice?.directionOverride === 'SELL_ONLY'
          ? parsed.ocoAdvice.directionOverride
          : 'FOLLOW_TECHNICAL';
      const primaryCcy: AiNewsXauAnalysis['primaryCatalystCurrency'] =
        parsed.primaryCatalystCurrency === 'USD' ||
        parsed.primaryCatalystCurrency === 'GBP' ||
        parsed.primaryCatalystCurrency === 'CNY' ||
        parsed.primaryCatalystCurrency === 'MIXED'
          ? parsed.primaryCatalystCurrency
          : 'NONE';

      const analysis: AiNewsXauAnalysis = {
        analyzedAt: new Date().toISOString(),
        modelUsed: modelName,
        source: 'GEMINI_AI',
        xauBias,
        confidence: Math.round(clamp(Number(parsed.confidence ?? 60), 0, 100)),
        volatilityLevel,
        primaryCatalystTitle: String(parsed.primaryCatalystTitle || 'Kalender Makro CNY/GBP/USD').slice(0, 140),
        primaryCatalystCurrency: primaryCcy,
        macroSummaryId: String(parsed.macroSummaryId || '').slice(0, 750),
        currencyImpacts: {
          USD: String(parsed.currencyImpacts?.USD || 'Tidak ada dampak dominan USD saat ini.').slice(0, 260),
          GBP: String(parsed.currencyImpacts?.GBP || 'Tidak ada dampak dominan GBP saat ini.').slice(0, 260),
          CNY: String(parsed.currencyImpacts?.CNY || 'Tidak ada dampak dominan CNY saat ini.').slice(0, 260),
        },
        ocoAdvice: {
          directionOverride: dirOverride,
          limitDistanceMult: Number(clamp(Number(parsed.ocoAdvice?.limitDistanceMult ?? 1), 0.75, 2.2).toFixed(2)),
          stopDistanceMult: Number(clamp(Number(parsed.ocoAdvice?.stopDistanceMult ?? 1), 0.75, 2.2).toFixed(2)),
          activeWindowMinutesBefore: Math.round(clamp(Number(parsed.ocoAdvice?.activeWindowMinutesBefore ?? 90), 30, 180)),
          activeWindowMinutesAfter: Math.round(clamp(Number(parsed.ocoAdvice?.activeWindowMinutesAfter ?? 45), 15, 90)),
          isActivelySteeringOco: false,
          isSteeringDirection: false,
          isSteeringDistance: false,
          advisoryHeadline: String(parsed.ocoAdvice?.advisoryHeadline || 'Penyesuaian OCO adaptif berbasis berita').slice(0, 160),
          reason: String(parsed.ocoAdvice?.reason || '').slice(0, 320),
        },
      };

      return evaluateDynamicOcoSteeringFlags(analysis, events);
    } catch (err) {
      lastErr = err;
    }
  }

  console.log('[MEJA 6 NEWS AI] Model AI sibuk sementara, beralih aman ke analisa deterministik:', (lastErr as any)?.message || lastErr);
  return buildDeterministicNewsAnalysis(events, marketCtx);
}

async function fetchUpstreamForexFactory(): Promise<{
  events: RawStoredEvent[];
  source: 'FF_JSON' | 'FF_XML';
}> {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (compatible; XauUsdInstitutionalDesk/1.0; +https://forexfactory.com)',
    Accept: 'application/json, application/xml, text/xml;q=0.9, */*;q=0.8',
  };

  // Primary: JSON feed
  try {
    const res = await fetch(FF_JSON_URL, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    const body = await res.text();
    if (res.status === 429) {
      throw new Error('FF_RATE_LIMITED_HTML');
    }
    if (!res.ok) {
      throw new Error(`FF JSON HTTP ${res.status}`);
    }
    const events = parseForexFactoryJson(body);
    return { events, source: 'FF_JSON' };
  } catch (jsonErr: any) {
    if (String(jsonErr?.message || '').includes('FF_RATE_LIMITED_HTML')) {
      throw jsonErr;
    }
    // Backup: XML feed
    const resXml = await fetch(FF_XML_URL, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    const bodyXml = await resXml.text();
    if (resXml.status === 429) {
      throw new Error('FF_RATE_LIMITED_HTML');
    }
    if (!resXml.ok) {
      throw new Error(`FF XML HTTP ${resXml.status}`);
    }
    const events = parseForexFactoryXml(bodyXml);
    return { events, source: 'FF_XML' };
  }
}

function buildEventWindowSignature(events: EconomicNewsEvent[]): string {
  const imminentIds = events
    .filter((e) => e.status === 'IMMINENT')
    .map((e) => `${e.id}:${e.impact}`)
    .join(',');
  const nextId = events.find((e) => e.minutesUntilRelease >= 0)?.id || 'NONE';
  return `${events.length}|${nextId}|${imminentIds}`;
}

export async function syncForexFactoryAndAnalyze(options: {
  marketCtx: LiveXauMarketContextForNews;
  forceManualRefresh?: boolean;
  preferredModel?: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
}): Promise<Meja6NewsIntelSnapshot> {
  if (inflightSyncPromise) {
    return inflightSyncPromise;
  }

  const run = async (): Promise<Meja6NewsIntelSnapshot> => {
    const nowMs = Date.now();
    const forceManual = Boolean(options.forceManualRefresh);
    const cacheStale = state.fetchedAtMs <= 0 || nowMs - state.fetchedAtMs >= FF_AUTO_REFRESH_TTL_MS;
    const upstreamAllowed =
      state.rateLimitedUntilMs <= nowMs &&
      (state.lastUpstreamAttemptMs <= 0 ||
        nowMs - state.lastUpstreamAttemptMs >= FF_MIN_UPSTREAM_INTERVAL_MS);

    let feedUpdated = false;

    if ((cacheStale || forceManual) && upstreamAllowed) {
      state.lastUpstreamAttemptMs = nowMs;
      try {
        const fetched = await fetchUpstreamForexFactory();
        state.rawEvents = fetched.events;
        state.fetchedAtMs = nowMs;
        state.feedSource = fetched.source;
        state.rateLimitedUntilMs = 0;
        state.statusMessage =
          fetched.events.length > 0
            ? `Tersinkron dari Forex Factory (${fetched.source === 'FF_JSON' ? 'JSON' : 'XML'}) — ${fetched.events.length} berita Medium/High CNY, GBP & USD.`
            : 'Tersinkron dari Forex Factory — tidak ada berita Medium/High CNY, GBP, atau USD tersisa pekan ini.';
        feedUpdated = true;
      } catch (err: any) {
        const isRateLimit = String(err?.message || '').includes('FF_RATE_LIMITED_HTML');
        if (isRateLimit) {
          state.rateLimitedUntilMs = nowMs + FF_RATE_LIMIT_BACKOFF_MS;
          state.statusMessage =
            state.rawEvents.length > 0
              ? `Rate-limit sementara Forex Factory (cooldown 10m) — menggunakan snapshot cache (${state.rawEvents.length} berita).`
              : 'Rate-limit sementara Forex Factory — akan mencoba ulang otomatis setelah cooldown.';
          if (state.rawEvents.length > 0) {
            state.feedSource = 'CACHED_SNAPSHOT';
          }
        } else {
          state.statusMessage =
            state.rawEvents.length > 0
              ? `Koneksi Forex Factory sempat terganggu (${String(err?.message || 'timeout')}) — memakai cache (${state.rawEvents.length} berita).`
              : `Gagal menarik Forex Factory: ${String(err?.message || 'jaringan tidak tersedia')}`;
          if (state.rawEvents.length > 0) {
            state.feedSource = 'CACHED_SNAPSHOT';
          }
        }
      }
    } else if (forceManual) {
      const nextAllowedMs = Math.max(
        state.rateLimitedUntilMs,
        state.lastUpstreamAttemptMs + FF_MIN_UPSTREAM_INTERVAL_MS
      );
      const waitSec = Math.max(1, Math.ceil((nextAllowedMs - nowMs) / 1000));
      state.statusMessage =
        state.rawEvents.length > 0
          ? `Memakai cache Forex Factory valid (${state.rawEvents.length} berita, proteksi limit FF ${waitSec}s) & memperbarui analisa AI Indicator.`
          : `Proteksi limit Forex Factory aktif (${waitSec}s tersisa) — akan menarik ulang otomatis setelah cooldown.`;
    }

    const hydratedEvents = hydrateEvents(state.rawEvents, nowMs);
    const currentSig = buildEventWindowSignature(hydratedEvents);
    const lastAiMs = state.aiAnalysis?.analyzedAt ? Date.parse(state.aiAnalysis.analyzedAt) : 0;
    const aiStale = !state.aiAnalysis || nowMs - lastAiMs >= AI_AUTO_REANALYZE_TTL_MS;
    const shouldAnalyze =
      forceManual ||
      feedUpdated ||
      aiStale ||
      currentSig !== state.lastAnalyzedEventSig;

    if (shouldAnalyze) {
      state.aiAnalysis = await runGeminiXauNewsAnalysis(
        hydratedEvents,
        options.marketCtx,
        options.preferredModel || 'gemini-4-hydrogen'
      );
      state.lastAnalyzedEventSig = currentSig;
    }

    savePersistedCache();
    return getLiveMeja6NewsIntelSnapshot(Date.now());
  };

  inflightSyncPromise = run().finally(() => {
    inflightSyncPromise = null;
  });

  return inflightSyncPromise;
}
