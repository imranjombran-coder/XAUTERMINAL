import React from 'react';
import { AlertOctagon } from 'lucide-react';

interface KillSwitchModalProps {
  isOpen: boolean;
  isActive: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const KillSwitchModal: React.FC<KillSwitchModalProps> = ({
  isOpen,
  isActive,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4 font-mono">
      <div className="w-full max-w-md bg-[#0c080a] border-2 border-rose-600 rounded-sm shadow-2xl p-5 space-y-4">
        <div className="flex items-center gap-3 text-rose-500">
          <AlertOctagon className="w-8 h-8 animate-bounce shrink-0" />
          <div>
            <h3 className="text-sm font-extrabold tracking-wider text-rose-400">
              {isActive ? 'DISARM EMERGENCY KILL SWITCH' : 'EMERGENCY ROBOT KILL SWITCH'}
            </h3>
            <span className="text-[10px] text-gray-400">PROTOKOL PENGAMANAN MESIN OCO</span>
          </div>
        </div>

        <div className="p-3 bg-black/80 border border-rose-900/60 rounded text-xs text-gray-200 space-y-2 leading-relaxed">
          {isActive ? (
            <p>
              Mesin OCO saat ini dalam status <strong className="text-rose-400">TERKUNCI (HALTED)</strong>. Membuka kunci akan mengizinkan Robot Engine memasang OCO, Trailing SL, dan Flip Trigger kembali.
            </p>
          ) : (
            <p>
              Mengaktifkan Kill Switch akan <strong className="text-rose-400">MEMATIKAN ROBOT ENGINE SEGERA</strong>, menghentikan pemasangan OCO baru, Instant BE, Trailing SL, maupun Flip Market Order ke Exness API.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-800">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-gray-300 rounded border border-gray-700 text-xs transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-1.5 font-bold text-xs rounded transition-all shadow-lg cursor-pointer ${
              isActive
                ? 'bg-emerald-600 hover:bg-emerald-500 text-black shadow-emerald-950'
                : 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-950 animate-pulse'
            }`}
          >
            {isActive ? 'Nonaktifkan Halt & Lanjutkan' : 'KONFIRMASI ENGAGE KILL SWITCH'}
          </button>
        </div>
      </div>
    </div>
  );
};
