import React, { useMemo } from 'react';
import {
  BookOpen,
  Landmark,
  LineChart,
  Maximize2,
} from 'lucide-react';
import {
  CapitalEntry,
  CompoundingPlanConfig,
  ExnessAccountSummary,
  Meja5RiskTeamParams,
  Meja6NewsIntelSnapshot,
  OcoEngineSnapshot,
  TerminalLog,
  TradeRecord,
  XauVolatilityBar,
} from '../../types/terminal';
import { formatRupiahPlain, formatSignedRupiah } from '../../utils/storage';
import { JournalPanel } from '../JournalPanel';
import { CapitalJournalPanel } from '../CapitalJournalPanel';

export type MonitorBTab = 'PNL' | 'JOURNAL' | 'CAPITAL';

interface WallStreetPnlMonitorProps {
  activeTab: MonitorBTab;
  onChangeTab: (tab: MonitorBTab) => void;
  engine: OcoEngineSnapshot;
  trades: TradeRecord[];
  capitalEntries: CapitalEntry[];
  exnessAccount: ExnessAccountSummary;
  usdIdrRate: number;
  livePrice: number;
  logs: TerminalLog[];
  onClearLogs: () => void;
  onAddTrade: (trade: TradeRecord) => void;
  onUpdateTradeStatus: (
    id: string,
    status: 'PENDING' | 'PENDING ORDER' | 'ACTIVE' | 'OPEN' | 'WIN' | 'LOSS' | 'BE',
    pnlIdr?: number
  ) => void;
  onDeleteTrade: (id: string) => void;
  onAddCapitalEntry: (entry: CapitalEntry) => void;
  onDeleteCapitalEntry: (id: string) => void;
  onResetLedgerKeepLearning: () => void;
  isResettingLedger: boolean;
  onSyncBaseBalance: (newBaseIdr: number) => void;
  onSyncWithExness: () => void;
  isSyncingBroker: boolean;
  compoundingPlan: CompoundingPlanConfig;
  onSaveCompoundingPlan: (plan: CompoundingPlanConfig) => void;
  meja5Params: Meja5RiskTeamParams;
  meja6ExpiryMinutes: number;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  volatilityBars?: XauVolatilityBar[];
  isRadarBreakoutActive: boolean;
  onExpand: () => void;
  className?: string;
}

