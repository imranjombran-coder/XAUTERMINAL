import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Cctv, Search, Trash2, X } from 'lucide-react';
import { DualSessionTargetSnapshot, IctDmsRingSquadSnapshot, TerminalLog } from '../types/terminal';

export type CctvChannel = 'OCO' | 'ICT';
type CctvFilterMode = 'ALL' | 'EXECUTION' | 'ALERTS';

export function isIctTeamLog(log: Pick<TerminalLog, 'division' | 'message'>): boolean {
  const div = String(log.division || '').toUpperCase();
  if (div.includes('RING') || div.includes('ICT')) return true;
  return false;
}

interface FloatingCctvOverlayProps {
  channel: CctvChannel | null;
  onChangeChannel: (channel: CctvChannel) => void;
  onClose: () => void;
  ocoLogs: TerminalLog[];
  ictLogs: TerminalLog[];
  onClearChannel: (channel: CctvChannel) => void;
  ringSquad?: IctDmsRingSquadSnapshot | null;
  sessionTargets?: DualSessionTargetSnapshot | null;
  lastAutoCleanupAt?: string | null;
}

const FloatingCctvOverlayInner: React.FC<FloatingCctvOverlayProps> = ({
  channel,
  onChangeChannel,
  onClose,
  ocoLogs,
  ictLogs,
  onClearChannel,
  ringSquad = null,
  sessionTargets = null,
  lastAutoCleanupAt = null,
}) => {
  const [renderedChannel, setRenderedChannel] = useState<CctvChannel | null>(channel);
  const [isVisible, setIsVisible] = useState<boolean>(Boolean(channel));
  const [filterMode, setFilterMode] = useState<CctvFilterMode>('ALL');
  const [query, setQuery] = useState<string>('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (channel) {
      setRenderedChannel(channel);
      const raf = requestAnimationFrame(() => setIsVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    setIsVisible(false);
    const timer = window.setTimeout(() => {
      setRenderedChannel(null);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [channel]);

  useEffect(() => {
    if (!channel) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [channel, onClose]);

  const activeLogs = renderedChannel === 'ICT' ? ictLogs : ocoLogs;

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeLogs.filter((log) => {
      if (filterMode === 'EXECUTION') {
        const msgUpper = `${log.division} ${log.message}`.toUpperCase();
        const isExec =
          log.type === 'success' ||
          msgUpper.includes('EKSEKUSI') ||
          msgUpper.includes('ORDER') ||
          msgUpper.includes('BE') ||
          msgUpper.includes('TRAIL') ||
          msgUpper.includes('CLOSE') ||
          msgUpper.includes('FILL');
        if (!isExec) return false;
      } else if (filterMode === 'ALERTS') {
        const msgUpper = `${log.division} ${log.message}`.toUpperCase();
        const isAlert =
          log.type === 'warning' ||
          log.type === 'error' ||
          msgUpper.includes('VETO') ||
          msgUpper.includes('BLOKIR') ||
          msgUpper.includes('WASPADA');
        if (!isAlert) return false;
      }
      if (!q) return true;
      return (
        log.division.toLowerCase().includes(q) ||
        log.message.toLowerCase().includes(q) ||
        log.timestamp.toLowerCase().includes(q)
      );
    });
  }, [activeLogs, filterMode, query]);

  if (!renderedChannel) return null;

  const isIct = renderedChannel === 'ICT';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isIct ? 'CCTV Aktivitas Tim ICT' : 'CCTV Aktivitas Tim OCO'}
      onClick={onClose}
      className={`fixed inset-0 z-50 flex items-start justify-center pt-14 px-3 pb-6 bg-slate-950/45 backdrop-blur-[2px] transition-opacity duration-150 motion-reduce:transition-none ${
        isVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
        className={`w-[min(94vw,780px)] max-h-[78vh] flex flex-col bg-[#0f172a]/85 backdrop-blur-md border border-[#394659]/90 rounded-[4px] shadow-2xl overflow-hidden transition-[opacity,transform] duration-150 motion-reduce:transition-none ${
          isVisible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 -translate-y-2 scale-[0.98]'
        }`}
      >
        {/* Top Control Bar: Channel Switcher + Lightweight Metadata + Close (X) */}
        <div className="shrink-0 px-4 py-2.5 border-b border-[#2e3a4a]/90 bg-[#141d2b]/85 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100 whitespace-nowrap shrink-0">
              <Cctv className={`w-4 h-4 shrink-0 ${isIct ? 'text-emerald-300' : 'text-sky-300'}`} />
              <span>{isIct ? 'CCTV Tim ICT' : 'CCTV Tim OCO'}</span>
            </div>

            <div
              role="tablist"
              aria-label="Pilih Kanal CCTV"
              className="flex items-center bg-[#0b111b]/90 border border-[#334155]/90 rounded-[3px] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!isIct}
                onClick={() => onChangeChannel('OCO')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-[2px] whitespace-nowrap cursor-pointer transition-colors ${
                  !isIct
                    ? 'bg-[#1e293b] text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Tim OCO ({ocoLogs.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isIct}
                onClick={() => onChangeChannel('ICT')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-[2px] whitespace-nowrap cursor-pointer transition-colors ${
                  isIct
                    ? 'bg-[#1e293b] text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Tim ICT ({ictLogs.length})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-slate-400 whitespace-nowrap">
              {filteredLogs.length} / {activeLogs.length} log
            </span>

            {activeLogs.length > 0 && (
              <button
                type="button"
                onClick={() => onClearChannel(renderedChannel)}
                title={`Bersihkan log ${isIct ? 'Tim ICT' : 'Tim OCO'}`}
                className="h-7 px-2 flex items-center gap-1 bg-[#111827]/90 hover:bg-[#1f2937] border border-[#334155] rounded-[3px] text-[11px] font-medium text-slate-300 hover:text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">Bersihkan</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup CCTV dan kembali"
              title="Tutup (Esc)"
              className="h-7 w-7 flex items-center justify-center bg-[#1e293b]/90 hover:bg-rose-600/90 border border-[#475569] hover:border-rose-400 rounded-[3px] text-slate-200 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-Toolbar: Quick Filter & Search */}
        <div className="shrink-0 px-4 py-2 border-b border-[#253041]/80 bg-[#0d1522]/75 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'ALL', label: 'Semua' },
                { id: 'EXECUTION', label: 'Eksekusi & BE' },
                { id: 'ALERTS', label: 'VETO & Peringatan' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-[2px] whitespace-nowrap cursor-pointer transition-colors ${
                  filterMode === opt.id
                    ? isIct
                      ? 'bg-emerald-950/80 text-emerald-200 border border-emerald-500/60'
                      : 'bg-sky-950/80 text-sky-200 border border-sky-500/60'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[160px] max-w-[260px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Cari log ${isIct ? 'Tim ICT' : 'Tim OCO'}...`}
              className="w-full h-7 pl-8 pr-2.5 bg-[#0b111b]/90 border border-[#334155]/90 focus:border-sky-400 rounded-[3px] text-[11px] text-slate-100 placeholder:text-slate-500 outline-none"
            />
          </div>
        </div>

        {/* Independent Session Lock & Stay Awake Status Banner per Team */}
        {(() => {
          const teamGuard = isIct ? sessionTargets?.ict : sessionTargets?.oco;
          if (!teamGuard?.locked) return null;
          const sessLabel = teamGuard.sessionName === 'NewYork' ? 'New York' : teamGuard.sessionName;
          const isProfit = teamGuard.lockReason === 'PROFIT_TARGET';
          const pnlAbs = Math.abs(teamGuard.sessionPnL).toLocaleString('id-ID');
          const pnlText =
            teamGuard.sessionPnL > 0
              ? `+Rp ${pnlAbs}`
              : teamGuard.sessionPnL < 0
                ? `-Rp ${pnlAbs}`
                : 'Rp 0';
          return (
            <div
              className={`shrink-0 px-4 py-2 border-b text-[11px] font-mono tabular-nums ${
                isProfit
                  ? 'bg-emerald-950/65 border-emerald-500/40 text-emerald-100'
                  : 'bg-rose-950/65 border-rose-500/40 text-rose-100'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">
                  🎯 TARGET SESI {sessLabel.toUpperCase()} TERCAPAI / LIMIT LOSS. EKSEKUSI DIBLOKIR.
                </span>
                <span className="text-amber-200 font-semibold">
                  {teamGuard.stayAwakeStatusLabel} · PnL {pnlText} · Meja 7 Catat:{' '}
                  {teamGuard.shadowObservations.length}
                </span>
              </div>
              {teamGuard.lastStayAwakeLogLine && (
                <div className="mt-1 text-[10.5px] text-slate-200/90 truncate">
                  {teamGuard.lastStayAwakeLogLine}
                </div>
              )}
            </div>
          );
        })()}

        {/* Synchronized Intraday M15 Telemetry & 90s QnA Live Strip for Tim ICT */}
        {isIct && ringSquad && (
          <div className="shrink-0 px-4 py-2 border-b border-[#253041]/90 bg-[#0b1322]/90 font-mono text-[11px] space-y-1.5 tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="flex flex-wrap items-center gap-1.5 text-slate-200">
                <span className="font-bold text-emerald-300">INTRADAY M15</span>
                <span className="text-slate-600">·</span>
                <span
                  className={
                    ringSquad.bias === 'BUY'
                      ? 'font-bold text-emerald-300'
                      : ringSquad.bias === 'SELL'
                        ? 'font-bold text-rose-300'
                        : 'text-slate-300'
                  }
                >
                  {ringSquad.bias} ({ringSquad.marketStructureSynergy?.synergyMode ?? 'STANDBY'})
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-sky-300">
                  SL ${ringSquad.slPriceDistance.toFixed(2)} / TP ${ringSquad.tpPriceDistance.toFixed(2)} (RR 1:2)
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-amber-300">
                  Lot {ringSquad.lotSize.toFixed(2)} · Anchor {ringSquad.dynamicRiskPlan?.anchorType ?? 'NONE'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-[10.5px]">
                <span className="text-slate-400">
                  MS {ringSquad.marketStructureSynergy?.activePattern ?? 'Netral'}
                </span>
                <span className="text-slate-600">·</span>
                <span
                  className={
                    ringSquad.aiGate?.aiGuardTier === 'VETO_KERAS'
                      ? 'text-rose-300 font-bold'
                      : ringSquad.aiGate?.aiGuardTier === 'WASPADA'
                        ? 'text-amber-300 font-bold'
                        : 'text-emerald-300 font-bold'
                  }
                >
                  Guard {ringSquad.aiGate?.aiGuardTier ?? 'AMAN'}
                </span>
                {ringSquad.aiAuditorApproval && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span
                      className={
                        ringSquad.aiAuditorApproval.status === 'APPROVED'
                          ? 'text-emerald-300 font-bold'
                          : ringSquad.aiAuditorApproval.status === 'SELECTIVE_APPROVED'
                            ? 'text-amber-300 font-bold'
                            : 'text-rose-300 font-bold'
                      }
                    >
                      Auditor {ringSquad.aiAuditorApproval.status}
                    </span>
                  </>
                )}
                {ringSquad.macroMicroContext && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-cyan-300">
                      {ringSquad.macroMicroContext.alignmentMode === 'MICRO_ACTIVE_LOW_MACRO'
                        ? 'Mikro Aktif'
                        : ringSquad.macroMicroContext.alignmentMode === 'COUNTER_SELECTIVE'
                          ? 'Selektif'
                          : ringSquad.macroMicroContext.alignmentMode === 'ALIGNED'
                            ? 'Selaras'
                            : 'Netral'}
                    </span>
                  </>
                )}
                {ringSquad.momentumExhaustion?.status === 'MOMENTUM_EXHAUSTED' && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-amber-300 font-bold">
                      MOMENTUM_EXHAUSTED ({ringSquad.momentumExhaustion.exhaustedDirection})
                    </span>
                  </>
                )}
              </div>
            </div>

            {ringSquad.qnaSession?.active && (
              <div className="pt-1 border-t border-[#1e2d42] space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="text-cyan-300 font-bold">
                    QnA 90s A1 ↔ M7 ({ringSquad.qnaSession.speaker === 'AGENT_1' ? 'Agent 1' : 'AI Indikator'})
                  </span>
                  <span className="text-amber-300">Sisa {ringSquad.qnaSession.remainingSec}s</span>
                </div>
                <div className="h-1 w-full bg-[#070d17] rounded-[1px] overflow-hidden">
                  <div
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(
                          0,
                          ((ringSquad.qnaSession.durationSec - ringSquad.qnaSession.remainingSec) /
                            Math.max(1, ringSquad.qnaSession.durationSec)) *
                            100
                        )
                      )}%`,
                    }}
                    className="h-full bg-cyan-400 transition-[width] duration-500 ease-out"
                  />
                </div>
                <div className="text-[10.5px] text-slate-200 truncate">
                  &ldquo;{ringSquad.qnaSession.activeLine}&rdquo;
                </div>
              </div>
            )}
          </div>
        )}

        {/* Lightweight Monospace Tabular Log Feed */}
        <div
          ref={listRef}
          className="flex-1 min-h-[220px] overflow-y-auto ai-drawer-scroll px-4 py-2.5 font-mono text-[11.5px] leading-relaxed tabular-nums"
        >
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center space-y-1.5 font-sans">
              <div className="text-sm font-medium text-slate-300">
                {activeLogs.length === 0
                  ? isIct
                    ? 'Belum ada log aktivitas Tim ICT'
                    : 'Belum ada log aktivitas Tim OCO'
                  : 'Tidak ada log yang cocok dengan filter'}
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {activeLogs.length === 0
                  ? isIct
                    ? 'Sinergi ADX/DMS M15 + 6-TF + Market Structure, QnA 90s Agent 1, SL dinamis RR 1:2, BE Entry±$0.25, Early Cut, dan keputusan AI Indikator akan tampil di sini.'
                    : 'Aktivitas Meja 1–6 OCO, evaluasi AI Indikator, analisa ATR Meja 5, dan status FLIP akan terekam otomatis di sini.'
                  : 'Ubah kata kunci pencarian atau pilih filter Semua untuk melihat seluruh aktivitas.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#1e293b]/80">
              {filteredLogs.map((log) => {
                const tone =
                  log.type === 'error'
                    ? 'text-rose-300'
                    : log.type === 'warning'
                      ? 'text-amber-300'
                      : log.type === 'success'
                        ? 'text-emerald-300'
                        : log.type === 'cyber'
                          ? isIct
                            ? 'text-emerald-300'
                            : 'text-sky-300'
                          : 'text-slate-300';

                return (
                  <div
                    key={log.id}
                    className="py-1.5 flex items-start gap-2.5 hover:bg-slate-800/35 px-1.5 -mx-1.5 rounded-[2px] transition-colors"
                  >
                    <span className="text-slate-500 shrink-0 select-none">{log.timestamp}</span>
                    <span className="text-slate-600 shrink-0 select-none" aria-hidden="true">·</span>
                    <span className={`font-semibold shrink-0 ${tone}`}>{log.division}</span>
                    <span className="text-slate-200 break-words min-w-0 flex-1">{log.message}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Quiet Footer Hint */}
        <div className="shrink-0 px-4 py-1.5 border-t border-[#253041]/80 bg-[#0b111b]/80 flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="truncate">
            {isIct
              ? 'Kanal khusus ICT-DMS Ring Squad · Intraday M15 · SL Dinamis RR 1:2 · BE Entry±$0.25 · Spread $0.22'
              : `Auto-Clean CCTV Meja 1–6: tiap 2 jam / 500 entri${lastAutoCleanupAt ? ` · Bersih terakhir ${lastAutoCleanupAt}` : ''}`}
          </span>
          <span className="hidden sm:inline font-mono text-[10px] text-slate-500 shrink-0">
            Klik X atau tekan Esc untuk kembali
          </span>
        </div>
      </div>
    </div>
  );
};

export const FloatingCctvOverlay = React.memo(FloatingCctvOverlayInner);
