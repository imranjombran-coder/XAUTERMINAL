import React, { useEffect } from 'react';
import { CheckCircle2, AlertTriangle, Zap, X, TrendingUp, TrendingDown } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'TRIGGER' | 'TP' | 'SL' | 'INFO' | 'SUCCESS' | 'ERROR' | 'WARN';
  message: string;
  subMessage?: string;
  timestamp: string;
  tag?: string;
}

interface TerminalToastProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const TerminalToast: React.FC<TerminalToastProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-16 right-4 z-[60] flex flex-col gap-2 max-w-sm pointer-events-none font-mono">
      {toasts.map((toast) => {
        const isTp = toast.type === 'TP' || toast.type === 'SUCCESS';
        const isSl = toast.type === 'SL' || toast.type === 'ERROR';
        const isTrigger = toast.type === 'TRIGGER' || toast.type === 'WARN';
        const isInfo = toast.type === 'INFO';

        const bg = isTp
          ? 'bg-[#051a0e] border-emerald-500 text-emerald-300 shadow-emerald-950/80'
          : isSl
          ? 'bg-[#1e070a] border-rose-500 text-rose-300 shadow-rose-950/80'
          : isInfo
          ? 'bg-[#06121d] border-cyan-500 text-cyan-300 shadow-cyan-950/80'
          : 'bg-[#080d1a] border-amber-500 text-amber-300 shadow-amber-950/80';

        const border = isTp
          ? 'border-emerald-500'
          : isSl
          ? 'border-rose-500'
          : isInfo
          ? 'border-cyan-500'
          : 'border-amber-500';

        const headerLabel =
          toast.tag ||
          (toast.type === 'SUCCESS'
            ? '[EXNESS API: ORDER DISPATCHED]'
            : toast.type === 'ERROR'
            ? '[EXNESS API: GAGAL]'
            : toast.type === 'WARN'
            ? '[EXNESS API: PERINGATAN]'
            : toast.type === 'TP'
            ? '[AUTO-EXEC: HIT TAKE PROFIT]'
            : toast.type === 'SL'
            ? '[AUTO-EXEC: HIT STOP LOSS]'
            : isInfo
            ? '[M15 SYNC / DESK NOTIFICATION]'
            : '[SHADOW TRADING: TRIGGERED]');

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto p-3.5 rounded border-2 shadow-2xl transition-all duration-200 animate-in slide-in-from-right-10 flex items-start gap-3 ${bg} ${border}`}
          >
            <div className="mt-0.5 flex-shrink-0">
              {isTp && <CheckCircle2 className="w-5 h-5 text-emerald-400 animate-bounce" />}
              {isSl && <AlertTriangle className="w-5 h-5 text-rose-400 animate-pulse" />}
              {isTrigger && <Zap className="w-5 h-5 text-amber-400 animate-pulse" />}
              {isInfo && <Zap className="w-5 h-5 text-cyan-400" />}
            </div>

            <div className="flex-1 space-y-0.5 text-xs">
              <div className="flex items-center justify-between text-[10px] text-gray-400">
                <span className="font-extrabold tracking-wider">{headerLabel}</span>
                <span>{toast.timestamp}</span>
              </div>
              <div className="font-extrabold text-sm text-white leading-snug">
                {toast.message}
              </div>
              {toast.subMessage && (
                <div className="text-[11px] text-gray-300 font-sans">
                  {toast.subMessage}
                </div>
              )}
            </div>

            <button
              onClick={() => onDismiss(toast.id)}
              className="text-gray-400 hover:text-white p-0.5 rounded transition-colors flex-shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
