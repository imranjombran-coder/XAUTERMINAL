import React, { useEffect, useId, useRef, useState } from 'react';
import { Maximize2, TrendingUp } from 'lucide-react';

declare global {
  interface Window {
    TradingView?: {
      widget: new (config: Record<string, unknown>) => unknown;
    };
  }
}

interface TradingViewChartMonitorProps {
  symbol?: string;
  interval?: string;
  livePrice?: number;
  priceChange?: number;
  className?: string;
  onExpand?: () => void;
}

const TV_SCRIPT_SRC = 'https://s3.tradingview.com/tv.js';
let tvScriptPromise: Promise<void> | null = null;

export function buildTradingViewEmbedUrl(params: {
  containerId: string;
  symbol?: string;
  interval?: string;
  compact?: boolean;
}): string {
  const symbol = params.symbol || 'OANDA:XAUUSD';
  const interval = params.interval || '15';
  const compactFlags = params.compact
    ? '&hidesidetoolbar=1&hidetoptoolbar=1&symboledit=0'
    : '&hidesidetoolbar=0&hidetoptoolbar=0&symboledit=1';
  return `https://s.tradingview.com/widgetembed/?frameElementId=${encodeURIComponent(
    params.containerId
  )}&symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(
    interval
  )}${compactFlags}&saveimage=0&toolbarbg=060b14&studies=[]&theme=dark&style=1&timezone=Asia%2FMakassar&locale=id`;
}

export function loadTradingViewScript(timeoutMs = 8000): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.TradingView?.widget) return Promise.resolve();
  if (tvScriptPromise) return tvScriptPromise;

  tvScriptPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finishOk = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (window.TradingView?.widget) {
        resolve();
      } else {
        tvScriptPromise = null;
        reject(new Error('TradingView tv.js termuat tetapi widget tidak tersedia'));
      }
    };
    const finishErr = (msg: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      tvScriptPromise = null;
      reject(new Error(msg));
    };

    const timer = window.setTimeout(() => {
      finishErr('Timeout memuat TradingView tv.js');
    }, timeoutMs);

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${TV_SCRIPT_SRC}"]`
    );
    if (existing) {
      if (window.TradingView?.widget) {
        finishOk();
        return;
      }
      if (existing.dataset.tvLoaded === 'true') {
        finishErr('Script TradingView sudah selesai tetapi widget tidak aktif');
        return;
      }
      existing.addEventListener('load', finishOk, { once: true });
      existing.addEventListener('error', () => finishErr('TradingView tv.js gagal dimuat'), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = TV_SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      script.dataset.tvLoaded = 'true';
      finishOk();
    };
    script.onerror = () => {
      script.remove();
      finishErr('TradingView tv.js gagal dimuat');
    };
    document.head.appendChild(script);
  });

  return tvScriptPromise;
}

const VIRTUAL_W = 640;
const VIRTUAL_H = 180;

/**
 * Real TradingView Widget embedded inside the front monitor screen of the pixel office.
 * Invokes `new window.TradingView.widget(...)` cleanly and scales proportionally to fit
 * the exact monitor bezel without clipping or overflowing.
 */
export const TradingViewChartMonitor: React.FC<TradingViewChartMonitorProps> = ({
  symbol = 'OANDA:XAUUSD',
  interval = '15',
  livePrice,
  priceChange = 0,
  className = '',
  onExpand,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const containerId = `tv-front-monitor-${reactId}`;
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [scaleBox, setScaleBox] = useState<{ sx: number; sy: number }>({
    sx: 0.35,
    sy: 0.35,
  });
  const [useIframeFallback, setUseIframeFallback] = useState<boolean>(false);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;

    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setScaleBox({
          sx: rect.width / VIRTUAL_W,
          sy: rect.height / VIRTUAL_H,
        });
      }
    };

    updateScale();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateScale);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  useEffect(() => {
    let cancelled = false;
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
            toolbar_bg: '#060b14',
            enable_publishing: false,
            hide_top_toolbar: true,
            hide_side_toolbar: true,
            hide_legend: true,
            hide_volume: true,
            allow_symbol_change: false,
            save_image: false,
            withdateranges: false,
            details: false,
            calendar: false,
            backgroundColor: '#060b14',
            gridColor: 'rgba(30, 41, 59, 0.45)',
            container_id: containerId,
          });
          setUseIframeFallback(false);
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
    <div
      ref={frameRef}
      aria-label="Monitor TradingView Live Chart XAUUSD"
      className={`overflow-hidden bg-[#060b14] border border-cyan-500/55 shadow-[inset_0_0_8px_rgba(6,182,212,0.22)] group ${className}`}
    >
      {/* Proportionally scaled virtual viewport so TradingView renders crisply inside the wall monitor */}
      <div
        style={{
          width: `${VIRTUAL_W}px`,
          height: `${VIRTUAL_H}px`,
          transform: `scale(${scaleBox.sx}, ${scaleBox.sy})`,
          transformOrigin: 'top left',
        }}
        className="absolute top-0 left-0 bg-[#060b14]"
      >
        {useIframeFallback ? (
          <iframe
            title="TradingView XAUUSD Live Chart"
            src={embedUrl}
            onLoad={() => setIsLoaded(true)}
            className="w-full h-full border-0 block"
          />
        ) : (
          <div id={containerId} className="w-full h-full" />
        )}
      </div>

      {/* Subtle loading label before TradingView widget paints */}
      {!isLoaded && !useIframeFallback && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#060b14]/85 text-cyan-300 font-mono text-[9px] font-bold gap-1">
          <TrendingUp className="w-3 h-3" />
          <span>TV XAUUSD...</span>
        </div>
      )}

      {/* Subtle top-left live symbol & spot price tag */}
      <div
        style={{ fontSize: 'clamp(7px, 0.72cqw, 10px)' }}
        className="pointer-events-none absolute top-0.5 left-0.5 px-1 py-[1px] bg-black/75 border border-cyan-500/40 rounded-[1px] font-mono font-bold text-cyan-200 leading-tight flex items-center gap-1 tabular-nums"
      >
        <span>XAUUSD M15</span>
        {typeof livePrice === 'number' && livePrice > 0 && (
          <span className={isUp ? 'text-emerald-300' : 'text-rose-300'}>
            {isUp ? '▲' : '▼'} ${livePrice.toFixed(2)}
          </span>
        )}
      </div>

      {onExpand && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onExpand();
          }}
          title="Klik untuk memperbesar Grafik TradingView XAUUSD"
          aria-label="Klik untuk memperbesar Grafik TradingView XAUUSD"
          className="absolute inset-0 z-20 cursor-pointer bg-transparent hover:bg-cyan-400/10 hover:ring-1 hover:ring-inset hover:ring-cyan-300/90 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-300"
        >
          <span className="opacity-75 group-hover:opacity-100 transition-opacity absolute top-0.5 right-0.5 p-0.5 bg-slate-950/90 border border-cyan-400/80 text-cyan-200 group-hover:bg-cyan-400 group-hover:text-black rounded-[2px]">
            <Maximize2 className="w-2.5 h-2.5" />
          </span>
        </button>
      )}
    </div>
  );
};
