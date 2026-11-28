import React, { useMemo, useState } from 'react';
import { Newspaper, RefreshCw, Terminal, Trash2 } from 'lucide-react';
import { Meja6NewsIntelSnapshot, TerminalLog } from '../../types/terminal';

type NewsTapeMode = 'SPLIT' | 'NEWS' | 'LOGS';

interface WallStreetNewsTapePanelProps {
  newsIntel: Meja6NewsIntelSnapshot | null;
  isRefreshingNews: boolean;
  onRefreshNews: () => void;
  logs: TerminalLog[];
  onClearLogs: () => void;
  className?: string;
}

function formatCountdown(minutesUntilRelease: number, status: string): string {
  if (status === 'RELEASED' || minutesUntilRelease < -1) return 'RILIS';
  if (minutesUntilRelease <= 1 && minutesUntilRelease >= -1) return 'LIVE';
  if (minutesUntilRelease < 60) return `T-${Math.round(minutesUntilRelease)}m`;
  const hrs = Math.floor(minutesUntilRelease / 60);
  const mins = Math.round(minutesUntilRelease % 60);
  return `T-${hrs}j${mins > 0 ? `${mins}m` : ''}`;
}

const WallStreetNewsTapePanelInner: React.FC<WallStreetNewsTapePanelProps> = ({
  newsIntel,
  isRefreshingNews,
  onRefreshNews,
  logs,
  onClearLogs,
  className = '',
}) => {
  const [mode, setMode] = useState<NewsTapeMode>('SPLIT');

  const sortedEvents = useMemo(() => {
    const raw = newsIntel?.events ?? [];
    if (raw.length === 0) return [];
    const upcoming = raw.filter((e) => e.status !== 'RELEASED');
    const released = raw.filter((e) => e.status === 'RELEASED');
    return [...upcoming, ...released].slice(0, 8);
  }, [newsIntel]);

  const recentLogs = useMemo(() => logs.slice(0, 30), [logs]);
  const ai = newsIntel?.aiAnalysis;

  return (
    <section
      aria-label="Feed Berita Forex Factory dan Log Eksekusi Langsung"
      className={`flex flex-col bg-[#11161f] border border-[#394659] rounded-[3px] overflow-hidden min-h-0 ${className}`}
    >
      {/* Bezel Header */}
      <div className="shrink-0 bg-[#18202c] border-b border-[#2e3a4a] px-3 py-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <div
            role="group"
            aria-label="Mode Tampilan Berita dan Log"
            className="flex items-center bg-[#11161f] border border-[#334155] rounded-[2px] p-0.5"
          >
            <button
              type="button"
              onClick={() => setMode('SPLIT')}
              className={`px-2 py-0.5 text-[11px] font-semibold rounded-[1px] cursor-pointer transition-colors whitespace-nowrap ${
                mode === 'SPLIT'
                  ? 'bg-[#252e3c] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              News + Tape
            </button>
            <button
              type="button"
              onClick={() => setMode('NEWS')}
              className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-[1px] cursor-pointer transition-colors whitespace-nowrap ${
                mode === 'NEWS'
                  ? 'bg-[#252e3c] text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Newspaper className="w-3 h-3" />
              <span>Forex Factory</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('LOGS')}
              className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-[1px] cursor-pointer transition-colors whitespace-nowrap ${
                mode === 'LOGS'
                  ? 'bg-[#252e3c] text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3 h-3" />
              <span>Log ({logs.length})</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefreshNews}
            disabled={isRefreshingNews}
            title="Segarkan Berita Forex Factory & Analisis AI"
            className="flex items-center gap-1 px-2 py-0.5 bg-[#11161f] hover:bg-[#252e3c] disabled:opacity-50 border border-[#394659] rounded-[2px] text-[11px] font-medium text-slate-300 hover:text-amber-300 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${isRefreshingNews ? 'animate-spin text-amber-300' : ''}`} />
            <span className="hidden sm:inline">FF Sync</span>
          </button>

          {logs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              title="Bersihkan Log Eksekusi"
              aria-label="Bersihkan Log Eksekusi"
              className="p-1 bg-[#11161f] hover:bg-[#252e3c] border border-[#394659] rounded-[2px] text-slate-400 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Body: Split or Single View */}
      <div
        className={`flex-1 min-h-0 grid ${
          mode === 'SPLIT' ? 'grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-[#2e3a4a]' : 'grid-cols-1'
        } overflow-hidden`}
      >
        {/* Forex Factory News Column */}
        {(mode === 'SPLIT' || mode === 'NEWS') && (
          <div className="flex flex-col min-h-0 overflow-y-auto ai-drawer-scroll p-2.5 space-y-2">
            {/* AI Macro Impact Summary Line */}
            {ai ? (
              <div className="border-b border-[#253041] pb-1.5 text-[11px] space-y-0.5">
                <div className="flex items-center justify-between gap-2 font-mono">
                  <span
                    className={`font-bold ${
                      ai.xauBias === 'BULLISH'
                        ? 'text-emerald-300'
                        : ai.xauBias === 'BEARISH'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                    }`}
                  >
                    AI MACRO: {ai.xauBias} ({ai.confidence}%)
                  </span>
                  <span className="text-slate-400">Vol {ai.volatilityLevel}</span>
                </div>
                <div className="text-slate-300 line-clamp-2 leading-snug">
                  {ai.ocoAdvice?.advisoryHeadline || ai.macroSummaryId}
                </div>
              </div>
            ) : (
              <div className="border-b border-[#253041] pb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                <span>Kalender Forex Factory (USD/GBP/CNY)</span>
                <span className="font-mono text-[10px]">
                  {isRefreshingNews ? 'Memuat...' : newsIntel?.feedSource || 'Siaga'}
                </span>
              </div>
            )}

            {sortedEvents.length === 0 ? (
              <div className="text-xs text-slate-400 py-2">
                {isRefreshingNews
                  ? 'Mengambil jadwal rilis Forex Factory terbaru...'
                  : newsIntel?.statusMessage ||
                    'Belum ada rilis High/Medium USD, GBP, CNY aktif. Klik FF Sync untuk memuat.'}
              </div>
            ) : (
              <div className="divide-y divide-[#1f2937] font-mono text-[11px] tabular-nums">
                {sortedEvents.map((ev) => {
                  const isHigh = ev.impact === 'High';
                  const isImminent = ev.status === 'IMMINENT';
                  return (
                    <div key={ev.id} className="py-1.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`font-bold shrink-0 ${
                              isHigh ? 'text-rose-400' : 'text-amber-300'
                            }`}
                          >
                            {ev.currency}
                          </span>
                          <span className="text-slate-100 font-sans font-medium text-xs truncate">
                            {ev.title}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 font-bold ${
                            isImminent
                              ? 'text-rose-300'
                              : ev.status === 'RELEASED'
                                ? 'text-slate-500'
                                : 'text-sky-300'
                          }`}
                        >
                          {formatCountdown(ev.minutesUntilRelease, ev.status)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>
                          {ev.witaTimeLabel} WITA · {isHigh ? 'High' : 'Med'}
                        </span>
                        <span>
                          F:{ev.forecast || '-'} · P:{ev.previous || '-'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Live Execution Tape (Terminal Logs) Column */}
        {(mode === 'SPLIT' || mode === 'LOGS') && (
          <div className="flex flex-col min-h-0 overflow-y-auto ai-drawer-scroll p-2.5 bg-[#0d121a]">
            <div className="text-[11px] font-semibold text-slate-400 border-b border-[#253041] pb-1 mb-1.5 flex items-center justify-between">
              <span>Pita Eksekusi Live</span>
              <span className="font-mono text-[10px] text-slate-500">{logs.length} baris</span>
            </div>

            {recentLogs.length === 0 ? (
              <div className="text-xs text-slate-500 py-2 font-mono">
                Menunggu aktivitas mesin eksekusi...
              </div>
            ) : (
              <div className="space-y-1 font-mono text-[11px] leading-snug tabular-nums">
                {recentLogs.map((log) => {
                  const tone =
                    log.type === 'error'
                      ? 'text-rose-300'
                      : log.type === 'warning'
                        ? 'text-amber-300'
                        : log.type === 'success'
                          ? 'text-emerald-300'
                          : log.type === 'cyber'
                            ? 'text-sky-300'
                            : 'text-slate-300';
                  return (
                    <div
                      key={log.id}
                      className="flex items-start gap-1.5 border-b border-[#18202c] pb-1 last:border-0"
                    >
                      <span className="text-slate-500 shrink-0">{log.timestamp}</span>
                      <span className={`font-bold shrink-0 ${tone}`}>{log.division}</span>
                      <span className="text-slate-200 break-words min-w-0">{log.message}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export const WallStreetNewsTapePanel = React.memo(WallStreetNewsTapePanelInner);
