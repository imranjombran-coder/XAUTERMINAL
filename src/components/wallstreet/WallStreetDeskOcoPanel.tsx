import React from 'react';
import { Layers } from 'lucide-react';
import { OcoEngineSnapshot } from '../../types/terminal';
import { DESKS_META, DeskNumber } from '../PixelOfficeRoom';
import { computeAdaptiveM1SlUsd } from '../../utils/storage';

interface WallStreetDeskOcoPanelProps {
  engine: OcoEngineSnapshot;
  selectedDesk: DeskNumber | null;
  isAuditorWorking: boolean;
  onSelectDesk: (desk: DeskNumber) => void;
  className?: string;
}

const WallStreetDeskOcoPanelInner: React.FC<WallStreetDeskOcoPanelProps> = ({
  engine,
  selectedDesk,
  isAuditorWorking,
  onSelectDesk,
  className = '',
}) => {
  const effBias =
    engine.effectiveBias ?? (engine.dmsBias === 'CHOPPY' ? 'HOLD' : engine.dmsBias);
  const limDist = engine.limitLegDistanceUsd ?? engine.sellStopDistanceUsd;
  const stpDist = engine.stopLegDistanceUsd ?? engine.buyStopDistanceUsd;
  const adaptiveSl =
    engine.adaptiveSlUsd ?? computeAdaptiveM1SlUsd(engine.adxM1 ?? 18.5).slUsd;

  const ocoSummary =
    effBias === 'BULLISH'
      ? `BL -$${limDist.toFixed(2)} / BS +$${stpDist.toFixed(2)}`
      : effBias === 'BEARISH'
        ? `SL +$${limDist.toFixed(2)} / SS -$${stpDist.toFixed(2)}`
        : engine.biasAlignmentStatus === 'CONFLICT'
          ? 'HOLD · Konflik AI vs 6-TF'
          : 'HOLD · Menunggu Bias';

  const getDeskStatus = (deskId: DeskNumber): { label: string; tone: string } => {
    if (deskId === 7) {
      return isAuditorWorking
        ? { label: 'AUDIT', tone: 'text-sky-300' }
        : { label: 'SIAGA', tone: 'text-emerald-300' };
    }
    if (!engine.isRunning) {
      return { label: 'STANDBY', tone: 'text-slate-400' };
    }
    if (engine.condition === 'PAUSED_COOLDOWN') {
      return { label: 'COOLDOWN', tone: 'text-rose-400' };
    }
    if (engine.activeDesk === deskId) {
      return { label: 'AKTIF', tone: 'text-sky-300' };
    }
    if (deskId === 1 && engine.pendingOrders.length > 0) {
      return { label: `${engine.pendingOrders.length} OCO`, tone: 'text-amber-300' };
    }
    if ((deskId === 2 || deskId === 3) && engine.openPositions.length > 0) {
      const posDir = engine.openPositions[0]?.direction;
      if (deskId === 2 && posDir === 'BUY') {
        return { label: 'TRAIL', tone: 'text-emerald-300' };
      }
      if (deskId === 3 && posDir === 'SELL') {
        return { label: 'TRAIL', tone: 'text-purple-300' };
      }
    }
    return { label: 'READY', tone: 'text-slate-300' };
  };

  return (
    <section
      aria-label="Monitor Status 7 Meja dan Sinyal OCO Aktif"
      className={`flex flex-col bg-[#11161f] border border-[#394659] rounded-[3px] overflow-hidden min-h-0 ${className}`}
    >
      {/* Bezel Header */}
      <div className="shrink-0 bg-[#18202c] border-b border-[#2e3a4a] px-3 py-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">
            Matriks 7 Meja &amp; Sinyal OCO
          </span>
        </div>
        <span
          className={`font-mono text-[11px] font-bold whitespace-nowrap ${
            effBias === 'BULLISH'
              ? 'text-emerald-300'
              : effBias === 'BEARISH'
                ? 'text-rose-300'
                : 'text-amber-300'
          }`}
        >
          {effBias}
        </span>
      </div>

      {/* Body: 7-Desk Matrix + Active OCO Parameters */}
      <div className="flex-1 min-h-0 overflow-y-auto ai-drawer-scroll p-2.5 flex flex-col justify-between gap-2 tabular-nums">
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-1.5">
          {DESKS_META.map((dm) => {
            const isSelected = selectedDesk === dm.id;
            const status = getDeskStatus(dm.id);
            const isActiveDesk =
              (dm.id === 7 && isAuditorWorking) ||
              (engine.isRunning && engine.activeDesk === dm.id);

            return (
              <button
                key={dm.id}
                type="button"
                onClick={() => onSelectDesk(dm.id)}
                title={`${dm.tag} — ${dm.subtitle}`}
                className={`text-left px-2 py-1.5 border rounded-[2px] transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#222c3c] border-amber-400/80'
                    : isActiveDesk
                      ? 'bg-[#162333] border-sky-400/75'
                      : 'bg-[#151c27] border-[#2c3849] hover:border-[#4c5d75] hover:bg-[#1a2331]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-[1px] shrink-0"
                      style={{ backgroundColor: dm.accentHex }}
                      aria-hidden="true"
                    />
                    <span className="font-mono text-[11px] font-bold text-slate-100 truncate">
                      {dm.shortTag}
                    </span>
                  </span>
                  <span className={`font-mono text-[10px] font-bold shrink-0 ${status.tone}`}>
                    {status.label}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">
                  {dm.subtitle}
                </div>
              </button>
            );
          })}
        </div>

        {/* Active OCO Directional Bracket Strip */}
        <div className="border-t border-[#2e3a4a] pt-2 font-mono text-[11px] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-slate-300">
          <span>
            <span className="text-slate-500">OCO:</span>{' '}
            <strong className="text-slate-100">{ocoSummary}</strong>
          </span>
          <span className="text-slate-400">
            Base ${engine.ocoDistanceUsd.toFixed(2)} · SL M1 ${adaptiveSl.toFixed(2)} · Lot{' '}
            {engine.lotSize.toFixed(2)} · Flip {engine.flipsLastHour}/4
          </span>
        </div>
      </div>
    </section>
  );
};

export const WallStreetDeskOcoPanel = React.memo(WallStreetDeskOcoPanelInner);
