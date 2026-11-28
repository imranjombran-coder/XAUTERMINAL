import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ShieldAlert,
  KeyRound,
  WifiOff,
  Loader2,
  Server,
} from 'lucide-react';
import { formatRupiahPlain } from '../utils/storage';

export type DiagnosticCategory =
  | 'CONNECTED'
  | 'IP_REJECTED'
  | 'AUTH_REJECTED'
  | 'GATEWAY_ERROR'
  | 'MISSING_CREDS';

export interface ExnessDiagnosticResult {
  success: boolean;
  category: DiagnosticCategory;
  statusCode: number;
  errorLabel: string;
  gatewayUrl?: string;
  accessPoint?: string | null;
  outboundIp?: string | null;
  latencyMs?: number;
  accountBalance?: number | null;
  accountCurrency?: string;
  summary: string;
  detail: string;
  rawResponse?: string;
}

interface ExnessGatewayDiagnosticProps {
  apiKey: string;
  secretKey: string;
  accountId: string;
  baseUrl: string;
  onIpDetected?: (ip: string) => void;
}

export const ExnessGatewayDiagnostic: React.FC<ExnessGatewayDiagnosticProps> = ({
  apiKey,
  secretKey,
  accountId,
  baseUrl,
  onIpDetected,
}) => {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<ExnessDiagnosticResult | null>(null);

  const handleCheckIpStatus = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const res = await fetch('/api/exness/diagnose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: apiKey.trim(),
          secretKey: secretKey.trim(),
          accountId: accountId.trim(),
          baseUrl: baseUrl.trim() || 'https://api.exness.com',
        }),
      });

      const bodyText = await res.text().catch(() => '');
      let json: ExnessDiagnosticResult | null = null;
      if (bodyText.trim()) {
        try {
          json = JSON.parse(bodyText);
        } catch {
          json = null;
        }
      }

      if (!json) {
        setResult({
          success: false,
          category: 'GATEWAY_ERROR',
          statusCode: res.status,
          errorLabel: `Invalid Response (${res.status})`,
          summary: `Server mengembalikan respons non-JSON (HTTP ${res.status}).`,
          detail: bodyText.replace(/\s+/g, ' ').slice(0, 240) || 'Respons kosong.',
          rawResponse: bodyText.slice(0, 400),
        });
        return;
      }

      if (json.outboundIp && onIpDetected) {
        onIpDetected(String(json.outboundIp));
      }
      setResult(json);
    } catch (err: any) {
      setResult({
        success: false,
        category: 'GATEWAY_ERROR',
        statusCode: 0,
        errorLabel: 'Network Error',
        summary: 'Gagal menghubungi backend untuk menguji gateway Exness.',
        detail: err?.message || 'Koneksi jaringan terputus.',
      });
    } finally {
      setChecking(false);
    }
  };

  const renderBadge = () => {
    if (!result) return null;
    switch (result.category) {
      case 'CONNECTED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-bold text-[10px]">
            <CheckCircle2 className="w-3 h-3" />
            IP WHITELISTED &amp; AUTH VALID
          </span>
        );
      case 'IP_REJECTED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold text-[10px]">
            <ShieldAlert className="w-3 h-3" />
            DITOLAK: IP WHITELIST
          </span>
        );
      case 'AUTH_REJECTED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/50 text-rose-300 font-bold text-[10px]">
            <KeyRound className="w-3 h-3" />
            DITOLAK: OTENTIKASI / KEY
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/50 text-rose-300 font-bold text-[10px]">
            <WifiOff className="w-3 h-3" />
            {result.category === 'MISSING_CREDS' ? 'KREDENSIAL BELUM LENGKAP' : 'GATEWAY / KONEKSI GAGAL'}
          </span>
        );
    }
  };

  return (
    <div className="p-3 bg-[#0a0d12] border border-cyan-800/50 rounded space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-cyan-300 font-semibold text-xs">
          <Activity className="w-3.5 h-3.5" />
          <span>Diagnostik Koneksi &amp; Status IP Exness</span>
        </div>
        <button
          type="button"
          onClick={handleCheckIpStatus}
          disabled={checking}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 disabled:bg-gray-800 disabled:text-gray-400 text-black font-bold rounded text-[11px] cursor-pointer shrink-0 transition-colors shadow-sm"
        >
          {checking ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Server className="w-3.5 h-3.5" />
          )}
          <span>{checking ? 'Memeriksa...' : 'Check IP Status'}</span>
        </button>
      </div>

      {!result && (
        <p className="text-[10px] text-gray-400 leading-snug">
          Klik <strong className="text-cyan-300">Check IP Status</strong> untuk menguji koneksi langsung ke Exness Gateway dan memastikan apakah request diterima atau ditolak oleh IP Whitelist / otentikasi API Key.
        </p>
      )}

      {result && (
        <div
          className={`p-2.5 rounded border text-[11px] space-y-1.5 ${
            result.category === 'CONNECTED'
              ? 'bg-emerald-950/30 border-emerald-600/50 text-emerald-200'
              : result.category === 'IP_REJECTED'
              ? 'bg-amber-950/30 border-amber-600/50 text-amber-200'
              : 'bg-rose-950/30 border-rose-600/50 text-rose-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {renderBadge()}
            <div className="flex items-center gap-2 text-[10px] text-gray-400">
              <span>HTTP {result.statusCode || '-'}</span>
              {typeof result.latencyMs === 'number' && <span>· {result.latencyMs}ms</span>}
            </div>
          </div>

          <div className="font-semibold leading-snug text-white">{result.summary}</div>

          {result.category === 'CONNECTED' && (
            <div className="text-[10px] text-emerald-300/90 space-y-0.5">
              {result.accessPoint && (
                <div>
                  Access Point Aktif: <span className="text-white font-mono">{result.accessPoint}</span>
                </div>
              )}
              {typeof result.accountBalance === 'number' && (
                <div>
                  Saldo Akun Terbaca:{' '}
                  <strong className="text-emerald-200">
                    {result.accountCurrency === 'IDR'
                      ? formatRupiahPlain(result.accountBalance)
                      : `$${result.accountBalance.toFixed(2)} ${result.accountCurrency || ''}`}
                  </strong>
                </div>
              )}
            </div>
          )}

          {result.detail && (
            <p className="text-[10px] text-gray-300 leading-snug break-words">{result.detail}</p>
          )}

          {result.rawResponse && (
            <div className="p-1.5 bg-black/70 border border-gray-800 rounded text-[10px] text-gray-300 font-mono break-all">
              {result.rawResponse.slice(0, 320)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
