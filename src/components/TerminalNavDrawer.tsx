import React, { useEffect } from 'react';
import {
  ChevronRight,
  Eye,
  EyeOff,
  HardDrive,
  Key,
  Layers,
  LineChart,
  Newspaper,
  RefreshCw,
  SlidersHorizontal,
  TrendingUp,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { IctDmsRingSquadSnapshot, OcoEngineSnapshot } from '../types/terminal';
import type { DeskMeta, DeskNumber } from './PixelOfficeRoom';
import type { WallLcdMonitorId } from './office3d/officeLayout';
import { WallStreetAmbiencePlayer } from './WallStreetAmbiencePlayer';

interface HamburgerButtonProps {
  isOpen: boolean;
  onToggle: () => void;
  className?: string;
}

/** Smooth 3-bar Hamburger (☰) <-> Cross (✕) toggle using strictly transform & opacity */
export const HamburgerButton: React.FC<HamburgerButtonProps> = ({
  isOpen,
  onToggle,
  className = '',
}) => {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isOpen ? 'Tutup menu navigasi terminal' : 'Buka menu navigasi terminal'}
      aria-expanded={isOpen}
      title={isOpen ? 'Tutup Menu (Esc)' : 'Menu Wall, Meja & Kontrol'}
      className={`relative flex items-center justify-center w-9 h-8 rounded-[3px] border cursor-pointer shrink-0 transition-colors ${
        isOpen
          ? 'bg-[#2a364a] border-sky-400/80 text-sky-200'
          : 'bg-[#18202c] hover:bg-[#222d3f] border-[#394659] hover:border-slate-400 text-slate-100'
      } ${className}`}
    >
      <span className="relative w-4 h-3.5 block" aria-hidden="true">
        <span
          className="terminal-hamburger-bar absolute left-0 top-0 w-4 h-[2px] rounded-[1px] bg-current origin-center"
          style={{
            transform: isOpen ? 'translateY(6px) rotate(45deg)' : 'translateY(0px) rotate(0deg)',
          }}
        />
        <span
          className="terminal-hamburger-bar absolute left-0 top-[6px] w-4 h-[2px] rounded-[1px] bg-current origin-center"
          style={{
            opacity: isOpen ? 0 : 1,
            transform: isOpen ? 'scaleX(0.25)' : 'scaleX(1)',
          }}
        />
        <span
          className="terminal-hamburger-bar absolute left-0 top-[12px] w-4 h-[2px] rounded-[1px] bg-current origin-center"
          style={{
            transform: isOpen ? 'translateY(-6px) rotate(-45deg)' : 'translateY(0px) rotate(0deg)',
          }}
        />
      </span>
    </button>
  );
};

export interface TerminalNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeWallLcd: WallLcdMonitorId | null;
  onOpenWallLcd: (lcd: WallLcdMonitorId) => void;
  show3dLabels: boolean;
  onToggle3dLabels: () => void;
  desksMeta: DeskMeta[];
  selectedDesk: DeskNumber | null;
  onSelectDesk: (desk: DeskNumber) => void;
  engineSnapshot: OcoEngineSnapshot;
  isAuditorWorking: boolean;
  activeRingSquad: IctDmsRingSquadSnapshot | null;
  selectedRingAgent: number | null;
  onOpenRingSquad: () => void;
  lastLocalSavedAt: string | null;
  onOpenBackupSettings: () => void;
  isExnessConfigured: boolean;
  exnessAccountId: string;
  onOpenSettings: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  isSyncingBroker: boolean;
  onSyncBroker: () => void;
  isReanalyzingStructure: boolean;
  onReanalyzeStructure: () => void;
}

