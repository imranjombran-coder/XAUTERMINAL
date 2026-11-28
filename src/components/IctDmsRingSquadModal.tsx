import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  IctDmsRingSquadSnapshot,
  Meja5AdaptiveAtrGuardSnapshot,
  RingSquadAgentId,
  RingSquadAgentStatus,
} from '../types/terminal';
import { formatRupiahPlain } from '../utils/storage';

interface IctDmsRingSquadModalProps {
  ringSquad: IctDmsRingSquadSnapshot | null;
  meja5AtrGuard?: Meja5AdaptiveAtrGuardSnapshot | null;
  focusedAgentId: RingSquadAgentId;
  onSelectAgent: (id: RingSquadAgentId) => void;
  onToggleEnabled: (nextEnabled: boolean) => Promise<void>;
  onForceEvaluate: () => Promise<void>;
  isToggling: boolean;
  isEvaluating: boolean;
  onClose: () => void;
}

function getStatusClasses(status: RingSquadAgentStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'bg-emerald-950 text-emerald-300 border-emerald-500/70';
    case 'SIGNAL_READY':
      return 'bg-amber-950 text-amber-300 border-amber-500/70';
    case 'REJECTED':
      return 'bg-rose-950 text-rose-300 border-rose-500/70';
    case 'IN_TRADE':
      return 'bg-cyan-950 text-cyan-200 border-cyan-500/70';
    case 'REVIEWING':
      return 'bg-indigo-950 text-indigo-200 border-indigo-500/70';
    default:
      return 'bg-slate-900 text-slate-300 border-slate-600';
  }
}

