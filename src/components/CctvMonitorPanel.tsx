import React from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Gauge,
  Landmark,
  Maximize2,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  CapitalEntry,
  CompoundingPlanConfig,
  ExnessAccountSummary,
  Meja5RiskTeamParams,
  OcoEngineSnapshot,
  TerminalLog,
  TradeRecord,
} from '../types/terminal';
import { TerminalLogs } from './TerminalLogs';
import { JournalPanel } from './JournalPanel';
import { CapitalJournalPanel } from './CapitalJournalPanel';
import {
  OCO_CONSTANTS,
  formatRupiahPlain,
  formatSignedRupiah,
} from '../utils/storage';

interface CctvMonitorPanelProps {
  engine: OcoEngineSnapshot;
  logs: TerminalLog[];
  onClearLogs: () => void;
  trades: TradeRecord[];
  onAddTrade: (trade: TradeRecord) => void;
  onUpdateTradeStatus: (
    id: string,
    status: 'PENDING' | 'PENDING ORDER' | 'ACTIVE' | 'OPEN' | 'WIN' | 'LOSS' | 'BE',
    pnlIdr?: number
  ) => void;
  onDeleteTrade: (id: string) => void;
  capitalEntries: CapitalEntry[];
  onAddCapitalEntry: (entry: CapitalEntry) => void;
  onDeleteCapitalEntry: (id: string) => void;
  onResetLedgerKeepLearning?: () => void;
  isResettingLedger?: boolean;
  onSyncBaseBalance: (newBaseIdr: number) => void;
  exnessAccount?: ExnessAccountSummary;
  onSyncWithExness?: () => void;
  isSyncingBroker?: boolean;
  usdIdrRate: number;
  livePrice: number;
  sideMonitorTab: 'MONITOR' | 'JOURNAL' | 'CAPITAL';
  onChangeTab: (tab: 'MONITOR' | 'JOURNAL' | 'CAPITAL') => void;
  onExpand: () => void;
  compoundingPlan?: CompoundingPlanConfig;
  onSaveCompoundingPlan?: (plan: CompoundingPlanConfig) => void;
  meja5Params?: Meja5RiskTeamParams;
  meja6ExpiryMinutes?: number;
  isRadarBreakoutActive?: boolean;
  className?: string;
}