/** Right Slide-In Animated Terminal Drawer (transform & opacity only, zero backdrop-blur over WebGL) */
export const TerminalNavDrawer: React.FC<TerminalNavDrawerProps> = ({
  isOpen,
  onClose,
  activeWallLcd,
  onOpenWallLcd,
  show3dLabels,
  onToggle3dLabels,
  desksMeta,
  selectedDesk,
  onSelectDesk,
  engineSnapshot,
  isAuditorWorking,
  activeRingSquad,
  selectedRingAgent,
  onOpenRingSquad,
  lastLocalSavedAt,
  onOpenBackupSettings,
  isExnessConfigured,
  exnessAccountId,
  onOpenSettings,
  isMuted,
  onToggleMute,
  isSyncingBroker,
  onSyncBroker,
  isReanalyzingStructure,
  onReanalyzeStructure,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isOpen, onClose]);

  const staggerStyle = (index: number): React.CSSProperties => ({
    opacity: isOpen ? 1 : 0,
    transform: isOpen ? 'translateX(0px)' : 'translateX(18px)',
    transitionDelay: isOpen ? `${55 + index * 26}ms` : '0ms',
  });

  const wallLcdShortcuts: Array<{
    id: WallLcdMonitorId;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'COMMAND',
      label: 'LCD 1 · Kontrol Engine & Kill',
      desc: 'Start/Stop Engine, Kill Switch & CCTV',
      icon: <SlidersHorizontal className="w-4 h-4" />,
    },
    {
      id: 'DESKS',
      label: 'LCD 2 · Meja OCO 1–7',
      desc: 'Bias 6-TF, level OCO & status meja',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'CHART',
      label: 'LCD 3 · Chart XAUUSD',
      desc: 'Grafik TradingView M1–H4 interaktif',
      icon: <TrendingUp className="w-4 h-4" />,
    },
    {
      id: 'PNL',
      label: 'LCD 4 · PnL, Jurnal & Kas',
      desc: 'Ekuitas live, jurnal trading & buku kas IDR',
      icon: <LineChart className="w-4 h-4" />,
    },
    {
      id: 'NEWS',
      label: 'LCD 5 · News Tape',
      desc: 'Kalender ForexFactory & volatilitas sesi',
      icon: <Newspaper className="w-4 h-4" />,
    },
  ];

  let itemIdx = 0;

  return (
    <div
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-50 ${isOpen ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      {/* Soft dark scrim backdrop (solid alpha, zero backdrop-filter over WebGL canvas) */}
      <div
        onClick={onClose}
        className="terminal-drawer-backdrop absolute inset-0 bg-slate-950/60"
        style={{ opacity: isOpen ? 1 : 0 }}
      />

      {/* Right Slide-In Navigation Drawer */}
      <aside
        role="dialog"
        aria-label="Menu Navigasi & Kontrol Terminal"
        className="terminal-drawer-panel absolute top-0 right-0 bottom-0 w-[328px] sm:w-[364px] max-w-[92vw] bg-[#141b26] border-l border-[#394659] shadow-[-16px_0_40px_rgba(0,0,0,0.65)] flex flex-col"
        style={{
          transform: isOpen ? 'translateX(0%)' : 'translateX(100%)',
          opacity: isOpen ? 1 : 0.4,
        }}
      >
        {/* Drawer Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-3 bg-[#1d2534] border-b border-[#394659]">
          <div>
            <div className="text-xs font-bold tracking-wider uppercase text-slate-100">
              Menu Terminal 3D
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              5 Layar LCD · 7 Meja · Ring Squad · Utilitas
            </div>
          </div>
          <HamburgerButton isOpen={isOpen} onToggle={onClose} />
        </div>

        {/* Scrollable Staggered Sections */}
        <div className="flex-1 overflow-y-auto ai-drawer-scroll px-4 py-3.5 space-y-5">
          {/* Section 1: 5 Layar LCD Dinding 3D Floor */}
          <section className="space-y-2">
            <div
              className="terminal-drawer-item text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400"
              style={staggerStyle(itemIdx++)}
            >
              5 Layar LCD Dinding 3D Floor
            </div>
            <div className="space-y-1.5">
              {wallLcdShortcuts.map((lcd) => {
                const active = activeWallLcd === lcd.id;
                const idx = itemIdx++;
                return (
                  <button
                    key={lcd.id}
                    type="button"
                    onClick={() => {
                      onOpenWallLcd(lcd.id);
                      onClose();
                    }}
                    style={staggerStyle(idx)}
                    className={`terminal-drawer-item w-full flex items-center justify-between gap-3 px-3 py-2 rounded-[3px] border text-left cursor-pointer ${
                      active
                        ? 'bg-[#223149] border-sky-400/80 text-sky-200'
                        : 'bg-[#18202c] hover:bg-[#1f2a3b] border-[#2e3a4d] hover:border-slate-500 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={active ? 'text-sky-300' : 'text-slate-400'}>
                        {lcd.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold leading-tight">{lcd.label}</div>
                        <div className="text-[11px] text-slate-400 truncate">{lcd.desc}</div>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-[2px] border shrink-0 ${
                        active
                          ? 'bg-sky-400/20 border-sky-400/70 text-sky-200'
                          : 'bg-slate-900/60 border-slate-700 text-slate-400'
                      }`}
                    >
                      {active ? 'AKTIF' : 'PILIH'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 2: Tampilan Label 3D */}
          <section className="space-y-2">
            <div
              className="terminal-drawer-item text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400"
              style={staggerStyle(itemIdx++)}
            >
              Tampilan 3D Floor
            </div>
            <button
              type="button"
              onClick={onToggle3dLabels}
              style={staggerStyle(itemIdx++)}
              className={`terminal-drawer-item w-full flex items-center justify-between gap-3 px-3 py-2 rounded-[3px] border text-left cursor-pointer ${
                show3dLabels
                  ? 'bg-[#1a2738] border-cyan-500/60 text-cyan-100'
                  : 'bg-[#18202c] hover:bg-[#1f2a3b] border-[#2e3a4d] text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {show3dLabels ? (
                  <Eye className="w-4 h-4 text-cyan-300 shrink-0" />
                ) : (
                  <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight">Label Agen & Zona 3D</div>
                  <div className="text-[11px] text-slate-400">
                    {show3dLabels ? 'Ringkas aktif · klik untuk sembunyikan' : 'Tersembunyi · tampilan 3D bersih'}
                  </div>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-[2px] border shrink-0 ${
                  show3dLabels
                    ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200'
                    : 'bg-slate-900/70 border-slate-700 text-slate-400'
                }`}
              >
                {show3dLabels ? 'TAMPIL' : 'SEMBUNYI'}
              </span>
            </button>
          </section>

          {/* Section 3: Pintasan Tim & 7 Meja */}
          <section className="space-y-2">
            <div
              className="terminal-drawer-item text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400"
              style={staggerStyle(itemIdx++)}
            >
              Pintasan Tim &amp; 7 Meja
            </div>

            {/* ICT-DMS Ring Squad Shortcut */}
            <button
              type="button"
              onClick={() => {
                onOpenRingSquad();
                onClose();
              }}
              style={staggerStyle(itemIdx++)}
              className={`terminal-drawer-item w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-[3px] border text-left cursor-pointer ${
                selectedRingAgent !== null
                  ? 'bg-[#18313b] border-cyan-400/80 text-cyan-100'
                  : 'bg-[#18202c] hover:bg-[#1f2a3b] border-[#2e3a4d] hover:border-cyan-500/60 text-slate-100'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Users className="w-4 h-4 text-cyan-300 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight">ICT-DMS Ring Squad</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    6 Agent M15 · VETO AI Indikator
                  </div>
                </div>
              </div>
              <span
                className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-[2px] border shrink-0 ${
                  !activeRingSquad?.enabled
                    ? 'bg-slate-900 border-slate-700 text-slate-400'
                    : activeRingSquad.bias === 'BUY'
                      ? 'bg-emerald-950/90 border-emerald-500/70 text-emerald-300'
                      : activeRingSquad.bias === 'SELL'
                        ? 'bg-rose-950/90 border-rose-500/70 text-rose-300'
                        : 'bg-slate-900 border-cyan-500/60 text-cyan-300'
                }`}
              >
                {activeRingSquad?.enabled ? activeRingSquad.bias : 'OFF'}
              </span>
            </button>

            {/* 7-Desk Grid */}
            <div className="grid grid-cols-1 gap-1">
              {desksMeta.map((dm) => {
                const active = selectedDesk === dm.id;
                const executing =
                  (dm.id === 7 && isAuditorWorking) ||
                  (engineSnapshot.isRunning && engineSnapshot.activeDesk === dm.id);
                const idx = itemIdx++;
                return (
                  <button
                    key={dm.id}
                    type="button"
                    onClick={() => {
                      onSelectDesk(dm.id);
                      onClose();
                    }}
                    style={staggerStyle(idx)}
                    className={`terminal-drawer-item w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-[3px] border text-left cursor-pointer ${
                      active
                        ? 'bg-[#26231a] border-amber-400/80 text-amber-200'
                        : executing
                          ? 'bg-[#172838] border-sky-400/70 text-sky-200'
                          : 'bg-[#18202c] hover:bg-[#1f2a3b] border-[#293548] hover:border-slate-500 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-[1px] shrink-0"
                        style={{ backgroundColor: dm.accentHex }}
                      />
                      <span className="font-mono text-xs font-bold shrink-0">{dm.shortTag}</span>
                      <span className="text-[11px] text-slate-400 truncate">{dm.subtitle}</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 4: Kontrol & Utilitas Tambahan */}
          <section className="space-y-2 pb-2">
            <div
              className="terminal-drawer-item text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400"
              style={staggerStyle(itemIdx++)}
            >
              Kontrol &amp; Utilitas
            </div>

            <div className="space-y-1.5">
              {/* Local Storage Backup & Restore */}
              <button
                type="button"
                onClick={() => {
                  onOpenBackupSettings();
                  onClose();
                }}
                style={staggerStyle(itemIdx++)}
                className="terminal-drawer-item w-full flex items-center justify-between gap-2 px-3 py-2 bg-[#142026] hover:bg-[#1a2b33] border border-emerald-500/45 rounded-[3px] text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <HardDrive className="w-4 h-4 text-emerald-300 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-emerald-200 whitespace-nowrap truncate">
                      💾 Saved Locally (Firefox)
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 truncate">
                      {lastLocalSavedAt
                        ? `Simpan terakhir ${new Date(lastLocalSavedAt).toLocaleTimeString('id-ID')} · Backup JSON`
                        : 'Klik untuk Download / Restore Backup JSON'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              {/* Exness Settings */}
              <button
                type="button"
                onClick={() => {
                  onOpenSettings();
                  onClose();
                }}
                style={staggerStyle(itemIdx++)}
                className={`terminal-drawer-item w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[3px] border text-left cursor-pointer ${
                  isExnessConfigured
                    ? 'bg-[#18202c] hover:bg-[#1f2a3b] border-[#2e3a4d] text-slate-200'
                    : 'bg-[#2a2417] hover:bg-[#352d1d] border-amber-500/70 text-amber-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Key className="w-4 h-4 text-amber-300 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">Pengaturan Exness API</div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {isExnessConfigured ? `Akun #${exnessAccountId}` : 'Belum dikonfigurasi'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              {/* Quick Sync & Re-Analyze */}
              <div
                style={staggerStyle(itemIdx++)}
                className="terminal-drawer-item grid grid-cols-2 gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSyncBroker();
                  }}
                  disabled={isSyncingBroker}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 bg-[#18202c] hover:bg-[#1f2a3b] disabled:opacity-50 border border-[#2e3a4d] rounded-[3px] text-xs font-semibold text-slate-200 cursor-pointer transition-colors"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isSyncingBroker ? 'animate-spin text-sky-300' : 'text-slate-400'}`}
                  />
                  <span>Sync Exness</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onReanalyzeStructure();
                  }}
                  disabled={isReanalyzingStructure}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 bg-[#18202c] hover:bg-[#1f2a3b] disabled:opacity-50 border border-[#2e3a4d] rounded-[3px] text-xs font-semibold text-slate-200 cursor-pointer transition-colors"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      isReanalyzingStructure ? 'animate-spin text-amber-300' : 'text-slate-400'
                    }`}
                  />
                  <span>Re-Scan 6-TF</span>
                </button>
              </div>

              {/* Wall Street Floor Dynamic Ambience Player */}
              <div
                style={staggerStyle(itemIdx++)}
                className="terminal-drawer-item"
              >
                <WallStreetAmbiencePlayer
                  telemetry={{
                    activeSession: engineSnapshot.activeSession,
                    isRunning: engineSnapshot.isRunning,
                    isWeekend: engineSnapshot.isWeekendWita,
                    isMeetingActive: engineSnapshot.condition === 'PAUSED_MEETING',
                    adx14: engineSnapshot.adx14,
                    openPositionsCount: engineSnapshot.openPositions.length,
                    pendingOrdersCount: engineSnapshot.pendingOrders.length,
                    ringSquadEnabled: Boolean(activeRingSquad?.enabled),
                  }}
                />
              </div>

              {/* Trading SFX Sound Effects Toggle */}
              <button
                type="button"
                onClick={onToggleMute}
                style={staggerStyle(itemIdx++)}
                className={`terminal-drawer-item w-full flex items-center justify-between gap-2 px-3 py-2 border rounded-[3px] text-left cursor-pointer transition-colors ${
                  isMuted
                    ? 'bg-[#2a1b1f] text-rose-200 border-rose-500/60 hover:bg-[#382127]'
                    : 'bg-[#18202c] hover:bg-[#1f2a3b] text-slate-200 border-[#2e3a4d]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 text-rose-400 shrink-0" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-emerald-300 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold leading-tight">Efek Suara Trading (SFX)</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {isMuted ? 'Notifikasi audio order dimatikan' : 'Radar, Ka-Ching, Swoosh & Bel aktif'}
                    </div>
                  </div>
                </div>
                <span
                  className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-[2px] border shrink-0 ${
                    isMuted
                      ? 'bg-rose-950/90 border-rose-500/70 text-rose-300'
                      : 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                  }`}
                >
                  {isMuted ? 'OFF' : 'ON'}
                </span>
              </button>
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
};