export const IctDmsRingSquadModal: React.FC<IctDmsRingSquadModalProps> = ({
  ringSquad,
  meja5AtrGuard = null,
  focusedAgentId,
  onSelectAgent,
  onToggleEnabled,
  onForceEvaluate,
  isToggling,
  isEvaluating,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'SQUAD' | 'AUDIT' | 'LOGS'>('SQUAD');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const bias = ringSquad?.bias ?? 'NEUTRAL';
  const biasColor =
    bias === 'BUY'
      ? 'text-emerald-300'
      : bias === 'SELL'
        ? 'text-rose-300'
        : 'text-slate-300';

  const aiGate = ringSquad?.aiGate;
  const gateBorder =
    aiGate?.verdict === 'APPROVED'
      ? 'border-emerald-500/50 bg-[#0b1b17]'
      : aiGate?.verdict === 'VETOED'
        ? 'border-rose-500/60 bg-[#1e1015]'
        : 'border-[#2e3b4e] bg-[#111827]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[88vh] flex flex-col bg-[#0d131f] border border-[#394659] rounded-[3px] shadow-2xl overflow-hidden text-slate-100"
      >
        {/* Header Bar */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 bg-[#151e2e] border-b border-[#2e3b4e]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono">
              <h2 className="text-sm font-bold tracking-tight text-slate-100">
                ICT-DMS RING SQUAD
              </h2>
              <span className="text-slate-500">·</span>
              <span className="text-xs font-semibold text-sky-300">INTRADAY M15</span>
              <span className="text-slate-500">·</span>
              <span className="text-xs font-semibold text-emerald-300">RR 1:2 MUTLAK</span>
              <span className="text-slate-500">·</span>
              <span className="text-xs text-slate-300 tabular-nums">
                SPREAD TETAP ${(ringSquad?.fixedSpreadUsd ?? 0.22).toFixed(2)}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Sinergi ADX/DMS M15 + 6-TF + Market Structure AI Indikator · SL Dinamis (Sweep→OB→FVG) · BE Entry±$0.25 @ 1.0×SL · Tiket Terisolasi &ldquo;ICT-DMS-RING&rdquo;
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 font-mono">
            <button
              type="button"
              disabled={isToggling || !ringSquad}
              onClick={() => void onToggleEnabled(!(ringSquad?.enabled ?? false))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 border rounded-[3px] text-xs font-bold cursor-pointer whitespace-nowrap transition-colors disabled:opacity-50 ${
                ringSquad?.enabled
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-300'
                  : 'bg-[#1d2738] hover:bg-[#27344a] text-slate-200 border-[#475569]'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{ringSquad?.enabled ? 'SQUAD LIVE: ON' : 'SQUAD LIVE: OFF'}</span>
            </button>

            <button
              type="button"
              disabled={isEvaluating}
              onClick={() => void onForceEvaluate()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#18202c] hover:bg-[#232f42] border border-[#394659] rounded-[3px] text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isEvaluating ? 'animate-spin text-sky-300' : 'text-slate-400'}`} />
              <span>Scan M15</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold rounded-[3px] cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-1.5 bg-[#111827] border-b border-[#253043] font-mono text-xs">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'SQUAD', label: '6 Agen ICT & Zona M15' },
                {
                  id: 'AUDIT',
                  label: `Audit Post-Trade Agent 6 (${ringSquad?.recentAudits.length ?? 0})`,
                },
                {
                  id: 'LOGS',
                  label: `Log CCTV Ring Squad (${ringSquad?.recentLogs.length ?? 0})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 border-b-2 font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? 'border-sky-400 text-sky-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {ringSquad && (
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
              <span>Konfluensi {ringSquad.confluenceScore}/{ringSquad.minRequiredScore}</span>
              <span>·</span>
              <span>Sesi {ringSquad.activeSession}</span>
              <span>·</span>
              <span>{ringSquad.stats.wins}W / {ringSquad.stats.losses}L ({ringSquad.stats.winRatePct}%)</span>
            </div>
          )}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!ringSquad ? (
            <div className="p-6 text-center bg-[#111827] border border-[#2e3b4e] rounded-[3px] font-mono text-xs text-slate-300">
              Memuat telemetri Intraday M15 ICT-DMS Ring Squad... Klik <strong>Scan M15</strong> untuk menyegarkan.
            </div>
          ) : (
            <>
              {/* Top 4-Metric Telemetry Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono tabular-nums">
                <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px]">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Sinergi Intraday M15 × 6-TF × MS
                  </div>
                  <div className={`mt-1 flex items-center gap-1.5 text-base font-extrabold ${biasColor}`}>
                    {bias === 'BUY' ? (
                      <TrendingUp className="w-4 h-4" />
                    ) : bias === 'SELL' ? (
                      <TrendingDown className="w-4 h-4" />
                    ) : (
                      <Activity className="w-4 h-4" />
                    )}
                    <span>
                      {bias === 'BUY' ? 'BUY INTRADAY' : bias === 'SELL' ? 'SELL INTRADAY' : 'STANDBY / HOLD'}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-300 truncate" title={ringSquad.biasReason}>
                    {ringSquad.marketStructureSynergy?.synergyMode === 'FULL_CONFLUENCE'
                      ? `FULL CONFLUENCE · ${ringSquad.marketStructureSynergy.activePattern}`
                      : ringSquad.marketStructureSynergy?.synergyMode === 'M15_INTRADAY_QUALIFIED'
                        ? `M15 QUALIFIED (6-TF Transisi) · ${ringSquad.marketStructureSynergy.activePattern}`
                        : ringSquad.biasReason}
                  </div>
                </div>

                <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px]">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    SL Dinamis Struktur · RR 1:2
                  </div>
                  <div className="mt-1 text-base font-extrabold text-sky-300">
                    SL ${ringSquad.slPriceDistance.toFixed(2)} · TP ${ringSquad.tpPriceDistance.toFixed(2)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-300 truncate">
                    Anchor {ringSquad.dynamicRiskPlan?.anchorType ?? 'NONE'} ({(ringSquad.dynamicRiskPlan?.slToAtrRatio ?? 0).toFixed(2)}× ATR) · BE ±$0.25 @ 1.0×SL
                  </div>
                </div>

                <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px]">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Auto-Lot Risiko USD Stabil
                  </div>
                  <div className="mt-1 text-base font-extrabold text-amber-300">
                    {ringSquad.lotSize.toFixed(2)} LOT{' '}
                    <span className="text-xs font-semibold text-slate-400">
                      (Risk ${(ringSquad.dynamicRiskPlan?.targetRiskUsd ?? ringSquad.fixedSlUsd).toFixed(0)} · Lv.{ringSquad.lotScaleLevel})
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-300">
                    Spread Tetap ${(ringSquad.fixedSpreadUsd ?? 0.22).toFixed(2)} · Next 3× {formatRupiahPlain(ringSquad.nextLotTargetIdr)}
                  </div>
                </div>

                <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px]">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Tiket Terisolasi &ldquo;ICT-DMS-RING&rdquo; (Max 1)
                  </div>
                  {ringSquad.activeTrade ? (
                    <>
                      <div className="mt-1 text-sm font-extrabold text-cyan-300">
                        {ringSquad.activeTrade.direction} {ringSquad.activeTrade.lotSize.toFixed(2)} @${ringSquad.activeTrade.entryPrice.toFixed(2)}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-300">
                        Floating:{' '}
                        <span
                          className={
                            ringSquad.activeTrade.floatingUsd >= 0
                              ? 'text-emerald-300 font-bold'
                              : 'text-rose-300 font-bold'
                          }
                        >
                          {ringSquad.activeTrade.floatingUsd >= 0 ? '+' : ''}$
                          {ringSquad.activeTrade.floatingUsd.toFixed(2)}
                        </span>{' '}
                        ·{' '}
                        {ringSquad.activeTrade.beApplied ? (
                          <span className="text-emerald-300 font-bold">
                            BE @${(ringSquad.activeTrade.beLockPrice ?? ringSquad.activeTrade.slPrice).toFixed(2)}
                          </span>
                        ) : ringSquad.activeTrade.beTriggerPrice ? (
                          <span className="text-slate-400">
                            BE 1R @${ringSquad.activeTrade.beTriggerPrice.toFixed(2)}
                          </span>
                        ) : (
                          <span>#{ringSquad.activeTrade.ticketId.slice(-6)}</span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-sm font-extrabold text-slate-200">
                        {ringSquad.enabled ? 'SIAP ENTRY INTRADAY' : 'OBSERVASI (OFF)'}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        Early Cut DI Cross (ADX&gt;22) · Isolasi dari OCO
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Agent 1 <-> AI Indicator 90-Second QnA Animated Sync Card */}
              {ringSquad.qnaSession && (() => {
                const qna = ringSquad.qnaSession;
                const elapsedPct = qna.active
                  ? Math.min(100, Math.max(0, ((qna.durationSec - qna.remainingSec) / Math.max(1, qna.durationSec)) * 100))
                  : 0;
                const a1Speaking = qna.active && qna.speaker === 'AGENT_1';
                const aiSpeaking = qna.active && qna.speaker === 'AI_INDICATOR';
                return (
                  <div
                    className={`p-3 border rounded-[3px] font-mono space-y-2 transition-colors duration-300 ${
                      qna.active
                        ? 'border-cyan-400/70 bg-[#0d1b2a]'
                        : 'border-[#2e3b4e] bg-[#111827]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-bold">
                        <span className={qna.active ? 'text-cyan-300' : 'text-slate-300'}>
                          SESI QnA 90 DETIK: AGENT 1 ↔ AI INDIKATOR (MEJA 7)
                        </span>
                        <span className="text-slate-500">·</span>
                        <span className={qna.active ? 'text-amber-300 tabular-nums' : 'text-slate-400 tabular-nums'}>
                          {qna.active
                            ? `AKTIF · SISA ${qna.remainingSec}s / ${qna.durationSec}s`
                            : qna.cooldownRemainingSec > 0
                              ? `COOLDOWN ${Math.floor(qna.cooldownRemainingSec / 60)}m ${qna.cooldownRemainingSec % 60}s`
                              : 'STANDBY (PICU SAAT BIAS/STRUKTUR/SESI BERUBAH)'}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 truncate max-w-sm">
                        Pemicu: {qna.triggerReason}
                      </span>
                    </div>

                    {qna.active && (
                      <>
                        <div className="h-1.5 w-full bg-[#09111c] rounded-[2px] overflow-hidden border border-[#1e2d42]">
                          <div
                            style={{ width: `${elapsedPct}%` }}
                            className="h-full bg-cyan-400 transition-[width] duration-500 ease-out"
                          />
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                          <div
                            className={`p-2 rounded-[2px] border transition-colors duration-200 ${
                              a1Speaking
                                ? 'bg-amber-950/50 border-amber-400/70 text-amber-100'
                                : 'bg-[#0b121e] border-[#1f2b3d] text-slate-400'
                            }`}
                          >
                            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-0.5">
                              Agent 1 (Ring Squad){a1Speaking ? ' · BERBICARA' : ''}
                            </div>
                            <div className="leading-snug">&ldquo;{qna.agent1Line}&rdquo;</div>
                          </div>
                          <div
                            className={`p-2 rounded-[2px] border transition-colors duration-200 ${
                              aiSpeaking
                                ? 'bg-cyan-950/55 border-cyan-400/70 text-cyan-100'
                                : 'bg-[#0b121e] border-[#1f2b3d] text-slate-400'
                            }`}
                          >
                            <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 mb-0.5">
                              AI Indikator (Meja 7){aiSpeaking ? ' · MENJAWAB' : ''}
                            </div>
                            <div className="leading-snug">&ldquo;{qna.aiIndicatorLine}&rdquo;</div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}

              {/* Exclusive AI Indicator VETO Gate + Market Structure Synergy + Pure Analyst A6 Strip */}
              <div className={`p-3 border rounded-[3px] font-mono space-y-2.5 ${gateBorder}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    {aiGate?.verdict === 'VETOED' ? (
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : aiGate?.verdict === 'APPROVED' ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
                    )}
                    <span
                      className={
                        aiGate?.verdict === 'VETOED'
                          ? 'text-rose-300'
                          : aiGate?.verdict === 'APPROVED'
                            ? 'text-emerald-300'
                            : 'text-slate-200'
                      }
                    >
                      HAK VETO TUNGGAL AI INDIKATOR: {aiGate?.headline || 'STANDBY'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                    <span
                      className={
                        aiGate?.aiGuardTier === 'VETO_KERAS'
                          ? 'text-rose-300 font-bold'
                          : aiGate?.aiGuardTier === 'WASPADA'
                            ? 'text-amber-300 font-bold'
                            : 'text-emerald-300 font-bold'
                      }
                    >
                      Guard {aiGate?.aiGuardTier ?? 'AMAN'}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className={aiGate?.biasAligned ? 'text-emerald-300' : 'text-rose-300'}>
                      Sinergi {aiGate?.biasAligned ? 'OK' : 'WAIT'}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className={aiGate?.atrSafe ? 'text-emerald-300' : 'text-rose-300'}>
                      ATR/SL {aiGate?.atrSafe ? 'OK' : 'VETO'}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className={aiGate?.dangerZoneClear ? 'text-emerald-300' : 'text-rose-300'}>
                      Zona {aiGate?.dangerZoneClear ? 'AMAN' : 'BAHAYA'}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span
                      className={
                        ringSquad.momentumExhaustion?.status === 'MOMENTUM_EXHAUSTED'
                          ? 'text-amber-300 font-bold'
                          : ringSquad.momentumExhaustion?.status === 'WATCH_EXTENSION'
                            ? 'text-sky-300'
                            : 'text-emerald-300'
                      }
                    >
                      {ringSquad.momentumExhaustion?.status === 'MOMENTUM_EXHAUSTED'
                        ? `MOMENTUM_EXHAUSTED (${ringSquad.momentumExhaustion.exhaustedDirection})`
                        : ringSquad.momentumExhaustion?.status === 'WATCH_EXTENSION'
                          ? `Ekstensi (${ringSquad.momentumExhaustion.weakeningCount}/2)`
                          : 'Momentum OK'}
                    </span>
                  </div>
                </div>
                <div className="text-xs text-slate-300 leading-relaxed">
                  {(aiGate?.reasons || []).join(' · ')}
                </div>

                {ringSquad.momentumExhaustion &&
                  ringSquad.momentumExhaustion.status !== 'NORMAL' && (
                    <div
                      className={`px-2.5 py-1.5 rounded-[2px] border text-[11px] tabular-nums space-y-0.5 ${
                        ringSquad.momentumExhaustion.status === 'MOMENTUM_EXHAUSTED'
                          ? 'bg-amber-950/35 border-amber-500/55 text-amber-100'
                          : 'bg-sky-950/30 border-sky-500/40 text-sky-100'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">
                          {ringSquad.momentumExhaustion.status === 'MOMENTUM_EXHAUSTED'
                            ? `MOMENTUM_EXHAUSTED · TAHAN ENTRY BARU ${ringSquad.momentumExhaustion.exhaustedDirection} (${ringSquad.momentumExhaustion.exhaustedDirection === 'BUY' ? 'SELL' : 'BUY'} VALID DIIZINKAN)`
                            : `PEMANTAUAN EKSTENSI M15 (${ringSquad.momentumExhaustion.weakeningCount}/2 KONFIRMASI)`}
                        </span>
                        <span className="text-[10px] text-slate-300">
                          {ringSquad.momentumExhaustion.extensionSummary}
                          {ringSquad.momentumExhaustion.status === 'MOMENTUM_EXHAUSTED'
                            ? ` · Auto-Release ${Math.floor(ringSquad.momentumExhaustion.activeElapsedSec / 60)}m${String(ringSquad.momentumExhaustion.activeElapsedSec % 60).padStart(2, '0')}s/15m`
                            : ''}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-300 leading-snug">
                        {ringSquad.momentumExhaustion.weakeningSignals.length > 0
                          ? `Sinyal Pelemahan: ${ringSquad.momentumExhaustion.weakeningSignals.join(' · ')} · `
                          : ''}
                        {ringSquad.momentumExhaustion.recoveryNote}
                      </div>
                    </div>
                  )}

                {(ringSquad.macroMicroContext || ringSquad.aiAuditorApproval) && (
                  <div className="px-2.5 py-1.5 rounded-[2px] border border-cyan-800/55 bg-[#081220] text-[11px] tabular-nums space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-cyan-300">
                        AI AUDITOR TIM ICT (INDEPENDEN):{' '}
                        <span
                          className={
                            ringSquad.aiAuditorApproval?.status === 'APPROVED'
                              ? 'text-emerald-300'
                              : ringSquad.aiAuditorApproval?.status === 'SELECTIVE_APPROVED'
                                ? 'text-amber-300'
                                : 'text-rose-300'
                          }
                        >
                          {ringSquad.aiAuditorApproval?.status ?? 'HELD'}
                          {ringSquad.aiAuditorApproval &&
                          ringSquad.aiAuditorApproval.allowedDirection !== 'NONE'
                            ? ` (${ringSquad.aiAuditorApproval.allowedDirection})`
                            : ''}
                        </span>
                      </span>
                      {ringSquad.macroMicroContext && (
                        <span className="text-[10px] text-slate-300">
                          Makro H4/H1 {ringSquad.macroMicroContext.macroBias} (
                          {ringSquad.macroMicroContext.macroAdxStrong ? 'Kuat' : 'Konteks Rendah'}) · Mikro M15{' '}
                          {ringSquad.macroMicroContext.microBias} ·{' '}
                          <strong
                            className={
                              ringSquad.macroMicroContext.alignmentMode === 'ALIGNED'
                                ? 'text-emerald-300'
                                : ringSquad.macroMicroContext.alignmentMode === 'MICRO_ACTIVE_LOW_MACRO'
                                  ? 'text-cyan-300'
                                  : ringSquad.macroMicroContext.alignmentMode === 'COUNTER_SELECTIVE'
                                    ? 'text-amber-300'
                                    : 'text-slate-400'
                            }
                          >
                            {ringSquad.macroMicroContext.alignmentMode}
                          </strong>
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] text-slate-300 leading-snug">
                      {ringSquad.aiAuditorApproval?.reason ?? ringSquad.macroMicroContext?.summary}
                      {ringSquad.aiAuditorApproval?.geminiRuleNote
                        ? ` · ${ringSquad.aiAuditorApproval.geminiRuleNote}`
                        : ''}
                    </div>
                  </div>
                )}

                {/* Market Structure Synergy & Dynamic SL Validation Summary */}
                {(ringSquad.marketStructureSynergy || ringSquad.dynamicRiskPlan) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] tabular-nums">
                    {ringSquad.marketStructureSynergy && (
                      <div className="p-2 bg-[#0b111c] border border-[#243247] rounded-[2px] space-y-0.5">
                        <div className="flex items-center justify-between text-[10px] font-bold text-sky-300 uppercase">
                          <span>Market Structure AI Indikator</span>
                          <span>{ringSquad.marketStructureSynergy.synergyMode}</span>
                        </div>
                        <div className="text-slate-200">
                          Pola: <strong>{ringSquad.marketStructureSynergy.activePattern}</strong> · Zona:{' '}
                          <span className="text-sky-200">{ringSquad.marketStructureSynergy.activeZone}</span>
                        </div>
                        <div className="text-slate-400">
                          M15 {ringSquad.marketStructureSynergy.m15Bias} · 6-TF {ringSquad.marketStructureSynergy.sixTfBias} · MS {ringSquad.marketStructureSynergy.marketStructureBias}
                        </div>
                      </div>
                    )}
                    {ringSquad.dynamicRiskPlan && (
                      <div className="p-2 bg-[#0b111c] border border-[#243247] rounded-[2px] space-y-0.5">
                        <div className="flex items-center justify-between text-[10px] font-bold uppercase">
                          <span className="text-amber-300">Validasi SL Dinamis A6 (0.5×–1.5× ATR)</span>
                          <span
                            className={
                              ringSquad.dynamicRiskPlan.slValidationStatus === 'REJECTED_MAX_ATR'
                                ? 'text-rose-300'
                                : ringSquad.dynamicRiskPlan.slValidationStatus === 'CAPPED_MAX_ATR'
                                  ? 'text-sky-300'
                                  : ringSquad.dynamicRiskPlan.slValidationStatus === 'WIDENED_MIN_ATR'
                                    ? 'text-amber-300'
                                    : 'text-emerald-300'
                            }
                          >
                            {ringSquad.dynamicRiskPlan.slValidationStatus}
                          </span>
                        </div>
                        <div className="text-slate-200 truncate" title={ringSquad.dynamicRiskPlan.slValidationNote}>
                          {ringSquad.dynamicRiskPlan.slValidationNote}
                        </div>
                        <div className="text-slate-400">
                          Buffer ${ringSquad.dynamicRiskPlan.bufferUsd.toFixed(2)} (0.25×ATR+$0.22) · Min ${ringSquad.dynamicRiskPlan.minAtrSlUsd.toFixed(2)} · Max ${ringSquad.dynamicRiskPlan.maxAtrSlUsd.toFixed(2)}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {ringSquad.sixTfAdxDiffSynergy && (() => {
                  const syn = ringSquad.sixTfAdxDiffSynergy;
                  const opSym = syn.adxOperator === 'LTE' ? '≤' : '≥';
                  const synColor =
                    syn.status === 'SYNCED_STRONG'
                      ? 'text-emerald-300 border-emerald-500/40 bg-emerald-950/30'
                      : syn.status === 'WEAK_MOMENTUM'
                        ? 'text-rose-300 border-rose-500/40 bg-rose-950/30'
                        : 'text-sky-300 border-sky-500/35 bg-slate-900/70';
                  return (
                    <div className={`p-2 border rounded-[3px] space-y-1.5 ${synColor}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold">
                          SINERGI 6-TF ADX &amp; DI_DIFF AI INDIKATOR (TIM OCO ↔ TIM ICT)
                        </span>
                        <span className="text-slate-200 tabular-nums">
                          Skor 6-TF {syn.totalScore6Tf}/{syn.minScoreRequired6Tf} · Op ADX {opSym} · ADX {syn.passedAdxCount}/6 · Diff {syn.passedDiffCount}/6
                        </span>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-[10px] tabular-nums">
                        {syn.timeframes.map((row) => (
                          <div
                            key={row.tf}
                            className={`px-1.5 py-1 rounded-[2px] border ${
                              row.aligned
                                ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
                                : row.adxPassed || row.diffPassed
                                  ? 'bg-[#0e1726] border-slate-700 text-slate-200'
                                  : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                            }`}
                          >
                            <div className="flex items-center justify-between font-bold">
                              <span>{row.tf}</span>
                              <span className={row.bias === 'BULLISH' ? 'text-emerald-300' : row.bias === 'BEARISH' ? 'text-rose-300' : 'text-slate-400'}>
                                {row.bias === 'BULLISH' ? 'BULL' : row.bias === 'BEARISH' ? 'BEAR' : 'CHOP'}
                              </span>
                            </div>
                            <div className="text-[9.5px] text-slate-300">
                              ADX {row.adx.toFixed(0)}/{opSym}{row.targetAdx}
                            </div>
                            <div className="text-[9.5px] text-slate-400">
                              Diff {row.diDiff.toFixed(1)}/≥{row.targetDiff.toFixed(1)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Pure Analyst A6 Report vs AI Indicator Guard Tier */}
                {(ringSquad.a6MetricReport || meja5AtrGuard) && (() => {
                  const guardTier = aiGate?.aiGuardTier ?? (meja5AtrGuard?.guardTier === 'BLOKIR' ? 'VETO_KERAS' : meja5AtrGuard?.guardTier === 'WASPADA' ? 'WASPADA' : 'AMAN');
                  const tierCls =
                    guardTier === 'VETO_KERAS'
                      ? 'text-rose-300'
                      : guardTier === 'WASPADA'
                        ? 'text-amber-300'
                        : 'text-emerald-300';
                  const a6Rep = ringSquad.a6MetricReport;
                  return (
                    <div className="pt-1.5 border-t border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <div className="text-slate-300">
                        Laporan Analis A6 (Tanpa VETO) → AI Indikator:{' '}
                        <strong className={tierCls}>{guardTier}</strong>
                        <span className="text-slate-400">
                          {' '}· ATR ${(a6Rep?.atrM15 ?? meja5AtrGuard?.liveAtrM15 ?? 0).toFixed(2)}/${(a6Rep?.adaptiveCeilingUsd ?? meja5AtrGuard?.adaptiveCeilingUsd ?? 0).toFixed(2)} · Rolling {(a6Rep?.rollingRatio ?? meja5AtrGuard?.rollingRatio ?? 1).toFixed(2)}× · Spread Tetap ${(a6Rep?.fixedSpreadUsd ?? meja5AtrGuard?.effectiveSpreadUsd ?? 0.22).toFixed(2)} ({a6Rep?.sessionKey ?? meja5AtrGuard?.sessionKey ?? ringSquad.activeSession})
                        </span>
                      </div>
                      <div className={tierCls}>
                        {guardTier === 'VETO_KERAS'
                          ? 'VETO KERAS AI Indikator'
                          : guardTier === 'WASPADA'
                            ? `WASPADA (+${aiGate?.confluencePenalty ?? 6} Skor · Tanpa Blokir Penuh)`
                            : 'AMAN · Intraday M15 RR 1:2'}
                      </div>
                    </div>
                  );
                })()}
                {ringSquad.lastExecutionError && (
                  <div className="text-[11px] text-rose-300 pt-1 border-t border-rose-500/30">
                    Error Eksekusi Exness Terakhir: {ringSquad.lastExecutionError}
                  </div>
                )}
              </div>

              {activeTab === 'SQUAD' && (
                <>
                  {/* 6-Agent ICT-DMS Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {ringSquad.agents.map((ag) => {
                      const isSelected = focusedAgentId === ag.id;
                      return (
                        <button
                          key={ag.id}
                          type="button"
                          onClick={() => onSelectAgent(ag.id)}
                          className={`text-left p-3 rounded-[3px] border transition-colors cursor-pointer space-y-2 ${
                            isSelected
                              ? 'bg-[#162235] border-sky-400'
                              : 'bg-[#111827] border-[#2e3b4e] hover:border-slate-500'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-bold text-slate-100 truncate">
                                {ag.name}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">{ag.role}</div>
                            </div>
                            <span
                              className={`shrink-0 px-1.5 py-0.5 border rounded-[2px] font-mono text-[10px] font-extrabold leading-none ${getStatusClasses(
                                ag.status
                              )}`}
                            >
                              {ag.status}
                            </span>
                          </div>

                          <div className="font-mono text-[11px] font-semibold text-sky-200 tabular-nums">
                            {ag.metricLabel}
                          </div>

                          <p className="text-xs text-slate-300 leading-snug">{ag.detail}</p>

                          {ag.commentBubble && (
                            <div className="px-2 py-1 bg-[#0b111c] border border-[#334155] rounded-[2px] font-mono text-[11px] text-amber-200">
                              &ldquo;{ag.commentBubble}&rdquo;
                            </div>
                          )}

                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 pt-1 border-t border-[#1e293b]">
                            <span>{ag.signalAligned ? 'Selaras Intraday M15' : 'Menunggu Konfluensi'}</span>
                            <span className={ag.reportedToAi ? 'text-cyan-300' : 'text-slate-500'}>
                              {ag.reportedToAi ? 'Dilaporkan ke AI Indikator' : 'Lapor AI: Standby'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* M15 Dealing Range & ICT Zones Summary */}
                  {(() => {
                    const drZone = ringSquad.dealingRange?.zone ?? 'EQUILIBRIUM';
                    const expectedSide =
                      ringSquad.bias === 'BUY'
                        ? 'BULLISH'
                        : ringSquad.bias === 'SELL'
                          ? 'BEARISH'
                          : 'NONE';
                    const obHit =
                      expectedSide !== 'NONE' &&
                      ringSquad.orderBlock.detected &&
                      ringSquad.orderBlock.retesting &&
                      ringSquad.orderBlock.side === expectedSide;
                    const fvgHit =
                      expectedSide !== 'NONE' &&
                      ringSquad.fvg.detected &&
                      ringSquad.fvg.tapped &&
                      ringSquad.fvg.side === expectedSide;
                    const sweetOteHit =
                      ringSquad.bias !== 'NEUTRAL' &&
                      ringSquad.ote.inSweetOte &&
                      ringSquad.sweepMss.detected &&
                      ringSquad.sweepMss.mssConfirmed;
                    const zoneOk =
                      ringSquad.bias !== 'NEUTRAL' &&
                      Boolean(ringSquad.dealingRange) &&
                      ((ringSquad.bias === 'BUY' &&
                        (drZone === 'DISCOUNT' ||
                          ringSquad.ote.inSweetOte ||
                          (drZone === 'EQUILIBRIUM' &&
                            ringSquad.ote.retracementPct >= 48 &&
                            (obHit || fvgHit)))) ||
                        (ringSquad.bias === 'SELL' &&
                          (drZone === 'PREMIUM' ||
                            ringSquad.ote.inSweetOte ||
                            (drZone === 'EQUILIBRIUM' &&
                              ringSquad.ote.retracementPct >= 48 &&
                              (obHit || fvgHit)))));
                    const mapReady = zoneOk && (obHit || fvgHit || sweetOteHit);
                    return (
                      <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px] font-mono text-xs space-y-1.5 tabular-nums">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                            Peta Struktur ICT M15 Aktif
                          </div>
                          <span
                            className={`text-[10px] font-bold uppercase ${
                              ringSquad.bias === 'NEUTRAL'
                                ? 'text-slate-400'
                                : mapReady
                                  ? 'text-emerald-300'
                                  : 'text-amber-300'
                            }`}
                          >
                            {ringSquad.bias === 'NEUTRAL'
                              ? 'STANDBY ARAH M15'
                              : mapReady
                                ? `SYARAT PETA ICT TERPENUHI (${obHit ? 'OB RETEST' : fvgHit ? 'FVG TAP' : 'SWEET OTE+SWEEP'})`
                                : !zoneOk
                                  ? `MENUNGGU ZONA ${ringSquad.bias === 'BUY' ? 'DISCOUNT/OTE' : 'PREMIUM/OTE'}`
                                  : 'MENUNGGU RETEST OB / TAP FVG / SWEET OTE'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                          <div className="p-2 bg-[#0b111c] border border-[#1f2a3c] rounded-[2px]">
                            <div className="text-slate-400">Dealing Range (24 Bar M15)</div>
                            <div className="text-slate-100 font-bold mt-0.5">
                              {ringSquad.dealingRange
                                ? `$${ringSquad.dealingRange.low.toFixed(2)} – $${ringSquad.dealingRange.high.toFixed(2)}`
                                : 'N/A'}
                            </div>
                            <div className="text-sky-300">
                              {ringSquad.dealingRange
                                ? `EQ $${ringSquad.dealingRange.equilibrium.toFixed(2)} · ${ringSquad.dealingRange.zone}`
                                : 'Menunggu bar M15'}
                            </div>
                          </div>
                          <div className="p-2 bg-[#0b111c] border border-[#1f2a3c] rounded-[2px]">
                            <div className="text-slate-400">Order Block M15</div>
                            <div className="text-slate-100 font-bold mt-0.5">
                              {ringSquad.orderBlock.low && ringSquad.orderBlock.high
                                ? `${ringSquad.orderBlock.side} $${ringSquad.orderBlock.low.toFixed(2)}–$${ringSquad.orderBlock.high.toFixed(2)}`
                                : 'Belum terdeteksi'}
                            </div>
                            <div className={ringSquad.orderBlock.retesting ? 'text-amber-300 font-bold' : 'text-slate-400'}>
                              {ringSquad.orderBlock.retesting ? 'RETEST AKTIF' : 'Menunggu retest'}
                            </div>
                          </div>
                          <div className="p-2 bg-[#0b111c] border border-[#1f2a3c] rounded-[2px]">
                            <div className="text-slate-400">Fair Value Gap (FVG)</div>
                            <div className="text-slate-100 font-bold mt-0.5">
                              {ringSquad.fvg.low && ringSquad.fvg.high
                                ? `${ringSquad.fvg.side} $${ringSquad.fvg.low.toFixed(2)}–$${ringSquad.fvg.high.toFixed(2)}`
                                : 'Belum terdeteksi'}
                            </div>
                            <div className={ringSquad.fvg.tapped ? 'text-amber-300 font-bold' : 'text-slate-400'}>
                              {ringSquad.fvg.tapped ? 'FVG TAP AKTIF' : 'Menunggu tap gap'}
                            </div>
                          </div>
                          <div className="p-2 bg-[#0b111c] border border-[#1f2a3c] rounded-[2px]">
                            <div className="text-slate-400">OTE &amp; Killzone</div>
                            <div className="text-slate-100 font-bold mt-0.5">
                              Retrace {ringSquad.ote.retracementPct.toFixed(1)}% · {ringSquad.activeSession}
                            </div>
                            <div className={ringSquad.ote.inZone ? 'text-emerald-300 font-bold' : 'text-slate-400'}>
                              {ringSquad.ote.inSweetOte
                                ? 'DALAM SWEET OTE (58–82%)'
                                : ringSquad.ote.inZone
                                  ? ringSquad.bias === 'SELL'
                                    ? 'DALAM ZONA OTE/PREMIUM'
                                    : 'DALAM ZONA OTE/DISCOUNT'
                                  : 'Di luar zona optimal'}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}

              {activeTab === 'AUDIT' && (
                <div className="space-y-3 font-mono">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                    <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px]">
                      <div className="text-[10px] text-slate-400 uppercase">Total Trade Squad</div>
                      <div className="text-lg font-extrabold text-slate-100 mt-0.5">
                        {ringSquad.stats.totalTrades}
                      </div>
                    </div>
                    <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px]">
                      <div className="text-[10px] text-slate-400 uppercase">Win Rate</div>
                      <div className="text-lg font-extrabold text-sky-300 mt-0.5">
                        {ringSquad.stats.winRatePct}% ({ringSquad.stats.wins}W/{ringSquad.stats.losses}L)
                      </div>
                    </div>
                    <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px]">
                      <div className="text-[10px] text-slate-400 uppercase">Net PnL Squad (USD)</div>
                      <div
                        className={`text-lg font-extrabold mt-0.5 ${
                          ringSquad.stats.netPnlUsd >= 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {ringSquad.stats.netPnlUsd >= 0 ? '+' : ''}${ringSquad.stats.netPnlUsd.toFixed(2)}
                      </div>
                    </div>
                    <div className="p-3 bg-[#111827] border border-[#2e3b4e] rounded-[3px]">
                      <div className="text-[10px] text-slate-400 uppercase">Adaptive Score Boost</div>
                      <div className="text-lg font-extrabold text-amber-300 mt-0.5">
                        +{ringSquad.adaptiveMinScoreBoost} pts (Min {ringSquad.minRequiredScore})
                      </div>
                    </div>
                  </div>

                  <div className="p-3 bg-[#131c2e] border border-indigo-500/50 rounded-[3px] text-xs space-y-1">
                    <div className="text-[11px] font-bold text-indigo-300 uppercase">
                      Catatan Adaptif Aktif Agent 6 (Dilaporkan ke AI Indikator)
                    </div>
                    <p className="text-slate-200 leading-relaxed">{ringSquad.adaptiveGuardNote}</p>
                  </div>

                  {ringSquad.recentAudits.length === 0 ? (
                    <div className="p-5 text-center bg-[#111827] border border-[#2e3b4e] rounded-[3px] text-xs text-slate-400">
                      Belum ada riwayat trade tertutup dari ICT-DMS Ring Squad. Setelah posisi live tertutup (Win/Loss), Agent 6 akan mengaudit pola kesalahan, memperbarui aturan adaptif, dan melapor ke AI Indikator di sini.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#1e293b] border border-[#2e3b4e] rounded-[3px] bg-[#111827]">
                      {ringSquad.recentAudits.map((aud) => (
                        <div key={aud.id} className="p-3 space-y-1.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                            <div className="flex items-center gap-2 font-bold">
                              <span
                                className={
                                  aud.outcome === 'WIN'
                                    ? 'text-emerald-300'
                                    : aud.outcome === 'LOSS'
                                      ? 'text-rose-300'
                                      : 'text-amber-300'
                                }
                              >
                                {aud.outcome} ({aud.pnlUsd >= 0 ? '+' : ''}${aud.pnlUsd.toFixed(2)})
                              </span>
                              <span className="text-slate-500">·</span>
                              <span className="text-slate-200">
                                {aud.direction} {aud.lotSize.toFixed(2)} lot @${aud.entryPrice.toFixed(2)} → ${aud.closePrice.toFixed(2)}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-400">
                              {new Date(aud.auditedAt).toLocaleString('id-ID')}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-300">
                            <span className="text-slate-400">Setup:</span> {aud.setupSummary}
                          </div>
                          <div className="text-[11px] text-amber-200">
                            <span className="text-slate-400">Deteksi Pola Agent 6:</span> {aud.detectedMistakePattern}
                          </div>
                          <div className="text-[11px] text-indigo-200">
                            <span className="text-slate-400">Masukan Adaptif:</span> {aud.adaptiveFeedback}
                          </div>
                          <div className="text-[11px] text-cyan-300">
                            <span className="text-slate-400">Laporan AI Indikator:</span> {aud.aiIndicatorAck}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'LOGS' && (
                <div className="border border-[#2e3b4e] rounded-[3px] bg-[#0b111c] font-mono text-xs divide-y divide-[#1a2333] max-h-[380px] overflow-y-auto">
                  {ringSquad.recentLogs.length === 0 ? (
                    <div className="p-5 text-center text-slate-400">
                      Belum ada aktivitas log Ring Squad. Semua log otomatis muncul di sini dan di Monitor CCTV.
                    </div>
                  ) : (
                    ringSquad.recentLogs
                      .slice()
                      .reverse()
                      .map((lg) => (
                        <div key={lg.id} className="px-3 py-2 flex items-start gap-2.5">
                          <span className="text-[10px] text-slate-500 shrink-0 tabular-nums">
                            {lg.timestamp}
                          </span>
                          <span className="text-[11px] font-bold text-sky-300 shrink-0">
                            {lg.division}
                          </span>
                          <span
                            className={`text-[11px] leading-snug ${
                              lg.type === 'error'
                                ? 'text-rose-300'
                                : lg.type === 'warning'
                                  ? 'text-amber-200'
                                  : lg.type === 'success'
                                    ? 'text-emerald-300'
                                    : lg.type === 'cyber'
                                      ? 'text-cyan-200'
                                      : 'text-slate-300'
                            }`}
                          >
                            {lg.message}
                          </span>
                        </div>
                      ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
