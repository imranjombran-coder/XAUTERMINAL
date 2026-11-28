import React, { useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  PlusCircle,
  Download,
  Trash2,
  CheckCircle,
  XCircle,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  Filter,
  Search,
  Calendar,
  RotateCcw,
  Zap,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  EconomicNewsEvent,
  Meja6NewsIntelSnapshot,
  TradeRecord,
  XauVolatilityBar,
} from '../types/terminal';
import { formatSignedRupiah } from '../utils/storage';
import { downloadTradesJournalCsv } from '../utils/localDb';

interface JournalPanelProps {
  trades: TradeRecord[];
  onAddTrade: (trade: TradeRecord) => void;
  onUpdateTradeStatus: (
    id: string,
    status: 'PENDING' | 'PENDING ORDER' | 'ACTIVE' | 'OPEN' | 'WIN' | 'LOSS' | 'BE',
    pnlIdr?: number
  ) => void;
  onDeleteTrade: (id: string) => void;
  usdIdrRate: number;
  livePrice?: number;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  volatilityBars?: XauVolatilityBar[];
}

interface TradeNewsCorrelation {
  event: EconomicNewsEvent;
  deltaMinutes: number; // tradeMs - eventMs (positive = after release, negative = before release)
  priceMoveUsd: number;
  isSpike: boolean;
  strength: 'HIGH' | 'MEDIUM';
}

interface SparklineNewsMarker {
  event: EconomicNewsEvent;
  xRatio: number; // 0..1 across sparkline window
  nearestBarIndex: number;
  barRangeUsd: number;
  barSpikeRatio: number;
  isSpikeAligned: boolean;
}

function formatWitaShortTimestamp(timeMs: number): string {
  try {
    const d = new Date(timeMs);
    const fmt = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Makassar',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${fmt.format(d).replace('.', ':')} WITA`;
  } catch {
    return new Date(timeMs).toISOString().slice(5, 16).replace('T', ' ');
  }
}

function parseTradeTimestampMs(t: TradeRecord): number | null {
  const candidates = [t.triggeredAt, t.date];
  for (const raw of candidates) {
    if (!raw) continue;
    const cleaned = String(raw).trim();
    const direct = Date.parse(cleaned);
    if (Number.isFinite(direct)) return direct;
    // Handle "YYYY-MM-DD HH:mm" format
    const normalized = cleaned.replace(' ', 'T');
    const parsedIso = Date.parse(normalized);
    if (Number.isFinite(parsedIso)) return parsedIso;
  }
  return null;
}

function computeTradePriceMoveUsd(t: TradeRecord, livePrice?: number): number {
  if (typeof t.closePrice === 'number' && t.closePrice > 0 && Number.isFinite(t.entry)) {
    return Number(Math.abs(t.closePrice - t.entry).toFixed(2));
  }
  if ((t.status === 'ACTIVE' || t.status === 'OPEN') && livePrice && Number.isFinite(t.entry)) {
    return Number(Math.abs(livePrice - t.entry).toFixed(2));
  }
  const fallback = Math.max(Number(t.slDistanceUsd) || 0, Number(t.tpDistanceUsd) || 0);
  return Number(fallback.toFixed(2));
}

