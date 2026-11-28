import React from 'react';
import { RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import {
  EngineFeedData,
  ExnessAccountSummary,
  OcoEngineSnapshot,
} from '../../types/terminal';
import { formatRupiahPlain } from '../../utils/storage';

interface WallStreetTickerStripProps {
  feed: EngineFeedData;
  engine: OcoEngineSnapshot;
  exnessAccount: ExnessAccountSummary;
  activeSession: string;
  isRefreshingFeeds: boolean;
  onRefreshFeeds: () => void;
  onRefreshBalance: () => void;
  onDiagnoseBalanceError: () => void;
}

const WallStreetTickerStripInner: React.FC<WallStreetTickerStripProps> = ({
  feed,
  engine,
  exnessAccount,
  activeSession,
  isRefreshingFeeds,
  onRefreshFeeds,
  onRefreshBalance,
  onDiagnoseBalanceError,
}) => {
  const spread = Math.max(0, feed.ask - feed.bid);
  const isUp = feed.xauusdChange >= 0;
  const topDown = engine.topDown;
  const scorePassed = engine.entryAllowed;

  return (
    <div
      role="region"
      aria-label="Strip Ticker Pasar Wall Street XAUUSD"
      className="shrink-0 bg-[#18202c] border-b border-[#394659] px-3 py-1.5 flex items-center justify-between gap-3 overflow-x-auto text-xs tabular-nums"
    >
      {/* Left: Spot XAUUSD Bid/Ask, Spread, USD/IDR & Exness Live Account */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-400">XAUUSD</span>
          <span
            className="font-mono font-bold text-amber-300 text-[13px]"
            title={`Sumber Harga Live: ${feed.priceSource || 'Spot BBO'}`}
          >
            ${feed.bid.toFixed(2)} / ${feed.ask.toFixed(2)}
          </span>
          <span
            className={`inline-flex items-center gap-0.5 font-mono font-semibold text-[11px] ${
              isUp ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {isUp ? (
              <TrendingUp className="w-3 h-3" />
            ) : (
              <TrendingDown className="w-3 h-3" />
            )}
            {isUp ? '+' : ''}
            {feed.xauusdChange.toFixed(2)}
          </span>
          <button
            type="button"
            onClick={onRefreshFeeds}
            title="Refresh harga pasar live Spot XAUUSD"
            className="p-0.5 text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`w-3 h-3 ${isRefreshingFeeds ? 'animate-spin text-sky-300' : ''}`}
            />
          </button>
        </div>

        <span className="text-slate-600" aria-hidden="true">|</span>

        <div className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
          <span>
            <span className="text-slate-500">SPR</span> ${spread.toFixed(2)}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span>
            <span className="text-slate-500">USD/IDR</span>{' '}
            {feed.usdIdr.toLocaleString('id-ID')}
          </span>
        </div>

        <span className="text-slate-600" aria-hidden="true">|</span>

        {/* Exness Account Balance / Equity */}
        <div className="flex items-center gap-1.5 font-mono text-[11px]">
          <span className="text-slate-500">EXNESS</span>
          {exnessAccount.status === 'success' && exnessAccount.balance !== null ? (
            <>
              <span
                className="font-bold text-emerald-300"
                title={
                  exnessAccount.updatedAt
                    ? `Diperbarui: ${new Date(exnessAccount.updatedAt).toLocaleTimeString('id-ID')}`
                    : 'Saldo Akun Exness Live'
                }
              >
                {formatRupiahPlain(exnessAccount.balance)}
              </span>
              {exnessAccount.equity !== null && (
                <span className="hidden xl:inline text-sky-300">
                  · Eq {formatRupiahPlain(exnessAccount.equity)}
                </span>
              )}
              <button
                type="button"
                onClick={onRefreshBalance}
                title="Refresh saldo akun Exness"
                className="p-0.5 text-slate-400 hover:text-emerald-300 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-2.5 h-2.5" />
              </button>
            </>
          ) : exnessAccount.status === 'loading' ? (
            <span className="text-slate-400">Menyinkronkan...</span>
          ) : exnessAccount.status === 'error' ? (
            <button
              type="button"
              onClick={onDiagnoseBalanceError}
              title={exnessAccount.errorMessage || 'Klik untuk melihat detail error Exness'}
              className="text-rose-400 hover:text-rose-300 font-semibold cursor-pointer underline underline-offset-2"
            >
              Error ({exnessAccount.errorLabel || 'API'})
            </button>
          ) : (
            <span className="text-slate-400">Standby</span>
          )}
        </div>
      </div>

      {/* Right: Active WITA Session, 6-TF Top-Down Score & Multi-TF ADX */}
      <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">SESI</span>
          <span
            className={`font-bold ${
              engine.isWeekendWita ? 'text-rose-400' : 'text-slate-100'
            }`}
          >
            {engine.isWeekendWita ? 'WEEKEND CLOSED' : activeSession.toUpperCase()}
          </span>
          <span className="text-slate-400">· {engine.witaTimeLabel}</span>
        </div>

        <span className="text-slate-600" aria-hidden="true">|</span>

        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">6-TF</span>
          <span
            className={`font-bold ${
              scorePassed ? 'text-emerald-300' : 'text-amber-300'
            }`}
          >
            {topDown
              ? `${topDown.totalScore}/${topDown.minScoreRequired} ${topDown.consensusBias}`
              : `ADX ${engine.adx14.toFixed(1)}`}
          </span>
          <span
            className={`font-bold ${
              scorePassed ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {scorePassed ? 'OK' : 'WAIT'}
          </span>
        </div>

        <span className="hidden 2xl:inline text-slate-600" aria-hidden="true">|</span>

        <div className="hidden 2xl:flex items-center gap-1.5 text-slate-300">
          <span className="text-slate-500">ADX</span>
          <span>H4 {engine.adx14.toFixed(1)}</span>
          <span className="text-slate-600">·</span>
          <span>M15 {(engine.adxM15 ?? 22.8).toFixed(1)}</span>
          <span className="text-slate-600">·</span>
          <span>M1 {(engine.adxM1 ?? 18.5).toFixed(1)}</span>
        </div>
      </div>
    </div>
  );
};

export const WallStreetTickerStrip = React.memo(WallStreetTickerStripInner);
