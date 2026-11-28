import React from 'react';
import { ExnessOpenPosition, TradeRecord } from '../types/terminal';
import { formatSignedRupiah } from '../utils/storage';

interface HologramServerPanelProps {
  trades: TradeRecord[];
  baseBalanceIdr: number;
  openPositions?: ExnessOpenPosition[];
  usdIdr?: number;
  className?: string;
}

/**
 * Front-monitor right bay displaying Realized PnL, live Floating PnL (when open),
 * Equity Curve SVG, and Win / BE / Loss tally.
 */
export const HologramServerPanel: React.FC<HologramServerPanelProps> = ({
  trades,
  baseBalanceIdr,
  openPositions = [],
  usdIdr = 16500,
  className = '',
}) => {
  const closedTrades = trades
    .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
    .slice()
    .sort((a, b) => (a.date > b.date ? 1 : -1));

  const wins = closedTrades.filter((t) => t.status === 'WIN').length;
  const bes = closedTrades.filter((t) => t.status === 'BE').length;
  const losses = closedTrades.filter((t) => t.status === 'LOSS').length;
  const totalPnlIdr = closedTrades.reduce((sum, t) => sum + (Number(t.pnlIdr) || 0), 0);

  const floatingUsd = openPositions.reduce(
    (sum, p) => sum + (Number(p.profitUsd ?? p.profit ?? 0) || 0),
    0
  );
  const floatingIdr = Math.round(floatingUsd * (usdIdr || 16500));
  const hasOpen = openPositions.length > 0;

  // Build cumulative equity curve points (in IDR)
  const points: number[] = [baseBalanceIdr || 0];
  let running = baseBalanceIdr || 0;
  for (const t of closedTrades) {
    running += Number(t.pnlIdr) || 0;
    points.push(running);
  }
  if (hasOpen) {
    points.push(running + floatingIdr);
  }
  if (points.length === 1) {
    points.push(running);
  }

  const minVal = Math.min(...points);
  const maxVal = Math.max(...points);
  const span = Math.max(1, maxVal - minVal);
  const svgW = 120;
  const svgH = 38;
  const padY = 4;

  const coords = points.map((val, idx) => {
    const x = (idx / Math.max(1, points.length - 1)) * svgW;
    const y = svgH - padY - ((val - minVal) / span) * (svgH - padY * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const polylineStr = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const areaStr = `0,${svgH} ${polylineStr} ${svgW},${svgH}`;
  const isPositive = totalPnlIdr >= 0;
  const isFloatPositive = floatingUsd >= 0;

  return (
    <div
      aria-label="Monitor PNL dan Equity Curve"
      className={`pointer-events-none flex flex-col justify-between p-[3px] sm:p-1 rounded-[2px] border border-cyan-400/65 bg-[#05101d]/94 shadow-[inset_0_0_8px_rgba(6,182,212,0.22)] text-cyan-100 select-none overflow-hidden ${className}`}
    >
      {/* Top PNL Header Strip */}
      <div className="flex flex-col border-b border-cyan-400/30 pb-[1px] leading-none gap-[1px]">
        <div className="flex items-center justify-between gap-1">
          <span
            style={{ fontSize: 'clamp(5.5px, 0.56cqw, 9px)' }}
            className="font-mono font-extrabold text-cyan-300 tracking-wide truncate"
          >
            PNL REALIZED
          </span>
          <span
            style={{ fontSize: 'clamp(5.5px, 0.54cqw, 8.5px)' }}
            className="font-mono font-bold text-slate-300 shrink-0 tabular-nums"
          >
            {closedTrades.length}T
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-1 min-w-0">
          <span
            style={{ fontSize: 'clamp(6.5px, 0.68cqw, 11px)' }}
            className={`font-mono font-extrabold tabular-nums truncate ${
              isPositive ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            {formatSignedRupiah(totalPnlIdr)}
          </span>
          {hasOpen && (
            <span
              style={{ fontSize: 'clamp(5.5px, 0.54cqw, 8.5px)' }}
              className={`font-mono font-bold tabular-nums shrink-0 ${
                isFloatPositive ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {isFloatPositive ? '+' : '-'}${Math.abs(floatingUsd).toFixed(2)}
            </span>
          )}
        </div>
      </div>

      {/* Mini Equity Curve SVG */}
      <div className="relative flex-1 min-h-0 my-[1px] flex items-center">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="none"
          className="w-full h-full overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="holoEquityGrad" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={isPositive ? '#34d399' : '#fb7185'}
                stopOpacity="0.45"
              />
              <stop
                offset="100%"
                stopColor={isPositive ? '#34d399' : '#fb7185'}
                stopOpacity="0.02"
              />
            </linearGradient>
          </defs>
          <polygon points={areaStr} fill="url(#holoEquityGrad)" />
          <polyline
            fill="none"
            stroke={isPositive ? '#34d399' : '#fb7185'}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylineStr}
          />
          {coords.length > 0 && (
            <circle
              cx={coords[coords.length - 1].x}
              cy={coords[coords.length - 1].y}
              r="2.4"
              fill={isPositive ? '#a7f3d0' : '#fecdd3'}
            />
          )}
        </svg>
      </div>

      {/* Bottom Win / BE / Loss Tally */}
      <div
        style={{ fontSize: 'clamp(5.5px, 0.58cqw, 9.5px)' }}
        className="flex items-center justify-between gap-0.5 border-t border-cyan-400/30 pt-[1px] font-mono font-bold leading-none tabular-nums"
      >
        <span className="text-emerald-300">W:{wins}</span>
        <span className="text-amber-200">B:{bes}</span>
        <span className="text-rose-300">L:{losses}</span>
      </div>
    </div>
  );
};