const CctvMonitorPanelInner: React.FC<CctvMonitorPanelProps> = ({
  engine,
  logs,
  onClearLogs,
  trades,
  onAddTrade,
  onUpdateTradeStatus,
  onDeleteTrade,
  capitalEntries,
  onAddCapitalEntry,
  onDeleteCapitalEntry,
  onResetLedgerKeepLearning,
  isResettingLedger = false,
  onSyncBaseBalance,
  exnessAccount,
  onSyncWithExness,
  isSyncingBroker = false,
  usdIdrRate,
  livePrice,
  sideMonitorTab,
  onChangeTab,
  onExpand,
  compoundingPlan,
  onSaveCompoundingPlan,
  meja5Params,
  meja6ExpiryMinutes = Math.round(OCO_CONSTANTS.PENDING_EXPIRY_MS / 60_000),
  isRadarBreakoutActive = false,
  className = '',
}) => {
  const activePos = engine.openPositions[0] || null;
  const rawFloatingVal = activePos
    ? Number(activePos.profit ?? activePos.profitUsd ?? 0)
    : 0;
  const activeCurrency = (
    exnessAccount?.currency ||
    engine.lotAudit?.rawExnessCurrency ||
    'IDR'
  ).toUpperCase();
  const floatingIdr =
    activeCurrency === 'USD'
      ? Math.round(rawFloatingVal * (usdIdrRate || 15_850))
      : activeCurrency === 'USC' || activeCurrency === 'CENT'
        ? Math.round((rawFloatingVal / 100) * (usdIdrRate || 15_850))
        : Math.round(rawFloatingVal);

  const realizedPnlIdr = trades
    .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
    .reduce((sum, t) => sum + (Number(t.pnlIdr) || 0), 0);

  const conditionColor =
    engine.condition === 'MARKET_CLOSED_WEEKEND' ||
    engine.isWeekendWita ||
    engine.condition === 'API_ERROR' ||
    engine.condition === 'PAUSED_COOLDOWN'
      ? 'text-rose-300 border-rose-600 bg-rose-950/60'
      : engine.condition === 'RATE_LIMITED_429' || engine.condition === 'PAUSED_ADX'
      ? 'text-amber-300 border-amber-600 bg-amber-950/50'
      : engine.condition === 'KONDISI_1_BUY_TRAIL'
      ? 'text-emerald-300 border-emerald-500 bg-emerald-950/60'
      : engine.condition === 'KONDISI_2_SELL_TRAIL'
      ? 'text-purple-300 border-purple-500 bg-purple-950/60'
      : engine.condition === 'KONDISI_3_FLIP_TRIGGER'
      ? 'text-amber-300 border-amber-400 bg-amber-950/70'
      : engine.condition === 'KONDISI_0_OCO_ACTIVE'
      ? 'text-sky-300 border-sky-500 bg-sky-950/60'
      : 'text-gray-300 border-gray-700 bg-[#0b101d]';

  return (
    <aside
      aria-label="Monitor CCTV Mechanical OCO Engine, Jurnal, dan Buku Kas"
      className={`flex flex-col bg-[#11161f] border overflow-hidden transition-colors duration-200 ${
        isRadarBreakoutActive
          ? 'border-sky-400 animate-cctv-radar-pulse'
          : 'border-[#2e3a4a]'
      } ${className}`}
    >
      {/* NYSE Monitor Bezel Header */}
      <div
        className={`bg-[#18202c] border-b px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 transition-colors duration-200 ${
          isRadarBreakoutActive ? 'border-sky-400/75' : 'border-[#2e3a4a]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-xs text-slate-100 truncate">
            Telemetry OCO
          </span>
          {isRadarBreakoutActive && (
            <span className="font-mono font-bold text-[11px] text-sky-300 tracking-wide whitespace-nowrap shrink-0">
              · RADAR BREAKOUT
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onChangeTab('MONITOR')}
            className={`flex items-center gap-1 px-2 py-1 border rounded-[2px] text-xs font-semibold leading-none cursor-pointer transition-colors ${
              sideMonitorTab === 'MONITOR'
                ? 'bg-[#252e3c] text-sky-300 border-sky-400/80'
                : 'bg-[#11161f] text-slate-300 border-[#334155] hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Monitor</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('JOURNAL')}
            className={`flex items-center gap-1 px-2 py-1 border rounded-[2px] text-xs font-semibold leading-none cursor-pointer transition-colors ${
              sideMonitorTab === 'JOURNAL'
                ? 'bg-[#252e3c] text-amber-300 border-amber-400/80'
                : 'bg-[#11161f] text-slate-300 border-[#334155] hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Jurnal ({trades.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('CAPITAL')}
            className={`flex items-center gap-1 px-2 py-1 border rounded-[2px] text-xs font-semibold leading-none cursor-pointer transition-colors ${
              sideMonitorTab === 'CAPITAL'
                ? 'bg-[#252e3c] text-emerald-300 border-emerald-400/80'
                : 'bg-[#11161f] text-slate-300 border-[#334155] hover:text-white'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            <span>Buku Kas</span>
          </button>
          <button
            type="button"
            onClick={onExpand}
            title="Perbesar Monitor"
            className="p-1 bg-[#11161f] border border-[#394659] rounded-[2px] text-slate-300 hover:text-sky-300 hover:border-sky-400 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Monitor Screen Body */}
      <div className="flex-1 min-h-0 overflow-y-auto ai-drawer-scroll bg-[#0e131b] p-3 space-y-2.5">
        {sideMonitorTab === 'MONITOR' ? (
          <>
            {(engine.isWeekendWita || engine.condition === 'MARKET_CLOSED_WEEKEND') && (
              <div className="p-2.5 bg-rose-950/80 border-2 border-rose-500 rounded-sm font-mono text-xs sm:text-sm text-rose-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold tracking-wide">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>MARKET CLOSED - AKHIR PEKAN</span>
                </div>
                <span className="text-xs text-rose-300 shrink-0">
                  {engine.witaTimeLabel} (Buka Senin)
                </span>
              </div>
            )}

            {/* H4+M15+M1 ADX, M15 DMS & Dynamic ADX OCO Stop Telemetry Strip */}
            <div className="px-2.5 py-2 bg-[#0b0e18]/80 border border-[#1e293b] rounded-sm font-mono text-xs text-cyan-200 font-bold tracking-tight tabular-nums leading-relaxed">
              ADX H4 {engine.adx14.toFixed(1)} · M15 {(engine.adxM15 ?? 22.8).toFixed(1)} · M1 {(engine.adxM1 ?? 18.5).toFixed(1)} (Target ≥{engine.currentAdxThreshold}) |{' '}
              <span
                className={
                  engine.dmsBias === 'BULLISH'
                    ? 'text-emerald-300'
                    : engine.dmsBias === 'BEARISH'
                    ? 'text-rose-300'
                    : 'text-amber-300'
                }
              >
                DMS: {engine.dmsBias} (Diff: {engine.diDiff.toFixed(1)})
              </span>{' '}
              | Dyn Base ${engine.ocoDistanceUsd.toFixed(2)} · OCO Stop: +${engine.buyStopDistanceUsd.toFixed(2)} / -${engine.sellStopDistanceUsd.toFixed(2)} | Lot:{' '}
              {engine.lotSize.toFixed(2)} | PnL:{' '}
              <span className={realizedPnlIdr >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {formatSignedRupiah(realizedPnlIdr)}
              </span>
            </div>

            {/* 4 Key Telemetry Cards */}
            <div className="grid grid-cols-2 gap-2 font-mono text-xs sm:text-[13px]">
              {/* 1. Status Posisi */}
              <div className={`col-span-2 p-2.5 border rounded-sm ${conditionColor}`}>
                <div className="flex items-center justify-between text-xs opacity-85 mb-1">
                  <span className="flex items-center gap-1 font-bold uppercase">
                    <Activity className="w-3.5 h-3.5" />
                    Status Posisi &amp; Step Trail M15
                  </span>
                  <span>
                    {engine.isRunning
                      ? `ENGINE ON (${Math.round(OCO_CONSTANTS.LOOP_INTERVAL_MS / 1000)}s)`
                      : 'ENGINE OFF'}
                  </span>
                </div>
                <div className="text-sm font-extrabold tracking-wide">
                  {engine.isWeekendWita || engine.condition === 'MARKET_CLOSED_WEEKEND'
                    ? 'MARKET CLOSED - AKHIR PEKAN'
                    : activePos
                    ? `${activePos.direction} AKTIF @ $${activePos.openPrice.toFixed(2)} (${activePos.volume.toFixed(2)} Lot)`
                    : engine.pendingOrders.length > 0
                    ? `OCO PENDING (${engine.pendingOrders
                        .map((po) => String(po.orderType || '').replace('_', ' '))
                        .join(' + ')})`
                    : engine.statusLabel}
                </div>
                {activePos ? (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs pt-1.5 border-t border-white/10">
                    <span>
                      SL Aktif:{' '}
                      <strong className="text-amber-300">
                        {activePos.sl > 0 ? `$${activePos.sl.toFixed(2)}` : 'BELUM SET'}
                      </strong>
                    </span>
                    <span
                      className={`font-bold tabular-nums ${
                        floatingIdr >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      Floating: {formatSignedRupiah(floatingIdr)}
                    </span>
                  </div>
                ) : engine.pendingOrders.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs pt-1.5 border-t border-white/10">
                    <div className="flex flex-wrap items-center gap-3">
                      {engine.pendingOrders.map((po) => {
                        const isBuyLeg = po.orderType === 'BUY_LIMIT' || po.orderType === 'BUY_STOP';
                        const label = po.orderType.replace('_', ' ');
                        return (
                          <span
                            key={po.id}
                            className={isBuyLeg ? 'text-emerald-300' : 'text-rose-300'}
                          >
                            {label}: <strong>${po.price.toFixed(2)}</strong>
                          </span>
                        );
                      })}
                    </div>
                    {(() => {
                      const times = engine.pendingOrders
                        .map((o) => (o.createdAt ? Date.parse(o.createdAt) : NaN))
                        .filter((ms) => Number.isFinite(ms));
                      if (times.length === 0) return null;
                      const oldest = Math.min(...times);
                      const expiryMs = Math.max(1, meja6ExpiryMinutes) * 60 * 1000;
                      const remSec = Math.max(0, Math.ceil((expiryMs - (Date.now() - oldest)) / 1000));
                      return (
                        <span className="text-amber-300 font-bold tabular-nums">
                          Meja 6 Del: {Math.floor(remSec / 60)}:{String(remSec % 60).padStart(2, '0')}
                        </span>
                      );
                    })()}
                  </div>
                ) : null}
              </div>

              {/* 2. Lot Size & Next Scale */}
              {(() => {
                const manualBase = Math.max(10_000, engine.lotAudit?.manualBaseBalanceIdr || engine.baseBalanceIdr || 150_000);
                const stepUnit = engine.lotAudit?.scaleStepUnitIdr || manualBase * 3;
                const scaleLv = engine.lotAudit?.scaleStepLevel ?? Math.max(0, Math.round((engine.nextScaleTargetIdr || stepUnit) / stepUnit) - 1);
                const nextTarget = engine.lotAudit?.nextScaleTargetIdr || engine.nextScaleTargetIdr || (scaleLv + 1) * stepUnit;
                const nextLvLot = Number((0.01 + (scaleLv + 1) * 0.01).toFixed(2));
                return (
                  <div className="p-2.5 bg-[#0b0e18]/80 border border-[#1e293b] rounded-sm">
                    <div className="text-xs text-gray-400 flex items-center justify-between gap-1 mb-0.5">
                      <span className="flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                        LOT SIZE (3x SCALE)
                      </span>
                      <span className="text-[10px] font-bold text-cyan-300 tabular-nums">
                        Lv.{scaleLv}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-base font-extrabold text-amber-300 tabular-nums">
                        {engine.lotSize.toFixed(2)} LOT
                      </span>
                      {engine.lotAudit?.aPlusBoostApplied && (
                        <span className="text-[10px] font-bold text-emerald-400 tabular-nums">
                          A+ {engine.lotAudit.aiLotMultiplier.toFixed(2)}x
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-0.5 tabular-nums leading-snug">
                      Base Manual: {formatRupiahPlain(manualBase)}{' '}
                      <span className="text-gray-500">(×3 = {formatRupiahPlain(stepUnit)})</span>
                    </div>
                    <div className="text-[11px] text-cyan-300/90 tabular-nums leading-snug">
                      Next Lv.{scaleLv + 1} ({nextLvLot.toFixed(2)} lot): {formatRupiahPlain(nextTarget)}
                    </div>
                  </div>
                );
              })()}

              {/* 3. Pure ADX (H4) >= 33 + M15 DMS Bias & Loss-Only Adaptive Threshold */}
              <div className="p-2.5 bg-[#0b0e18]/80 border border-[#1e293b] rounded-sm">
                <div className="text-xs text-gray-400 flex items-center gap-1 mb-0.5">
                  <Gauge className="w-3.5 h-3.5 text-sky-400" />
                  ADX (H4) &ge; {engine.currentAdxThreshold}
                </div>
                <div className="flex items-baseline justify-between gap-1">
                  <div
                    className={`text-base font-extrabold tabular-nums ${
                      engine.adxPassed ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {engine.adx14.toFixed(1)}
                  </div>
                  <span
                    className={`text-xs font-bold tabular-nums ${
                      engine.dmsBias === 'BULLISH'
                        ? 'text-emerald-300'
                        : engine.dmsBias === 'BEARISH'
                        ? 'text-rose-300'
                        : 'text-amber-300'
                    }`}
                  >
                    DMS: {engine.dmsBias} ({engine.diDiff.toFixed(1)})
                  </span>
                </div>
                <div className="text-xs text-gray-400 mt-0.5">
                  Target ≥{engine.currentAdxThreshold}{' '}
                  {engine.adxPassed && (engine.entryAllowed ?? engine.dmsBias !== 'CHOPPY') ? '· BREAKOUT OK' : '· HOLD'} · LossStreak{' '}
                  {engine.consecutiveLosses}/2
                </div>
              </div>

              {/* 4. Live Spot Bid / Ask Quote (Full Width) */}
              <div className="col-span-2 p-2.5 bg-[#0b0e18]/80 border border-[#1e293b] rounded-sm flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-gray-400 mb-0.5">BID / ASK SPOT LIVE</div>
                  <div className="text-sm font-bold text-gray-100 tabular-nums">
                    ${engine.bid.toFixed(2)} / ${engine.ask.toFixed(2)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-gray-400 mb-0.5">JARAK ADX DINAMIS &amp; FLIP</div>
                  <div className="text-xs sm:text-sm font-bold text-cyan-300 tabular-nums">
                    Dyn Base ${engine.ocoDistanceUsd.toFixed(2)} · Flip {engine.flipsLastHour}/4
                  </div>
                </div>
              </div>
            </div>

            {engine.lastError && (
              <div className="p-2.5 bg-rose-950/60 border border-rose-600/70 rounded-sm text-xs font-mono text-rose-200 space-y-1.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="break-all font-semibold">{engine.lastError}</div>
                </div>
                {engine.lastRawResponse && (
                  <div className="bg-black/80 border border-rose-800/70 rounded p-2">
                    <div className="text-xs text-rose-400 font-bold mb-1">
                      RAW SERVER RESPONSE (response.text()):
                    </div>
                    <pre className="text-xs text-rose-100/90 whitespace-pre-wrap break-all max-h-28 overflow-y-auto leading-snug">
                      {engine.lastRawResponse}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* Terminal Logs */}
            <TerminalLogs
              logs={logs}
              isRunning={engine.isRunning}
              currentStepMessage={engine.isRunning ? engine.statusLabel : undefined}
              onClearLogs={onClearLogs}
              maxHeightClass="max-h-[260px]"
            />
          </>
        ) : sideMonitorTab === 'JOURNAL' ? (
          <JournalPanel
            trades={trades}
            onAddTrade={onAddTrade}
            onUpdateTradeStatus={onUpdateTradeStatus}
            onDeleteTrade={onDeleteTrade}
            usdIdrRate={usdIdrRate}
            livePrice={livePrice}
            newsIntel={engine.newsIntel}
            volatilityBars={engine.recentVolatilityBars}
          />
        ) : (
          <CapitalJournalPanel
            entries={capitalEntries}
            trades={trades}
            baseBalanceIdr={engine.baseBalanceIdr}
            exnessAccount={exnessAccount}
            usdIdrRate={usdIdrRate}
            isSyncingBroker={isSyncingBroker}
            onSyncWithExness={onSyncWithExness}
            onAddEntry={onAddCapitalEntry}
            onDeleteEntry={onDeleteCapitalEntry}
            onResetLedgerKeepLearning={onResetLedgerKeepLearning}
            isResettingLedger={isResettingLedger}
            onSyncBaseBalance={onSyncBaseBalance}
            compoundingPlan={compoundingPlan}
            onSaveCompoundingPlan={onSaveCompoundingPlan}
            lotAudit={engine.lotAudit}
            adaptiveSlUsd={engine.adaptiveSlUsd}
            meja5Params={meja5Params}
          />
        )}
      </div>
    </aside>
  );
};

export const CctvMonitorPanel = React.memo(CctvMonitorPanelInner);
