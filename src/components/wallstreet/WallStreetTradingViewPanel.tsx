import React, { useEffect, useId, useState } from 'react';
import { Maximize2, TrendingUp } from 'lucide-react';
import {
  buildTradingViewEmbedUrl,
  loadTradingViewScript,
} from '../TradingViewChartMonitor';

export type WallChartInterval = '1' | '5' | '15' | '60' | '240';

const INTERVAL_OPTIONS: { value: WallChartInterval; label: string }[] = [
  { value: '1', label: 'M1' },
  { value: '5', label: 'M5' },
  { value: '15', label: 'M15' },
  { value: '60', label: 'H1' },
  { value: '240', label: 'H4' },
];

interface WallStreetTradingViewPanelProps {
  symbol?: string;
  interval: WallChartInterval;
  onChangeInterval: (next: WallChartInterval) => void;
  livePrice: number;
  priceChange: number;
  onExpand?: () => void;
  className?: string;
}

const WallStreetTradingViewPanelInner: React.FC<WallStreetTradingViewPanelProps> = ({
  symbol = 'OANDA:XAUUSD',
  interval,
  onChangeInterval,
  livePrice,
  priceChange,
  onExpand,
  className = '',
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const containerId = `ws-tv-chart-${reactId}-${interval}`;
  const [useIframeFallback, setUseIframeFallback] = useState<boolean>(false);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setIsLoaded(false);
    setUseIframeFallback(false);

    const host = document.getElementById(containerId);
    if (host) host.innerHTML = '';

    loadTradingViewScript()
      .then(() => {
        if (cancelled) return;
        const target = document.getElementById(containerId);
        if (!target || !window.TradingView?.widget) {
          setUseIframeFallback(true);
          return;
        }
        try {
          new window.TradingView.widget({
            autosize: true,
            symbol,
            interval,
            timezone: 'Asia/Makassar',
            theme: 'dark',
            style: '1',
            locale: 'id',
            toolbar_bg: '#11161f',
            enable_publishing: false,
            hide_top_toolbar: true,
            hide_side_toolbar: true,
            hide_legend: false,
            hide_volume: false,
            allow_symbol_change: false,
            save_image: false,
            withdateranges: false,
            details: false,
            calendar: false,
            backgroundColor: '#11161f',
            gridColor: 'rgba(57, 70, 89, 0.28)',
            container_id: containerId,
          });
          setIsLoaded(true);
        } catch {
          setUseIframeFallback(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUseIframeFallback(true);
        }
      });

    return () => {
      cancelled = true;
      const el = document.getElementById(containerId);
      if (el) el.innerHTML = '';
    };
  }, [containerId, symbol, interval]);

  const embedUrl = buildTradingViewEmbedUrl({
    containerId,
    symbol,
    interval,
    compact: true,
  });

  const isUp = priceChange >= 0;

  return (
    <section
      aria-label="Monitor Chart TradingView XAUUSD Live"
      className={`flex flex-col bg-[#11161f] border border-[#394659] rounded-[3px] overflow-hidden min-h-0 ${className}`}
    >
      {/* Wall Street Monitor Bezel Header */}
      <div className="shrink-0 bg-[#18202c] border-b border-[#2e3a4a] px-3 py-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
            TradingView XAUUSD
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span
            className={`font-mono text-xs font-bold tabular-nums whitespace-nowrap ${
              isUp ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            ${livePrice.toFixed(2)}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            role="group"
            aria-label="Timeframe Chart TradingView"
            className="flex items-center bg-[#11161f] border border-[#334155] rounded-[2px] p-0.5"
          >
            {INTERVAL_OPTIONS.map((opt) => {
              const active = interval === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeInterval(opt.value)}
                  className={`px-1.5 py-0.5 font-mono text-[11px] font-semibold rounded-[1px] cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              title="Perbesar Grafik TradingView Layar Penuh"
              aria-label="Perbesar Grafik TradingView Layar Penuh"
              className="p-1 bg-[#11161f] hover:bg-[#252e3c] border border-[#394659] rounded-[2px] text-slate-300 hover:text-sky-300 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Native Full-Resolution TradingView Viewport */}
      <div className="relative flex-1 min-h-[210px] w-full bg-[#11161f]">
        {useIframeFallback ? (
          <iframe
            key={embedUrl}
            title="TradingView XAUUSD Live Chart"
            src={embedUrl}
            onLoad={() => setIsLoaded(true)}
            className="w-full h-full border-0 block"
          />
        ) : (
          <div id={containerId} className="w-full h-full" />
        )}

        {!isLoaded && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#11161f]/90 text-slate-300 font-mono text-xs gap-2">
            <TrendingUp className="w-4 h-4 text-sky-400" />
            <span>Memuat chart TradingView XAUUSD ({INTERVAL_OPTIONS.find((o) => o.value === interval)?.label})...</span>
          </div>
        )}
      </div>
    </section>
  );
};

export const WallStreetTradingViewPanel = React.memo(WallStreetTradingViewPanelInner);
