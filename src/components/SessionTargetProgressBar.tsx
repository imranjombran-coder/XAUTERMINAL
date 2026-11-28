import React, { useEffect, useRef, useState } from 'react';
import { Lock, LockOpen, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import type {
  DualSessionTargetSnapshot,
  SessionTargetTeamKey,
  SessionTargetTeamSnapshot,
  TradingSessionKey,
} from '../types/terminal';

interface SessionTargetProgressBarProps {
  sessionTargets: DualSessionTargetSnapshot | null;
  activeSessionFallback: TradingSessionKey;
  onUpdateConfig: (
    team: SessionTargetTeamKey,
    payload: { maxLossIdr: number; targetProfitIdr: number }
  ) => Promise<{ ok: boolean; error?: string }>;
  onUnlockTeam: (team: SessionTargetTeamKey) => Promise<{ ok: boolean; error?: string }>;
  onSyncExness?: () => void;
  isSyncingExness?: boolean;
}

function formatSessionLabel(session: TradingSessionKey): string {
  return session === 'NewYork' ? 'New York' : session;
}

function formatIdrSigned(value: number): string {
  const rounded = Math.round(Number(value) || 0);
  const absStr = Math.abs(rounded).toLocaleString('id-ID');
  if (rounded > 0) return `+Rp ${absStr}`;
  if (rounded < 0) return `-Rp ${absStr}`;
  return 'Rp 0';
}

function formatIdrPlain(value: number): string {
  return `Rp ${Math.abs(Math.round(Number(value) || 0)).toLocaleString('id-ID')}`;
}

function buildFallbackTeam(
  team: SessionTargetTeamKey,
  session: TradingSessionKey
): SessionTargetTeamSnapshot {
  return {
    team,
    teamLabel: team === 'oco' ? 'Tim OCO' : 'Tim ICT',
    sessionName: session,
    sessionInstanceKey: `init:${session}`,
    maxLossIdr: 250_000,
    targetProfitIdr: 500_000,
    realizedPnlIdr: 0,
    floatingPnlIdr: 0,
    sessionPnL: 0,
    unlockBaselineIdr: 0,
    effectivePnlIdr: 0,
    locked: false,
    lockReason: null,
    lockedAt: null,
    unlockCount: 0,
    stayAwakeStatusLabel: 'Aktif Trading',
    lastStayAwakeLogLine: '',
    lastStayAwakeLogAt: null,
    shadowObservations: [],
    updatedAt: '',
  };
}

interface TeamLaneProps {
  data: SessionTargetTeamSnapshot;
  accentTone: 'sky' | 'emerald';
  isOpen: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onUpdateConfig: SessionTargetProgressBarProps['onUpdateConfig'];
  onUnlockTeam: SessionTargetProgressBarProps['onUnlockTeam'];
  onSyncExness?: () => void;
  isSyncingExness?: boolean;
}

const TeamTargetLane: React.FC<TeamLaneProps> = ({
  data,
  accentTone,
  isOpen,
  onToggleOpen,
  onClose,
  onUpdateConfig,
  onUnlockTeam,
  onSyncExness,
  isSyncingExness,
}) => {
  const [maxLossInput, setMaxLossInput] = useState<string>(String(data.maxLossIdr));
  const [targetProfitInput, setTargetProfitInput] = useState<string>(String(data.targetProfitIdr));
  const [busy, setBusy] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMaxLossInput(String(data.maxLossIdr));
      setTargetProfitInput(String(data.targetProfitIdr));
      setFormError(null);
    }
  }, [isOpen, data.maxLossIdr, data.targetProfitIdr]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose]);

  const sessionDisplay = formatSessionLabel(data.sessionName);
  const pnl = data.sessionPnL;
  const effectivePnl = data.effectivePnlIdr;

  // Bipolar progress math centered at 0:
  // Left half = loss toward -maxLossIdr (0..100% of left half)
  // Right half = profit toward +targetProfitIdr (0..100% of right half)
  const lossFillPct =
    effectivePnl < 0 && data.maxLossIdr > 0
      ? Math.min(100, Math.round((Math.abs(effectivePnl) / data.maxLossIdr) * 100))
      : 0;
  const profitFillPct =
    effectivePnl > 0 && data.targetProfitIdr > 0
      ? Math.min(100, Math.round((effectivePnl / data.targetProfitIdr) * 100))
      : 0;
  const nearLossWarning = !data.locked && lossFillPct >= 75;

  const pnlColorClass =
    pnl > 0 ? 'text-emerald-300' : pnl < 0 ? 'text-rose-300' : 'text-slate-200';
  const teamTagColor = accentTone === 'sky' ? 'text-sky-300' : 'text-emerald-300';

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLoss = Math.round(Number(maxLossInput.replace(/[^0-9]/g, '')));
    const parsedProfit = Math.round(Number(targetProfitInput.replace(/[^0-9]/g, '')));
    if (!Number.isFinite(parsedLoss) || parsedLoss < 50_000) {
      setFormError('Limit Loss minimal Rp 50.000.');
      return;
    }
    if (!Number.isFinite(parsedProfit) || parsedProfit < 50_000) {
      setFormError('Target Profit minimal Rp 50.000.');
      return;
    }
    setBusy(true);
    setFormError(null);
    const res = await onUpdateConfig(data.team, {
      maxLossIdr: parsedLoss,
      targetProfitIdr: parsedProfit,
    });
    setBusy(false);
    if (!res.ok) {
      setFormError(res.error || 'Gagal menyimpan nominal target.');
      return;
    }
    onClose();
  };

  const handleUnlock = async () => {
    setBusy(true);
    setFormError(null);
    const res = await onUnlockTeam(data.team);
    setBusy(false);
    if (!res.ok) {
      setFormError(res.error || 'Gagal membuka Session Lock.');
      return;
    }
    onClose();
  };

  return (
    <div ref={popoverRef} className="relative px-3 py-2 flex flex-col gap-1.5 min-w-0">
      {/* Row 1: Required Dashboard Readout + Status + Edit/Unlock Trigger */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-mono tabular-nums leading-tight truncate">
          <span className={`font-bold shrink-0 ${teamTagColor}`}>{data.teamLabel}</span>
          <span className="text-slate-500 shrink-0">·</span>
          <span className="text-slate-300 truncate">
            Sesi {sessionDisplay}: PnL{' '}
            <strong className={`font-bold ${pnlColorClass}`}>{formatIdrSigned(pnl)}</strong>
            <span className="text-slate-500"> | </span>
            <span className="text-rose-300/90">Limit Loss: -{formatIdrPlain(data.maxLossIdr)}</span>
            <span className="text-slate-500"> | </span>
            <span className="text-emerald-300/90">
              Target Profit: +{formatIdrPlain(data.targetProfitIdr)}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {data.locked ? (
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold whitespace-nowrap ${
                data.lockReason === 'PROFIT_TARGET' ? 'text-emerald-300' : 'text-rose-300'
              }`}
              title={data.stayAwakeStatusLabel}
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span>
                {data.lockReason === 'PROFIT_TARGET' ? 'TARGET TERCAPAI' : 'LIMIT LOSS'} · STANDBY
              </span>
            </span>
          ) : nearLossWarning ? (
            <span className="text-[10px] font-mono font-semibold text-amber-300 whitespace-nowrap">
              WASPADA {lossFillPct}%
            </span>
          ) : null}

          {data.locked && (
            <button
              type="button"
              onClick={handleUnlock}
              disabled={busy}
              title={`Buka blokir manual ${data.teamLabel} pada sesi ${sessionDisplay}`}
              className="px-1.5 py-0.5 rounded-[2px] border border-amber-400/50 bg-amber-950/70 hover:bg-amber-900/80 text-amber-200 font-mono text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50"
            >
              Unlock
            </button>
          )}

          {onSyncExness && (
            <button
              type="button"
              onClick={onSyncExness}
              disabled={Boolean(isSyncingExness)}
              title="Sinkronkan Log Deal Exness & Perbarui PnL Sesi"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-white/15 bg-slate-900/70 hover:bg-slate-800/80 text-slate-300 hover:text-cyan-200 text-[10px] font-mono font-semibold whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 shrink-0 ${isSyncingExness ? 'animate-spin text-cyan-300' : ''}`}
              />
              <span className="hidden xl:inline">Sync</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleOpen}
            aria-expanded={isOpen}
            title={`Atur Limit Loss & Target Profit ${data.teamLabel}`}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border text-[10px] font-mono font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              isOpen
                ? 'border-cyan-400/70 bg-cyan-950/70 text-cyan-200'
                : 'border-white/15 bg-slate-900/70 hover:bg-slate-800/80 text-slate-300 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3 shrink-0" />
            <span>Atur</span>
          </button>
        </div>
      </div>

      {/* Row 2: Thin Bipolar Progress Bar (Left = Loss to -maxLossIdr, Center = Rp 0, Right = Profit to +targetProfitIdr) */}
      <div className="flex items-center gap-2 leading-normal">
        <div
          className="relative flex-1 h-1.5 bg-slate-800/90 rounded-[2px] overflow-hidden flex"
          role="progressbar"
          aria-label={`Progres Target Sesi ${data.teamLabel}`}
          aria-valuemin={-data.maxLossIdr}
          aria-valuemax={data.targetProfitIdr}
          aria-valuenow={effectivePnl}
        >
          {/* Left half: Loss side (fills right-to-left from center) */}
          <div className="w-1/2 h-full flex justify-end border-r border-white/25">
            <div
              className={`h-full transition-[width] duration-200 ${
                data.locked && data.lockReason === 'LOSS_LIMIT'
                  ? 'bg-rose-500'
                  : nearLossWarning
                    ? 'bg-amber-500'
                    : 'bg-rose-500/85'
              }`}
              style={{ width: `${lossFillPct}%` }}
            />
          </div>
          {/* Right half: Profit side (fills left-to-right from center) */}
          <div className="w-1/2 h-full flex justify-start">
            <div
              className="h-full bg-emerald-500 transition-[width] duration-200"
              style={{ width: `${profitFillPct}%` }}
            />
          </div>
        </div>

        <span className="text-[10px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
          {data.locked
            ? `Standby / Market Watching 👀 · M7: ${data.shadowObservations.length}`
            : `Real ${formatIdrSigned(data.realizedPnlIdr)} · Float ${formatIdrSigned(data.floatingPnlIdr)}`}
        </span>
      </div>

      {/* Inline Config & Manual Unlock + Meja 7 Shadow Audit Popover */}
      {isOpen && (
        <div className="absolute left-2 right-2 top-full mt-1 z-50 rounded-[4px] border border-slate-700 bg-[#0b1220]/96 p-3 shadow-2xl text-slate-200">
          <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-white/10">
            <div className="min-w-0">
              <div className={`text-xs font-semibold ${teamTagColor}`}>
                Pengaturan Target Sesi — {data.teamLabel} ({sessionDisplay})
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-400">
                Realized {formatIdrSigned(data.realizedPnlIdr)} · Floating{' '}
                {formatIdrSigned(data.floatingPnlIdr)} · Total {formatIdrSigned(data.sessionPnL)}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pengaturan target sesi"
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <form onSubmit={handleSaveConfig} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-[11px] text-slate-300">
              <span>Limit Loss per Sesi (Rp)</span>
              <input
                type="number"
                min={50000}
                step={25000}
                value={maxLossInput}
                onChange={(e) => setMaxLossInput(e.target.value)}
                className="px-2.5 py-1.5 rounded-[3px] border border-slate-700 bg-slate-950 font-mono tabular-nums text-xs text-rose-200 focus:outline-none focus:border-cyan-400"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-slate-300">
              <span>Target Profit per Sesi (Rp)</span>
              <input
                type="number"
                min={50000}
                step={25000}
                value={targetProfitInput}
                onChange={(e) => setTargetProfitInput(e.target.value)}
                className="px-2.5 py-1.5 rounded-[3px] border border-slate-700 bg-slate-950 font-mono tabular-nums text-xs text-emerald-200 focus:outline-none focus:border-cyan-400"
              />
            </label>

            {formError && (
              <div className="sm:col-span-2 text-[11px] text-rose-300 font-medium">{formError}</div>
            )}

            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3 py-1.5 rounded-[3px] bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
                >
                  Simpan Target
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMaxLossInput('250000');
                    setTargetProfitInput('500000');
                  }}
                  className="px-2.5 py-1.5 rounded-[3px] border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs cursor-pointer"
                >
                  Default 250rb/500rb
                </button>
              </div>

              {data.locked && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleUnlock}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] border border-amber-400/60 bg-amber-950/80 hover:bg-amber-900/80 text-amber-200 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
                >
                  <LockOpen className="w-3.5 h-3.5" />
                  <span>Unlock {data.teamLabel} Sesi Ini</span>
                </button>
              )}
            </div>
          </form>

          {data.shadowObservations.length > 0 && (
            <div className="mt-3 pt-2.5 border-t border-white/10">
              <div className="text-[10.5px] font-semibold text-amber-300 mb-1">
                Catatan Meja 7 (AI Auditor) Selama Standby ({data.shadowObservations.length} sinyal)
              </div>
              <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                {data.shadowObservations.slice(0, 5).map((obs) => (
                  <div
                    key={obs.id}
                    className="text-[10px] font-mono tabular-nums text-slate-300 bg-slate-950/75 border border-white/5 rounded-[2px] px-2 py-1"
                  >
                    <span className="text-slate-500">
                      {new Date(obs.timestamp).toLocaleTimeString('id-ID')}
                    </span>{' '}
                    · XAU ${obs.spotPrice.toFixed(2)} · ADX {obs.adxH4}/{obs.adxM15}/{obs.adxM1} ·
                    DMS {obs.dmsBias} · {obs.proposedSignal}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const SessionTargetProgressBar: React.FC<SessionTargetProgressBarProps> = ({
  sessionTargets,
  activeSessionFallback,
  onUpdateConfig,
  onUnlockTeam,
  onSyncExness,
  isSyncingExness,
}) => {
  const [openTeam, setOpenTeam] = useState<SessionTargetTeamKey | null>(null);

  const ocoData =
    sessionTargets?.oco ?? buildFallbackTeam('oco', activeSessionFallback);
  const ictData =
    sessionTargets?.ict ?? buildFallbackTeam('ict', activeSessionFallback);

  return (
    <div
      aria-label="Target Profit dan Limit Loss per Sesi Tim OCO dan Tim ICT"
      className="pointer-events-auto w-full bg-[#080d18]/88 border-b border-white/10"
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
        <TeamTargetLane
          data={ocoData}
          accentTone="sky"
          isOpen={openTeam === 'oco'}
          onToggleOpen={() => setOpenTeam((prev) => (prev === 'oco' ? null : 'oco'))}
          onClose={() => setOpenTeam(null)}
          onUpdateConfig={onUpdateConfig}
          onUnlockTeam={onUnlockTeam}
          onSyncExness={onSyncExness}
          isSyncingExness={isSyncingExness}
        />
        <TeamTargetLane
          data={ictData}
          accentTone="emerald"
          isOpen={openTeam === 'ict'}
          onToggleOpen={() => setOpenTeam((prev) => (prev === 'ict' ? null : 'ict'))}
          onClose={() => setOpenTeam(null)}
          onUpdateConfig={onUpdateConfig}
          onUnlockTeam={onUnlockTeam}
          onSyncExness={onSyncExness}
          isSyncingExness={isSyncingExness}
        />
      </div>
    </div>
  );
};
