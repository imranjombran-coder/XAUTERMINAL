import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import {
  AuditorDeliveryEvent,
  AuditorDeliveryStop,
  DualSessionTargetSnapshot,
  EngineFeedData,
  FlipVetoEvent,
  IctDmsRingSquadSnapshot,
  MeetingRoomSessionState,
  Meja6NewsIntelSnapshot,
  OcoEngineSnapshot,
  OfficeMood,
  RingSquadAgentId,
  ScoutRelayEvent,
  TradeRecord,
} from '../types/terminal';
import type { WallLcdMonitorId } from './office3d/officeLayout';
import { formatRupiahPlain, formatSignedRupiah } from '../utils/storage';
import { TrendTicker } from './TrendTicker';
import {
  buildTradingViewEmbedUrl,
  loadTradingViewScript,
} from './TradingViewChartMonitor';
import {
  Agent3DSyncState,
  InterAgentCommEvent,
  RobloxOfficeScene3D,
} from './office3d/RobloxOfficeScene3D';

export type DeskNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface DeskMeta {
  id: DeskNumber;
  tag: string;
  shortTag: string;
  subtitle: string;
  workingBubble: string;
  accentHex: string;
  shirtColor: string;
  avatarSrc: string;
  avatarBack: string;
  avatarFront: string;
  avatarSeated: string;
  avatarSide: string;
}

export const DESKS_META: DeskMeta[] = [
  {
    id: 1,
    tag: '[1. OCO SETUP]',
    shortTag: '1. OCO',
    subtitle: 'Buy/Sell Stop or Limit OCO · AI Auditor',
    workingBubble: 'Placing OCO...',
    accentHex: '#60a5fa',
    shirtColor: '#1e3a8a', // Manager Navy (Row 1)
    avatarSrc: '/assets/sprites/char_1_front.png',
    avatarBack: '/assets/sprites/char_1_back.png',
    avatarFront: '/assets/sprites/char_1_front.png',
    avatarSeated: '/assets/sprites/char_1_seated.png',
    avatarSide: '/assets/sprites/char_1_side.png',
  },
  {
    id: 2,
    tag: '[2. BUY TRAIL]',
    shortTag: '2. BUY',
    subtitle: 'INSTANT BE · Auto-SL Adaptif M1 (3M) · Trail +$1.5',
    workingBubble: 'Trailing BUY...',
    accentHex: '#fbbf24',
    shirtColor: '#d97706', // Orange / Yellow (Row 2)
    avatarSrc: '/assets/sprites/char_2_front.png',
    avatarBack: '/assets/sprites/char_2_back.png',
    avatarFront: '/assets/sprites/char_2_front.png',
    avatarSeated: '/assets/sprites/char_2_seated.png',
    avatarSide: '/assets/sprites/char_2_side.png',
  },
  {
    id: 3,
    tag: '[3. SELL TRAIL]',
    shortTag: '3. SELL',
    subtitle: 'INSTANT BE · Auto-SL Adaptif M1 (3M) · Trail +$1.5',
    workingBubble: 'Trailing SELL...',
    accentHex: '#c084fc',
    shirtColor: '#4c1d95', // Dark / Purple (Row 3)
    avatarSrc: '/assets/sprites/char_3_front.png',
    avatarBack: '/assets/sprites/char_3_back.png',
    avatarFront: '/assets/sprites/char_3_front.png',
    avatarSeated: '/assets/sprites/char_3_seated.png',
    avatarSide: '/assets/sprites/char_3_side.png',
  },
  {
    id: 4,
    tag: '[4. FLIP TRIGGER]',
    shortTag: '4. FLIP',
    subtitle: 'Dual-Role: FLIP Pasca Rapat 30s + Scout Reversal/Pullback (Down-Top M1→H4 + CHoCH/MSS/LS) → AI Auditor Override → OCO',
    workingBubble: 'FLIP / SCOUT! ⚡',
    accentHex: '#34d399',
    shirtColor: '#15803d', // Brown / Green (Row 4)
    avatarSrc: '/assets/sprites/char_4_front.png',
    avatarBack: '/assets/sprites/char_4_back.png',
    avatarFront: '/assets/sprites/char_4_front.png',
    avatarSeated: '/assets/sprites/char_4_seated.png',
    avatarSide: '/assets/sprites/char_4_side.png',
  },
  {
    id: 5,
    tag: '[5. API & RISK]',
    shortTag: '5. API',
    subtitle: 'Base Modal Manual Scale x3 · Saldo Exness Live · AI Boost A+',
    workingBubble: 'Checking API...',
    accentHex: '#94a3b8',
    shirtColor: '#1e293b', // Black / Charcoal (Row 5)
    avatarSrc: '/assets/sprites/char_5_front.png',
    avatarBack: '/assets/sprites/char_5_back.png',
    avatarFront: '/assets/sprites/char_5_front.png',
    avatarSeated: '/assets/sprites/char_5_seated.png',
    avatarSide: '/assets/sprites/char_5_side.png',
  },
  {
    id: 6,
    tag: '[6. JURNAL & LAPORAN]',
    shortTag: '6. JURNAL',
    subtitle: 'Sync Exness PnL · Rapat 30s (SL BE/SL-) · Auto-Del 4M · Toast Bir 🍺',
    workingBubble: 'Saving Trade!',
    accentHex: '#38bdf8',
    shirtColor: '#1d4ed8', // Blond / Blue (Row 6)
    avatarSrc: '/assets/sprites/char_6_front.png',
    avatarBack: '/assets/sprites/char_6_back.png',
    avatarFront: '/assets/sprites/char_6_front.png',
    avatarSeated: '/assets/sprites/char_6_seated.png',
    avatarSide: '/assets/sprites/char_6_side.png',
  },
  {
    id: 7,
    tag: '[7. AI INDICATOR]',
    shortTag: '7. AI IND',
    subtitle: 'Pure ADX/DMS · Pullback/TP · Liquidity Sweep · Komando Meja 1–6',
    workingBubble: 'Menganalisis ADX/DMS...',
    accentHex: '#22d3ee',
    shirtColor: '#991b1b', // Brown / Red (Row 7)
    avatarSrc: '/assets/sprites/char_7_front.png',
    avatarBack: '/assets/sprites/char_7_back.png',
    avatarFront: '/assets/sprites/char_7_front.png',
    avatarSeated: '/assets/sprites/char_7_seated.png',
    avatarSide: '/assets/sprites/char_7_side.png',
  },
];

export type AgentAnimMode =
  | 'IDLE'
  | 'WALKING'
  | 'TYPING'
  | 'FLIP_JUMP'
  | 'PANIC'
  | 'PARTY_JUMP'
  | 'MEETING_SEATED';

interface DeskCoordSpec {
  homeX: number; // % left of floor plan
  homeY: number; // % top of floor plan
  rotY?: number; // subtle radial yaw framing the central circular trading ring
  ledX: number;  // % left for Desk Status LED
  ledY: number;  // % top for Desk Status LED
  hitbox: { left: string; top: string; width: string; height: string };
}

/** Circular Sky-Deck Layout: Meja 1–6 evenly spaced along the Rear Curved Arc facing inward, Meja 7 (AI) at Front Command Station */
const DESK_COORDS: Record<DeskNumber, DeskCoordSpec> = {
  // Meja 1: Rear-Left Wing of Curved Arc (OCO Market Maker) -> wx=-21.2, wz=+10.44
  1: {
    homeX: 23.5,
    homeY: 67.4,
    rotY: -1.15,
    ledX: 23.5,
    ledY: 63.0,
    hitbox: { left: '16.5%', top: '60.0%', width: '14.0%', height: '12.0%' },
  },
  // Meja 2: Rear-Left Mid Arc (BUY Execution) -> wx=-14.88, wz=+18.78
  2: {
    homeX: 31.4,
    homeY: 81.3,
    rotY: -0.7,
    ledX: 31.4,
    ledY: 77.0,
    hitbox: { left: '24.5%', top: '74.0%', width: '14.0%', height: '12.0%' },
  },
  // Meja 3: Rear-Center-Left Arc (SELL Short Desk) -> wx=-5.6, wz=+23.52
  3: {
    homeX: 43.0,
    homeY: 89.2,
    rotY: -0.24,
    ledX: 43.0,
    ledY: 85.0,
    hitbox: { left: '36.0%', top: '82.0%', width: '14.0%', height: '12.0%' },
  },
  // Meja 4: Rear-Center-Right Arc (FLIP Reversal Scout) -> wx=+5.6, wz=+23.52
  4: {
    homeX: 57.0,
    homeY: 89.2,
    rotY: 0.24,
    ledX: 57.0,
    ledY: 85.0,
    hitbox: { left: '50.0%', top: '82.0%', width: '14.0%', height: '12.0%' },
  },
  // Meja 5: Rear-Right Mid Arc (API & Risk Chief) -> wx=+14.88, wz=+18.78
  5: {
    homeX: 68.6,
    homeY: 81.3,
    rotY: 0.7,
    ledX: 68.6,
    ledY: 77.0,
    hitbox: { left: '61.5%', top: '74.0%', width: '14.0%', height: '12.0%' },
  },
  // Meja 6: Rear-Right Wing of Curved Arc (Jurnal & News Compliance) -> wx=+21.2, wz=+10.44
  6: {
    homeX: 76.5,
    homeY: 67.4,
    rotY: 1.15,
    ledX: 76.5,
    ledY: 63.0,
    hitbox: { left: '69.5%', top: '60.0%', width: '14.0%', height: '12.0%' },
  },
  // Meja 7: Front Command Dais directly facing the Curved ½-Circle LCD Wall -> wx=0, wz=-15.6
  7: {
    homeX: 50.0,
    homeY: 24.0,
    rotY: 0,
    ledX: 50.0,
    ledY: 20.0,
    hitbox: { left: '42.0%', top: '16.5%', width: '16.0%', height: '14.0%' },
  },
};

/** Well-spaced inner promenade arc inside the circular deck during Beer Toast Celebration (Reward SL+) */
const MOOD_FLOOR_COORDS: Record<DeskNumber, { x: number; y: number }> = {
  1: { x: 35.0, y: 74.0 },
  2: { x: 42.5, y: 76.0 },
  3: { x: 50.0, y: 77.0 },
  4: { x: 57.5, y: 76.0 },
  5: { x: 65.0, y: 74.0 },
  6: { x: 50.0, y: 70.0 },
  7: { x: 50.0, y: 24.0 },
};

/** Seating positions for all 7 AI Agents inside the West Quadrant Ruang Rapat conference table */
const MEETING_ROOM_COORDS: Record<DeskNumber, { x: number; y: number; seatFacing: 1 | -1 }> = {
  7: { x: 23.1, y: 29.8, seatFacing: 1 }, // AI Indicator leads at head of table
  1: { x: 18.8, y: 33.8, seatFacing: 1 }, // Left side facing table
  2: { x: 18.8, y: 38.3, seatFacing: 1 },
  3: { x: 18.8, y: 42.8, seatFacing: 1 },
  4: { x: 27.4, y: 33.8, seatFacing: -1 }, // Right side facing table
  5: { x: 27.4, y: 38.3, seatFacing: -1 },
  6: { x: 27.4, y: 42.8, seatFacing: -1 },
};

const FALLBACK_MEETING_BUBBLES: Record<DeskNumber, string> = {
  1: 'M1: Tunggu Sweep & ADX!',
  2: 'M2: Partial TP 50% siap!',
  3: 'M3: Trail ketat saat peak!',
  4: 'M4: Flip wajib Down-Top!',
  5: 'M5: Lot ikut Exness live!',
  6: 'M6: Catat error & bersih!',
  7: 'AI: Arahan baru terkunci!',
};

const PARTY_CHAT_BUBBLES = ['Toast Bir! 🍺', 'Cheers SL+! 🍻', 'Profit Boss! 🍺'] as const;

const BEER_TOAST_DROPS = [
  { left: '6%', delay: '0s', duration: '2.4s', icon: '🍺' },
  { left: '14%', delay: '0.6s', duration: '2.8s', icon: '🍻' },
  { left: '22%', delay: '1.2s', duration: '2.3s', icon: '🍺' },
  { left: '30%', delay: '0.3s', duration: '2.9s', icon: '🍻' },
  { left: '38%', delay: '1.6s', duration: '2.5s', icon: '🍺' },
  { left: '46%', delay: '0.8s', duration: '2.7s', icon: '🍻' },
  { left: '54%', delay: '1.9s', duration: '2.2s', icon: '🍺' },
  { left: '62%', delay: '0.4s', duration: '2.6s', icon: '🍻' },
  { left: '70%', delay: '1.4s', duration: '2.9s', icon: '🍺' },
  { left: '78%', delay: '0.2s', duration: '2.4s', icon: '🍻' },
  { left: '85%', delay: '1.1s', duration: '2.7s', icon: '🍺' },
  { left: '92%', delay: '0.7s', duration: '2.3s', icon: '🍻' },
] as const;

