import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  PlusCircle,
  RefreshCw,
  Save,
  ShieldCheck,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  AdaptiveLotAuditSnapshot,
  CapitalEntry,
  CapitalEntryType,
  CompoundingPlanConfig,
  ExnessAccountSummary,
  Meja5RiskTeamParams,
  TradeRecord,
} from '../types/terminal';
import {
  buildCompoundingRoadmap,
  computeAdaptiveCompoundingLot,
  DEFAULT_COMPOUNDING_PLAN,
  DEFAULT_TEAM_DESK_PARAMETERS,
  formatRupiahPlain,
  formatSignedRupiah,
  parseIdrBalanceNumber,
  sanitizeCompoundingPlan,
} from '../utils/storage';

interface CapitalJournalPanelProps {
  entries: CapitalEntry[];
  trades: TradeRecord[];
  baseBalanceIdr: number;
  exnessAccount?: ExnessAccountSummary;
  usdIdrRate?: number;
  isSyncingBroker?: boolean;
  onSyncWithExness?: () => void;
  onAddEntry: (entry: CapitalEntry) => void;
  onDeleteEntry: (id: string) => void;
  onResetLedgerKeepLearning?: () => void;
  isResettingLedger?: boolean;
  onSyncBaseBalance?: (newBaseIdr: number) => void;
  compoundingPlan?: CompoundingPlanConfig;
  onSaveCompoundingPlan?: (plan: CompoundingPlanConfig) => void;
  lotAudit?: AdaptiveLotAuditSnapshot;
  adaptiveSlUsd?: number;
  meja5Params?: Meja5RiskTeamParams;
}

type LedgerFilterMode = 'ALL' | 'CASHFLOW' | 'EXNESS';
type JournalViewTab = 'LEDGER' | 'COMPOUNDING';