export const JournalPanel: React.FC<JournalPanelProps> = ({
  trades,
  onAddTrade,
  onUpdateTradeStatus,
  onDeleteTrade,
  usdIdrRate,
  livePrice,
  newsIntel = null,
  volatilityBars = [],
}) => {
  const [showManualForm, setShowManualForm] = useState<boolean>(false);
  const [showNewsCorrTooltip, setShowNewsCorrTooltip] = useState<boolean>(false);
  const [showSparklineStrip, setShowSparklineStrip] = useState<boolean>(true);
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [selectedNewsId, setSelectedNewsId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterDirection, setFilterDirection] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [filterDatePreset, setFilterDatePreset] = useState<'ALL' | 'TODAY' | '7D' | '30D' | 'CUSTOM'>('ALL');
  const [customDate, setCustomDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Form State
  const [direction, setDirection] = useState<'BUY' | 'SELL'>('BUY');
  const [entryPrice, setEntryPrice] = useState<string>('2685.50');
  const [slPrice, setSlPrice] = useState<string>('2680.50');
  const [tpPrice, setTpPrice] = useState<string>('2695.50');
  const [lotSize, setLotSize] = useState<string>('0.01');
  const [status, setStatus] = useState<'OPEN' | 'WIN' | 'LOSS' | 'BE'>('WIN');
  const [notes, setNotes] = useState<string>('Manual log OCO Reversed Trailing');

  const ep = parseFloat(entryPrice) || 0;
  const sl = parseFloat(slPrice) || 0;
  const tp = parseFloat(tpPrice) || 0;
  const lot = parseFloat(lotSize) || 0.01;

  const slDist = Math.abs(ep - sl);
  const tpDist = Math.abs(tp - ep);
  const rr = slDist > 0 ? Number((tpDist / slDist).toFixed(2)) : 0;

  const maxLossUsd = slDist * lot * 100;
  const maxGainUsd = tpDist * lot * 100;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ep) return;

    let pnlUsd = 0;
    let pnlIdr = 0;

    if (status === 'WIN') {
      pnlUsd = maxGainUsd;
      pnlIdr = Math.round(pnlUsd * usdIdrRate);
    } else if (status === 'LOSS') {
      pnlUsd = -maxLossUsd;
      pnlIdr = -Math.round(maxLossUsd * usdIdrRate);
    }

    const newTrade: TradeRecord = {
      id: `OCO-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString().replace('T', ' ').slice(0, 16),
      direction,
      entry: ep,
      sl,
      tp,
      slDistanceUsd: Number(slDist.toFixed(2)),
      tpDistanceUsd: Number(tpDist.toFixed(2)),
      rrRatio: rr,
      lotSize: lot,
      status,
      pnlUsd: Number(pnlUsd.toFixed(2)),
      pnlIdr,
      notes: notes.trim() || 'Manual entry',
      divisionRef: 'Manual Log',
    };

    onAddTrade(newTrade);
    setShowManualForm(false);
  };

  const handleExportCsv = () => {
    downloadTradesJournalCsv(trades, (t) => {
      const moveUsd = computeTradePriceMoveUsd(t, livePrice);
      const corr = newsCorrelationSummary.byTradeId.get(t.id);
      const corrLabel = corr
        ? `${corr.event.currency} ${corr.event.impact} (${corr.deltaMinutes >= 0 ? `T+${corr.deltaMinutes}m` : `H-${Math.abs(corr.deltaMinutes)}m`}): ${corr.event.title}`
        : moveUsd >= newsCorrelationSummary.spikeThresholdUsd
          ? 'Unscheduled Volatility Spike'
          : 'Baseline';
      return {
        moveUsd: moveUsd.toFixed(2),
        correlationLabel: corrLabel,
      };
    });
  };

  const filteredTrades = trades.filter((t) => {
    if (filterStatus !== 'ALL') {
      if (filterStatus === 'PENDING') {
        if (t.status !== 'PENDING' && t.status !== 'PENDING ORDER') return false;
      } else if (filterStatus === 'ACTIVE') {
        if (t.status !== 'ACTIVE' && t.status !== 'OPEN') return false;
      } else if (t.status !== filterStatus) {
        return false;
      }
    }

    if (filterDirection !== 'ALL' && t.direction !== filterDirection) {
      return false;
    }

    const tradeDateStr = (t.date || '').slice(0, 10);
    if (filterDatePreset === 'TODAY') {
      const todayStr = new Date().toISOString().slice(0, 10);
      if (tradeDateStr !== todayStr) return false;
    } else if (filterDatePreset === '7D' || filterDatePreset === '30D') {
      const days = filterDatePreset === '7D' ? 7 : 30;
      const parsedMs = Date.parse((t.date || '').replace(' ', 'T'));
      if (!Number.isNaN(parsedMs)) {
        const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
        if (parsedMs < cutoff) return false;
      }
    } else if (filterDatePreset === 'CUSTOM' && customDate) {
      if (!tradeDateStr.includes(customDate)) return false;
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const haystack = [
        t.id,
        t.date,
        t.direction,
        t.orderType || '',
        t.status,
        t.notes || '',
        t.divisionRef || '',
        t.entry.toFixed(2),
        t.sl.toFixed(2),
        t.tp.toFixed(2),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const hasActiveFilters =
    filterStatus !== 'ALL' ||
    filterDirection !== 'ALL' ||
    filterDatePreset !== 'ALL' ||
    Boolean(customDate) ||
    searchQuery.trim().length > 0;

  const resetAllFilters = () => {
    setFilterStatus('ALL');
    setFilterDirection('ALL');
    setFilterDatePreset('ALL');
    setCustomDate('');
    setSearchQuery('');
  };

  const totalClosed = trades.filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE');
  const wins = totalClosed.filter((t) => t.status === 'WIN');
  const winRate = totalClosed.length > 0 ? Math.round((wins.length / totalClosed.length) * 100) : 0;
  const netPnlIdr = totalClosed.reduce((acc, t) => acc + (t.pnlIdr || 0), 0);

  // Compute real correlation between Forex Factory news events (CNY/GBP/USD) and XAUUSD trade volatility spikes
  const newsCorrelationSummary = useMemo(() => {
    const events = newsIntel?.events ?? [];
    const byTradeId = new Map<string, TradeNewsCorrelation>();
    const movesAll = trades
      .map((t) => computeTradePriceMoveUsd(t, livePrice))
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    const medianMoveUsd =
      movesAll.length > 0 ? movesAll[Math.floor(movesAll.length / 2)] : 3.2;
    const spikeThresholdUsd = Math.max(4.5, Number((medianMoveUsd * 1.45).toFixed(2)));

    const WINDOW_MS = 120 * 60 * 1000; // ±120 minutes correlation window
    const newsTradeMoves: number[] = [];
    const nonNewsTradeMoves: number[] = [];

    for (const t of trades) {
      const moveUsd = computeTradePriceMoveUsd(t, livePrice);
      const tradeMs = parseTradeTimestampMs(t);
      let bestEvent: EconomicNewsEvent | null = null;
      let bestAbsDiff = Infinity;
      let bestSignedMin = 0;

      if (tradeMs !== null && events.length > 0) {
        for (const ev of events) {
          const diffMs = tradeMs - ev.timestampMs;
          const absMs = Math.abs(diffMs);
          if (absMs <= WINDOW_MS && absMs < bestAbsDiff) {
            bestAbsDiff = absMs;
            bestEvent = ev;
            bestSignedMin = Math.round(diffMs / 60000);
          }
        }
      }

      if (bestEvent) {
        const isSpike = moveUsd >= spikeThresholdUsd;
        const strength: 'HIGH' | 'MEDIUM' =
          bestEvent.impact === 'High' && (Math.abs(bestSignedMin) <= 60 || isSpike)
            ? 'HIGH'
            : 'MEDIUM';
        byTradeId.set(t.id, {
          event: bestEvent,
          deltaMinutes: bestSignedMin,
          priceMoveUsd: moveUsd,
          isSpike,
          strength,
        });
        if (moveUsd > 0) newsTradeMoves.push(moveUsd);
      } else if (moveUsd > 0) {
        nonNewsTradeMoves.push(moveUsd);
      }
    }

    const avgNewsMoveUsd =
      newsTradeMoves.length > 0
        ? Number((newsTradeMoves.reduce((s, v) => s + v, 0) / newsTradeMoves.length).toFixed(2))
        : null;
    const avgBaselineMoveUsd =
      nonNewsTradeMoves.length > 0
        ? Number((nonNewsTradeMoves.reduce((s, v) => s + v, 0) / nonNewsTradeMoves.length).toFixed(2))
        : null;
    const spikeRatio =
      avgNewsMoveUsd !== null && avgBaselineMoveUsd !== null && avgBaselineMoveUsd > 0
        ? Number((avgNewsMoveUsd / avgBaselineMoveUsd).toFixed(2))
        : null;

    const recentEvents = events
      .filter((e) => e.minutesUntilRelease <= 180 && e.minutesUntilRelease >= -1440)
      .sort((a, b) => Math.abs(a.minutesUntilRelease) - Math.abs(b.minutesUntilRelease))
      .slice(0, 3);
    const fallbackEvents = recentEvents.length > 0 ? recentEvents : events.slice(0, 3);

    const matchedEntries = Array.from(byTradeId.entries())
      .map(([tradeId, corr]) => ({ tradeId, corr }))
      .sort((a, b) => b.corr.priceMoveUsd - a.corr.priceMoveUsd)
      .slice(0, 3);

    const aiVol = newsIntel?.aiAnalysis?.volatilityLevel ?? null;
    const isElevated =
      aiVol === 'HIGH' ||
      aiVol === 'EXTREME' ||
      (newsIntel?.counts.imminent ?? 0) > 0 ||
      matchedEntries.some((m) => m.corr.isSpike);

    return {
      byTradeId,
      matchedCount: byTradeId.size,
      spikeCount: Array.from(byTradeId.values()).filter((c) => c.isSpike).length,
      medianMoveUsd,
      spikeThresholdUsd,
      avgNewsMoveUsd,
      avgBaselineMoveUsd,
      spikeRatio,
      matchedEntries,
      highlightEvents: fallbackEvents,
      aiVol,
      isElevated,
    };
  }, [trades, newsIntel, livePrice]);

  // Build real XAUUSD Volatility Correlation Sparkline dataset mapping candle spikes against Forex Factory news release timestamps
  const sparklineModel = useMemo(() => {
    const events = newsIntel?.events ?? [];
    let series: XauVolatilityBar[] = [];
    let sourceMode: 'LIVE_CANDLES' | 'TRADE_DELTA' = 'LIVE_CANDLES';

    if (volatilityBars && volatilityBars.length >= 4) {
      series = volatilityBars.slice(-72);
    } else {
      sourceMode = 'TRADE_DELTA';
      const timedTrades = trades
        .map((t) => ({ trade: t, timeMs: parseTradeTimestampMs(t), moveUsd: computeTradePriceMoveUsd(t, livePrice) }))
        .filter((x): x is { trade: TradeRecord; timeMs: number; moveUsd: number } => x.timeMs !== null)
        .sort((a, b) => a.timeMs - b.timeMs)
        .slice(-36);
      const med = Math.max(1.5, newsCorrelationSummary.medianMoveUsd);
      series = timedTrades.map(({ trade, timeMs, moveUsd }) => {
        const closeVal = trade.closePrice && trade.closePrice > 0 ? trade.closePrice : trade.entry;
        const ratio = Number((moveUsd / med).toFixed(2));
        return {
          timeMs,
          open: trade.entry,
          high: Math.max(trade.entry, closeVal) + moveUsd * 0.15,
          low: Math.min(trade.entry, closeVal) - moveUsd * 0.15,
          close: closeVal,
          rangeUsd: moveUsd,
          bodyUsd: Number(Math.abs(closeVal - trade.entry).toFixed(2)),
          spikeRatio: ratio,
          isSpike: ratio >= 1.45 && moveUsd >= 4.0,
        };
      });
    }

    if (series.length < 2) {
      return {
        sourceMode,
        series,
        medianRangeUsd: 0,
        peakRangeUsd: 0,
        maxRangeUsd: 1,
        minPrice: 0,
        maxPrice: 1,
        minTimeMs: 0,
        maxTimeMs: 1,
        spikeBarCount: 0,
        newsMarkers: [] as SparklineNewsMarker[],
        barNearestNews: new Map<number, { event: EconomicNewsEvent; deltaMinutes: number }>(),
        strongestCorrelation: null as SparklineNewsMarker | null,
      };
    }

    const minTimeMs = series[0].timeMs;
    const maxTimeMs = series[series.length - 1].timeMs;
    const timeSpanMs = Math.max(1, maxTimeMs - minTimeMs);

    const rangesSorted = series.map((b) => b.rangeUsd).sort((a, b) => a - b);
    const medianRangeUsd = Number((rangesSorted[Math.floor(rangesSorted.length / 2)] || 0).toFixed(2));
    const peakRangeUsd = Number(Math.max(...series.map((b) => b.rangeUsd)).toFixed(2));
    const maxRangeUsd = Math.max(peakRangeUsd, medianRangeUsd * 1.6, 4.0);

    const closes = series.map((b) => b.close);
    const rawMinPrice = Math.min(...closes);
    const rawMaxPrice = Math.max(...closes);
    const pricePad = Math.max(1.5, (rawMaxPrice - rawMinPrice) * 0.12);
    const minPrice = rawMinPrice - pricePad;
    const maxPrice = rawMaxPrice + pricePad;

    const MATCH_WINDOW_MS = 90 * 60 * 1000; // ±90 min alignment window
    const newsMarkers: SparklineNewsMarker[] = [];
    const barNearestNews = new Map<number, { event: EconomicNewsEvent; deltaMinutes: number }>();

    for (const ev of events) {
      if (ev.timestampMs < minTimeMs - MATCH_WINDOW_MS || ev.timestampMs > maxTimeMs + MATCH_WINDOW_MS) {
        continue;
      }
      const clampedRatio = Math.max(0, Math.min(1, (ev.timestampMs - minTimeMs) / timeSpanMs));
      let bestIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < series.length; i++) {
        const diff = Math.abs(series[i].timeMs - ev.timestampMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      // Look at peak range within ±1 bar of release (captures immediate post-release candle)
      const localWindow = [bestIdx - 1, bestIdx, bestIdx + 1].filter(
        (idx) => idx >= 0 && idx < series.length
      );
      let peakIdx = bestIdx;
      for (const idx of localWindow) {
        if (series[idx].rangeUsd > series[peakIdx].rangeUsd) {
          peakIdx = idx;
        }
      }
      const peakBar = series[peakIdx];
      newsMarkers.push({
        event: ev,
        xRatio: clampedRatio,
        nearestBarIndex: peakIdx,
        barRangeUsd: peakBar.rangeUsd,
        barSpikeRatio: peakBar.spikeRatio,
        isSpikeAligned: peakBar.isSpike || peakBar.spikeRatio >= 1.35,
      });
    }

    newsMarkers.sort((a, b) => a.xRatio - b.xRatio);

    for (let i = 0; i < series.length; i++) {
      let bestEv: EconomicNewsEvent | null = null;
      let bestAbs = Infinity;
      let bestSignedMin = 0;
      for (const ev of events) {
        const diff = series[i].timeMs - ev.timestampMs;
        const absDiff = Math.abs(diff);
        if (absDiff <= MATCH_WINDOW_MS && absDiff < bestAbs) {
          bestAbs = absDiff;
          bestEv = ev;
          bestSignedMin = Math.round(diff / 60000);
        }
      }
      if (bestEv) {
        barNearestNews.set(i, { event: bestEv, deltaMinutes: bestSignedMin });
      }
    }

    const strongestCorrelation =
      newsMarkers.length > 0
        ? [...newsMarkers].sort((a, b) => b.barRangeUsd - a.barRangeUsd)[0]
        : null;

    return {
      sourceMode,
      series,
      medianRangeUsd,
      peakRangeUsd,
      maxRangeUsd,
      minPrice,
      maxPrice,
      minTimeMs,
      maxTimeMs,
      spikeBarCount: series.filter((b) => b.isSpike).length,
      newsMarkers,
      barNearestNews,
      strongestCorrelation,
    };
  }, [volatilityBars, trades, livePrice, newsIntel, newsCorrelationSummary.medianMoveUsd]);

  const activeInspectedMarker = useMemo(() => {
    if (!selectedNewsId) return null;
    return sparklineModel.newsMarkers.find((m) => m.event.id === selectedNewsId) ?? null;
  }, [selectedNewsId, sparklineModel.newsMarkers]);

  const activeInspectedBar =
    hoveredBarIdx !== null && sparklineModel.series[hoveredBarIdx]
      ? {
          index: hoveredBarIdx,
          bar: sparklineModel.series[hoveredBarIdx],
          news: sparklineModel.barNearestNews.get(hoveredBarIdx) ?? null,
        }
      : null;

  return (
    <div className="flex flex-col bg-[#050505] border border-[#1f2937] rounded-sm text-xs font-mono">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0b0c10] border-b border-[#1f2937]">
        <div className="flex flex-wrap items-center gap-2">
          <BookOpen className="w-4 h-4 text-teal-400" />
          <span className="font-bold text-gray-100 tracking-wide">
            DIVISI 6: JURNAL &amp; LAPORAN OTOMATIS
          </span>
          <span className="text-[10px] text-gray-500 hidden sm:inline">
            [FIRESTORE SYNC IDR]
          </span>

          {/* Compact News <-> XAUUSD Volatility Correlation Indicator & Tooltip */}
          <div
            className="relative"
            onMouseEnter={() => setShowNewsCorrTooltip(true)}
            onMouseLeave={() => setShowNewsCorrTooltip(false)}
          >
            <button
              type="button"
              onClick={() => setShowNewsCorrTooltip((prev) => !prev)}
              onFocus={() => setShowNewsCorrTooltip(true)}
              onBlur={() => setShowNewsCorrTooltip(false)}
              aria-expanded={showNewsCorrTooltip}
              aria-label="Korelasi Berita Forex Factory dengan Lonjakan Volatilitas XAUUSD"
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono font-bold transition-colors cursor-pointer border-b whitespace-nowrap ${
                newsCorrelationSummary.isElevated
                  ? 'text-amber-300 border-amber-400/70 hover:text-amber-200'
                  : 'text-cyan-300 border-cyan-500/50 hover:text-cyan-200'
              }`}
            >
              {newsCorrelationSummary.isElevated ? (
                <Zap className="w-3 h-3 shrink-0" />
              ) : (
                <Activity className="w-3 h-3 shrink-0" />
              )}
              <span className="tabular-nums">
                NEWS↔VOL
                {newsCorrelationSummary.matchedCount > 0
                  ? ` ${newsCorrelationSummary.matchedCount}x`
                  : newsCorrelationSummary.aiVol
                    ? ` · ${newsCorrelationSummary.aiVol}`
                    : ''}
              </span>
            </button>

            {showNewsCorrTooltip && (
              <div
                role="tooltip"
                className="absolute left-0 top-full mt-1.5 z-40 w-[300px] sm:w-[340px] p-3 bg-[#090d16] border border-cyan-700/80 shadow-[0_12px_32px_rgba(0,0,0,0.85)] text-[11px] font-mono text-slate-200 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
                  <span className="font-bold text-cyan-300 uppercase tracking-wide">
                    Korelasi Berita &amp; Volatilitas XAUUSD
                  </span>
                  {newsCorrelationSummary.aiVol && (
                    <span
                      className={`font-bold tabular-nums ${
                        newsCorrelationSummary.aiVol === 'EXTREME' ||
                        newsCorrelationSummary.aiVol === 'HIGH'
                          ? 'text-rose-400'
                          : newsCorrelationSummary.aiVol === 'MODERATE'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                      }`}
                    >
                      VOL {newsCorrelationSummary.aiVol}
                    </span>
                  )}
                </div>

                {/* Observed Journal Trade Volatility Comparison */}
                <div className="grid grid-cols-2 gap-2 text-[10px] tabular-nums bg-[#0d1322] p-2 border border-slate-800">
                  <div>
                    <div className="text-slate-400">TRADE DEKAT NEWS (±2j)</div>
                    <div className="text-slate-100 font-bold mt-0.5">
                      {newsCorrelationSummary.matchedCount} trade ·{' '}
                      <span className="text-amber-300">
                        {newsCorrelationSummary.avgNewsMoveUsd !== null
                          ? `±$${newsCorrelationSummary.avgNewsMoveUsd.toFixed(2)}`
                          : 'Belum ada'}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">RATA-RATA NON-NEWS</div>
                    <div className="text-slate-100 font-bold mt-0.5">
                      {newsCorrelationSummary.avgBaselineMoveUsd !== null
                        ? `±$${newsCorrelationSummary.avgBaselineMoveUsd.toFixed(2)}`
                        : '—'}
                      {newsCorrelationSummary.spikeRatio !== null && (
                        <span
                          className={
                            newsCorrelationSummary.spikeRatio >= 1.25
                              ? ' text-rose-400'
                              : ' text-cyan-300'
                          }
                        >
                          {' '}
                          ({newsCorrelationSummary.spikeRatio.toFixed(2)}x)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {newsCorrelationSummary.matchedEntries.length > 0 ? (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase text-slate-400">
                      Lonjakan XAUUSD Terkorelasi (Ambang ≥${newsCorrelationSummary.spikeThresholdUsd.toFixed(2)})
                    </div>
                    {newsCorrelationSummary.matchedEntries.map(({ tradeId, corr }) => (
                      <div
                        key={tradeId}
                        className="flex items-start justify-between gap-2 text-[10px] py-1 border-t border-slate-800/70"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-100 truncate">
                            <span
                              className={
                                corr.event.impact === 'High'
                                  ? 'text-rose-400 font-bold'
                                  : 'text-amber-300 font-bold'
                              }
                            >
                              [{corr.event.currency}]
                            </span>{' '}
                            {corr.event.title}
                          </div>
                          <div className="text-slate-400 tabular-nums">
                            {tradeId} · {corr.deltaMinutes >= 0 ? `T+${corr.deltaMinutes}m` : `H-${Math.abs(corr.deltaMinutes)}m`} rilis
                          </div>
                        </div>
                        <span
                          className={`font-bold tabular-nums shrink-0 ${
                            corr.isSpike ? 'text-rose-400' : 'text-amber-300'
                          }`}
                        >
                          Δ${corr.priceMoveUsd.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : newsCorrelationSummary.highlightEvents.length > 0 ? (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase text-slate-400">
                      Katalis CNY · GBP · USD Pemicu Volatilitas Terdekat
                    </div>
                    {newsCorrelationSummary.highlightEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between gap-2 text-[10px] py-1 border-t border-slate-800/70"
                      >
                        <span className="truncate text-slate-200">
                          <strong
                            className={
                              ev.impact === 'High' ? 'text-rose-400' : 'text-amber-300'
                            }
                          >
                            {ev.currency} {ev.impact.toUpperCase()}
                          </strong>{' '}
                          {ev.title}
                        </span>
                        <span className="text-slate-400 tabular-nums shrink-0">
                          {ev.witaDateLabel} {ev.witaTimeLabel.replace(' WITA', '')}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-400">
                    Menunggu sinkronisasi berita Forex Factory (CNY, GBP, USD) dari Meja 6 untuk memetakan korelasi lonjakan XAUUSD.
                  </div>
                )}

                {newsIntel?.aiAnalysis && (
                  <div className="pt-1.5 border-t border-slate-800 text-[10px] text-cyan-200 leading-snug">
                    AI Indicator ({newsIntel.aiAnalysis.xauBias} {newsIntel.aiAnalysis.confidence}%):{' '}
                    {newsIntel.aiAnalysis.ocoAdvice.advisoryHeadline}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-gray-400">WIN RATE:</span>
            <span className={`font-bold ${winRate >= 50 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {winRate}%
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] border-l border-gray-800 pl-3">
            <span className="text-gray-400">NET PnL:</span>
            <span className={`font-bold ${netPnlIdr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {formatSignedRupiah(netPnlIdr)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowManualForm(!showManualForm)}
            className="flex items-center gap-1 px-2 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 rounded transition-colors text-[11px] cursor-pointer"
          >
            <PlusCircle className="w-3 h-3" />
            <span>{showManualForm ? 'Tutup Form' : 'Catat Manual'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            title="Ekspor tabel Jurnal Trade ke file CSV untuk Microsoft Excel"
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 rounded transition-colors text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3 h-3 shrink-0" />
            <span>Download Jurnal (CSV)</span>
          </button>
        </div>
      </div>

      {/* Manual Entry Form */}
      {showManualForm && (
        <form onSubmit={handleSubmit} className="p-3 bg-[#08080c] border-b border-[#1f2937] space-y-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-amber-400">
            <span>INPUT CATATAN JURNAL MANUAL</span>
            <span className="text-gray-500 font-normal">1 Lot XAUUSD = 100 oz</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <div>
              <label className="block text-[10px] text-gray-400 mb-1">ARAH</label>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => setDirection('BUY')}
                  className={`py-1 text-center font-bold rounded border ${
                    direction === 'BUY'
                      ? 'bg-emerald-600/30 text-emerald-300 border-emerald-500'
                      : 'bg-black text-gray-400 border-gray-800'
                  }`}
                >
                  BUY
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('SELL')}
                  className={`py-1 text-center font-bold rounded border ${
                    direction === 'SELL'
                      ? 'bg-rose-600/30 text-rose-300 border-rose-500'
                      : 'bg-black text-gray-400 border-gray-800'
                  }`}
                >
                  SELL
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10px] text-gray-400 mb-1">ENTRY (USD)</label>
              <input
                type="number"
                step="0.01"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                className="w-full px-2 py-1 bg-black border border-gray-700 rounded text-gray-100 font-mono focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-[10px] text-gray-400 mb-1">SL (USD)</label>
              <input
                type="number"
                step="0.01"
                value={slPrice}
                onChange={(e) => setSlPrice(e.target.value)}
                className="w-full px-2 py-1 bg-black border border-gray-700 rounded text-rose-300 font-mono focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-[10px] text-gray-400 mb-1">CLOSE / TP (USD)</label>
              <input
                type="number"
                step="0.01"
                value={tpPrice}
                onChange={(e) => setTpPrice(e.target.value)}
                className="w-full px-2 py-1 bg-black border border-gray-700 rounded text-emerald-300 font-mono focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-[10px] text-gray-400 mb-1">LOT SIZE</label>
              <input
                type="number"
                step="0.01"
                value={lotSize}
                onChange={(e) => setLotSize(e.target.value)}
                className="w-full px-2 py-1 bg-black border border-gray-700 rounded text-amber-300 font-mono focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-[10px] text-gray-400 mb-1">HASIL</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
                className="w-full px-2 py-1 bg-black border border-gray-700 rounded text-gray-200 font-mono focus:border-amber-500"
              >
                <option value="WIN">WIN</option>
                <option value="LOSS">LOSS</option>
                <option value="BE">BE (Break Even)</option>
                <option value="OPEN">OPEN</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[200px]">
              <input
                type="text"
                placeholder="Catatan eksekusi..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-2 py-1 bg-black border border-gray-700 rounded text-gray-300 font-mono text-[11px] focus:border-amber-500"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-black font-bold rounded text-xs transition-colors"
            >
              Simpan ke Jurnal
            </button>
          </div>
        </form>
      )}

      {/* Search, Date, Direction & Status Filter Bar */}
      <div className="px-3 py-2 bg-[#070709] border-b border-[#18202f] space-y-2 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[180px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari ID, catatan, harga entry..."
              className="w-full pl-8 pr-2.5 py-1 bg-black/80 border border-gray-800 rounded text-gray-200 placeholder:text-gray-600 focus:outline-none focus:border-amber-500/70 text-[11px]"
            />
          </div>

          <div className="flex items-center gap-1 bg-black/60 p-0.5 rounded border border-gray-800">
            <span className="text-[10px] text-gray-500 px-1.5">ARAH:</span>
            {(['ALL', 'BUY', 'SELL'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setFilterDirection(dir)}
                className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                  filterDirection === dir
                    ? dir === 'BUY'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                      : dir === 'SELL'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/50'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {dir}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-black/60 p-0.5 rounded border border-gray-800">
            <Calendar className="w-3 h-3 text-gray-500 ml-1.5" />
            <span className="text-[10px] text-gray-500 px-1">TGL:</span>
            {(
              [
                { id: 'ALL', label: 'Semua' },
                { id: 'TODAY', label: 'Hari Ini' },
                { id: '7D', label: '7H' },
                { id: '30D', label: '30H' },
                { id: 'CUSTOM', label: 'Pilih' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterDatePreset(opt.id)}
                className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                  filterDatePreset === opt.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
            {filterDatePreset === 'CUSTOM' && (
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="ml-1 px-1.5 py-0.5 bg-black border border-gray-700 rounded text-[10px] text-gray-200 focus:border-cyan-500"
              />
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Filter className="w-3 h-3 text-gray-500 flex-shrink-0" />
            <span className="text-gray-400 flex-shrink-0 text-[10px]">STATUS:</span>
            {['ALL', 'WIN', 'LOSS', 'BE', 'ACTIVE', 'PENDING'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`px-2 py-0.5 rounded font-semibold text-[10px] whitespace-nowrap transition-colors ${
                  filterStatus === st
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                {st}
              </button>
            ))}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="ml-1 flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-rose-300 bg-rose-950/40 border border-rose-800/60 hover:bg-rose-900/50 transition-colors"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-[10px] text-gray-400 flex-shrink-0 tabular-nums">
            {livePrice && (
              <span>
                SPOT: <strong className="text-amber-400">${livePrice.toFixed(2)}</strong>
              </span>
            )}
            <span>
              <strong className="text-gray-200">{filteredTrades.length}</strong> / {trades.length}
            </span>
          </div>
        </div>
      </div>

      {/* Interactive XAUUSD Volatility Correlation Sparkline Strip */}
      <div className="bg-[#070a12] border-b border-[#18202f] px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="font-bold text-slate-100 tracking-wide">
              Volatility Correlation
            </span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="text-[10px] text-slate-400">
              XAUUSD Spikes vs. Major News (CNY / GBP / USD)
            </span>
            <span className="text-slate-600 hidden md:inline" aria-hidden="true">·</span>
            <span className="text-[10px] text-slate-500 hidden md:inline tabular-nums">
              {sparklineModel.sourceMode === 'LIVE_CANDLES'
                ? `${sparklineModel.series.length} H1 bars`
                : `${sparklineModel.series.length} trade points`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[10px] tabular-nums">
            {sparklineModel.series.length >= 2 && (
              <div className="flex flex-wrap items-center gap-2 text-slate-400">
                <span>
                  Median <strong className="text-slate-200">Δ${sparklineModel.medianRangeUsd.toFixed(2)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Peak <strong className="text-amber-300">Δ${sparklineModel.peakRangeUsd.toFixed(2)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Spikes <strong className="text-rose-400">{sparklineModel.spikeBarCount}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  News on Chart <strong className="text-cyan-300">{sparklineModel.newsMarkers.length}</strong>
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowSparklineStrip((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] text-slate-300 hover:text-cyan-200 border border-slate-800 hover:border-slate-700 rounded transition-colors cursor-pointer whitespace-nowrap"
            >
              {showSparklineStrip ? (
                <>
                  <span>Tutup</span>
                  <ChevronUp className="w-3 h-3" />
                </>
              ) : (
                <>
                  <span>Sparkline</span>
                  <ChevronDown className="w-3 h-3" />
                </>
              )}
            </button>
          </div>
        </div>

        {showSparklineStrip && (
          <div className="mt-2 space-y-1.5">
            {sparklineModel.series.length < 2 ? (
              <div className="py-4 px-3 bg-[#0a0f1c] border border-slate-800/80 text-[11px] text-slate-400 flex items-center justify-between gap-2">
                <span>
                  Menunggu data candle XAUUSD live untuk memetakan sparkline lonjakan volatilitas terhadap jadwal rilis berita Forex Factory.
                </span>
                {newsCorrelationSummary.highlightEvents[0] && (
                  <span className="text-amber-300 tabular-nums shrink-0">
                    Katalis berikut: {newsCorrelationSummary.highlightEvents[0].currency}{' '}
                    {newsCorrelationSummary.highlightEvents[0].witaTimeLabel.replace(' WITA', '')}
                  </span>
                )}
              </div>
            ) : (
              (() => {
                const W = 720;
                const H = 92;
                const padL = 6;
                const padR = 6;
                const padTop = 16;
                const padBottom = 10;
                const plotW = W - padL - padR;
                const plotH = H - padTop - padBottom;
                const n = sparklineModel.series.length;
                const stepX = n > 1 ? plotW / (n - 1) : plotW;
                const barW = Math.max(2.5, Math.min(8, (plotW / n) * 0.68));
                const priceSpan = Math.max(0.5, sparklineModel.maxPrice - sparklineModel.minPrice);

                const pricePoints = sparklineModel.series
                  .map((b, i) => {
                    const x = padL + i * stepX;
                    const y = padTop + plotH - ((b.close - sparklineModel.minPrice) / priceSpan) * (plotH * 0.88);
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(' ');

                const areaPath =
                  `M ${padL.toFixed(1)},${(padTop + plotH).toFixed(1)} ` +
                  sparklineModel.series
                    .map((b, i) => {
                      const x = padL + i * stepX;
                      const y = padTop + plotH - ((b.close - sparklineModel.minPrice) / priceSpan) * (plotH * 0.88);
                      return `L ${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ') +
                  ` L ${(padL + (n - 1) * stepX).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

                const medianBarY =
                  padTop + plotH - (sparklineModel.medianRangeUsd / sparklineModel.maxRangeUsd) * (plotH * 0.78);

                // De-overlap top news labels along X
                let lastLabelX = -100;
                const markerLayouts = sparklineModel.newsMarkers.map((m) => {
                  const x = padL + m.xRatio * plotW;
                  const showLabel = x - lastLabelX >= 28;
                  if (showLabel) lastLabelX = x;
                  const bar = sparklineModel.series[m.nearestBarIndex];
                  const priceY = bar
                    ? padTop + plotH - ((bar.close - sparklineModel.minPrice) / priceSpan) * (plotH * 0.88)
                    : padTop + plotH * 0.5;
                  return { ...m, x, priceY, showLabel };
                });

                return (
                  <>
                    <div className="relative bg-[#090d17] border border-slate-800/90 px-1.5 py-1">
                      <svg
                        viewBox={`0 0 ${W} ${H}`}
                        className="w-full h-[92px] block overflow-visible"
                        role="img"
                        aria-label="Sparkline korelasi lonjakan harga XAUUSD terhadap rilis berita besar Forex Factory"
                        onMouseLeave={() => setHoveredBarIdx(null)}
                      >
                        <defs>
                          <linearGradient id="xauVolPriceArea" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.16" />
                            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.0" />
                          </linearGradient>
                        </defs>

                        {/* Baseline & Median Volatility Guide */}
                        <line
                          x1={padL}
                          y1={padTop + plotH}
                          x2={W - padR}
                          y2={padTop + plotH}
                          stroke="#1e293b"
                          strokeWidth="1"
                        />
                        <line
                          x1={padL}
                          y1={medianBarY}
                          x2={W - padR}
                          y2={medianBarY}
                          stroke="#334155"
                          strokeWidth="0.75"
                          strokeDasharray="3 3"
                        />

                        {/* Volatility Range Histogram Bars (High - Low per candle) */}
                        {sparklineModel.series.map((b, i) => {
                          const x = padL + i * stepX;
                          const hPx = Math.max(
                            2,
                            (b.rangeUsd / sparklineModel.maxRangeUsd) * (plotH * 0.78)
                          );
                          const y = padTop + plotH - hPx;
                          const matchedNews = sparklineModel.barNearestNews.get(i);
                          const isHovered = hoveredBarIdx === i;
                          const fill = isHovered
                            ? '#22d3ee'
                            : b.isSpike && matchedNews
                              ? '#f43f5e'
                              : b.isSpike
                                ? '#f59e0b'
                                : matchedNews
                                  ? '#fb7185'
                                  : '#38bdf8';
                          const fillOpacity = isHovered
                            ? 0.95
                            : b.isSpike
                              ? 0.72
                              : matchedNews
                                ? 0.55
                                : 0.24;

                          return (
                            <g key={b.timeMs + '-' + i}>
                              <rect
                                x={x - barW / 2}
                                y={y}
                                width={barW}
                                height={hPx}
                                rx={1}
                                fill={fill}
                                fillOpacity={fillOpacity}
                              />
                              {/* Full-height invisible hit target for smooth hover */}
                              <rect
                                x={x - stepX / 2}
                                y={padTop}
                                width={Math.max(stepX, 6)}
                                height={plotH}
                                fill="transparent"
                                className="cursor-crosshair"
                                onMouseEnter={() => {
                                  setHoveredBarIdx(i);
                                  setSelectedNewsId(null);
                                }}
                              />
                            </g>
                          );
                        })}

                        {/* XAUUSD Close Price Area + Line */}
                        <path d={areaPath} fill="url(#xauVolPriceArea)" className="pointer-events-none" />
                        <polyline
                          fill="none"
                          stroke="#38bdf8"
                          strokeWidth="1.4"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          points={pricePoints}
                          className="pointer-events-none"
                        />

                        {/* Hovered Crosshair Dot */}
                        {activeInspectedBar && (() => {
                          const x = padL + activeInspectedBar.index * stepX;
                          const y =
                            padTop +
                            plotH -
                            ((activeInspectedBar.bar.close - sparklineModel.minPrice) / priceSpan) *
                              (plotH * 0.88);
                          return (
                            <g className="pointer-events-none">
                              <line
                                x1={x}
                                y1={padTop}
                                x2={x}
                                y2={padTop + plotH}
                                stroke="#22d3ee"
                                strokeWidth="0.9"
                                strokeOpacity="0.65"
                              />
                              <circle
                                cx={x}
                                cy={y}
                                r={3}
                                fill="#090d17"
                                stroke="#22d3ee"
                                strokeWidth="1.5"
                              />
                            </g>
                          );
                        })()}

                        {/* Major Forex Factory News Release Vertical Markers */}
                        {markerLayouts.map((m) => {
                          const isHigh = m.event.impact === 'High';
                          const isSelected = selectedNewsId === m.event.id;
                          const strokeColor = isSelected
                            ? '#22d3ee'
                            : isHigh
                              ? '#f43f5e'
                              : '#f59e0b';
                          return (
                            <g
                              key={m.event.id}
                              className="cursor-pointer"
                              onClick={() =>
                                setSelectedNewsId((prev) => (prev === m.event.id ? null : m.event.id))
                              }
                              onMouseEnter={() => setSelectedNewsId(m.event.id)}
                            >
                              <line
                                x1={m.x}
                                y1={padTop - 2}
                                x2={m.x}
                                y2={padTop + plotH}
                                stroke={strokeColor}
                                strokeWidth={isSelected ? '1.5' : '1'}
                                strokeDasharray="2 2"
                                strokeOpacity={isSelected ? 1 : 0.8}
                              />
                              {/* Diamond pin right on XAUUSD curve */}
                              <polygon
                                points={`${m.x},${m.priceY - 3.6} ${m.x + 3.6},${m.priceY} ${m.x},${m.priceY + 3.6} ${m.x - 3.6},${m.priceY}`}
                                fill={strokeColor}
                                stroke="#090d17"
                                strokeWidth="0.8"
                              />
                              {m.showLabel && (
                                <text
                                  x={m.x}
                                  y={10}
                                  textAnchor="middle"
                                  fill={strokeColor}
                                  fontSize="8.5"
                                  fontWeight="700"
                                  fontFamily="monospace"
                                >
                                  {m.event.currency}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </svg>
                    </div>

                    {/* Interactive Readout Strip (Fixed single-row height — zero layout shift) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] tabular-nums text-slate-300 px-0.5">
                      {activeInspectedMarker ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span
                              className={
                                activeInspectedMarker.event.impact === 'High'
                                  ? 'text-rose-400 font-bold'
                                  : 'text-amber-300 font-bold'
                              }
                            >
                              [{activeInspectedMarker.event.currency} {activeInspectedMarker.event.impact.toUpperCase()}]
                            </span>
                            <span className="text-slate-100 font-semibold truncate max-w-[260px]">
                              {activeInspectedMarker.event.title}
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="text-slate-400">
                              {activeInspectedMarker.event.witaDateLabel}{' '}
                              {activeInspectedMarker.event.witaTimeLabel.replace(' WITA', '')} WITA
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={
                                activeInspectedMarker.isSpikeAligned
                                  ? 'text-rose-400 font-bold'
                                  : 'text-cyan-300 font-bold'
                              }
                            >
                              XAUUSD Δ${activeInspectedMarker.barRangeUsd.toFixed(2)} (
                              {activeInspectedMarker.barSpikeRatio.toFixed(1)}× median)
                            </span>
                          </div>
                        </>
                      ) : activeInspectedBar ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="text-cyan-300 font-bold">
                              {formatWitaShortTimestamp(activeInspectedBar.bar.timeMs)}
                            </span>
                            <span className="text-slate-500">·</span>
                            <span>
                              Close <strong className="text-slate-100">${activeInspectedBar.bar.close.toFixed(2)}</strong>
                            </span>
                            <span className="text-slate-500">·</span>
                            <span
                              className={
                                activeInspectedBar.bar.isSpike
                                  ? 'text-amber-300 font-bold'
                                  : 'text-slate-300'
                              }
                            >
                              Range Δ${activeInspectedBar.bar.rangeUsd.toFixed(2)} (
                              {activeInspectedBar.bar.spikeRatio.toFixed(1)}×)
                              {activeInspectedBar.bar.isSpike ? ' SPIKE' : ''}
                            </span>
                          </div>
                          <div className="truncate max-w-[320px]">
                            {activeInspectedBar.news ? (
                              <span className="text-rose-300">
                                News [{activeInspectedBar.news.event.currency}]{' '}
                                {activeInspectedBar.news.event.title} (
                                {activeInspectedBar.news.deltaMinutes >= 0
                                  ? `T+${activeInspectedBar.news.deltaMinutes}m`
                                  : `H-${Math.abs(activeInspectedBar.news.deltaMinutes)}m`}
                                )
                              </span>
                            ) : (
                              <span className="text-slate-500">Tidak ada rilis berita besar ±90m</span>
                            )}
                          </div>
                        </>
                      ) : sparklineModel.strongestCorrelation ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="text-slate-400">Korelasi Terkuat:</span>
                            <span
                              className={
                                sparklineModel.strongestCorrelation.event.impact === 'High'
                                  ? 'text-rose-400 font-bold'
                                  : 'text-amber-300 font-bold'
                              }
                            >
                              [{sparklineModel.strongestCorrelation.event.currency}]
                            </span>
                            <span className="text-slate-100 truncate max-w-[230px]">
                              {sparklineModel.strongestCorrelation.event.title}
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="text-amber-300 font-bold">
                              Δ${sparklineModel.strongestCorrelation.barRangeUsd.toFixed(2)} (
                              {sparklineModel.strongestCorrelation.barSpikeRatio.toFixed(1)}×)
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5 text-[10px] text-slate-500 shrink-0">
                            <span className="text-cyan-400">― Harga XAUUSD</span>
                            <span className="text-amber-400">▮ Spike ≥1.5×</span>
                            <span className="text-rose-400">◆ Rilis News</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-slate-400 truncate">
                            Arahkan kursor ke batang sparkline untuk memeriksa lonjakan harga XAUUSD vs jadwal berita.
                            {newsCorrelationSummary.highlightEvents[0] && (
                              <span className="text-amber-300 ml-1.5">
                                Terdekat: [{newsCorrelationSummary.highlightEvents[0].currency}]{' '}
                                {newsCorrelationSummary.highlightEvents[0].title}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2.5 text-[10px] text-slate-500 shrink-0">
                            <span className="text-cyan-400">― XAUUSD</span>
                            <span className="text-amber-400">▮ Spike ≥1.5×</span>
                            <span className="text-rose-400">◆ News</span>
                          </div>
                        </>
                      )}
                    </div>
                  </>
                );
              })()
            )}
          </div>
        )}
      </div>

      {/* History Table */}
      <div className="overflow-x-auto max-h-[380px]">
        <table className="w-full text-left border-collapse select-none">
          <thead className="bg-[#0e121d] text-gray-300 text-[11px] uppercase tracking-wider border-b-2 border-[#253045] sticky top-0 z-10">
            <tr>
              <th className="py-2.5 px-4">ID / TANGGAL</th>
              <th className="py-2.5 px-3">ARAH</th>
              <th className="py-2.5 px-3">ENTRY</th>
              <th className="py-2.5 px-3">CLOSE / SL</th>
              <th className="py-2.5 px-3">LOT</th>
              <th className="py-2.5 px-3">HASIL</th>
              <th className="py-2.5 px-3 text-right">PnL (RUPIAH)</th>
              <th className="py-2.5 px-3">VOLATILITY CORR</th>
              <th className="py-2.5 px-3">CATATAN</th>
              <th className="py-2.5 px-3.5 text-center">AKSI</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1a2232] text-xs">
            {filteredTrades.length === 0 ? (
              <tr className="bg-[#07090f]">
                <td colSpan={10} className="py-8 px-4 text-center text-gray-400">
                  Belum ada histori trade tertutup. Jalankan &quot;START ROBOT ENGINE&quot; — Divisi 6 otomatis mencatat setiap posisi Exness yang tertutup ke Firestore &amp; tabel ini.
                </td>
              </tr>
            ) : (
              filteredTrades.map((t) => {
                const isWin = t.status === 'WIN';
                const isLoss = t.status === 'LOSS';
                const isActive = t.status === 'ACTIVE' || t.status === 'OPEN';
                const isPending = t.status === 'PENDING' || t.status === 'PENDING ORDER';
                const newsCorr = newsCorrelationSummary.byTradeId.get(t.id);

                return (
                  <tr
                    key={t.id}
                    className="odd:bg-[#07090f] even:bg-[#0d111b]/95 hover:bg-[#161e30] transition-colors"
                  >
                    <td className="py-2.5 px-4 text-gray-200 font-semibold">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-1.5">
                          <span>{t.id}</span>
                          {newsCorr && (
                            <span
                              title={`Korelasi Berita ${newsCorr.event.currency} (${newsCorr.event.impact}): ${newsCorr.event.title} · ${
                                newsCorr.deltaMinutes >= 0
                                  ? `T+${newsCorr.deltaMinutes}m setelah rilis`
                                  : `H-${Math.abs(newsCorr.deltaMinutes)}m jelang rilis`
                              } · Gerak XAUUSD Δ$${newsCorr.priceMoveUsd.toFixed(2)}${
                                newsCorr.isSpike ? ' (SPIKE VOLATILITAS)' : ''
                              }`}
                              className={`inline-flex items-center gap-0.5 text-[10px] font-mono font-bold tabular-nums cursor-help ${
                                newsCorr.isSpike || newsCorr.strength === 'HIGH'
                                  ? 'text-rose-400'
                                  : 'text-amber-300'
                              }`}
                            >
                              <Zap className="w-2.5 h-2.5 shrink-0" />
                              <span>{newsCorr.event.currency}</span>
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-gray-400 font-normal tabular-nums">{t.date}</span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold w-fit ${
                          t.direction === 'BUY'
                            ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-800'
                            : 'bg-rose-950/60 text-rose-400 border border-rose-800'
                        }`}
                      >
                        {t.direction === 'BUY' ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : (
                          <ArrowDownRight className="w-3 h-3" />
                        )}
                        {t.direction}
                      </span>
                    </td>

                    <td className="py-2.5 px-3 text-gray-200 tabular-nums">${t.entry.toFixed(2)}</td>

                    <td className="py-2.5 px-3 text-gray-300 tabular-nums">
                      {t.closePrice && t.closePrice > 0 ? (
                        <span>${t.closePrice.toFixed(2)}</span>
                      ) : (
                        <span className="text-rose-400">${t.sl.toFixed(2)}</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-amber-300 tabular-nums">{t.lotSize.toFixed(2)}</td>

                    <td className="py-2.5 px-3">
                      {isPending ? (
                        <span className="px-1.5 py-0.5 rounded-[2px] bg-cyan-950/70 text-cyan-300 border border-cyan-700 text-[10px] font-extrabold inline-flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" />
                          PENDING
                        </span>
                      ) : isActive ? (
                        <span className="px-1.5 py-0.5 rounded-[2px] bg-emerald-950/60 text-emerald-300 border border-emerald-700 text-[10px] font-extrabold inline-flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5 animate-spin" />
                          ACTIVE
                        </span>
                      ) : (
                        <span
                          className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold ${
                            isWin
                              ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-700'
                              : isLoss
                              ? 'bg-rose-950/60 text-rose-400 border border-rose-700'
                              : 'bg-gray-800 text-gray-300 border border-gray-600'
                          }`}
                        >
                          {t.status}
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                      <span
                        className={
                          isWin || t.pnlIdr > 0
                            ? 'text-emerald-400'
                            : isLoss || t.pnlIdr < 0
                            ? 'text-rose-400'
                            : 'text-gray-300'
                        }
                      >
                        {formatSignedRupiah(t.pnlIdr || 0)}
                      </span>
                    </td>

                    {/* Dedicated Volatility Correlation Column (Micro-Sparkline + News Alignment Readout) */}
                    <td className="py-2.5 px-3">
                      {(() => {
                        const moveUsd = computeTradePriceMoveUsd(t, livePrice);
                        const baselineMed = Math.max(1.5, newsCorrelationSummary.medianMoveUsd);
                        const ratio = Number((moveUsd / baselineMed).toFixed(1));
                        const isLocalSpike = moveUsd >= newsCorrelationSummary.spikeThresholdUsd;
                        const tradeMs = parseTradeTimestampMs(t);

                        // Extract up to 7 real surrounding H1/M15 volatility bars if trade falls inside live window
                        let localBars: number[] = [];
                        let newsBarPos: number | null = null;
                        if (
                          tradeMs !== null &&
                          sparklineModel.sourceMode === 'LIVE_CANDLES' &&
                          sparklineModel.series.length >= 5 &&
                          tradeMs >= sparklineModel.minTimeMs - 4 * 3600 * 1000 &&
                          tradeMs <= sparklineModel.maxTimeMs + 4 * 3600 * 1000
                        ) {
                          let closestIdx = 0;
                          let bestDiff = Infinity;
                          for (let i = 0; i < sparklineModel.series.length; i++) {
                            const d = Math.abs(sparklineModel.series[i].timeMs - tradeMs);
                            if (d < bestDiff) {
                              bestDiff = d;
                              closestIdx = i;
                            }
                          }
                          const start = Math.max(0, Math.min(sparklineModel.series.length - 7, closestIdx - 3));
                          const slice = sparklineModel.series.slice(start, start + 7);
                          localBars = slice.map((b) => b.rangeUsd);
                          if (newsCorr) {
                            let nIdx = 0;
                            let nDiff = Infinity;
                            slice.forEach((b, idx) => {
                              const d = Math.abs(b.timeMs - newsCorr.event.timestampMs);
                              if (d < nDiff) {
                                nDiff = d;
                                nIdx = idx;
                              }
                            });
                            newsBarPos = nIdx;
                          }
                        } else {
                          // Relative 5-bar profile: baseline context vs this trade's move
                          localBars = [
                            baselineMed * 0.75,
                            baselineMed * 0.95,
                            moveUsd,
                            baselineMed * 0.9,
                            baselineMed * 0.8,
                          ];
                          if (newsCorr) {
                            newsBarPos = newsCorr.deltaMinutes >= 0 ? 1 : 3;
                          }
                        }

                        const maxLocal = Math.max(...localBars, baselineMed * 1.4, 4.0);
                        const tooltipText = newsCorr
                          ? `Korelasi Berita [${newsCorr.event.currency} ${newsCorr.event.impact}]: ${newsCorr.event.title} · ${
                              newsCorr.deltaMinutes >= 0
                                ? `T+${newsCorr.deltaMinutes}m setelah rilis`
                                : `H-${Math.abs(newsCorr.deltaMinutes)}m sebelum rilis`
                            } · Gerak XAUUSD Δ$${moveUsd.toFixed(2)} (${ratio.toFixed(1)}× median)${
                              newsCorr.event.forecast ? ` · Fcst ${newsCorr.event.forecast}` : ''
                            }${newsCorr.event.previous ? ` / Prev ${newsCorr.event.previous}` : ''}`
                          : `Volatilitas XAUUSD Δ$${moveUsd.toFixed(2)} (${ratio.toFixed(1)}× median Δ$${baselineMed.toFixed(2)}) · Tidak ada rilis berita besar CNY/GBP/USD dalam ±2 jam.`;

                        return (
                          <div
                            title={tooltipText}
                            className="flex items-center gap-2 min-w-[148px] cursor-help"
                          >
                            {/* Inline Micro-Sparkline SVG (52 x 18) */}
                            <svg
                              width="52"
                              height="18"
                              viewBox="0 0 52 18"
                              className="shrink-0 block"
                              aria-hidden="true"
                            >
                              <line x1="0" y1="17" x2="52" y2="17" stroke="#1e293b" strokeWidth="1" />
                              {localBars.map((val, idx) => {
                                const count = localBars.length;
                                const slot = 52 / count;
                                const bw = Math.max(3, slot - 2);
                                const h = Math.max(2, (val / maxLocal) * 15);
                                const x = idx * slot + (slot - bw) / 2;
                                const y = 17 - h;
                                const isCenter =
                                  (count === 5 && idx === 2) ||
                                  val >= newsCorrelationSummary.spikeThresholdUsd;
                                const barFill =
                                  newsCorr && isCenter
                                    ? '#f43f5e'
                                    : isLocalSpike && isCenter
                                      ? '#f59e0b'
                                      : isCenter
                                        ? '#38bdf8'
                                        : '#334155';
                                return (
                                  <rect
                                    key={idx}
                                    x={x}
                                    y={y}
                                    width={bw}
                                    height={h}
                                    rx={0.8}
                                    fill={barFill}
                                  />
                                );
                              })}
                              {newsBarPos !== null && (() => {
                                const slot = 52 / localBars.length;
                                const nx = newsBarPos * slot + slot / 2;
                                return (
                                  <line
                                    x1={nx}
                                    y1="0"
                                    x2={nx}
                                    y2="17"
                                    stroke={newsCorr?.event.impact === 'High' ? '#fb7185' : '#fbbf24'}
                                    strokeWidth="1"
                                    strokeDasharray="1.5 1.5"
                                  />
                                );
                              })()}
                            </svg>

                            <div className="flex flex-col leading-tight min-w-0 tabular-nums">
                              {newsCorr ? (
                                <>
                                  <span
                                    className={`text-[10px] font-bold truncate ${
                                      newsCorr.isSpike || newsCorr.strength === 'HIGH'
                                        ? 'text-rose-400'
                                        : 'text-amber-300'
                                    }`}
                                  >
                                    {newsCorr.event.currency} ·{' '}
                                    {newsCorr.deltaMinutes >= 0
                                      ? `T+${newsCorr.deltaMinutes}m`
                                      : `H-${Math.abs(newsCorr.deltaMinutes)}m`}
                                  </span>
                                  <span className="text-[10px] text-slate-300">
                                    Δ${moveUsd.toFixed(2)}
                                    {newsCorr.isSpike ? (
                                      <span className="text-rose-400 font-bold"> · SPIKE</span>
                                    ) : (
                                      <span className="text-slate-500"> ({ratio.toFixed(1)}×)</span>
                                    )}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span
                                    className={`text-[10px] font-semibold ${
                                      isLocalSpike ? 'text-amber-300' : 'text-slate-400'
                                    }`}
                                  >
                                    {isLocalSpike ? 'Spike · Non-News' : 'Baseline'}
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    Δ${moveUsd.toFixed(2)}{' '}
                                    <span className="text-slate-500">({ratio.toFixed(1)}×)</span>
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </td>

                    <td className="py-2.5 px-3 text-gray-300 max-w-[200px] truncate" title={t.notes}>
                      {t.notes}
                    </td>

                    <td className="py-2.5 px-3.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        {isActive && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const gain = Math.round(t.tpDistanceUsd * t.lotSize * 100 * usdIdrRate);
                                onUpdateTradeStatus(t.id, 'WIN', gain);
                              }}
                              title="Tandai WIN"
                              className="p-1.5 text-emerald-400 hover:bg-emerald-950/50 rounded-[2px] cursor-pointer"
                            >
                              <CheckCircle className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const loss = -Math.round(t.slDistanceUsd * t.lotSize * 100 * usdIdrRate);
                                onUpdateTradeStatus(t.id, 'LOSS', loss);
                              }}
                              title="Tandai LOSS"
                              className="p-1.5 text-rose-400 hover:bg-rose-950/50 rounded-[2px] cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteTrade(t.id)}
                          title="Hapus Rekor"
                          className="p-1.5 text-gray-400 hover:text-rose-300 hover:bg-rose-950/40 rounded-[2px] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