type IdleZone = 'SOFA' | 'TOILET';

interface IdleTargetSlot {
  id: string;
  zone: IdleZone;
  x: number;
  y: number;
  seatFacing: 1 | -1;
  defaultBubble: 'Ngopi ☕' | 'Cooldown 💤';
}

/** Roam destinations mapped directly onto East Quadrant Lounge & West Quadrant Boardroom inside Circular Deck */
const IDLE_DESTINATION_SLOTS: readonly IdleTargetSlot[] = [
  { id: 'pantry-coffee', zone: 'SOFA', x: 76.9, y: 28.5, seatFacing: 1, defaultBubble: 'Ngopi ☕' },
  { id: 'lounge-top', zone: 'SOFA', x: 76.9, y: 31.2, seatFacing: 1, defaultBubble: 'Ngopi ☕' },
  { id: 'lounge-left', zone: 'SOFA', x: 73.2, y: 36.2, seatFacing: 1, defaultBubble: 'Ngopi ☕' },
  { id: 'lounge-right', zone: 'SOFA', x: 80.6, y: 36.2, seatFacing: -1, defaultBubble: 'Cooldown 💤' },
  { id: 'lounge-bottom', zone: 'SOFA', x: 76.9, y: 41.2, seatFacing: 1, defaultBubble: 'Cooldown 💤' },
  { id: 'boardroom-left-1', zone: 'TOILET', x: 18.8, y: 33.8, seatFacing: 1, defaultBubble: 'Cooldown 💤' },
  { id: 'boardroom-right-1', zone: 'TOILET', x: 27.4, y: 33.8, seatFacing: -1, defaultBubble: 'Ngopi ☕' },
  { id: 'boardroom-left-2', zone: 'TOILET', x: 18.8, y: 42.8, seatFacing: 1, defaultBubble: 'Cooldown 💤' },
];

const ENGINE_CHAT_BUBBLES = [
  'Scanning ADX...',
  'Checking API...',
  'Step Trail...',
  'Monitoring...',
] as const;

interface AgentIdleTransition {
  slotId: string;
  zone: IdleZone;
  x: number;
  y: number;
  bubble: 'Ngopi ☕' | 'Cooldown 💤';
  phase: 'WALKING' | 'IDLE' | 'RETURNING';
  facing: 1 | -1;
  seatFacing: 1 | -1;
  arriveAt: number;
  leaveAt: number;
}

type FrontMonitorTab = 'TREND' | 'CHART' | 'PNL';