export const CapitalJournalPanel: React.FC<CapitalJournalPanelProps> = ({
  entries,
  trades,
  baseBalanceIdr,
  exnessAccount,
  usdIdrRate = 15850,
  isSyncingBroker = false,
  onSyncWithExness,
  onAddEntry,
  onDeleteEntry,
  onResetLedgerKeepLearning,
  isResettingLedger = false,
  onSyncBaseBalance,
  compoundingPlan = DEFAULT_COMPOUNDING_PLAN,
  onSaveCompoundingPlan,
  lotAudit,
  adaptiveSlUsd = 4.0,
  meja5Params = DEFAULT_TEAM_DESK_PARAMETERS.meja5Risk,
}) => {
  const [activeTab, setActiveTab] = useState<JournalViewTab>('LEDGER');
  const [entryType, setEntryType] = useState<CapitalEntryType>('DEPOSIT');
  const [amountInput, setAmountInput] = useState<string>('150000');
  const [notesInput, setNotesInput] = useState<string>('');
  const [filterMode, setFilterMode] = useState<LedgerFilterMode>('ALL');
  const [confirmingLedgerReset, setConfirmingLedgerReset] = useState<boolean>(false);

  // Compounding plan draft state
  const [targetInput, setTargetInput] = useState<string>(String(compoundingPlan.targetCapitalIdr));
  const [startCapInput, setStartCapInput] = useState<string>(String(compoundingPlan.startingCapitalIdr));
  const [maxRiskPctInput, setMaxRiskPctInput] = useState<string>(String(compoundingPlan.maxRiskPercentPerTrade));
  const [enforceRiskCap, setEnforceRiskCap] = useState<boolean>(compoundingPlan.enforceRiskCap);
  const [aPlusBoostEnabled, setAPlusBoostEnabled] = useState<boolean>(compoundingPlan.aPlusBoostEnabled);
  const [maxAPlusMultInput, setMaxAPlusMultInput] = useState<string>(String(compoundingPlan.maxAPlusMultiplier));
  const [manualLotInput, setManualLotInput] = useState<string>(
    compoundingPlan.manualLotOverride > 0 ? String(compoundingPlan.manualLotOverride) : ''
  );
  const [saveFeedback, setSaveFeedback] = useState<string>('');

  useEffect(() => {
    setTargetInput(String(compoundingPlan.targetCapitalIdr));
    setStartCapInput(String(compoundingPlan.startingCapitalIdr));
    setMaxRiskPctInput(String(compoundingPlan.maxRiskPercentPerTrade));
    setEnforceRiskCap(compoundingPlan.enforceRiskCap);
    setAPlusBoostEnabled(compoundingPlan.aPlusBoostEnabled);
    setMaxAPlusMultInput(String(compoundingPlan.maxAPlusMultiplier));
    setManualLotInput(
      compoundingPlan.manualLotOverride > 0 ? String(compoundingPlan.manualLotOverride) : ''
    );
  }, [compoundingPlan]);

  const closedTrades = useMemo(
    () =>
      trades.filter(
        (t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE'
      ),
    [trades]
  );

  const realizedPnlIdr = useMemo(
    () => closedTrades.reduce((acc, t) => acc + (Number(t.pnlIdr) || 0), 0),
    [closedTrades]
  );

  const ledgerBaseEntries = entries.filter((e) => e.type === 'BASE_BALANCE');
  const effectiveBaseBalance =
    ledgerBaseEntries.length > 0
      ? ledgerBaseEntries[0].amountIdr
      : baseBalanceIdr || 150000;

  const totalDepositsIdr = entries
    .filter((e) => e.type === 'DEPOSIT')
    .reduce((acc, e) => acc + (Number(e.amountIdr) || 0), 0);
  const totalWithdrawsIdr = entries
    .filter((e) => e.type === 'WITHDRAW')
    .reduce((acc, e) => acc + (Number(e.amountIdr) || 0), 0);

  const estimatedBookEquityIdr =
    effectiveBaseBalance + totalDepositsIdr - totalWithdrawsIdr + realizedPnlIdr;

  const liveExnessBalanceIdr = useMemo(() => {
    if (
      !exnessAccount ||
      exnessAccount.status !== 'success' ||
      exnessAccount.balance === null ||
      !Number.isFinite(exnessAccount.balance)
    ) {
      return null;
    }
    const curr = (exnessAccount.currency || '').toUpperCase();
    if (curr === 'USD') {
      return Math.round(exnessAccount.balance * (usdIdrRate || 15850));
    }
    if (curr === 'USC' || curr === 'CENT') {
      return Math.round((exnessAccount.balance / 100) * (usdIdrRate || 15850));
    }
    return Math.round(exnessAccount.balance);
  }, [exnessAccount, usdIdrRate]);

  const syncDiffIdr =
    liveExnessBalanceIdr !== null
      ? Math.round(liveExnessBalanceIdr - estimatedBookEquityIdr)
      : null;
  const isLedgerSynced = syncDiffIdr !== null && Math.abs(syncDiffIdr) < 100;

  // Base modal compounding SELALU menggunakan Base Modal Manual yang diinput user;
  // Saldo Live Exness dipakai sebagai pembanding berjalan terhadap target Scale x3 (baseManual * 3)
  const manualBaseModalIdr = Math.max(
    10_000,
    Math.round(
      baseBalanceIdr > 0
        ? baseBalanceIdr
        : compoundingPlan.startingCapitalIdr > 0
          ? compoundingPlan.startingCapitalIdr
          : effectiveBaseBalance || 150_000
    )
  );
  const effectiveLiveEquityIdr = Math.max(
    10_000,
    liveExnessBalanceIdr ?? (lotAudit?.capitalSource === 'EXNESS_LIVE' ? lotAudit.equityIdr : manualBaseModalIdr)
  );
  const activeCapitalSource: 'EXNESS_LIVE' | 'FALLBACK_PLAN' =
    liveExnessBalanceIdr !== null
      ? 'EXNESS_LIVE'
      : lotAudit?.capitalSource ?? 'FALLBACK_PLAN';

  const draftPlan = useMemo<CompoundingPlanConfig>(() => {
    return sanitizeCompoundingPlan(
      {
        targetCapitalIdr: parseIdrBalanceNumber(targetInput) || compoundingPlan.targetCapitalIdr,
        startingCapitalIdr: parseIdrBalanceNumber(startCapInput) || compoundingPlan.startingCapitalIdr,
        lotPerMillionIdr: compoundingPlan.lotPerMillionIdr,
        maxRiskPercentPerTrade: Number(maxRiskPctInput),
        enforceRiskCap,
        aPlusBoostEnabled,
        maxAPlusMultiplier: Number(maxAPlusMultInput),
        manualLotOverride: manualLotInput.trim() === '' ? 0 : Number(manualLotInput),
        updatedAt: compoundingPlan.updatedAt,
      },
      compoundingPlan
    );
  }, [
    targetInput,
    startCapInput,
    maxRiskPctInput,
    enforceRiskCap,
    aPlusBoostEnabled,
    maxAPlusMultInput,
    manualLotInput,
    compoundingPlan,
  ]);

  const draftManualBaseIdr = Math.max(
    10_000,
    Math.round(draftPlan.startingCapitalIdr || manualBaseModalIdr)
  );

  const previewBaseLotAudit = useMemo(
    () =>
      computeAdaptiveCompoundingLot({
        equityIdr: effectiveLiveEquityIdr,
        manualBaseBalanceIdr: draftManualBaseIdr,
        plan: draftPlan,
        effectiveSlUsd: adaptiveSlUsd,
        usdIdrRate,
        setupGrade: lotAudit?.setupGrade ?? 'A',
        meja5Params,
        capitalSource: activeCapitalSource,
        rawExnessBalance: exnessAccount?.balance ?? null,
        rawExnessCurrency: exnessAccount?.currency ?? 'IDR',
      }),
    [
      effectiveLiveEquityIdr,
      draftManualBaseIdr,
      draftPlan,
      adaptiveSlUsd,
      usdIdrRate,
      lotAudit?.setupGrade,
      meja5Params,
      activeCapitalSource,
      exnessAccount?.balance,
      exnessAccount?.currency,
    ]
  );

  const previewAPlusLotAudit = useMemo(
    () =>
      computeAdaptiveCompoundingLot({
        equityIdr: effectiveLiveEquityIdr,
        manualBaseBalanceIdr: draftManualBaseIdr,
        plan: draftPlan,
        effectiveSlUsd: adaptiveSlUsd,
        usdIdrRate,
        setupGrade: 'A+',
        meja5Params,
        capitalSource: activeCapitalSource,
        rawExnessBalance: exnessAccount?.balance ?? null,
        rawExnessCurrency: exnessAccount?.currency ?? 'IDR',
      }),
    [
      effectiveLiveEquityIdr,
      draftManualBaseIdr,
      draftPlan,
      adaptiveSlUsd,
      usdIdrRate,
      meja5Params,
      activeCapitalSource,
      exnessAccount?.balance,
      exnessAccount?.currency,
    ]
  );

  const roadmap = useMemo(
    () =>
      buildCompoundingRoadmap({
        currentEquityIdr: effectiveLiveEquityIdr,
        manualBaseBalanceIdr: draftManualBaseIdr,
        plan: draftPlan,
        effectiveSlUsd: adaptiveSlUsd,
        usdIdrRate,
        meja5Params,
      }),
    [effectiveLiveEquityIdr, draftManualBaseIdr, draftPlan, adaptiveSlUsd, usdIdrRate, meja5Params]
  );

  const handleSavePlan = (e: React.FormEvent) => {
    e.preventDefault();
    const nextPlan: CompoundingPlanConfig = {
      ...draftPlan,
      updatedAt: new Date().toISOString(),
    };
    if (onSaveCompoundingPlan) {
      onSaveCompoundingPlan(nextPlan);
    } else if (onSyncBaseBalance && nextPlan.startingCapitalIdr > 0) {
      onSyncBaseBalance(nextPlan.startingCapitalIdr);
    }
    setSaveFeedback(
      `Tersimpan! Base Manual ${formatRupiahPlain(nextPlan.startingCapitalIdr)} · Step x3 ${formatRupiahPlain(nextPlan.startingCapitalIdr * 3)} · Boost A+ ${nextPlan.maxAPlusMultiplier.toFixed(2)}x`
    );
    window.setTimeout(() => setSaveFeedback(''), 3500);
  };

  const unifiedRows = useMemo(() => {
    const capRows = entries.map((entry) => ({
      rowKey: `CAP-${entry.id}`,
      kind: 'CAPITAL' as const,
      date: entry.date,
      entry,
    }));

    const tradeRows = closedTrades.map((trade) => ({
      rowKey: `TRD-${trade.id}`,
      kind: 'TRADE' as const,
      date: trade.date,
      trade,
    }));

    const combined =
      filterMode === 'CASHFLOW'
        ? capRows
        : filterMode === 'EXNESS'
        ? tradeRows
        : [...capRows, ...tradeRows];

    return combined.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
  }, [entries, closedTrades, filterMode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseIdrBalanceNumber(amountInput);
    if (!parsedAmount || parsedAmount <= 0) return;

    const newEntry: CapitalEntry = {
      id: `CAP-${Date.now().toString().slice(-8)}`,
      date: new Date().toISOString().replace('T', ' ').slice(0, 16),
      type: entryType,
      amountIdr: parsedAmount,
      notes:
        notesInput.trim() ||
        (entryType === 'BASE_BALANCE'
          ? 'Modal Awal (Base Balance)'
          : entryType === 'DEPOSIT'
          ? 'Top-up Deposit Modal'
          : 'Penarikan Profit (Withdraw)'),
    };

    onAddEntry(newEntry);
    if (entryType === 'BASE_BALANCE' && onSyncBaseBalance) {
      onSyncBaseBalance(parsedAmount);
    }
    setNotesInput('');
  };

  return (
    <div className="flex flex-col bg-[#050505] border border-[#1f2937] rounded-sm text-xs font-mono overflow-hidden">
      {/* Header + Mode Switcher + Exness Live Reconciliation */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0b0c10] border-b border-[#1f2937]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Landmark className="w-4 h-4 text-amber-400" />
            <span className="font-bold text-gray-100 tracking-wide">
              CAPITAL JOURNAL
            </span>
          </div>

          <div className="inline-flex border border-[#2a3447] rounded-[2px] overflow-hidden bg-[#06080f]">
            <button
              type="button"
              onClick={() => setActiveTab('LEDGER')}
              className={`px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                activeTab === 'LEDGER'
                  ? 'bg-amber-400 text-black'
                  : 'text-gray-300 hover:text-white'
              }`}
            >
              Buku Kas IDR
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('COMPOUNDING')}
              className={`px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer border-l border-[#2a3447] ${
                activeTab === 'COMPOUNDING'
                  ? 'bg-emerald-400 text-black'
                  : 'text-emerald-300 hover:text-white'
              }`}
            >
              Compounding Rp 1M
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {liveExnessBalanceIdr !== null && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border text-[11px] font-bold tabular-nums ${
                isLedgerSynced
                  ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700'
                  : 'bg-amber-950/60 text-amber-300 border-amber-700'
              }`}
              title={`Saldo Live Exness: ${formatRupiahPlain(liveExnessBalanceIdr)}`}
            >
              {isLedgerSynced && <CheckCircle2 className="w-3 h-3" />}
              <span>
                {isLedgerSynced
                  ? `EXNESS SINKRON (${formatRupiahPlain(liveExnessBalanceIdr)})`
                  : `EXNESS: ${formatRupiahPlain(liveExnessBalanceIdr)} (Selisih ${formatSignedRupiah(syncDiffIdr || 0)})`}
              </span>
            </span>
          )}

          <span className="text-xs text-cyan-300 font-bold tabular-nums">
            EQUITY AKTIF: {formatRupiahPlain(effectiveLiveEquityIdr)}
          </span>

          {onSyncWithExness && (
            <button
              type="button"
              onClick={onSyncWithExness}
              disabled={isSyncingBroker}
              title="Sinkronkan Saldo, Mutasi Deposit/Withdraw & Riwayat Trade Exness ke Buku Kas"
              className="inline-flex items-center gap-1 px-2 py-1 bg-cyan-950/80 hover:bg-cyan-900 text-cyan-200 border border-cyan-600/80 rounded-[2px] text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3 h-3 ${isSyncingBroker ? 'animate-spin' : ''}`}
              />
              <span>{isSyncingBroker ? 'Sync...' : 'Sync Exness'}</span>
            </button>
          )}

          {onResetLedgerKeepLearning && (
            confirmingLedgerReset ? (
              <div className="inline-flex items-center gap-1 bg-rose-950/80 border border-rose-500/80 rounded-[2px] px-1.5 py-0.5">
                <span className="text-[10px] text-rose-200 font-bold">
                  Hapus Log &amp; Kas (PnL=0, Ilmu Aman)?
                </span>
                <button
                  type="button"
                  disabled={isResettingLedger}
                  onClick={() => {
                    setConfirmingLedgerReset(false);
                    onResetLedgerKeepLearning();
                  }}
                  className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold rounded-[2px] cursor-pointer disabled:opacity-50"
                >
                  {isResettingLedger ? '...' : 'Ya'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingLedgerReset(false)}
                  className="px-1.5 py-0.5 bg-slate-800 hover:bg-slate-700 text-gray-200 text-[10px] font-bold rounded-[2px] cursor-pointer"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isResettingLedger}
                onClick={() => setConfirmingLedgerReset(true)}
                title="Hapus semua Trading Log & Buku Kas agar PnL = Rp 0 sambil mempertahankan 100% parameter & pembelajaran Meja 1-7"
                className="inline-flex items-center gap-1 px-2 py-1 bg-rose-950/60 hover:bg-rose-900/80 text-rose-200 border border-rose-700/80 rounded-[2px] text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3 h-3" />
                <span>{isResettingLedger ? 'Reset...' : 'Reset PnL 0 (Simpan Ilmu)'}</span>
              </button>
            )
          )}
        </div>
      </div>

      {activeTab === 'COMPOUNDING' ? (
        <div className="flex flex-col divide-y divide-[#18202f]">
          {/* Progress Header Toward Rp 1 Miliar */}
          <div className="p-3 bg-[#07090f] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-emerald-300 font-bold">
                <Target className="w-4 h-4" />
                <span>JURNAL COMPOUNDING TARGET {formatRupiahPlain(draftPlan.targetCapitalIdr)}</span>
              </div>
              <div className="text-[11px] text-gray-300 tabular-nums">
                Tahap <strong className="text-amber-300">{roadmap.currentStageIndex}/{roadmap.rows.length}</strong> ·{' '}
                Milestone Berikut: <strong className="text-cyan-300">{formatRupiahPlain(roadmap.nextMilestoneIdr)}</strong> ·{' '}
                Capaian <strong className="text-emerald-300">{roadmap.progressPct.toFixed(2)}%</strong>
              </div>
            </div>

            <div className="w-full h-2.5 bg-[#0f1626] border border-[#243047] rounded-[2px] overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${Math.max(1.5, Math.min(100, roadmap.progressPct))}%` }}
              />
            </div>

            {/* 4 Key Compounding KPI Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2 bg-[#0b0e18] border border-[#1e293b] rounded-sm">
                <div className="text-[11px] text-gray-400">LOT ADAPTIF OCO</div>
                <div className="text-sm font-extrabold text-cyan-300 tabular-nums mt-0.5">
                  {previewBaseLotAudit.finalLot.toFixed(2)} LOT
                </div>
                <div className="text-[10px] text-gray-400 tabular-nums mt-0.5">
                  Scale x3 Lv.{previewBaseLotAudit.scaleStepLevel ?? 0} ({previewBaseLotAudit.adaptiveBaseLot.toFixed(2)} lot utuh · Plafon ≤65%)
                </div>
              </div>

              <div className="p-2 bg-[#0b0e18] border border-[#1e293b] rounded-sm">
                <div className="text-[11px] text-gray-400">LOT SETUP A+ (AI)</div>
                <div className="text-sm font-extrabold text-emerald-300 tabular-nums mt-0.5">
                  {previewAPlusLotAudit.finalLot.toFixed(2)} LOT
                </div>
                <div className="text-[10px] text-gray-400 tabular-nums mt-0.5">
                  Boost {previewAPlusLotAudit.aiLotMultiplier.toFixed(2)}x · {previewAPlusLotAudit.flexibleAPlusRiskCapUsed ? 'Cap Fleksibel A+' : `Maks ${draftPlan.maxAPlusMultiplier.toFixed(2)}x`}
                </div>
              </div>

              <div className="p-2 bg-[#0b0e18] border border-[#1e293b] rounded-sm">
                <div className="text-[11px] text-gray-400">EST. RISIKO / SL M1</div>
                <div className="text-sm font-extrabold text-amber-300 tabular-nums mt-0.5">
                  {formatRupiahPlain(previewBaseLotAudit.estimatedRiskIdr)}
                </div>
                <div className="text-[10px] text-gray-400 tabular-nums mt-0.5">
                  {previewBaseLotAudit.estimatedRiskPct.toFixed(1)}% Equity · SL ${adaptiveSlUsd.toFixed(2)}/oz
                </div>
              </div>

              <div className="p-2 bg-[#0b0e18] border border-[#1e293b] rounded-sm">
                <div className="text-[11px] text-gray-400">BASE MODAL MANUAL (x3)</div>
                <div className="text-sm font-extrabold text-amber-300 tabular-nums mt-0.5">
                  {formatRupiahPlain(draftManualBaseIdr)}
                </div>
                <div className="text-[10px] text-gray-400 truncate mt-0.5 tabular-nums">
                  Next x3: {formatRupiahPlain(previewBaseLotAudit.nextScaleTargetIdr ?? draftManualBaseIdr * 3)} · Live: {formatRupiahPlain(effectiveLiveEquityIdr)}
                </div>
              </div>
            </div>

            {/* Live AI Lot Audit Reason Strip */}
            <div className="px-2.5 py-1.5 bg-[#090d16] border border-[#1e293b] rounded-sm text-[11px] text-gray-300 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-gray-200 font-bold">Audit Lot Live:</span>
                <span className="text-cyan-200 tabular-nums">
                  {lotAudit?.reason || previewBaseLotAudit.reason}
                </span>
              </div>
              <span className="text-[10px] text-gray-400 tabular-nums">
                Patokan: Base Manual {formatRupiahPlain(draftManualBaseIdr)} (Scale x3 vs Saldo Exness) · Boost A+ ≤{draftPlan.maxAPlusMultiplier.toFixed(2)}x
              </span>
            </div>
          </div>

          {/* Editable Compounding Configuration Form */}
          <form onSubmit={handleSavePlan} className="p-3 bg-[#090b12] space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">TARGET MODAL (IDR)</label>
                <input
                  type="text"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className="w-full px-2 py-1.5 bg-black border border-gray-700 rounded text-xs text-emerald-300 font-mono tabular-nums focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">STEP SCALE x3 (3× BASE)</label>
                <div className="w-full px-2 py-1.5 bg-[#050811] border border-slate-800 rounded text-xs text-cyan-300 font-mono tabular-nums truncate">
                  {formatRupiahPlain(draftManualBaseIdr * 3)} · Lv.{previewBaseLotAudit.scaleStepLevel ?? 0} ({previewBaseLotAudit.adaptiveBaseLot.toFixed(2)} lot)
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">PLAFON RISIKO BOOST A+ (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="50"
                  value={maxRiskPctInput}
                  onChange={(e) => setMaxRiskPctInput(e.target.value)}
                  className="w-full px-2 py-1.5 bg-black border border-gray-700 rounded text-xs text-amber-300 font-mono tabular-nums focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">MAKS BOOST SETUP A+ (1.0–2.0x)</label>
                <input
                  type="number"
                  step="0.1"
                  min="1.0"
                  max="2.0"
                  value={maxAPlusMultInput}
                  onChange={(e) => setMaxAPlusMultInput(e.target.value)}
                  className="w-full px-2 py-1.5 bg-black border border-gray-700 rounded text-xs text-emerald-300 font-mono tabular-nums focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-amber-300 font-bold mb-1">BASE MODAL MANUAL / SCALE x3 (IDR)</label>
                <input
                  type="text"
                  value={startCapInput}
                  onChange={(e) => setStartCapInput(e.target.value)}
                  className="w-full px-2 py-1.5 bg-black border border-amber-700/80 rounded text-xs text-amber-200 font-mono tabular-nums focus:border-amber-400"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">LOT MANUAL BEBAS (0 = AUTO)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  placeholder="0 (Adaptif Modal)"
                  value={manualLotInput}
                  onChange={(e) => setManualLotInput(e.target.value)}
                  className="w-full px-2 py-1.5 bg-black border border-gray-700 rounded text-xs text-amber-200 font-mono tabular-nums focus:border-amber-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEnforceRiskCap((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-[11px] font-bold cursor-pointer transition-colors ${
                    enforceRiskCap
                      ? 'bg-amber-950/60 text-amber-300 border-amber-600'
                      : 'bg-[#101626] text-gray-300 border-gray-600'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{enforceRiskCap ? 'Plafon Aman Margin: AKTIF (Scale x3 Utuh)' : 'Mode Lot Bebas (Plafon ≤65%)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAPlusBoostEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-[11px] font-bold cursor-pointer transition-colors ${
                    aPlusBoostEnabled
                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-600'
                      : 'bg-[#101626] text-gray-400 border-gray-700'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{aPlusBoostEnabled ? 'AI Setup A+ Boost: ON' : 'AI Setup A+ Boost: OFF'}</span>
                </button>
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-400 hover:bg-emerald-300 text-black font-bold rounded-[2px] text-xs transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Simpan &amp; Terapkan ke OCO</span>
              </button>
            </div>

            {saveFeedback && (
              <div className="text-[11px] text-emerald-300 font-bold">
                {saveFeedback}
              </div>
            )}
          </form>

          {/* 11-Stage Compounding Roadmap Table */}
          <div className="overflow-x-auto max-h-[290px]">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#0e121d] text-gray-300 text-[11px] uppercase tracking-wider border-b border-[#253045] sticky top-0 z-10">
                <tr>
                  <th className="py-2 px-3">TAHAP</th>
                  <th className="py-2 px-3 text-right">TARGET MODAL</th>
                  <th className="py-2 px-3 text-right">LOT ADAPTIF</th>
                  <th className="py-2 px-3 text-right">LOT A+ (AI)</th>
                  <th className="py-2 px-3 text-right">RISIKO / SL</th>
                  <th className="py-2 px-3 text-right">EST. TRADE</th>
                  <th className="py-2 px-3 text-center">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a2232] text-xs tabular-nums">
                {roadmap.rows.map((row) => {
                  const isActive = row.status === 'ACTIVE';
                  const isReached = row.status === 'REACHED';
                  return (
                    <tr
                      key={row.stage}
                      className={
                        isActive
                          ? 'bg-emerald-950/35 text-emerald-100'
                          : 'odd:bg-[#07090f] even:bg-[#0d111b]/95 hover:bg-[#161e30]'
                      }
                    >
                      <td className="py-2 px-3 font-bold text-gray-200 whitespace-nowrap">
                        T{row.stage}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-amber-300 whitespace-nowrap">
                        {formatRupiahPlain(row.targetEquityIdr)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-cyan-300 whitespace-nowrap">
                        {row.adaptiveLot.toFixed(2)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-emerald-300 whitespace-nowrap">
                        {row.aPlusLot.toFixed(2)}
                      </td>
                      <td className="py-2 px-3 text-right text-gray-300 whitespace-nowrap">
                        {formatRupiahPlain(row.riskPerSlIdr)} ({row.riskPct.toFixed(1)}%)
                      </td>
                      <td className="py-2 px-3 text-right text-gray-300 whitespace-nowrap">
                        {isReached ? '0' : `~${row.estTradesToStage}x`}
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <span
                          className={`text-[11px] font-bold ${
                            isReached
                              ? 'text-emerald-400'
                              : isActive
                              ? 'text-amber-300'
                              : 'text-gray-500'
                          }`}
                        >
                          {isReached ? 'TERCAPAI' : isActive ? 'TARGET AKTIF' : 'BERIKUTNYA'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          {/* 4 Summary Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 bg-[#07090f] border-b border-[#18202f]">
            <div className="p-2 bg-[#0b0e18] border border-[#1e293b] rounded-sm">
              <div className="text-xs text-gray-400">MODAL AWAL (BASE)</div>
              <div className="text-sm font-extrabold text-amber-300 tabular-nums mt-0.5">
                {formatRupiahPlain(effectiveBaseBalance)}
              </div>
            </div>
            <div className="p-2 bg-[#0b0e18] border border-[#1e293b] rounded-sm">
              <div className="text-xs text-gray-400">TOTAL DEPOSIT</div>
              <div className="text-sm font-extrabold text-cyan-300 tabular-nums mt-0.5">
                +{formatRupiahPlain(totalDepositsIdr)}
              </div>
            </div>
            <div className="p-2 bg-[#0b0e18] border border-[#1e293b] rounded-sm">
              <div className="text-xs text-gray-400">TOTAL WITHDRAW</div>
              <div className="text-sm font-extrabold text-rose-300 tabular-nums mt-0.5">
                -{formatRupiahPlain(totalWithdrawsIdr)}
              </div>
            </div>
            <div className="p-2 bg-[#0b0e18] border border-[#1e293b] rounded-sm">
              <div className="text-xs text-gray-400">
                REALIZED PnL ({closedTrades.length}x)
              </div>
              <div
                className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                  realizedPnlIdr >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatSignedRupiah(realizedPnlIdr)}
              </div>
            </div>
          </div>

          {/* Input Form */}
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-[#090b12] border-b border-[#18202f] space-y-2.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-gray-400 mb-1">TIPE TRANSAKSI</label>
                <select
                  value={entryType}
                  onChange={(e) => setEntryType(e.target.value as CapitalEntryType)}
                  className="w-full px-2 py-1.5 bg-black border border-gray-700 rounded text-xs text-gray-100 focus:border-amber-500"
                >
                  <option value="BASE_BALANCE">MODAL AWAL (BASE)</option>
                  <option value="DEPOSIT">DEPOSIT (+)</option>
                  <option value="WITHDRAW">WITHDRAW (-)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">NOMINAL (IDR / Rp)</label>
                <input
                  type="text"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="150000"
                  className="w-full px-2 py-1.5 bg-black border border-gray-700 rounded text-xs text-amber-300 font-mono focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">CATATAN</label>
                <input
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Keterangan mutasi kas..."
                  className="w-full px-2 py-1.5 bg-black border border-gray-700 rounded text-xs text-gray-200 focus:border-amber-500"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    { key: 'ALL', label: `SEMUA (${entries.length + closedTrades.length})` },
                    { key: 'CASHFLOW', label: `KAS (${entries.length})` },
                    { key: 'EXNESS', label: `LOG EXNESS (${closedTrades.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterMode(tab.key)}
                    className={`px-2 py-1 rounded-[2px] border text-[11px] font-bold cursor-pointer transition-colors ${
                      filterMode === tab.key
                        ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500'
                        : 'bg-black/60 text-gray-400 border-gray-700 hover:text-gray-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-black font-bold rounded text-xs transition-colors cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Catat ke Buku Kas</span>
              </button>
            </div>
          </form>

          {/* Unified Ledger Table (Mutasi Kas + Riwayat Trade Exness) */}
          <div className="overflow-x-auto max-h-[280px]">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#0e121d] text-gray-300 text-[11px] uppercase tracking-wider border-b-2 border-[#253045] sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4">TANGGAL</th>
                  <th className="py-2.5 px-3">TIPE / EXNESS</th>
                  <th className="py-2.5 px-3 text-right">NOMINAL (Rp)</th>
                  <th className="py-2.5 px-3">CATATAN</th>
                  <th className="py-2.5 px-3.5 text-center">AKSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a2232] text-xs">
                {unifiedRows.length === 0 ? (
                  <tr className="bg-[#07090f]">
                    <td colSpan={5} className="py-7 px-4 text-center text-gray-400">
                      Belum ada catatan mutasi kas maupun riwayat closed Exness. Base Balance saat ini:{' '}
                      <strong className="text-amber-300">
                        {formatRupiahPlain(effectiveBaseBalance)}
                      </strong>
                      .
                    </td>
                  </tr>
                ) : (
                  unifiedRows.map((row) => {
                    if (row.kind === 'CAPITAL') {
                      const { entry } = row;
                      return (
                        <tr
                          key={row.rowKey}
                          className="odd:bg-[#07090f] even:bg-[#0d111b]/95 hover:bg-[#161e30] transition-colors"
                        >
                          <td className="py-2.5 px-4 text-gray-300 tabular-nums whitespace-nowrap">
                            {entry.date}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] text-[11px] font-bold border ${
                                entry.type === 'DEPOSIT'
                                  ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700'
                                  : entry.type === 'WITHDRAW'
                                  ? 'bg-rose-950/60 text-rose-300 border-rose-700'
                                  : 'bg-amber-950/60 text-amber-300 border-amber-700'
                              }`}
                            >
                              {entry.type === 'DEPOSIT' ? (
                                <ArrowDownLeft className="w-3 h-3" />
                              ) : entry.type === 'WITHDRAW' ? (
                                <ArrowUpRight className="w-3 h-3" />
                              ) : (
                                <Wallet className="w-3 h-3" />
                              )}
                              {entry.type === 'BASE_BALANCE' ? 'MODAL AWAL' : entry.type}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                            <span
                              className={
                                entry.type === 'WITHDRAW'
                                  ? 'text-rose-300'
                                  : entry.type === 'DEPOSIT'
                                  ? 'text-cyan-300'
                                  : 'text-amber-300'
                              }
                            >
                              {entry.type === 'WITHDRAW' ? '-' : ''}
                              {formatRupiahPlain(entry.amountIdr)}
                            </span>
                          </td>
                          <td
                            className="py-2.5 px-3 text-gray-300 max-w-[200px] truncate"
                            title={entry.notes}
                          >
                            {entry.notes}
                          </td>
                          <td className="py-2.5 px-3.5 text-center">
                            <button
                              type="button"
                              onClick={() => onDeleteEntry(entry.id)}
                              title="Hapus mutasi kas"
                              className="p-1.5 text-gray-400 hover:text-rose-300 hover:bg-rose-950/40 rounded-[2px] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    }

                    const { trade } = row;
                    const isWin = trade.status === 'WIN';
                    const isLoss = trade.status === 'LOSS';
                    return (
                      <tr
                        key={row.rowKey}
                        className="odd:bg-[#07090f] even:bg-[#0d111b]/95 hover:bg-[#161e30] transition-colors"
                      >
                        <td className="py-2.5 px-4 text-gray-300 tabular-nums whitespace-nowrap">
                          {trade.date}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] text-[11px] font-bold border ${
                              isWin
                                ? 'bg-emerald-950/70 text-emerald-300 border-emerald-600'
                                : isLoss
                                ? 'bg-rose-950/70 text-rose-300 border-rose-600'
                                : 'bg-slate-900 text-slate-300 border-slate-600'
                            }`}
                          >
                            {trade.direction === 'BUY' ? (
                              <TrendingUp className="w-3 h-3" />
                            ) : (
                              <TrendingDown className="w-3 h-3" />
                            )}
                            {trade.direction} · {isWin ? 'WIN' : isLoss ? 'LOSS' : 'BE'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                          <span
                            className={
                              trade.pnlIdr > 0
                                ? 'text-emerald-400'
                                : trade.pnlIdr < 0
                                ? 'text-rose-400'
                                : 'text-gray-300'
                            }
                          >
                            {formatSignedRupiah(trade.pnlIdr)}
                          </span>
                        </td>
                        <td
                          className="py-2.5 px-3 text-gray-300 max-w-[200px] truncate"
                          title={trade.notes}
                        >
                          {trade.notes ||
                            `XAUUSD ${trade.direction} ${trade.lotSize.toFixed(2)} lot @ $${trade.entry.toFixed(2)}${trade.closePrice ? ` → $${trade.closePrice.toFixed(2)}` : ''}`}
                        </td>
                        <td className="py-2.5 px-3.5 text-center">
                          <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold bg-[#111827] text-cyan-300 border border-cyan-800/70 rounded-[2px]">
                            EXNESS
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