const WallStreetPnlMonitorInner: React.FC<WallStreetPnlMonitorProps> = ({
  activeTab,
  onChangeTab,
  engine,
  trades,
  capitalEntries,
  exnessAccount,
  usdIdrRate,
  livePrice,
  logs,
  onClearLogs,
  onAddTrade,
  onUpdateTradeStatus,
  onDeleteTrade,
  onAddCapitalEntry,
  onDeleteCapitalEntry,
  onResetLedgerKeepLearning,
  isResettingLedger,
  onSyncBaseBalance,
  onSyncWithExness,
  isSyncingBroker,
  compoundingPlan,
  onSaveCompoundingPlan,
  meja5Params,
  meja6ExpiryMinutes,
  newsIntel,
  volatilityBars,
  isRadarBreakoutActive,
  onExpand,
  className = '',
}) => {
  const rate = usdIdrRate || 15_850;
  const activeCurrency = (
    exnessAccount?.currency ||
    engine.lotAudit?.rawExnessCurrency ||
    'IDR'
  ).toUpperCase();

  const pnlStats = useMemo(() => {
    const closed = trades
      .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
      .slice()
      .reverse();

    let wins = 0;
    let losses = 0;
    let bes = 0;
    let realizedIdr = 0;
    const base = engine.baseBalanceIdr || 0;
    const points: number[] = [base];
    let running = base;

    for (const t of closed) {
      const val = Number(t.pnlIdr) || 0;
      realizedIdr += val;
      running += val;
      points.push(running);
      if (t.status === 'WIN') wins += 1;
      else if (t.status === 'LOSS') losses += 1;
      else bes += 1;
    }

    const floatingRaw = engine.openPositions.reduce(
      (sum, pos) => sum + (Number(pos.profit ?? pos.profitUsd ?? 0) || 0),
      0
    );
    const floatingIdr =
      activeCurrency === 'USD'
        ? Math.round(floatingRaw * rate)
        : activeCurrency === 'USC' || activeCurrency === 'CENT'
          ? Math.round((floatingRaw / 100) * rate)
          : Math.round(floatingRaw);

    if (engine.openPositions.length > 0) {
      points.push(running + floatingIdr);
    }
    if (points.length === 1) {
      points.push(running);
    }

    const minEq = Math.min(...points);
    const maxEq = Math.max(...points);
    const span = Math.max(1, maxEq - minEq);
    const svgW = 460;
    const svgH = 108;
    const padY = 10;

    const coords = points.map((v, i) => {
      const x = (i / Math.max(1, points.length - 1)) * svgW;
      const y = svgH - padY - ((v - minEq) / span) * (svgH - padY * 2);
      return { x, y };
    });

    const linePath = coords
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${svgW} ${svgH} L 0 ${svgH} Z`;
    const lastPt = coords[coords.length - 1];

    const decided = wins + losses;
    const winRate = decided > 0 ? Math.round((wins / decided) * 100) : 0;

    return {
      closedCount: closed.length,
      wins,
      losses,
      bes,
      winRate,
      realizedIdr,
      realizedUsd: realizedIdr / rate,
      floatingIdr,
      floatingUsd: floatingIdr / rate,
      equityIdr: running + floatingIdr,
      minEq,
      maxEq,
      svgW,
      svgH,
      linePath,
      areaPath,
      lastPt,
    };
  }, [trades, engine.baseBalanceIdr, engine.openPositions, activeCurrency, rate]);

  return (
    <section
      aria-label="Monitor PnL, Kurva Ekuitas, Posisi Terbuka, Jurnal dan Buku Kas"
      className={`flex flex-col bg-[#11161f] border rounded-[3px] overflow-hidden min-h-0 transition-colors ${
        isRadarBreakoutActive ? 'border-sky-400' : 'border-[#394659]'
      } ${className}`}
    >
      {/* Monitor B Bezel Header */}
      <div className="shrink-0 bg-[#18202c] border-b border-[#2e3a4a] px-3 py-1.5 flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Tab Monitor PnL dan Pembukuan"
          className="flex items-center gap-1 overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'PNL'}
            onClick={() => onChangeTab('PNL')}
            className={`flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-[2px] whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === 'PNL'
                ? 'bg-[#252e3c] text-amber-300 border border-[#475569]'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <LineChart className="w-3.5 h-3.5" />
            <span>PnL &amp; Ekuitas</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'JOURNAL'}
            onClick={() => onChangeTab('JOURNAL')}
            className={`flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-[2px] whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === 'JOURNAL'
                ? 'bg-[#252e3c] text-sky-300 border border-[#475569]'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Jurnal ({trades.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'CAPITAL'}
            onClick={() => onChangeTab('CAPITAL')}
            className={`flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-[2px] whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === 'CAPITAL'
                ? 'bg-[#252e3c] text-emerald-300 border border-[#475569]'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            <span>Buku Kas</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onExpand}
          title="Perbesar Panel Fokus"
          aria-label="Perbesar Panel Fokus"
          className="p-1 bg-[#11161f] hover:bg-[#252e3c] border border-[#394659] rounded-[2px] text-slate-300 hover:text-sky-300 transition-colors cursor-pointer shrink-0"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Monitor Body */}
      <div className="flex-1 min-h-0 overflow-y-auto ai-drawer-scroll">
        {activeTab === 'PNL' ? (
          <div className="p-3 space-y-2.5 tabular-nums">
            {/* 4-Column Flat Metric Strip (Single Hairline Grid) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#2e3a4a] bg-[#151c27] divide-y sm:divide-y-0 sm:divide-x divide-[#2e3a4a]">
              <div className="px-2.5 py-2">
                <div className="text-[11px] text-slate-400 font-medium">Realized PnL</div>
                <div
                  className={`font-mono text-sm font-bold mt-0.5 truncate ${
                    pnlStats.realizedIdr >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {formatSignedRupiah(pnlStats.realizedIdr)}
                </div>
                <div className="font-mono text-[10px] text-slate-400">
                  {pnlStats.realizedUsd >= 0 ? '+' : '-'}${Math.abs(pnlStats.realizedUsd).toFixed(2)}
                </div>
              </div>

              <div className="px-2.5 py-2">
                <div className="text-[11px] text-slate-400 font-medium">Floating PnL</div>
                <div
                  className={`font-mono text-sm font-bold mt-0.5 truncate ${
                    pnlStats.floatingIdr >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {formatSignedRupiah(pnlStats.floatingIdr)}
                </div>
                <div className="font-mono text-[10px] text-slate-400">
                  {engine.openPositions.length} posisi terbuka
                </div>
              </div>

              <div className="px-2.5 py-2">
                <div className="text-[11px] text-slate-400 font-medium">Win Rate</div>
                <div className="font-mono text-sm font-bold text-sky-300 mt-0.5">
                  {pnlStats.winRate}% ({pnlStats.closedCount}T)
                </div>
                <div className="font-mono text-[10px] text-slate-400">
                  <span className="text-emerald-300">W:{pnlStats.wins}</span> ·{' '}
                  <span className="text-amber-300">B:{pnlStats.bes}</span> ·{' '}
                  <span className="text-rose-300">L:{pnlStats.losses}</span>
                </div>
              </div>

              <div className="px-2.5 py-2">
                <div className="text-[11px] text-slate-400 font-medium">Modal Dasar</div>
                <div className="font-mono text-sm font-bold text-amber-300 mt-0.5 truncate">
                  {formatRupiahPlain(engine.baseBalanceIdr)}
                </div>
                <div className="font-mono text-[10px] text-slate-400 truncate">
                  Eq {formatRupiahPlain(pnlStats.equityIdr)}
                </div>
              </div>
            </div>

            {/* Equity Curve Sparkline */}
            <div className="border border-[#2e3a4a] bg-[#0e131b] px-2.5 py-2">
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="font-medium text-slate-300">
                  Kurva Ekuitas ({pnlStats.closedCount} trade tertutup)
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  Min {formatRupiahPlain(pnlStats.minEq)} · Max {formatRupiahPlain(pnlStats.maxEq)}
                </span>
              </div>
              <div className="w-full h-24">
                <svg
                  viewBox={`0 0 ${pnlStats.svgW} ${pnlStats.svgH}`}
                  preserveAspectRatio="none"
                  className="w-full h-full overflow-visible"
                >
                  <defs>
                    <linearGradient id="wsEquityGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={pnlStats.realizedIdr >= 0 ? '#10b981' : '#ef4444'}
                        stopOpacity="0.32"
                      />
                      <stop
                        offset="100%"
                        stopColor={pnlStats.realizedIdr >= 0 ? '#10b981' : '#ef4444'}
                        stopOpacity="0.02"
                      />
                    </linearGradient>
                  </defs>
                  {[24, 54, 84].map((gy) => (
                    <line
                      key={gy}
                      x1="0"
                      y1={gy}
                      x2={pnlStats.svgW}
                      y2={gy}
                      stroke="#253041"
                      strokeDasharray="3 4"
                      strokeWidth="1"
                    />
                  ))}
                  <path d={pnlStats.areaPath} fill="url(#wsEquityGrad)" />
                  <path
                    d={pnlStats.linePath}
                    fill="none"
                    stroke={pnlStats.realizedIdr >= 0 ? '#34d399' : '#f87171'}
                    strokeWidth="2"
                  />
                  {pnlStats.lastPt && (
                    <circle
                      cx={pnlStats.lastPt.x}
                      cy={pnlStats.lastPt.y}
                      r="3.5"
                      fill={pnlStats.realizedIdr >= 0 ? '#a7f3d0' : '#fecdd3'}
                    />
                  )}
                </svg>
              </div>
            </div>

            {/* Live Open Positions & Active Pending OCO Orders */}
            <div className="border border-[#2e3a4a] bg-[#151c27]">
              <div className="px-2.5 py-1.5 border-b border-[#2e3a4a] flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-200">
                  Posisi Terbuka &amp; Pending OCO
                </span>
                <span className="font-mono text-slate-400">
                  {engine.openPositions.length} Open · {engine.pendingOrders.length} Pending
                </span>
              </div>

              {engine.openPositions.length === 0 && engine.pendingOrders.length === 0 ? (
                <div className="px-2.5 py-2.5 text-xs text-slate-400">
                  Belum ada posisi terbuka atau order OCO tertunda saat ini.
                </div>
              ) : (
                <div className="divide-y divide-[#253041] font-mono text-[11px]">
                  {engine.openPositions.map((pos, idx) => {
                    const pVal = Number(pos.profit ?? pos.profitUsd ?? 0);
                    const isBuy = pos.direction === 'BUY';
                    return (
                      <div
                        key={pos.id || `open-${idx}`}
                        className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`font-bold ${
                              isBuy ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {isBuy ? 'BUY' : 'SELL'}
                          </span>
                          <span className="text-slate-200">
                            {Number(pos.volume || engine.lotSize).toFixed(2)} lot
                          </span>
                          <span className="text-slate-400 truncate">
                            @ ${Number(pos.openPrice || livePrice).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {pos.sl ? (
                            <span className="text-slate-400">SL ${Number(pos.sl).toFixed(2)}</span>
                          ) : null}
                          <span
                            className={`font-bold ${
                              pVal >= 0 ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {pVal >= 0 ? '+' : ''}
                            {pVal.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {engine.pendingOrders.map((ord, idx) => (
                    <div
                      key={ord.id || `pend-${idx}`}
                      className="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-[#11161f]/60"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-bold text-sky-300">
                          {ord.orderType.replace('_', ' ')}
                        </span>
                        <span className="text-slate-300">
                          {Number(ord.volume || engine.lotSize).toFixed(2)} lot
                        </span>
                      </div>
                      <span className="text-amber-300 shrink-0">
                        Trigger ${Number(ord.price || 0).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : activeTab === 'JOURNAL' ? (
          <div className="p-2.5">
            <JournalPanel
              trades={trades}
              onAddTrade={onAddTrade}
              onUpdateTradeStatus={onUpdateTradeStatus}
              onDeleteTrade={onDeleteTrade}
              usdIdrRate={usdIdrRate}
              livePrice={livePrice}
              newsIntel={newsIntel ?? engine.newsIntel}
              volatilityBars={volatilityBars ?? engine.recentVolatilityBars}
            />
          </div>
        ) : activeTab === 'CAPITAL' ? (
          <div className="p-2.5">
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
          </div>
        ) : null}
      </div>
    </section>
  );
};

export const WallStreetPnlMonitor = React.memo(WallStreetPnlMonitorInner);