/** Expanded Interactive Front Monitor Modal supporting all 3 screens: Trend/XAUUSD, TradingView Chart, and PNL/Equity */
const ExpandedFrontMonitorModal: React.FC<{
  activeTab: FrontMonitorTab;
  onSelectTab: (tab: FrontMonitorTab) => void;
  engine: OcoEngineSnapshot;
  feed?: EngineFeedData;
  trades: TradeRecord[];
  onClose: () => void;
}> = ({ activeTab, onSelectTab, engine, feed, trades, onClose }) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [tvReloadNonce, setTvReloadNonce] = useState<number>(0);
  const containerId = `tv-expanded-modal-${reactId}-${tvReloadNonce}`;
  const [tvIframeFallback, setTvIframeFallback] = useState<boolean>(false);
  const [tvLoading, setTvLoading] = useState<boolean>(true);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  useEffect(() => {
    if (activeTab !== 'CHART') return;
    let cancelled = false;
    setTvIframeFallback(false);
    setTvLoading(true);

    loadTradingViewScript(8000)
      .then(() => {
        if (cancelled) return;
        const el = document.getElementById(containerId);
        if (!el || !window.TradingView?.widget) {
          setTvIframeFallback(true);
          return;
        }
        el.innerHTML = '';
        try {
          new window.TradingView.widget({
            autosize: true,
            symbol: 'OANDA:XAUUSD',
            interval: '15',
            timezone: 'Asia/Makassar',
            theme: 'dark',
            style: '1',
            locale: 'id',
            toolbar_bg: '#060b14',
            enable_publishing: false,
            allow_symbol_change: true,
            save_image: false,
            container_id: containerId,
          });
          setTvLoading(false);
        } catch {
          setTvIframeFallback(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTvIframeFallback(true);
        }
      });

    return () => {
      cancelled = true;
      const el = document.getElementById(containerId);
      if (el) el.innerHTML = '';
    };
  }, [activeTab, containerId]);

  const liveBid = feed?.bid ?? engine.bid;
  const liveAsk = feed?.ask ?? engine.ask;
  const liveSpot = feed?.xauusd ?? (liveBid + liveAsk) / 2;
  const liveSpread = feed?.spread ?? Math.max(0, liveAsk - liveBid);
  const priceChange = feed?.xauusdChange ?? 0;
  const usdIdr = feed?.usdIdr ?? 16500;

  const closedTrades = trades
    .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
    .slice()
    .sort((a, b) => (a.date > b.date ? 1 : -1));
  const wins = closedTrades.filter((t) => t.status === 'WIN').length;
  const bes = closedTrades.filter((t) => t.status === 'BE').length;
  const losses = closedTrades.filter((t) => t.status === 'LOSS').length;
  const decidedCount = wins + losses;
  const winRate = decidedCount > 0 ? Math.round((wins / decidedCount) * 100) : 0;
  const realizedIdr = closedTrades.reduce((s, t) => s + (Number(t.pnlIdr) || 0), 0);
  const realizedUsd = closedTrades.reduce((s, t) => s + (Number(t.pnlUsd) || 0), 0);
  const rawFloatingTotal = engine.openPositions.reduce(
    (s, p) => s + (Number(p.profit ?? p.profitUsd ?? 0) || 0),
    0
  );
  const accCurrency = (engine.lotAudit?.rawExnessCurrency || 'IDR').toUpperCase();
  const floatingIdr =
    accCurrency === 'USD'
      ? Math.round(rawFloatingTotal * usdIdr)
      : accCurrency === 'USC' || accCurrency === 'CENT'
        ? Math.round((rawFloatingTotal / 100) * usdIdr)
        : Math.round(rawFloatingTotal);
  const floatingUsd =
    accCurrency === 'USD'
      ? rawFloatingTotal
      : accCurrency === 'USC' || accCurrency === 'CENT'
        ? rawFloatingTotal / 100
        : rawFloatingTotal / Math.max(1000, usdIdr);

  const eqPoints: number[] = [engine.baseBalanceIdr || 0];
  let runningEq = engine.baseBalanceIdr || 0;
  for (const t of closedTrades) {
    runningEq += Number(t.pnlIdr) || 0;
    eqPoints.push(runningEq);
  }
  if (engine.openPositions.length > 0) {
    eqPoints.push(runningEq + floatingIdr);
  }
  if (eqPoints.length === 1) eqPoints.push(runningEq);

  const minEq = Math.min(...eqPoints);
  const maxEq = Math.max(...eqPoints);
  const spanEq = Math.max(1, maxEq - minEq);
  const svgW = 640;
  const svgH = 220;
  const padY = 18;
  const eqCoords = eqPoints.map((val, idx) => ({
    x: Number(((idx / Math.max(1, eqPoints.length - 1)) * svgW).toFixed(1)),
    y: Number((svgH - padY - ((val - minEq) / spanEq) * (svgH - padY * 2)).toFixed(1)),
  }));
  const eqPolyline = eqCoords.map((c) => `${c.x},${c.y}`).join(' ');
  const eqArea = `0,${svgH} ${eqPolyline} ${svgW},${svgH}`;

  const embedUrl = buildTradingViewEmbedUrl({
    containerId,
    symbol: 'OANDA:XAUUSD',
    interval: '15',
    compact: false,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[80vh] flex flex-col bg-[#080d18] border-2 border-cyan-500/80 shadow-[0_16px_48px_rgba(0,0,0,0.85)] rounded-sm overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 bg-[#0f172a] border-b border-slate-700 font-mono">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'TREND', label: '1. TREND & ADX' },
                { id: 'CHART', label: '2. TRADINGVIEW XAUUSD' },
                { id: 'PNL', label: '3. PNL & EQUITY CURVE' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`px-2.5 py-1 text-xs font-extrabold rounded-[2px] border cursor-pointer transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-cyan-400 text-slate-950 border-white'
                    : 'bg-slate-900 text-cyan-200 border-slate-600 hover:border-cyan-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {activeTab === 'CHART' && (
              <button
                type="button"
                onClick={() => setTvReloadNonce((n) => n + 1)}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-slate-600 text-xs font-bold rounded-[2px] cursor-pointer"
              >
                Muat Ulang Chart
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1 px-2.5 py-1 bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-bold rounded-[2px] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup (ESC)</span>
            </button>
          </div>
        </div>

        {activeTab === 'CHART' && (
          <div className="relative flex-1 w-full h-full bg-[#060b14]">
            {tvIframeFallback ? (
              <iframe
                key={containerId}
                title="TradingView Live Chart OANDA XAUUSD"
                src={embedUrl}
                onLoad={() => setTvLoading(false)}
                className="w-full h-full border-0 block"
              />
            ) : (
              <div id={containerId} className="w-full h-full" />
            )}
            {tvLoading && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#060b14]/90 text-cyan-300 font-mono text-xs font-bold">
                Memuat Grafik Live TradingView OANDA:XAUUSD...
              </div>
            )}
          </div>
        )}

        {activeTab === 'TREND' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#060b14] text-slate-100 font-mono space-y-5">
            <TrendTicker engine={engine} className="relative w-full" />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
              <div className="p-3 bg-[#0f172a] border border-slate-700 rounded-[2px]">
                <div className="text-[11px] text-slate-400 font-bold">SPOT XAUUSD</div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold text-amber-300">
                  ${liveSpot.toFixed(2)}
                </div>
                <div
                  className={`text-xs font-bold ${
                    priceChange >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {priceChange >= 0 ? '▲ +' : '▼ '}
                  {priceChange.toFixed(2)}%
                </div>
              </div>

              <div className="p-3 bg-[#0f172a] border border-slate-700 rounded-[2px]">
                <div className="text-[11px] text-slate-400 font-bold">BID / ASK</div>
                <div className="mt-1 text-base sm:text-lg font-extrabold text-emerald-300">
                  {liveBid.toFixed(2)}
                </div>
                <div className="text-sm font-extrabold text-rose-300">{liveAsk.toFixed(2)}</div>
              </div>

              <div className="p-3 bg-[#0f172a] border border-slate-700 rounded-[2px]">
                <div className="text-[11px] text-slate-400 font-bold">SPREAD & SESI</div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold text-cyan-300">
                  ${liveSpread.toFixed(2)}
                </div>
                <div className="text-xs text-slate-300">
                  Sesi: {engine.activeSession || 'Asia'}
                </div>
              </div>

              <div className="p-3 bg-[#0f172a] border border-slate-700 rounded-[2px]">
                <div className="text-[11px] text-slate-400 font-bold">OCO & THRESHOLD</div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold text-cyan-200">
                  ADX &ge; {engine.currentAdxThreshold}
                </div>
                <div className="text-xs text-slate-300">
                  Jarak OCO: ${(engine.ocoDistanceUsd || 0).toFixed(2)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
              <div className="p-3 bg-[#0c1424] border border-slate-700/80 rounded-[2px]">
                <div className="text-xs text-slate-400 font-bold">TIMEFRAME H4</div>
                <div className="mt-1 text-base font-extrabold text-white">
                  ADX: {engine.adx14.toFixed(1)} · DI Diff:{' '}
                  {(engine.diDiffH4 ?? Math.abs(engine.plusDi14 - engine.minusDi14)).toFixed(1)}
                </div>
              </div>
              <div className="p-3 bg-[#0c1424] border border-slate-700/80 rounded-[2px]">
                <div className="text-xs text-slate-400 font-bold">TIMEFRAME M15</div>
                <div className="mt-1 text-base font-extrabold text-white">
                  ADX: {(engine.adxM15 ?? 0).toFixed(1)} · Bias: {engine.dmsBias}
                </div>
              </div>
              <div className="p-3 bg-[#0c1424] border border-slate-700/80 rounded-[2px]">
                <div className="text-xs text-slate-400 font-bold">TIMEFRAME M1</div>
                <div className="mt-1 text-base font-extrabold text-white">
                  ADX: {(engine.adxM1 ?? 0).toFixed(1)} · Lot: {engine.lotSize.toFixed(2)}
                </div>
              </div>
            </div>

            {(() => {
              const dt = engine.downTopFlip ?? feed?.downTopFlip;
              if (!dt) return null;
              const dtTarget = dt.downTopBias ?? 'CHOPPY';
              return (
                <div className="p-3 bg-[#08131d] border border-emerald-700/60 rounded-[2px] tabular-nums space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-emerald-300">
                      MEJA 4 FLIP · DOWN-TOP ADX M1–M15 + ACTIVE FLIP SWITCH
                    </span>
                    <span
                      className={`font-extrabold ${
                        dt.flipReady
                          ? 'text-emerald-300'
                          : dtTarget === 'BULLISH'
                          ? 'text-cyan-300'
                          : dtTarget === 'BEARISH'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {dt.flipReady
                        ? dt.proactiveScout?.overridesTopDown6Tf
                          ? `OVERRIDE 6-TF → ${dt.flipAllowedDirection}`
                          : `SIAP ESTAFET ${dt.flipAllowedDirection}`
                        : `DOWN-TOP ${dtTarget} (${dt.downTopScore}/${dt.minRequiredScore})`}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-[11px]">
                    {dt.steps.map((s) => (
                      <div
                        key={s.tf}
                        className="px-2 py-1 bg-black/60 border border-slate-800 rounded-[2px] flex flex-col"
                      >
                        <span className="text-[10px] text-slate-400 font-bold">{s.tf} ({s.weight}%)</span>
                        <span
                          className={`font-extrabold ${
                            s.dmsBias === 'BULLISH'
                              ? 'text-emerald-300'
                              : s.dmsBias === 'BEARISH'
                              ? 'text-rose-300'
                              : 'text-amber-300'
                          }`}
                        >
                          {s.dmsBias === 'BULLISH' ? 'BULL' : s.dmsBias === 'BEARISH' ? 'BEAR' : 'CHOP'} · {s.adx.toFixed(1)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Trigger: <strong className="text-cyan-300">{dt.structureTrigger}</strong> · {dt.reason}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {activeTab === 'PNL' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#060b14] text-slate-100 font-mono space-y-5 tabular-nums">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-[#0f172a] border border-slate-700 rounded-[2px]">
                <div className="text-[11px] text-slate-400 font-bold">PNL REALIZED (IDR)</div>
                <div
                  className={`mt-1 text-lg sm:text-xl font-extrabold ${
                    realizedIdr >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {formatSignedRupiah(realizedIdr)}
                </div>
                <div className="text-xs text-slate-300">
                  {realizedUsd >= 0 ? '+' : '-'}${Math.abs(realizedUsd).toFixed(2)} USD
                </div>
              </div>

              <div className="p-3 bg-[#0f172a] border border-slate-700 rounded-[2px]">
                <div className="text-[11px] text-slate-400 font-bold">FLOATING PNL (IDR)</div>
                <div
                  className={`mt-1 text-lg sm:text-xl font-extrabold ${
                    floatingIdr >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {formatSignedRupiah(floatingIdr)}
                </div>
                <div className="text-xs text-slate-300">
                  {floatingUsd >= 0 ? '+' : '-'}${Math.abs(floatingUsd).toFixed(2)} USD · {engine.openPositions.length} Posisi
                </div>
              </div>

              <div className="p-3 bg-[#0f172a] border border-slate-700 rounded-[2px]">
                <div className="text-[11px] text-slate-400 font-bold">WIN RATE & STATISTIK</div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold text-cyan-300">
                  {winRate}% ({closedTrades.length}T)
                </div>
                <div className="text-xs font-bold flex items-center gap-2">
                  <span className="text-emerald-300">W:{wins}</span>
                  <span className="text-amber-200">B:{bes}</span>
                  <span className="text-rose-300">L:{losses}</span>
                </div>
              </div>

              <div className="p-3 bg-[#0f172a] border border-slate-700 rounded-[2px]">
                <div className="text-[11px] text-slate-400 font-bold">MODAL DASAR</div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold text-amber-200">
                  {formatRupiahPlain(engine.baseBalanceIdr)}
                </div>
                <div className="text-xs text-slate-300">
                  Ekuitas: {formatRupiahPlain(runningEq + floatingIdr)}
                </div>
              </div>
            </div>

            <div className="p-4 bg-[#0b1322] border border-cyan-500/45 rounded-[2px]">
              <div className="flex items-center justify-between text-xs font-bold text-cyan-300 mb-3">
                <span>KURVA EKUITAS AKUN ({closedTrades.length} TRADE TERTUTUP)</span>
                <span className="text-slate-300">
                  Min {formatRupiahPlain(minEq)} · Max {formatRupiahPlain(maxEq)}
                </span>
              </div>
              <div className="w-full h-56 sm:h-64">
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  preserveAspectRatio="none"
                  className="w-full h-full overflow-visible"
                >
                  <defs>
                    <linearGradient id="modalEquityGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={realizedIdr >= 0 ? '#34d399' : '#fb7185'}
                        stopOpacity="0.4"
                      />
                      <stop
                        offset="100%"
                        stopColor={realizedIdr >= 0 ? '#34d399' : '#fb7185'}
                        stopOpacity="0.02"
                      />
                    </linearGradient>
                  </defs>
                  <line x1="0" y1={svgH * 0.25} x2={svgW} y2={svgH * 0.25} stroke="rgba(148,163,184,0.16)" strokeDasharray="4 4" />
                  <line x1="0" y1={svgH * 0.5} x2={svgW} y2={svgH * 0.5} stroke="rgba(148,163,184,0.16)" strokeDasharray="4 4" />
                  <line x1="0" y1={svgH * 0.75} x2={svgW} y2={svgH * 0.75} stroke="rgba(148,163,184,0.16)" strokeDasharray="4 4" />
                  <polygon points={eqArea} fill="url(#modalEquityGrad)" />
                  <polyline
                    fill="none"
                    stroke={realizedIdr >= 0 ? '#34d399' : '#fb7185'}
                    strokeWidth="3"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={eqPolyline}
                  />
                  {eqCoords.length > 0 && (
                    <circle
                      cx={eqCoords[eqCoords.length - 1].x}
                      cy={eqCoords[eqCoords.length - 1].y}
                      r="5"
                      fill={realizedIdr >= 0 ? '#a7f3d0' : '#fecdd3'}
                    />
                  )}
                </svg>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

type AuditorDeliveryPhase = 'TO_DESK' | 'BRIEF_DESK' | 'RETURN';
type ScoutRelayPhase = 'M4_TO_M7' | 'M7_AUDIT' | 'M7_TO_M1' | 'RETURN';
type FlipVetoPhase = 'M4_PROPOSE' | 'M7_VETO_BLOCK';

interface PixelOfficeRoomProps {
  engine: OcoEngineSnapshot;
  feed?: EngineFeedData;
  trades: TradeRecord[];
  selectedDesk: DeskNumber | null;
  onSelectDesk: (desk: DeskNumber) => void;
  alertPulseUntil: number;
  journalPulseUntil: number;
  officeMood: OfficeMood;
  meetingSession?: MeetingRoomSessionState | null;
  isHudVisible: boolean;
  isAuditorWorking?: boolean;
  auditorReasoning?: string;
  auditorDelivery?: AuditorDeliveryEvent | null;
  scoutRelayEvent?: ScoutRelayEvent | null;
  flipVetoEvent?: FlipVetoEvent | null;
  ringSquad?: IctDmsRingSquadSnapshot | null;
  sessionTargets?: DualSessionTargetSnapshot | null;
  onSelectRingAgent?: (agentId: RingSquadAgentId) => void;
  killSwitchActive?: boolean;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  ocoLogCount?: number;
  ictLogCount?: number;
  exnessBalanceIdr?: number | null;
  onOpenWallLcd?: (tab: WallLcdMonitorId) => void;
  show3dLabels?: boolean;
  onToggle3dLabels?: () => void;
  isScenePaused?: boolean;
}

const PixelOfficeRoomInner: React.FC<PixelOfficeRoomProps> = ({
  engine,
  feed,
  trades,
  selectedDesk,
  onSelectDesk,
  alertPulseUntil,
  journalPulseUntil,
  officeMood,
  meetingSession = null,
  isHudVisible: _isHudVisible,
  isAuditorWorking = false,
  auditorReasoning = '',
  auditorDelivery = null,
  scoutRelayEvent = null,
  flipVetoEvent = null,
  ringSquad = null,
  sessionTargets = null,
  onSelectRingAgent,
  killSwitchActive = false,
  newsIntel = null,
  ocoLogCount = 0,
  ictLogCount = 0,
  exnessBalanceIdr = null,
  onOpenWallLcd,
  show3dLabels = true,
  onToggle3dLabels,
  isScenePaused = false,
}) => {
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const [animTick, setAnimTick] = useState<number>(0);
  const [flipPulseUntil, setFlipPulseUntil] = useState<number>(0);
  const [lastSeenFlip, setLastSeenFlip] = useState<string>(engine.lastFlipInfo);
  const [idleTransitions, setIdleTransitions] = useState<
    Partial<Record<DeskNumber, AgentIdleTransition>>
  >({});
  const [expandedMonitor, setExpandedMonitor] = useState<FrontMonitorTab | null>(null);
  const [isMeetingModalOpen, setIsMeetingModalOpen] = useState<boolean>(false);
  const [localMeetingEndsAt, setLocalMeetingEndsAt] = useState<number>(0);
  const [meetingCompletedFlashUntil, setMeetingCompletedFlashUntil] = useState<number>(0);
  const prevMeetingActiveRef = useRef<boolean>(false);
  const lastMeetingTriggerRef = useRef<string>('SL BE/SL-');
  const [deliveryState, setDeliveryState] = useState<{
    event: AuditorDeliveryEvent;
    stops: AuditorDeliveryStop[];
    stopIndex: number;
    phase: AuditorDeliveryPhase;
  } | null>(null);
  const [scoutRelayState, setScoutRelayState] = useState<{
    event: ScoutRelayEvent;
    phase: ScoutRelayPhase;
  } | null>(null);
  const lastTriggeredScoutRelayIdRef = useRef<string>('');
  const scoutRelayTimersRef = useRef<number[]>([]);
  const [flipVetoState, setFlipVetoState] = useState<{
    event: FlipVetoEvent;
    phase: FlipVetoPhase;
  } | null>(null);
  const lastTriggeredFlipVetoIdRef = useRef<string>('');
  const flipVetoTimersRef = useRef<number[]>([]);
  const [interAgentComm, setInterAgentComm] = useState<InterAgentCommEvent | null>(null);
  const [priorityMeja5Comm, setPriorityMeja5Comm] = useState<InterAgentCommEvent | null>(null);
  const lastTriggeredMeja5ReportIdRef = useRef<string>('');
  const commCycleCountRef = useRef<number>(0);
  const latestEngineCommRef = useRef<{
    engine: OcoEngineSnapshot;
    feed?: EngineFeedData;
    tradesCount: number;
  }>({ engine, feed, tradesCount: trades.length });
  latestEngineCommRef.current = { engine, feed, tradesCount: trades.length };

  useEffect(() => {
    return () => {
      scoutRelayTimersRef.current.forEach((id) => window.clearTimeout(id));
      scoutRelayTimersRef.current = [];
      flipVetoTimersRef.current.forEach((id) => window.clearTimeout(id));
      flipVetoTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!auditorDelivery) return;
    const rawStops: AuditorDeliveryStop[] =
      Array.isArray(auditorDelivery.stops) && auditorDelivery.stops.length > 0
        ? auditorDelivery.stops.slice(0, 6)
        : [
            {
              deskId: 1,
              speech: auditorDelivery.ocoSpeech,
              ack: auditorDelivery.ocoAck,
            },
            {
              deskId: 4,
              speech: auditorDelivery.flipSpeech,
              ack: auditorDelivery.flipAck,
            },
          ];

    const timers: number[] = [];
    const walkMs = 1750;
    const briefMs = 2150;
    const returnMs = 1950;

    setDeliveryState({
      event: auditorDelivery,
      stops: rawStops,
      stopIndex: 0,
      phase: 'TO_DESK',
    });

    let elapsed = 0;
    rawStops.forEach((_stop, idx) => {
      if (idx > 0) {
        timers.push(
          window.setTimeout(() => {
            setDeliveryState({
              event: auditorDelivery,
              stops: rawStops,
              stopIndex: idx,
              phase: 'TO_DESK',
            });
          }, elapsed)
        );
      }
      elapsed += walkMs;
      timers.push(
        window.setTimeout(() => {
          setDeliveryState({
            event: auditorDelivery,
            stops: rawStops,
            stopIndex: idx,
            phase: 'BRIEF_DESK',
          });
        }, elapsed)
      );
      elapsed += briefMs;
    });

    timers.push(
      window.setTimeout(() => {
        setDeliveryState({
          event: auditorDelivery,
          stops: rawStops,
          stopIndex: Math.max(0, rawStops.length - 1),
          phase: 'RETURN',
        });
      }, elapsed)
    );
    timers.push(
      window.setTimeout(() => {
        setDeliveryState(null);
      }, elapsed + returnMs)
    );

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [auditorDelivery]);

  // 4-Phase Chained Scout Relay Animation: Meja 4 -> Meja 7 (AI Auditor) -> Meja 1 (OCO) -> Return
  useEffect(() => {
    if (!scoutRelayEvent || !scoutRelayEvent.id) return;
    if (scoutRelayEvent.id === lastTriggeredScoutRelayIdRef.current) return;
    lastTriggeredScoutRelayIdRef.current = scoutRelayEvent.id;

    scoutRelayTimersRef.current.forEach((id) => window.clearTimeout(id));
    scoutRelayTimersRef.current = [];

    const activeEvent = scoutRelayEvent;
    setScoutRelayState({ event: activeEvent, phase: 'M4_TO_M7' });

    scoutRelayTimersRef.current.push(
      window.setTimeout(() => {
        setScoutRelayState({ event: activeEvent, phase: 'M7_AUDIT' });
      }, 1800),
      window.setTimeout(() => {
        setScoutRelayState({ event: activeEvent, phase: 'M7_TO_M1' });
      }, 3900),
      window.setTimeout(() => {
        setScoutRelayState({ event: activeEvent, phase: 'RETURN' });
      }, 6300),
      window.setTimeout(() => {
        setScoutRelayState(null);
      }, 8100)
    );
  }, [scoutRelayEvent]);

  // 2-Phase Wall Street FLIP VETO Animation: Meja 4 proposes -> Meja 7 fires VETO block back to Meja 4 (Meja 1 OCO stays untouched)
  useEffect(() => {
    if (!flipVetoEvent || !flipVetoEvent.id) return;
    if (flipVetoEvent.id === lastTriggeredFlipVetoIdRef.current) return;
    lastTriggeredFlipVetoIdRef.current = flipVetoEvent.id;

    flipVetoTimersRef.current.forEach((id) => window.clearTimeout(id));
    flipVetoTimersRef.current = [];

    const activeVeto = flipVetoEvent;
    setFlipVetoState({ event: activeVeto, phase: 'M4_PROPOSE' });

    flipVetoTimersRef.current.push(
      window.setTimeout(() => {
        setFlipVetoState({ event: activeVeto, phase: 'M7_VETO_BLOCK' });
      }, 1600),
      window.setTimeout(() => {
        setFlipVetoState(null);
      }, 5800)
    );
  }, [flipVetoEvent]);

  const resolvedMeeting = meetingSession ?? engine.meetingSession ?? feed?.meetingSession ?? null;

  const hasPendingOrders = engine.pendingOrders.length > 0;
  const needsLiveClock =
    officeMood !== 'NEUTRAL' ||
    engine.condition === 'PAUSED_MEETING' ||
    Boolean(resolvedMeeting?.active) ||
    localMeetingEndsAt > nowMs ||
    engine.cooldownUntil > nowMs ||
    alertPulseUntil > nowMs ||
    journalPulseUntil > nowMs ||
    flipPulseUntil > nowMs ||
    meetingCompletedFlashUntil > nowMs ||
    hasPendingOrders;

  useEffect(() => {
    if (!needsLiveClock) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(t);
  }, [needsLiveClock]);

  useEffect(() => {
    if (!engine.isRunning) return;
    const t = setInterval(() => setAnimTick((n) => n + 1), 4000);
    return () => clearInterval(t);
  }, [engine.isRunning]);

  const resolvedMeetingActive = Boolean(resolvedMeeting?.active);
  const resolvedMeetingEndsAt = resolvedMeeting?.endsAt ?? 0;

  useEffect(() => {
    if (officeMood === 'MEETING') {
      const targetEnd =
        resolvedMeetingEndsAt > Date.now()
          ? resolvedMeetingEndsAt
          : Date.now() + 30_000;
      setLocalMeetingEndsAt((prev) => (prev === targetEnd ? prev : targetEnd));
    } else if (!resolvedMeetingActive) {
      setLocalMeetingEndsAt((prev) => (prev === 0 ? prev : 0));
    }
  }, [officeMood, resolvedMeetingActive, resolvedMeetingEndsAt]);

  const effectiveMeetingEndsAt =
    resolvedMeeting?.active && resolvedMeeting.endsAt > nowMs
      ? resolvedMeeting.endsAt
      : localMeetingEndsAt;
  const meetingRemainingSec =
    effectiveMeetingEndsAt > nowMs ? Math.max(0, Math.ceil((effectiveMeetingEndsAt - nowMs) / 1000)) : 0;
  const isMeetingActive =
    officeMood === 'MEETING' ||
    engine.condition === 'PAUSED_MEETING' ||
    Boolean(resolvedMeeting?.active && resolvedMeeting.endsAt > nowMs);
  const effectiveOfficeMood: OfficeMood = isMeetingActive ? 'MEETING' : officeMood;

  // Cycle speaking agent across Meja 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7 (AI Indicator synthesis) over the 30s meeting
  const meetingTotalSec = Math.max(1, resolvedMeeting?.durationSec ?? 30);
  const meetingElapsedSec = Math.max(0, meetingTotalSec - meetingRemainingSec);
  const meetingProgressPct = Math.max(
    0,
    Math.min(100, (meetingRemainingSec / meetingTotalSec) * 100)
  );
  const isMeetingLoss = resolvedMeeting?.triggerStatus === 'LOSS';
  const isMeetingFinalSynthesis = isMeetingActive && meetingRemainingSec <= 6;
  const activeMeetingSpeakerDesk: DeskNumber = isMeetingActive
    ? meetingElapsedSec < 4
      ? 1
      : meetingElapsedSec < 8
      ? 2
      : meetingElapsedSec < 12
      ? 3
      : meetingElapsedSec < 16
      ? 4
      : meetingElapsedSec < 20
      ? 5
      : meetingElapsedSec < 24
      ? 6
      : 7
    : 7;

  // Detect 30s meeting completion transition (true -> false) to display a brief visual return flash
  useEffect(() => {
    if (isMeetingActive) {
      if (resolvedMeeting?.triggerLabel) {
        lastMeetingTriggerRef.current = resolvedMeeting.triggerLabel;
      }
      setMeetingCompletedFlashUntil((prev) => (prev === 0 ? prev : 0));
    } else if (prevMeetingActiveRef.current && !isMeetingActive) {
      setMeetingCompletedFlashUntil(Date.now() + 3800);
    }
    prevMeetingActiveRef.current = isMeetingActive;
  }, [isMeetingActive, resolvedMeeting?.triggerLabel]);

  const showMeetingCompletedFlash = !isMeetingActive && meetingCompletedFlashUntil > nowMs;
  const meetingRingCircumference = 2 * Math.PI * 14;
  const meetingRingOffset = meetingRingCircumference * (1 - meetingProgressPct / 100);

  useEffect(() => {
    if (engine.condition === 'KONDISI_3_FLIP_TRIGGER') {
      setFlipPulseUntil(Date.now() + 9000);
    }
  }, [engine.condition]);

  useEffect(() => {
    if (
      engine.lastFlipInfo &&
      engine.lastFlipInfo !== 'Belum ada flip' &&
      engine.lastFlipInfo !== lastSeenFlip
    ) {
      setLastSeenFlip(engine.lastFlipInfo);
      setFlipPulseUntil(Date.now() + 9000);
    }
  }, [engine.lastFlipInfo, lastSeenFlip]);

  const cooldownRemSec =
    engine.cooldownUntil > nowMs ? Math.ceil((engine.cooldownUntil - nowMs) / 1000) : 0;
  const isCooldownActive = cooldownRemSec > 0 || engine.condition === 'PAUSED_COOLDOWN';

  // Stay Awake Visual Guard: During Session Lock, agents MUST stay at their desks ("Standby / Market Watching 👀") and NEVER walk to the Lounge!
  const resolvedSessionTargets =
    sessionTargets ?? engine.sessionTargets ?? feed?.sessionTargets ?? null;
  const ocoSessionLocked = Boolean(resolvedSessionTargets?.oco?.locked);
  const ocoShadowCount = resolvedSessionTargets?.oco?.shadowObservations?.length ?? 0;

  // Idle transitions via Framer Motion between Desks & Lounge when ADX is low, Cooldown, or Standby (paused during Meeting, Party, or Session Lock)
  const isLowAdx =
    engine.adx14 < engine.currentAdxThreshold || engine.condition === 'PAUSED_ADX';
  const canRoamIdleOrCooldown =
    !ocoSessionLocked &&
    effectiveOfficeMood === 'NEUTRAL' &&
    (isCooldownActive || isLowAdx || !engine.isRunning);

  useEffect(() => {
    if (!canRoamIdleOrCooldown) {
      setIdleTransitions((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    const pickFreeSlot = (
      occupiedSlotIds: Set<string>,
      preferZone?: IdleZone
    ): IdleTargetSlot | null => {
      const candidates = IDLE_DESTINATION_SLOTS.filter(
        (s) => !occupiedSlotIds.has(s.id) && (!preferZone || s.zone === preferZone)
      );
      const pool =
        candidates.length > 0
          ? candidates
          : IDLE_DESTINATION_SLOTS.filter((s) => !occupiedSlotIds.has(s.id));
      if (pool.length === 0) return null;
      return pool[Math.floor(Math.random() * pool.length)];
    };

    const resolveBubble = (slot: IdleTargetSlot): 'Ngopi ☕' | 'Cooldown 💤' => {
      if (isCooldownActive) return 'Cooldown 💤';
      if (slot.zone === 'SOFA') {
        return Math.random() < 0.72 ? 'Ngopi ☕' : 'Cooldown 💤';
      }
      return Math.random() < 0.72 ? 'Cooldown 💤' : 'Ngopi ☕';
    };

    const stepIdleStateMachine = () => {
      const now = Date.now();
      setIdleTransitions((prev) => {
        const next: Partial<Record<DeskNumber, AgentIdleTransition>> = { ...prev };
        let changed = false;

        (Object.keys(next) as Array<`${DeskNumber}`>).forEach((key) => {
          const deskId = Number(key) as DeskNumber;
          const tr = next[deskId];
          if (!tr) return;

          if (tr.phase === 'WALKING' && now >= tr.arriveAt) {
            next[deskId] = { ...tr, phase: 'IDLE' };
            changed = true;
          } else if (tr.phase === 'IDLE' && now >= tr.leaveAt) {
            const occupied = new Set(
              Object.values(next)
                .filter((v): v is AgentIdleTransition => Boolean(v && v.phase !== 'RETURNING'))
                .map((v) => v.slotId)
            );
            const otherZone: IdleZone = tr.zone === 'SOFA' ? 'TOILET' : 'SOFA';
            if (Math.random() < 0.38) {
              const nextSlot = pickFreeSlot(occupied, otherZone);
              if (nextSlot) {
                next[deskId] = {
                  slotId: nextSlot.id,
                  zone: nextSlot.zone,
                  x: nextSlot.x,
                  y: nextSlot.y,
                  bubble: resolveBubble(nextSlot),
                  phase: 'WALKING',
                  facing: nextSlot.x < tr.x ? -1 : 1,
                  seatFacing: nextSlot.seatFacing,
                  arriveAt: now + 2600,
                  leaveAt: now + 7000 + Math.floor(Math.random() * 2600),
                };
                changed = true;
                return;
              }
            }

            const home = DESK_COORDS[deskId];
            next[deskId] = {
              ...tr,
              slotId: `home-${deskId}`,
              x: home.homeX,
              y: home.homeY,
              phase: 'RETURNING',
              facing: home.homeX < tr.x ? -1 : 1,
              seatFacing: 1,
              arriveAt: now + 2600,
              leaveAt: now + 2700,
            };
            changed = true;
          } else if (tr.phase === 'RETURNING' && now >= tr.leaveAt) {
            delete next[deskId];
            changed = true;
          }
        });

        const maxRoaming = isCooldownActive ? 3 : 2;
        const activeCount = Object.keys(next).length;
        if (activeCount < maxRoaming) {
          const allDesks: DeskNumber[] = [1, 2, 3, 4, 5, 6];
          const availableDesks = allDesks.filter((d) => {
            if (next[d]) return false;
            if (engine.isRunning && engine.activeDesk === d) return false;
            return true;
          });

          if (availableDesks.length > 0 && (activeCount === 0 || Math.random() < 0.65)) {
            const chosenDesk =
              availableDesks[Math.floor(Math.random() * availableDesks.length)];
            const occupied = new Set(
              Object.values(next)
                .filter((v): v is AgentIdleTransition => Boolean(v && v.phase !== 'RETURNING'))
                .map((v) => v.slotId)
            );
            const slot = pickFreeSlot(occupied);
            if (slot) {
              const home = DESK_COORDS[chosenDesk];
              next[chosenDesk] = {
                slotId: slot.id,
                zone: slot.zone,
                x: slot.x,
                y: slot.y,
                bubble: resolveBubble(slot),
                phase: 'WALKING',
                facing: slot.x < home.homeX ? -1 : 1,
                seatFacing: slot.seatFacing,
                arriveAt: now + 2600,
                leaveAt: now + 7200 + Math.floor(Math.random() * 3500),
              };
              changed = true;
            }
          }
        }

        return changed ? next : prev;
      });
    };

    const initialTimer = window.setTimeout(stepIdleStateMachine, 750);
    const intervalId = window.setInterval(stepIdleStateMachine, 1100);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [canRoamIdleOrCooldown, isCooldownActive, engine.isRunning, engine.activeDesk]);

  const showFlashOverlay = alertPulseUntil > nowMs;
  const isJournalBlinking = journalPulseUntil > nowMs;
  const isFlipJumpActive =
    engine.condition === 'KONDISI_3_FLIP_TRIGGER' || flipPulseUntil > nowMs;
  const flipDirection: 'BUY' | 'SELL' | null = engine.lastFlipInfo.includes('BUY')
    ? 'BUY'
    : engine.lastFlipInfo.includes('SELL')
    ? 'SELL'
    : null;

  const isActiveOrderCondition =
    engine.condition === 'KONDISI_0_OCO_ACTIVE' ||
    engine.condition === 'KONDISI_1_BUY_TRAIL' ||
    engine.condition === 'KONDISI_2_SELL_TRAIL' ||
    engine.condition === 'KONDISI_3_FLIP_TRIGGER';

  const activeScoutRelay =
    !isMeetingActive && effectiveOfficeMood === 'NEUTRAL' ? scoutRelayState : null;

  const activeDeliveryStop =
    deliveryState && (deliveryState.phase === 'TO_DESK' || deliveryState.phase === 'BRIEF_DESK')
      ? deliveryState.stops[deliveryState.stopIndex] ?? null
      : null;

  // Live Contextual Inter-Agent Wall Street Communication & Brief Ring-Edge Huddle Coordinator
  const canRunInterAgentComm =
    !isScenePaused &&
    !expandedMonitor &&
    !isMeetingModalOpen &&
    !isMeetingActive &&
    effectiveOfficeMood === 'NEUTRAL' &&
    !activeScoutRelay &&
    !flipVetoState &&
    !deliveryState;

  useEffect(() => {
    if (!canRunInterAgentComm) {
      setInterAgentComm((prev) => (prev === null ? prev : null));
      return;
    }

    let phaseTimer = 0;
    let clearTimer = 0;
    let nextTimer = 0;
    let cancelled = false;

    const launchNextExchange = () => {
      if (cancelled) return;
      const { engine: eng, feed: fd, tradesCount } = latestEngineCommRef.current;
      const cycle = ++commCycleCountRef.current;
      const bid = fd?.bid ?? eng.bid;
      const ask = fd?.ask ?? eng.ask;
      const spot = fd?.xauusd ?? (bid + ask) / 2;
      const spread = Math.max(0, ask - bid);
      const bias = eng.effectiveBias ?? eng.dmsBias ?? 'HOLD';
      const adx = eng.adx14 ?? 0;
      const session = eng.activeSession || 'Global';
      const hasOpenBuy = eng.openPositions.some((p) => p.direction === 'BUY');
      const hasOpenSell = eng.openPositions.some((p) => p.direction === 'SELL');
      const dt = eng.downTopFlip ?? fd?.downTopFlip;

      type PairBlueprint = {
        fromDesk: DeskNumber;
        toDesk: DeskNumber;
        promptText: string;
        replyText: string;
        accentHex: number;
        allowHuddle?: boolean;
      };

      const candidates: PairBlueprint[] = [];

      if (hasOpenBuy) {
        candidates.push({
          fromDesk: 2,
          toDesk: 5,
          promptText: `BUY aktif $${spot.toFixed(1)}, kunci BE & trail?`,
          replyText: `Lot ${eng.lotSize.toFixed(2)} & SL M1 aman, kawal!`,
          accentHex: 0xfbbf24,
        });
      }
      if (hasOpenSell) {
        candidates.push({
          fromDesk: 3,
          toDesk: 5,
          promptText: `SELL jalan $${spot.toFixed(1)}, jaga trail ketat!`,
          replyText: `Copy M3! Margin sehat, BE siap kunci!`,
          accentHex: 0xc084fc,
        });
      }
      const cooldownRemSec =
        eng.cooldownUntil > Date.now()
          ? Math.max(0, Math.ceil((eng.cooldownUntil - Date.now()) / 1000))
          : 0;
      if (cooldownRemSec > 0 || adx < 20) {
        candidates.push({
          fromDesk: 5,
          toDesk: 1,
          promptText:
            cooldownRemSec > 0
              ? `Cooldown ${cooldownRemSec}s, tahan entry!`
              : `ADX ${adx.toFixed(1)} rendah, disiplin standby!`,
          replyText: `Copy Risk! Bracket OCO tahan dulu!`,
          accentHex: 0xf59e0b,
          allowHuddle: true,
        });
      }
      const atrSyn = eng.atrVolatilitySynergy ?? fd?.atrVolatilitySynergy;
      const m5Guard = atrSyn?.meja5AtrGuard;
      if (m5Guard) {
        candidates.push({
          fromDesk: 5,
          toDesk: 7,
          promptText:
            m5Guard.guardTier === 'BLOKIR'
              ? `Data M5 → AI: ATR $${m5Guard.liveAtrM15.toFixed(2)} (${m5Guard.rollingRatio.toFixed(2)}x) melewati batas darurat ${m5Guard.sessionKey} $${m5Guard.adaptiveCeilingUsd.toFixed(2)}!`
              : m5Guard.guardTier === 'WASPADA'
                ? `Catatan M5 → AI: ATR ${m5Guard.sessionKey} $${m5Guard.liveAtrM15.toFixed(2)} (${m5Guard.rollingRatio.toFixed(2)}x) WASPADA (Spread $0.22)!`
                : `Data M5 → AI: ATR ${m5Guard.sessionKey} $${m5Guard.liveAtrM15.toFixed(2)}/$${m5Guard.adaptiveCeilingUsd.toFixed(2)} (${m5Guard.rollingRatio.toFixed(2)}x) NORMAL!`,
          replyText:
            m5Guard.guardTier === 'BLOKIR'
              ? `Diterima M5! AI Indikator aktifkan VETO darurat sementara!`
              : m5Guard.guardTier === 'WASPADA'
                ? `Copy M5! Entry tetap jalan: OCO +12% & Ring Squad +6 Skor!`
                : `Copy M5! OCO & Ring Squad lanjut standar (Spread $0.22)!`,
          accentHex:
            m5Guard.guardTier === 'BLOKIR'
              ? 0xf43f5e
              : m5Guard.guardTier === 'WASPADA'
                ? 0xf59e0b
                : 0x38bdf8,
        });
      }
      if (atrSyn) {
        candidates.push({
          fromDesk: 7,
          toDesk: 1,
          promptText: atrSyn.blocksNewEntry
            ? `ATR ${atrSyn.activeProfileKey} $${atrSyn.atrM15.toFixed(2)} ${atrSyn.volatilityRegimeLabel}! Tahan OCO!`
            : `Rule ATR ${atrSyn.activeProfileKey}: OCO ${atrSyn.appliedOcoMult.toFixed(2)}x · SL ${atrSyn.appliedSlMult.toFixed(2)}x!`,
          replyText: atrSyn.blocksNewEntry
            ? `Siap AI! OCO ditahan sampai volatility mereda!`
            : `Copy M7! Jarak OCO & SL adaptif sinkron!`,
          accentHex: atrSyn.blocksNewEntry ? 0xf43f5e : 0x38bdf8,
        });
      }
      if (dt && (dt.flipReady || dt.downTopScore >= 45)) {
        const vetoA = dt.proactiveScout?.vetoAssessment;
        const vetoActive = dt.proactiveScout?.auditorVerdict === 'REJECTED_DANGEROUS_FLIP' || vetoA?.isVetoed;
        candidates.push({
          fromDesk: 4,
          toDesk: 7,
          promptText: `Scout M1: ${dt.structureTrigger} (${dt.downTopScore}/${dt.minRequiredScore})!`,
          replyText: vetoActive
            ? `VETO M4! Bahaya ${vetoA?.dangerScore ?? 0}/${vetoA?.vetoThreshold ?? 60}, blokir OCO!`
            : `Diterima M4! Cek ATR sesi & 6-TF ADX/DMS!`,
          accentHex: vetoActive ? 0xf43f5e : 0x34d399,
          allowHuddle: !eng.isRunning && !vetoActive,
        });
      }

      // Core Wall Street floor coordination exchanges always available in rotation
      candidates.push(
        {
          fromDesk: 1,
          toDesk: 7,
          promptText: `OCO siap $${spot.toFixed(1)}, bias ${bias} valid?`,
          replyText:
            bias === 'HOLD'
              ? `6-TF netral, pantau breakout ADX dulu!`
              : `6-TF ${bias} valid (ADX ${adx.toFixed(1)}), lanjut!`,
          accentHex: 0x38bdf8,
          allowHuddle: !eng.isRunning && adx < 22,
        },
        {
          fromDesk: 6,
          toDesk: 1,
          promptText: `Sesi ${session} · Spread $${spread.toFixed(2)}, aman!`,
          replyText: `Copy Jurnal! Jarak OCO ikut spread live!`,
          accentHex: 0x7dd3fc,
          allowHuddle: !eng.isRunning,
        },
        {
          fromDesk: 6,
          toDesk: 7,
          promptText: `Jurnal (${tradesCount}T) & kalender makro sinkron!`,
          replyText: `Bagus M6! Terus pantau berita USD!`,
          accentHex: 0x22d3ee,
        },
        {
          fromDesk: 4,
          toDesk: 2,
          promptText: `Momentum M1 mengarah ${bias}, siap kawal?`,
          replyText: `Siap Scout! Trail & BE langsung aktif!`,
          accentHex: 0x34d399,
          allowHuddle: !eng.isRunning,
        }
      );

      const picked = candidates[cycle % candidates.length];
      // Brief standby Ring-Edge Huddle every 3rd eligible cycle when robot isn't mid-execution
      const canHuddleNow =
        Boolean(picked.allowHuddle) &&
        cycle % 3 === 0 &&
        picked.fromDesk !== 7 &&
        picked.toDesk !== 7 &&
        eng.openPositions.length === 0;

      const commId = Date.now();
      setInterAgentComm({
        id: commId,
        fromDesk: picked.fromDesk,
        toDesk: picked.toDesk,
        phase: 'CALL',
        promptText: picked.promptText,
        replyText: picked.replyText,
        accentHex: picked.accentHex,
        isHuddle: canHuddleNow,
      });

      phaseTimer = window.setTimeout(() => {
        if (cancelled) return;
        setInterAgentComm((prev) =>
          prev && prev.id === commId ? { ...prev, phase: 'REPLY' } : prev
        );
      }, 3200);

      clearTimer = window.setTimeout(() => {
        if (cancelled) return;
        setInterAgentComm((prev) => (prev && prev.id === commId ? null : prev));
        nextTimer = window.setTimeout(launchNextExchange, 2000);
      }, 6600);
    };

    nextTimer = window.setTimeout(launchNextExchange, 1400);

    return () => {
      cancelled = true;
      window.clearTimeout(phaseTimer);
      window.clearTimeout(clearTimer);
      window.clearTimeout(nextTimer);
    };
  }, [canRunInterAgentComm]);

  // Priority 3D Reporting Animation (Meja 5 -> Meja 7 AI Indikator) on Guard Tier / Session shift or manual calibration
  const liveMeja5Guard =
    engine.atrVolatilitySynergy?.meja5AtrGuard ??
    feed?.atrVolatilitySynergy?.meja5AtrGuard ??
    null;

  useEffect(() => {
    if (!liveMeja5Guard?.reportId) return;
    if (lastTriggeredMeja5ReportIdRef.current === liveMeja5Guard.reportId) return;
    lastTriggeredMeja5ReportIdRef.current = liveMeja5Guard.reportId;

    const commId = Date.now();
    const accentHex =
      liveMeja5Guard.guardTier === 'BLOKIR'
        ? 0xf43f5e
        : liveMeja5Guard.guardTier === 'WASPADA'
          ? 0xf59e0b
          : 0x38bdf8;
    const promptText =
      liveMeja5Guard.guardTier === 'BLOKIR'
        ? `Lapor M7! ATR $${liveMeja5Guard.liveAtrM15.toFixed(2)} (${liveMeja5Guard.rollingRatio.toFixed(2)}x) > $${liveMeja5Guard.adaptiveCeilingUsd.toFixed(2)} — BLOKIR!`
        : liveMeja5Guard.guardTier === 'WASPADA'
          ? `Lapor M7! ATR ${liveMeja5Guard.sessionKey} $${liveMeja5Guard.liveAtrM15.toFixed(2)} (${liveMeja5Guard.rollingRatio.toFixed(2)}x) WASPADA!`
          : `Lapor M7! Guard ATR ${liveMeja5Guard.sessionKey} ≤$${liveMeja5Guard.adaptiveCeilingUsd.toFixed(2)} (${liveMeja5Guard.rollingRatio.toFixed(2)}x) NORMAL!`;
    const replyText =
      liveMeja5Guard.guardTier === 'BLOKIR'
        ? `Sync AI! Tahan OCO & VETO ICT-DMS Ring Squad!`
        : liveMeja5Guard.guardTier === 'WASPADA'
          ? `Sync AI! Lebarkan OCO & Ring Squad +10 Skor + Wajib OTE!`
          : `Sync AI! OCO & Ring Squad aktif mode standar!`;

    setPriorityMeja5Comm({
      id: commId,
      fromDesk: 5,
      toDesk: 7,
      phase: 'CALL',
      promptText,
      replyText,
      accentHex,
      isHuddle: false,
    });

    const tReply = window.setTimeout(() => {
      setPriorityMeja5Comm((prev) =>
        prev && prev.id === commId ? { ...prev, phase: 'REPLY' } : prev
      );
    }, 3100);
    const tClear = window.setTimeout(() => {
      setPriorityMeja5Comm((prev) => (prev && prev.id === commId ? null : prev));
    }, 6600);

    return () => {
      window.clearTimeout(tReply);
      window.clearTimeout(tClear);
    };
  }, [liveMeja5Guard?.reportId]);

  const activeInterAgentComm = canRunInterAgentComm
    ? (priorityMeja5Comm ?? interAgentComm)
    : null;

  const isDeskExecutingOrder = (deskId: DeskNumber) => {
    if (deskId === 7) {
      return (
        isAuditorWorking ||
        Boolean(deliveryState) ||
        Boolean(
          activeScoutRelay &&
            (activeScoutRelay.phase === 'M7_AUDIT' ||
              activeScoutRelay.phase === 'M7_TO_M1' ||
              activeScoutRelay.phase === 'RETURN')
        )
      );
    }
    if (deskId === 4 && activeScoutRelay && (activeScoutRelay.phase === 'M4_TO_M7' || activeScoutRelay.phase === 'M7_AUDIT')) {
      return true;
    }
    if (deskId === 1 && activeScoutRelay && activeScoutRelay.phase === 'M7_TO_M1') {
      return true;
    }
    if (activeDeliveryStop && activeDeliveryStop.deskId === deskId) {
      return true;
    }
    if (!engine.isRunning) return false;
    if (deskId === 4 && isFlipJumpActive) return true;
    if (deskId === 6 && isJournalBlinking) return true;
    return isActiveOrderCondition && engine.activeDesk === deskId;
  };

  // Build synchronized 3D Roblox agent states directly from the existing animation state machines
  const agents3D: Agent3DSyncState[] = DESKS_META.map((desk) => {
    if (desk.id === 7) {
      const spec7 = DESK_COORDS[7];
      const meet7 = MEETING_ROOM_COORDS[7];
      const relayPhase7 = activeScoutRelay?.phase ?? null;
      const isRelayWalking7 = relayPhase7 === 'M7_TO_M1' || relayPhase7 === 'RETURN';
      const isRelayAuditing7 = relayPhase7 === 'M7_AUDIT';
      const phase = isMeetingActive || activeScoutRelay ? null : deliveryState?.phase ?? null;
      const isWalking7 = isRelayWalking7 || phase === 'TO_DESK' || phase === 'RETURN';
      const isScolding7 = isRelayAuditing7 || phase === 'BRIEF_DESK';

      const targetDeskCoord =
        !isMeetingActive && !activeScoutRelay && activeDeliveryStop
          ? DESK_COORDS[activeDeliveryStop.deskId]
          : null;

      const posX7 = isMeetingActive
        ? meet7.x
        : relayPhase7 === 'M7_TO_M1'
        ? DESK_COORDS[1].homeX + 5.2
        : relayPhase7
        ? spec7.homeX
        : targetDeskCoord
        ? targetDeskCoord.homeX + (50 - targetDeskCoord.homeX) * 0.24
        : spec7.homeX;
      const posY7 = isMeetingActive
        ? meet7.y
        : relayPhase7 === 'M7_TO_M1'
        ? DESK_COORDS[1].homeY - 3.6
        : relayPhase7
        ? spec7.homeY
        : targetDeskCoord
        ? targetDeskCoord.homeY + (51.7 - targetDeskCoord.homeY) * 0.24
        : spec7.homeY;

      const cloudText = isAuditorWorking
        ? 'Mengaudit 6 tim...'
        : auditorReasoning.trim()
        ? auditorReasoning.trim()
        : 'Memantau ADX/DMS 6-TF...';

      const isCooldownDirective = deliveryState?.event.action === 'COOLDOWN';
      const meetingBubble7 =
        isMeetingActive && activeMeetingSpeakerDesk === 7
          ? resolvedMeeting?.aiSynthesis
            ? `AI: ${resolvedMeeting.aiSynthesis.slice(0, 42)}...`
            : FALLBACK_MEETING_BUBBLES[7]
          : isMeetingActive
          ? `Mimpin Rapat (${meetingRemainingSec}s)`
          : null;
      const relayBubble7 = activeScoutRelay
        ? relayPhase7 === 'M4_TO_M7'
          ? 'Menerima sinyal Down-Top M4 FLIP...'
          : relayPhase7 === 'M7_AUDIT' || relayPhase7 === 'M7_TO_M1'
          ? activeScoutRelay.event.auditorCommand
          : `OCO ${activeScoutRelay.event.direction} dikunci! Kembali ke ruang AI...`
        : null;
      const activeFlipVeto = !isMeetingActive && effectiveOfficeMood === 'NEUTRAL' ? flipVetoState : null;
      const isVetoSpeaker7 = Boolean(activeFlipVeto && activeFlipVeto.phase === 'M7_VETO_BLOCK');
      const vetoBubble7 = activeFlipVeto
        ? activeFlipVeto.phase === 'M4_PROPOSE'
          ? `Audit 3-Pilar M4 FLIP (${activeFlipVeto.event.dangerScore}/${activeFlipVeto.event.vetoThreshold})...`
          : activeFlipVeto.event.meja7VetoSpeech
        : null;
      const scoldBubble = meetingBubble7
        ? meetingBubble7
        : vetoBubble7
        ? vetoBubble7
        : relayBubble7
        ? relayBubble7
        : activeDeliveryStop
        ? `${isCooldownDirective ? '⚠️' : '📢'} [M${activeDeliveryStop.deskId}] ${activeDeliveryStop.speech}`
        : phase === 'RETURN'
        ? 'Jalankan arahan ADX/DMS! Pantau semua tim...'
        : null;

      const animMode7: AgentAnimMode = isMeetingActive
        ? 'MEETING_SEATED'
        : isWalking7
        ? 'WALKING'
        : isScolding7 || isAuditorWorking || engine.isRunning
        ? 'TYPING'
        : 'IDLE';

      const isComm7 = Boolean(
        activeInterAgentComm &&
          (activeInterAgentComm.fromDesk === 7 || activeInterAgentComm.toDesk === 7)
      );
      const isCommSpeaker7 = Boolean(
        activeInterAgentComm &&
          ((activeInterAgentComm.phase === 'CALL' && activeInterAgentComm.fromDesk === 7) ||
            (activeInterAgentComm.phase === 'REPLY' && activeInterAgentComm.toDesk === 7))
      );
      const commPartner7: DeskNumber | null = activeFlipVeto
        ? 4
        : activeInterAgentComm && activeInterAgentComm.fromDesk === 7
        ? activeInterAgentComm.toDesk
        : activeInterAgentComm && activeInterAgentComm.toDesk === 7
        ? activeInterAgentComm.fromDesk
        : null;
      const commBubble7 =
        isCommSpeaker7 && activeInterAgentComm
          ? activeInterAgentComm.phase === 'CALL'
            ? `💬 ${activeInterAgentComm.promptText}`
            : `↪ ${activeInterAgentComm.replyText}`
          : null;

      return {
        deskId: 7,
        meta: desk,
        posX: posX7,
        posY: posY7,
        deskRotationY: 0,
        animMode: animMode7,
        facing: relayPhase7 === 'RETURN' || phase === 'RETURN' ? -1 : 1,
        seatFacing: 1,
        bubbleText:
          ocoSessionLocked && !scoldBubble && !commBubble7
            ? `Meja 7: Catat Standby (${ocoShadowCount} sinyal) 👀`
            : scoldBubble || commBubble7 || cloudText,
        isThoughtBubble: !ocoSessionLocked && !scoldBubble && !commBubble7,
        isCommActive: (isComm7 || Boolean(activeFlipVeto)) && !isWalking7 && !isMeetingActive,
        isCommSpeaker: isCommSpeaker7 && !isWalking7 && !isMeetingActive,
        commPartnerDeskId: commPartner7,
        isActive: isDeskExecutingOrder(7) || Boolean(activeFlipVeto),
        isExecuting: isDeskExecutingOrder(7),
        isPanic: false,
        isFlipping: false,
        isJournalPulse: false,
        isMeetingSpeaker: isMeetingActive && activeMeetingSpeakerDesk === 7,
        isRoaming: isWalking7,
        isVetoSpeaker: isVetoSpeaker7,
        isVetoBlocked: false,
        flipDirection: null,
      };
    }

    const isDeliveryTargetDesk = Boolean(
      !isMeetingActive && !activeScoutRelay && activeDeliveryStop && activeDeliveryStop.deskId === desk.id
    );
    const isScoldedNow = isDeliveryTargetDesk;
    const isM4RelayActive = Boolean(
      activeScoutRelay &&
        desk.id === 4 &&
        (activeScoutRelay.phase === 'M4_TO_M7' ||
          activeScoutRelay.phase === 'M7_AUDIT' ||
          activeScoutRelay.phase === 'M7_TO_M1')
    );
    const isM1RelayReceiving = Boolean(
      activeScoutRelay && desk.id === 1 && activeScoutRelay.phase === 'M7_TO_M1'
    );

    const isDeskActive =
      isScoldedNow ||
      isM4RelayActive ||
      isM1RelayReceiving ||
      (engine.isRunning && engine.activeDesk === desk.id);
    const isDeskPanic =
      !isMeetingActive &&
      desk.id === 4 &&
      isCooldownActive &&
      !idleTransitions[desk.id] &&
      !isDeliveryTargetDesk &&
      !isM4RelayActive;
    const isDeskJournal = !isMeetingActive && desk.id === 6 && isJournalBlinking;
    const isDeskFlipping =
      !isMeetingActive &&
      desk.id === 4 &&
      isFlipJumpActive &&
      !isDeskPanic &&
      !isDeliveryTargetDesk &&
      !isM4RelayActive;

    const idleTr =
      effectiveOfficeMood === 'NEUTRAL' &&
      canRoamIdleOrCooldown &&
      !isScoldedNow &&
      !isM4RelayActive &&
      !isM1RelayReceiving
        ? idleTransitions[desk.id]
        : undefined;
    const isThisAgentTransitioning = Boolean(idleTr) || isM4RelayActive;

    const isThisCommActive = Boolean(
      activeInterAgentComm &&
        !idleTr &&
        !isDeskPanic &&
        !isDeskFlipping &&
        !isM4RelayActive &&
        !isM1RelayReceiving &&
        !isScoldedNow &&
        (activeInterAgentComm.fromDesk === desk.id || activeInterAgentComm.toDesk === desk.id)
    );
    const isThisCommSpeaker = Boolean(
      isThisCommActive &&
        activeInterAgentComm &&
        ((activeInterAgentComm.phase === 'CALL' && activeInterAgentComm.fromDesk === desk.id) ||
          (activeInterAgentComm.phase === 'REPLY' && activeInterAgentComm.toDesk === desk.id))
    );
    const commPartnerDeskId: DeskNumber | null =
      isThisCommActive && activeInterAgentComm
        ? activeInterAgentComm.fromDesk === desk.id
          ? activeInterAgentComm.toDesk
          : activeInterAgentComm.fromDesk
        : null;
    const isHuddleHere = Boolean(isThisCommActive && activeInterAgentComm?.isHuddle);

    const homeCoord = DESK_COORDS[desk.id];
    const moodCoord = MOOD_FLOOR_COORDS[desk.id];
    const meetingCoord = MEETING_ROOM_COORDS[desk.id];
    const posX = isMeetingActive
      ? meetingCoord.x
      : effectiveOfficeMood === 'PARTY'
      ? moodCoord.x
      : isM4RelayActive &&
        (activeScoutRelay?.phase === 'M4_TO_M7' || activeScoutRelay?.phase === 'M7_AUDIT')
      ? 46.2
      : idleTr
      ? idleTr.x
      : isHuddleHere && activeInterAgentComm
      ? activeInterAgentComm.fromDesk === desk.id
        ? 45.8
        : 54.2
      : homeCoord.homeX;
    const posY = isMeetingActive
      ? meetingCoord.y
      : effectiveOfficeMood === 'PARTY'
      ? moodCoord.y
      : isM4RelayActive &&
        (activeScoutRelay?.phase === 'M4_TO_M7' || activeScoutRelay?.phase === 'M7_AUDIT')
      ? 29.8
      : idleTr
      ? idleTr.y
      : isHuddleHere
      ? 75.5
      : homeCoord.homeY;

    let animMode: AgentAnimMode = 'IDLE';
    if (effectiveOfficeMood === 'PARTY') {
      animMode = 'PARTY_JUMP';
    } else if (isMeetingActive) {
      animMode = 'MEETING_SEATED';
    } else if (isM4RelayActive && activeScoutRelay?.phase === 'M4_TO_M7') {
      animMode = 'WALKING';
    } else if (isM4RelayActive && activeScoutRelay?.phase === 'M7_AUDIT') {
      animMode = 'IDLE';
    } else if (isM4RelayActive && activeScoutRelay?.phase === 'M7_TO_M1') {
      animMode = 'WALKING';
    } else if (isM1RelayReceiving || isScoldedNow) {
      animMode = 'TYPING';
    } else if (isDeskPanic) {
      animMode = 'PANIC';
    } else if (isDeskFlipping) {
      animMode = 'FLIP_JUMP';
    } else if (idleTr && (idleTr.phase === 'WALKING' || idleTr.phase === 'RETURNING')) {
      animMode = 'WALKING';
    } else if (idleTr && idleTr.phase === 'IDLE') {
      animMode = 'IDLE';
    } else if (isHuddleHere) {
      animMode = 'IDLE';
    } else if (engine.isRunning) {
      animMode = 'TYPING';
    }

    if (ocoSessionLocked && !isMeetingActive) {
      animMode = 'TYPING';
    }

    let bubbleText: string | null = null;
    if (ocoSessionLocked && !isMeetingActive) {
      bubbleText = 'Standby / Market Watching 👀';
    } else if (effectiveOfficeMood === 'PARTY') {
      bubbleText = PARTY_CHAT_BUBBLES[(desk.id - 1) % PARTY_CHAT_BUBBLES.length];
    } else if (isMeetingActive) {
      if (activeMeetingSpeakerDesk === desk.id) {
        const agentContribution = resolvedMeeting?.participantInputs.find(
          (inp) => inp.deskId === desk.id
        );
        bubbleText = agentContribution?.proposedFix
          ? `M${desk.id}: ${agentContribution.proposedFix.slice(0, 38)}...`
          : FALLBACK_MEETING_BUBBLES[desk.id];
      } else {
        bubbleText = null;
      }
    } else if (isM4RelayActive && activeScoutRelay) {
      bubbleText =
        activeScoutRelay.phase === 'M7_TO_M1'
          ? 'Laporan diterima AI! Kembali pantau Down-Top...'
          : activeScoutRelay.event.meja4Report;
    } else if (isM1RelayReceiving && activeScoutRelay) {
      bubbleText = activeScoutRelay.event.meja1Ack;
    } else if (isDeliveryTargetDesk && deliveryState?.phase === 'BRIEF_DESK' && activeDeliveryStop) {
      bubbleText = activeDeliveryStop.ack;
    } else if (isDeskPanic) {
      bubbleText = 'COOLDOWN! 😱';
    } else if (isDeskFlipping) {
      bubbleText = `FLIP ${flipDirection || ''}!`;
    } else if (isDeskJournal) {
      bubbleText = 'NEW LOG! 📝';
    } else if (isThisCommSpeaker && activeInterAgentComm) {
      bubbleText =
        activeInterAgentComm.phase === 'CALL'
          ? `💬 ${activeInterAgentComm.promptText}`
          : `↪ ${activeInterAgentComm.replyText}`;
    } else if (idleTr && idleTr.phase !== 'RETURNING') {
      bubbleText = idleTr.bubble;
    } else if (isDeskActive && !isScoldedNow) {
      bubbleText = desk.workingBubble;
    } else if (engine.isRunning && (animTick + desk.id) % 3 === 0) {
      if (desk.id === 4) {
        const dtLive = engine.downTopFlip ?? feed?.downTopFlip;
        if (dtLive) {
          const dtDir =
            dtLive.downTopBias === 'BULLISH'
              ? 'BULL'
              : dtLive.downTopBias === 'BEARISH'
              ? 'BEAR'
              : 'CHOP';
          bubbleText = dtLive.flipReady
            ? `FLIP ${dtDir} ${dtLive.downTopScore}/${dtLive.minRequiredScore}!`
            : `DT ${dtDir} ${dtLive.downTopScore}/${dtLive.minRequiredScore} · ${dtLive.structureTrigger}`;
        } else {
          bubbleText = ENGINE_CHAT_BUBBLES[(animTick + desk.id) % ENGINE_CHAT_BUBBLES.length];
        }
      } else {
        bubbleText = ENGINE_CHAT_BUBBLES[(animTick + desk.id) % ENGINE_CHAT_BUBBLES.length];
      }
    }

    const activeFlipVetoForDesk =
      !isMeetingActive && effectiveOfficeMood === 'NEUTRAL' && desk.id === 4 ? flipVetoState : null;
    const isM4VetoBlockedNow = Boolean(
      activeFlipVetoForDesk && activeFlipVetoForDesk.phase === 'M7_VETO_BLOCK'
    );

    if (activeFlipVetoForDesk) {
      bubbleText =
        activeFlipVetoForDesk.phase === 'M4_PROPOSE'
          ? activeFlipVetoForDesk.event.meja4Proposal
          : activeFlipVetoForDesk.event.meja4Ack;
    }

    const agentFacing: 1 | -1 = isM4RelayActive
      ? activeScoutRelay?.phase === 'M7_TO_M1'
        ? 1
        : -1
      : idleTr?.facing ?? 1;
    const agentSeatFacing: 1 | -1 = isMeetingActive
      ? meetingCoord.seatFacing
      : isM4RelayActive && activeScoutRelay?.phase === 'M7_AUDIT'
      ? -1
      : idleTr?.seatFacing ?? 1;

    return {
      deskId: desk.id,
      meta: desk,
      posX,
      posY,
      deskRotationY: homeCoord.rotY ?? 0,
      animMode,
      facing: agentFacing,
      seatFacing: agentSeatFacing,
      bubbleText,
      isCommActive: isThisCommActive || Boolean(activeFlipVetoForDesk),
      isCommSpeaker:
        isThisCommSpeaker ||
        Boolean(activeFlipVetoForDesk && activeFlipVetoForDesk.phase === 'M4_PROPOSE'),
      commPartnerDeskId: activeFlipVetoForDesk ? 7 : commPartnerDeskId,
      isActive: isDeskActive || Boolean(activeFlipVetoForDesk),
      isExecuting: isDeskExecutingOrder(desk.id),
      isPanic: isDeskPanic,
      isFlipping: isDeskFlipping,
      isJournalPulse: isDeskJournal,
      isMeetingSpeaker: isMeetingActive && activeMeetingSpeakerDesk === desk.id,
      isRoaming: isThisAgentTransitioning || isHuddleHere,
      isVetoSpeaker: false,
      isVetoBlocked: isM4VetoBlockedNow,
      flipDirection,
    };
  });

  return (
    <section
      aria-label="Lantai Bursa Wall Street 3D Interaktif"
      className="relative w-full h-full flex items-center justify-center overflow-hidden m-0 p-0 bg-[#050a16]"
    >
      {/* Red Alert / Cooldown Flash Overlay */}
      {showFlashOverlay && (
        <div className="pointer-events-none absolute inset-0 z-30 bg-rose-600/35 border-4 border-rose-500 animate-red-flash" />
      )}

      {/* Full-Viewport Interactive 3D Wall Street Trading Floor */}
      <RobloxOfficeScene3D
        desksMeta={DESKS_META}
        deskHomeCoords={DESK_COORDS}
        meetingCoords={MEETING_ROOM_COORDS}
        agents={agents3D}
        engine={engine}
        feed={feed}
        trades={trades}
        selectedDesk={selectedDesk}
        officeMood={effectiveOfficeMood}
        isMeetingActive={isMeetingActive}
        meetingRemainingSec={meetingRemainingSec}
        isMeetingLoss={isMeetingLoss}
        isMeetingFinalSynthesis={isMeetingFinalSynthesis}
        activeMeetingSpeakerDesk={activeMeetingSpeakerDesk}
        activeScoutRelay={activeScoutRelay}
        activeFlipVeto={
          !isMeetingActive && effectiveOfficeMood === 'NEUTRAL' ? flipVetoState : null
        }
        activeInterAgentComm={activeInterAgentComm}
        ringSquad={ringSquad ?? engine.ringSquad ?? feed?.ringSquad ?? null}
        sessionTargets={resolvedSessionTargets}
        killSwitchActive={killSwitchActive}
        newsIntel={newsIntel}
        ocoLogCount={ocoLogCount}
        ictLogCount={ictLogCount}
        exnessBalanceIdr={exnessBalanceIdr}
        onSelectDesk={onSelectDesk}
        onSelectRingAgent={onSelectRingAgent}
        onOpenMeeting={() => setIsMeetingModalOpen(true)}
        onOpenMonitor={(tab) => {
          if (onOpenWallLcd) {
            onOpenWallLcd(tab);
          } else {
            setExpandedMonitor(tab === 'CHART' ? 'CHART' : tab === 'PNL' ? 'PNL' : 'TREND');
          }
        }}
        show3dLabels={show3dLabels}
        onToggle3dLabels={onToggle3dLabels}
        isPaused={Boolean(isScenePaused || expandedMonitor || isMeetingModalOpen)}
      />

      {/* Compact Tactical FLIP VETO Banner (Meja 7 -> Meja 4 Block) */}
      <AnimatePresence>
        {flipVetoState && !isMeetingActive && !showMeetingCompletedFlash && (
          <motion.div
            key={`flip-veto-banner-${flipVetoState.event.id}`}
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 z-30 px-3 py-1.5 bg-[#200912]/95 border border-rose-500 font-mono tabular-nums text-[10px] sm:text-xs font-extrabold text-rose-100 shadow-lg flex items-center gap-2 whitespace-nowrap"
          >
            <span className="text-rose-300">VETO AI INDIKATOR (M7 ⟶ M4)</span>
            <span className="text-slate-500">·</span>
            <span className="text-amber-300">
              FLIP {flipVetoState.event.proposedDirection} DITOLAK ({flipVetoState.event.dangerScore}/{flipVetoState.event.vetoThreshold})
            </span>
            <span className="text-slate-500 hidden sm:inline">·</span>
            <span className="text-rose-200 hidden sm:inline">
              {flipVetoState.phase === 'M4_PROPOSE'
                ? 'M4 melapor sinyal FLIP — Meja 7 audit 3-pilar'
                : `${flipVetoState.event.shortHeadline} · OCO Diblokir`}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Compact Tactical Scout Relay Banner */}
      <AnimatePresence>
        {activeScoutRelay && !flipVetoState && !showMeetingCompletedFlash && (
          <motion.div
            key={`scout-relay-banner-${activeScoutRelay.event.id}`}
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.25 }}
            className={`pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 z-40 px-3 py-1.5 border-2 font-mono text-[10px] sm:text-xs font-extrabold shadow-lg flex items-center gap-2 whitespace-nowrap ${
              activeScoutRelay.event.overridesTopDown6Tf
                ? 'bg-[#1a1204]/95 border-amber-400 text-amber-200'
                : 'bg-[#071821]/95 border-emerald-400 text-emerald-200'
            }`}
          >
            <span>ESTAFET M4 ⟶ AI INDICATOR ⟶ M1 OCO</span>
            <span className="text-slate-500">·</span>
            <span
              className={
                activeScoutRelay.event.direction === 'BUY' ? 'text-emerald-300' : 'text-rose-300'
              }
            >
              {activeScoutRelay.event.overridesTopDown6Tf
                ? `OVERRIDE 6-TF (${activeScoutRelay.event.topDownBiasBeforeOverride}→${activeScoutRelay.event.direction})`
                : `${activeScoutRelay.event.mode} ${activeScoutRelay.event.direction}`}
            </span>
            <span className="text-slate-500 hidden sm:inline">·</span>
            <span className="text-cyan-200 hidden sm:inline">
              {activeScoutRelay.phase === 'M4_TO_M7'
                ? 'M4 melapor ke AI Indicator'
                : activeScoutRelay.phase === 'M7_AUDIT'
                ? 'AI Indicator verifikasi & otorisasi'
                : activeScoutRelay.phase === 'M7_TO_M1'
                ? `Perintah M1: ${activeScoutRelay.event.direction} LIMIT + STOP`
                : 'Estafet selesai · Kembali ke meja'}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* TOAST BIR PARTY (REWARD SL+) OVERLAY */}
      {effectiveOfficeMood === 'PARTY' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 overflow-hidden bg-amber-400/10"
          >
            {BEER_TOAST_DROPS.map((drop, idx) => (
              <span
                key={idx}
                style={{
                  left: drop.left,
                  animationDelay: drop.delay,
                  animationDuration: drop.duration,
                }}
                className="absolute -top-6 text-lg sm:text-2xl animate-beer-fall select-none drop-shadow-[1px_2px_0_rgba(0,0,0,0.55)]"
              >
                {drop.icon}
              </span>
            ))}
          </div>
          <div className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 z-30 px-3.5 py-1.5 bg-amber-300 border-2 border-[#7c2d12] font-mono font-extrabold text-xs sm:text-sm text-[#451a03] shadow-lg whitespace-nowrap">
            🍻 REWARD SL+ PROFIT! SEMUA AGEN TOAST BIR! 🍺
          </div>
        </>
      )}

      {/* 30-SECOND BRAINSTORMING MEETING HUD BANNER */}
      <AnimatePresence mode="wait">
        {isMeetingActive ? (
          <motion.button
            key="meeting-hud-active"
            type="button"
            onClick={() => setIsMeetingModalOpen(true)}
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            className={`absolute left-1/2 top-14 -translate-x-1/2 z-40 px-3 py-2 bg-[#071121]/95 hover:bg-[#0d1c33] border-2 font-mono text-left shadow-xl cursor-pointer flex items-center gap-3 overflow-hidden max-w-[92%] ${
              isMeetingFinalSynthesis
                ? 'border-emerald-300'
                : isMeetingLoss
                ? 'border-amber-300'
                : 'border-cyan-300'
            }`}
          >
            <div className="relative w-9 h-9 shrink-0 flex items-center justify-center">
              <svg className="w-9 h-9 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="rgba(15, 23, 42, 0.85)"
                  stroke="rgba(51, 65, 85, 0.9)"
                  strokeWidth="3"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke={
                    isMeetingFinalSynthesis
                      ? '#34d399'
                      : isMeetingLoss
                      ? '#fbbf24'
                      : '#22d3ee'
                  }
                  strokeWidth="3"
                  strokeLinecap="square"
                  strokeDasharray={meetingRingCircumference}
                  strokeDashoffset={meetingRingOffset}
                  className="transition-[stroke-dashoffset] duration-500 ease-linear"
                />
              </svg>
              <span className="absolute font-mono font-extrabold text-[11px] text-white tabular-nums">
                {meetingRemainingSec}s
              </span>
            </div>

            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-2 text-[11px] sm:text-xs whitespace-nowrap">
                <span
                  className={`font-extrabold ${
                    isMeetingFinalSynthesis
                      ? 'text-emerald-300'
                      : isMeetingLoss
                      ? 'text-rose-400'
                      : 'text-amber-300'
                  }`}
                >
                  RUANG RAPAT · {resolvedMeeting?.triggerLabel ?? 'SL BE/SL-'}
                </span>
                {resolvedMeeting?.triggerDirection && (
                  <span className="text-slate-300 font-bold">
                    {resolvedMeeting.triggerDirection}
                    {resolvedMeeting.triggerPnlFormatted
                      ? ` (${resolvedMeeting.triggerPnlFormatted})`
                      : ''}
                  </span>
                )}
                <span className="text-slate-500 hidden sm:inline">|</span>
                <span className="text-cyan-200 font-bold hidden sm:inline">
                  {isMeetingFinalSynthesis
                    ? 'AI INDICATOR KUNCI ARAHAN BARU'
                    : 'JEDA OCO & FLIP 30S'}
                </span>
              </div>

              <div className="flex items-center gap-1 text-[9px] sm:text-[10px] font-bold">
                {([1, 2, 3, 4, 5, 6, 7] as DeskNumber[]).map((deskId) => {
                  const isSpeaking = activeMeetingSpeakerDesk === deskId;
                  const isDone = deskId < activeMeetingSpeakerDesk;
                  return (
                    <span
                      key={`roster-${deskId}`}
                      className={`px-1.5 py-0.5 border font-mono leading-none transition-colors ${
                        isSpeaking
                          ? deskId === 7
                            ? 'bg-emerald-300 text-slate-950 border-white'
                            : 'bg-cyan-300 text-slate-950 border-white'
                          : isDone
                          ? 'bg-emerald-950/90 text-emerald-300 border-emerald-600/80'
                          : 'bg-slate-900/90 text-slate-400 border-slate-700'
                      }`}
                    >
                      {deskId === 7 ? 'AI' : `M${deskId}`}
                    </span>
                  );
                })}
                <span className="ml-1 text-[9px] sm:text-[10px] text-slate-300 truncate max-w-[140px] sm:max-w-[200px]">
                  {activeMeetingSpeakerDesk === 7
                    ? 'Sintesis Komando'
                    : `Bicara: Meja ${activeMeetingSpeakerDesk}`}
                </span>
              </div>
            </div>

            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 inset-x-0 h-[3px] bg-slate-900"
            >
              <div
                style={{ width: `${meetingProgressPct}%` }}
                className={`h-full transition-[width] duration-500 ease-linear ${
                  isMeetingFinalSynthesis
                    ? 'bg-emerald-400'
                    : isMeetingLoss
                    ? 'bg-amber-400'
                    : 'bg-cyan-400'
                }`}
              />
            </div>
          </motion.button>
        ) : showMeetingCompletedFlash ? (
          <motion.div
            key="meeting-hud-complete"
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 z-40 px-3.5 py-1.5 bg-emerald-950/95 border-2 border-emerald-300 font-mono text-xs sm:text-sm text-emerald-100 shadow-xl flex items-center gap-2 whitespace-nowrap"
          >
            <span className="font-extrabold text-emerald-300">
              RAPAT {lastMeetingTriggerRef.current} SELESAI
            </span>
            <span className="text-emerald-600">·</span>
            <span className="font-bold">ARAHAN BARU AI INDICATOR AKTIF · AGEN KEMBALI KE MEJA</span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Interactive Expanded Front Monitor Modal when clicking any of the 3 monitor bays */}
      {expandedMonitor && (
        <ExpandedFrontMonitorModal
          activeTab={expandedMonitor}
          onSelectTab={setExpandedMonitor}
          engine={engine}
          feed={feed}
          trades={trades}
          onClose={() => setExpandedMonitor(null)}
        />
      )}

      {/* Ruang Rapat 30 Detik — Notulen Brainstorming Modal */}
      {isMeetingModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6"
          onClick={() => setIsMeetingModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[84vh] flex flex-col bg-[#080d18] border-2 border-cyan-400/80 shadow-[0_16px_48px_rgba(0,0,0,0.85)] rounded-sm overflow-hidden font-mono text-slate-100"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#0f172a] border-b border-slate-700">
              <div className="space-y-0.5">
                <div className="text-xs sm:text-sm font-extrabold text-cyan-300 tracking-wide">
                  RUANG RAPAT AI AGENT (DI ATAS RUANG AI INDICATOR)
                </div>
                <div className="text-[11px] text-slate-300 tabular-nums">
                  {isMeetingActive
                    ? `RAPAT BERLANGSUNG · SISA ${meetingRemainingSec}s · JEDA OCO & FLIP AKTIF`
                    : resolvedMeeting
                    ? `NOTULEN RAPAT TERAKHIR · PEMICU ${resolvedMeeting.triggerLabel} (${resolvedMeeting.triggerDirection})`
                    : 'BELUM ADA SESI RAPAT PASCA SL BE / SL- SAAT INI'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMeetingModalOpen(false)}
                className="flex items-center gap-1 px-2.5 py-1 bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-bold rounded-[2px] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {!resolvedMeeting ? (
                <div className="p-3 bg-[#0c1424] border border-slate-800 rounded text-slate-300 leading-relaxed">
                  Ruang Rapat otomatis aktif selama <strong className="text-cyan-300">30 detik</strong> setiap kali terjadi{' '}
                  <strong className="text-amber-300">SL BE</strong> atau <strong className="text-rose-300">SL-</strong>.
                  Seluruh 7 Agent AI berkumpul di ruang ini untuk brainstorming akar masalah (menjeda OCO dan FLIP selama rapat), lalu AI Indicator merumuskan perintah yang lebih akurat ke Meja 1–6.
                </div>
              ) : (
                <>
                  <div className="p-3 bg-[#0b1322] border border-slate-800 rounded flex flex-wrap items-center justify-between gap-2 tabular-nums">
                    <span>
                      Pemicu:{' '}
                      <strong className={resolvedMeeting.triggerStatus === 'LOSS' ? 'text-rose-300' : 'text-amber-300'}>
                        {resolvedMeeting.triggerLabel} ({resolvedMeeting.triggerDirection})
                      </strong>{' '}
                      · PnL <strong className="text-slate-100">{resolvedMeeting.triggerPnlFormatted}</strong>
                    </span>
                    <span className="text-cyan-300 font-bold">
                      {isMeetingActive ? `SISA ${meetingRemainingSec} DETIK` : 'RAPAT SELESAI · ARAHAN DITERAPKAN'}
                    </span>
                  </div>

                  <div className="p-3 bg-[#091822] border border-cyan-700/70 rounded space-y-1.5">
                    <div className="text-[11px] font-extrabold text-cyan-300 uppercase">
                      Sintesis &amp; Perintah Baru AI Indicator (Meja 7)
                    </div>
                    <p className="text-slate-100 leading-relaxed">{resolvedMeeting.aiSynthesis}</p>
                    {resolvedMeeting.appliedCorrections.length > 0 && (
                      <div className="text-[11px] text-amber-200 pt-1 border-t border-cyan-900/70">
                        Koreksi Diterapkan: {resolvedMeeting.appliedCorrections.join(' · ')}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-bold text-slate-400 uppercase">
                      Masukan &amp; Brainstorming 6 Agent Meja
                    </div>
                    <div className="divide-y divide-slate-800 border border-slate-800 rounded bg-[#070c16]">
                      {resolvedMeeting.participantInputs.map((item) => (
                        <div key={item.deskId} className="p-2.5 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-cyan-300">
                              {item.deskName} · {item.roleLabel}
                            </span>
                            <span className="text-[11px] text-emerald-300 font-bold">{item.proposedFix}</span>
                          </div>
                          <div className="text-slate-300 leading-snug">{item.feedback}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export const PixelOfficeRoom = React.memo(PixelOfficeRoomInner);
