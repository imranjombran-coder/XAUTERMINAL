import React, { useEffect, useRef } from 'react';
import { Terminal } from 'lucide-react';
import { TerminalLog } from '../types/terminal';

interface TerminalLogsProps {
  logs: TerminalLog[];
  isRunning: boolean;
  currentStepMessage?: string;
  onClearLogs?: () => void;
  maxHeightClass?: string;
}

export const TerminalLogs: React.FC<TerminalLogsProps> = ({
  logs,
  isRunning,
  currentStepMessage,
  onClearLogs,
  maxHeightClass = 'max-h-[240px]',
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, currentStepMessage]);

  return (
    <div className="bg-[#050507] border border-[#1f2937] rounded-sm font-mono text-xs overflow-hidden flex flex-col">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#090a0f] border-b border-[#18202f] shrink-0">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-emerald-400" />
          <span className="font-bold text-gray-200 tracking-wider">LOG TERMINAL ROBOT</span>
          {isRunning && (
            <span className="flex items-center gap-1 text-[11px] text-emerald-300 bg-emerald-950/50 px-1.5 py-0.5 rounded border border-emerald-600/40">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              8S ENGINE LOOP
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {onClearLogs && (
            <button
              type="button"
              onClick={onClearLogs}
              className="text-xs text-gray-400 hover:text-gray-200 cursor-pointer"
            >
              Clear
            </button>
          )}
          <span
            title="Log CCTV (Meja 1–6) dibersihkan otomatis setiap 2 jam atau saat mencapai 500 entri"
            className="text-[10.5px] text-slate-400 font-mono tabular-nums"
          >
            Auto-Clean 2j/500 · {logs.length}
          </span>
          <span className="text-[11px] text-gray-400 font-mono">OCO.SYS</span>
        </div>
      </div>

      <div
        ref={scrollRef}
        className={`p-2.5 ${maxHeightClass} overflow-y-auto space-y-1.5 font-mono text-xs sm:text-[13px] select-text bg-black/90 scroll-smooth`}
      >
        {logs.length === 0 ? (
          <div className="text-gray-400 py-4 text-center">
            Mesin OCO standby. Klik &quot;START ROBOT ENGINE&quot; untuk memulai loop 8 detik.
          </div>
        ) : (
          logs.map((log) => {
            let badgeColor = 'text-gray-400 border-gray-800 bg-gray-900/50';
            let textColor = 'text-gray-300';

            if (log.division.includes('1.') || log.type === 'cyber') {
              badgeColor = 'text-sky-400 border-sky-800/60 bg-sky-950/40';
              textColor = 'text-sky-200';
            } else if (log.division.includes('2.')) {
              badgeColor = 'text-emerald-400 border-emerald-800/60 bg-emerald-950/40';
              textColor = 'text-emerald-200';
            } else if (log.division.includes('3.')) {
              badgeColor = 'text-purple-400 border-purple-800/60 bg-purple-950/40';
              textColor = 'text-purple-200';
            } else if (log.division.includes('4.')) {
              badgeColor = 'text-amber-400 border-amber-800/60 bg-amber-950/40';
              textColor = 'text-amber-200';
            } else if (log.division.includes('6.')) {
              badgeColor = 'text-teal-400 border-teal-800/60 bg-teal-950/40';
              textColor = 'text-teal-200';
            } else if (log.type === 'success') {
              badgeColor = 'text-emerald-400 border-emerald-800/60 bg-emerald-950/40';
              textColor = 'text-emerald-300';
            } else if (log.type === 'warning' || log.type === 'error') {
              badgeColor = 'text-rose-400 border-rose-800/60 bg-rose-950/40';
              textColor = 'text-rose-300';
            }

            return (
              <div key={log.id} className="flex items-start gap-1.5 leading-snug">
                <span className="text-gray-500 shrink-0 text-[11px]">{log.timestamp}</span>
                <span className={`px-1.5 py-0.5 border rounded text-[11px] font-bold shrink-0 leading-none ${badgeColor}`}>
                  {log.division}
                </span>
                <span className={`whitespace-pre-wrap break-words min-w-0 flex-1 ${textColor}`}>{log.message}</span>
              </div>
            );
          })
        )}

        {isRunning && currentStepMessage && (
          <div className="flex items-center gap-1.5 text-cyan-300 pt-0.5">
            <span className="text-gray-500 text-[11px]">LIVE</span>
            <span className="px-1.5 py-0.5 border rounded text-[11px] font-bold border-cyan-600 bg-cyan-950/50 text-cyan-300 leading-none">
              [ENGINE]
            </span>
            <span>{currentStepMessage}</span>
          </div>
        )}
      </div>
    </div>
  );
};
