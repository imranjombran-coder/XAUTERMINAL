import React, { useEffect, useState } from 'react';
import {
  Activity,
  Cctv,
  Layers,
  LineChart,
  Newspaper,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  CapitalEntry,
  CompoundingPlanConfig,
  EngineFeedData,
  ExnessAccountSummary,
  IctDmsRingSquadSnapshot,
  Meja5RiskTeamParams,
  Meja6NewsIntelSnapshot,
  OcoEngineSnapshot,
  TerminalLog,
  TradeRecord,
  XauVolatilityBar,
} from '../types/terminal';
import { formatRupiahPlain } from '../utils/storage';
import type { DeskNumber } from './PixelOfficeRoom';
import type { WallLcdMonitorId } from './office3d/officeLayout';
import type { CctvChannel } from './FloatingCctvOverlay';
import {
  WallChartInterval,
  WallStreetTradingViewPanel,
} from './wallstreet/WallStreetTradingViewPanel';
import {
  MonitorBTab,
  WallStreetPnlMonitor,
} from './wallstreet/WallStreetPnlMonitor';
import { WallStreetDeskOcoPanel } from './wallstreet/WallStreetDeskOcoPanel';
import { WallStreetNewsTapePanel } from './wallstreet/WallStreetNewsTapePanel';

export interface WallLcdExpandedOverlayProps {
  activeLcd: WallLcdMonitorId | null;
  onSelectLcd: (lcd: WallLcdMonitorId) => void;
  onClose: () => void;
  // Shared live state
  engine: OcoEngineSnapshot;
  feed: EngineFeedData;
  trades: TradeRecord[];
  capitalEntries: CapitalEntry[];
  exnessAccount: ExnessAccountSummary;
  activeRingSquad: IctDmsRingSquadSnapshot | null;
  activeWitaSession: string;
  cooldownLabel: string | null;
  // Command LCD (Engine, Kill, CCTV, Utilities)
  killSwitchActive: boolean;
  onToggleRobotEngine: () => void;
  onToggleKillSwitch: () => void;
  ocoLogCount: number;
  ictLogCount: number;
  onOpenCctvChannel: (channel: CctvChannel) => void;
  onOpenRingSquad: () => void;
  isSyncingBroker: boolean;
  onSyncWithExness: () => void;
  isReanalyzingStructure: boolean;
  onReanalyzeStructure: () => void;
  // Desks LCD
  selectedDesk: DeskNumber | null;
  isAuditorWorking: boolean;
  onSelectDesk: (desk: DeskNumber) => void;
  // Chart LCD
  wallChartInterval: WallChartInterval;
  onChangeWallChartInterval: (next: WallChartInterval) => void;
  // PnL / Journal / Capital LCD
  monitorBTab: MonitorBTab;
  onChangeMonitorBTab: (tab: MonitorBTab) => void;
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
  compoundingPlan: CompoundingPlanConfig;
  onSaveCompoundingPlan: (plan: CompoundingPlanConfig) => void;
  meja5Params: Meja5RiskTeamParams;
  meja6ExpiryMinutes: number;
  newsIntel: Meja6NewsIntelSnapshot | null;
  volatilityBars?: XauVolatilityBar[];
  isRadarBreakoutActive: boolean;
  // News LCD
  isRefreshingNews: boolean;
  onRefreshNews: () => void;
}

const LCD_TABS: Array<{
  id: WallLcdMonitorId;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'COMMAND',
    label: 'Kontrol Engine & Kill',
    shortLabel: 'Kontrol',
    icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'DESKS',
    label: 'Meja OCO 1–7',
    shortLabel: 'Meja OCO',
    icon: <Layers className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'CHART',
    label: 'Chart XAUUSD',
    shortLabel: 'Chart',
    icon: <TrendingUp className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'PNL',
    label: 'PnL · Jurnal · Kas',
    shortLabel: 'PnL/Kas',
    icon: <LineChart className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'NEWS',
    label: 'News Tape',
    shortLabel: 'News',
    icon: <Newspaper className="w-3.5 h-3.5 shrink-0" />,
  },
];

