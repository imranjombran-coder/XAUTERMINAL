import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Maximize2, Minimize2, Terminal } from 'lucide-react';
import { TerminalLog } from '../types/terminal';

interface TerminalLogsProps {
  logs: TerminalLog[];
  isRunning: boolean;
  currentStepMessage?: string;
  onClearLogs?: () => void;
  maxHeightClass?: string;
  variant?: 'default' | 'transparentOverlay';
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  isExpandedSize?: boolean;
  onToggleExpandSize?: () => void;
}

export const TerminalLogs: React.FC<TerminalLogsProps> = ({
  logs,
  isRunning,
  currentStepMessage,
  onClearLogs,
  maxHeightClass = 'max-h-[240px]',
  variant = 'default',
  isCollapsed = false,
  onToggleCollapse,
  isExpandedSize = false,
  onToggleExpandSize,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const isOverlay = variant === 'transparentOverlay';

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  useEffect(() => {
    if (!isCollapsed && scrollRef.current && isNearBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, currentStepMessage, isCollapsed, isExpandedSize]);

  const latestLog = logs.length > 0 ? logs[logs.length - 1] : null;

  return (
    <div
      className={
        isOverlay
          ? 'bg-[#050811]/45 hover:bg-[#050811]/65 focus-within:bg-[#050811]/72 backdrop-blur-[2px] border border-cyan-400/35 rounded-[4px] shadow-[0_10px_30px_rgba(0,0,0,0.45)] transition-colors duration-150 font-mono text-xs overflow-hidden flex flex-col'
          : 'bg-[#050507] border border-[#1f2937] rounded-sm font-mono text-xs overflow-hidden flex flex-col'
      }
    >
      <div
        className={
          isOverlay
            ? 'flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#08101d]/60 border-b border-cyan-400/20 shrink-0'
            : 'flex items-center justify-between px-3 py-1.5 bg-[#090a0f] border-b border-[#18202f] shrink-0'
        }
      >
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-bold text-slate-100 tracking-wider whitespace-nowrap">
            LOG TERMINAL ROBOT
          </span>
          {isRunning && (
            <span className="text-[10.5px] font-bold text-emerald-300 whitespace-nowrap tabular-nums">
              · 8S LOOP
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            title="Log CCTV (Meja 1–6) dibersihkan otomatis setiap 2 jam atau saat mencapai 500 entri"
            className="hidden sm:inline text-[10.5px] text-slate-300/85 font-mono tabular-nums whitespace-nowrap"
          >
            Auto-Clean 2j/500 · {logs.length} · OCO.SYS
          </span>
          {onClearLogs && (
            <button
              type="button"
              onClick={onClearLogs}
              className="px-1.5 py-0.5 text-[11px] text-slate-300 hover:text-white cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-400 rounded-[2px]"
            >
              Clear
            </button>
          )}
          {onToggleExpandSize && !isCollapsed && (
            <button
              type="button"
              onClick={onToggleExpandSize}
              title={isExpandedSize ? 'Perkecil kotak log' : 'Perbesar kotak log'}
              aria-label={isExpandedSize ? 'Perkecil kotak log' : 'Perbesar kotak log'}
              className="p-1 text-slate-300 hover:text-cyan-300 cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400 rounded-[2px]"
            >
              {isExpandedSize ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={isCollapsed ? 'Tampilkan log terminal robot' : 'Minimize log terminal robot'}
              aria-label={isCollapsed ? 'Tampilkan log terminal robot' : 'Minimize log terminal robot'}
              className="p-1 text-slate-300 hover:text-cyan-300 cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400 rounded-[2px]"
            >
              {isCollapsed ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {isCollapsed ? (
        <div
          onClick={onToggleCollapse}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggleCollapse?.();
            }
          }}
          className="px-2.5 py-1.5 text-[11px] text-slate-200 flex items-center gap-2 cursor-pointer hover:bg-white/5 transition-colors"
        >
          {isRunning && currentStepMessage ? (
            <>
              <span className="text-cyan-300 font-bold shrink-0">[ENGINE]</span>
              <span className="truncate">{currentStepMessage}</span>
            </>
          ) : latestLog ? (
            <>
              <span className="text-slate-400 shrink-0 tabular-nums">{latestLog.timestamp}</span>
              <span className="text-cyan-300 font-bold shrink-0">{latestLog.division}</span>
              <span className="truncate text-slate-200">{latestLog.message}</span>
            </>
          ) : (
            <span className="text-slate-400 truncate">
              Mesin OCO standby · Klik untuk membuka log ({logs.length} entri)
            </span>
          )}
        </div>
      ) : (
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className={`p-2.5 ${maxHeightClass} overflow-y-auto space-y-1.5 font-mono text-xs select-text scroll-smooth ${
            isOverlay
              ? 'bg-black/20 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)]'
              : 'sm:text-[13px] bg-black/90'
          }`}
        >
          {logs.length === 0 ? (
            <div className="text-slate-300/80 py-3 text-center">
              Mesin OCO standby. Klik &quot;START ENGINE&quot; untuk memulai loop 8 detik.
            </div>
          ) : (
            logs.map((log) => {
              let badgeColor = 'text-gray-300 border-gray-700/80 bg-gray-900/55';
              let textColor = 'text-gray-100';

              if (log.division.includes('1.') || log.type === 'cyber') {
                badgeColor = 'text-sky-300 border-sky-700/70 bg-sky-950/50';
                textColor = 'text-sky-100';
              } else if (log.division.includes('2.')) {
                badgeColor = 'text-emerald-300 border-emerald-700/70 bg-emerald-950/50';
                textColor = 'text-emerald-100';
              } else if (log.division.includes('3.')) {
                badgeColor = 'text-purple-300 border-purple-700/70 bg-purple-950/50';
                textColor = 'text-purple-100';
              } else if (log.division.includes('4.')) {
                badgeColor = 'text-amber-300 border-amber-700/70 bg-amber-950/50';
                textColor = 'text-amber-100';
              } else if (log.division.includes('6.')) {
                badgeColor = 'text-teal-300 border-teal-700/70 bg-teal-950/50';
                textColor = 'text-teal-100';
              } else if (log.type === 'success') {
                badgeColor = 'text-emerald-300 border-emerald-700/70 bg-emerald-950/50';
                textColor = 'text-emerald-200';
              } else if (log.type === 'warning' || log.type === 'error') {
                badgeColor = 'text-rose-300 border-rose-700/70 bg-rose-950/50';
                textColor = 'text-rose-200';
              }

              return (
                <div key={log.id} className="flex items-start gap-1.5 leading-snug">
                  <span className="text-slate-400 shrink-0 text-[11px] tabular-nums">
                    {log.timestamp}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 border rounded-[2px] text-[10.5px] font-bold shrink-0 leading-none ${badgeColor}`}
                  >
                    {log.division}
                  </span>
                  <span className={`whitespace-pre-wrap break-words min-w-0 flex-1 ${textColor}`}>
                    {log.message}
                  </span>
                </div>
              );
            })
          )}

          {isRunning && currentStepMessage && (
            <div className="flex items-center gap-1.5 text-cyan-200 pt-0.5">
              <span className="text-slate-400 text-[11px] tabular-nums">LIVE</span>
              <span className="px-1.5 py-0.5 border rounded-[2px] text-[10.5px] font-bold border-cyan-500/80 bg-cyan-950/60 text-cyan-200 leading-none">
                [ENGINE]
              </span>
              <span className="min-w-0 break-words">{currentStepMessage}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

