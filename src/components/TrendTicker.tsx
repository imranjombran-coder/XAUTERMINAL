import React from 'react';
import { OcoEngineSnapshot } from '../types/terminal';

interface TrendTickerProps {
  engine: Pick<OcoEngineSnapshot, 'adx14' | 'plusDi14' | 'minusDi14'> & {
    currentAdxThreshold?: number;
    effectiveBias?: OcoEngineSnapshot['effectiveBias'];
    dmsBias?: OcoEngineSnapshot['dmsBias'];
    topDown?: OcoEngineSnapshot['topDown'];
  };
  livePrice?: number;
  priceChange?: number;
  compact?: boolean;
  className?: string;
}

/**
 * Office Trend Ticker showing Active 6-TF Trend Direction, true H4 direction + ADX(H4),
 * M15 DI+/DI-, and optional live XAUUSD spot price.
 */
export const TrendTicker: React.FC<TrendTickerProps> = ({
  engine,
  livePrice,
  priceChange = 0,
  compact = false,
  className = '',
}) => {
  const threshold = engine.currentAdxThreshold ?? 33;
  const diDiff = Number(Math.abs(engine.plusDi14 - engine.minusDi14).toFixed(1));
  const isTrending = engine.adx14 >= threshold;
  const hasDirectionalEdge = diDiff >= 1.5;

  const h4Tf = engine.topDown?.timeframes?.find((t) => t.tf === 'H4');
  const h4Bias = h4Tf?.dmsBias ?? 'CHOPPY';
  const h4AdxValue = h4Tf?.adx ?? engine.adx14;
  const active6TfBias =
    engine.effectiveBias === 'BULLISH' || engine.effectiveBias === 'BEARISH'
      ? engine.effectiveBias
      : engine.topDown?.consensusBias === 'BULLISH' || engine.topDown?.consensusBias === 'BEARISH'
        ? engine.topDown.consensusBias
        : engine.topDown && engine.topDown.bullishCount > engine.topDown.bearishCount && engine.topDown.bullishCount >= 3
          ? 'BULLISH'
          : engine.topDown && engine.topDown.bearishCount > engine.topDown.bullishCount && engine.topDown.bearishCount >= 3
            ? 'BEARISH'
            : hasDirectionalEdge && isTrending
              ? engine.plusDi14 > engine.minusDi14
                ? 'BULLISH'
                : 'BEARISH'
              : 'CHOPPY';

  const isBullish = active6TfBias === 'BULLISH';
  const isBearish = active6TfBias === 'BEARISH';
  const h4Diverges = h4Bias !== 'CHOPPY' && active6TfBias !== 'CHOPPY' && h4Bias !== active6TfBias;
  const h4ShortLabel =
    h4Bias === 'BULLISH' ? '▲BULL' : h4Bias === 'BEARISH' ? '▼BEAR' : '◆CHOP';

  const tickerContainerClass = isBullish
    ? 'animate-ticker-pulse-blue border text-blue-200'
    : isBearish
    ? 'animate-ticker-pulse-red border text-rose-200'
    : 'bg-[#071120]/95 border border-cyan-500/55 text-slate-200 shadow-[inset_0_0_8px_rgba(6,182,212,0.2)]';

  const ledDotClass = isBullish
    ? 'bg-blue-400/50 shadow-[0_0_6px_#60a5fa]'
    : isBearish
    ? 'bg-red-500/50 shadow-[0_0_6px_#f87171]'
    : 'bg-amber-400/60';

  const ledSolidClass = isBullish
    ? 'bg-blue-400'
    : isBearish
    ? 'bg-red-500'
    : 'bg-amber-400';

  const trendLabel = compact
    ? isBullish
      ? '▲ BULL'
      : isBearish
      ? '▼ BEAR'
      : isTrending
      ? '◆ CHOP'
      : '◆ SIDE'
    : isBullish
    ? '▲ BULLISH (6-TF)'
    : isBearish
    ? '▼ BEARISH (6-TF)'
    : isTrending
    ? '◆ CHOPPY (6-TF)'
    : '◆ SIDEWAYS';

  if (compact) {
    const isPriceUp = priceChange >= 0;
    return (
      <div
        role="status"
        aria-label={`Monitor Tren: ${trendLabel}, H4 ${h4Bias} ADX ${h4AdxValue.toFixed(1)}, DI+ ${engine.plusDi14.toFixed(1)}, DI- ${engine.minusDi14.toFixed(1)}`}
        className={`w-full h-full flex flex-col justify-between p-[3px] sm:p-1 rounded-[2px] select-none overflow-hidden transition-colors ${tickerContainerClass} ${className}`}
      >
        <div className="flex items-center justify-between gap-1 leading-none border-b border-white/15 pb-[2px]">
          <div className="flex items-center gap-1 min-w-0">
            <span className="relative flex h-1.5 w-1.5 shrink-0">
              {(isBullish || isBearish) && (
                <span
                  className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${ledDotClass}`}
                />
              )}
              <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${ledSolidClass}`} />
            </span>
            <span
              style={{ fontSize: 'clamp(5.5px, 0.56cqw, 9px)' }}
              className={`font-mono font-extrabold tracking-tight truncate ${
                isBullish ? 'text-blue-300' : isBearish ? 'text-red-300' : 'text-amber-300'
              }`}
            >
              {trendLabel}
            </span>
          </div>
          <span
            style={{ fontSize: 'clamp(5.5px, 0.56cqw, 9px)' }}
            className={`font-mono font-extrabold tabular-nums shrink-0 ${
              h4Diverges ? 'text-amber-300' : ''
            }`}
            title={`H4 asli: ${h4Bias} · ADX(H4) ${h4AdxValue.toFixed(1)}`}
          >
            H4 {h4AdxValue.toFixed(0)}{h4Bias === 'BULLISH' ? '▲' : h4Bias === 'BEARISH' ? '▼' : ''}
          </span>
        </div>

        <div
          style={{ fontSize: 'clamp(5px, 0.50cqw, 8.5px)' }}
          className="flex items-center justify-between gap-0.5 font-mono font-bold leading-none tabular-nums"
        >
          <span className={engine.plusDi14 > engine.minusDi14 ? 'text-blue-300' : 'opacity-80'}>
            +{engine.plusDi14.toFixed(1)}
          </span>
          <span className="opacity-40">/</span>
          <span className={engine.minusDi14 > engine.plusDi14 ? 'text-red-300' : 'opacity-80'}>
            -{engine.minusDi14.toFixed(1)}
          </span>
        </div>

        <div
          style={{ fontSize: 'clamp(5.5px, 0.56cqw, 9px)' }}
          className="flex items-center justify-between gap-0.5 font-mono font-extrabold leading-none tabular-nums border-t border-white/15 pt-[2px]"
        >
          <span className="text-amber-300 truncate">
            {typeof livePrice === 'number' && livePrice > 0 ? `$${livePrice.toFixed(1)}` : 'XAU'}
          </span>
          <span className={isPriceUp ? 'text-emerald-300' : 'text-rose-300'}>
            {isPriceUp ? '▲' : '▼'}
            {Math.abs(priceChange).toFixed(1)}%
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={`Wall Ticker: ${trendLabel}, H4 ${h4Bias} ADX(H4) ${h4AdxValue.toFixed(1)}, DI+ ${engine.plusDi14.toFixed(1)}, DI- ${engine.minusDi14.toFixed(1)}`}
      className={`px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-[2px] select-none transition-colors border-2 ${tickerContainerClass} ${className}`}
    >
      {/* Wall Mount Brackets */}
      <span
        aria-hidden="true"
        className="absolute -top-[5px] left-[16%] w-[5px] h-[4px] bg-[#0e0e11]"
      />
      <span
        aria-hidden="true"
        className="absolute -top-[5px] right-[16%] w-[5px] h-[4px] bg-[#0e0e11]"
      />

      <div className="flex items-center justify-between gap-2 leading-tight">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {(isBullish || isBearish) && (
              <span
                className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${ledDotClass}`}
              />
            )}
            <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${ledSolidClass}`} />
          </span>

          <span
            style={{ fontSize: 'clamp(9.5px, 1.02cqw, 14px)' }}
            className={`font-mono font-extrabold tracking-tight truncate ${
              isBullish
                ? 'text-blue-300'
                : isBearish
                ? 'text-red-300'
                : 'text-amber-300'
            }`}
          >
            {trendLabel}
          </span>
        </div>

        <span
          style={{ fontSize: 'clamp(9px, 0.96cqw, 13px)' }}
          className="font-mono font-extrabold tabular-nums opacity-95 shrink-0 whitespace-nowrap"
        >
          ADX(H4) {h4AdxValue.toFixed(1)}{' '}
          <span
            className={
              h4Bias === 'BULLISH'
                ? 'text-blue-300'
                : h4Bias === 'BEARISH'
                ? 'text-rose-300'
                : 'text-amber-300'
            }
          >
            ({h4ShortLabel})
          </span>
        </span>
      </div>

      <div
        style={{ fontSize: 'clamp(9px, 0.96cqw, 13px)' }}
        className="mt-1 flex items-center justify-between gap-2 font-mono font-bold leading-tight tabular-nums border-t border-white/15 pt-1"
      >
        <span
          className={
            engine.plusDi14 > engine.minusDi14 ? 'text-blue-300 font-extrabold' : 'opacity-85'
          }
        >
          DI+(M15) {engine.plusDi14.toFixed(1)}
        </span>
        <span className="opacity-45">|</span>
        <span
          className={
            engine.minusDi14 > engine.plusDi14 ? 'text-red-300 font-extrabold' : 'opacity-85'
          }
        >
          DI-(M15) {engine.minusDi14.toFixed(1)}
        </span>
      </div>
    </div>
  );
};