const WallLcdExpandedOverlayInner: React.FC<WallLcdExpandedOverlayProps> = ({
  activeLcd,
  onSelectLcd,
  onClose,
  engine,
  feed,
  trades,
  capitalEntries,
  exnessAccount,
  activeRingSquad,
  activeWitaSession,
  cooldownLabel,
  killSwitchActive,
  onToggleRobotEngine,
  onToggleKillSwitch,
  ocoLogCount,
  ictLogCount,
  onOpenCctvChannel,
  onOpenRingSquad,
  isSyncingBroker,
  onSyncWithExness,
  isReanalyzingStructure,
  onReanalyzeStructure,
  selectedDesk,
  isAuditorWorking,
  onSelectDesk,
  wallChartInterval,
  onChangeWallChartInterval,
  monitorBTab,
  onChangeMonitorBTab,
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
  compoundingPlan,
  onSaveCompoundingPlan,
  meja5Params,
  meja6ExpiryMinutes,
  newsIntel,
  volatilityBars,
  isRadarBreakoutActive,
  isRefreshingNews,
  onRefreshNews,
}) => {
  const [renderedLcd, setRenderedLcd] = useState<WallLcdMonitorId | null>(activeLcd);
  const [isVisible, setIsVisible] = useState<boolean>(Boolean(activeLcd));

  useEffect(() => {
    if (activeLcd) {
      setRenderedLcd(activeLcd);
      const raf = requestAnimationFrame(() => setIsVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    setIsVisible(false);
    const timer = window.setTimeout(() => {
      setRenderedLcd(null);
    }, 170);
    return () => window.clearTimeout(timer);
  }, [activeLcd]);

  if (!renderedLcd) return null;

  const effBias = engine.effectiveBias ?? engine.dmsBias ?? 'HOLD';
  const ringBias = activeRingSquad?.bias ?? 'NEUTRAL';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Layar LCD 3D Floor Diperbesar"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 bg-[#040812]/50 transition-opacity duration-150 motion-reduce:transition-none"
      style={{ opacity: isVisible ? 1 : 0 }}
    >
      {/* Translucent high-contrast glass container (solid RGBA alpha, zero backdrop-blur over WebGL for smooth FPS) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[1180px] h-[86vh] max-h-[820px] flex flex-col bg-[#0a101c]/88 border border-slate-400/45 rounded-[4px] shadow-[0_24px_72px_rgba(0,0,0,0.72)] overflow-hidden text-slate-100 transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
        style={{
          opacity: isVisible ? 1 : 0,
          transform: isVisible ? 'scale(1) translateY(0px)' : 'scale(0.97) translateY(8px)',
        }}
      >
        {/* Top Switcher Bar across all 5 3D Wall LCD Monitors + Prominent X Exit Button */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-[#0f172a]/92 border-b border-slate-500/40">
          <div
            role="tablist"
            aria-label="Pilih Layar LCD Dinding 3D"
            className="flex items-center gap-1 overflow-x-auto min-w-0"
          >
            {LCD_TABS.map((tab) => {
              const active = renderedLcd === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectLcd(tab.id)}
                  className={`h-8 px-2.5 sm:px-3 border rounded-[3px] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-500/22 text-sky-100 border-sky-400/90'
                      : 'bg-[#111927]/75 hover:bg-[#1a2538]/90 text-slate-300 hover:text-white border-slate-600/50'
                  }`}
                >
                  {tab.icon}
                  <span className="hidden md:inline">{tab.label}</span>
                  <span className="md:hidden">{tab.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup layar LCD dan kembali ke 3D Floor"
            title="Tutup & Kembali ke 3D Floor (Esc)"
            className="h-8 px-3 bg-rose-600/95 hover:bg-rose-500 text-white border border-rose-300/60 rounded-[3px] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4 shrink-0" />
            <span>Tutup</span>
          </button>
        </div>

        {/* Expanded Translucent Body Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 bg-[#080d17]/60">
          {renderedLcd === 'COMMAND' && (
            <div className="h-full flex flex-col gap-4">
              {/* Primary Action Controls: START/STOP ENGINE & KILL SWITCH */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-4 bg-[#0f172a]/82 border border-slate-500/45 rounded-[3px] flex flex-col justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-mono uppercase tracking-wider text-slate-400">
                      Kontrol Mesin Trading Otomatis
                    </div>
                    <div className="text-lg font-bold text-slate-100">
                      {engine.isWeekendWita
                        ? 'Pasar Akhir Pekan (Tutup WITA)'
                        : engine.isRunning
                          ? 'Engine Sedang Berjalan Aktif'
                          : 'Engine Dalam Kondisi Standby'}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Mengendalikan siklus eksekusi Tim OCO (Meja 1–7) dan Tim ICT-DMS Ring Squad
                      secara tersinkronisasi dengan Exness Live.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={onToggleRobotEngine}
                    className={`w-full h-11 px-4 border rounded-[3px] text-sm font-bold tracking-wide flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                      engine.isWeekendWita
                        ? 'bg-[#2a1d20]/90 text-rose-200 border-rose-500/80 hover:bg-[#3a2429]'
                        : engine.isRunning
                          ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-300'
                          : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-200'
                    }`}
                  >
                    {engine.isRunning ? (
                      <>
                        <Square className="w-4 h-4 fill-current" />
                        <span>STOP ENGINE</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        <span>{engine.isWeekendWita ? 'CLOSED (WITA)' : 'START ENGINE'}</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="p-4 bg-[#0f172a]/82 border border-rose-500/45 rounded-[3px] flex flex-col justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-mono uppercase tracking-wider text-rose-300">
                      Pengaman Darurat Eksekusi
                    </div>
                    <div className="text-lg font-bold text-slate-100">
                      {killSwitchActive ? 'KILL SWITCH SEDANG AKTIF' : 'Kill Switch Siaga (Normal)'}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Hentikan seluruh order baru secara instan saat kondisi pasar tidak normal
                      atau terjadi berita kejutan ekstrem.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={onToggleKillSwitch}
                    className={`w-full h-11 px-4 border rounded-[3px] text-sm font-bold tracking-wide flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                      killSwitchActive
                        ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-200'
                        : 'bg-rose-950/90 hover:bg-rose-600 text-rose-100 border-rose-500/80'
                    }`}
                  >
                    {killSwitchActive ? (
                      <ShieldAlert className="w-4 h-4" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" />
                    )}
                    <span>{killSwitchActive ? 'NONAKTIFKAN KILL SWITCH' : 'AKTIFKAN KILL SWITCH'}</span>
                  </button>
                </div>
              </div>

              {/* Quick Readout Strip (Readable Tabular Numbers) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono tabular-nums">
                <div className="p-3 bg-[#0f172a]/80 border border-slate-600/45 rounded-[3px]">
                  <div className="text-[11px] text-slate-400">XAUUSD Spot</div>
                  <div className="text-base font-bold text-amber-300 mt-0.5">
                    ${feed.bid.toFixed(2)} / ${feed.ask.toFixed(2)}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    Sesi {activeWitaSession} · {cooldownLabel ? `Cooldown ${cooldownLabel}` : engine.condition}
                  </div>
                </div>

                <div className="p-3 bg-[#0f172a]/80 border border-slate-600/45 rounded-[3px]">
                  <div className="text-[11px] text-slate-400">Bias Aktif (Tim OCO & ICT)</div>
                  <div
                    className={`text-base font-bold mt-0.5 ${
                      effBias === 'BULLISH'
                        ? 'text-emerald-300'
                        : effBias === 'BEARISH'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                    }`}
                  >
                    OCO {effBias} · ICT {ringBias}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    {engine.topDown
                      ? `Skor 6-TF ${engine.topDown.totalScore}/${engine.topDown.minScoreRequired}`
                      : `ADX H4 ${engine.adx14.toFixed(1)}`}
                  </div>
                </div>

                <div className="p-3 bg-[#0f172a]/80 border border-slate-600/45 rounded-[3px]">
                  <div className="text-[11px] text-slate-400">Saldo Exness Live</div>
                  <div className="text-base font-bold text-emerald-300 mt-0.5">
                    {exnessAccount.status === 'success' && exnessAccount.balance !== null
                      ? formatRupiahPlain(exnessAccount.balance)
                      : 'Standby / Belum Sync'}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    Posisi Aktif: {engine.openPositions.length} · Pending: {engine.pendingOrders.length}
                  </div>
                </div>

                <div className="p-3 bg-[#0f172a]/80 border border-slate-600/45 rounded-[3px]">
                  <div className="text-[11px] text-slate-400">Status ICT-DMS Ring Squad</div>
                  <div className="text-base font-bold text-cyan-300 mt-0.5">
                    {activeRingSquad?.enabled ? `AKTIF (${ringBias})` : 'NONAKTIF'}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    {activeRingSquad?.activeTrade
                      ? activeRingSquad.activeTrade.beApplied
                        ? `BE Aktif @ $${activeRingSquad.activeTrade.entryPrice.toFixed(2)}`
                        : `Trade ${activeRingSquad.activeTrade.direction} Aktif`
                      : 'Terisolasi dari Meja 2/3 OCO'}
                  </div>
                </div>
              </div>

              {/* Dual CCTV & Tactical Utility Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCctvChannel('OCO');
                  }}
                  className="h-10 px-3 bg-[#0f172a]/85 hover:bg-sky-500/20 border border-sky-400/60 rounded-[3px] text-xs font-bold font-mono text-sky-200 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Cctv className="w-4 h-4 shrink-0" />
                  <span>CCTV OCO ({ocoLogCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCctvChannel('ICT');
                  }}
                  className="h-10 px-3 bg-[#0f172a]/85 hover:bg-cyan-500/20 border border-cyan-400/60 rounded-[3px] text-xs font-bold font-mono text-cyan-200 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Cctv className="w-4 h-4 shrink-0" />
                  <span>CCTV ICT ({ictLogCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenRingSquad();
                  }}
                  className="h-10 px-3 bg-[#0f172a]/85 hover:bg-[#1c2940] border border-slate-500/60 rounded-[3px] text-xs font-semibold text-slate-100 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Users className="w-4 h-4 text-cyan-300 shrink-0" />
                  <span>Detail Tim ICT</span>
                </button>

                <button
                  type="button"
                  onClick={onSyncWithExness}
                  disabled={isSyncingBroker}
                  className="h-10 px-3 bg-[#0f172a]/85 hover:bg-[#1c2940] disabled:opacity-60 border border-slate-500/60 rounded-[3px] text-xs font-semibold text-slate-100 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 text-emerald-300 shrink-0 ${isSyncingBroker ? 'animate-spin' : ''}`} />
                  <span>Sync Exness</span>
                </button>

                <button
                  type="button"
                  onClick={onReanalyzeStructure}
                  disabled={isReanalyzingStructure}
                  className="h-10 px-3 bg-[#0f172a]/85 hover:bg-[#1c2940] disabled:opacity-60 border border-slate-500/60 rounded-[3px] text-xs font-semibold text-slate-100 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Activity className={`w-4 h-4 text-amber-300 shrink-0 ${isReanalyzingStructure ? 'animate-spin' : ''}`} />
                  <span>Reanalisa Struktur</span>
                </button>
              </div>
            </div>
          )}

          {renderedLcd === 'DESKS' && (
            <div className="h-full flex flex-col gap-3">
              <WallStreetDeskOcoPanel
                engine={engine}
                selectedDesk={selectedDesk}
                isAuditorWorking={isAuditorWorking}
                onSelectDesk={(desk) => {
                  onClose();
                  onSelectDesk(desk);
                }}
                className="flex-1 bg-[#0d1422]/80 border-slate-500/45"
              />
            </div>
          )}

          {renderedLcd === 'CHART' && (
            <WallStreetTradingViewPanel
              interval={wallChartInterval}
              onChangeInterval={onChangeWallChartInterval}
              livePrice={feed.xauusd}
              priceChange={feed.xauusdChange}
              className="w-full h-full bg-[#0d1422]/80 border-slate-500/45"
            />
          )}

          {renderedLcd === 'PNL' && (
            <WallStreetPnlMonitor
              activeTab={monitorBTab}
              onChangeTab={onChangeMonitorBTab}
              engine={engine}
              trades={trades}
              capitalEntries={capitalEntries}
              exnessAccount={exnessAccount}
              usdIdrRate={feed.usdIdr}
              livePrice={feed.xauusd}
              logs={logs}
              onClearLogs={onClearLogs}
              onAddTrade={onAddTrade}
              onUpdateTradeStatus={onUpdateTradeStatus}
              onDeleteTrade={onDeleteTrade}
              onAddCapitalEntry={onAddCapitalEntry}
              onDeleteCapitalEntry={onDeleteCapitalEntry}
              onResetLedgerKeepLearning={onResetLedgerKeepLearning}
              isResettingLedger={isResettingLedger}
              onSyncBaseBalance={onSyncBaseBalance}
              onSyncWithExness={onSyncWithExness}
              isSyncingBroker={isSyncingBroker}
              compoundingPlan={compoundingPlan}
              onSaveCompoundingPlan={onSaveCompoundingPlan}
              meja5Params={meja5Params}
              meja6ExpiryMinutes={meja6ExpiryMinutes}
              newsIntel={newsIntel}
              volatilityBars={volatilityBars}
              isRadarBreakoutActive={isRadarBreakoutActive}
              onExpand={onClose}
              className="w-full h-full bg-[#0d1422]/80 border-slate-500/45"
            />
          )}

          {renderedLcd === 'NEWS' && (
            <WallStreetNewsTapePanel
              newsIntel={newsIntel}
              isRefreshingNews={isRefreshingNews}
              onRefreshNews={onRefreshNews}
              logs={logs}
              onClearLogs={onClearLogs}
              className="w-full h-full bg-[#0d1422]/80 border-slate-500/45"
            />
          )}
        </div>
      </div>
    </div>
  );
};

export const WallLcdExpandedOverlay = React.memo(WallLcdExpandedOverlayInner);
