import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  ShieldCheck,
  Terminal,
  Link2,
  Copy,
  Check,
  RefreshCw,
  Download,
  Upload,
  HardDrive,
} from 'lucide-react';
import type { DualSessionTargetSnapshot } from '../types/terminal';
import {
  ExnessConfig,
  formatRupiahPlain,
  parseIdrBalanceNumber,
} from '../utils/storage';
import {
  LocalDbBackupData,
  LocalDbBackupPayload,
  LocalDbBackupSummary,
  LocalDbStorageOverview,
  applyLocalDbBackupPayload,
  downloadLocalDbBackupJson,
  getLocalDbStorageOverview,
  localDb,
  parseLocalDbBackupJson,
} from '../utils/localDb';
import { ExnessGatewayDiagnostic } from './ExnessGatewayDiagnostic';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSection?: 'exness' | 'backup';
  currentExnessConfig?: ExnessConfig;
  onSaveExnessConfig?: (config: ExnessConfig) => void;
  liveSessionTargets?: DualSessionTargetSnapshot | null;
  onBackupRestored?: (restoredData: LocalDbBackupData, summary: LocalDbBackupSummary) => void;
}

function formatSignedIdrShort(val: number): string {
  const rounded = Math.round(Number(val) || 0);
  const abs = Math.abs(rounded).toLocaleString('id-ID');
  if (rounded > 0) return `+Rp ${abs}`;
  if (rounded < 0) return `-Rp ${abs}`;
  return 'Rp 0';
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialSection = 'exness',
  currentExnessConfig,
  onSaveExnessConfig,
  liveSessionTargets = null,
  onBackupRestored,
}) => {
  const storedExness = currentExnessConfig ?? localDb.getExnessConfig();
  const [exnessApiKeyInput, setExnessApiKeyInput] = useState<string>(storedExness.apiKey);
  const [exnessSecretKeyInput, setExnessSecretKeyInput] = useState<string>(storedExness.secretKey);
  const [exnessAccountIdInput, setExnessAccountIdInput] = useState<string>(storedExness.accountId);
  const [exnessBaseUrlInput, setExnessBaseUrlInput] = useState<string>(
    storedExness.baseUrl || 'https://api.exness.com'
  );
  const [baseBalanceInput, setBaseBalanceInput] = useState<string>(
    String(storedExness.baseBalanceIdr || 150000)
  );
  const [showExnessApiKey, setShowExnessApiKey] = useState<boolean>(false);
  const [showExnessSecretKey, setShowExnessSecretKey] = useState<boolean>(false);
  const [serverOutboundIp, setServerOutboundIp] = useState<string>('');
  const [ipLoading, setIpLoading] = useState<boolean>(false);
  const [copiedIp, setCopiedIp] = useState<boolean>(false);
  const [exnessFeedback, setExnessFeedback] = useState<{
    status: 'success' | 'error' | 'idle';
    message: string;
  }>({
    status:
      storedExness.apiKey && storedExness.accountId
        ? 'success'
        : storedExness.apiKey && !storedExness.accountId
        ? 'error'
        : 'idle',
    message:
      storedExness.apiKey && storedExness.accountId
        ? `Kredensial Exness API tersimpan untuk Akun #${storedExness.accountId}.`
        : storedExness.apiKey && !storedExness.accountId
        ? 'Account ID belum diisi! Sistem tidak tahu harus trading di akun mana.'
        : '',
  });

  // Backup & Restore LocalStorage (JSON) state
  const backupSectionRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [storageOverview, setStorageOverview] = useState<LocalDbStorageOverview>(() =>
    getLocalDbStorageOverview()
  );
  const [pendingRestore, setPendingRestore] = useState<{
    filename: string;
    payload: LocalDbBackupPayload;
    summary: LocalDbBackupSummary;
  } | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    status: 'success' | 'error' | 'idle';
    message: string;
  }>({ status: 'idle', message: '' });

  useEffect(() => {
    if (!isOpen) return;
    const latestExness = currentExnessConfig ?? localDb.getExnessConfig();
    setExnessApiKeyInput(latestExness.apiKey);
    setExnessSecretKeyInput(latestExness.secretKey);
    setExnessAccountIdInput(latestExness.accountId);
    setExnessBaseUrlInput(latestExness.baseUrl || 'https://api.exness.com');
    setBaseBalanceInput(String(latestExness.baseBalanceIdr || 150000));
    setStorageOverview(getLocalDbStorageOverview());
    setPendingRestore(null);
    setBackupFeedback({ status: 'idle', message: '' });
    setExnessFeedback({
      status:
        latestExness.apiKey && latestExness.accountId
          ? 'success'
          : latestExness.apiKey && !latestExness.accountId
          ? 'error'
          : 'idle',
      message:
        latestExness.apiKey && latestExness.accountId
          ? `Kredensial Exness API tersimpan untuk Akun #${latestExness.accountId}.`
          : latestExness.apiKey && !latestExness.accountId
          ? 'Account ID belum diisi! Sistem tidak tahu harus trading di akun mana.'
          : '',
    });

    if (initialSection === 'backup') {
      window.setTimeout(() => {
        backupSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 90);
    }

    setIpLoading(true);
    fetch('/api/exness/outbound-ip')
      .then((r) => r.json())
      .then((j) => {
        setServerOutboundIp(j?.outboundIp ? String(j.outboundIp) : '');
      })
      .catch(() => {
        setServerOutboundIp('');
      })
      .finally(() => setIpLoading(false));
  }, [isOpen, currentExnessConfig, initialSection]);

  const handleRefreshOutboundIp = () => {
    setIpLoading(true);
    fetch('/api/exness/outbound-ip?refresh=1')
      .then((r) => r.json())
      .then((j) => {
        setServerOutboundIp(j?.outboundIp ? String(j.outboundIp) : '');
      })
      .catch(() => {})
      .finally(() => setIpLoading(false));
  };

  if (!isOpen) return null;

  const handleSaveExness = () => {
    const parsedBase = parseIdrBalanceNumber(baseBalanceInput);
    const cleanUrl =
      exnessBaseUrlInput.trim().replace(/\/+$/, '') || 'https://api.exness.com';
    const nextConfig: ExnessConfig = {
      apiKey: exnessApiKeyInput.trim(),
      secretKey: exnessSecretKeyInput.trim(),
      accountId: exnessAccountIdInput.trim(),
      baseUrl: cleanUrl,
      baseBalanceIdr: parsedBase > 0 ? parsedBase : 150000,
    };
    localDb.saveExnessConfig(nextConfig);
    onSaveExnessConfig?.(nextConfig);
    setStorageOverview(getLocalDbStorageOverview());
    if (!nextConfig.accountId) {
      setExnessFeedback({
        status: 'error',
        message: 'Account ID belum diisi! Sistem tidak tahu harus trading di akun mana.',
      });
      return;
    }
    setExnessFeedback({
      status: nextConfig.apiKey ? 'success' : 'idle',
      message: nextConfig.apiKey
        ? `Exness API Key, Account ID (#${nextConfig.accountId}) & Endpoint (${cleanUrl}) berhasil disimpan ke LocalStorage.`
        : `Account ID (#${nextConfig.accountId}) tersimpan, namun Exness API Key masih kosong.`,
    });
  };

  const handleClearExness = () => {
    setExnessApiKeyInput('');
    setExnessSecretKeyInput('');
    setExnessAccountIdInput('');
    setExnessBaseUrlInput('https://api.exness.com');
    localDb.clearExnessConfig();
    const parsedBase = parseIdrBalanceNumber(baseBalanceInput);
    onSaveExnessConfig?.({
      apiKey: '',
      secretKey: '',
      accountId: '',
      baseUrl: 'https://api.exness.com',
      baseBalanceIdr: parsedBase > 0 ? parsedBase : 150000,
    });
    setStorageOverview(getLocalDbStorageOverview());
    setExnessFeedback({
      status: 'idle',
      message: 'Kredensial Exness API & Account ID berhasil dihapus dari LocalStorage.',
    });
  };

  const handleDownloadBackup = () => {
    const res = downloadLocalDbBackupJson(liveSessionTargets);
    if (res.ok) {
      setStorageOverview(getLocalDbStorageOverview());
      setBackupFeedback({
        status: 'success',
        message: `Backup lengkap berhasil diunduh (${res.filename}) — mencakup ${res.payload.data.trades.length} trade, ${res.payload.data.capitalEntries.length} kas, konfigurasi Exness, parameter AI Meja 7 & status Target Sesi.`,
      });
    } else {
      setBackupFeedback({
        status: 'error',
        message: res.error || 'Gagal mengunduh file backup JSON.',
      });
    }
  };

  const handleTriggerFilePicker = () => {
    setBackupFeedback({ status: 'idle', message: '' });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleRestoreFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setPendingRestore(null);
      setBackupFeedback({
        status: 'error',
        message: 'Ukuran file backup terlalu besar (maksimal 15 MB).',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawText = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseLocalDbBackupJson(rawText);
      if (!parsed.ok) {
        setPendingRestore(null);
        setBackupFeedback({
          status: 'error',
          message: parsed.error,
        });
        return;
      }
      setPendingRestore({
        filename: file.name,
        payload: parsed.payload,
        summary: parsed.summary,
      });
      setBackupFeedback({ status: 'idle', message: '' });
    };
    reader.onerror = () => {
      setPendingRestore(null);
      setBackupFeedback({
        status: 'error',
        message: 'Gagal membaca file dari perangkat. Silakan coba pilih ulang file JSON.',
      });
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    const applied = applyLocalDbBackupPayload(pendingRestore.payload);
    if (!applied.ok) {
      setBackupFeedback({
        status: 'error',
        message: applied.error || 'Gagal menulis data cadangan ke LocalStorage.',
      });
      return;
    }

    // Update visible inputs inside SettingsModal immediately
    setExnessApiKeyInput(applied.data.exnessConfig.apiKey);
    setExnessSecretKeyInput(applied.data.exnessConfig.secretKey);
    setExnessAccountIdInput(applied.data.exnessConfig.accountId);
    setExnessBaseUrlInput(applied.data.exnessConfig.baseUrl || 'https://api.exness.com');
    setBaseBalanceInput(String(applied.data.exnessConfig.baseBalanceIdr || 150000));

    onBackupRestored?.(applied.data, pendingRestore.summary);
    setStorageOverview(getLocalDbStorageOverview());
    setBackupFeedback({
      status: 'success',
      message: `Restore selesai dari "${pendingRestore.filename}". Seluruh data lokal (${pendingRestore.summary.tradesCount} trade, ${pendingRestore.summary.capitalEntriesCount} buku kas, konfigurasi Exness, parameter Meja 7, dan Target Sesi) telah diterapkan.`,
    });
    setPendingRestore(null);
  };

  const liveOcoPnl = liveSessionTargets?.oco.sessionPnL ?? storageOverview.ocoSessionPnlIdr;
  const liveIctPnl = liveSessionTargets?.ict.sessionPnL ?? storageOverview.ictSessionPnlIdr;
  const liveOcoLocked = liveSessionTargets?.oco.locked ?? storageOverview.ocoLocked;
  const liveIctLocked = liveSessionTargets?.ict.locked ?? storageOverview.ictLocked;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4">
      <div className="w-full max-w-xl bg-[#08080a] border border-[#1f2937] rounded-sm shadow-2xl overflow-hidden font-mono max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#0f1117] border-b border-[#1f2937] shrink-0">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-gray-100 tracking-wide">
              Pengaturan Exness API &amp; Backup Lokal
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-white rounded hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs overflow-y-auto ai-drawer-scroll">
          {/* Backup & Restore LocalStorage Section (JSON) */}
          <div
            ref={backupSectionRef}
            className="p-4 bg-[#0b111c] border border-slate-700/80 rounded space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-slate-100">
                  Cadangan &amp; Pemulihan Data Lokal (JSON)
                </span>
              </div>
              <span className="text-[11px] text-emerald-300 tabular-nums">
                Saved Locally (Firefox)
                {storageOverview.lastSavedAt
                  ? ` · ${new Date(storageOverview.lastSavedAt).toLocaleTimeString('id-ID')}`
                  : ''}
              </span>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              Seluruh Jurnal Trade (Meja 6), Buku Kas, Kredensial Exness API, Parameter AI Meja 7 (ADX, DMS, ATR), dan Status Target Sesi tersimpan di LocalStorage browser. Unduh cadangan rutin agar data aman jika cache Firefox dibersihkan.{' '}
              <span className="text-slate-300">GEMINI_API_KEY tetap aman di Server Secrets dan tidak disertakan dalam file backup.</span>
            </p>

            {/* Current Local Storage Overview */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 py-2 border-y border-slate-800 text-[11px] tabular-nums">
              <div>
                <div className="text-[10px] text-slate-400">Jurnal Trade</div>
                <div className="font-bold text-slate-100">{storageOverview.tradesCount} entri</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Buku Kas</div>
                <div className="font-bold text-slate-100">{storageOverview.capitalEntriesCount} entri</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Model Meja 7</div>
                <div className="font-bold text-cyan-300 truncate">{storageOverview.aiModel}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Target Sesi</div>
                <div className="font-bold text-slate-100 truncate">
                  OCO {formatSignedIdrShort(liveOcoPnl)}
                  {liveOcoLocked ? ' (LOCK)' : ''}
                </div>
              </div>
            </div>

            {/* Action Buttons: Download Backup (JSON) & Restore Backup (JSON) */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold rounded text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>📥 Download Backup (JSON)</span>
              </button>

              <button
                type="button"
                onClick={handleTriggerFilePicker}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 font-semibold rounded text-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>📤 Restore Backup (JSON)</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleRestoreFileSelected}
                className="hidden"
              />
            </div>

            {/* Inline Confirmation Preview before Overwriting All Local Data */}
            {pendingRestore && (
              <div className="p-3 bg-amber-950/35 border border-amber-500/70 rounded space-y-2.5">
                <div className="flex items-start gap-2 text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold text-xs">
                      Konfirmasi Timpa Seluruh Data Lokal?
                    </div>
                    <div className="text-[11px] text-amber-100/90 leading-snug">
                      File <span className="font-bold text-white">{pendingRestore.filename}</span> (dieksport{' '}
                      {new Date(pendingRestore.summary.exportedAt).toLocaleString('id-ID')}) akan{' '}
                      <strong className="text-rose-300">menimpa seluruh data lokal saat ini</strong>:
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 py-2 border-y border-amber-500/30 text-[11px] tabular-nums">
                  <div>
                    <div className="text-[10px] text-amber-200/70">Jurnal Trade</div>
                    <div className="font-bold text-white">
                      {pendingRestore.summary.tradesCount} ({pendingRestore.summary.closedTradesCount} tutup)
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-amber-200/70">Buku Kas</div>
                    <div className="font-bold text-white">
                      {pendingRestore.summary.capitalEntriesCount} mutasi
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-amber-200/70">Akun Exness</div>
                    <div className="font-bold text-emerald-300 truncate">
                      {pendingRestore.summary.exnessAccountId
                        ? `#${pendingRestore.summary.exnessAccountId}`
                        : 'Kosong'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-amber-200/70">AI Meja 7</div>
                    <div className="font-bold text-cyan-300 truncate">
                      {pendingRestore.summary.aiModel} · {pendingRestore.summary.teamLessonsCount} playbook
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-amber-200/70">Target Sesi OCO</div>
                    <div className="font-bold text-white">
                      {formatSignedIdrShort(pendingRestore.summary.ocoSessionPnlIdr)}{' '}
                      {pendingRestore.summary.ocoLocked ? '· LOCKED' : '· AKTIF'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-amber-200/70">Target Sesi ICT</div>
                    <div className="font-bold text-white">
                      {formatSignedIdrShort(pendingRestore.summary.ictSessionPnlIdr)}{' '}
                      {pendingRestore.summary.ictLocked ? '· LOCKED' : '· AKTIF'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingRestore(null)}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 rounded text-xs cursor-pointer transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    className="px-3.5 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold rounded text-xs cursor-pointer transition-colors"
                  >
                    Konfirmasi &amp; Timpa Data
                  </button>
                </div>
              </div>
            )}

            {/* Backup Feedback */}
            {backupFeedback.message && (
              <div
                className={`p-2.5 rounded border text-[11px] flex items-start gap-2 ${
                  backupFeedback.status === 'success'
                    ? 'bg-emerald-950/40 border-emerald-600/50 text-emerald-300'
                    : 'bg-rose-950/40 border-rose-600/50 text-rose-300'
                }`}
              >
                {backupFeedback.status === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                )}
                <div className="leading-relaxed">{backupFeedback.message}</div>
              </div>
            )}
          </div>

          <div className="border-t border-gray-800/90 pt-2 space-y-4">
            {/* Exness API Key */}
            <div>
              <label className="block text-gray-300 font-semibold mb-1 flex items-center justify-between">
                <span>Exness API Key (EXN-API-KEY):</span>
                <span className="text-[10px] text-gray-500">Tersimpan di LocalStorage</span>
              </label>
              <div className="relative flex items-center">
                <input
                  type={showExnessApiKey ? 'text' : 'password'}
                  value={exnessApiKeyInput}
                  onChange={(e) => setExnessApiKeyInput(e.target.value)}
                  placeholder="exnsk-... (dari Key Management)"
                  className="w-full px-3 py-2 bg-black border border-gray-700 rounded text-emerald-300 placeholder-gray-600 focus:outline-none focus:border-emerald-500 font-mono text-xs pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowExnessApiKey(!showExnessApiKey)}
                  className="absolute right-2 text-gray-500 hover:text-gray-300 p-1"
                  title={showExnessApiKey ? 'Sembunyikan' : 'Tampilkan'}
                >
                  {showExnessApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Exness Secret / Private Signing Key */}
            <div>
              <label className="block text-gray-300 font-semibold mb-1 flex items-center justify-between">
                <span>
                  Private Signing Key (Ed25519 128-hex / PEM) <span className="text-rose-400">*</span>:
                </span>
                <span className="text-[10px] text-gray-500">Untuk Signed Request EXN-SIGN</span>
              </label>
              <div className="relative flex items-center">
                <input
                  type={showExnessSecretKey ? 'text' : 'password'}
                  value={exnessSecretKeyInput}
                  onChange={(e) => setExnessSecretKeyInput(e.target.value)}
                  placeholder="128 karakter hex atau -----BEGIN PRIVATE KEY-----"
                  className="w-full px-3 py-2 bg-black border border-gray-700 rounded text-emerald-300 placeholder-gray-600 focus:outline-none focus:border-emerald-500 font-mono text-xs pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowExnessSecretKey(!showExnessSecretKey)}
                  className="absolute right-2 text-gray-500 hover:text-gray-300 p-1"
                  title={showExnessSecretKey ? 'Sembunyikan' : 'Tampilkan'}
                >
                  {showExnessSecretKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Exness Account ID (WAJIB) */}
            <div>
              <label className="block text-gray-300 font-semibold mb-1 flex items-center justify-between">
                <span>
                  Exness Account ID <span className="text-rose-400">* (Wajib)</span>:
                </span>
                <span className="text-[10px] text-gray-500">Tersimpan di LocalStorage</span>
              </label>
              <input
                type="text"
                value={exnessAccountIdInput}
                onChange={(e) => setExnessAccountIdInput(e.target.value)}
                placeholder="Contoh: 416572964 (uint64 ID akun trading)"
                className={`w-full px-3 py-2 bg-black border rounded text-cyan-300 placeholder-gray-600 focus:outline-none font-mono text-xs ${
                  exnessAccountIdInput.trim()
                    ? 'border-gray-700 focus:border-emerald-500'
                    : 'border-rose-600/80 focus:border-rose-400'
                }`}
              />
            </div>

            {/* IP Outbound Server untuk Allowed IPs Exness Key Management */}
            <div className="p-3 bg-amber-950/20 border border-amber-600/40 rounded space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-amber-300 font-semibold text-xs">
                  IP Outbound Server (Allowed IPs Exness):
                </span>
                <button
                  type="button"
                  onClick={handleRefreshOutboundIp}
                  disabled={ipLoading}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-gray-900 border border-gray-700 rounded text-[10px] text-gray-300 hover:text-white cursor-pointer disabled:opacity-50"
                  title="Cek ulang IP server"
                >
                  <RefreshCw className={`w-3 h-3 ${ipLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex-1 px-3 py-2 bg-black border border-gray-700 rounded font-mono text-xs text-white select-all">
                  {ipLoading
                    ? 'Mendeteksi IP outbound server...'
                    : serverOutboundIp || 'IP server belum terdeteksi — klik Refresh'}
                </div>
                <button
                  type="button"
                  disabled={!serverOutboundIp || ipLoading}
                  onClick={() => {
                    if (!serverOutboundIp) return;
                    navigator.clipboard?.writeText(serverOutboundIp).catch(() => {});
                    setCopiedIp(true);
                    setTimeout(() => setCopiedIp(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-500 hover:bg-amber-400 disabled:bg-gray-800 disabled:text-gray-500 text-black font-bold rounded text-xs cursor-pointer shrink-0 transition-colors"
                >
                  {copiedIp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedIp ? 'Tersalin' : 'Salin IP'}</span>
                </button>
              </div>
              <p className="text-[10px] text-gray-400 leading-snug">
                Salin IP ini lalu tempel ke kolom <span className="text-amber-200 font-semibold">Allowed IPs</span> pada Manajemen API Exness (Key Management) agar request dari aplikasi tidak ditolak (<code className="text-rose-300">ip not allowed</code>).
              </p>
            </div>

            {/* DNS Widget Gateway URL */}
            <div>
              <label className="block text-gray-300 font-semibold mb-1 flex items-center justify-between">
                <span>DNS Widget Gateway URL (Host Discovery):</span>
                <div className="flex items-center gap-1.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setExnessBaseUrlInput('https://api.exness.com')}
                    className="px-1.5 py-0.5 bg-gray-900 border border-gray-700 rounded text-gray-300 hover:text-white cursor-pointer"
                  >
                    api.exness.com
                  </button>
                  <button
                    type="button"
                    onClick={() => setExnessBaseUrlInput('https://api.exness-api.com')}
                    className="px-1.5 py-0.5 bg-gray-900 border border-gray-700 rounded text-emerald-300 hover:text-white cursor-pointer"
                  >
                    api.exness-api.com
                  </button>
                  <button
                    type="button"
                    onClick={() => setExnessBaseUrlInput('https://mt-client-api-v1.agiliumtrade.ai')}
                    className="px-1.5 py-0.5 bg-gray-900 border border-gray-700 rounded text-cyan-300 hover:text-white cursor-pointer"
                  >
                    MetaApi
                  </button>
                </div>
              </label>
              <input
                type="url"
                value={exnessBaseUrlInput}
                onChange={(e) => setExnessBaseUrlInput(e.target.value)}
                placeholder="https://api.exness.com atau host DNS widget Anda"
                className="w-full px-3 py-2 bg-black border border-gray-700 rounded text-sky-300 placeholder-gray-600 focus:outline-none focus:border-sky-500 font-mono text-xs"
              />
              <p className="mt-1 text-[10px] text-gray-500 leading-snug">
                Sesuai dokumentasi <span className="text-gray-300">exness-api.com</span>: masukkan URL Gateway dari <span className="text-gray-300">DNS widget</span> di Key Management. Backend otomatis memanggil <span className="text-gray-300">/v1/trading/access-point</span> untuk menemukan Access Point akun Anda sebelum mengeksekusi order.
              </p>
            </div>

            {/* Interactive Gateway & IP Whitelist Diagnostic */}
            <ExnessGatewayDiagnostic
              apiKey={exnessApiKeyInput}
              secretKey={exnessSecretKeyInput}
              accountId={exnessAccountIdInput}
              baseUrl={exnessBaseUrlInput}
              onIpDetected={(ip) => {
                if (ip) setServerOutboundIp(ip);
              }}
            />

            {/* Base Balance for 3x Lot Scaling (IDR) */}
            <div>
              <label className="block text-gray-300 font-semibold mb-1 flex items-center justify-between">
                <span>Modal Awal / Base Modal Manual Scale x3 (IDR):</span>
                <span className="text-[10px] text-emerald-400">Terkunci Manual · Tidak tertimpa Exness</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={baseBalanceInput}
                onChange={(e) => setBaseBalanceInput(e.target.value)}
                placeholder="1500000"
                className="w-full px-3 py-2 bg-black border border-gray-700 rounded text-amber-300 placeholder-gray-600 focus:outline-none focus:border-amber-500 font-mono text-xs"
              />
              <p className="mt-1 text-[10px] text-gray-400">
                Preview:{' '}
                <strong className="text-amber-300">
                  {formatRupiahPlain(parseIdrBalanceNumber(baseBalanceInput) || 150000)}
                </strong>{' '}
                · Next Lot (+0.01) di{' '}
                <strong className="text-emerald-300">
                  {formatRupiahPlain((parseIdrBalanceNumber(baseBalanceInput) || 150000) * 3)}
                </strong>
              </p>
            </div>

            {/* Feedback */}
            {exnessFeedback.message && (
              <div
                className={`p-3 rounded border text-xs flex items-start gap-2 ${
                  exnessFeedback.status === 'success'
                    ? 'bg-emerald-950/40 border-emerald-600/50 text-emerald-300'
                    : exnessFeedback.status === 'error'
                    ? 'bg-rose-950/40 border-rose-600/50 text-rose-300'
                    : 'bg-blue-950/30 border-blue-800/40 text-blue-300'
                }`}
              >
                {exnessFeedback.status === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                ) : exnessFeedback.status === 'error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                ) : (
                  <Terminal className="w-4 h-4 shrink-0 text-blue-400 mt-0.5" />
                )}
                <div className="leading-relaxed">{exnessFeedback.message}</div>
              </div>
            )}

            {/* Mechanical Proxy Info */}
            <div className="p-3 bg-[#0b0c10] border border-gray-800 rounded space-y-1.5 text-[11px] text-gray-400">
              <div className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Mechanical OCO Reversed Trailing Engine · Penyimpanan Lokal</span>
              </div>
              <p className="leading-normal">
                Setiap request ke Exness ditandatangani dengan <span className="text-gray-200 font-bold">Ed25519 Signed Request (EXN-API-KEY, EXN-DATA, EXN-SIGN)</span> dan dipetakan melalui <span className="text-gray-200 font-bold">DNS Widget Gateway</span> ke Access Point akun Anda. Trade tertutup dicatat oleh <span className="text-teal-300 font-bold">Divisi 6</span> langsung ke <span className="text-emerald-300 font-bold">LocalStorage</span> browser tanpa batas kuota (Status ICT Sesi: {formatSignedIdrShort(liveIctPnl)}{liveIctLocked ? ' · LOCKED' : ''}).
              </p>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between pt-2 border-t border-gray-800">
              <button
                type="button"
                onClick={handleClearExness}
                className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-gray-400 hover:text-rose-300 border border-gray-800 rounded transition-colors text-xs cursor-pointer"
              >
                Hapus Kredensial
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveExness}
                  className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 rounded transition-colors text-xs font-semibold cursor-pointer"
                >
                  Simpan Saja
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleSaveExness();
                    onClose();
                  }}
                  className="px-4 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-black font-bold rounded transition-colors text-xs shadow-md cursor-pointer"
                >
                  Simpan &amp; Terapkan
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
