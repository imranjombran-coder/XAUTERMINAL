import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  Calendar,
  CheckCircle2,
  Crosshair,
  FlaskConical,
  GitPullRequest,
  Newspaper,
  RefreshCw,
  Repeat,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AdxOperator,
  AiAuditorLearningBundle,
  AiAuditorState,
  AllSessionAdxOperators,
  AllSessionBiasMandates,
  AllSessionBiasPredictions,
  AllSessionOrderModes,
  AuditorDirective,
  AuditorLesson,
  AuditorModelId,
  BiasMandate,
  CompoundingPlanConfig,
  CrossDeskLearningProfile,
  EffectiveDirectionalBias,
  ExnessAccountSummary,
  ForexFactoryCurrency,
  ForexFactoryImpact,
  Meja6NewsIntelSnapshot,
  OcoEngineSnapshot,
  PriorityLeg,
  SessionBiasFilterMode,
  SessionOcoParams,
  TeamDeskId,
  TeamMistakeTelemetry,
  TerminalLog,
  TopDownTimeframeKey,
  TradeRecord,
  TradingSessionKey,
  WhatIfBacktestResponse,
} from '../types/terminal';
import { DESKS_META, DeskNumber } from './PixelOfficeRoom';
import { JournalPanel } from './JournalPanel';
import {
  AUDITOR_MODEL_OPTIONS,
  AUDITOR_PARAM_LIMITS,
  DEFAULT_ALL_SESSION_ADX_OPERATORS,
  DEFAULT_ALL_SESSION_BIAS_MANDATES,
  DEFAULT_ALL_SESSION_ORDER_MODES,
  DEFAULT_ALL_SESSION_PARAMS,
  DEFAULT_COMPOUNDING_PLAN,
  DEFAULT_SL_RISK_DIRECTIVES,
  DEFAULT_TEAM_DESK_PARAMETERS,
  DEFAULT_TEAM_TELEMETRY,
  FACTORY_SESSION_PARAM,
  OCO_CONSTANTS,
  TEAM_DESK_LABELS,
  computeAdaptiveM1SlUsd,
  formatAdxOperatorSymbol,
  formatBiasMandateLabel,
  formatRupiahPlain,
  formatSignedRupiah,
  getDefaultAiAuditorLearningBundle,
  getDefaultSessionBiasPredictions,
  getGlobalSessionClock,
  getSessionTimeRangeLabel,
} from '../utils/storage';

export interface AuditorTestResult {
  ok: boolean;
  message: string;
}

interface EngineDeskModalProps {
  selectedDesk: DeskNumber | null;
  onSelectDesk: (desk: DeskNumber) => void;
  onClose: () => void;
  engine: OcoEngineSnapshot;
  exnessAccount: ExnessAccountSummary;
  logs: TerminalLog[];
  onClearLogs: () => void;
  trades: TradeRecord[];
  onAddTrade: (trade: TradeRecord) => void;
  onUpdateTradeStatus: (
    id: string,
    status: 'PENDING' | 'PENDING ORDER' | 'ACTIVE' | 'OPEN' | 'WIN' | 'LOSS' | 'BE',
    pnlIdr?: number
  ) => void;
  onDeleteTrade: (id: string) => void;
  usdIdrRate: number;
  livePrice: number;
  onOpenSettings: () => void;
  auditorState: AiAuditorState;
  activeWitaSession: TradingSessionKey;
  closedTradesCount: number;
  serverGeminiConfigured: boolean;
  isAuditorWorking: boolean;
  auditorError: string;
  isTestingAi: boolean;
  auditorTestResult: AuditorTestResult | null;
  onSaveAiConfig: (model: AuditorModelId) => void;
  onTestAiConnection: (model: AuditorModelId) => void;
  onForceEvaluate: () => void;
  onResetAuditorDefaults: () => void;
  auditorDirective?: AuditorDirective | null;
  auditorLessons?: AuditorLesson[];
  learningBundle?: AiAuditorLearningBundle;
  teamTelemetry?: TeamMistakeTelemetry;
  onDeleteTeamLesson?: (lessonId: string) => void;
  sessionOrderModes?: AllSessionOrderModes;
  sessionAdxOperators?: AllSessionAdxOperators;
  sessionBiasMandates?: AllSessionBiasMandates;
  sessionBiasPredictions?: AllSessionBiasPredictions;
  compoundingPlan?: CompoundingPlanConfig;
  onReanalyzeStructure?: () => void;
  isReanalyzingStructure?: boolean;
  onForceReevalFlip?: () => void;
  isReevaluatingFlip?: boolean;
  onUpdateSessionBiasFilterMode?: (mode: SessionBiasFilterMode) => void;
  newsIntel?: Meja6NewsIntelSnapshot | null;
  isRefreshingNewsIntel?: boolean;
  onRefreshNewsIntel?: () => void;
  crossDeskLearning?: CrossDeskLearningProfile | null;
  lastLocalSavedAt?: string | null;
  onResetLedgerKeepLearning?: () => void;
  isResettingLedger?: boolean;
  onResyncAtrRules?: () => void;
  isResyncingAtrRules?: boolean;
  onClearFlipVetoes?: () => void;
}

export const EngineDeskModal: React.FC<EngineDeskModalProps> = ({
  selectedDesk,
  onSelectDesk,
  onClose,
  engine,
  exnessAccount,
  logs,
  onClearLogs,
  trades,
  onAddTrade,
  onUpdateTradeStatus,
  onDeleteTrade,
  usdIdrRate,
  livePrice,
  onOpenSettings,
  auditorState,
  activeWitaSession,
  closedTradesCount,
  serverGeminiConfigured,
  isAuditorWorking,
  auditorError,
  isTestingAi,
  auditorTestResult,
  onSaveAiConfig,
  onTestAiConnection,
  onForceEvaluate,
  onResetAuditorDefaults,
  auditorDirective = null,
  auditorLessons = [],
  learningBundle = getDefaultAiAuditorLearningBundle(),
  teamTelemetry = DEFAULT_TEAM_TELEMETRY,
  onDeleteTeamLesson,
  sessionOrderModes = DEFAULT_ALL_SESSION_ORDER_MODES,
  sessionAdxOperators = DEFAULT_ALL_SESSION_ADX_OPERATORS,
  sessionBiasMandates = DEFAULT_ALL_SESSION_BIAS_MANDATES,
  sessionBiasPredictions,
  compoundingPlan = DEFAULT_COMPOUNDING_PLAN,
  onReanalyzeStructure,
  isReanalyzingStructure = false,
  onForceReevalFlip,
  isReevaluatingFlip = false,
  onUpdateSessionBiasFilterMode,
  newsIntel = null,
  isRefreshingNewsIntel = false,
  onRefreshNewsIntel,
  crossDeskLearning = null,
  lastLocalSavedAt = null,
  onResetLedgerKeepLearning,
  isResettingLedger = false,
  onResyncAtrRules,
  isResyncingAtrRules = false,
  onClearFlipVetoes,
}) => {
  const [draftModel, setDraftModel] = useState<AuditorModelId>(auditorState.aiModel);
  const [playbookFilter, setPlaybookFilter] = useState<'ALL' | TeamDeskId>('ALL');
  const [structureZoneTfFilter, setStructureZoneTfFilter] = useState<'ALL' | 'HTF' | 'LTF'>('ALL');
  const [confirmingMeja6LedgerReset, setConfirmingMeja6LedgerReset] = useState<boolean>(false);
  const [newsCurrencyFilter, setNewsCurrencyFilter] = useState<'ALL' | ForexFactoryCurrency>('ALL');
  const [newsImpactFilter, setNewsImpactFilter] = useState<'ALL' | ForexFactoryImpact>('ALL');
  const [hypAdxH4, setHypAdxH4] = useState<number>(
    auditorState.currentParams[activeWitaSession]?.adxH4 ?? FACTORY_SESSION_PARAM.adxH4
  );
  const [hypAdxH1, setHypAdxH1] = useState<number>(
    auditorState.currentParams[activeWitaSession]?.adxH1 ?? FACTORY_SESSION_PARAM.adxH1
  );
  const [hypAdxM30, setHypAdxM30] = useState<number>(
    auditorState.currentParams[activeWitaSession]?.adxM30 ?? FACTORY_SESSION_PARAM.adxM30
  );
  const [hypAdxM15, setHypAdxM15] = useState<number>(
    auditorState.currentParams[activeWitaSession]?.adxM15 ?? FACTORY_SESSION_PARAM.adxM15
  );
  const [hypAdxM5, setHypAdxM5] = useState<number>(
    auditorState.currentParams[activeWitaSession]?.adxM5 ?? FACTORY_SESSION_PARAM.adxM5
  );
  const [hypAdxM1, setHypAdxM1] = useState<number>(
    auditorState.currentParams[activeWitaSession]?.adxM1 ?? FACTORY_SESSION_PARAM.adxM1
  );
  const [hypMinScore, setHypMinScore] = useState<number>(
    auditorState.currentParams[activeWitaSession]?.minScore ?? FACTORY_SESSION_PARAM.minScore
  );
  const [hypAdxOperator, setHypAdxOperator] = useState<AdxOperator>(
    (engine.sessionAdxOperators ?? sessionAdxOperators)[activeWitaSession] ?? 'GTE'
  );
  const [hypBiasMandate, setHypBiasMandate] = useState<BiasMandate>(
    (engine.sessionBiasMandates ?? sessionBiasMandates)[activeWitaSession] ?? 'AUTO_6TF'
  );
  const [whatIfScope, setWhatIfScope] = useState<'ALL_SESSIONS' | 'ACTIVE_SESSION'>('ALL_SESSIONS');
  const [isRunningWhatIf, setIsRunningWhatIf] = useState<boolean>(false);
  const [whatIfError, setWhatIfError] = useState<string>('');
  const [whatIfResult, setWhatIfResult] = useState<WhatIfBacktestResponse | null>(null);

  useEffect(() => {
    setDraftModel(auditorState.aiModel);
  }, [auditorState.aiModel, selectedDesk]);

  const activeSessCfg = auditorState.currentParams[activeWitaSession];
  const activeSessOp = (engine.sessionAdxOperators ?? sessionAdxOperators)[activeWitaSession] ?? 'GTE';
  const activeSessBias = (engine.sessionBiasMandates ?? sessionBiasMandates)[activeWitaSession] ?? 'AUTO_6TF';

  useEffect(() => {
    if (activeSessCfg && !whatIfResult) {
      setHypAdxH4(activeSessCfg.adxH4);
      setHypAdxH1(activeSessCfg.adxH1);
      setHypAdxM30(activeSessCfg.adxM30);
      setHypAdxM15(activeSessCfg.adxM15);
      setHypAdxM5(activeSessCfg.adxM5);
      setHypAdxM1(activeSessCfg.adxM1);
      setHypMinScore(activeSessCfg.minScore);
      setHypAdxOperator(activeSessOp);
      setHypBiasMandate(activeSessBias);
    }
  }, [
    activeSessCfg?.adxH4,
    activeSessCfg?.adxH1,
    activeSessCfg?.adxM30,
    activeSessCfg?.adxM15,
    activeSessCfg?.adxM5,
    activeSessCfg?.adxM1,
    activeSessCfg?.minScore,
    activeSessOp,
    activeSessBias,
    whatIfResult,
  ]);

  if (!selectedDesk) return null;
  const meta = DESKS_META[selectedDesk - 1];
  if (!meta) return null;

  const recentClosed5 = trades
    .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
    .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0))
    .slice(0, 5);

  const activeBuy = engine.openPositions.find((p) => p.direction === 'BUY');
  const activeSell = engine.openPositions.find((p) => p.direction === 'SELL');
  const liveSessionParams =
    engine.activeSessionParams ??
    auditorState.currentParams[activeWitaSession] ??
    FACTORY_SESSION_PARAM;
  const resolvedSession = engine.activeSession ?? activeWitaSession;
  const resolvedOrderModes = engine.sessionOrderModes ?? sessionOrderModes;
  const activeOrderMode =
    engine.activeOrderMode ?? resolvedOrderModes[resolvedSession] ?? 'STOP';
  const resolvedAdxOperators = engine.sessionAdxOperators ?? sessionAdxOperators;
  const activeAdxOperator: AdxOperator =
    engine.activeAdxOperator ?? resolvedAdxOperators[resolvedSession] ?? 'GTE';
  const resolvedBiasMandates = engine.sessionBiasMandates ?? sessionBiasMandates;
  const resolvedBiasPredictions =
    engine.sessionBiasPredictions ??
    sessionBiasPredictions ??
    auditorState.sessionBiasPredictions ??
    getDefaultSessionBiasPredictions(resolvedSession);
  const activeBiasMandate: BiasMandate =
    engine.activeBiasMandate ?? resolvedBiasMandates[resolvedSession] ?? 'AUTO_6TF';
  const adxOpSym = formatAdxOperatorSymbol(activeAdxOperator);
  const computedM1Sl = computeAdaptiveM1SlUsd(engine.adxM1 ?? 18.5);
  const liveAdaptiveSl = {
    slUsd: engine.adaptiveSlUsd ?? computedM1Sl.slUsd,
    tierLabel: engine.adaptiveSlTierLabel || computedM1Sl.tierLabel,
  };
  const liveClock = engine.sessionClock ?? getGlobalSessionClock();
  const liveOverlapLabel = liveClock.isLondonNyOverlap
    ? 'OVERLAP LONDON–NY'
    : liveClock.isAsiaLondonOverlap
      ? 'OVERLAP ASIA–LONDON'
      : 'NON-OVERLAP';
  const liveLotAudit = engine.lotAudit ?? null;
  const liveMarketStructure = engine.marketStructure ?? null;
  const liveTopDown = engine.topDown;
  const livePullback = engine.pullbackReversal ?? null;
  const liveSweep = engine.liquiditySweep ?? null;
  const liveDownTopFlip = engine.downTopFlip ?? null;
  const liveAtrSynergy = engine.atrVolatilitySynergy ?? null;
  const liveRecentVetoes = engine.recentFlipVetoes ?? [];
  const liveSharpBrief = engine.sharpBrief ?? null;
  const liveExnessCap = engine.liveExnessCapital ?? null;
  const liveMeeting = engine.meetingSession ?? null;
  const liveCompliance = engine.deskCompliance ?? null;
  const liveSessionBiasFilter = engine.sessionBiasFilter ?? liveTopDown?.sessionBiasFilter ?? null;
  const activeSessionFilterMode: SessionBiasFilterMode =
    liveSessionBiasFilter?.mode ??
    learningBundle.teamDeskParams.meja1Oco.sessionBiasFilterMode ??
    'AI_ADAPTIVE';
  const effectiveBias: EffectiveDirectionalBias =
    engine.effectiveBias ??
    liveTopDown?.effectiveBias ??
    (activeBiasMandate === 'HOLD' || engine.dmsBias === 'CHOPPY'
      ? 'HOLD'
      : activeBiasMandate === 'BULLISH_ONLY'
        ? engine.dmsBias === 'BULLISH'
          ? 'BULLISH'
          : 'HOLD'
        : activeBiasMandate === 'BEARISH_ONLY'
          ? engine.dmsBias === 'BEARISH'
            ? 'BEARISH'
            : 'HOLD'
          : engine.dmsBias);
  const biasAlignmentStatus: 'ALIGNED' | 'CONFLICT' | 'HOLD' =
    engine.biasAlignmentStatus ??
    liveTopDown?.biasAlignmentStatus ??
    (activeBiasMandate === 'HOLD' || engine.dmsBias === 'CHOPPY'
      ? 'HOLD'
      : effectiveBias === 'HOLD'
        ? 'CONFLICT'
        : 'ALIGNED');
  const priorityLeg: PriorityLeg =
    engine.priorityLeg ?? liveTopDown?.priorityLeg ?? 'BALANCED';
  const ocoBracketPairLabel =
    engine.ocoBracketPairLabel ??
    liveTopDown?.ocoBracketPairLabel ??
    (effectiveBias === 'BULLISH'
      ? 'BUY_LIMIT + BUY_STOP'
      : effectiveBias === 'BEARISH'
        ? 'SELL_LIMIT + SELL_STOP'
        : 'HOLD');
  const limitLegDist = engine.limitLegDistanceUsd ?? engine.sellStopDistanceUsd;
  const stopLegDist = engine.stopLegDistanceUsd ?? engine.buyStopDistanceUsd;
  const isBullishEffective = effectiveBias === 'BULLISH';
  const isBearishEffective = effectiveBias === 'BEARISH';

  const renderTopDownMatrix = (options?: { showFlipGuard?: boolean; compactTitle?: string }) => {
    const showFlipGuard = Boolean(options?.showFlipGuard);
    const td = liveTopDown;
    if (!td || !Array.isArray(td.timeframes) || td.timeframes.length === 0) {
      return (
        <div className="p-2.5 bg-[#080d16] border border-slate-800 rounded text-[11px] text-gray-400">
          Menunggu sinkronisasi matriks Top-Down 6 TF (H4 &rarr; H1 &rarr; M30 &rarr; M15 &rarr; M5 &rarr; M1)...
        </div>
      );
    }
    const phaseColor =
      td.momentumPhase === 'EXPANSION'
        ? 'text-emerald-300'
        : td.momentumPhase === 'PULLBACK'
        ? 'text-amber-300'
        : td.momentumPhase === 'TRANSITION'
        ? 'text-cyan-300'
        : 'text-rose-300';
    const biasColor =
      td.consensusBias === 'BULLISH'
        ? 'text-emerald-300'
        : td.consensusBias === 'BEARISH'
        ? 'text-rose-300'
        : 'text-amber-300';
    const flipGuardColor =
      td.flipAllowedDirection === 'BOTH'
        ? 'text-emerald-300'
        : td.flipAllowedDirection === 'NONE'
        ? 'text-rose-300'
        : 'text-amber-300';

    return (
      <div className="bg-[#080d16] border border-slate-700/80 rounded overflow-hidden">
        {/* Summary Bar */}
        <div className="px-3 py-2 bg-[#0d1524] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="font-bold text-cyan-300 tracking-wide">
            {options?.compactTitle || 'ANALISA TOP-DOWN 6 TIMEFRAME (H4 → H1 → M30 → M15 → M5 → M1)'}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
            <span>
              Skor:{' '}
              <strong className={td.totalScore >= td.minScoreRequired ? 'text-emerald-300' : 'text-amber-300'}>
                {td.totalScore}/100
              </strong>{' '}
              <span className="text-gray-400">(Min {td.minScoreRequired})</span>
            </span>
            <span className="text-slate-600">|</span>
            <span>
              Fase: <strong className={phaseColor}>{td.momentumPhase}</strong>
            </span>
            <span className="text-slate-600">|</span>
            <span>
              Konsensus: <strong className={biasColor}>{td.consensusBias}</strong>{' '}
              <span className="text-gray-400">({td.alignedCount}/6 TF)</span>
            </span>
          </div>
        </div>

        {/* Layer Subtotals */}
        <div className="px-3 py-1.5 bg-black/50 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-gray-300">
          <span>
            Makro (H4+H1):{' '}
            <strong className={td.macroGatePassed ? 'text-emerald-300' : 'text-rose-300'}>
              {td.macroScore}/40 ({td.macroGatePassed ? 'LOLOS' : 'TAHAN'})
            </strong>
          </span>
          <span>
            Menengah (M30+M15): <strong className="text-cyan-300">{td.midScore}/30</strong>
          </span>
          <span>
            Mikro (M5+M1):{' '}
            <strong className={td.microGatePassed ? 'text-emerald-300' : 'text-rose-300'}>
              {td.microScore}/30 ({td.microGatePassed ? 'LOLOS' : 'TAHAN'})
            </strong>
          </span>
          <span>
            Blended ADX 6-TF: <strong className="text-amber-300">{td.adxBlended6Tf.toFixed(1)}</strong>
          </span>
        </div>

        {/* Clean Tabular 6-TF Matrix */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse font-mono text-[11px] tabular-nums">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] text-gray-400 uppercase bg-[#0a101b]">
                <th className="py-1.5 px-2.5 font-bold">TF</th>
                <th className="py-1.5 px-2 font-bold">Layer</th>
                <th className="py-1.5 px-2 text-right font-bold">ADX (Slope)</th>
                <th className="py-1.5 px-2 text-right font-bold">Target</th>
                <th className="py-1.5 px-2 text-center font-bold">DSM (+DI / -DI)</th>
                <th className="py-1.5 px-2 text-right font-bold">DIFF (Min)</th>
                <th className="py-1.5 px-2 text-right font-bold">Skor</th>
                <th className="py-1.5 px-2.5 text-right font-bold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {td.timeframes.map((row) => {
                const slopeStr = row.adxSlope >= 0 ? `+${row.adxSlope.toFixed(1)}` : row.adxSlope.toFixed(1);
                const rowBiasColor =
                  row.dmsBias === 'BULLISH'
                    ? 'text-emerald-300'
                    : row.dmsBias === 'BEARISH'
                    ? 'text-rose-300'
                    : 'text-amber-300';
                const layerLabel =
                  row.layer === 'MACRO' ? 'Makro' : row.layer === 'MID' ? 'Menengah' : 'Mikro';
                return (
                  <tr key={row.tf} className="hover:bg-slate-900/40">
                    <td className="py-1.5 px-2.5 font-bold text-white">{row.tf}</td>
                    <td className="py-1.5 px-2 text-gray-400">{layerLabel}</td>
                    <td className="py-1.5 px-2 text-right">
                      <span className={row.adxPassed ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                        {row.adx.toFixed(1)}
                      </span>{' '}
                      <span className={row.adxSlope >= 0 ? 'text-cyan-400 text-[10px]' : 'text-amber-400 text-[10px]'}>
                        ({slopeStr})
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right text-gray-300">
                      {adxOpSym} {row.adxTarget}
                    </td>
                    <td className="py-1.5 px-2 text-center">
                      <span className={`font-bold ${rowBiasColor}`}>{row.dmsBias}</span>{' '}
                      <span className="text-gray-400 text-[10px]">
                        ({row.plusDi.toFixed(1)}/{row.minusDi.toFixed(1)})
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <span className={row.diffPassed ? 'text-emerald-300 font-bold' : 'text-amber-300'}>
                        {row.diDiff.toFixed(1)}
                      </span>{' '}
                      <span className="text-gray-500 text-[10px]">(&ge;{row.diffTarget.toFixed(1)})</span>
                    </td>
                    <td className="py-1.5 px-2 text-right text-gray-200 font-bold">
                      {row.earnedScore}/{row.weight}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-bold">
                      {row.adxPassed && row.diffPassed ? (
                        <span className="text-emerald-300">LOLOS</span>
                      ) : row.adxPassed ? (
                        <span className="text-amber-300">DIFF RENDAH</span>
                      ) : (
                        <span className="text-rose-300">TAHAN</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Optional Reversal-Gated FLIP Guard Footer */}
        {showFlipGuard && (
          <div className="px-3 py-2 bg-[#0d121d] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-gray-300">
              <strong className="text-amber-300">Reversal-Gated FLIP 6-TF:</strong>{' '}
              <strong className={flipGuardColor}>{td.flipAllowedDirection}</strong>{' '}
              <span className="text-gray-400">(Bias Efektif: {effectiveBias} · Mandat AI: {activeBiasMandate})</span>
            </span>
            <span className="text-gray-400">{td.flipGuardReason}</span>
          </div>
        )}
      </div>
    );
  };

  const handleRunWhatIfBacktest = async (
    overrideH4?: number,
    overrideOp?: AdxOperator,
    overrideMinScore?: number,
    overrideBiasMandate?: BiasMandate
  ) => {
    const targetH4 = typeof overrideH4 === 'number' ? overrideH4 : hypAdxH4;
    const targetOp = overrideOp ?? hypAdxOperator;
    const targetMinScore = typeof overrideMinScore === 'number' ? overrideMinScore : hypMinScore;
    const targetBias = overrideBiasMandate ?? hypBiasMandate;
    if (recentClosed5.length === 0) {
      setWhatIfError('Belum ada trade tertutup (WIN/LOSS/BE) di Jurnal untuk disimulasikan.');
      return;
    }
    setIsRunningWhatIf(true);
    setWhatIfError('');
    try {
      const res = await fetch('/api/auditor/what-if-backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trades: recentClosed5,
          currentParams: auditorState.currentParams,
          sessionOrderModes: resolvedOrderModes,
          sessionAdxOperators: resolvedAdxOperators,
          sessionBiasMandates: resolvedBiasMandates,
          activeSession: resolvedSession,
          applyScope: whatIfScope,
          hypotheticalAdxH4: targetH4,
          hypotheticalAdxH1: hypAdxH1,
          hypotheticalAdxM30: hypAdxM30,
          hypotheticalAdxM15: hypAdxM15,
          hypotheticalAdxM5: hypAdxM5,
          hypotheticalAdxM1: hypAdxM1,
          hypotheticalMinScore: targetMinScore,
          hypotheticalAdxOperator: targetOp,
          hypotheticalBiasMandate: targetBias,
        }),
      });
      const json = (await res.json()) as WhatIfBacktestResponse;
      if (!res.ok || !json?.success) {
        setWhatIfError(json?.message || `Gagal menjalankan simulasi What-If (HTTP ${res.status}).`);
        return;
      }
      setWhatIfResult(json);
    } catch (err: any) {
      setWhatIfError(err?.message || 'Network error saat menjalankan simulasi What-If.');
    } finally {
      setIsRunningWhatIf(false);
    }
  };

  const nextAutoAuditTarget = auditorState.lastAuditedClosedCount + 5;
  const remainingTradesToAudit = Math.max(0, nextAutoAuditTarget - closedTradesCount);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Detail ${meta.tag}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-[#0e121e] border-4 border-[#94a3b8] pixel-frame overflow-hidden text-gray-100"
      >
        {/* Retro Title Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#1d2842] border-b-4 border-[#0a0d16] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {selectedDesk === 1 && <Crosshair className="w-5 h-5 text-sky-400 shrink-0" />}
            {selectedDesk === 2 && <Activity className="w-5 h-5 text-emerald-400 shrink-0" />}
            {selectedDesk === 3 && <GitPullRequest className="w-5 h-5 text-purple-400 shrink-0" />}
            {selectedDesk === 4 && <Repeat className="w-5 h-5 text-amber-400 shrink-0" />}
            {selectedDesk === 5 && <ShieldCheck className="w-5 h-5 text-pink-400 shrink-0" />}
            {selectedDesk === 6 && <BarChart3 className="w-5 h-5 text-teal-400 shrink-0" />}
            {selectedDesk === 7 && <Bot className="w-5 h-5 text-cyan-400 shrink-0" />}
            <div className="min-w-0">
              <div className="font-mono font-extrabold text-sm sm:text-base text-white truncate">
                {meta.tag}
              </div>
              <div className="font-mono text-xs sm:text-sm text-cyan-300 truncate">
                {meta.subtitle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {DESKS_META.map((dm) => (
              <button
                key={dm.id}
                type="button"
                onClick={() => onSelectDesk(dm.id)}
                className={`px-2.5 py-1 border-2 font-mono font-bold text-xs sm:text-sm leading-none cursor-pointer transition-colors ${
                  selectedDesk === dm.id
                    ? 'bg-amber-400 text-black border-white font-extrabold'
                    : 'bg-[#101626] text-gray-300 border-[#334155] hover:text-white'
                }`}
              >
                M{dm.id}
              </button>
            ))}

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup jendela meja"
              className="ml-2 px-3 py-1 bg-rose-600 hover:bg-rose-500 text-white border-2 border-rose-200 font-mono font-bold text-xs sm:text-sm flex items-center gap-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Tutup</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto ai-drawer-scroll bg-[#070910] p-4 font-mono text-xs sm:text-[13px] space-y-4">
          {selectedDesk === 1 && (
            <div className="space-y-3">
              <div className="p-3 bg-[#0b1220] border border-sky-800/60 rounded space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sky-300 font-bold text-sm sm:text-base">
                    KONDISI 0: OCO SEARAH BIAS ({ocoBracketPairLabel}) · TOP-DOWN 6 TF
                  </div>
                  <div className="text-xs font-mono text-gray-300 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span>
                      Mandat AI:{' '}
                      <strong
                        className={
                          activeBiasMandate === 'BULLISH_ONLY'
                            ? 'text-emerald-300'
                            : activeBiasMandate === 'BEARISH_ONLY'
                              ? 'text-rose-300'
                              : activeBiasMandate === 'HOLD'
                                ? 'text-amber-300'
                                : 'text-cyan-300'
                        }
                      >
                        {formatBiasMandateLabel(activeBiasMandate)}
                      </strong>
                    </span>
                    <span className="text-slate-600">·</span>
                    <span>
                      Prioritas:{' '}
                      <strong className={priorityLeg === 'LIMIT' ? 'text-amber-300' : priorityLeg === 'STOP' ? 'text-sky-300' : 'text-gray-200'}>
                        {priorityLeg === 'STOP' ? 'STOP (EXPANSION)' : priorityLeg === 'LIMIT' ? 'LIMIT (PULLBACK)' : 'SEIMBANG'}
                      </strong>
                    </span>
                    <span className="text-slate-600">·</span>
                    <span>
                      ADX Op:{' '}
                      <strong className={activeAdxOperator === 'LTE' ? 'text-purple-300' : 'text-emerald-300'}>
                        {adxOpSym}
                      </strong>
                    </span>
                    <span className="text-slate-600">·</span>
                    <span>
                      Sesi: <strong className="text-cyan-300">{resolvedSession}</strong> ({getSessionTimeRangeLabel(resolvedSession)})
                    </span>
                  </div>
                </div>
                <p className="text-gray-300 leading-relaxed">
                  Saat belum ada posisi maupun pending order, Meja 1 memasang{' '}
                  <strong className="text-cyan-300">2 pending order searah Bias Efektif (Live 6-TF + Konfirmasi AI Auditor)</strong>{' '}
                  dengan prinsip <strong>Full OCO Netting</strong> (begitu satu kaki tereksekusi, pasangan searahnya langsung dihapus otomatis).{' '}
                  {isBullishEffective ? (
                    <>
                      Bias aktif <strong className="text-emerald-300">BULLISH</strong> &rarr; pasang{' '}
                      <strong className="text-emerald-300">BUY LIMIT</strong> di{' '}
                      <code>Bid - ${limitLegDist.toFixed(2)} (${(engine.bid - limitLegDist).toFixed(2)})</code> &amp;{' '}
                      <strong className="text-sky-300">BUY STOP</strong> di{' '}
                      <code>Ask + ${stopLegDist.toFixed(2)} (${(engine.ask + stopLegDist).toFixed(2)})</code>.
                    </>
                  ) : isBearishEffective ? (
                    <>
                      Bias aktif <strong className="text-rose-300">BEARISH</strong> &rarr; pasang{' '}
                      <strong className="text-rose-300">SELL LIMIT</strong> di{' '}
                      <code>Ask + ${limitLegDist.toFixed(2)} (${(engine.ask + limitLegDist).toFixed(2)})</code> &amp;{' '}
                      <strong className="text-amber-300">SELL STOP</strong> di{' '}
                      <code>Bid - ${stopLegDist.toFixed(2)} (${(engine.bid - stopLegDist).toFixed(2)})</code>.
                    </>
                  ) : (
                    <>
                      Bias efektif sedang <strong className="text-amber-300">HOLD ({biasAlignmentStatus})</strong> &rarr; menahan pemasangan OCO sampai Live 6-TF selaras dengan Mandat AI Auditor.
                    </>
                  )}{' '}
                  Base <strong className="text-amber-300">${engine.ocoDistanceUsd.toFixed(2)}</strong> (ATR{' '}
                  <strong>{liveSessionParams.atrMult.toFixed(1)}x</strong>) · Lot <strong>{engine.lotSize.toFixed(2)}</strong> · SL- Adaptif M1: <strong>${liveAdaptiveSl.slUsd.toFixed(2)} USD</strong>.
                </p>
                {engine.antiFakeoutReason && (
                  <div className={`text-xs px-2.5 py-1.5 rounded border ${
                    engine.entryAllowed
                      ? 'bg-emerald-950/50 border-emerald-700/70 text-emerald-300'
                      : 'bg-amber-950/50 border-amber-700/70 text-amber-300'
                  }`}>
                    Gate Status 6-TF: {engine.antiFakeoutReason}
                  </div>
                )}

                {/* Top-Down 6-TF Momentum Matrix (Meja 1 OCO) */}
                {renderTopDownMatrix({ compactTitle: 'MATRIKS MOMENTUM TOP-DOWN 6 TF (MEJA 1 OCO SEARAH BIAS)' })}

                {/* Anti-Trap Liquidity Sweep & Reversal Guard (AI Indicator -> Meja 1 OCO) */}
                {(liveSweep || livePullback || liveSharpBrief) && (
                  <div className="p-2.5 bg-[#090d16] border border-slate-800 rounded font-mono tabular-nums text-[11px] space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-amber-300 uppercase">
                        Proteksi Anti-Trap AI Indicator (Liquidity Sweep &amp; Pullback ADX/DMS)
                      </span>
                      <span
                        className={`font-bold ${
                          (liveSweep && liveSweep.sweepType !== 'NONE' && liveSweep.opposesEffectiveBias) ||
                          livePullback?.takeProfitAction === 'REVERSAL_ALERT' ||
                          livePullback?.protectedLevelBreached
                            ? 'text-rose-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {livePullback?.protectedLevelBreached
                          ? 'PROTECTED HL/LH JEBOL'
                          : liveSweep && liveSweep.sweepType !== 'NONE'
                            ? `SWEEP ${liveSweep.sweepType} (${liveSweep.confidenceScore}%)`
                            : livePullback?.takeProfitAction === 'REVERSAL_ALERT'
                              ? 'REVERSAL ALERT'
                              : liveSharpBrief
                                ? `KONVIKSI ${liveSharpBrief.convictionScore}/100 · JALUR BERSIH`
                                : 'JALUR OCO BERSIH'}
                      </span>
                    </div>
                    {liveSharpBrief && (
                      <div className="text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px]">
                        <span>
                          Postur: <strong className="text-cyan-300">{liveSharpBrief.tacticalPosture}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          Invalidasi: <strong className="text-amber-200">{liveSharpBrief.invalidationLabel}</strong>
                        </span>
                      </div>
                    )}
                    <div className="text-gray-300 leading-snug">
                      {liveSharpBrief?.deskOrders.meja1
                        ? liveSharpBrief.deskOrders.meja1
                        : liveSweep && liveSweep.sweepType !== 'NONE'
                          ? liveSweep.directiveForDesks
                          : livePullback?.directiveForDesks || 'Belum ada ancaman Liquidity Sweep atau Reversal lawan.'}
                    </div>
                  </div>
                )}

                {/* Arahan & Rules Terbaru AI Auditor (Meja 7 -> Meja 1 OCO) */}
                <div className="p-2.5 bg-[#08131d] border border-cyan-700/70 rounded space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold text-cyan-300 tracking-wide">
                      ARAHAN &amp; RULES TERBARU AI AUDITOR (MEJA 7 &rarr; M1 OCO)
                    </span>
                    <span
                      className={`text-[11px] font-extrabold ${
                        auditorDirective?.action === 'COOLDOWN' && auditorDirective.cooldownUntil > Date.now()
                          ? 'text-rose-300'
                          : auditorDirective
                            ? 'text-emerald-300'
                            : 'text-slate-300'
                      }`}
                    >
                      {auditorDirective?.action === 'COOLDOWN' && auditorDirective.cooldownUntil > Date.now()
                        ? `COOLDOWN ${auditorDirective.cooldownMinutes}M AKTIF`
                        : auditorDirective
                          ? `PATUH RULES 6-TF · ${resolvedSession.toUpperCase()}`
                          : `DEFAULT SESI · ${resolvedSession.toUpperCase()}`}
                    </span>
                  </div>
                  {auditorDirective ? (
                    <div className="space-y-1">
                      <div className="text-xs text-cyan-100 leading-snug">
                        Perintah ke OCO: &ldquo;{auditorDirective.ocoMessage}&rdquo;
                        {auditorDirective.issuedAt && (
                          <span className="text-gray-400">
                            {' '}
                            · {new Date(auditorDirective.issuedAt).toLocaleTimeString('id-ID')}
                          </span>
                        )}
                      </div>
                      {auditorDirective.learnedRule && (
                        <div className="text-[11px] text-amber-200/95 leading-snug">
                          Pelajaran AI Auditor: {auditorDirective.learnedRule}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-gray-400">
                      Belum ada perintah evaluasi baru — OCO mematuhi parameter 6-TF &amp; Mandat Bias sesi {resolvedSession} dari Meja 7.
                    </div>
                  )}
                  <div className="text-[11px] font-mono tabular-nums text-gray-300 pt-0.5">
                    Target 6-TF ({adxOpSym}): H4 <strong className="text-amber-300">{liveSessionParams.adxH4}</strong> / H1{' '}
                    <strong className="text-amber-200">{liveSessionParams.adxH1}</strong> / M30{' '}
                    <strong className="text-sky-300">{liveSessionParams.adxM30}</strong> / M15{' '}
                    <strong className="text-cyan-300">{liveSessionParams.adxM15}</strong> / M5{' '}
                    <strong className="text-emerald-200">{liveSessionParams.adxM5}</strong> / M1{' '}
                    <strong className="text-emerald-300">{liveSessionParams.adxM1}</strong> · Min Skor{' '}
                    <strong className="text-white">{liveSessionParams.minScore}</strong> · ATR{' '}
                    <strong className="text-purple-300">{liveSessionParams.atrMult.toFixed(1)}x</strong>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <div className="p-3 bg-black border border-gray-800 rounded">
                  <div className="text-xs text-gray-400">
                    SKOR TOP-DOWN 6-TF (MIN {liveSessionParams.minScore})
                  </div>
                  <div className={`text-lg font-bold tabular-nums ${engine.entryAllowed ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {liveTopDown ? `${liveTopDown.totalScore}/100` : engine.adx14.toFixed(1)} ({engine.entryAllowed ? 'LOLOS' : 'TERTAHAN'})
                  </div>
                </div>
                <div className="p-3 bg-black border border-gray-800 rounded">
                  <div className="text-xs text-gray-400">
                    MANDAT AI vs LIVE 6-TF ({biasAlignmentStatus})
                  </div>
                  <div
                    className={`text-lg font-bold ${
                      isBullishEffective
                        ? 'text-emerald-400'
                        : isBearishEffective
                        ? 'text-rose-400'
                        : 'text-amber-400'
                    }`}
                  >
                    {effectiveBias} · {activeBiasMandate === 'AUTO_6TF' ? 'AUTO' : activeBiasMandate.replace('_ONLY', '')}
                  </div>
                </div>
                <div
                  className={`p-3 bg-black rounded border ${
                    priorityLeg === 'LIMIT' ? 'border-amber-500/80' : 'border-gray-800'
                  }`}
                >
                  <div className="text-xs text-gray-400 flex items-center justify-between gap-1">
                    <span>
                      {isBullishEffective ? 'KAKI BUY LIMIT' : isBearishEffective ? 'KAKI SELL LIMIT' : 'KAKI LIMIT'} (Pullback)
                    </span>
                    {priorityLeg === 'LIMIT' && (
                      <span className="text-[10px] font-extrabold text-amber-300">DEKAT</span>
                    )}
                  </div>
                  <div
                    className={`text-lg font-bold tabular-nums ${
                      isBullishEffective ? 'text-emerald-300' : isBearishEffective ? 'text-rose-300' : 'text-gray-500'
                    }`}
                  >
                    {isBullishEffective
                      ? `$${(engine.bid - limitLegDist).toFixed(2)}`
                      : isBearishEffective
                        ? `$${(engine.ask + limitLegDist).toFixed(2)}`
                        : 'HOLD'}
                  </div>
                  <div className="text-[10px] text-gray-400 tabular-nums">
                    {isBullishEffective
                      ? `Bid -$${limitLegDist.toFixed(2)}`
                      : isBearishEffective
                        ? `Ask +$${limitLegDist.toFixed(2)}`
                        : 'Menunggu konfirmasi bias'}
                  </div>
                </div>
                <div
                  className={`p-3 bg-black rounded border ${
                    priorityLeg === 'STOP' ? 'border-sky-500/80' : 'border-gray-800'
                  }`}
                >
                  <div className="text-xs text-gray-400 flex items-center justify-between gap-1">
                    <span>
                      {isBullishEffective ? 'KAKI BUY STOP' : isBearishEffective ? 'KAKI SELL STOP' : 'KAKI STOP'} (Breakout)
                    </span>
                    {priorityLeg === 'STOP' && (
                      <span className="text-[10px] font-extrabold text-sky-300">DEKAT</span>
                    )}
                  </div>
                  <div
                    className={`text-lg font-bold tabular-nums ${
                      isBullishEffective ? 'text-emerald-300' : isBearishEffective ? 'text-rose-300' : 'text-gray-500'
                    }`}
                  >
                    {isBullishEffective
                      ? `$${(engine.ask + stopLegDist).toFixed(2)}`
                      : isBearishEffective
                        ? `$${(engine.bid - stopLegDist).toFixed(2)}`
                        : 'HOLD'}
                  </div>
                  <div className="text-[10px] text-gray-400 tabular-nums">
                    {isBullishEffective
                      ? `Ask +$${stopLegDist.toFixed(2)}`
                      : isBearishEffective
                        ? `Bid -$${stopLegDist.toFixed(2)}`
                        : 'Menunggu konfirmasi bias'}
                  </div>
                </div>
              </div>
              <div className="p-3 bg-black border border-gray-800 rounded">
                <div className="text-xs font-bold text-gray-300 mb-2">
                  Pending Orders Aktif di Exness ({engine.pendingOrders.length})
                </div>
                {engine.pendingOrders.length === 0 ? (
                  <div className="text-gray-500">Tidak ada pending order saat ini.</div>
                ) : (
                  <div className="space-y-1">
                    {engine.pendingOrders.map((po) => {
                      const expiryMinutes = learningBundle.teamDeskParams.meja6Cleaner.pendingExpiryMinutes || 4;
                      const expiryMs = expiryMinutes * 60 * 1000;
                      const createdMs = po.createdAt ? Date.parse(po.createdAt) : NaN;
                      const remSecTotal = Number.isFinite(createdMs)
                        ? Math.max(0, Math.ceil((expiryMs - (Date.now() - createdMs)) / 1000))
                        : null;
                      const remText =
                        remSecTotal !== null
                          ? `Auto-Del Meja 6: ${Math.floor(remSecTotal / 60)}:${String(remSecTotal % 60).padStart(2, '0')}`
                          : `Max ${expiryMinutes}m`;
                      return (
                        <div key={po.id} className="flex flex-wrap justify-between gap-2 p-2 bg-[#0f1420] rounded border border-gray-800">
                          <span className="font-bold text-cyan-300">{po.orderType} #{po.id}</span>
                          <span className="tabular-nums">
                            Price: ${po.price.toFixed(2)} · {po.volume.toFixed(2)} Lot ·{' '}
                            <span className="text-amber-300">{remText}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              {/* STRUCTURAL PRECISION & AUTO-REPRICE PANEL (MEJA 1) */}
              {(() => {
                const prec = engine.precision;
                const pr = engine.profitRuntime;
                const m1Params = learningBundle.teamDeskParams.meja1Oco;
                const grade = prec?.precisionGrade ?? 'HIGH';
                const gradeTone =
                  grade === 'OPTIMAL'
                    ? 'text-emerald-300'
                    : grade === 'DEFENSIVE'
                      ? 'text-amber-300'
                      : 'text-sky-300';
                const reanchorCount = pr?.reanchorCountCycle ?? 0;
                const lastReanchor = pr?.lastReanchorReason ?? '';
                return (
                  <div className="p-3 bg-[#080d16] border border-slate-800 rounded space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="font-bold text-cyan-300 uppercase">
                          Presisi Swing Struktural &amp; Auto-Reprice
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className={`font-bold ${gradeTone}`}>GRADE {grade}</span>
                        <span className="text-slate-600">·</span>
                        <span className={m1Params.swingSnapEnabled ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                          Swing Snap {m1Params.swingSnapEnabled ? 'AKTIF' : 'OFF (ATR)'}
                        </span>
                      </div>
                      {onReanalyzeStructure && (
                        <button
                          type="button"
                          onClick={onReanalyzeStructure}
                          disabled={isReanalyzingStructure}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#101929] hover:bg-[#162238] disabled:opacity-60 border border-cyan-700/70 rounded text-[11px] font-mono font-bold text-cyan-200 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isReanalyzingStructure ? 'animate-spin' : ''}`} />
                          <span>{isReanalyzingStructure ? 'Menganalisa...' : 'Analisa Ulang Struktur'}</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 font-mono tabular-nums text-[11px]">
                      <div className="p-2 bg-black/70 border border-slate-800 rounded space-y-0.5">
                        <div className="text-[10px] text-gray-400 uppercase">Jangkar Kaki LIMIT</div>
                        <div className="text-xs font-bold text-amber-300">
                          {prec ? prec.limitAnchorSource : 'ATR_FALLBACK'} · ${(prec?.recommendedLimitDistUsd ?? limitLegDist).toFixed(2)}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          Swing M5 Low Δ {prec ? `$${prec.swingLowOffsetM5.toFixed(2)}` : '—'} · M15 {prec ? `$${prec.swingLowOffsetM15.toFixed(2)}` : '—'}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded space-y-0.5">
                        <div className="text-[10px] text-gray-400 uppercase">Jangkar Kaki STOP</div>
                        <div className="text-xs font-bold text-sky-300">
                          {prec ? prec.stopAnchorSource : 'ATR_FALLBACK'} · ${(prec?.recommendedStopDistUsd ?? stopLegDist).toFixed(2)}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          Swing M5 High Δ {prec ? `$${prec.swingHighOffsetM5.toFixed(2)}` : '—'} · Liq {prec ? `$${prec.nearestLiquidityTargetUsd.toFixed(2)}` : '—'}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded space-y-0.5">
                        <div className="text-[10px] text-gray-400 uppercase">ATR(14) Multi-TF</div>
                        <div className="text-xs font-bold text-gray-100">
                          M1 ${prec ? prec.atrM1.toFixed(2) : '—'} · M5 ${prec ? prec.atrM5.toFixed(2) : '—'}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          M15 ${prec ? prec.atrM15.toFixed(2) : '—'} · WickBuf ${m1Params.wickBufferUsd.toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded space-y-0.5">
                        <div className="text-[10px] text-gray-400 uppercase">Auto-Reprice Siklus</div>
                        <div className="text-xs font-bold text-cyan-200">
                          {reanchorCount}/3 · Ambang ${m1Params.reanchorThresholdUsd.toFixed(2)}
                        </div>
                        <div className="text-[10px] text-gray-400 truncate" title={lastReanchor || 'Belum ada re-anchor pada siklus ini'}>
                          {lastReanchor ? lastReanchor : 'Sinkron terhadap Bid/Ask live'}
                        </div>
                      </div>
                    </div>

                    {prec?.summaryLabel && (
                      <div className="text-[11px] font-mono text-gray-400 leading-snug">
                        Struktur Aktif: {prec.summaryLabel}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* MARKET STRUCTURE MULTI-TF (HH/HL/LH/LL · BOS/CHoCH) & ZONA SBR/RBS/RBR/DBD (MEJA 1) */}
              {(() => {
                const ms = liveMarketStructure;
                const m1Params = learningBundle.teamDeskParams.meja1Oco;
                const tfList: Array<{ key: 'H1' | 'M15' | 'M5' | 'M1'; role: string }> = [
                  { key: 'H1', role: 'Peta Utama' },
                  { key: 'M15', role: 'Peta Utama' },
                  { key: 'M5', role: 'Eksekusi' },
                  { key: 'M1', role: 'Eksekusi' },
                ];
                const allZones = ms?.zones ?? [];
                const filteredZones = allZones.filter((z) =>
                  structureZoneTfFilter === 'ALL'
                    ? true
                    : structureZoneTfFilter === 'HTF'
                      ? z.timeframe === 'H1' || z.timeframe === 'M15'
                      : z.timeframe === 'M5' || z.timeframe === 'M1'
                );
                const confTone =
                  ms?.confluenceStatus === 'STRONG_CONFLUENCE'
                    ? 'text-emerald-300'
                    : ms?.confluenceStatus === 'COUNTER_ZONE_WARNING'
                      ? 'text-rose-300'
                      : ms?.confluenceStatus === 'PARTIAL_CONFLUENCE'
                        ? 'text-amber-300'
                        : 'text-slate-400';
                const confLabel =
                  ms?.confluenceStatus === 'STRONG_CONFLUENCE'
                    ? 'KONFLUENSI KUAT'
                    : ms?.confluenceStatus === 'COUNTER_ZONE_WARNING'
                      ? 'WASPADA ZONA LAWAN'
                      : ms?.confluenceStatus === 'PARTIAL_CONFLUENCE'
                        ? 'KONFLUENSI PARSIAL'
                        : 'NETRAL';
                const structBiasTone =
                  ms?.structureBias === 'BULLISH'
                    ? 'text-emerald-300'
                    : ms?.structureBias === 'BEARISH'
                      ? 'text-rose-300'
                      : 'text-slate-300';

                return (
                  <div className="p-3 bg-[#080d16] border border-slate-800 rounded space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-cyan-300 uppercase">
                          Market Structure Multi-TF (HH/HL/LH/LL · BOS/CHoCH) &amp; Zona SBR/RBS/RBR
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                        <span className="text-gray-400">Bias Struktur:</span>
                        <span className={`font-bold ${structBiasTone}`}>
                          {ms ? ms.structureBias : 'MENUNGGU'}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className={`font-bold ${confTone}`}>{confLabel}</span>
                        <span className="text-slate-600">·</span>
                        <span className="text-gray-300">
                          Anchor <strong className="text-cyan-200">{m1Params.structureAnchorPriority}</strong>
                        </span>
                      </div>
                    </div>

                    {ms?.opposingZoneBlocking && ms.opposingZoneLabel && (
                      <div className="px-2.5 py-1.5 bg-rose-950/50 border border-rose-700/70 rounded text-[11px] font-mono text-rose-200">
                        <strong>Peringatan Zona Lawan Dekat:</strong> {ms.opposingZoneLabel} — Boost lot Setup A+ ditahan otomatis{m1Params.requireStructureConfluence || m1Params.structureAnchorPriority === 'CONFLUENCE_ONLY' ? ' & filter OCO aktif menahan entry.' : '.'}
                      </div>
                    )}

                    {/* 4-TF HH/HL/LH/LL & BOS/CHoCH Matrix */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse font-mono tabular-nums text-[11px]">
                        <thead>
                          <tr className="border-b border-slate-800 text-[10px] text-gray-400 uppercase">
                            <th className="py-1.5 pr-2 font-bold">TF</th>
                            <th className="py-1.5 pr-2 font-bold">Peran</th>
                            <th className="py-1.5 pr-2 font-bold">Struktur</th>
                            <th className="py-1.5 pr-2 font-bold">Rangkaian HH/HL/LH/LL</th>
                            <th className="py-1.5 pr-2 font-bold">Protected HL/LH</th>
                            <th className="py-1.5 text-right font-bold">ADX / DIF</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {tfList.map(({ key, role }) => {
                            const snap = ms?.timeframes?.[key];
                            const trendTone =
                              snap?.trendStructure === 'BOS_BULL' || snap?.trendStructure === 'CHOCH_BULL'
                                ? 'text-emerald-300'
                                : snap?.trendStructure === 'BOS_BEAR' || snap?.trendStructure === 'CHOCH_BEAR'
                                  ? 'text-rose-300'
                                  : 'text-slate-400';
                            const seqTone =
                              snap?.swingSequence === 'HH_HL'
                                ? 'text-emerald-300'
                                : snap?.swingSequence === 'LH_LL'
                                  ? 'text-rose-300'
                                  : 'text-amber-200';
                            return (
                              <tr key={key} className="hover:bg-slate-900/40">
                                <td className="py-1.5 pr-2 font-bold text-white whitespace-nowrap">{key}</td>
                                <td className="py-1.5 pr-2 text-gray-400 whitespace-nowrap">{role}</td>
                                <td className={`py-1.5 pr-2 font-bold whitespace-nowrap ${trendTone}`}>
                                  {snap ? snap.trendStructure : 'RANGE'}
                                </td>
                                <td className="py-1.5 pr-2 text-gray-200">
                                  <span className={`font-bold ${seqTone}`}>
                                    {snap ? snap.swingSequence : 'MIXED'}
                                  </span>
                                  <span className="text-slate-600 mx-1.5">·</span>
                                  <span className="text-gray-300">
                                    {snap?.sequenceLabel || 'Menunggu pivot'}
                                  </span>
                                </td>
                                <td className="py-1.5 pr-2 text-amber-200 whitespace-nowrap">
                                  {snap?.protectedLevelPrice && snap.protectedLevelLabel
                                    ? `${snap.protectedLevelLabel} $${snap.protectedLevelPrice.toFixed(2)}`
                                    : '—'}
                                </td>
                                <td className="py-1.5 text-right text-gray-300 whitespace-nowrap">
                                  {snap ? `${snap.adx14.toFixed(1)} / ${snap.diDiff.toFixed(1)}` : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Interactive Active Zones Table (SBR / RBS / RBR / DBD / RBD / DBR) */}
                    <div className="pt-1 border-t border-slate-800/80 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-mono text-gray-300">
                          <strong className="text-amber-300 uppercase">Zona Aktif (SBR · RBS · RBR · DBD · RBD · DBR)</strong>
                          <span className="text-slate-600 mx-1.5">·</span>
                          <span className="tabular-nums text-gray-400">{filteredZones.length} zona</span>
                          {ms?.activeAnchorZoneLabel && (
                            <>
                              <span className="text-slate-600 mx-1.5">·</span>
                              <span className="text-cyan-300">Jangkar: {ms.activeAnchorZoneLabel}</span>
                            </>
                          )}
                        </div>
                        <div className="inline-flex items-center border border-slate-700 rounded overflow-hidden text-[10px] font-mono">
                          {(
                            [
                              { id: 'ALL', label: 'Semua TF' },
                              { id: 'HTF', label: 'H1 / M15' },
                              { id: 'LTF', label: 'M5 / M1' },
                            ] as const
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setStructureZoneTfFilter(tab.id)}
                              className={`px-2 py-1 cursor-pointer whitespace-nowrap ${
                                structureZoneTfFilter === tab.id
                                  ? 'bg-cyan-950/90 text-cyan-200 font-bold'
                                  : 'bg-black/60 text-gray-400 hover:text-gray-200'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {filteredZones.length > 0 ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse font-mono tabular-nums text-[11px]">
                            <thead>
                              <tr className="border-b border-slate-800 text-[10px] text-gray-400 uppercase">
                                <th className="py-1 pr-2 font-bold">Zona</th>
                                <th className="py-1 pr-2 font-bold">TF</th>
                                <th className="py-1 pr-2 font-bold">Rentang Harga</th>
                                <th className="py-1 pr-2 font-bold">Jarak</th>
                                <th className="py-1 pr-2 font-bold">Status</th>
                                <th className="py-1 pr-2 font-bold">ADX / DIF Break</th>
                                <th className="py-1 text-right font-bold">Skor</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                              {filteredZones.slice(0, 8).map((z) => (
                                <tr key={z.id} className="hover:bg-slate-900/40">
                                  <td className="py-1 pr-2 whitespace-nowrap">
                                    <span className={`font-bold ${z.side === 'DEMAND' ? 'text-emerald-300' : 'text-rose-300'}`}>
                                      {z.kind}
                                    </span>
                                    <span className="text-slate-600 mx-1">·</span>
                                    <span className="text-gray-400 text-[10px]">{z.side}</span>
                                  </td>
                                  <td className="py-1 pr-2 font-bold text-gray-200 whitespace-nowrap">{z.timeframe}</td>
                                  <td className="py-1 pr-2 text-gray-100 whitespace-nowrap">
                                    ${z.zoneLow.toFixed(2)} – ${z.zoneHigh.toFixed(2)}
                                  </td>
                                  <td className="py-1 pr-2 text-cyan-200 whitespace-nowrap">
                                    {z.distanceUsd === 0 ? 'DI ZONA' : `$${z.distanceUsd.toFixed(2)}`}
                                  </td>
                                  <td className={`py-1 pr-2 font-bold whitespace-nowrap ${z.status === 'FRESH' ? 'text-emerald-300' : 'text-amber-300'}`}>
                                    {z.status}
                                  </td>
                                  <td className="py-1 pr-2 text-gray-300 whitespace-nowrap">
                                    {z.adxAtBreak.toFixed(1)} / {z.diDiffAtBreak.toFixed(1)}
                                  </td>
                                  <td className="py-1 text-right font-bold text-gray-200 whitespace-nowrap">
                                    {z.strengthScore}/100
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="text-[11px] font-mono text-gray-500 py-1.5">
                          Belum ada zona SBR/RBS/RBR/DBD aktif yang belum tertembus pada filter timeframe ini. Klik &ldquo;Analisa Ulang Struktur&rdquo; untuk memuat OHLC terbaru.
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* DST GLOBAL SESSION CLOCK & ADAPTIVE LOT AUDIT STRIP (MEJA 1) */}
              <div className="p-2.5 bg-[#090d16] border border-slate-800 rounded space-y-1.5 font-mono tabular-nums text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-amber-300 uppercase">
                    Sesi Global Sadar Musim (DST/STD) &amp; Lot Adaptif OCO
                  </span>
                  <span className="text-gray-300">
                    Tokyo {liveClock.tokyoTimeLabel} · London {liveClock.londonTimeLabel} ({liveClock.londonDstActive ? 'DST' : 'STD'}) · NY {liveClock.newYorkTimeLabel} ({liveClock.newYorkDstActive ? 'DST' : 'STD'})
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-gray-300">
                  <span>
                    Sesi Aktif: <strong className="text-cyan-300">{liveClock.activeSession}</strong>
                    {liveOverlapLabel !== 'NON-OVERLAP' && (
                      <>
                        {' '}· <strong className="text-emerald-300">{liveOverlapLabel}</strong>
                      </>
                    )}{' '}
                    · Jadwal WITA: Asia {liveClock.sessionWindowsWita.Asia} · London {liveClock.sessionWindowsWita.London} · NY {liveClock.sessionWindowsWita.NewYork}
                  </span>
                  {liveLotAudit ? (
                    <span>
                      Grade <strong className={liveLotAudit.setupGrade === 'A+' ? 'text-emerald-300' : 'text-amber-200'}>{liveLotAudit.setupGrade}</strong> · Lot OCO <strong className="text-emerald-300">{liveLotAudit.finalLot.toFixed(2)}</strong> (Base {liveLotAudit.adaptiveBaseLot.toFixed(2)} × {liveLotAudit.aiLotMultiplier.toFixed(2)}x) · Risiko <strong className={liveLotAudit.riskCapApplied ? 'text-amber-300' : 'text-gray-200'}>{liveLotAudit.estimatedRiskPct.toFixed(1)}%</strong>
                      {typeof liveLotAudit.targetProgressPct === 'number' && (
                        <>
                          {' '}· Target 1M <strong className="text-cyan-300">{liveLotAudit.targetProgressPct.toFixed(2)}%</strong>
                        </>
                      )}
                    </span>
                  ) : (
                    <span>
                      Lot OCO Aktif: <strong className="text-emerald-300">{engine.lotSize.toFixed(2)} Lot</strong>
                    </span>
                  )}
                </div>
                {liveLotAudit?.aiAuditorVerdict && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/70 text-[11px]">
                    <span className={liveLotAudit.aPlusBoostApplied ? 'text-emerald-300 font-bold' : 'text-amber-200'}>
                      Verifikasi AI Auditor: {liveLotAudit.aiAuditorVerdict}
                    </span>
                    {liveLotAudit.compoundingStageLabel && (
                      <span className="text-gray-400">{liveLotAudit.compoundingStageLabel}</span>
                    )}
                  </div>
                )}

                {/* AI-DRIVEN DST SESSION BIAS FILTER & MOMENTUM STRUCTURE PRIORITY */}
                <div className="pt-2 mt-1 border-t border-slate-800/90 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-cyan-300 uppercase">
                      AI Session Bias Filter (DST) ·{' '}
                      {liveSessionBiasFilter?.regimeLabel ?? `Sesi ${liveClock.activeSession}`}
                    </span>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'AI_ADAPTIVE', label: 'AI Adaptif' },
                          { id: 'STRICT_STRUCTURE', label: 'Strict Struktur' },
                          { id: 'MANUAL_PASSTHROUGH', label: 'Manual' },
                        ] as Array<{ id: SessionBiasFilterMode; label: string }>
                      ).map((opt) => {
                        const isActive = activeSessionFilterMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdateSessionBiasFilterMode?.(opt.id)}
                            className={`px-2 py-0.5 text-[10px] font-bold border transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                : 'bg-black/40 border-slate-700 text-gray-400 hover:border-slate-500 hover:text-gray-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {liveSessionBiasFilter && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-gray-300">
                        <span>
                          Mandat:{' '}
                          <strong className="text-gray-200">{liveSessionBiasFilter.rawBiasMandate}</strong>
                          {' -> '}
                          <strong
                            className={
                              liveSessionBiasFilter.filteredBiasMandate === 'HOLD'
                                ? 'text-rose-300'
                                : liveSessionBiasFilter.filteredBiasMandate === 'BULLISH_ONLY'
                                  ? 'text-emerald-300'
                                  : liveSessionBiasFilter.filteredBiasMandate === 'BEARISH_ONLY'
                                    ? 'text-amber-300'
                                    : 'text-cyan-300'
                            }
                          >
                            {liveSessionBiasFilter.filteredBiasMandate}
                          </strong>{' '}
                          · Prioritas Leg:{' '}
                          <strong className="text-amber-300">{liveSessionBiasFilter.prioritizedLeg}</strong>{' '}
                          · MinSkor:{' '}
                          <strong className="text-cyan-200">
                            {liveSessionBiasFilter.effectiveMinScore} (
                            {liveSessionBiasFilter.minScoreDelta >= 0
                              ? `+${liveSessionBiasFilter.minScoreDelta}`
                              : liveSessionBiasFilter.minScoreDelta}
                            )
                          </strong>
                        </span>
                        <span>
                          Cocok Struktur Sesi:{' '}
                          <strong
                            className={
                              liveSessionBiasFilter.structureMatchScore >= 75
                                ? 'text-emerald-300'
                                : liveSessionBiasFilter.structureMatchScore >= 60
                                  ? 'text-cyan-300'
                                  : 'text-rose-300'
                            }
                          >
                            {liveSessionBiasFilter.structureMatchScore}/100
                          </strong>{' '}
                          ·{' '}
                          <strong
                            className={
                              liveSessionBiasFilter.filterAction === 'HOLD_OFF_STRUCTURE'
                                ? 'text-rose-300'
                                : liveSessionBiasFilter.filterAction === 'BOOST_PRIORITY'
                                  ? 'text-emerald-300'
                                  : 'text-amber-200'
                            }
                          >
                            {liveSessionBiasFilter.filterAction}
                          </strong>
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-400">
                        Struktur Prioritas Sesi:{' '}
                        <span className="text-gray-200">
                          {liveSessionBiasFilter.prioritizedStructures.join(' · ')}
                        </span>
                      </div>
                      <div className="text-[10px] text-cyan-200/90 leading-snug">
                        {liveSessionBiasFilter.overrideReason}
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="p-2.5 bg-[#08131d] border border-cyan-800/70 rounded space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-cyan-300 uppercase">
                    Arahan &amp; Parameter Aktif AI Auditor (Meja 7 &rarr; Meja 1)
                  </span>
                  <span className="font-mono tabular-nums text-gray-400">
                    LIMIT {learningBundle.teamDeskParams.meja1Oco.limitLegMult.toFixed(2)}x · STOP{' '}
                    {learningBundle.teamDeskParams.meja1Oco.stopLegMult.toFixed(2)}x · Wick $
                    {learningBundle.teamDeskParams.meja1Oco.wickBufferUsd.toFixed(2)} · ZoneBuf $
                    {learningBundle.teamDeskParams.meja1Oco.structureZoneBufferUsd.toFixed(2)} · Anchor{' '}
                    {learningBundle.teamDeskParams.meja1Oco.structureAnchorPriority} · Confluence{' '}
                    {learningBundle.teamDeskParams.meja1Oco.requireStructureConfluence ? 'WAJIB' : 'ADAPTIF'}
                  </span>
                </div>
                <div className="text-xs text-cyan-100 leading-snug">
                  &ldquo;{learningBundle.deskDirectives.meja1}&rdquo;
                </div>
              </div>
            </div>
          )}

          {selectedDesk === 2 && (
            <div className="space-y-3">
              <div className="p-3 bg-[#091c15] border border-emerald-800/60 rounded space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-emerald-300 font-bold text-sm">
                    KONDISI 1: POSISI BUY TERBUKA — NETTING, SMART BE SABAR AI &amp; DYNAMIC ADX TRAIL
                  </div>
                  <span className="px-2 py-0.5 bg-amber-950/80 border border-amber-500/70 text-amber-200 text-xs font-bold rounded">
                    SL- Adaptif M1: ${liveAdaptiveSl.slUsd.toFixed(2)} ({liveAdaptiveSl.tierLabel})
                  </span>
                </div>
                <ul className="list-disc pl-4 text-gray-300 space-y-1">
                  <li><strong>FULL OCO NETTING</strong>: Begitu posisi BUY terbuka (baik dari <strong>BUY LIMIT</strong> maupun <strong>BUY STOP</strong>), otomatis menghapus <strong>SELURUH</strong> pending order tersisa (termasuk pasangan searahnya) agar eksposur tetap tunggal.</li>
                  <li>
                    <strong>AUTO-SL &amp; CUT LOSS ADAPTIF ADX(M1)</strong>: Batas rugi menyesuaikan kekuatan tren M1 (<code>&lt;18:$3.00</code>, <code>18-22.9:$4.00</code>, <code>23-27.9:$5.00</code>, <code>28-34.9:$6.50</code>, <code>&ge;35:$7.50</code>; tren M1 kuat lebih longgar, lemah lebih ketat). Saat ini <strong className="text-amber-300">${liveAdaptiveSl.slUsd.toFixed(2)} USD</strong> (ADX M1 {(engine.adxM1 ?? 18.5).toFixed(1)}). Jika masih minus melewati batas delay cut-loss &amp; belum BE, SL dipasang di jarak adaptif; jika loss melebihi batas adaptif, posisi langsung di-cut loss.
                  </li>
                  <li><strong>SMART BE + GERBANG SABAR AI (WAKTU + ADX + DI_DIFF)</strong>: Tidak memindah SL ke BE secara terburu-buru saat tren masih kuat searah; menunggu durasi tahan minimum + ambang Smart BE adaptif ATR(M1) (atau windfall bypass / sinyal bahaya reversal).</li>
                  <li><strong>AUTO PARTIAL TP 50% &amp; DYNAMIC ADX STEP TRAIL</strong>: Menutup 50% lot saat target R tercapai atau BSL Sweep muncul, lalu mengawal runner dengan Step Trail dinamis (melebar saat ADX ekspansi, merapat saat exhaustion).</li>
                </ul>
                <div className="p-2.5 bg-[#08131d] border border-cyan-800/70 rounded space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-cyan-300 uppercase">
                      Arahan &amp; Parameter Aktif AI Auditor (Meja 7 &rarr; Meja 2 BUY)
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        learningBundle.teamDeskParams.meja2Buy.cautionMode === 'PAUSE_SIDE'
                          ? 'text-rose-300'
                          : learningBundle.teamDeskParams.meja2Buy.cautionMode === 'DEFENSIVE'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      MODE {learningBundle.teamDeskParams.meja2Buy.cautionMode}
                    </span>
                  </div>
                  <div className="text-xs text-cyan-100 leading-snug">
                    &ldquo;{learningBundle.deskDirectives.meja2}&rdquo;
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-gray-300">
                    Skala SL- <strong className="text-rose-300">{learningBundle.teamDeskParams.meja2Buy.slScaleMult.toFixed(2)}x</strong>{' '}
                    (Efektif ${Math.max(2.5, Math.min(9.0, liveAdaptiveSl.slUsd * learningBundle.teamDeskParams.meja2Buy.slScaleMult)).toFixed(2)}) ·{' '}
                    Delay Cut <strong>{learningBundle.teamDeskParams.meja2Buy.cutLossDelaySec}s</strong> ·{' '}
                    BE ATR <strong className="text-amber-300">{learningBundle.teamDeskParams.meja2Buy.beTriggerAtrMult.toFixed(2)}x</strong> ·{' '}
                    BE Buffer <strong>${learningBundle.teamDeskParams.meja2Buy.beLockBufferUsd.toFixed(2)}</strong> ·{' '}
                    Step Trail <strong className="text-emerald-300">${learningBundle.teamDeskParams.meja2Buy.stepTrailUsd.toFixed(2)}</strong> ·{' '}
                    Lock SL+ <strong className="text-emerald-300">{Math.round(learningBundle.teamDeskParams.meja2Buy.trailLockFactor * 100)}%</strong> ·{' '}
                    Partial TP 50% <strong className="text-cyan-300">{learningBundle.teamDeskParams.meja2Buy.partialTpEnabled ? `${learningBundle.teamDeskParams.meja2Buy.partialTpRMult.toFixed(2)}R` : 'OFF'}</strong> ·{' '}
                    ADX Trail <strong className="text-emerald-300">{learningBundle.teamDeskParams.meja2Buy.dynamicAdxTrailEnabled ? `${learningBundle.teamDeskParams.meja2Buy.expansionTrailMult.toFixed(2)}x/${learningBundle.teamDeskParams.meja2Buy.exhaustionTrailMult.toFixed(2)}x` : 'STATIS'}</strong> ·{' '}
                    Sabar BE <strong className="text-amber-300">{learningBundle.teamDeskParams.meja2Buy.minBeHoldSec}s</strong> (ADX &ge; {learningBundle.teamDeskParams.meja2Buy.beHoldMinAdx} · DIF &ge; {learningBundle.teamDeskParams.meja2Buy.beHoldMinDiDiff.toFixed(1)} · {learningBundle.teamDeskParams.meja2Buy.beTrailAuthorityMode})
                  </div>
                </div>
              </div>

              {/* ARAHAN MANAJEMEN RISIKO SL- · SL BE · SL+ (MEJA 7 -> MEJA 2 BUY · PROFIT VS LOSS) */}
              {(() => {
                const cfg = learningBundle.teamDeskParams.meja2Buy;
                const slDir =
                  learningBundle.slRiskDirectives?.meja2Buy ?? DEFAULT_SL_RISK_DIRECTIVES.meja2Buy;
                const f = teamTelemetry.slRiskForensics?.buy;
                const effSlUsd = Math.max(2.5, Math.min(9.0, liveAdaptiveSl.slUsd * cfg.slScaleMult));
                return (
                  <div className="bg-[#080d16] border border-slate-800 rounded overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <span className="font-bold text-cyan-300 uppercase">
                        Manajemen Risiko SL- · SL BE · SL+ BUY (Kalibrasi Profit vs Loss)
                      </span>
                      <span className="text-gray-400">
                        {f
                          ? `W:${f.slPlusWinCount} · BE:${f.slBeCount} · L:${f.slMinusLossCount} · P/L ${f.profitToLossRatio.toFixed(2)}x · ${f.diagnosis}`
                          : 'Koridor Aman Terukur · Berlaku ke Posisi Berjalan & Baru'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[11px]">
                      <div className="p-2.5 space-y-1">
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className="font-bold text-rose-300 uppercase">SL- (Proteksi Rugi)</span>
                          <span className="text-gray-300">
                            {cfg.slScaleMult.toFixed(2)}x · ${effSlUsd.toFixed(2)} · {cfg.cutLossDelaySec}s
                          </span>
                        </div>
                        <div className="text-gray-200 leading-snug">{slDir.slMinusDirective}</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          Loss: {f?.slMinusLossCount ?? teamTelemetry.meja2.lossCount}x · Avg {formatSignedRupiah(-(f?.avgLossPnlIdr ?? 0))} · SL- Cepat {f?.quickSlMinusCount ?? 0}x
                        </div>
                      </div>
                      <div className="p-2.5 space-y-1">
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className="font-bold text-amber-300 uppercase">SL BE (Kunci Impas)</span>
                          <span className="text-gray-300">
                            {cfg.beTriggerAtrMult.toFixed(2)}x ATR · +${cfg.beLockBufferUsd.toFixed(2)} · {cfg.minBeHoldSec}s
                          </span>
                        </div>
                        <div className="text-gray-200 leading-snug">{slDir.slBeDirective}</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          BE: {f?.slBeCount ?? teamTelemetry.meja2.beCount}x · Rasio BE Dini {f?.bePrematureRatePct ?? 0}% · {cfg.beTrailAuthorityMode}
                        </div>
                      </div>
                      <div className="p-2.5 space-y-1">
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className="font-bold text-emerald-300 uppercase">SL+ (Trailing Profit)</span>
                          <span className="text-gray-300">
                            Step ${cfg.stepTrailUsd.toFixed(2)} · Lock {Math.round(cfg.trailLockFactor * 100)}%
                          </span>
                        </div>
                        <div className="text-gray-200 leading-snug">{slDir.slPlusDirective}</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          Win: {f?.slPlusWinCount ?? teamTelemetry.meja2.winCount}x · Avg {formatSignedRupiah(f?.avgWinPnlIdr ?? 0)} · Capture {f?.avgRunnerCapturePct ?? teamTelemetry.meja2.avgRunnerCapturePct}%
                        </div>
                      </div>
                    </div>
                    <div className="px-3 py-1.5 border-t border-slate-800 bg-black/40 text-[10px] text-gray-400 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-gray-300">Dasar AI:</strong> {slDir.rationale}
                      </span>
                      {f && <span className="font-mono text-gray-400">{f.diagnosisSummary}</span>}
                    </div>
                  </div>
                );
              })()}

              {/* PROFIT MAXIMIZER STRIP (MEJA 2 BUY) */}
              {(() => {
                const pr = engine.profitRuntime;
                const isBuyRuntime = Boolean(activeBuy && pr);
                const regime = isBuyRuntime && pr ? pr.trailRegime : 'BALANCED';
                const regimeTone =
                  regime === 'EXPANSION_WIDE'
                    ? 'text-emerald-300'
                    : regime === 'EXHAUSTION_TIGHT'
                      ? 'text-amber-300'
                      : 'text-sky-300';
                const ptpStatus = isBuyRuntime && pr ? pr.partialTpStatus : 'IDLE';
                const activeBuyDist = activeBuy ? Math.max(0, engine.bid - activeBuy.openPrice) : 0;
                const beGate = isBuyRuntime && pr ? pr.beTrailGate : undefined;
                return (
                  <div className="p-3 bg-[#080d16] border border-slate-800 rounded space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <span className="font-bold text-emerald-300 uppercase">
                        Profit Maximizer BUY (Smart BE · Partial TP 50% · ADX Runner)
                      </span>
                      <span className={`font-bold ${regimeTone}`}>
                        REGIME {regime}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 font-mono tabular-nums text-[11px]">
                      <div className="p-2 bg-black/70 border border-slate-800 rounded">
                        <div className="text-[10px] text-gray-400 uppercase">Smart BE Adaptif</div>
                        <div className="text-xs font-bold text-emerald-300">
                          +${(isBuyRuntime && pr ? pr.smartBeThresholdUsd : Math.min(2.2, Math.max(0.45, (engine.precision?.atrM1 ?? 0.65) * learningBundle.teamDeskParams.meja2Buy.beTriggerAtrMult + 0.18))).toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded">
                        <div className="text-[10px] text-gray-400 uppercase">Partial TP 50%</div>
                        <div className="text-xs font-bold text-cyan-300">
                          {ptpStatus} · +${(isBuyRuntime && pr ? pr.partialTpTargetDistUsd : liveAdaptiveSl.slUsd * learningBundle.teamDeskParams.meja2Buy.partialTpRMult).toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded">
                        <div className="text-[10px] text-gray-400 uppercase">Step Trail Efektif</div>
                        <div className={`text-xs font-bold ${regimeTone}`}>
                          ${(isBuyRuntime && pr ? pr.effectiveTrailStepUsd : learningBundle.teamDeskParams.meja2Buy.stepTrailUsd).toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded">
                        <div className="text-[10px] text-gray-400 uppercase">Profit &amp; Runner Capture</div>
                        <div className="text-xs font-bold text-gray-100">
                          Live +${activeBuyDist.toFixed(2)} · Avg {teamTelemetry.meja2.avgRunnerCapturePct}%
                        </div>
                      </div>
                    </div>
                    <div className="px-2.5 py-1.5 bg-black/70 border border-slate-800 rounded font-mono tabular-nums text-[11px] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-gray-300">
                        <strong className="text-amber-300">Izin BE &amp; Trail SL+ AI:</strong>{' '}
                        {beGate
                          ? beGate.statusReason
                          : `Standby · Tahan min ${learningBundle.teamDeskParams.meja2Buy.minBeHoldSec}s bila ADX ≥ ${learningBundle.teamDeskParams.meja2Buy.beHoldMinAdx} & DIF ≥ ${learningBundle.teamDeskParams.meja2Buy.beHoldMinDiDiff.toFixed(1)} (${learningBundle.teamDeskParams.meja2Buy.beTrailAuthorityMode})`}
                      </span>
                      <span
                        className={`font-bold ${
                          !beGate
                            ? 'text-slate-400'
                            : beGate.windfallBypass
                              ? 'text-cyan-300'
                              : beGate.allowed
                                ? 'text-emerald-300'
                                : 'text-amber-300'
                        }`}
                      >
                        {!beGate
                          ? 'STANDBY'
                          : beGate.windfallBypass
                            ? 'WINDFALL BYPASS'
                            : beGate.allowed
                              ? `BE/TRAIL AKTIF (${beGate.holdElapsedSec}s)`
                              : `MENAHAN SABAR (${beGate.holdElapsedSec}/${beGate.requiredHoldSec}s)`}
                      </span>
                    </div>
                    {(livePullback || liveSweep) && (
                      <div className="px-2.5 py-1.5 bg-[#09121e] border border-cyan-900/70 rounded font-mono tabular-nums text-[11px] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-gray-300">
                          <strong className="text-cyan-300">Auto Partial TP 50% + Trail Ketat AI:</strong>{' '}
                          Fase <strong>{livePullback?.phase ?? 'TREND_CONTINUATION'}</strong> · Exhaustion{' '}
                          <strong>{livePullback?.exhaustionScore ?? 0}/100</strong> · Sweep{' '}
                          <strong>{liveSweep && liveSweep.sweepType !== 'NONE' ? liveSweep.sweepType : 'NONE'}</strong>
                        </span>
                        <span
                          className={`font-bold ${
                            livePullback?.takeProfitAction === 'PARTIAL_50_AND_TIGHTEN' ||
                            livePullback?.takeProfitAction === 'REVERSAL_ALERT' ||
                            liveSweep?.sweepType === 'BEARISH_BSL_SWEEP'
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {liveSweep?.sweepType === 'BEARISH_BSL_SWEEP'
                            ? 'TRIGGER PARTIAL 50% (BSL SWEEP)'
                            : livePullback?.takeProfitAction ?? 'HOLD_RUNNER'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="p-3 bg-black border border-gray-800 rounded space-y-1.5">
                {activeBuy ? (
                  <>
                    <div className="text-emerald-300 font-bold">
                      BUY AKTIF #{activeBuy.id} · Entry ${activeBuy.openPrice.toFixed(2)} · {activeBuy.volume.toFixed(2)} Lot
                    </div>
                    <div className="text-gray-300">
                      SL Saat Ini: <strong>${activeBuy.sl.toFixed(2)}</strong> · {engine.lastTrailStatus}
                    </div>
                  </>
                ) : (
                  <div className="text-gray-500">Belum ada posisi BUY terbuka. {engine.lastTrailStatus}</div>
                )}
              </div>
            </div>
          )}

          {selectedDesk === 3 && (
            <div className="space-y-3">
              <div className="p-3 bg-[#170c26] border border-purple-800/60 rounded space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-purple-300 font-bold text-sm">
                    KONDISI 2: POSISI SELL TERBUKA — NETTING, SMART BE SABAR AI &amp; DYNAMIC ADX TRAIL
                  </div>
                  <span className="px-2 py-0.5 bg-amber-950/80 border border-amber-500/70 text-amber-200 text-xs font-bold rounded">
                    SL- Adaptif M1: ${liveAdaptiveSl.slUsd.toFixed(2)} ({liveAdaptiveSl.tierLabel})
                  </span>
                </div>
                <ul className="list-disc pl-4 text-gray-300 space-y-1">
                  <li><strong>FULL OCO NETTING</strong>: Begitu posisi SELL terbuka (baik dari <strong>SELL LIMIT</strong> maupun <strong>SELL STOP</strong>), otomatis menghapus <strong>SELURUH</strong> pending order tersisa (termasuk pasangan searahnya) agar eksposur tetap tunggal.</li>
                  <li>
                    <strong>AUTO-SL &amp; CUT LOSS ADAPTIF ADX(M1)</strong>: Batas rugi menyesuaikan kekuatan tren M1 (<code>&lt;18:$3.00</code>, <code>18-22.9:$4.00</code>, <code>23-27.9:$5.00</code>, <code>28-34.9:$6.50</code>, <code>&ge;35:$7.50</code>; tren M1 kuat lebih longgar, lemah lebih ketat). Saat ini <strong className="text-amber-300">${liveAdaptiveSl.slUsd.toFixed(2)} USD</strong> (ADX M1 {(engine.adxM1 ?? 18.5).toFixed(1)}). Jika masih minus melewati batas delay cut-loss &amp; belum BE, SL dipasang di jarak adaptif; jika loss melebihi batas adaptif, posisi langsung di-cut loss.
                  </li>
                  <li><strong>SMART BE + GERBANG SABAR AI (WAKTU + ADX + DI_DIFF)</strong>: Tidak memindah SL ke BE secara terburu-buru saat tren turun masih kuat searah; menunggu durasi tahan minimum + ambang Smart BE adaptif ATR(M1) (atau windfall bypass / sinyal bahaya reversal).</li>
                  <li><strong>AUTO PARTIAL TP 50% &amp; DYNAMIC ADX STEP TRAIL</strong>: Menutup 50% lot saat target R tercapai atau SSL Sweep muncul, lalu mengawal runner dengan Step Trail dinamis (melebar saat ADX ekspansi, merapat saat exhaustion).</li>
                </ul>
                <div className="p-2.5 bg-[#08131d] border border-cyan-800/70 rounded space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-cyan-300 uppercase">
                      Arahan &amp; Parameter Aktif AI Auditor (Meja 7 &rarr; Meja 3 SELL)
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        learningBundle.teamDeskParams.meja3Sell.cautionMode === 'PAUSE_SIDE'
                          ? 'text-rose-300'
                          : learningBundle.teamDeskParams.meja3Sell.cautionMode === 'DEFENSIVE'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      MODE {learningBundle.teamDeskParams.meja3Sell.cautionMode}
                    </span>
                  </div>
                  <div className="text-xs text-cyan-100 leading-snug">
                    &ldquo;{learningBundle.deskDirectives.meja3}&rdquo;
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-gray-300">
                    Skala SL- <strong className="text-rose-300">{learningBundle.teamDeskParams.meja3Sell.slScaleMult.toFixed(2)}x</strong>{' '}
                    (Efektif ${Math.max(2.5, Math.min(9.0, liveAdaptiveSl.slUsd * learningBundle.teamDeskParams.meja3Sell.slScaleMult)).toFixed(2)}) ·{' '}
                    Delay Cut <strong>{learningBundle.teamDeskParams.meja3Sell.cutLossDelaySec}s</strong> ·{' '}
                    BE ATR <strong className="text-amber-300">{learningBundle.teamDeskParams.meja3Sell.beTriggerAtrMult.toFixed(2)}x</strong> ·{' '}
                    BE Buffer <strong>${learningBundle.teamDeskParams.meja3Sell.beLockBufferUsd.toFixed(2)}</strong> ·{' '}
                    Step Trail <strong className="text-purple-300">${learningBundle.teamDeskParams.meja3Sell.stepTrailUsd.toFixed(2)}</strong> ·{' '}
                    Lock SL+ <strong className="text-emerald-300">{Math.round(learningBundle.teamDeskParams.meja3Sell.trailLockFactor * 100)}%</strong> ·{' '}
                    Partial TP 50% <strong className="text-cyan-300">{learningBundle.teamDeskParams.meja3Sell.partialTpEnabled ? `${learningBundle.teamDeskParams.meja3Sell.partialTpRMult.toFixed(2)}R` : 'OFF'}</strong> ·{' '}
                    ADX Trail <strong className="text-purple-300">{learningBundle.teamDeskParams.meja3Sell.dynamicAdxTrailEnabled ? `${learningBundle.teamDeskParams.meja3Sell.expansionTrailMult.toFixed(2)}x/${learningBundle.teamDeskParams.meja3Sell.exhaustionTrailMult.toFixed(2)}x` : 'STATIS'}</strong> ·{' '}
                    Sabar BE <strong className="text-amber-300">{learningBundle.teamDeskParams.meja3Sell.minBeHoldSec}s</strong> (ADX &ge; {learningBundle.teamDeskParams.meja3Sell.beHoldMinAdx} · DIF &ge; {learningBundle.teamDeskParams.meja3Sell.beHoldMinDiDiff.toFixed(1)} · {learningBundle.teamDeskParams.meja3Sell.beTrailAuthorityMode})
                  </div>
                </div>
              </div>

              {/* ARAHAN MANAJEMEN RISIKO SL- · SL BE · SL+ (MEJA 7 -> MEJA 3 SELL · PROFIT VS LOSS) */}
              {(() => {
                const cfg = learningBundle.teamDeskParams.meja3Sell;
                const slDir =
                  learningBundle.slRiskDirectives?.meja3Sell ?? DEFAULT_SL_RISK_DIRECTIVES.meja3Sell;
                const f = teamTelemetry.slRiskForensics?.sell;
                const effSlUsd = Math.max(2.5, Math.min(9.0, liveAdaptiveSl.slUsd * cfg.slScaleMult));
                return (
                  <div className="bg-[#080d16] border border-slate-800 rounded overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <span className="font-bold text-cyan-300 uppercase">
                        Manajemen Risiko SL- · SL BE · SL+ SELL (Kalibrasi Profit vs Loss)
                      </span>
                      <span className="text-gray-400">
                        {f
                          ? `W:${f.slPlusWinCount} · BE:${f.slBeCount} · L:${f.slMinusLossCount} · P/L ${f.profitToLossRatio.toFixed(2)}x · ${f.diagnosis}`
                          : 'Koridor Aman Terukur · Berlaku ke Posisi Berjalan & Baru'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[11px]">
                      <div className="p-2.5 space-y-1">
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className="font-bold text-rose-300 uppercase">SL- (Proteksi Rugi)</span>
                          <span className="text-gray-300">
                            {cfg.slScaleMult.toFixed(2)}x · ${effSlUsd.toFixed(2)} · {cfg.cutLossDelaySec}s
                          </span>
                        </div>
                        <div className="text-gray-200 leading-snug">{slDir.slMinusDirective}</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          Loss: {f?.slMinusLossCount ?? teamTelemetry.meja3.lossCount}x · Avg {formatSignedRupiah(-(f?.avgLossPnlIdr ?? 0))} · SL- Cepat {f?.quickSlMinusCount ?? 0}x
                        </div>
                      </div>
                      <div className="p-2.5 space-y-1">
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className="font-bold text-amber-300 uppercase">SL BE (Kunci Impas)</span>
                          <span className="text-gray-300">
                            {cfg.beTriggerAtrMult.toFixed(2)}x ATR · +${cfg.beLockBufferUsd.toFixed(2)} · {cfg.minBeHoldSec}s
                          </span>
                        </div>
                        <div className="text-gray-200 leading-snug">{slDir.slBeDirective}</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          BE: {f?.slBeCount ?? teamTelemetry.meja3.beCount}x · Rasio BE Dini {f?.bePrematureRatePct ?? 0}% · {cfg.beTrailAuthorityMode}
                        </div>
                      </div>
                      <div className="p-2.5 space-y-1">
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className="font-bold text-emerald-300 uppercase">SL+ (Trailing Profit)</span>
                          <span className="text-gray-300">
                            Step ${cfg.stepTrailUsd.toFixed(2)} · Lock {Math.round(cfg.trailLockFactor * 100)}%
                          </span>
                        </div>
                        <div className="text-gray-200 leading-snug">{slDir.slPlusDirective}</div>
                        <div className="text-[10px] font-mono tabular-nums text-gray-400">
                          Win: {f?.slPlusWinCount ?? teamTelemetry.meja3.winCount}x · Avg {formatSignedRupiah(f?.avgWinPnlIdr ?? 0)} · Capture {f?.avgRunnerCapturePct ?? teamTelemetry.meja3.avgRunnerCapturePct}%
                        </div>
                      </div>
                    </div>
                    <div className="px-3 py-1.5 border-t border-slate-800 bg-black/40 text-[10px] text-gray-400 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-gray-300">Dasar AI:</strong> {slDir.rationale}
                      </span>
                      {f && <span className="font-mono text-gray-400">{f.diagnosisSummary}</span>}
                    </div>
                  </div>
                );
              })()}

              {/* PROFIT MAXIMIZER STRIP (MEJA 3 SELL) */}
              {(() => {
                const pr = engine.profitRuntime;
                const isSellRuntime = Boolean(activeSell && pr);
                const regime = isSellRuntime && pr ? pr.trailRegime : 'BALANCED';
                const regimeTone =
                  regime === 'EXPANSION_WIDE'
                    ? 'text-emerald-300'
                    : regime === 'EXHAUSTION_TIGHT'
                      ? 'text-amber-300'
                      : 'text-sky-300';
                const ptpStatus = isSellRuntime && pr ? pr.partialTpStatus : 'IDLE';
                const activeSellDist = activeSell ? Math.max(0, activeSell.openPrice - engine.ask) : 0;
                const beGate = isSellRuntime && pr ? pr.beTrailGate : undefined;
                return (
                  <div className="p-3 bg-[#080d16] border border-slate-800 rounded space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <span className="font-bold text-purple-300 uppercase">
                        Profit Maximizer SELL (Smart BE · Partial TP 50% · ADX Runner)
                      </span>
                      <span className={`font-bold ${regimeTone}`}>
                        REGIME {regime}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 font-mono tabular-nums text-[11px]">
                      <div className="p-2 bg-black/70 border border-slate-800 rounded">
                        <div className="text-[10px] text-gray-400 uppercase">Smart BE Adaptif</div>
                        <div className="text-xs font-bold text-purple-300">
                          +${(isSellRuntime && pr ? pr.smartBeThresholdUsd : Math.min(2.2, Math.max(0.45, (engine.precision?.atrM1 ?? 0.65) * learningBundle.teamDeskParams.meja3Sell.beTriggerAtrMult + 0.18))).toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded">
                        <div className="text-[10px] text-gray-400 uppercase">Partial TP 50%</div>
                        <div className="text-xs font-bold text-cyan-300">
                          {ptpStatus} · +${(isSellRuntime && pr ? pr.partialTpTargetDistUsd : liveAdaptiveSl.slUsd * learningBundle.teamDeskParams.meja3Sell.partialTpRMult).toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded">
                        <div className="text-[10px] text-gray-400 uppercase">Step Trail Efektif</div>
                        <div className={`text-xs font-bold ${regimeTone}`}>
                          ${(isSellRuntime && pr ? pr.effectiveTrailStepUsd : learningBundle.teamDeskParams.meja3Sell.stepTrailUsd).toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2 bg-black/70 border border-slate-800 rounded">
                        <div className="text-[10px] text-gray-400 uppercase">Profit &amp; Runner Capture</div>
                        <div className="text-xs font-bold text-gray-100">
                          Live +${activeSellDist.toFixed(2)} · Avg {teamTelemetry.meja3.avgRunnerCapturePct}%
                        </div>
                      </div>
                    </div>
                    <div className="px-2.5 py-1.5 bg-black/70 border border-slate-800 rounded font-mono tabular-nums text-[11px] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-gray-300">
                        <strong className="text-amber-300">Izin BE &amp; Trail SL+ AI:</strong>{' '}
                        {beGate
                          ? beGate.statusReason
                          : `Standby · Tahan min ${learningBundle.teamDeskParams.meja3Sell.minBeHoldSec}s bila ADX ≥ ${learningBundle.teamDeskParams.meja3Sell.beHoldMinAdx} & DIF ≥ ${learningBundle.teamDeskParams.meja3Sell.beHoldMinDiDiff.toFixed(1)} (${learningBundle.teamDeskParams.meja3Sell.beTrailAuthorityMode})`}
                      </span>
                      <span
                        className={`font-bold ${
                          !beGate
                            ? 'text-slate-400'
                            : beGate.windfallBypass
                              ? 'text-cyan-300'
                              : beGate.allowed
                                ? 'text-emerald-300'
                                : 'text-amber-300'
                        }`}
                      >
                        {!beGate
                          ? 'STANDBY'
                          : beGate.windfallBypass
                            ? 'WINDFALL BYPASS'
                            : beGate.allowed
                              ? `BE/TRAIL AKTIF (${beGate.holdElapsedSec}s)`
                              : `MENAHAN SABAR (${beGate.holdElapsedSec}/${beGate.requiredHoldSec}s)`}
                      </span>
                    </div>
                    {(livePullback || liveSweep) && (
                      <div className="px-2.5 py-1.5 bg-[#09121e] border border-cyan-900/70 rounded font-mono tabular-nums text-[11px] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-gray-300">
                          <strong className="text-cyan-300">Auto Partial TP 50% + Trail Ketat AI:</strong>{' '}
                          Fase <strong>{livePullback?.phase ?? 'TREND_CONTINUATION'}</strong> · Exhaustion{' '}
                          <strong>{livePullback?.exhaustionScore ?? 0}/100</strong> · Sweep{' '}
                          <strong>{liveSweep && liveSweep.sweepType !== 'NONE' ? liveSweep.sweepType : 'NONE'}</strong>
                        </span>
                        <span
                          className={`font-bold ${
                            livePullback?.takeProfitAction === 'PARTIAL_50_AND_TIGHTEN' ||
                            livePullback?.takeProfitAction === 'REVERSAL_ALERT' ||
                            liveSweep?.sweepType === 'BULLISH_SSL_SWEEP'
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {liveSweep?.sweepType === 'BULLISH_SSL_SWEEP'
                            ? 'TRIGGER PARTIAL 50% (SSL SWEEP)'
                            : livePullback?.takeProfitAction ?? 'HOLD_RUNNER'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="p-3 bg-black border border-gray-800 rounded space-y-1.5">
                {activeSell ? (
                  <>
                    <div className="text-purple-300 font-bold">
                      SELL AKTIF #{activeSell.id} · Entry ${activeSell.openPrice.toFixed(2)} · {activeSell.volume.toFixed(2)} Lot
                    </div>
                    <div className="text-gray-300">
                      SL Saat Ini: <strong>${activeSell.sl.toFixed(2)}</strong> · {engine.lastTrailStatus}
                    </div>
                  </>
                ) : (
                  <div className="text-gray-500">Belum ada posisi SELL terbuka. {engine.lastTrailStatus}</div>
                )}
              </div>
            </div>
          )}

          {selectedDesk === 4 && (
            <div className="space-y-3">
              <div className="p-3 bg-[#221608] border border-amber-800/60 rounded space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-amber-300 font-bold text-sm">
                    DUAL-ROLE MEJA 4: FLIP + SCOUT REVERSAL/PULLBACK PROAKTIF (SL M1: ${liveAdaptiveSl.slUsd.toFixed(2)})
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono tabular-nums text-cyan-300 font-bold">
                      Down-Top: {liveDownTopFlip?.flipAllowedDirection ?? 'NONE'} ({liveDownTopFlip?.downTopScore ?? 0}/100) · Sesi {resolvedSession}
                    </span>
                    {onForceReevalFlip && (
                      <button
                        type="button"
                        onClick={onForceReevalFlip}
                        disabled={isReevaluatingFlip}
                        title="Bypass cache OHLC, evaluasi ulang Structure Bias & CHoCH murni, lalu cetak pohon diagnostik lengkap ke Terminal Log (read-only)"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-cyan-500/80 bg-cyan-950/70 hover:bg-cyan-900/80 text-cyan-100 font-mono text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isReevaluatingFlip ? 'animate-spin' : ''}`} />
                        <span>{isReevaluatingFlip ? 'Re-evaluating...' : 'Force Re-Evaluate CHoCH'}</span>
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-gray-300 leading-relaxed">
                  Meja 4 menjalankan <strong className="text-amber-300">Analisa Murni Down-Top M1–M15 + CHoCH/MSS &amp; Liquidity Sweep</strong> lalu{' '}
                  <strong className="text-cyan-300">langsung melapor ke Meja 7 (AI Indikator) untuk validasi resmi</strong>. Begitu skor Down-Top M1–M15 lolos ambang batas dan struktur terkonfirmasi (baik{' '}
                  <strong className="text-emerald-300">BULLISH</strong> maupun <strong className="text-rose-300">BEARISH</strong>, tanpa dikunci harus melawan tren), Meja 7 menerbitkan{' '}
                  <strong className="text-emerald-300">Otorisasi Resmi ke Meja 1 OCO</strong> (<code className="text-emerald-300">BUY LIMIT + BUY STOP</code> atau{' '}
                  <code className="text-rose-300">SELL LIMIT + SELL STOP</code>) yang mengesampingkan ADX Top-Down <code className="text-amber-300">HOLD</code> maupun berlawanan, termasuk{' '}
                  <strong className="text-amber-300">Active FLIP Switch</strong> bila ada posisi lawan aktif di Meja 2/3.
                </p>

                {/* Status Estafet Down-Top FLIP (Meja 4 -> Meja 7 AI Indikator -> Meja 1 OCO) */}
                {(() => {
                  const scout = liveDownTopFlip?.proactiveScout;
                  const lastRelay = engine.lastScoutRelayEvent ?? engine.scoutRelayEvent ?? null;
                  const verdict = scout?.auditorVerdict ?? 'STANDBY';
                  const topDownRef = scout?.topDownBiasBeforeOverride ?? effectiveBias;
                  const activeDownTopBias =
                    liveDownTopFlip?.downTopBias && liveDownTopFlip.downTopBias !== 'CHOPPY'
                      ? liveDownTopFlip.downTopBias
                      : liveDownTopFlip?.counterTargetBias && liveDownTopFlip.counterTargetBias !== 'CHOPPY'
                      ? liveDownTopFlip.counterTargetBias
                      : 'AUTO';
                  const targetBracketLabel =
                    activeDownTopBias === 'BULLISH'
                      ? 'BUY LIMIT + BUY STOP'
                      : activeDownTopBias === 'BEARISH'
                      ? 'SELL LIMIT + SELL STOP'
                      : 'MENUNGGU ARAH M1→M15';
                  const verdictBadgeClass =
                    verdict === 'APPROVED_OVERRIDE_OCO'
                      ? 'bg-amber-950/90 text-amber-200 border-amber-400'
                      : verdict === 'APPROVED_COMMAND_OCO'
                      ? 'bg-emerald-950/90 text-emerald-200 border-emerald-400'
                      : verdict === 'REJECTED_DANGEROUS_FLIP'
                      ? 'bg-rose-950 text-rose-200 border-rose-500'
                      : verdict === 'REJECTED_PAUSE_SIDE'
                      ? 'bg-rose-950/90 text-rose-200 border-rose-500/80'
                      : 'bg-slate-900 text-slate-300 border-slate-700';
                  const vetoAudit = scout?.vetoAssessment ?? null;
                  const isVetoBlocked = verdict === 'REJECTED_DANGEROUS_FLIP' || Boolean(vetoAudit?.isVetoed);

                  return (
                    <div
                      className={`p-2.5 bg-[#09121d] border rounded space-y-2 font-mono text-[11px] tabular-nums ${
                        isVetoBlocked ? 'border-rose-500/80' : 'border-emerald-700/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`font-extrabold uppercase tracking-wide ${
                            isVetoBlocked ? 'text-rose-300' : 'text-emerald-300'
                          }`}
                        >
                          ESTAFET DOWN-TOP FLIP (M4 FLIP ⟶ M7 AI INDIKATOR ⟶ M1 OCO)
                        </span>
                        <span className={`px-2 py-0.5 rounded-[2px] border text-[10px] font-extrabold ${verdictBadgeClass}`}>
                          {verdict}
                        </span>
                      </div>

                      {vetoAudit && (
                        <div
                          className={`px-2.5 py-2 rounded border space-y-1.5 text-[10.5px] ${
                            isVetoBlocked
                              ? 'bg-rose-950/55 border-rose-500/80 text-rose-100'
                              : 'bg-[#07111c] border-slate-700/80 text-slate-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className={`font-extrabold uppercase ${isVetoBlocked ? 'text-rose-300' : 'text-emerald-300'}`}>
                              {isVetoBlocked
                                ? 'VETO AI INDIKATOR AKTIF · ESTAFET KE MEJA 1 OCO DIBLOKIR'
                                : 'AUDIT KEAMANAN AI INDIKATOR (MEJA 7): AMAN / SIAGA'}
                            </span>
                            <span className="font-bold text-slate-200">
                              Skor Bahaya{' '}
                              <strong className={isVetoBlocked ? 'text-rose-300' : 'text-emerald-300'}>
                                {vetoAudit.dangerScore}/{vetoAudit.vetoThreshold}
                              </strong>
                              {vetoAudit.hardVetoTriggered ? ` · HARD VETO (${vetoAudit.hardVetoCode})` : ''}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-300">
                            Pilar 1 ATR/Volatility:{' '}
                            <strong className={vetoAudit.pillars.atrVolatilityRisk >= 64 ? 'text-rose-300' : 'text-slate-100'}>
                              {vetoAudit.pillars.atrVolatilityRisk}/100
                            </strong>{' '}
                            · Pilar 2 Lawan ADX/DMS:{' '}
                            <strong className={vetoAudit.pillars.counterAdxDmsRisk >= 64 ? 'text-rose-300' : 'text-slate-100'}>
                              {vetoAudit.pillars.counterAdxDmsRisk}/100
                            </strong>{' '}
                            · Pilar 3 Filter Sesi:{' '}
                            <strong className={vetoAudit.pillars.sessionRisk >= 64 ? 'text-amber-300' : 'text-slate-100'}>
                              {vetoAudit.pillars.sessionRisk}/100
                            </strong>
                          </div>
                          {vetoAudit.reasons.length > 0 && (
                            <div className="text-[10px] text-rose-200 leading-snug">
                              Alasan VETO: {vetoAudit.reasons.join(' · ')}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="px-2.5 py-1.5 bg-[#06131c] border border-cyan-700/70 rounded text-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                        <span>
                          <strong className="text-cyan-300">ARAH DOWN-TOP M1–M15:</strong>{' '}
                          <strong className={activeDownTopBias === 'BULLISH' ? 'text-emerald-300' : activeDownTopBias === 'BEARISH' ? 'text-rose-300' : 'text-amber-300'}>
                            {activeDownTopBias}
                          </strong>{' '}
                          ⟶ Lapor Meja 7 AI Indikator ⟶ Otorisasi OCO{' '}
                          <strong className={activeDownTopBias === 'BULLISH' ? 'text-emerald-300' : activeDownTopBias === 'BEARISH' ? 'text-rose-300' : 'text-slate-300'}>
                            {targetBracketLabel}
                          </strong>
                        </span>
                        <span className="text-amber-300 font-bold uppercase">M1→H4 + CHoCH/MSS atau LS</span>
                      </div>

                      {!isVetoBlocked && scout?.overridesTopDown6Tf && scout.targetDirection !== 'NONE' && (
                        <div className="px-2.5 py-1.5 bg-amber-950/70 border border-amber-400/80 rounded text-amber-100 font-bold flex flex-wrap items-center justify-between gap-2">
                          <span>
                            OTORISASI OVERRIDE AI INDIKATOR: ADX Top-Down{' '}
                            <strong className="text-amber-300">{topDownRef}</strong> ⟶ FLIP{' '}
                            <strong className={scout.targetDirection === 'BUY' ? 'text-emerald-300' : 'text-rose-300'}>
                              {scout.targetBias}
                            </strong>{' '}
                            ⟶ OCO{' '}
                            <strong className={scout.targetDirection === 'BUY' ? 'text-emerald-300' : 'text-rose-300'}>
                              {scout.targetDirection} LIMIT + {scout.targetDirection} STOP
                            </strong>
                          </span>
                          <span className="text-[10px] text-amber-300 uppercase">TERKUNCI AI INDIKATOR</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="p-2 bg-[#060c14] border border-slate-800 rounded">
                          <div className="text-[10px] text-slate-400 uppercase">Mode Proaktif M4</div>
                          <div className="mt-0.5 font-extrabold text-white">
                            {scout?.proactiveMode ?? 'STANDBY'}{' '}
                            {scout && scout.targetDirection !== 'NONE' && (
                              <span className={scout.targetDirection === 'BUY' ? 'text-emerald-300' : 'text-rose-300'}>
                                ({scout.targetDirection})
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="p-2 bg-[#060c14] border border-slate-800 rounded">
                          <div className="text-[10px] text-slate-400 uppercase">Perbandingan Arah</div>
                          <div className="mt-0.5 font-bold text-slate-200">
                            6-TF: <span className="text-cyan-300">{topDownRef}</span> · M4:{' '}
                            <span
                              className={
                                scout?.targetBias === 'BULLISH'
                                  ? 'text-emerald-300'
                                  : scout?.targetBias === 'BEARISH'
                                  ? 'text-rose-300'
                                  : 'text-slate-400'
                              }
                            >
                              {scout?.targetBias ?? 'HOLD'}
                            </span>
                          </div>
                        </div>
                        <div className="p-2 bg-[#060c14] border border-slate-800 rounded">
                          <div className="text-[10px] text-slate-400 uppercase">Eksekusi Posisi</div>
                          <div className="mt-0.5 font-bold text-slate-200">
                            {engine.openPositions.length > 0 ? (
                              <span className="text-amber-300">ACTIVE FLIP SWITCH SIAGA ({engine.openPositions.length} POSISI)</span>
                            ) : (
                              <span className="text-emerald-300">FLAT · SIAP OTORISASI OCO</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-slate-300 leading-snug">
                        <span className="text-cyan-300 font-bold">Keputusan AI Indikator:</span>{' '}
                        {scout?.auditorReason || 'Menunggu sinyal Down-Top ADX (M1→H4) + CHoCH/MSS atau Liquidity Sweep.'}
                      </div>

                      {lastRelay && (
                        <div className="pt-1.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                          <span>
                            Estafet Terakhir:{' '}
                            <strong className={lastRelay.direction === 'BUY' ? 'text-emerald-300' : 'text-rose-300'}>
                              {lastRelay.mode} {lastRelay.direction} LIMIT + STOP
                            </strong>
                            {lastRelay.overridesTopDown6Tf && (
                              <span className="text-amber-300 font-bold">
                                {' '}
                                [OVERRIDE 6-TF {lastRelay.topDownBiasBeforeOverride}]
                              </span>
                            )}{' '}
                            · {lastRelay.triggerSummary}
                            {lastRelay.replacedPendingCount > 0 && (
                              <span className="text-cyan-300"> · Ganti {lastRelay.replacedPendingCount} pending lama</span>
                            )}
                          </span>
                          <span className="text-slate-400">
                            {new Date(lastRelay.timestamp).toLocaleTimeString('id-ID')}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Dedicated Down-Top ADX Matrix (M1 -> M5 -> M15 -> M30 -> H1 -> H4) for Meja 4 FLIP */}
                <div className="bg-[#080d16] border border-emerald-800/60 rounded overflow-hidden">
                  <div className="px-3 py-2 bg-[#0d191c] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <span className="font-bold text-emerald-300 uppercase">
                      Matriks Down-Top ADX (M1 → M5 → M15 → M30 → H1 → H4) · Khusus Meja 4 FLIP
                    </span>
                    <span>
                      Konteks 6-TF:{' '}
                      <strong
                        className={
                          liveDownTopFlip?.macroReferenceBias === 'BULLISH'
                            ? 'text-emerald-300'
                            : liveDownTopFlip?.macroReferenceBias === 'BEARISH'
                            ? 'text-rose-300'
                            : 'text-amber-300'
                        }
                      >
                        {liveDownTopFlip?.macroReferenceBias ?? effectiveBias}
                      </strong>{' '}
                      &rarr; Arah Down-Top:{' '}
                      <strong
                        className={
                          liveDownTopFlip?.downTopBias === 'BULLISH'
                            ? 'text-emerald-300'
                            : liveDownTopFlip?.downTopBias === 'BEARISH'
                            ? 'text-rose-300'
                            : 'text-amber-300'
                        }
                      >
                        {liveDownTopFlip?.downTopBias ?? 'CHOPPY'}
                      </strong>{' '}
                      · Skor:{' '}
                      <strong
                        className={
                          (liveDownTopFlip?.downTopScore ?? 0) >= (liveDownTopFlip?.minRequiredScore ?? 56)
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }
                      >
                        {liveDownTopFlip?.downTopScore ?? 0}/{liveDownTopFlip?.minRequiredScore ?? 56}
                      </strong>{' '}
                      · Trigger:{' '}
                      <strong className="text-cyan-300">{liveDownTopFlip?.structureTrigger ?? 'NONE'}</strong>{' '}
                      · Status:{' '}
                      <strong className={liveDownTopFlip?.flipReady ? 'text-emerald-300' : 'text-rose-300'}>
                        {liveMeeting?.active
                          ? 'JEDA RAPAT 30s'
                          : liveDownTopFlip?.flipReady
                          ? `SIAP ${liveDownTopFlip.flipQualificationPath === 'DEEP_PULLBACK' ? 'PULLBACK' : 'FLIP'} ${liveDownTopFlip.flipAllowedDirection}`
                          : 'MENUNGGU KONFIRMASI'}
                      </strong>
                    </span>
                  </div>
                  {liveDownTopFlip && liveDownTopFlip.steps.length > 0 ? (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse font-mono text-[11px] tabular-nums">
                          <thead>
                            <tr className="border-b border-slate-800 text-[10px] text-gray-400 uppercase bg-[#0a101b]">
                              <th className="py-1.5 px-2.5">Urutan TF</th>
                              <th className="py-1.5 px-2 text-right">Bobot</th>
                              <th className="py-1.5 px-2 text-right">ADX (Slope)</th>
                              <th className="py-1.5 px-2 text-center">DMS (+DI / -DI)</th>
                              <th className="py-1.5 px-2.5 text-right">Kontribusi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {(() => {
                              const downTopTargetBias: 'BULLISH' | 'BEARISH' | 'CHOPPY' =
                                liveDownTopFlip.downTopBias ?? 'CHOPPY';
                              return liveDownTopFlip.steps.map((step) => {
                                const isAlignedWithTarget =
                                  downTopTargetBias !== 'CHOPPY' && step.dmsBias === downTopTargetBias;
                                const isOpposingTarget =
                                  downTopTargetBias !== 'CHOPPY' &&
                                  step.dmsBias !== 'CHOPPY' &&
                                  step.dmsBias !== downTopTargetBias;
                                return (
                                  <tr key={step.tf} className="hover:bg-slate-900/40">
                                    <td className="py-1.5 px-2.5 font-bold text-white">{step.tf}</td>
                                    <td className="py-1.5 px-2 text-right text-gray-400">{step.weight}%</td>
                                    <td className="py-1.5 px-2 text-right">
                                      <span
                                        className={
                                          isAlignedWithTarget && step.ignitionPassed
                                            ? 'text-emerald-300 font-bold'
                                            : isAlignedWithTarget
                                            ? 'text-amber-300 font-bold'
                                            : 'text-slate-300 font-bold'
                                        }
                                      >
                                        {step.adx.toFixed(1)}
                                      </span>{' '}
                                      <span className={step.adxSlope >= 0 ? 'text-cyan-400 text-[10px]' : 'text-rose-400 text-[10px]'}>
                                        ({step.adxSlope >= 0 ? `+${step.adxSlope.toFixed(1)}` : step.adxSlope.toFixed(1)})
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2 text-center">
                                      <span
                                        className={`font-bold ${
                                          step.dmsBias === 'BULLISH'
                                            ? 'text-emerald-300'
                                            : step.dmsBias === 'BEARISH'
                                            ? 'text-rose-300'
                                            : 'text-amber-300'
                                        }`}
                                      >
                                        {step.dmsBias}
                                      </span>{' '}
                                      <span className="text-gray-400 text-[10px]">
                                        ({step.plusDi.toFixed(1)}/{step.minusDi.toFixed(1)})
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right font-bold">
                                      {isAlignedWithTarget && step.ignitionPassed ? (
                                        <span className="text-emerald-300">+{step.earnedScore}/{step.weight} IGNISI</span>
                                      ) : isAlignedWithTarget && step.earnedScore > 0 ? (
                                        <span className="text-amber-300">+{step.earnedScore}/{step.weight} PARSIAL</span>
                                      ) : isOpposingTarget ? (
                                        <span className="text-slate-400">0/{step.weight} BERLAWANAN</span>
                                      ) : (
                                        <span className="text-gray-500">0/{step.weight} CHOPPY</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              });
                            })()}
                          </tbody>
                        </table>
                      </div>
                      {/* 5-Gate Live Diagnostic Strip for Meja 4 Pure Down-Top ADX/DMS */}
                      {(() => {
                        const m1Row = liveDownTopFlip.steps[0];
                        const downTopTargetGate: 'BULLISH' | 'BEARISH' | 'CHOPPY' =
                          liveDownTopFlip.downTopBias ?? 'CHOPPY';
                        const gate1Bias = downTopTargetGate !== 'CHOPPY';
                        const gate2Score = liveDownTopFlip.downTopScore >= liveDownTopFlip.minRequiredScore;
                        const m1Ok = Boolean(
                          m1Row &&
                            downTopTargetGate !== 'CHOPPY' &&
                            m1Row.dmsBias === downTopTargetGate &&
                            (m1Row.adx >= 14 || m1Row.diDiff >= 2.5)
                        );
                        const isDeepPullbackPath = liveDownTopFlip.flipQualificationPath === 'DEEP_PULLBACK';
                        const gate3Lower = (liveDownTopFlip.alignedLowerTfCount >= 2 || isDeepPullbackPath) && m1Ok;
                        const gate4Micro = liveDownTopFlip.microIgnitionActive !== false;
                        const gate5Struct = liveDownTopFlip.structureTrigger !== 'NONE';
                        const bonusPts =
                          liveDownTopFlip.alignedLowerTfCount >= 1
                            ? liveDownTopFlip.structureTrigger === 'BOTH'
                              ? 16
                              : liveDownTopFlip.structureTrigger === 'EXHAUSTION_PULLBACK'
                              ? 12
                              : liveDownTopFlip.structureTrigger !== 'NONE'
                              ? 10
                              : 0
                            : 0;
                        return (
                          <div className="px-3 py-2 bg-[#09111b] border-t border-slate-800 space-y-1.5 text-[11px] font-mono tabular-nums">
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[10px]">
                              <div className={`px-2 py-1 rounded border ${gate1Bias ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-300' : 'bg-slate-900/70 border-slate-800 text-slate-400'}`}>
                                1. Arah Down-Top: <strong>{downTopTargetGate}</strong>
                              </div>
                              <div className={`px-2 py-1 rounded border ${gate2Score ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-300' : 'bg-amber-950/30 border-amber-700/50 text-amber-300'}`}>
                                2. Skor: <strong>{liveDownTopFlip.downTopScore}/{liveDownTopFlip.minRequiredScore}</strong>
                                {bonusPts > 0 ? ` (+${bonusPts})` : ''}
                              </div>
                              <div className={`px-2 py-1 rounded border ${gate3Lower ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-300' : 'bg-slate-900/70 border-slate-800 text-slate-400'}`}>
                                3. M1–M15: <strong>{liveDownTopFlip.alignedLowerTfCount}/3 {isDeepPullbackPath ? '· PULLBACK' : m1Ok ? '· M1 OK' : '· M1 WAIT'}</strong>
                              </div>
                              <div className={`px-2 py-1 rounded border ${gate4Micro ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-300' : 'bg-rose-950/30 border-rose-700/50 text-rose-300'}`}>
                                4. Ignisi M1→M5: <strong>{gate4Micro ? 'AKTIF' : 'MELANDAI'}</strong>
                              </div>
                              <div className={`px-2 py-1 rounded border ${gate5Struct ? 'bg-cyan-950/40 border-cyan-700/60 text-cyan-300' : 'bg-slate-900/70 border-slate-800 text-slate-400'}`}>
                                5. Pemicu: <strong>{liveDownTopFlip.structureTrigger}</strong>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <span className="text-gray-300">
                                {liveDownTopFlip.structureTriggerDetail}
                                {(liveDownTopFlip.opposingWallPenalty ?? 0) > 0 && (
                                  <span className="text-amber-300">
                                    {' '}· Tembok Zona FRESH (+{liveDownTopFlip.opposingWallPenalty})
                                  </span>
                                )}
                              </span>
                              <span className={liveDownTopFlip.flipReady ? 'text-emerald-300 font-bold' : 'text-amber-200'}>
                                {liveDownTopFlip.reason}
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </>
                  ) : (
                    <div className="p-2.5 text-[11px] text-gray-400">
                      Menunggu sinkronisasi matriks Down-Top ADX (M1 → H4)...
                    </div>
                  )}
                </div>

                {/* Arahan & Rules Terbaru AI Auditor (Meja 7 -> Meja 4 FLIP) */}
                <div className="p-2.5 bg-[#08131d] border border-cyan-700/70 rounded space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold text-cyan-300 tracking-wide">
                      ARAHAN &amp; RULES TERBARU AI AUDITOR (MEJA 7 &rarr; M4 FLIP)
                    </span>
                    <span
                      className={`text-[11px] font-extrabold ${
                        auditorDirective?.action === 'COOLDOWN' && auditorDirective.cooldownUntil > Date.now()
                          ? 'text-rose-300'
                          : liveDownTopFlip?.proactiveScout?.overridesTopDown6Tf && liveDownTopFlip.flipReady
                            ? 'text-amber-300'
                            : liveDownTopFlip?.flipReady || (engine.entryAllowed && effectiveBias !== 'HOLD')
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                      }`}
                    >
                      {auditorDirective?.action === 'COOLDOWN' && auditorDirective.cooldownUntil > Date.now()
                        ? `DITAHAN COOLDOWN ${auditorDirective.cooldownMinutes}M`
                        : liveDownTopFlip?.proactiveScout?.overridesTopDown6Tf && liveDownTopFlip.flipReady
                          ? `OVERRIDE 6-TF AKTIF (${liveDownTopFlip.flipAllowedDirection} LIMIT + STOP)`
                          : liveDownTopFlip?.flipReady
                            ? `SIAP ESTAFET AI AUDITOR → OCO (${liveDownTopFlip.flipAllowedDirection})`
                            : engine.entryAllowed && effectiveBias !== 'HOLD'
                              ? `SIAP FLIP REVERSAL (${effectiveBias === 'BULLISH' ? 'BUY ONLY' : 'SELL ONLY'})`
                              : 'SIAGA SCOUT DOWN-TOP (BOLEH OVERRIDE 6-TF)'}
                    </span>
                  </div>
                  {auditorDirective ? (
                    <div className="space-y-1">
                      <div className="text-xs text-cyan-100 leading-snug">
                        Perintah ke FLIP: &ldquo;{auditorDirective.flipMessage}&rdquo;
                        {auditorDirective.issuedAt && (
                          <span className="text-gray-400">
                            {' '}
                            · {new Date(auditorDirective.issuedAt).toLocaleTimeString('id-ID')}
                          </span>
                        )}
                      </div>
                      {auditorDirective.learnedRule && (
                        <div className="text-[11px] text-amber-200/95 leading-snug">
                          Pelajaran AI Auditor: {auditorDirective.learnedRule}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-gray-400">
                      Belum ada perintah evaluasi baru — Meja 4 memantau Down-Top ADX (M1→H4) + CHoCH/MSS/LS sesi {resolvedSession} dan berwenang Override 6-TF lewat AI Auditor.
                    </div>
                  )}
                  <div className="text-[11px] font-mono tabular-nums text-gray-300 pt-0.5 space-y-0.5">
                    <div>
                      Target 6-TF ({adxOpSym}): H4 <strong className="text-amber-300">{liveSessionParams.adxH4}</strong> / H1{' '}
                      <strong className="text-amber-200">{liveSessionParams.adxH1}</strong> / M30{' '}
                      <strong className="text-sky-300">{liveSessionParams.adxM30}</strong> / M15{' '}
                      <strong className="text-cyan-300">{liveSessionParams.adxM15}</strong> / M5{' '}
                      <strong className="text-emerald-200">{liveSessionParams.adxM5}</strong> / M1{' '}
                      <strong className="text-emerald-300">{liveSessionParams.adxM1}</strong> · Min Skor{' '}
                      <strong className="text-white">{liveSessionParams.minScore}</strong>
                    </div>
                    <div>
                      Parameter Meja 4:{' '}
                      <strong className={learningBundle.teamDeskParams.meja4Flip.flipEnabled ? 'text-emerald-300' : 'text-rose-300'}>
                        {learningBundle.teamDeskParams.meja4Flip.flipEnabled ? 'FLIP AKTIF' : 'FLIP DITAHAN AI'}
                      </strong>{' '}
                      · Min Reversal Skor{' '}
                      <strong>
                        {liveDownTopFlip?.minRequiredScore ?? learningBundle.teamDeskParams.meja4Flip.minReversalScore}/100
                      </strong>{' '}
                      · Skala SL- FLIP{' '}
                      <strong className="text-amber-300">{learningBundle.teamDeskParams.meja4Flip.flipSlScaleMult.toFixed(2)}x</strong>{' '}
                      · Maks Beruntun <strong>{learningBundle.teamDeskParams.meja4Flip.maxConsecutiveFlips}x</strong>
                    </div>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-3 bg-black border border-gray-800 rounded">
                  <div className="text-[10px] text-gray-500">FLIP DALAM 1 JAM TERAKHIR (TANPA COOLDOWN)</div>
                  <div className="text-lg font-bold text-amber-300">{engine.flipsLastHour}x</div>
                </div>
                <div className="p-3 bg-black border border-gray-800 rounded">
                  <div className="text-[10px] text-gray-500">RIWAYAT FLIP TERAKHIR</div>
                  <div className="text-sm font-bold text-gray-200">{engine.lastFlipInfo || 'Belum ada flip'}</div>
                </div>
              </div>
            </div>
          )}

          {selectedDesk === 5 && (
            <div className="space-y-3">
              <div className="p-3 bg-[#1d0c18] border border-pink-800/60 rounded space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-pink-300 font-bold text-sm">
                    API EXNESS · LOT ADAPTIF COMPOUNDING Rp 1M &amp; AUDIT AI
                  </span>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="px-2.5 py-1 bg-emerald-500 hover:bg-emerald-400 text-black font-bold rounded cursor-pointer"
                  >
                    Atur Kredensial Exness
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 font-mono tabular-nums">
                  <div className="p-2.5 bg-black border border-gray-800 rounded">
                    <div className="text-[10px] text-gray-500">
                      BASE MODAL MANUAL (SCALE x3)
                    </div>
                    <div className="text-sm font-bold text-amber-300">
                      {formatRupiahPlain(engine.baseBalanceIdr)}
                    </div>
                    <div className="text-[10px] text-emerald-300 mt-0.5">
                      Live Exness:{' '}
                      {liveExnessCap?.liveBalanceIdr
                        ? formatRupiahPlain(liveExnessCap.liveBalanceIdr)
                        : exnessAccount.status === 'success' && exnessAccount.balance !== null
                        ? formatRupiahPlain(exnessAccount.balance)
                        : exnessAccount.status === 'error'
                        ? `Gagal (${exnessAccount.errorLabel})`
                        : 'Belum Terhubung'}
                    </div>
                  </div>
                  <div className="p-2.5 bg-black border border-gray-800 rounded">
                    <div className="text-[10px] text-gray-500">LOT SCALE x3 + AI A+ AKTIF</div>
                    <div className="text-sm font-bold text-amber-300">
                      {engine.lotSize.toFixed(2)} LOT (Lv.{liveLotAudit?.scaleStepLevel ?? 0})
                    </div>
                    <div className="text-[10px] text-gray-400 mt-0.5 tabular-nums">
                      Step ×3: {formatRupiahPlain(liveLotAudit?.scaleStepUnitIdr || engine.baseBalanceIdr * 3)} · Next Lv.{(liveLotAudit?.scaleStepLevel ?? 0) + 1}: {formatRupiahPlain(liveLotAudit?.nextScaleTargetIdr || engine.nextScaleTargetIdr || engine.baseBalanceIdr * 3)}
                    </div>
                  </div>
                  <div className="p-2.5 bg-black border border-gray-800 rounded">
                    <div className="text-[10px] text-gray-500">TARGET COMPOUNDING &amp; PLAFON</div>
                    <div className="text-sm font-bold text-cyan-300">
                      {formatRupiahPlain(compoundingPlan.targetCapitalIdr)} · Scale x3 Utuh (Boost A+ {compoundingPlan.aPlusBoostEnabled ? `≤${compoundingPlan.maxAPlusMultiplier.toFixed(1)}x` : 'OFF'})
                    </div>
                  </div>
                </div>
                {liveLotAudit && (
                  <div className="p-2.5 bg-[#090d16] border border-slate-800 rounded font-mono tabular-nums text-[11px] space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-emerald-300 uppercase">
                        Audit Lot Scale x3 + AI A+ (Setup {liveLotAudit.setupGrade} · Base Manual {formatRupiahPlain(liveLotAudit.manualBaseBalanceIdr ?? engine.baseBalanceIdr)})
                      </span>
                      <span className="text-gray-200 font-bold">
                        Scale x3 {liveLotAudit.adaptiveBaseLot.toFixed(2)} &rarr; Final {liveLotAudit.finalLot.toFixed(2)} Lot ({liveLotAudit.aiLotMultiplier.toFixed(2)}x) · Risk {liveLotAudit.estimatedRiskPct.toFixed(1)}%
                      </span>
                    </div>
                    {liveLotAudit.aiAuditorVerdict && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={liveLotAudit.aPlusBoostApplied ? 'text-emerald-300 font-bold' : 'text-amber-200'}>
                          {liveLotAudit.aiAuditorVerdict}
                        </span>
                        <span className="text-cyan-300">
                          {liveLotAudit.flexibleAPlusRiskCapUsed ? 'Risk Cap Fleksibel A+ AKTIF · ' : ''}
                          Progres 1M: {(liveLotAudit.targetProgressPct ?? 0).toFixed(2)}%
                        </span>
                      </div>
                    )}
                    <div className="text-gray-400">
                      {liveLotAudit.reason}
                    </div>
                  </div>
                )}
                <div className="p-2.5 bg-[#08131d] border border-cyan-800/70 rounded space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-cyan-300 uppercase">
                      Arahan &amp; Parameter Aktif AI Auditor (Meja 7 &rarr; Meja 5 Risk)
                    </span>
                    <span className="font-mono tabular-nums text-amber-300 font-bold">
                      Scale x3 Utuh 1.00x · Boost A+ {learningBundle.teamDeskParams.meja5Risk.aPlusLotMultiplier.toFixed(2)}x (≥{learningBundle.teamDeskParams.meja5Risk.setupQualityMinScore})
                    </span>
                  </div>
                  <div className="text-xs text-cyan-100 leading-snug">
                    &ldquo;{learningBundle.deskDirectives.meja5}&rdquo;
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-gray-300">
                    Otoritas Lot AI: <strong className="text-cyan-300">{learningBundle.teamDeskParams.meja5Risk.adaptiveLotAuthority}</strong> ·{' '}
                    Analisa ATR Meja 5 (Non-VETO):{' '}
                    <strong
                      className={
                        liveAtrSynergy?.meja5AtrGuard?.guardTier === 'BLOKIR'
                          ? 'text-rose-300'
                          : liveAtrSynergy?.meja5AtrGuard?.guardTier === 'WASPADA'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }
                    >
                      {liveAtrSynergy?.meja5AtrGuard
                        ? `Darurat >$${liveAtrSynergy.meja5AtrGuard.adaptiveCeilingUsd.toFixed(2)} (${
                            liveAtrSynergy.meja5AtrGuard.guardTier === 'BLOKIR'
                              ? 'DARURAT → AI VETO'
                              : liveAtrSynergy.meja5AtrGuard.guardTier === 'WASPADA'
                                ? 'WASPADA/CATATAN'
                                : 'NORMAL'
                          })`
                        : learningBundle.teamDeskParams.meja5Risk.volatilityGuardAtrMax > 0
                          ? `≤ $${learningBundle.teamDeskParams.meja5Risk.volatilityGuardAtrMax.toFixed(1)}`
                          : 'AUTO HYBRID'}
                    </strong>{' '}
                    · Error Broker: <strong>{teamTelemetry.meja5.brokerErrorCount}x</strong> ·{' '}
                    Loss Streak: <strong>{teamTelemetry.meja5.currentLossStreak}x</strong>
                  </div>
                </div>

                {/* MEJA 5 HYBRID ADAPTIVE ATR VOLATILITY GUARD ANALYTICS PANEL */}
                {liveAtrSynergy?.meja5AtrGuard && (() => {
                  const g = liveAtrSynergy.meja5AtrGuard;
                  const tierColor =
                    g.guardTier === 'BLOKIR'
                      ? 'text-rose-300'
                      : g.guardTier === 'WASPADA'
                        ? 'text-amber-300'
                        : 'text-emerald-300';
                  const tierBorder =
                    g.guardTier === 'BLOKIR'
                      ? 'border-rose-500/70 bg-[#1a0c12]'
                      : g.guardTier === 'WASPADA'
                        ? 'border-amber-500/60 bg-[#181409]'
                        : 'border-slate-700/90 bg-[#0c1522]';
                  const barWidthPct = Math.max(4, Math.min(100, g.utilizationPct));
                  const barColor =
                    g.guardTier === 'BLOKIR'
                      ? 'bg-rose-500'
                      : g.guardTier === 'WASPADA'
                        ? 'bg-amber-400'
                        : 'bg-emerald-400';

                  return (
                    <div className={`p-3.5 rounded border space-y-3 ${tierBorder}`}>
                      {/* Header Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-100">
                            Analisa Volatilitas ATR Adaptif Meja 5 (Analis &amp; Pelapor → VETO Hanya di AI Indikator)
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                            Laporan M5: <strong className={tierColor}>{g.guardLabel}</strong> · {g.sessionLabel} · Spread Tetap $0.22
                          </div>
                        </div>
                        {onResyncAtrRules && (
                          <button
                            type="button"
                            onClick={onResyncAtrRules}
                            disabled={Boolean(isResyncingAtrRules)}
                            className="px-3 py-1.5 rounded-[3px] bg-sky-900/70 hover:bg-sky-800/80 disabled:opacity-50 border border-sky-500/70 text-[11px] font-semibold text-sky-100 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                          >
                            {isResyncingAtrRules
                              ? 'Melapor ke AI Indikator...'
                              : 'Lapor & Kalibrasi ke AI Indikator'}
                          </button>
                        )}
                      </div>

                      {/* 4-Column Quantitative Strip */}
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono tabular-nums text-[11px]">
                        <div className="p-2.5 rounded bg-[#0a111c] border border-slate-800">
                          <div className="text-[10px] text-slate-400">Live ATR M15 / Batas Darurat</div>
                          <div className="mt-1 text-sm font-bold text-slate-100">
                            ${g.liveAtrM15.toFixed(2)}{' '}
                            <span className="text-slate-500">/</span>{' '}
                            <span className={tierColor}>${g.adaptiveCeilingUsd.toFixed(2)}</span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            Utilisasi {g.utilizationPct.toFixed(1)}% · Catatan ≥${g.waspadaThresholdUsd.toFixed(2)}
                          </div>
                        </div>

                        <div className="p-2.5 rounded bg-[#0a111c] border border-slate-800">
                          <div className="text-[10px] text-slate-400">Rolling Ratio (Baseline {g.rollingWindowBars} Bar)</div>
                          <div className={`mt-1 text-sm font-bold ${
                            g.rollingRatio >= 1.65
                              ? 'text-rose-300'
                              : g.rollingRatio >= 1.38
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }`}>
                            {g.rollingRatio.toFixed(2)}x{' '}
                            <span className="text-[11px] font-normal text-slate-400">
                              vs ${g.rollingBaselineAtrM15.toFixed(2)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            Kalibrasi {g.rollingCalibrationMultiplier.toFixed(2)}x · Catatan ≥1.38x
                          </div>
                        </div>

                        <div className="p-2.5 rounded bg-[#0a111c] border border-slate-800">
                          <div className="text-[10px] text-slate-400">Sesi &amp; Faktor Killzone</div>
                          <div className="mt-1 text-sm font-bold text-sky-300">
                            {g.sessionKey}{' '}
                            <span className="text-slate-300">× {g.killzoneMultiplier.toFixed(2)}</span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            Base ${g.sessionBaseCeilingUsd.toFixed(2)} · {g.killzoneActive ? 'Killzone Aktif' : 'Reguler'}
                          </div>
                        </div>

                        <div className="p-2.5 rounded bg-[#0a111c] border border-slate-800">
                          <div className="text-[10px] text-slate-400">Jangkar Manual &amp; Laporan M7</div>
                          <div className="mt-1 text-sm font-bold text-slate-100">
                            {g.manualAnchorAtrMax > 0 ? `$${g.manualAnchorAtrMax.toFixed(1)}` : 'Full Auto'}
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400 truncate" title={g.reportId}>
                            Sync M7 · {new Date(g.reportedToAiAt).toLocaleTimeString('id-ID')}
                          </div>
                        </div>
                      </div>

                      {/* Utilization Gauge Bar with 80% Waspada Marker */}
                      <div className="space-y-1 font-mono tabular-nums">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>0% Aman</span>
                          <span className="text-amber-300">78% Catatan/Waspada (${g.waspadaThresholdUsd.toFixed(2)})</span>
                          <span className="text-rose-300">100% Darurat AI VETO (${g.adaptiveCeilingUsd.toFixed(2)})</span>
                        </div>
                        <div className="relative h-2 w-full bg-slate-900 rounded-sm overflow-hidden border border-slate-800">
                          <div
                            className={`h-full transition-all duration-300 ${barColor}`}
                            style={{ width: `${barWidthPct}%` }}
                          />
                          <div
                            className="absolute top-0 bottom-0 w-px bg-amber-400/80"
                            style={{ left: '78%' }}
                          />
                        </div>
                      </div>

                      {/* Dual-Squad Entry Advisory Dispatched to AI Indikator (Meja 7 = Sole VETO Holder) */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                        <div className="p-2.5 rounded bg-[#0a111c] border border-slate-800 space-y-1">
                          <div className="flex items-center justify-between gap-2 font-mono">
                            <span className="font-bold text-sky-300">Rekomendasi Tim 7 Meja OCO</span>
                            <span className={`font-bold ${
                              g.ocoAdjustment.action === 'BLOCK_ENTRY'
                                ? 'text-rose-300'
                                : g.ocoAdjustment.action === 'ADJUST_WIDEN'
                                  ? 'text-amber-300'
                                  : 'text-emerald-300'
                            }`}>
                              {g.ocoAdjustment.action === 'BLOCK_ENTRY'
                                ? 'VETO AI (DARURAT)'
                                : g.ocoAdjustment.action === 'ADJUST_WIDEN'
                                  ? `OCO ${g.ocoAdjustment.extraOcoMult.toFixed(2)}x · SL ${g.ocoAdjustment.extraSlMult.toFixed(2)}x`
                                  : 'STANDAR SESI'}
                            </span>
                          </div>
                          <p className="text-slate-300 leading-snug">{g.ocoAdjustment.summary}</p>
                        </div>

                        <div className="p-2.5 rounded bg-[#0a111c] border border-slate-800 space-y-1">
                          <div className="flex items-center justify-between gap-2 font-mono">
                            <span className="font-bold text-cyan-300">Rekomendasi ICT-DMS Ring Squad</span>
                            <span className={`font-bold ${
                              g.ringSquadAdjustment.action === 'VETO_ENTRY'
                                ? 'text-rose-300'
                                : g.ringSquadAdjustment.action === 'TIGHTEN_OTE_SCORE'
                                  ? 'text-amber-300'
                                  : 'text-emerald-300'
                            }`}>
                              {g.ringSquadAdjustment.action === 'VETO_ENTRY'
                                ? 'VETO AI (DARURAT)'
                                : g.ringSquadAdjustment.action === 'TIGHTEN_OTE_SCORE'
                                  ? `Catatan +${g.ringSquadAdjustment.extraMinConfluenceScore} Skor`
                                  : 'STANDAR (SL/TP $10)'}
                            </span>
                          </div>
                          <p className="text-slate-300 leading-snug">{g.ringSquadAdjustment.summary}</p>
                        </div>
                      </div>

                      {/* Compact 4-Session Hybrid Ceiling Comparison Matrix */}
                      <div className="overflow-x-auto pt-1 border-t border-slate-800/80">
                        <table className="w-full text-left border-collapse font-mono tabular-nums text-[10.5px]">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400">
                              <th className="py-1.5 pr-2 font-semibold">Sesi &amp; Jam WITA</th>
                              <th className="py-1.5 px-2 font-semibold text-right">Base Sesi</th>
                              <th className="py-1.5 px-2 font-semibold text-right">Killzone</th>
                              <th className="py-1.5 px-2 font-semibold text-right">Catatan (78%)</th>
                              <th className="py-1.5 pl-2 font-semibold text-right">Batas Darurat (AI VETO)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {g.sessionTable.map((row) => (
                              <tr
                                key={row.sessionKey}
                                className={row.isActiveNow ? 'bg-sky-950/35 text-slate-100' : 'text-slate-300'}
                              >
                                <td className="py-1.5 pr-2">
                                  <span className={row.isActiveNow ? 'font-bold text-sky-300' : 'font-semibold'}>
                                    {row.sessionKey}
                                  </span>{' '}
                                  <span className="text-slate-400">· {row.witaWindow}</span>
                                </td>
                                <td className="py-1.5 px-2 text-right">${row.baseCeilingUsd.toFixed(2)}</td>
                                <td className="py-1.5 px-2 text-right">{row.killzoneMultiplier.toFixed(2)}x</td>
                                <td className="py-1.5 px-2 text-right text-amber-300">
                                  ${row.waspadaThresholdUsd.toFixed(2)}
                                </td>
                                <td className="py-1.5 pl-2 text-right font-bold text-slate-100">
                                  ≤ ${row.calibratedCeilingUsd.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {selectedDesk === 6 && (() => {
            const activeNewsIntel = newsIntel ?? engine.newsIntel ?? null;
            const allNewsEvents = activeNewsIntel?.events ?? [];
            const filteredNewsEvents = allNewsEvents.filter((ev) => {
              if (newsCurrencyFilter !== 'ALL' && ev.currency !== newsCurrencyFilter) return false;
              if (newsImpactFilter !== 'ALL' && ev.impact !== newsImpactFilter) return false;
              return true;
            });
            const aiNews = activeNewsIntel?.aiAnalysis ?? null;
            const formatWitaClockShort = (iso: string | null | undefined): string => {
              if (!iso) return 'Belum sinkron';
              const ms = Date.parse(iso);
              if (!Number.isFinite(ms)) return '-';
              return (
                new Intl.DateTimeFormat('id-ID', {
                  timeZone: 'Asia/Makassar',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: false,
                }).format(new Date(ms)) + ' WITA'
              );
            };
            const formatCountdown = (mins: number): string => {
              if (mins === 0) return 'RILIS SEKARANG';
              if (mins > 0) {
                const h = Math.floor(mins / 60);
                const m = mins % 60;
                return h > 0 ? `H-${h}j ${m}m` : `H-${m}m`;
              }
              const ago = Math.abs(mins);
              const h = Math.floor(ago / 60);
              const m = ago % 60;
              return h > 0 ? `T+${h}j ${m}m` : `T+${m}m`;
            };
            const ocoDirText =
              aiNews?.ocoAdvice.directionOverride === 'BUY_ONLY'
                ? 'BUY LIMIT + BUY STOP'
                : aiNews?.ocoAdvice.directionOverride === 'SELL_ONLY'
                  ? 'SELL LIMIT + SELL STOP'
                  : 'IKUTI TEKNIKAL 6-TF';

            return (
              <div className="space-y-4">
                <div className="p-3 bg-[#171207] border border-amber-800/60 rounded space-y-2">
                  <div className="text-amber-300 font-bold text-sm">
                    ATURAN MEJA 6: INTELIJEN BERITA FOREX FACTORY (CNY · GBP · USD), SINKRONISASI EXNESS PNL, RAPAT 30s &amp; AUTO-DEL PENDING
                  </div>
                  <p className="text-gray-300 leading-relaxed">
                    Meja 6 menarik kalender ekonomi <strong className="text-amber-300">Forex Factory (Medium &amp; High Impact: CNY, GBP, USD)</strong> secara otomatis tiap 15 menit lalu melaporkannya ke <strong className="text-cyan-300">AI Indicator</strong> untuk analisa bebas dampak XAU/USD yang secara otomatis menyesuaikan <strong className="text-emerald-300">jarak &amp; arah OCO Meja 1</strong>.
                    Selain itu, Meja 6 menyinkronkan jurnal langsung dengan <strong className="text-cyan-300">Deal History &amp; Delta Saldo Exness</strong>, merayakan <strong className="text-emerald-300">Reward (SL+ Profit)</strong>, memimpin <strong className="text-cyan-300">Ruang Rapat 30 detik</strong> pasca SL BE/SL-, serta membersihkan pending kadaluarsa/invalid (<strong className="text-amber-300">Pre-Fill Cancel</strong>).
                  </p>
                  <div className="p-2.5 bg-[#08131d] border border-cyan-800/70 rounded space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-cyan-300 uppercase">
                        Arahan &amp; Parameter Aktif AI Auditor (Meja 7 &rarr; Meja 6 Jurnal &amp; Cleaner)
                      </span>
                      <span className="font-mono tabular-nums text-amber-300 font-bold">
                        Expiry {learningBundle.teamDeskParams.meja6Cleaner.pendingExpiryMinutes}m · Re-Analisa {learningBundle.teamDeskParams.meja6Cleaner.reanalyzeDelaySec}s · {learningBundle.teamDeskParams.meja6Cleaner.preFillCancelStrictness}
                      </span>
                    </div>
                    <div className="text-xs text-cyan-100 leading-snug">
                      &ldquo;{learningBundle.deskDirectives.meja6}&rdquo;
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-gray-300">
                      Pending Expired: <strong>{teamTelemetry.meja6.expiredPendingCount}x</strong> ·{' '}
                      Pre-Fill Cancel: <strong>{teamTelemetry.meja6.preFillCancelCount}x</strong> ·{' '}
                      Siklus Re-Analisa: <strong>{teamTelemetry.meja6.reanalyzeCycles}x</strong>
                    </div>
                  </div>
                </div>

                {/* PANEL BARU: FOREX FACTORY NEWS (CNY, GBP, USD | MEDIUM & HIGH) -> AI INDICATOR XAU/USD -> MEJA 1 OCO */}
                <div className="bg-[#090d16] border border-slate-800 rounded overflow-hidden">
                  {/* Top Header Bar */}
                  <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-[#0d1322]">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                        <Newspaper className="w-4 h-4 shrink-0" />
                        <span>Kalender Berita Forex Factory (CNY · GBP · USD) &rarr; AI Indicator XAU/USD</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                        <span>Filter: Medium &amp; High Impact</span>
                        <span aria-hidden="true">·</span>
                        <span>Sinkron: <strong className="text-slate-200">{formatWitaClockShort(activeNewsIntel?.fetchedAt)}</strong></span>
                        <span aria-hidden="true">·</span>
                        <span>Auto-Sync: <strong className="text-cyan-300">Tiap 15m</strong></span>
                        {activeNewsIntel?.nextAutoRefreshAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Berikutnya: <strong className="text-slate-200">{formatWitaClockShort(activeNewsIntel.nextAutoRefreshAt)}</strong></span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRefreshNewsIntel?.()}
                      disabled={isRefreshingNewsIntel || !onRefreshNewsIntel}
                      className={`px-3.5 py-2 border font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        isRefreshingNewsIntel
                          ? 'bg-slate-800 text-slate-400 border-slate-700 cursor-not-allowed'
                          : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 border-cyan-300'
                      }`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingNewsIntel ? 'animate-spin' : ''}`} />
                      <span>{isRefreshingNewsIntel ? 'Menarik & Menganalisa...' : 'Refresh Berita & Analisa'}</span>
                    </button>
                  </div>

                  {/* Rate-Limit / Feed Status Line */}
                  {activeNewsIntel && (
                    <div
                      className={`px-4 py-2 border-b border-slate-800/80 text-[11px] font-mono tabular-nums flex flex-wrap items-center justify-between gap-2 ${
                        activeNewsIntel.rateLimited ? 'bg-amber-950/30 text-amber-200' : 'bg-[#0a101c] text-slate-400'
                      }`}
                    >
                      <span>{activeNewsIntel.statusMessage}</span>
                      <span className="text-slate-300">
                        Total <strong className="text-white">{activeNewsIntel.counts.total}</strong> ·{' '}
                        High <strong className="text-rose-400">{activeNewsIntel.counts.high}</strong> ·{' '}
                        Medium <strong className="text-amber-300">{activeNewsIntel.counts.medium}</strong> ·{' '}
                        Jendela Aktif <strong className="text-cyan-300">{activeNewsIntel.counts.imminent}</strong>
                      </span>
                    </div>
                  )}

                  {/* AI Indicator Free-Form XAU/USD Analysis + Auto OCO Steering Strip */}
                  <div className="p-4 border-b border-slate-800 bg-[#08131d] space-y-3">
                    {!aiNews && isRefreshingNewsIntel ? (
                      <div className="space-y-2 animate-pulse">
                        <div className="h-4 w-2/3 bg-slate-800 rounded" />
                        <div className="h-3 w-full bg-slate-800/80 rounded" />
                        <div className="h-3 w-5/6 bg-slate-800/70 rounded" />
                      </div>
                    ) : aiNews ? (
                      <>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <span className="text-xs font-bold uppercase tracking-wide text-cyan-300">
                              Analisa Bebas AI Indicator (Dampak XAU/USD)
                            </span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span
                              className={`font-mono font-bold text-xs uppercase ${
                                aiNews.xauBias === 'BULLISH'
                                  ? 'text-emerald-400'
                                  : aiNews.xauBias === 'BEARISH'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                              }`}
                            >
                              Prediksi XAU: {aiNews.xauBias}
                            </span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="font-mono tabular-nums text-xs text-slate-200">
                              Keyakinan <strong>{aiNews.confidence}%</strong>
                            </span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span
                              className={`font-mono text-xs font-semibold ${
                                aiNews.volatilityLevel === 'EXTREME' || aiNews.volatilityLevel === 'HIGH'
                                  ? 'text-rose-400'
                                  : aiNews.volatilityLevel === 'MODERATE'
                                    ? 'text-amber-300'
                                    : 'text-emerald-400'
                              }`}
                            >
                              Volatilitas {aiNews.volatilityLevel}
                            </span>
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-slate-400">
                            {aiNews.modelUsed} · {formatWitaClockShort(aiNews.analyzedAt)}
                          </span>
                        </div>

                        <p className="text-xs text-slate-200 leading-relaxed">
                          {aiNews.macroSummaryId}
                        </p>

                        {/* Per-Currency Macro Impact Breakdown (USD / GBP / CNY) */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1 text-[11px]">
                          <div className="p-2.5 bg-[#0b1726] border border-slate-800 rounded space-y-1">
                            <div className="font-mono font-bold text-cyan-300">
                              USD &rarr; XAU/USD ({activeNewsIntel?.counts.USD ?? 0} berita)
                            </div>
                            <div className="text-slate-300 leading-snug">{aiNews.currencyImpacts.USD}</div>
                          </div>
                          <div className="p-2.5 bg-[#0b1726] border border-slate-800 rounded space-y-1">
                            <div className="font-mono font-bold text-amber-300">
                              GBP &rarr; XAU/USD ({activeNewsIntel?.counts.GBP ?? 0} berita)
                            </div>
                            <div className="text-slate-300 leading-snug">{aiNews.currencyImpacts.GBP}</div>
                          </div>
                          <div className="p-2.5 bg-[#0b1726] border border-slate-800 rounded space-y-1">
                            <div className="font-mono font-bold text-rose-300">
                              CNY &rarr; XAU/USD ({activeNewsIntel?.counts.CNY ?? 0} berita)
                            </div>
                            <div className="text-slate-300 leading-snug">{aiNews.currencyImpacts.CNY}</div>
                          </div>
                        </div>

                        {/* Automatic Meja 1 OCO Steering Strip */}
                        <div
                          className={`p-3 rounded border space-y-1.5 ${
                            aiNews.ocoAdvice.isActivelySteeringOco
                              ? 'bg-[#091c18] border-emerald-700/70'
                              : 'bg-[#0c1220] border-slate-700/80'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold uppercase tracking-wide text-slate-100">
                              Saran Otomatis AI Indicator &rarr; Meja 1 OCO
                            </span>
                            <span
                              className={`font-mono tabular-nums font-bold text-[11px] ${
                                aiNews.ocoAdvice.isActivelySteeringOco
                                  ? 'text-emerald-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {aiNews.ocoAdvice.isActivelySteeringOco
                                ? 'OTOMATIS AKTIF MENGATUR OCO'
                                : 'STANDBY (MENUNGGU JENDELA RILIS)'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-xs">
                            <span className="text-slate-300">
                              Arah OCO:{' '}
                              <strong
                                className={
                                  aiNews.ocoAdvice.directionOverride === 'BUY_ONLY'
                                    ? 'text-emerald-400'
                                    : aiNews.ocoAdvice.directionOverride === 'SELL_ONLY'
                                      ? 'text-rose-400'
                                      : 'text-cyan-300'
                                }
                              >
                                {ocoDirText}
                              </strong>
                              {aiNews.ocoAdvice.isSteeringDirection ? ' (Override Aktif)' : ''}
                            </span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="text-slate-300">
                              Pengali Jarak:{' '}
                              <strong className="text-amber-300">
                                Limit {aiNews.ocoAdvice.limitDistanceMult.toFixed(2)}x / Stop {aiNews.ocoAdvice.stopDistanceMult.toFixed(2)}x
                              </strong>
                            </span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="text-slate-400">
                              Jendela: -{aiNews.ocoAdvice.activeWindowMinutesBefore}m s/d +{aiNews.ocoAdvice.activeWindowMinutesAfter}m
                            </span>
                          </div>
                          <div className="text-xs text-cyan-100 leading-snug">
                            <strong>{aiNews.ocoAdvice.advisoryHeadline}</strong> — {aiNews.ocoAdvice.reason}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                        <span>Menunggu laporan perdana Meja 6 Jurnal ke AI Indicator untuk analisa dampak XAU/USD.</span>
                        <button
                          type="button"
                          onClick={() => onRefreshNewsIntel?.()}
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 font-bold text-xs cursor-pointer whitespace-nowrap"
                        >
                          Jalankan Analisa Sekarang
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Interactive Filter Bar */}
                  <div className="px-4 py-2.5 border-b border-slate-800 bg-[#0b101c] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-mono uppercase text-slate-400 mr-1">Mata Uang:</span>
                      {(['ALL', 'USD', 'GBP', 'CNY'] as const).map((ccy) => {
                        const count =
                          ccy === 'ALL'
                            ? activeNewsIntel?.counts.total ?? 0
                            : activeNewsIntel?.counts[ccy] ?? 0;
                        const active = newsCurrencyFilter === ccy;
                        return (
                          <button
                            key={ccy}
                            type="button"
                            onClick={() => setNewsCurrencyFilter(ccy)}
                            className={`px-2.5 py-1 text-[11px] font-mono tabular-nums font-bold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              active
                                ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                                : 'bg-[#0f172a] text-slate-300 border-slate-700 hover:border-slate-500'
                            }`}
                          >
                            {ccy === 'ALL' ? 'SEMUA' : ccy} ({count})
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-mono uppercase text-slate-400 mr-1">Dampak:</span>
                      {(['ALL', 'High', 'Medium'] as const).map((imp) => {
                        const active = newsImpactFilter === imp;
                        return (
                          <button
                            key={imp}
                            type="button"
                            onClick={() => setNewsImpactFilter(imp)}
                            className={`px-2.5 py-1 text-[11px] font-mono font-bold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              active
                                ? imp === 'High'
                                  ? 'bg-rose-600 text-white border-rose-400'
                                  : imp === 'Medium'
                                    ? 'bg-amber-500 text-slate-950 border-amber-300'
                                    : 'bg-cyan-500 text-slate-950 border-cyan-300'
                                : 'bg-[#0f172a] text-slate-300 border-slate-700 hover:border-slate-500'
                            }`}
                          >
                            {imp === 'ALL' ? 'SEMUA' : imp.toUpperCase()}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Compact Economic Calendar Table */}
                  <div className="overflow-x-auto max-h-[280px] overflow-y-auto">
                    {!activeNewsIntel && isRefreshingNewsIntel ? (
                      <div className="p-4 space-y-2 animate-pulse">
                        {[1, 2, 3, 4].map((row) => (
                          <div key={row} className="h-9 bg-slate-800/70 rounded" />
                        ))}
                      </div>
                    ) : filteredNewsEvents.length === 0 ? (
                      <div className="p-6 text-center space-y-2">
                        <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-300">
                          <Calendar className="w-4 h-4 text-slate-400" />
                          <span>
                            {allNewsEvents.length === 0
                              ? 'Belum ada jadwal berita Medium/High (CNY, GBP, USD) aktif untuk pekan ini.'
                              : 'Tidak ada berita yang cocok dengan filter mata uang/dampak yang dipilih.'}
                          </span>
                        </div>
                        <div className="flex items-center justify-center gap-2">
                          {allNewsEvents.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setNewsCurrencyFilter('ALL');
                                setNewsImpactFilter('ALL');
                              }}
                              className="px-3 py-1.5 text-xs font-mono font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                            >
                              Reset Filter
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRefreshNewsIntel?.()}
                            className="px-3 py-1.5 text-xs font-mono font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 border border-cyan-300 cursor-pointer"
                          >
                            Tarik Ulang Forex Factory
                          </button>
                        </div>
                      </div>
                    ) : (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-[#0d1322] border-b border-slate-800 text-[11px] font-mono uppercase text-slate-400">
                          <tr>
                            <th className="py-2 px-3 whitespace-nowrap">Waktu (WITA)</th>
                            <th className="py-2 px-2 whitespace-nowrap">CCY</th>
                            <th className="py-2 px-2 whitespace-nowrap">Dampak</th>
                            <th className="py-2 px-3">Berita Forex Factory</th>
                            <th className="py-2 px-2 text-right whitespace-nowrap">Forecast / Prev</th>
                            <th className="py-2 px-3 text-right whitespace-nowrap">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {filteredNewsEvents.map((ev) => {
                            const isImminent = ev.status === 'IMMINENT';
                            const isReleased = ev.status === 'RELEASED';
                            return (
                              <tr
                                key={ev.id}
                                className={`transition-colors hover:bg-slate-800/40 ${
                                  isImminent
                                    ? 'bg-amber-950/20'
                                    : isReleased
                                      ? 'opacity-65'
                                      : ''
                                }`}
                              >
                                <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap text-slate-300">
                                  <span className="text-slate-400">{ev.witaDateLabel}</span>{' '}
                                  <strong className="text-slate-100">{ev.witaTimeLabel.replace(' WITA', '')}</strong>
                                </td>
                                <td className="py-2 px-2 font-mono font-bold whitespace-nowrap">
                                  <span
                                    className={
                                      ev.currency === 'USD'
                                        ? 'text-cyan-300'
                                        : ev.currency === 'GBP'
                                          ? 'text-amber-300'
                                          : 'text-rose-300'
                                    }
                                  >
                                    {ev.currency}
                                  </span>
                                </td>
                                <td className="py-2 px-2 font-mono font-bold whitespace-nowrap">
                                  <span className={ev.impact === 'High' ? 'text-rose-400' : 'text-amber-300'}>
                                    {ev.impact.toUpperCase()}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-slate-100 font-medium">
                                  {ev.title}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-300">
                                  <span>{ev.forecast || '-'}</span>
                                  <span className="text-slate-500"> / </span>
                                  <span className="text-slate-400">{ev.previous || '-'}</span>
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap font-bold">
                                  <span
                                    className={
                                      isImminent
                                        ? 'text-amber-300'
                                        : isReleased
                                          ? 'text-slate-500'
                                          : 'text-emerald-400'
                                    }
                                  >
                                    {formatCountdown(ev.minutesUntilRelease)}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* READ-ONLY STATUS: INTEL LEVEL PSIKOLOGIS EKSTERNAL XAU/USD (AUTO-SYNC STARTUP · GANTI SESI · 15M -> MEJA 7, TANPA TOMBOL BARU) */}
                {(() => {
                  const psych = activeNewsIntel?.psychLevelIntel ?? null;
                  const isFresh = psych?.sourceStatus === 'EXTERNAL_FRESH';
                  const triggerLabel =
                    psych?.syncTrigger === 'SESSION_CHANGE'
                      ? 'Ganti Sesi'
                      : psych?.syncTrigger === 'AUTO_15M'
                        ? 'Auto 15m'
                        : psych?.syncTrigger === 'MANUAL_NEWS_SYNC'
                          ? 'Sync Berita'
                          : 'Startup';
                  const relationBadge = (rel: string) => {
                    if (rel === 'BREAK_ABOVE_CONFIRMED' || rel === 'BREAK_BELOW_CONFIRMED') {
                      return { text: 'BREAK KONFIRMASI', cls: 'text-cyan-300 border-cyan-700/80 bg-cyan-950/60' };
                    }
                    if (rel === 'REJECTION_SWEEP_ACTIVE') {
                      return { text: 'REJECTION/SWEEP', cls: 'text-amber-300 border-amber-700/80 bg-amber-950/60' };
                    }
                    return null;
                  };
                  return (
                    <div className="bg-[#090d16] border border-slate-800 rounded overflow-hidden font-mono tabular-nums text-[11px]">
                      <div className="px-4 py-2.5 border-b border-slate-800 bg-[#0d1322] flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="text-cyan-300 font-bold text-xs uppercase">
                            Intel Level Psikologis Eksternal XAU/USD (Auto-Sync &rarr; Meja 7 AI Auditor)
                          </div>
                          <div className="text-[10.5px] text-slate-400">
                            Siklus Otomatis: Startup · Pergantian Sesi · 15m · Pemicu: <strong className="text-slate-200">{triggerLabel}</strong> · Sinkron:{' '}
                            <strong className="text-slate-200">{formatWitaClockShort(psych?.fetchedAt)}</strong>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold border rounded-[2px] ${
                            isFresh
                              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/80'
                              : 'bg-slate-900 text-amber-300 border-amber-800/70'
                          }`}
                        >
                          {psych ? psych.sourceStatus : 'MENUNGGU SYNC'}
                        </span>
                      </div>
                      <div className="px-4 py-2 border-b border-slate-800/80 bg-[#0a101c] flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-300">
                        <span>{psych?.statusMessage || 'Sinkronisasi otomatis level psikologis eksternal berjalan di latar belakang...'}</span>
                        {psych && (
                          <span className="text-slate-400">
                            Segar <strong className="text-emerald-300">{psych.freshCount}</strong> · Basi dibuang{' '}
                            <strong className="text-amber-300">{psych.staleFilteredCount}</strong> · Tertembus{' '}
                            <strong className="text-rose-300">{psych.brokenInvalidatedCount}</strong>
                          </span>
                        )}
                      </div>
                      {isFresh && psych ? (
                        <div className="p-3 grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#070b13]">
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-bold uppercase text-rose-300 border-b border-slate-800 pb-1">
                              Level Kunci Di Atas Spot (${psych.liveSpotPrice.toFixed(2)})
                            </div>
                            {psych.levelsAbove.length > 0 ? (
                              <div className="space-y-1">
                                {psych.levelsAbove.slice(0, 4).map((lvl) => {
                                  const rel = relationBadge(lvl.priceRelation);
                                  return (
                                    <div key={lvl.id} className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px] bg-[#0b1220] border border-slate-800/90 px-2 py-1 rounded-[2px]">
                                      <span className="text-rose-200 font-bold">
                                        ${lvl.price.toFixed(2)}{' '}
                                        <span className="text-slate-400 font-normal">(+${lvl.distanceUsd.toFixed(2)})</span>
                                      </span>
                                      <span className="text-slate-300">{lvl.contextLabel}</span>
                                      <span className="text-slate-500">
                                        {lvl.ageHours == null ? 'baru' : lvl.ageHours <= 1 ? '<1j' : `${lvl.ageHours.toFixed(0)}j`} · {lvl.sourceDomain}
                                      </span>
                                      {rel && (
                                        <span className={`px-1 py-0.2 text-[9.5px] font-bold border rounded-[2px] ${rel.cls}`}>
                                          {rel.text}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="text-[10.5px] text-slate-500">Tidak ada level resistance segar di atas spot saat ini.</div>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-bold uppercase text-emerald-300 border-b border-slate-800 pb-1">
                              Level Kunci Di Bawah Spot (${psych.liveSpotPrice.toFixed(2)})
                            </div>
                            {psych.levelsBelow.length > 0 ? (
                              <div className="space-y-1">
                                {psych.levelsBelow.slice(0, 4).map((lvl) => {
                                  const rel = relationBadge(lvl.priceRelation);
                                  return (
                                    <div key={lvl.id} className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px] bg-[#0b1220] border border-slate-800/90 px-2 py-1 rounded-[2px]">
                                      <span className="text-emerald-200 font-bold">
                                        ${lvl.price.toFixed(2)}{' '}
                                        <span className="text-slate-400 font-normal">(-${lvl.distanceUsd.toFixed(2)})</span>
                                      </span>
                                      <span className="text-slate-300">{lvl.contextLabel}</span>
                                      <span className="text-slate-500">
                                        {lvl.ageHours == null ? 'baru' : lvl.ageHours <= 1 ? '<1j' : `${lvl.ageHours.toFixed(0)}j`} · {lvl.sourceDomain}
                                      </span>
                                      {rel && (
                                        <span className={`px-1 py-0.2 text-[9.5px] font-bold border rounded-[2px] ${rel.cls}`}>
                                          {rel.text}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="text-[10.5px] text-slate-500">Tidak ada level support segar di bawah spot saat ini.</div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="px-4 py-2.5 bg-[#070b13] text-[10.5px] text-slate-400">
                          Fallback aman aktif: Meja 7 menggunakan acuan harga &amp; Market Structure live (tanpa data eksternal basi).
                        </div>
                      )}
                    </div>
                  );
                })()}

                {onResetLedgerKeepLearning && (
                  <div className="p-2.5 bg-[#0a0f18] border border-rose-900/70 rounded flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                    <div className="text-gray-300">
                      <strong className="text-rose-300 uppercase">Reset Jurnal &amp; Buku Kas (PnL = Rp 0):</strong>{' '}
                      Menghapus seluruh trading log &amp; mutasi buku kas di LocalStorage sambil mempertahankan 100% perubahan parameter &amp; pembelajaran Meja 1–7.
                    </div>
                    {confirmingMeja6LedgerReset ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isResettingLedger}
                          onClick={() => {
                            setConfirmingMeja6LedgerReset(false);
                            onResetLedgerKeepLearning();
                          }}
                          className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-[2px] cursor-pointer disabled:opacity-50"
                        >
                          {isResettingLedger ? 'Membersihkan...' : 'Konfirmasi Hapus (PnL 0)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingMeja6LedgerReset(false)}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-gray-200 font-bold rounded-[2px] cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isResettingLedger}
                        onClick={() => setConfirmingMeja6LedgerReset(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-950/70 hover:bg-rose-900/90 text-rose-200 border border-rose-700/80 font-bold rounded-[2px] cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Reset Log &amp; Buku Kas (Simpan Ilmu)</span>
                      </button>
                    )}
                  </div>
                )}

                <JournalPanel
                  trades={trades}
                  onAddTrade={onAddTrade}
                  onUpdateTradeStatus={onUpdateTradeStatus}
                  onDeleteTrade={onDeleteTrade}
                  usdIdrRate={usdIdrRate}
                  livePrice={livePrice}
                  newsIntel={activeNewsIntel}
                  volatilityBars={engine.recentVolatilityBars}
                />
              </div>
            );
          })()}

          {selectedDesk === 7 && (
            <div className="space-y-4">
              {/* Header Status Banner */}
              <div className="p-3 bg-[#091822] border border-cyan-700/70 rounded flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-cyan-300 font-bold text-sm">
                    <Sparkles className="w-4 h-4 text-amber-300" />
                    <span>MEJA 7: AI AUDITOR (SESSION-BASED PARAMETER OPTIMIZER)</span>
                  </div>
                  <div className="text-gray-300 text-xs">
                    Sesi WITA Aktif:{' '}
                    <strong className="text-amber-300">
                      {resolvedSession} ({getSessionTimeRangeLabel(resolvedSession)})
                    </strong>{' '}
                    · Trade Tertutup: <strong className="text-white">{closedTradesCount}</strong> ·{' '}
                    Auto-Audit Berikutnya: <strong className="text-cyan-300">+{remainingTradesToAudit} trade</strong>{' '}
                    (Target #{nextAutoAuditTarget})
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!serverGeminiConfigured || isAuditorWorking}
                    onClick={onForceEvaluate}
                    title={
                      !serverGeminiConfigured
                        ? 'Konfigurasi GEMINI_API_KEY di Settings > Secrets AI Studio terlebih dahulu'
                        : 'Jalankan evaluasi Gemini AI atas 5 trade tertutup terakhir & kirim perintah ke OCO & FLIP'
                    }
                    className={`px-3 py-1.5 border-2 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                      !serverGeminiConfigured || isAuditorWorking
                        ? 'bg-gray-800 text-gray-500 border-gray-700 cursor-not-allowed'
                        : 'bg-cyan-500 hover:bg-cyan-400 text-black border-white shadow-[0_0_12px_rgba(34,211,238,0.45)]'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isAuditorWorking ? 'animate-spin' : ''}`} />
                    <span>{isAuditorWorking ? 'Menganalisis...' : 'Paksa Evaluasi'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isAuditorWorking}
                    onClick={onResetAuditorDefaults}
                    className="px-3 py-1.5 bg-[#1b2236] hover:bg-[#27314d] text-amber-200 border-2 border-amber-500/70 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset ke Default</span>
                  </button>
                </div>
              </div>

              {/* DST GLOBAL SESSION CLOCK STRIP (MEJA 7) */}
              <div className="p-2.5 bg-[#090d16] border border-slate-800 rounded font-mono tabular-nums text-[11px] space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-amber-300 uppercase">
                    Jam Sesi Global Sadar Musim (Asia · London · New York)
                  </span>
                  <span className="text-gray-200">
                    Tokyo <strong>{liveClock.tokyoTimeLabel}</strong> · London <strong>{liveClock.londonTimeLabel}</strong> ({liveClock.londonDstActive ? 'Summer DST' : 'Winter STD'}) · NY <strong>{liveClock.newYorkTimeLabel}</strong> ({liveClock.newYorkDstActive ? 'Summer DST' : 'Winter STD'})
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-gray-400">
                  <span>
                    Jadwal WITA Dinamis: Asia <strong className="text-gray-200">{liveClock.sessionWindowsWita.Asia}</strong> · London <strong className="text-gray-200">{liveClock.sessionWindowsWita.London}</strong> · NewYork <strong className="text-gray-200">{liveClock.sessionWindowsWita.NewYork}</strong>
                  </span>
                  <span>
                    Overlap: <strong className={liveOverlapLabel !== 'NON-OVERLAP' ? 'text-emerald-300' : 'text-slate-400'}>{liveOverlapLabel}</strong> · Mandat Bias Sesi Aktif: <strong className="text-cyan-300">{formatBiasMandateLabel(activeBiasMandate)}</strong>
                  </span>
                </div>
                {liveSessionBiasFilter && (
                  <div className="pt-1.5 mt-1 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-cyan-200">
                      Filter Sesi AI ({liveSessionBiasFilter.mode}):{' '}
                      <strong>{liveSessionBiasFilter.regimeLabel}</strong> ·{' '}
                      {liveSessionBiasFilter.rawBiasMandate} &rarr;{' '}
                      <strong
                        className={
                          liveSessionBiasFilter.filteredBiasMandate === 'HOLD'
                            ? 'text-rose-300'
                            : 'text-emerald-300'
                        }
                      >
                        {liveSessionBiasFilter.filteredBiasMandate}
                      </strong>{' '}
                      (Cocok {liveSessionBiasFilter.structureMatchScore}/100 · Prioritas {liveSessionBiasFilter.prioritizedLeg})
                    </span>
                    <span className="text-gray-400">
                      {liveSessionBiasFilter.prioritizedStructures.slice(0, 3).join(' · ')}
                    </span>
                  </div>
                )}

                {/* Early Ignition M1-M5 & Real-Time Auto-Adapt Live Indicators */}
                {(engine.topDown?.earlyIgnitionActive || engine.topDown?.autoAdaptedFromMandate) && (
                  <div className="pt-1.5 mt-1 border-t border-cyan-900/70 flex flex-wrap items-center gap-2 text-[11px]">
                    {engine.topDown?.earlyIgnitionActive && (
                      <span className="px-2 py-0.5 bg-emerald-950/80 border border-emerald-500/70 text-emerald-200 font-bold rounded-[2px]">
                        EARLY IGNITION M1–M5 AKTIF{engine.topDown.earlyIgnitionReason ? ` · ${engine.topDown.earlyIgnitionReason}` : ''}
                      </span>
                    )}
                    {engine.topDown?.autoAdaptedFromMandate && (
                      <span className="px-2 py-0.5 bg-amber-950/80 border border-amber-500/70 text-amber-200 font-bold rounded-[2px]">
                        AI AUTO-ADAPT ({engine.topDown.autoAdaptedFromMandate} &rarr; {engine.topDown.effectiveBias})
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* BIAS AKTIF (MAKRO H4/H1 + MIKRO M30–M1) & PERSETUJUAN ENTRY REAL-TIME DUAL-TIM AI AUDITOR */}
              {(() => {
                const mm = engine.macroMicroBias ?? engine.topDown?.macroMicroBias;
                const dual = engine.dualTeamEntryApproval;
                if (!mm && !dual) return null;

                const alignMode = mm?.alignmentMode ?? 'NEUTRAL';
                const alignBadgeClass =
                  alignMode === 'ALIGNED'
                    ? 'text-emerald-200 bg-emerald-950/80 border-emerald-500/70'
                    : alignMode === 'MICRO_ACTIVE_LOW_MACRO'
                      ? 'text-cyan-200 bg-cyan-950/80 border-cyan-500/70'
                      : alignMode === 'COUNTER_SELECTIVE'
                        ? 'text-amber-200 bg-amber-950/80 border-amber-500/70'
                        : 'text-slate-300 bg-slate-900/80 border-slate-600/70';
                const alignLabel =
                  alignMode === 'ALIGNED'
                    ? 'SELARAS MAKRO+MIKRO'
                    : alignMode === 'MICRO_ACTIVE_LOW_MACRO'
                      ? 'MIKRO AKTIF · MAKRO RENDAH'
                      : alignMode === 'COUNTER_SELECTIVE'
                        ? `KONFLIK SELEKTIF (+${mm?.selectiveScorePenalty ?? 6})`
                        : 'NETRAL';

                const statusBadge = (status?: 'APPROVED' | 'SELECTIVE_APPROVED' | 'HELD') => {
                  if (status === 'APPROVED') {
                    return {
                      cls: 'text-emerald-200 bg-emerald-950/80 border-emerald-500/70',
                      label: 'APPROVED',
                    };
                  }
                  if (status === 'SELECTIVE_APPROVED') {
                    return {
                      cls: 'text-amber-200 bg-amber-950/80 border-amber-500/70',
                      label: 'SELECTIVE APPROVED',
                    };
                  }
                  return {
                    cls: 'text-rose-200 bg-rose-950/75 border-rose-500/65',
                    label: 'HELD',
                  };
                };

                const ocoDec = dual?.oco;
                const ictDec = dual?.ict;
                const ocoBadge = statusBadge(ocoDec?.status);
                const ictBadge = statusBadge(ictDec?.status);
                const geminiSyncTime = dual?.geminiSyncedAt
                  ? new Date(dual.geminiSyncedAt).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : null;

                const aiBrainOffline =
                  dual?.failClosedActive || dual?.aiBrainStatus === 'OFFLINE_CIRCUIT_OPEN';
                const aiBrainDegraded = !aiBrainOffline && dual?.aiBrainStatus === 'DEGRADED';

                return (
                  <div
                    className={`p-2.5 bg-[#09111f] border rounded font-mono tabular-nums text-[11px] space-y-2 ${
                      aiBrainOffline ? 'border-rose-500/80' : 'border-emerald-800/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-emerald-300 uppercase">
                        Bias Aktif (Data Terbentuk) &amp; Persetujuan Entry Dual-Tim AI Auditor
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="px-1.5 py-0.5 font-bold border rounded-[2px] text-indigo-200 bg-indigo-950/75 border-indigo-500/60">
                          VETO TUNGGAL: MEJA 7
                        </span>
                        {aiBrainOffline ? (
                          <span className="px-1.5 py-0.5 font-bold border rounded-[2px] text-rose-100 bg-rose-950/90 border-rose-500">
                            AI BRAIN OFFLINE · SAFE MODE (NO NEW ENTRY)
                          </span>
                        ) : aiBrainDegraded ? (
                          <span className="px-1.5 py-0.5 font-bold border rounded-[2px] text-amber-100 bg-amber-950/85 border-amber-500/70">
                            AI BRAIN DEGRADED
                          </span>
                        ) : null}
                        <span className={`px-1.5 py-0.5 font-bold border rounded-[2px] ${alignBadgeClass}`}>
                          {alignLabel}
                        </span>
                        <span className="text-slate-400">
                          {geminiSyncTime
                            ? `Sync Gemini ${geminiSyncTime}${dual?.geminiModelUsed ? ` · ${dual.geminiModelUsed}` : ''}`
                            : 'Real-Time Data Aktif · Tanpa Tunggu Tutup H4'}
                        </span>
                      </div>
                    </div>

                    {mm && (
                      <div className="p-2 bg-[#060a12] border border-slate-800 rounded flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-200">
                          <span>
                            Makro H4/H1:{' '}
                            <strong
                              className={
                                mm.macroBias === 'BULLISH'
                                  ? 'text-emerald-300'
                                  : mm.macroBias === 'BEARISH'
                                    ? 'text-rose-300'
                                    : 'text-slate-400'
                              }
                            >
                              {mm.macroBias}
                            </strong>{' '}
                            <span className="text-slate-400">
                              ({mm.macroAdxStrong ? 'Konteks Kuat' : 'Konteks Rendah'})
                            </span>
                          </span>
                          <span className="text-slate-600">|</span>
                          <span>
                            Mikro M30–M1:{' '}
                            <strong
                              className={
                                mm.microBias === 'BULLISH'
                                  ? 'text-emerald-300'
                                  : mm.microBias === 'BEARISH'
                                    ? 'text-rose-300'
                                    : 'text-slate-400'
                              }
                            >
                              {mm.microBias}
                            </strong>{' '}
                            <span className="text-slate-400">
                              ({mm.workingTimeframesAlignedCount}/4 TF · {mm.microMomentumStrong ? 'Kuat' : 'Standby'})
                            </span>
                          </span>
                          <span className="text-slate-600">|</span>
                          <span className={mm.cleanStructureOrPullbackMet ? 'text-emerald-300' : 'text-amber-300'}>
                            Struktur/Pullback: {mm.cleanStructureOrPullbackMet ? 'BERSIH' : 'BELUM BERSIH'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 leading-snug w-full">
                          {mm.summary}
                        </div>
                      </div>
                    )}

                    {dual && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <div className="p-2 bg-[#060a12] border border-slate-800 rounded space-y-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-bold text-sky-300 uppercase">
                              Tim OCO (Independen · 6-TF)
                            </span>
                            <span className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-[2px] ${ocoBadge.cls}`}>
                              {ocoBadge.label}
                              {ocoDec && ocoDec.allowedDirection !== 'NONE' ? ` · ${ocoDec.allowedDirection}` : ''}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-300 leading-snug">
                            <span className="text-cyan-300 font-semibold">{ocoDec?.scoreLabel}</span>
                            {ocoDec?.reason ? <span className="text-slate-300"> · {ocoDec.reason}</span> : null}
                          </div>
                        </div>

                        <div className="p-2 bg-[#060a12] border border-slate-800 rounded space-y-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-bold text-emerald-300 uppercase">
                              Tim ICT (Independen · Ring Squad M15)
                            </span>
                            <span className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-[2px] ${ictBadge.cls}`}>
                              {ictBadge.label}
                              {ictDec && ictDec.allowedDirection !== 'NONE' ? ` · ${ictDec.allowedDirection}` : ''}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-300 leading-snug">
                            <span className="text-cyan-300 font-semibold">{ictDec?.scoreLabel}</span>
                            {ictDec?.reason ? <span className="text-slate-300"> · {ictDec.reason}</span> : null}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* ANTI-DEADLOCK & AUTO-DECAY GUARD (15m · 25% BASELINE) — MEJA 7 + RING SQUAD */}
              {(() => {
                const ad = engine.antiDeadlock;
                const ringGuard = ad?.ringSquadGuard ?? engine.ringSquad?.antiDeadlock;
                const fmtMmSs = (sec: number) => {
                  const s = Math.max(0, Math.floor(sec));
                  const m = Math.floor(s / 60);
                  const r = s % 60;
                  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
                };
                const mandateStatus = ad?.mandateGuard.status ?? 'CLEAR';
                const mandateBadgeClass =
                  mandateStatus === 'BLOCKED_COUNTING'
                    ? 'text-amber-200 bg-amber-950/80 border-amber-500/70'
                    : mandateStatus === 'AUTO_DOWNGRADED'
                      ? 'text-cyan-200 bg-cyan-950/80 border-cyan-500/70'
                      : 'text-emerald-200 bg-emerald-950/70 border-emerald-500/60';
                const mandateLabel =
                  mandateStatus === 'BLOCKED_COUNTING'
                    ? `TERBLOKIR ${fmtMmSs(ad?.mandateGuard.blockedElapsedSec ?? 0)} / ${fmtMmSs(ad?.mandateGuard.thresholdSec ?? 900)}`
                    : mandateStatus === 'AUTO_DOWNGRADED'
                      ? 'AUTO-DOWNGRADE → AUTO_6TF'
                      : 'AMAN · BEBAS DEADLOCK';

                const decayStatus = ad?.ocoAutoDecay.status ?? 'AT_BASELINE';
                const decayRemainingSec = Math.max(
                  0,
                  (ad?.ocoAutoDecay.intervalSec ?? 900) - (ad?.ocoAutoDecay.idleElapsedSec ?? 0)
                );
                const decayBadgeClass =
                  decayStatus === 'AT_BASELINE'
                    ? 'text-emerald-200 bg-emerald-950/70 border-emerald-500/60'
                    : decayStatus === 'DECAYING'
                      ? 'text-cyan-200 bg-cyan-950/80 border-cyan-500/70'
                      : 'text-amber-200 bg-amber-950/80 border-amber-500/70';
                const decayLabel =
                  decayStatus === 'AT_BASELINE'
                    ? 'BASELINE DEFAULT'
                    : decayStatus === 'DECAYING'
                      ? `DECAYING #${ad?.ocoAutoDecay.totalDecaySteps ?? 0} · NEXT ${fmtMmSs(decayRemainingSec)}`
                      : `KETAT (${ad?.ocoAutoDecay.tightParamCount ?? 0}) · -25% DLM ${fmtMmSs(decayRemainingSec)}`;

                const ringBoost = ringGuard?.adaptiveMinScoreBoost ?? engine.ringSquad?.adaptiveMinScoreBoost ?? 0;
                const ringDecayRemSec = Math.max(
                  0,
                  (ringGuard?.boostDecayIntervalSec ?? 900) - (ringGuard?.boostIdleElapsedSec ?? 0)
                );
                const ringExhausted =
                  (engine.ringSquad?.momentumExhaustion?.status ?? ringGuard?.momentumExhaustionStatus) ===
                  'MOMENTUM_EXHAUSTED';
                const ringExhaustedDir =
                  engine.ringSquad?.momentumExhaustion?.exhaustedDirection ??
                  ringGuard?.momentumExhaustionDirection ??
                  null;
                const ringBadgeClass = ringExhausted
                  ? 'text-amber-200 bg-amber-950/85 border-amber-500/80'
                  : ringGuard?.decoupledFromOcoLock
                    ? 'text-cyan-200 bg-cyan-950/80 border-cyan-500/70'
                    : ringBoost > 0
                      ? 'text-amber-200 bg-amber-950/80 border-amber-500/70'
                      : 'text-emerald-200 bg-emerald-950/70 border-emerald-500/60';
                const ringLabel = ringExhausted
                  ? `MOMENTUM_EXHAUSTED (${ringExhaustedDir ?? 'M15'})`
                  : ringGuard?.decoupledFromOcoLock
                    ? 'BEBAS LOCK OCO (M15 AKTIF)'
                    : ringBoost > 0
                      ? `BOOST +${ringBoost} · -25% DLM ${fmtMmSs(ringDecayRemSec)}`
                      : 'BASELINE · M15 INDEPENDEN';

                return (
                  <div className="p-2.5 bg-[#090f1c] border border-cyan-800/70 rounded font-mono tabular-nums text-[11px] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-cyan-300 uppercase">
                        Anti-Deadlock &amp; Auto-Decay Guard (15m · -25% ke Baseline)
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Mandat 1-arah terblokir &ge; 15m &rarr; AUTO_6TF · Threshold ketat sepi entry &rarr; longgar -25%/15m otomatis
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      <div className="p-2 bg-[#060a12] border border-slate-800 rounded space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10px] font-bold text-slate-300 uppercase">1. Mandat Bias Guard</span>
                          <span className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-[2px] ${mandateBadgeClass}`}>
                            {mandateLabel}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-300 leading-snug">
                          Aktif: <strong className="text-cyan-300">{formatBiasMandateLabel(ad?.mandateGuard.currentMandate ?? activeBiasMandate)}</strong>
                          {ad?.mandateGuard.blockReason ? (
                            <span className="text-amber-300"> · {ad.mandateGuard.blockReason}</span>
                          ) : ad?.mandateGuard.lastDowngradeSummary ? (
                            <span className="text-cyan-200"> · {ad.mandateGuard.lastDowngradeSummary}</span>
                          ) : (
                            <span className="text-slate-400"> · Pre-lock zona lawan/sweep aktif</span>
                          )}
                        </div>
                      </div>

                      <div className="p-2 bg-[#060a12] border border-slate-800 rounded space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10px] font-bold text-slate-300 uppercase">2. Auto-Decay OCO</span>
                          <span className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-[2px] ${decayBadgeClass}`}>
                            {decayLabel}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-300 leading-snug">
                          {ad && ad.ocoAutoDecay.tightParamLabels.length > 0 ? (
                            <span className="text-amber-200">
                              Ketat: {ad.ocoAutoDecay.tightParamLabels.slice(0, 4).join(', ')}
                            </span>
                          ) : ad?.ocoAutoDecay.lastDecaySummary ? (
                            <span className="text-cyan-200">{ad.ocoAutoDecay.lastDecaySummary}</span>
                          ) : (
                            <span className="text-emerald-300">
                              Semua threshold 6-TF (minScore, ADX, DI_Diff) sudah optimal di baseline.
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-2 bg-[#060a12] border border-slate-800 rounded space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10px] font-bold text-slate-300 uppercase">3. ICT-DMS Ring Squad</span>
                          <span className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-[2px] ${ringBadgeClass}`}>
                            {ringLabel}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-300 leading-snug">
                          {ringExhausted ? (
                            <span className="text-amber-200">
                              {engine.ringSquad?.momentumExhaustion?.summary ??
                                ringGuard?.momentumExhaustionSummary ??
                                `Tahan entry baru ${ringExhaustedDir ?? ''} · setup lawan valid tetap diizinkan · Auto-Release 15m`}
                            </span>
                          ) : ringGuard?.bypassedOcoConstraint ? (
                            <span className="text-cyan-200">{ringGuard.bypassedOcoConstraint}</span>
                          ) : (
                            <span>
                              {ringGuard?.summary ??
                                `Sesi ${resolvedSession} · Boost +${ringBoost} pts · M15 bebas lock 1-arah OCO saat ATR aman`}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* READ-ONLY STATUS: LAPORAN INTEL LEVEL PSIKOLOGIS EKSTERNAL (MEJA 6 -> MEJA 7 AI AUDITOR · ANTI-BUMERANG MOMENTUM) */}
              {(() => {
                const psych = (newsIntel ?? engine.newsIntel)?.psychLevelIntel ?? null;
                const isFresh = psych?.sourceStatus === 'EXTERNAL_FRESH';
                const syncTimeText = (() => {
                  if (!psych?.fetchedAt) return 'Menunggu sync';
                  const ms = Date.parse(psych.fetchedAt);
                  if (!Number.isFinite(ms)) return '-';
                  return (
                    new Intl.DateTimeFormat('id-ID', {
                      timeZone: 'Asia/Makassar',
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    }).format(new Date(ms)) + ' WITA'
                  );
                })();
                const postureMeta = (() => {
                  switch (psych?.momentumPosture) {
                    case 'BREAKOUT_CONFIRMATION_SUPPORT':
                      return {
                        label: 'BREAKOUT KONFIRMASI',
                        cls: 'bg-cyan-950/70 text-cyan-300 border-cyan-700/80',
                      };
                    case 'REJECTION_SWEEP_RISK':
                      return {
                        label: 'WASPADA REJECTION/SWEEP',
                        cls: 'bg-amber-950/70 text-amber-300 border-amber-700/80',
                      };
                    case 'MOMENTUM_ALLOW_CAUTION':
                      return {
                        label: 'MOMENTUM IZIN + WASPADA',
                        cls: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/80',
                      };
                    default:
                      return {
                        label: 'FALLBACK STRUKTUR LIVE',
                        cls: 'bg-slate-900 text-slate-300 border-slate-700',
                      };
                  }
                })();
                return (
                  <div className="p-2.5 bg-[#07101c] border border-sky-800/60 rounded font-mono tabular-nums text-[11px] space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-sky-300 uppercase">
                        Laporan Intel Level Psikologis Eksternal (Meja 6 &rarr; Meja 7 · Anti-Bumerang)
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-[2px] ${
                            isFresh
                              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/80'
                              : 'bg-slate-900 text-amber-300 border-amber-800/70'
                          }`}
                        >
                          {psych ? psych.sourceStatus : 'NO_FRESH_EXTERNAL_INTEL'}
                        </span>
                        <span className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-[2px] ${postureMeta.cls}`}>
                          {postureMeta.label}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-300">
                      <span>
                        Terdekat Atas:{' '}
                        <strong className="text-rose-300">
                          {psych?.nearestAbove
                            ? `$${psych.nearestAbove.price.toFixed(2)} (+$${psych.nearestAbove.distanceUsd.toFixed(2)} · ${psych.nearestAbove.contextLabel})`
                            : '-'}
                        </strong>
                      </span>
                      <span>
                        Terdekat Bawah:{' '}
                        <strong className="text-emerald-300">
                          {psych?.nearestBelow
                            ? `$${psych.nearestBelow.price.toFixed(2)} (-$${psych.nearestBelow.distanceUsd.toFixed(2)} · ${psych.nearestBelow.contextLabel})`
                            : '-'}
                        </strong>
                      </span>
                      <span className="text-slate-400">
                        Sync: <strong className="text-slate-200">{syncTimeText}</strong>
                        {psych ? ` · Saring ${psych.staleFilteredCount} basi / ${psych.brokenInvalidatedCount} tertembus` : ''}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-sky-100/90 leading-snug">
                      {psych?.auditorAdvisorySummary ||
                        'Menunggu laporan otomatis Meja 6; sementara memakai acuan harga & Market Structure live (tanpa VETO level basi).'}
                    </div>
                  </div>
                );
              })()}

              {/* LOCALSTORAGE PERMANENT ADX SYNC & CROSS-DESK XAUUSD LEARNING PROFILE */}
              <div className="p-2.5 bg-[#07111b] border border-emerald-800/60 rounded font-mono tabular-nums text-[11px] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-emerald-300 uppercase">
                    Persistensi LocalStorage ADX Multi-TF &amp; Profil Pembelajaran XAUUSD (Meja 1–7)
                  </span>
                  <span className="text-emerald-300 font-bold">
                    {`💾 SAVED LOCALLY (FIREFOX)${lastLocalSavedAt ? ` · ${new Date(lastLocalSavedAt).toLocaleTimeString('id-ID')}` : ''}`}
                  </span>
                </div>
                {crossDeskLearning && (crossDeskLearning.totalClosedTrades ?? 0) > 0 ? (() => {
                  const safeNum = (v: unknown, fb = 0) => {
                    const n = Number(v);
                    return Number.isFinite(n) ? n : fb;
                  };
                  const calcWr = (stats: any) => {
                    if (stats && Number.isFinite(Number(stats.winRatePct))) return Number(stats.winRatePct);
                    const tot = safeNum(stats?.total);
                    const w = safeNum(stats?.wins);
                    return tot > 0 ? Math.round((w / tot) * 100) : 0;
                  };
                  const totalWr = Number.isFinite(Number(crossDeskLearning.winRatePct))
                    ? Number(crossDeskLearning.winRatePct)
                    : safeNum(crossDeskLearning.overallWinRatePct);
                  const pfVal = safeNum(crossDeskLearning.profitFactor);
                  const expIdr = safeNum(crossDeskLearning.expectancyIdr);
                  const ocoWr = calcWr(crossDeskLearning.byEngine?.OCO ?? crossDeskLearning.ocoStats);
                  const flipWr = calcWr(crossDeskLearning.byEngine?.FLIP ?? crossDeskLearning.flipStats);
                  const buyWr = calcWr(crossDeskLearning.bySide?.BUY ?? crossDeskLearning.buyStats);
                  const sellWr = calcWr(crossDeskLearning.bySide?.SELL ?? crossDeskLearning.sellStats);
                  const sessMap = crossDeskLearning.bySession ?? crossDeskLearning.sessionPerf;
                  const guidanceText =
                    crossDeskLearning.adaptiveGuidance ||
                    [crossDeskLearning.dominantWinEdge, crossDeskLearning.dominantLossPattern]
                      .filter(Boolean)
                      .join(' · ');

                  return (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-y border-slate-800/80 py-1.5 text-[10.5px]">
                        <div>
                          <div className="text-slate-400 uppercase">Sampel Lokal</div>
                          <div className="text-white font-bold">
                            {crossDeskLearning.totalClosedTrades} Trade · WR {totalWr}%
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 uppercase">Expectancy / Trade</div>
                          <div className={expIdr >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                            {formatSignedRupiah(expIdr)} (PF {pfVal.toFixed(2)})
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 uppercase">OCO vs FLIP WR</div>
                          <div className="text-cyan-300 font-bold">
                            OCO {ocoWr}% · FLIP {flipWr}%
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 uppercase">BUY vs SELL WR</div>
                          <div className="text-gray-200 font-bold">
                            BUY {buyWr}% · SELL {sellWr}%
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[10.5px]">
                        {(['Asia', 'London', 'NewYork'] as TradingSessionKey[]).map((sk) => {
                          const st = sessMap?.[sk];
                          if (!st) return null;
                          const stNet = safeNum(st.netPnlIdr);
                          return (
                            <div key={sk} className="px-2 py-1 bg-[#050b12] border border-slate-800 rounded">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-amber-300">{sk}</span>
                                <span className={stNet >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                                  WR {safeNum(st.winRatePct)}% ({safeNum(st.wins)}W/{safeNum(st.losses)}L/{safeNum(st.be)}BE)
                                </span>
                              </div>
                              <div className="text-gray-400 text-[10px]">
                                Net {formatSignedRupiah(stNet)} · {safeNum(st.total)} trade
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {guidanceText && (
                        <div className="text-cyan-200 text-[10.5px] leading-snug">
                          <strong className="text-cyan-400">ARAHAN PEMBELAJARAN XAUUSD:</strong>{' '}
                          {guidanceText}
                        </div>
                      )}
                    </>
                  );
                })() : (
                  <div className="text-gray-400 text-[10.5px]">
                    Profil pembelajaran aktif otomatis terakumulasi dari setiap trade XAUUSD baru di LocalStorage (hingga 100 trade tertutup terbaru). Parameter ADX multi-TF per sesi &amp; Playbook Meja 1–6 tetap tersimpan permanen di perangkat ini.
                  </div>
                )}
              </div>

              {/* MARKET STRUCTURE SUMMARY STRIP FOR AI AUDITOR (MEJA 7) */}
              {liveMarketStructure && (
                <div className="p-2.5 bg-[#090d16] border border-slate-800 rounded space-y-1.5 font-mono tabular-nums text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-cyan-300 uppercase">
                      Konteks Market Structure AI Indicator (HH/HL/LH/LL · BOS/CHoCH · SBR/RBS/RBR)
                    </span>
                    <span className="text-gray-300">
                      Bias Struktur:{' '}
                      <strong
                        className={
                          liveMarketStructure.structureBias === 'BULLISH'
                            ? 'text-emerald-300'
                            : liveMarketStructure.structureBias === 'BEARISH'
                              ? 'text-rose-300'
                              : 'text-slate-300'
                        }
                      >
                        {liveMarketStructure.structureBias}
                      </strong>{' '}
                      ·{' '}
                      <strong
                        className={
                          liveMarketStructure.confluenceStatus === 'STRONG_CONFLUENCE'
                            ? 'text-emerald-300'
                            : liveMarketStructure.confluenceStatus === 'COUNTER_ZONE_WARNING'
                              ? 'text-rose-300'
                              : 'text-amber-300'
                        }
                      >
                        {liveMarketStructure.confluenceStatus}
                      </strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-gray-400">
                    <span>
                      H1 <strong className="text-gray-200">{liveMarketStructure.timeframes?.H1?.swingSequence ?? '—'}</strong> ({liveMarketStructure.timeframes?.H1?.trendStructure ?? '—'}) · M15 <strong className="text-gray-200">{liveMarketStructure.timeframes?.M15?.swingSequence ?? '—'}</strong> ({liveMarketStructure.timeframes?.M15?.trendStructure ?? '—'}) · M5 <strong className="text-gray-200">{liveMarketStructure.timeframes?.M5?.swingSequence ?? '—'}</strong> · M1 <strong className="text-gray-200">{liveMarketStructure.timeframes?.M1?.swingSequence ?? '—'}</strong>
                    </span>
                    <span>
                      Demand:{' '}
                      <strong className="text-emerald-300">
                        {liveMarketStructure.nearestDemandZone
                          ? `${liveMarketStructure.nearestDemandZone.kind} ${liveMarketStructure.nearestDemandZone.timeframe} $${Number(liveMarketStructure.nearestDemandZone.zoneLow ?? 0).toFixed(2)}–$${Number(liveMarketStructure.nearestDemandZone.zoneHigh ?? 0).toFixed(2)}`
                          : '—'}
                      </strong>{' '}
                      · Supply:{' '}
                      <strong className="text-rose-300">
                        {liveMarketStructure.nearestSupplyZone
                          ? `${liveMarketStructure.nearestSupplyZone.kind} ${liveMarketStructure.nearestSupplyZone.timeframe} $${Number(liveMarketStructure.nearestSupplyZone.zoneLow ?? 0).toFixed(2)}–$${Number(liveMarketStructure.nearestSupplyZone.zoneHigh ?? 0).toFixed(2)}`
                          : '—'}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* ANALISA ATR & VOLATILITY PER SESI × SINERGI ADX/DMS + HAK VETO FLIP (MEJA 7) */}
              {liveAtrSynergy && (
                <div className="p-3 bg-[#08101c] border border-slate-700/80 rounded space-y-3 font-mono tabular-nums text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-bold text-sky-300 uppercase tracking-wide">
                        <Activity className="w-3.5 h-3.5 text-sky-400" />
                        <span>ANALISA ATR &amp; VOLATILITY SESI × SINERGI ADX/DMS</span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Profil Aktif: <strong className="text-slate-100">{liveAtrSynergy.activeProfileLabel}</strong> · Auto-Rule tersinkron ke OCO, SL Adaptif &amp; Gerbang VETO Meja 4
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          liveAtrSynergy.blocksNewEntry
                            ? 'text-rose-300'
                            : liveAtrSynergy.synergyPosture === 'SYNERGY_OPTIMAL'
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                        }`}
                      >
                        {liveAtrSynergy.synergyLabel}
                      </span>
                      {onResyncAtrRules && (
                        <button
                          type="button"
                          onClick={onResyncAtrRules}
                          disabled={isResyncingAtrRules}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-[#122036] hover:bg-[#192b47] disabled:opacity-50 border border-sky-700/70 rounded-[3px] text-[10px] font-semibold text-sky-200 cursor-pointer transition-colors"
                        >
                          <RefreshCw className={`w-3 h-3 ${isResyncingAtrRules ? 'animate-spin' : ''}`} />
                          <span>{isResyncingAtrRules ? 'Sinkron...' : 'Sinkronkan Rule Sesi'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Live ATR & Synergy KPI Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 border-b border-slate-800/90 pb-2.5 text-[10.5px]">
                    <div>
                      <div className="text-slate-400 uppercase text-[9.5px]">ATR Live (M15 · M5 · M1)</div>
                      <div className="text-slate-100 font-bold mt-0.5">
                        ${liveAtrSynergy.atrM15.toFixed(2)}{' '}
                        <span className="text-slate-400 font-normal">
                          · ${liveAtrSynergy.atrM5.toFixed(2)} · ${liveAtrSynergy.atrM1.toFixed(2)}
                        </span>
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        {liveAtrSynergy.atrVsSessionBaseline.toFixed(2)}x baseline sesi
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 uppercase text-[9.5px]">Spike &amp; Spread</div>
                      <div
                        className={`font-bold mt-0.5 ${
                          liveAtrSynergy.recentMaxSpikeRatio >= liveAtrSynergy.activeRule.maxSpikeRatio
                            ? 'text-rose-300'
                            : liveAtrSynergy.recentMaxSpikeRatio >= 1.55
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                        }`}
                      >
                        {liveAtrSynergy.recentMaxSpikeRatio.toFixed(2)}x{' '}
                        <span className="text-slate-400 font-normal">
                          · Spread Tetap $0.22
                        </span>
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        {liveAtrSynergy.spikeBarCount} bar spike (3-bar) · Avg ${liveAtrSynergy.recentAvgRangeUsd.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 uppercase text-[9.5px]">Rezim Volatility</div>
                      <div
                        className={`font-bold mt-0.5 ${
                          liveAtrSynergy.volatilityRegime === 'EXTREME_SPIKE'
                            ? 'text-rose-300'
                            : liveAtrSynergy.volatilityRegime === 'DEAD_CALM'
                              ? 'text-amber-300'
                              : liveAtrSynergy.volatilityRegime === 'EXPANDING_TREND'
                                ? 'text-sky-300'
                                : 'text-emerald-300'
                        }`}
                      >
                        {liveAtrSynergy.volatilityRegimeLabel}
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        Aman ${liveAtrSynergy.activeRule.minSafeAtrM15.toFixed(2)}–${liveAtrSynergy.activeRule.maxSafeAtrM15.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 uppercase text-[9.5px]">Sinergi ADX/DMS 6-TF</div>
                      <div className="text-slate-100 font-bold mt-0.5">
                        {liveAtrSynergy.adxMomentumPhase}{' '}
                        <span className="text-sky-300">· ADX {liveAtrSynergy.adxBlended6Tf.toFixed(1)}</span>
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        Bias {effectiveBias} · Skor {liveTopDown?.totalScore ?? 0}/100
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 uppercase text-[9.5px]">Kalibrasi Engine Aktif</div>
                      <div className="font-bold mt-0.5 text-slate-100">
                        OCO <span className="text-sky-300">{liveAtrSynergy.appliedOcoMult.toFixed(2)}x</span> · SL{' '}
                        <span className="text-amber-300">{liveAtrSynergy.appliedSlMult.toFixed(2)}x</span>
                      </div>
                      <div
                        className={`text-[9.5px] font-bold ${
                          liveAtrSynergy.blocksNewEntry ? 'text-rose-300' : 'text-emerald-300'
                        }`}
                      >
                        {liveAtrSynergy.blocksNewEntry ? 'ENTRY DITAHAN (EKSTREM)' : 'ENTRY DIIZINKAN'}
                      </div>
                    </div>
                  </div>

                  {/* Tactical Advice Line */}
                  <div
                    className={`px-2.5 py-1.5 rounded border text-[10.5px] leading-snug ${
                      liveAtrSynergy.blocksNewEntry
                        ? 'bg-rose-950/45 border-rose-500/70 text-rose-100'
                        : 'bg-[#0b1526] border-slate-700/70 text-slate-200'
                    }`}
                  >
                    <strong className={liveAtrSynergy.blocksNewEntry ? 'text-rose-300' : 'text-sky-300'}>
                      SARAN SINERGI ATR × ADX:
                    </strong>{' '}
                    {liveAtrSynergy.blocksNewEntry ? liveAtrSynergy.blockReason : liveAtrSynergy.tacticalAdvice}
                  </div>

                  {/* Active Meja 5 Analyst Report Received by AI Indicator (Sole VETO Authority) */}
                  {liveAtrSynergy.meja5AtrGuard && (
                    <div className="px-2.5 py-2 rounded border border-slate-700/80 bg-[#091322] font-mono tabular-nums text-[10.5px] space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-cyan-300">
                          LAPORAN ANALISA MEJA 5 → AI INDIKATOR ({liveAtrSynergy.meja5AtrGuard.guardTier === 'BLOKIR' ? 'DARURAT' : liveAtrSynergy.meja5AtrGuard.guardTier === 'WASPADA' ? 'WASPADA/CATATAN' : 'NORMAL'})
                        </span>
                        <span className="text-slate-300">
                          ATR ${liveAtrSynergy.meja5AtrGuard.liveAtrM15.toFixed(2)} / Batas Darurat ${liveAtrSynergy.meja5AtrGuard.adaptiveCeilingUsd.toFixed(2)} · Rolling {liveAtrSynergy.meja5AtrGuard.rollingRatio.toFixed(2)}x · {liveAtrSynergy.meja5AtrGuard.sessionKey}
                        </span>
                      </div>
                      <div className="text-slate-300">
                        <strong className="text-sky-300">OCO:</strong> {liveAtrSynergy.meja5AtrGuard.ocoAdjustment.summary}
                      </div>
                      <div className="text-slate-300">
                        <strong className="text-emerald-300">ICT-DMS Ring Squad:</strong> {liveAtrSynergy.meja5AtrGuard.ringSquadAdjustment.summary}
                      </div>
                    </div>
                  )}

                  {/* Auto-Generated 4-Session ATR & Volatility Rulebook Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[10px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400 uppercase">
                          <th className="py-1.5 pr-2 font-semibold">Sesi &amp; Jam WITA</th>
                          <th className="py-1.5 px-2 font-semibold">ATR M15 Aman</th>
                          <th className="py-1.5 px-2 font-semibold">Hard Spike</th>
                          <th className="py-1.5 px-2 font-semibold">Max Spike</th>
                          <th className="py-1.5 px-2 font-semibold">Auto OCO / SL</th>
                          <th className="py-1.5 px-2 font-semibold">Ambang VETO</th>
                          <th className="py-1.5 pl-2 font-semibold text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {(['Asia', 'London', 'Overlap', 'NewYork'] as const).map((key) => {
                          const rule = liveAtrSynergy.sessionRules[key];
                          if (!rule) return null;
                          return (
                            <tr
                              key={key}
                              className={
                                rule.isActiveNow
                                  ? 'bg-sky-950/35 text-slate-100'
                                  : 'text-slate-300'
                              }
                            >
                              <td className="py-1.5 pr-2">
                                <span className={rule.isActiveNow ? 'font-bold text-sky-300' : 'font-semibold text-slate-200'}>
                                  {key}
                                </span>{' '}
                                <span className="text-slate-400">· {rule.witaWindow}</span>
                              </td>
                              <td className="py-1.5 px-2">
                                ${rule.minSafeAtrM15.toFixed(2)}–${rule.maxSafeAtrM15.toFixed(2)}
                              </td>
                              <td className="py-1.5 px-2 text-rose-300">≥${rule.hardSpikeAtrM15.toFixed(2)}</td>
                              <td className="py-1.5 px-2">{rule.maxSpikeRatio.toFixed(2)}x</td>
                              <td className="py-1.5 px-2">
                                {rule.ocoDistanceMult.toFixed(2)}x / {rule.slScaleMult.toFixed(2)}x
                              </td>
                              <td className="py-1.5 px-2 text-amber-300">≥{rule.flipVetoThreshold}/100</td>
                              <td className="py-1.5 pl-2 text-right font-bold">
                                {rule.isActiveNow ? (
                                  <span className="text-sky-300">AKTIF SYNC</span>
                                ) : (
                                  <span className="text-slate-500">SIAGA</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* AI Indicator FLIP VETO Gate Monitor & History (Meja 7 -> Meja 4) */}
                  {(() => {
                    const liveVeto = liveDownTopFlip?.proactiveScout?.vetoAssessment ?? null;
                    const vetoActiveNow = Boolean(
                      liveDownTopFlip?.proactiveScout?.auditorVerdict === 'REJECTED_DANGEROUS_FLIP' ||
                        liveVeto?.isVetoed
                    );
                    return (
                      <div className="pt-2 border-t border-slate-800 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <ShieldCheck className={`w-3.5 h-3.5 ${vetoActiveNow ? 'text-rose-400' : 'text-emerald-400'}`} />
                            <span className="font-bold text-slate-100 uppercase">
                              HAK VETO MEJA 7 TERHADAP MEJA 4 FLIP
                            </span>
                            <span className="text-slate-400">
                              · Total VETO: <strong className="text-rose-300">{teamTelemetry.meja4.flipVetoedByAi ?? liveRecentVetoes.length}x</strong>
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-bold uppercase ${
                                vetoActiveNow ? 'text-rose-300' : 'text-emerald-300'
                              }`}
                            >
                              {vetoActiveNow
                                ? `VETO AKTIF (${liveVeto?.dangerScore ?? 0}/${liveVeto?.vetoThreshold ?? 60})`
                                : liveVeto
                                  ? `AUDIT AMAN (${liveVeto.dangerScore}/${liveVeto.vetoThreshold})`
                                  : 'SIAGA AUDIT 3-PILAR'}
                            </span>
                            {onClearFlipVetoes && liveRecentVetoes.length > 0 && (
                              <button
                                type="button"
                                onClick={onClearFlipVetoes}
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#121926] hover:bg-[#1a2436] border border-slate-700 rounded-[3px] text-[10px] text-slate-300 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Reset Log VETO</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {liveVeto && liveVeto.pillars && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
                            <div className="px-2.5 py-1.5 bg-[#0b1322] border border-slate-800 rounded flex items-center justify-between">
                              <span className="text-slate-400">Pilar 1 · ATR/Volatility</span>
                              <strong className={(liveVeto.pillars.atrVolatilityRisk ?? 0) >= 64 ? 'text-rose-300' : (liveVeto.pillars.atrVolatilityRisk ?? 0) >= 45 ? 'text-amber-300' : 'text-emerald-300'}>
                                {liveVeto.pillars.atrVolatilityRisk ?? 0}/100
                              </strong>
                            </div>
                            <div className="px-2.5 py-1.5 bg-[#0b1322] border border-slate-800 rounded flex items-center justify-between">
                              <span className="text-slate-400">Pilar 2 · Lawan ADX/DMS</span>
                              <strong className={(liveVeto.pillars.counterAdxDmsRisk ?? 0) >= 64 ? 'text-rose-300' : (liveVeto.pillars.counterAdxDmsRisk ?? 0) >= 45 ? 'text-amber-300' : 'text-emerald-300'}>
                                {liveVeto.pillars.counterAdxDmsRisk ?? 0}/100
                              </strong>
                            </div>
                            <div className="px-2.5 py-1.5 bg-[#0b1322] border border-slate-800 rounded flex items-center justify-between">
                              <span className="text-slate-400">Pilar 3 · Filter Sesi</span>
                              <strong className={(liveVeto.pillars.sessionRisk ?? 0) >= 64 ? 'text-rose-300' : (liveVeto.pillars.sessionRisk ?? 0) >= 45 ? 'text-amber-300' : 'text-emerald-300'}>
                                {liveVeto.pillars.sessionRisk ?? 0}/100
                              </strong>
                            </div>
                          </div>
                        )}

                        {liveRecentVetoes.length > 0 ? (
                          <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                            {liveRecentVetoes.slice(0, 6).map((v) => (
                              <div
                                key={v.id}
                                className="px-2.5 py-1.5 bg-rose-950/25 border border-rose-800/50 rounded flex flex-wrap items-center justify-between gap-2 text-[10px]"
                              >
                                <div className="text-slate-200">
                                  <strong className="text-rose-300">VETO FLIP {v.proposedDirection}</strong>{' '}
                                  <span className="text-slate-400">
                                    · {v.sessionProfile} · Bahaya {v.dangerScore ?? 0}/{v.vetoThreshold ?? 60} · ATR ${Number(v.atrM15 ?? 0).toFixed(2)} ({Number(v.spikeRatio ?? 0).toFixed(2)}x)
                                  </span>
                                  <div className="text-rose-200/90 mt-0.5">{v.reasons?.[0] || v.shortHeadline}</div>
                                </div>
                                <span className="text-slate-400 shrink-0">
                                  {v.timestamp
                                    ? new Date(v.timestamp).toLocaleTimeString('id-ID', {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        second: '2-digit',
                                      })
                                    : '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-400">
                            Belum ada sinyal Meja 4 FLIP yang di-VETO pada sesi ini. AI Indikator otomatis memblokir OCO jika skor bahaya 3-pilar ≥ {liveAtrSynergy.activeRule?.flipVetoThreshold ?? 60} atau pemicu ekstrem aktif.
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* AI INDICATOR ADVANCED PURE ADX/DMS SUITE: 6-PILLAR SHARP BRIEF, PULLBACK/TP, LIQUIDITY SWEEP, COMPLIANCE MATRIX & MEETING MINUTES */}
              {(liveSharpBrief || livePullback || liveSweep || liveCompliance || liveMeeting) && (
                <div className="space-y-2.5 font-mono tabular-nums text-[11px]">
                  {/* 0. Sintesis Tajam AI Indicator (6 Pilar Pure ADX/DMS + Market Structure) */}
                  {liveSharpBrief && (
                    <div className="p-2.5 bg-[#08101c] border border-cyan-800/70 rounded space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-cyan-300 uppercase">
                          Sintesis Tajam AI Indicator (6 Pilar Pure ADX/DMS + Struktur)
                        </span>
                        <span
                          className={`font-bold ${
                            liveSharpBrief.tacticalPosture === 'ATTACK_A_PLUS'
                              ? 'text-emerald-300'
                              : liveSharpBrief.tacticalPosture === 'PROTECT_PROFIT'
                                ? 'text-rose-300'
                                : liveSharpBrief.tacticalPosture === 'FLIP_STANDBY'
                                  ? 'text-amber-300'
                                  : liveSharpBrief.tacticalPosture === 'PRECISION_ENTRY'
                                    ? 'text-cyan-300'
                                    : 'text-slate-300'
                          }`}
                        >
                          {liveSharpBrief.postureLabel} · KONVIKSI {liveSharpBrief.convictionScore}/100
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 border-y border-slate-800/90 py-1.5 text-[10px]">
                        <div>
                          <div className="text-slate-400 uppercase">Top-Down 6TF</div>
                          <div className={liveSharpBrief.pillarScores.topDown >= 70 ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                            {liveSharpBrief.pillarScores.topDown}/100
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 uppercase">Struktur</div>
                          <div className={liveSharpBrief.pillarScores.structure >= 70 ? 'text-emerald-300 font-bold' : liveSharpBrief.pillarScores.structure < 45 ? 'text-rose-300 font-bold' : 'text-amber-300 font-bold'}>
                            {liveSharpBrief.pillarScores.structure}/100
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 uppercase">Sesi DST</div>
                          <div className={liveSharpBrief.pillarScores.sessionMatch >= 70 ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                            {liveSharpBrief.pillarScores.sessionMatch}/100
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 uppercase">Sehat Tren</div>
                          <div className={liveSharpBrief.pillarScores.momentumHealth >= 62 ? 'text-emerald-300 font-bold' : liveSharpBrief.pillarScores.momentumHealth < 45 ? 'text-rose-300 font-bold' : 'text-amber-300 font-bold'}>
                            {liveSharpBrief.pillarScores.momentumHealth}/100
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 uppercase">Sweep</div>
                          <div className={liveSharpBrief.pillarScores.sweepAlignment >= 65 ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                            {liveSharpBrief.pillarScores.sweepAlignment}/100
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 uppercase">Siap FLIP</div>
                          <div className={liveSharpBrief.pillarScores.flipReadiness >= 70 ? 'text-cyan-300 font-bold' : 'text-slate-300 font-bold'}>
                            {liveSharpBrief.pillarScores.flipReadiness}/100
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px] leading-snug">
                        <div className="text-emerald-200/90">
                          <span className="text-slate-400">Keunggulan:</span> {liveSharpBrief.primaryEdge}
                        </div>
                        <div className="text-amber-200/90">
                          <span className="text-slate-400">Risiko Utama:</span> {liveSharpBrief.primaryRisk}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300 border-t border-slate-800/80 pt-1">
                        <span>
                          Batas Invalidasi:{' '}
                          <strong className={liveSharpBrief.protectedLevelBreached ? 'text-rose-300' : 'text-cyan-200'}>
                            {liveSharpBrief.invalidationLabel}
                            {liveSharpBrief.protectedLevelBreached ? ' (JEBOL)' : ' (UTUH)'}
                          </strong>
                        </span>
                        <span>
                          ΔDI_Diff M15:{' '}
                          <strong className={liveSharpBrief.diDiffVelocityM15 >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                            {liveSharpBrief.diDiffVelocityM15 >= 0 ? '+' : ''}
                            {liveSharpBrief.diDiffVelocityM15.toFixed(2)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {/* 1. Pullback / Reversal & Taking Profit (Pure ADX/DMS) */}
                    {livePullback && (
                      <div className="p-2.5 bg-[#090d16] border border-slate-800 rounded space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-cyan-300 uppercase">
                            Pullback / Reversal &amp; Taking Profit (Pure ADX/DMS)
                          </span>
                          <span
                            className={`font-bold ${
                              livePullback.takeProfitAction === 'HOLD_RUNNER'
                                ? 'text-emerald-300'
                                : livePullback.takeProfitAction === 'REVERSAL_ALERT'
                                ? 'text-rose-300'
                                : 'text-amber-300'
                            }`}
                          >
                            {livePullback.takeProfitAction}
                          </span>
                        </div>
                        <div className="text-gray-300">
                          Fase: <strong className="text-white">{livePullback.phase}</strong> · Exhaustion{' '}
                          <strong className="text-amber-300">{livePullback.exhaustionScore}/100</strong> · ΔDIF M15{' '}
                          <strong className={(livePullback.diDiffVelocityM15 ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                            {(livePullback.diDiffVelocityM15 ?? 0) >= 0 ? '+' : ''}
                            {(livePullback.diDiffVelocityM15 ?? 0).toFixed(1)}
                          </strong>{' '}
                          · Slope M1/M5/M15:{' '}
                          <span className="text-cyan-200">
                            {Number(livePullback.adxM1Slope ?? 0).toFixed(1)}/{Number(livePullback.adxM5Slope ?? 0).toFixed(1)}/{Number(livePullback.adxM15Slope ?? 0).toFixed(1)}
                          </span>
                          {livePullback.healthyReloadProtected && (
                            <span className="text-emerald-300"> · Reload Zona FRESH Terlindungi</span>
                          )}
                          {livePullback.protectedLevelBreached && (
                            <span className="text-rose-300"> · Protected HL/LH Jebol</span>
                          )}
                        </div>
                        <div className="text-cyan-100/90 leading-snug">{livePullback.directiveForDesks}</div>
                      </div>
                    )}

                    {/* 2. Liquidity Sweep (Market Structure Swing High/Low + ADX/DMS) */}
                    {liveSweep && (
                      <div className="p-2.5 bg-[#090d16] border border-slate-800 rounded space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-amber-300 uppercase">
                            Liquidity Sweep (Swing High/Low + ADX/DMS)
                          </span>
                          <span
                            className={`font-bold ${
                              liveSweep.sweepType !== 'NONE'
                                ? liveSweep.sweepType === 'BULLISH_SSL_SWEEP'
                                  ? 'text-emerald-300'
                                  : 'text-rose-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {liveSweep.sweepType !== 'NONE'
                              ? `${liveSweep.sweepType} (${liveSweep.confidenceScore ?? 0}%)`
                              : 'TIDAK ADA SWEEP'}
                          </span>
                        </div>
                        <div className="text-gray-300">
                          {liveSweep.sweepType !== 'NONE'
                            ? `Level $${liveSweep.sweptLevelPrice?.toFixed(2) ?? '—'} (${liveSweep.sweepTimeframe}${liveSweep.isTwoBarReclaim ? ' 2-Bar' : ''}) · Wick ${Number(liveSweep.wickAtrRatio ?? 0).toFixed(2)}x ATR · Reject ${Math.round((liveSweep.rejectionRatio ?? 0) * 100)}%${liveSweep.zoneConfluence ? ' · Zona HTF FRESH' : ''} · ${liveSweep.adxDmsReason}`
                            : `Pantauan Swing High/Low M5 & M15 · Validasi Per-Bar ADX/DMS: ${liveSweep.adxDmsReason}`}
                        </div>
                        <div className="text-amber-100/90 leading-snug">{liveSweep.directiveForDesks}</div>
                      </div>
                    )}
                  </div>

                  {/* 3. Matriks Kepatuhan Perintah AI Indicator (Meja 1 - Meja 6) */}
                  {liveCompliance && liveCompliance.items.length > 0 && (
                    <div className="p-2.5 bg-[#090d16] border border-slate-800 rounded space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-emerald-300 uppercase">
                          Matriks Kepatuhan Perintah AI Indicator (Meja 1 – Meja 6)
                        </span>
                        <span className="text-gray-400">
                          {liveCompliance.allCompliant ? '6/6 MEJA SINKRON' : 'PEMANTAUAN AKTIF'} ·{' '}
                          {liveDownTopFlip
                            ? `OCO Top-Down (${liveTopDown?.totalScore ?? 0}) vs FLIP Down-Top (${liveDownTopFlip.downTopScore})`
                            : 'Mode Sinkron'}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-800 text-[10px] text-gray-400 uppercase">
                              <th className="py-1 pr-2">Meja</th>
                              <th className="py-1 pr-2">Perintah Aktif AI Indicator</th>
                              <th className="py-1 pr-2">Eksekusi Aktual</th>
                              <th className="py-1 text-right">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-900">
                            {liveCompliance.items.map((item) => (
                              <tr key={item.deskId}>
                                <td className="py-1.5 pr-2 font-bold text-gray-100 whitespace-nowrap">{item.deskLabel}</td>
                                <td className="py-1.5 pr-2 text-cyan-200">{item.activeCommand}</td>
                                <td className="py-1.5 pr-2 text-gray-300">{item.evidence}</td>
                                <td
                                  className={`py-1.5 text-right font-bold whitespace-nowrap ${
                                    item.executionStatus === 'ENFORCED'
                                      ? 'text-emerald-300'
                                      : item.executionStatus === 'PAUSED_MEETING'
                                      ? 'text-cyan-300'
                                      : item.executionStatus === 'GUARDED'
                                      ? 'text-amber-300'
                                      : 'text-slate-300'
                                  }`}
                                >
                                  {item.executionStatus}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* 4. Notulen Ringkas Ruang Rapat 30 Detik Terakhir */}
                  {liveMeeting && (
                    <div className="p-2.5 bg-[#091522] border border-cyan-800/70 rounded space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-cyan-300 uppercase">
                          Ruang Rapat 30 Detik ({liveMeeting.triggerLabel} · {liveMeeting.triggerDirection})
                        </span>
                        <span className={liveMeeting.active ? 'text-amber-300 font-bold' : 'text-emerald-300 font-bold'}>
                          {liveMeeting.active ? `SEDANG RAPAT (${liveMeeting.remainingSec}s)` : 'SELESAI · ARAHAN DITERAPKAN'}
                        </span>
                      </div>
                      <div className="text-gray-200 leading-snug">{liveMeeting.aiSynthesis}</div>
                    </div>
                  )}
                </div>
              )}

              {/* Warning when Server Gemini Key is not configured */}
              {!serverGeminiConfigured && (
                <div className="p-3 bg-rose-950/60 border border-rose-500/80 rounded flex items-start gap-2.5 text-rose-200">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-rose-300">
                      Konfigurasi Gemini API belum diisi. Silakan isi di menu Meja 7 / Settings &gt; Secrets AI Studio.
                    </div>
                    <p className="text-rose-200/90 leading-relaxed">
                      Demi perlindungan kunci API di sisi server, tambahkan variabel rahasia{' '}
                      <code className="px-1 py-0.5 bg-black/50 rounded text-amber-200">GEMINI_API_KEY</code> pada panel{' '}
                      <strong>Settings &gt; Secrets</strong> di AI Studio, lalu muat ulang server agar tombol{' '}
                      <strong>Paksa Evaluasi</strong> &amp; audit otomatis berulang setiap 5 trade aktif penuh.
                    </p>
                  </div>
                </div>
              )}

              {/* AI Model Configuration Panel (Server-side key status + Model AI selector) */}
              <div className="p-3 bg-[#0b101c] border border-slate-700/80 rounded space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-cyan-300 uppercase tracking-wider">
                    Konfigurasi Model &amp; Koneksi AI Auditor (Terpisah dari Exness API)
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-bold flex items-center gap-1 ${
                      serverGeminiConfigured
                        ? 'bg-emerald-950/70 border-emerald-600/80 text-emerald-300'
                        : 'bg-amber-950/70 border-amber-600/80 text-amber-300'
                    }`}
                  >
                    {serverGeminiConfigured ? (
                      <>
                        <CheckCircle2 className="w-3 h-3" />
                        <span>GEMINI_API_KEY Aktif (Server Secrets)</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3 h-3" />
                        <span>GEMINI_API_KEY Belum Diset di Secrets</span>
                      </>
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                  <div className="md:col-span-6 space-y-1">
                    <label
                      htmlFor="auditor-model-select"
                      className="block text-[11px] text-gray-400 font-bold"
                    >
                      Model AI (Disimpan ke LocalStorage)
                    </label>
                    <select
                      id="auditor-model-select"
                      value={draftModel}
                      onChange={(e) => setDraftModel(e.target.value as AuditorModelId)}
                      className="w-full px-2.5 py-2 bg-black border border-slate-600 focus:border-cyan-400 rounded text-xs text-white font-mono outline-none"
                    >
                      {AUDITOR_MODEL_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-6 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onSaveAiConfig(draftModel)}
                      className="flex-1 min-w-[140px] px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-300 rounded font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Simpan Konfigurasi AI</span>
                    </button>
                    <button
                      type="button"
                      disabled={isTestingAi}
                      onClick={() => onTestAiConnection(draftModel)}
                      className="flex-1 min-w-[140px] px-3 py-2 bg-[#162038] hover:bg-[#1e2c4d] text-cyan-200 border border-cyan-500/80 rounded font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isTestingAi ? 'animate-spin' : ''}`} />
                      <span>{isTestingAi ? 'Menguji...' : 'Test Koneksi AI'}</span>
                    </button>
                  </div>
                </div>

                {auditorTestResult && (
                  <div
                    className={`px-2.5 py-1.5 rounded border text-xs ${
                      auditorTestResult.ok
                        ? 'bg-emerald-950/60 border-emerald-600/80 text-emerald-300'
                        : 'bg-rose-950/60 border-rose-600/80 text-rose-300'
                    }`}
                  >
                    {auditorTestResult.message}
                  </div>
                )}
              </div>

              {/* AI Auditor Reasoning & Last Audit Timestamp */}
              <div className="p-3 bg-black border border-slate-800 rounded space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-amber-300 uppercase">
                      Ringkasan Evaluasi &amp; Perintah Terakhir
                    </span>
                    {auditorDirective && (
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-extrabold ${
                          auditorDirective.action === 'COOLDOWN'
                            ? 'bg-rose-950/80 border-rose-500 text-rose-200'
                            : 'bg-cyan-950/80 border-cyan-500 text-cyan-200'
                        }`}
                      >
                        {auditorDirective.action === 'COOLDOWN'
                          ? `PERINTAH: COOLING DOWN ${auditorDirective.cooldownMinutes} MENIT (MAKS 5M)`
                          : 'PERINTAH: UPDATE RULES KE OCO & FLIP'}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-gray-500">
                    {auditorState.lastAuditAt
                      ? `Terakhir Audit: ${new Date(auditorState.lastAuditAt).toLocaleString('id-ID')}`
                      : 'Belum pernah diaudit (menggunakan setelan pabrik)'}
                  </span>
                </div>
                <p className="text-xs text-gray-200 leading-relaxed">
                  {auditorState.reasoning ||
                    'Menunggu data 5 trade tertutup untuk audit otomatis berulang, atau klik Paksa Evaluasi.'}
                </p>
                {auditorDirective && (auditorDirective.mistakeAnalysis || auditorDirective.learnedRule) && (
                  <div className="p-2.5 bg-[#0a131c] border border-cyan-800/70 rounded space-y-1 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-cyan-300 uppercase">
                        Diagnosa Forensik Top-Down 6 TF (14 Parameter ADX/DIFF/Skor/ATR + STOP/LIMIT)
                      </span>
                      {auditorDirective.prevAdjustmentVerdict && (
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${
                            auditorDirective.prevAdjustmentVerdict === 'IMPROVED'
                              ? 'bg-emerald-950/70 border-emerald-500 text-emerald-300'
                              : auditorDirective.prevAdjustmentVerdict === 'REPEATED_MISTAKE'
                                ? 'bg-rose-950/80 border-rose-500 text-rose-200'
                                : 'bg-slate-900 border-slate-600 text-slate-300'
                          }`}
                        >
                          {auditorDirective.prevAdjustmentVerdict === 'IMPROVED'
                            ? 'HASIL MEMBAIK'
                            : auditorDirective.prevAdjustmentVerdict === 'REPEATED_MISTAKE'
                              ? 'KOREKSI KESALAHAN LALU'
                              : auditorDirective.prevAdjustmentVerdict === 'NEUTRAL'
                                ? 'EVALUASI NETRAL'
                                : 'AUDIT BASELINE'}
                        </span>
                      )}
                    </div>
                    {auditorDirective.mistakeAnalysis && (
                      <div className="text-gray-200 leading-snug">
                        <strong>Temuan:</strong> {auditorDirective.mistakeAnalysis}
                      </div>
                    )}
                    {auditorDirective.learnedRule && (
                      <div className="text-amber-300 leading-snug font-semibold">
                        <strong>Pelajaran Anti-Kesalahan:</strong> {auditorDirective.learnedRule}
                      </div>
                    )}
                  </div>
                )}
                {auditorDirective && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                    <div className="px-2.5 py-1.5 bg-[#0d1526] border border-sky-800/70 rounded text-sky-200">
                      <strong>Perintah ke Meja 1 (OCO):</strong> {auditorDirective.ocoMessage}
                    </div>
                    <div className="px-2.5 py-1.5 bg-[#0d1f18] border border-emerald-800/70 rounded text-emerald-200">
                      <strong>Perintah ke Meja 4 (FLIP):</strong> {auditorDirective.flipMessage}
                    </div>
                  </div>
                )}
                {auditorError && (
                  <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-700/70 rounded px-2.5 py-1.5">
                    Error Evaluasi: {auditorError}
                  </div>
                )}
              </div>

              {/* ALL-TEAM LEARNING HUB (MEJA 1-6 TELEMETRY, RETRO-EVALUATION & LONG-TERM PLAYBOOK) */}
              {(() => {
                const tp = learningBundle.teamDeskParams;
                const dd = learningBundle.deskDirectives;
                const def = DEFAULT_TEAM_DESK_PARAMETERS;
                const latestRetro = learningBundle.retroEvaluations[0] ?? null;
                const filteredLessons =
                  playbookFilter === 'ALL'
                    ? learningBundle.teamLessons
                    : learningBundle.teamLessons.filter(
                        (l) => l.deskId === playbookFilter || l.deskId === 'ALL'
                      );

                const deskRows: Array<{
                  id: TeamDeskId;
                  deskNum: number;
                  label: string;
                  metrics: string;
                  activeRule: string;
                  directive: string;
                  statusText: string;
                  statusTone: string;
                }> = [
                  {
                    id: 'MEJA_1',
                    deskNum: 1,
                    label: 'Meja 1 · OCO',
                    metrics: `Pasang ${teamTelemetry.meja1.ocoPlaced}x · SwingSnap ${teamTelemetry.meja1.swingSnapPlaced}x · Re-Anchor ${teamTelemetry.meja1.reanchorCount}x · W:${teamTelemetry.meja1.ocoWinCount}/L:${teamTelemetry.meja1.ocoLossCount} · Rollback ${teamTelemetry.meja1.rollbackCount}x · Konflik ${teamTelemetry.meja1.biasConflictBlocks}x`,
                    activeRule: `LIM ${tp.meja1Oco.limitLegMult.toFixed(2)}x / STP ${tp.meja1Oco.stopLegMult.toFixed(2)}x · Anchor ${tp.meja1Oco.structureAnchorPriority} (ZBuf $${tp.meja1Oco.structureZoneBufferUsd.toFixed(2)} · Conf ${tp.meja1Oco.requireStructureConfluence ? 'WAJIB' : 'ADAPTIF'}) · Wick $${tp.meja1Oco.wickBufferUsd.toFixed(2)}${tp.meja1Oco.limitLegMult !== def.meja1Oco.limitLegMult || tp.meja1Oco.stopLegMult !== def.meja1Oco.stopLegMult || tp.meja1Oco.structureAnchorPriority !== def.meja1Oco.structureAnchorPriority || tp.meja1Oco.requireStructureConfluence !== def.meja1Oco.requireStructureConfluence ? ' (AI)' : ''}`,
                    directive: dd.meja1,
                    statusText: teamTelemetry.meja1.ocoLossCount > teamTelemetry.meja1.ocoWinCount && teamTelemetry.meja1.ocoLossCount > 0 ? 'PERLU KOREKSI' : 'STABIL',
                    statusTone: teamTelemetry.meja1.ocoLossCount > teamTelemetry.meja1.ocoWinCount && teamTelemetry.meja1.ocoLossCount > 0 ? 'text-amber-300' : 'text-emerald-300',
                  },
                  {
                    id: 'MEJA_2',
                    deskNum: 2,
                    label: 'Meja 2 · BUY',
                    metrics: `Trade ${teamTelemetry.meja2.totalTrades} · W:${teamTelemetry.meja2.winCount} BE:${teamTelemetry.meja2.beCount} L:${teamTelemetry.meja2.lossCount} (WR ${teamTelemetry.meja2.winRatePct}%) · Cut- ${teamTelemetry.meja2.cutLossMinusCount}x · PTP ${teamTelemetry.meja2.partialTpCount}x · Capture ${teamTelemetry.meja2.avgRunnerCapturePct}%`,
                    activeRule: `SL- ${tp.meja2Buy.slScaleMult.toFixed(2)}x (${tp.meja2Buy.cutLossDelaySec}s) · BE ${tp.meja2Buy.beTriggerAtrMult.toFixed(2)}xATR/+$${tp.meja2Buy.beLockBufferUsd.toFixed(2)} (${tp.meja2Buy.minBeHoldSec}s) · SL+ $${tp.meja2Buy.stepTrailUsd.toFixed(2)}/Lock ${Math.round(tp.meja2Buy.trailLockFactor * 100)}%`,
                    directive: dd.meja2,
                    statusText: tp.meja2Buy.cautionMode,
                    statusTone: tp.meja2Buy.cautionMode === 'PAUSE_SIDE' ? 'text-rose-300' : tp.meja2Buy.cautionMode === 'DEFENSIVE' ? 'text-amber-300' : 'text-emerald-300',
                  },
                  {
                    id: 'MEJA_3',
                    deskNum: 3,
                    label: 'Meja 3 · SELL',
                    metrics: `Trade ${teamTelemetry.meja3.totalTrades} · W:${teamTelemetry.meja3.winCount} BE:${teamTelemetry.meja3.beCount} L:${teamTelemetry.meja3.lossCount} (WR ${teamTelemetry.meja3.winRatePct}%) · Cut- ${teamTelemetry.meja3.cutLossMinusCount}x · PTP ${teamTelemetry.meja3.partialTpCount}x · Capture ${teamTelemetry.meja3.avgRunnerCapturePct}%`,
                    activeRule: `SL- ${tp.meja3Sell.slScaleMult.toFixed(2)}x (${tp.meja3Sell.cutLossDelaySec}s) · BE ${tp.meja3Sell.beTriggerAtrMult.toFixed(2)}xATR/+$${tp.meja3Sell.beLockBufferUsd.toFixed(2)} (${tp.meja3Sell.minBeHoldSec}s) · SL+ $${tp.meja3Sell.stepTrailUsd.toFixed(2)}/Lock ${Math.round(tp.meja3Sell.trailLockFactor * 100)}%`,
                    directive: dd.meja3,
                    statusText: tp.meja3Sell.cautionMode,
                    statusTone: tp.meja3Sell.cautionMode === 'PAUSE_SIDE' ? 'text-rose-300' : tp.meja3Sell.cautionMode === 'DEFENSIVE' ? 'text-amber-300' : 'text-emerald-300',
                  },
                  {
                    id: 'MEJA_4',
                    deskNum: 4,
                    label: 'Meja 4 · FLIP',
                    metrics: `Eksekusi ${teamTelemetry.meja4.flipExecuted}x · W:${teamTelemetry.meja4.flipWinCount} / L:${teamTelemetry.meja4.flipLossCount} · Tahan ${teamTelemetry.meja4.flipBlockedNoReversal}x · Streak ${teamTelemetry.meja4.consecutiveFlipCount}x`,
                    activeRule: `MinRev ${tp.meja4Flip.minReversalScore} · SL ${tp.meja4Flip.flipSlScaleMult.toFixed(2)}x · Max ${tp.meja4Flip.maxConsecutiveFlips}x`,
                    directive: dd.meja4,
                    statusText: tp.meja4Flip.flipEnabled ? 'AKTIF' : 'DITAHAN AI',
                    statusTone: tp.meja4Flip.flipEnabled ? 'text-emerald-300' : 'text-rose-300',
                  },
                  {
                    id: 'MEJA_5',
                    deskNum: 5,
                    label: 'Meja 5 · Risk',
                    metrics: `Broker Err ${teamTelemetry.meja5.brokerErrorCount}x · LossStreak ${teamTelemetry.meja5.currentLossStreak}x`,
                    activeRule: `Scale x3 Utuh 1.00x · Boost A+ ${tp.meja5Risk.aPlusLotMultiplier.toFixed(2)}x (≥${tp.meja5Risk.setupQualityMinScore}) · ${tp.meja5Risk.adaptiveLotAuthority}`,
                    directive: dd.meja5,
                    statusText: tp.meja5Risk.adaptiveLotAuthority === 'CONSERVATIVE' ? 'CONSERVATIVE' : tp.meja5Risk.adaptiveLotAuthority === 'BOOST_A_PLUS' ? 'BOOST A+' : 'SCALE x3 UTUH',
                    statusTone: tp.meja5Risk.adaptiveLotAuthority === 'CONSERVATIVE' ? 'text-amber-300' : tp.meja5Risk.adaptiveLotAuthority === 'BOOST_A_PLUS' ? 'text-cyan-300' : 'text-emerald-300',
                  },
                  {
                    id: 'MEJA_6',
                    deskNum: 6,
                    label: 'Meja 6 · Cleaner',
                    metrics: `Expired ${teamTelemetry.meja6.expiredPendingCount}x · Pre-Fill Cancel ${teamTelemetry.meja6.preFillCancelCount}x · Re-Analisa ${teamTelemetry.meja6.reanalyzeCycles}x`,
                    activeRule: `Expiry ${tp.meja6Cleaner.pendingExpiryMinutes}m · Delay ${tp.meja6Cleaner.reanalyzeDelaySec}s · ${tp.meja6Cleaner.preFillCancelStrictness}`,
                    directive: dd.meja6,
                    statusText: tp.meja6Cleaner.preFillCancelStrictness,
                    statusTone: tp.meja6Cleaner.preFillCancelStrictness === 'STRICT' ? 'text-amber-300' : 'text-sky-300',
                  },
                ];

                return (
                  <div className="space-y-3">
                    {/* A. 6-Desk Mistake Telemetry & Active Parameters Table */}
                    <div className="p-3 bg-[#090d16] border border-slate-800 rounded space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-cyan-300 uppercase">
                          Audit &amp; Parameter Aktif Semua Tim (Meja 1–6)
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-gray-400">
                          AI Auditor mengatur parameter dalam batas aman · Tanpa indikator tambahan
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse font-mono tabular-nums text-[11px]">
                          <thead>
                            <tr className="border-b border-slate-800 text-[10px] text-gray-400 uppercase">
                              <th className="py-1.5 pr-2 font-bold">Tim</th>
                              <th className="py-1.5 pr-2 font-bold">Telemetri &amp; Kesalahan</th>
                              <th className="py-1.5 pr-2 font-bold">Parameter Aktif</th>
                              <th className="py-1.5 text-right font-bold">Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {deskRows.map((row) => (
                              <tr key={row.id} className="border-b border-slate-900 align-top">
                                <td className="py-2 pr-2 whitespace-nowrap font-bold text-gray-100">
                                  <button
                                    type="button"
                                    onClick={() => onSelectDesk(row.deskNum as DeskNumber)}
                                    className="hover:text-cyan-300 underline-offset-2 hover:underline cursor-pointer text-left"
                                  >
                                    {row.label}
                                  </button>
                                </td>
                                <td className="py-2 pr-2 text-gray-300 space-y-0.5">
                                  <div>{row.metrics}</div>
                                  <div className="text-[10px] text-cyan-200/90 font-sans">
                                    Arahan: &ldquo;{row.directive}&rdquo;
                                  </div>
                                </td>
                                <td className="py-2 pr-2 text-gray-200 whitespace-nowrap">
                                  {row.activeRule}
                                </td>
                                <td className={`py-2 text-right whitespace-nowrap font-bold ${row.statusTone}`}>
                                  {row.statusText}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* A2. Kalibrasi Risiko SL- · SL BE · SL+ (Analisa Profit vs Loss -> Meja 2 BUY & Meja 3 SELL) */}
                    {(() => {
                      const slDirs = learningBundle.slRiskDirectives ?? DEFAULT_SL_RISK_DIRECTIVES;
                      const slForensics = teamTelemetry.slRiskForensics;
                      const sides: Array<{
                        key: 'BUY' | 'SELL';
                        deskNum: DeskNumber;
                        title: string;
                        accent: string;
                        cfg: typeof tp.meja2Buy;
                        dir: typeof slDirs.meja2Buy;
                        f: NonNullable<typeof slForensics>['buy'] | undefined;
                      }> = [
                        {
                          key: 'BUY',
                          deskNum: 2,
                          title: 'Meja 2 · BUY',
                          accent: 'text-emerald-300',
                          cfg: tp.meja2Buy,
                          dir: slDirs.meja2Buy,
                          f: slForensics?.buy,
                        },
                        {
                          key: 'SELL',
                          deskNum: 3,
                          title: 'Meja 3 · SELL',
                          accent: 'text-purple-300',
                          cfg: tp.meja3Sell,
                          dir: slDirs.meja3Sell,
                          f: slForensics?.sell,
                        },
                      ];
                      return (
                        <div className="bg-[#090d16] border border-slate-800 rounded overflow-hidden">
                          <div className="px-3 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-cyan-300 uppercase">
                              Kalibrasi SL- · SL BE · SL+ (Analisa Profit vs Loss &rarr; Meja BUY &amp; SELL)
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-gray-400">
                              Koridor Aman Terukur · Berlaku Langsung ke Posisi Berjalan (One-Way Ratchet) &amp; Baru
                            </span>
                          </div>
                          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-800 text-[11px]">
                            {sides.map((s) => (
                              <div key={s.key} className="p-3 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                                  <button
                                    type="button"
                                    onClick={() => onSelectDesk(s.deskNum)}
                                    className={`font-bold ${s.accent} hover:underline cursor-pointer`}
                                  >
                                    {s.title}
                                  </button>
                                  <span className="text-[10px] text-gray-300">
                                    {s.f
                                      ? `W:${s.f.slPlusWinCount} (${formatSignedRupiah(s.f.avgWinPnlIdr)}) · BE:${s.f.slBeCount} (${s.f.bePrematureRatePct}%) · L:${s.f.slMinusLossCount} (${formatSignedRupiah(-s.f.avgLossPnlIdr)}) · P/L ${s.f.profitToLossRatio.toFixed(2)}x`
                                      : `SL- ${s.cfg.slScaleMult.toFixed(2)}x · BE ${s.cfg.beTriggerAtrMult.toFixed(2)}x ATR · SL+ $${s.cfg.stepTrailUsd.toFixed(2)}`}
                                  </span>
                                </div>
                                <div className="space-y-1 text-gray-200 leading-snug">
                                  <div>
                                    <span className="font-mono font-bold text-rose-300 mr-1.5">SL-:</span>
                                    {s.dir.slMinusDirective}
                                  </div>
                                  <div>
                                    <span className="font-mono font-bold text-amber-300 mr-1.5">SL BE:</span>
                                    {s.dir.slBeDirective}
                                  </div>
                                  <div>
                                    <span className="font-mono font-bold text-emerald-300 mr-1.5">SL+:</span>
                                    {s.dir.slPlusDirective}
                                  </div>
                                </div>
                                <div className="pt-1 border-t border-slate-800/80 text-[10px] font-mono tabular-nums text-gray-400 flex flex-wrap items-center justify-between gap-1">
                                  <span>{s.f ? `${s.f.diagnosis} — ${s.f.diagnosisSummary}` : s.dir.rationale}</span>
                                  <span>
                                    Lock {Math.round(s.cfg.trailLockFactor * 100)}% · Delay {s.cfg.cutLossDelaySec}s
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* B. Prior Directive Retro-Evaluation Scorecard */}
                    <div className="p-3 bg-[#090d16] border border-slate-800 rounded space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-300 uppercase">
                          Evaluasi Ulang Arahan Sebelumnya (Retro-Evaluation)
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-gray-400">
                          {learningBundle.retroEvaluations.length} riwayat evaluasi ulang
                        </span>
                      </div>
                      {!latestRetro ? (
                        <div className="text-[11px] text-gray-400">
                          Belum ada perbandingan sebelum vs sesudah arahan. Setelah minimal 2 siklus audit, AI Auditor otomatis menilai apakah arahannya ke Meja 1–6 efektif atau perlu direvisi.
                        </div>
                      ) : (
                        <div className="space-y-1.5 text-[11px]">
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                            <span
                              className={`font-extrabold ${
                                latestRetro.verdict === 'EFFECTIVE'
                                  ? 'text-emerald-300'
                                  : latestRetro.verdict === 'INEFFECTIVE'
                                    ? 'text-rose-300'
                                    : 'text-gray-300'
                              }`}
                            >
                              VONIS:{' '}
                              {latestRetro.verdict === 'EFFECTIVE'
                                ? 'EFEKTIF — PERTAHANKAN'
                                : latestRetro.verdict === 'INEFFECTIVE'
                                  ? 'KURANG EFEKTIF — REVISI TAKTIK'
                                  : 'NETRAL — LANJUT PANTAU'}
                            </span>
                            <span className="text-gray-400">
                              Ref {latestRetro.previousDirectiveId || '-'} ·{' '}
                              {new Date(latestRetro.evaluatedAt).toLocaleString('id-ID')}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 py-1.5 border-y border-slate-800 font-mono tabular-nums text-[11px]">
                            <div>
                              <div className="text-[10px] text-gray-500">Win Rate</div>
                              <div className="text-gray-200">
                                {latestRetro.beforeMetrics.winRatePct}% &rarr;{' '}
                                <strong className={latestRetro.afterMetrics.winRatePct >= latestRetro.beforeMetrics.winRatePct ? 'text-emerald-300' : 'text-rose-300'}>
                                  {latestRetro.afterMetrics.winRatePct}%
                                </strong>
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-gray-500">Loss (5T)</div>
                              <div className="text-gray-200">
                                {latestRetro.beforeMetrics.lossCount} &rarr;{' '}
                                <strong className={latestRetro.afterMetrics.lossCount <= latestRetro.beforeMetrics.lossCount ? 'text-emerald-300' : 'text-rose-300'}>
                                  {latestRetro.afterMetrics.lossCount}
                                </strong>
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-gray-500">Net PnL</div>
                              <div className="text-gray-200">
                                {formatSignedRupiah(latestRetro.beforeMetrics.netPnlIdr)} &rarr;{' '}
                                <strong className={latestRetro.afterMetrics.netPnlIdr >= latestRetro.beforeMetrics.netPnlIdr ? 'text-emerald-300' : 'text-rose-300'}>
                                  {formatSignedRupiah(latestRetro.afterMetrics.netPnlIdr)}
                                </strong>
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-gray-500">Expired (M6)</div>
                              <div className="text-gray-200">
                                {latestRetro.beforeMetrics.expiredPendingCount} &rarr;{' '}
                                <strong>{latestRetro.afterMetrics.expiredPendingCount}</strong>
                              </div>
                            </div>
                          </div>
                          <div className="text-gray-200 leading-snug">{latestRetro.summary}</div>
                          {(latestRetro.improvedDesks.length > 0 || latestRetro.worsenedDesks.length > 0) && (
                            <div className="text-[10px] font-mono text-gray-400">
                              {latestRetro.improvedDesks.length > 0 && (
                                <span className="text-emerald-300 mr-3">
                                  Membaik: {latestRetro.improvedDesks.map((d) => TEAM_DESK_LABELS[d]).join(', ')}
                                </span>
                              )}
                              {latestRetro.worsenedDesks.length > 0 && (
                                <span className="text-rose-300">
                                  Perlu Koreksi: {latestRetro.worsenedDesks.map((d) => TEAM_DESK_LABELS[d]).join(', ')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* C. Long-Term Cross-Team Playbook (Filterable + Deletable) */}
                    <div className="p-3 bg-[#090d16] border border-slate-800 rounded space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-300 uppercase">
                          Memori Pelajaran Jangka Panjang (Playbook Semua Tim)
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-gray-400">
                          {learningBundle.teamLessons.length}/24 pelajaran tersimpan (Cloud &amp; Lokal)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] font-bold">
                        {(
                          [
                            { id: 'ALL', label: 'Semua Tim' },
                            { id: 'MEJA_1', label: 'M1 OCO' },
                            { id: 'MEJA_2', label: 'M2 BUY' },
                            { id: 'MEJA_3', label: 'M3 SELL' },
                            { id: 'MEJA_4', label: 'M4 FLIP' },
                            { id: 'MEJA_5', label: 'M5 Risk' },
                            { id: 'MEJA_6', label: 'M6 Cleaner' },
                          ] as Array<{ id: 'ALL' | TeamDeskId; label: string }>
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setPlaybookFilter(tab.id)}
                            className={`px-2 py-1 rounded border cursor-pointer transition-colors ${
                              playbookFilter === tab.id
                                ? 'bg-cyan-500 text-black border-cyan-300 font-extrabold'
                                : 'bg-black/60 text-gray-300 border-slate-800 hover:border-slate-600'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      {filteredLessons.length === 0 ? (
                        <div className="p-2.5 bg-black/60 border border-slate-800 rounded flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="text-gray-400">
                            {learningBundle.teamLessons.length === 0
                              ? 'Playbook lintas tim masih kosong. Jalankan evaluasi untuk mulai merekam pola kesalahan Meja 1–6 dan aturan korektifnya.'
                              : `Belum ada pelajaran tercatat khusus untuk filter ${playbookFilter}.`}
                          </span>
                          {learningBundle.teamLessons.length === 0 && serverGeminiConfigured && (
                            <button
                              type="button"
                              disabled={isAuditorWorking}
                              onClick={onForceEvaluate}
                              className="px-2.5 py-1 bg-cyan-500 hover:bg-cyan-400 text-black font-bold rounded cursor-pointer disabled:opacity-50"
                            >
                              {isAuditorWorking ? 'Menganalisis...' : 'Audit Semua Tim Sekarang'}
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-[240px] overflow-y-auto ai-drawer-scroll pr-1">
                          {filteredLessons.map((lesson) => {
                            const statusCls =
                              lesson.status === 'VERIFIED_FIXED'
                                ? 'text-emerald-300'
                                : lesson.status === 'NEEDS_REVISION'
                                  ? 'text-rose-300'
                                  : 'text-cyan-300';
                            const statusText =
                              lesson.status === 'VERIFIED_FIXED'
                                ? 'TERVERIFIKASI MEMBAIK'
                                : lesson.status === 'NEEDS_REVISION'
                                  ? 'PERLU REVISI'
                                  : 'AKTIF DITERAPKAN';
                            const sevCls =
                              lesson.severity === 'HIGH'
                                ? 'text-rose-300'
                                : lesson.severity === 'MEDIUM'
                                  ? 'text-amber-300'
                                  : 'text-gray-400';
                            return (
                              <div
                                key={lesson.id}
                                className="p-2.5 bg-black/75 border border-slate-800 rounded text-[11px] space-y-1"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="font-mono tabular-nums text-[10px] text-gray-400">
                                    <strong className="text-cyan-300">
                                      {lesson.deskId === 'ALL' ? 'SEMUA TIM' : TEAM_DESK_LABELS[lesson.deskId]}
                                    </strong>{' '}
                                    · Sesi {lesson.session} · Terjadi {lesson.occurrences}x ·{' '}
                                    <span className={`font-bold ${sevCls}`}>{lesson.severity}</span> ·{' '}
                                    <span className={`font-bold ${statusCls}`}>{statusText}</span>
                                  </div>
                                  {onDeleteTeamLesson && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteTeamLesson(lesson.id)}
                                      title="Hapus pelajaran ini dari Playbook"
                                      aria-label={`Hapus pelajaran ${lesson.mistakePattern}`}
                                      className="p-0.5 text-gray-500 hover:text-rose-300 cursor-pointer shrink-0"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                                <div className="text-gray-100 font-semibold leading-snug">
                                  Kesalahan: {lesson.mistakePattern}
                                </div>
                                <div className="text-gray-400 leading-snug">
                                  Akar Masalah: {lesson.rootCause}
                                </div>
                                <div className="text-amber-200 leading-snug">
                                  Aturan Korektif: {lesson.correctiveRule}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Legacy 5-Trade Cycle Log (kept compact below playbook if populated) */}
                    {auditorLessons.length > 0 && (
                      <div className="p-3 bg-[#090d16] border border-slate-800 rounded space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-gray-300 uppercase">
                            Riwayat Siklus Audit 5-Trade ({auditorLessons.length})
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-gray-500">
                            Log perubahan parameter 6-TF per siklus
                          </span>
                        </div>
                        <div className="space-y-1.5 max-h-[150px] overflow-y-auto ai-drawer-scroll pr-1">
                          {auditorLessons.slice(0, 6).map((lsn) => (
                            <div
                              key={lsn.id}
                              className="p-2 bg-black/75 border border-slate-800 rounded text-[11px] space-y-0.5 font-mono tabular-nums"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                                <span className="text-gray-300">
                                  <strong className="text-cyan-300">{lsn.session}</strong> · W:{lsn.winCount} / BE:{lsn.beCount} / L:{lsn.lossCount} ·{' '}
                                  OCO L:{lsn.ocoLossCount} · FLIP L:{lsn.flipLossCount} ·{' '}
                                  <span className="text-amber-300">{lsn.dominantErrorPattern}</span>
                                </span>
                                <span
                                  className={
                                    lsn.prevAdjustmentVerdict === 'IMPROVED'
                                      ? 'text-emerald-300 font-bold'
                                      : lsn.prevAdjustmentVerdict === 'REPEATED_MISTAKE'
                                        ? 'text-rose-300 font-bold'
                                        : 'text-gray-400 font-bold'
                                  }
                                >
                                  {lsn.prevAdjustmentVerdict}
                                </span>
                              </div>
                              <div className="text-amber-200/95 font-sans">
                                Pelajaran: {lsn.learnedRule}
                              </div>
                              <div className="text-[10px] text-gray-400">
                                Δ Aturan: {lsn.appliedAdjustments} · Net PnL: {formatRupiahPlain(lsn.netPnlIdr)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* What-If Backtest Simulator (Last 5 Trades · Top-Down 6-TF) */}
              <div className="p-3 bg-[#08111c] border border-indigo-700/75 rounded space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-indigo-300 font-bold text-xs uppercase tracking-wide">
                    <FlaskConical className="w-4 h-4 text-cyan-300 shrink-0" />
                    <span>Simulasi What-If Backtest 6-TF Searah Bias (5 Trade Terakhir · ADX 0–100, Skor 40–100 &amp; Mandat Bias)</span>
                  </div>
                  <span className="text-[11px] font-mono text-indigo-200">
                    Read-Only · {formatBiasMandateLabel(activeBiasMandate)} · {activeOrderMode} · ADX {adxOpSym}
                  </span>
                </div>

                <div className="bg-black/55 p-2.5 rounded border border-slate-800 space-y-2.5">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    {/* Primary H4 ADX Slider */}
                    <div className="md:col-span-5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <label htmlFor="whatif-adx-h4-range" className="font-bold text-amber-300">
                          Threshold ADX(H4)
                        </label>
                        <span className="font-mono font-extrabold text-white tabular-nums">
                          {formatAdxOperatorSymbol(hypAdxOperator)} {hypAdxH4}{' '}
                          <span className="text-gray-400 font-normal">
                            (Aktif: {adxOpSym}{liveSessionParams.adxH4})
                          </span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          id="whatif-adx-h4-range"
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={hypAdxH4}
                          onChange={(e) => setHypAdxH4(Number(e.target.value))}
                          className="flex-1 accent-cyan-400 cursor-pointer"
                        />
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={hypAdxH4}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) setHypAdxH4(Math.max(0, Math.min(100, Math.round(v))));
                          }}
                          className="w-14 px-1.5 py-1 bg-black border border-slate-600 rounded text-xs text-center text-white font-bold tabular-nums"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        <div className="flex rounded border border-slate-700 overflow-hidden text-[10px] font-bold mr-1">
                          <button
                            type="button"
                            onClick={() => {
                              setHypAdxOperator('GTE');
                              if (whatIfResult && recentClosed5.length > 0) {
                                void handleRunWhatIfBacktest(undefined, 'GTE');
                              }
                            }}
                            className={`px-2 py-0.5 whitespace-nowrap shrink-0 cursor-pointer ${
                              hypAdxOperator === 'GTE'
                                ? 'bg-emerald-500 text-black font-extrabold'
                                : 'bg-slate-900 text-gray-300 hover:text-white'
                            }`}
                          >
                            ≥ Tren
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setHypAdxOperator('LTE');
                              if (whatIfResult && recentClosed5.length > 0) {
                                void handleRunWhatIfBacktest(undefined, 'LTE');
                              }
                            }}
                            className={`px-2 py-0.5 whitespace-nowrap shrink-0 cursor-pointer ${
                              hypAdxOperator === 'LTE'
                                ? 'bg-purple-500 text-white font-extrabold'
                                : 'bg-slate-900 text-gray-300 hover:text-white'
                            }`}
                          >
                            ≤ Range
                          </button>
                        </div>
                        {[15, 25, 33, 45].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setHypAdxH4(preset);
                              if (recentClosed5.length > 0) {
                                void handleRunWhatIfBacktest(preset);
                              }
                            }}
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              hypAdxH4 === preset
                                ? 'bg-cyan-400 text-black border-white'
                                : 'bg-slate-900 text-gray-300 border-slate-700 hover:border-cyan-500'
                            }`}
                          >
                            H4{formatAdxOperatorSymbol(hypAdxOperator)}{preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 6-TF Min Score Slider */}
                    <div className="md:col-span-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <label htmlFor="whatif-min-score-range" className="font-bold text-cyan-300">
                          Min Skor Keselarasan 6-TF
                        </label>
                        <span className="font-mono font-extrabold text-white tabular-nums">
                          &ge; {hypMinScore}/100{' '}
                          <span className="text-gray-400 font-normal">(Aktif: {liveSessionParams.minScore})</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          id="whatif-min-score-range"
                          type="range"
                          min={40}
                          max={100}
                          step={5}
                          value={hypMinScore}
                          onChange={(e) => setHypMinScore(Number(e.target.value))}
                          className="flex-1 accent-indigo-400 cursor-pointer"
                        />
                        <input
                          type="number"
                          min={40}
                          max={100}
                          step={5}
                          value={hypMinScore}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) setHypMinScore(Math.max(40, Math.min(100, Math.round(v))));
                          }}
                          className="w-14 px-1.5 py-1 bg-black border border-slate-600 rounded text-xs text-center text-white font-bold tabular-nums"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {[50, 65, 75, 85].map((sc) => (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => {
                              setHypMinScore(sc);
                              if (recentClosed5.length > 0) {
                                void handleRunWhatIfBacktest(undefined, undefined, sc);
                              }
                            }}
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              hypMinScore === sc
                                ? 'bg-indigo-400 text-black border-white'
                                : 'bg-slate-900 text-gray-300 border-slate-700 hover:border-indigo-400'
                            }`}
                          >
                            Skor &ge;{sc}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Scope & Run Action */}
                    <div className="md:col-span-3 space-y-1.5">
                      <div className="flex rounded border border-slate-700 overflow-hidden text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setWhatIfScope('ALL_SESSIONS')}
                          className={`flex-1 py-1 whitespace-nowrap cursor-pointer ${
                            whatIfScope === 'ALL_SESSIONS'
                              ? 'bg-indigo-500 text-white'
                              : 'bg-slate-900 text-gray-400 hover:text-white'
                          }`}
                        >
                          Semua Sesi
                        </button>
                        <button
                          type="button"
                          onClick={() => setWhatIfScope('ACTIVE_SESSION')}
                          className={`flex-1 py-1 whitespace-nowrap cursor-pointer ${
                            whatIfScope === 'ACTIVE_SESSION'
                              ? 'bg-indigo-500 text-white'
                              : 'bg-slate-900 text-gray-400 hover:text-white'
                          }`}
                        >
                          Sesi {resolvedSession}
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={isRunningWhatIf || recentClosed5.length === 0}
                        onClick={() => void handleRunWhatIfBacktest()}
                        className={`w-full px-3 py-1.5 border-2 font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                          isRunningWhatIf || recentClosed5.length === 0
                            ? 'bg-gray-800 text-gray-500 border-gray-700 cursor-not-allowed'
                            : 'bg-indigo-500 hover:bg-indigo-400 text-white border-indigo-200 shadow-[0_0_12px_rgba(99,102,241,0.4)]'
                        }`}
                      >
                        <FlaskConical className={`w-3.5 h-3.5 ${isRunningWhatIf ? 'animate-pulse' : ''}`} />
                        <span>
                          {isRunningWhatIf
                            ? 'Menghitung...'
                            : `Uji 6-TF (${recentClosed5.length} Trade)`}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Secondary 5-TF Quick-Tune Row + Bias Mandate Selector */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 pt-2 border-t border-slate-800/80 items-end">
                    <div className="lg:col-span-7 grid grid-cols-5 gap-2">
                      {[
                        { id: 'whatif-adx-h1', label: 'H1', color: 'text-amber-200', val: hypAdxH1, set: setHypAdxH1 },
                        { id: 'whatif-adx-m30', label: 'M30', color: 'text-sky-300', val: hypAdxM30, set: setHypAdxM30 },
                        { id: 'whatif-adx-m15', label: 'M15', color: 'text-cyan-300', val: hypAdxM15, set: setHypAdxM15 },
                        { id: 'whatif-adx-m5', label: 'M5', color: 'text-emerald-200', val: hypAdxM5, set: setHypAdxM5 },
                        { id: 'whatif-adx-m1', label: 'M1', color: 'text-emerald-300', val: hypAdxM1, set: setHypAdxM1 },
                      ].map((tfInput) => (
                        <div key={tfInput.id} className="space-y-0.5">
                          <label htmlFor={tfInput.id} className={`block text-[10px] font-bold ${tfInput.color}`}>
                            ADX({tfInput.label}) {formatAdxOperatorSymbol(hypAdxOperator)}
                          </label>
                          <input
                            id={tfInput.id}
                            type="number"
                            min={0}
                            max={100}
                            value={tfInput.val}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v)) tfInput.set(Math.max(0, Math.min(100, Math.round(v))));
                            }}
                            className="w-full px-2 py-1 bg-black border border-slate-700 focus:border-cyan-400 rounded text-xs text-white font-bold tabular-nums outline-none"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="lg:col-span-5 space-y-0.5">
                      <div className="text-[10px] font-bold text-cyan-300">
                        Mandat Bias AI (OCO Searah Bias &amp; FLIP Reversal)
                      </div>
                      <div className="grid grid-cols-4 rounded border border-slate-700 overflow-hidden text-[10px] font-bold">
                        {(
                          [
                            { id: 'AUTO_6TF', label: 'AUTO', activeCls: 'bg-cyan-500 text-black' },
                            { id: 'BULLISH_ONLY', label: 'BULL', activeCls: 'bg-emerald-500 text-black' },
                            { id: 'BEARISH_ONLY', label: 'BEAR', activeCls: 'bg-rose-500 text-white' },
                            { id: 'HOLD', label: 'HOLD', activeCls: 'bg-amber-500 text-black' },
                          ] as Array<{ id: BiasMandate; label: string; activeCls: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setHypBiasMandate(opt.id);
                              if (whatIfResult && recentClosed5.length > 0) {
                                void handleRunWhatIfBacktest(undefined, undefined, undefined, opt.id);
                              }
                            }}
                            className={`py-1 whitespace-nowrap shrink-0 cursor-pointer ${
                              hypBiasMandate === opt.id
                                ? `${opt.activeCls} font-extrabold`
                                : 'bg-slate-900 text-gray-300 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {recentClosed5.length === 0 && (
                  <div className="text-[11px] text-amber-300/90 bg-amber-950/40 border border-amber-800/60 rounded px-2.5 py-1.5">
                    Belum ada trade tertutup (WIN/LOSS/BE) di Jurnal untuk diuji dengan simulasi What-If.
                  </div>
                )}

                {whatIfError && (
                  <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-700/70 rounded px-2.5 py-1.5">
                    {whatIfError}
                  </div>
                )}

                {whatIfResult && whatIfResult.summary && (
                  <div className="space-y-2.5">
                    {/* Comparison Scorecard */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs tabular-nums">
                      <div className="p-2.5 bg-black/75 border border-slate-800 rounded space-y-1">
                        <div className="text-[10px] text-gray-400 font-bold uppercase">
                          Aktual ({whatIfResult.summary.tradesAnalyzed} Trade Terakhir)
                        </div>
                        <div className="text-sm font-extrabold text-white">
                          {formatSignedRupiah(whatIfResult.summary.actual.netPnlIdr)}
                        </div>
                        <div className="text-[11px] text-gray-400">
                          W:{whatIfResult.summary.actual.wins} · BE:{whatIfResult.summary.actual.be} · L:{whatIfResult.summary.actual.losses} (WR {whatIfResult.summary.actual.winRatePct}%)
                        </div>
                      </div>

                      <div className="p-2.5 bg-black/75 border border-cyan-900/80 rounded space-y-1">
                        <div className="text-[10px] text-cyan-300 font-bold uppercase">
                          Config Auditor 6-TF Saat Ini
                        </div>
                        <div className="text-sm font-extrabold text-cyan-200">
                          {formatSignedRupiah(whatIfResult.summary.currentConfigBaseline.projectedPnlIdr)}
                        </div>
                        <div className="text-[11px] text-gray-400">
                          Lolos: {whatIfResult.summary.currentConfigBaseline.passedCount}/{whatIfResult.summary.tradesAnalyzed} · Hindari {whatIfResult.summary.currentConfigBaseline.lossesAvoided}L / Lewat {whatIfResult.summary.currentConfigBaseline.winsMissed}W
                        </div>
                      </div>

                      <div
                        className={`p-2.5 rounded border space-y-1 ${
                          whatIfResult.summary.whatIfResult.deltaVsActualIdr > 0
                            ? 'bg-emerald-950/45 border-emerald-500/80'
                            : whatIfResult.summary.whatIfResult.deltaVsActualIdr < 0
                            ? 'bg-rose-950/45 border-rose-500/80'
                            : 'bg-indigo-950/45 border-indigo-500/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] text-amber-300 font-bold uppercase">
                            What-If (H4{formatAdxOperatorSymbol(whatIfResult.summary.hypotheticalAdxOperator)}{whatIfResult.summary.hypotheticalAdxH4} · Skor&ge;{whatIfResult.summary.hypotheticalMinScore ?? hypMinScore})
                          </span>
                          <span
                            className={`text-[10px] font-extrabold ${
                              whatIfResult.summary.whatIfResult.deltaVsActualIdr >= 0
                                ? 'text-emerald-300'
                                : 'text-rose-300'
                            }`}
                          >
                            Δ {formatSignedRupiah(whatIfResult.summary.whatIfResult.deltaVsActualIdr)}
                          </span>
                        </div>
                        <div className="text-sm font-extrabold text-white">
                          {formatSignedRupiah(whatIfResult.summary.whatIfResult.projectedPnlIdr)}
                        </div>
                        <div className="text-[11px] text-gray-300">
                          Lolos: {whatIfResult.summary.whatIfResult.passedCount}/{whatIfResult.summary.tradesAnalyzed} (WR {whatIfResult.summary.whatIfResult.projectedWinRatePct}%) ·{' '}
                          <span className="text-emerald-300">+{whatIfResult.summary.whatIfResult.lossesAvoided}L terhindar</span> /{' '}
                          <span className="text-rose-300">-{whatIfResult.summary.whatIfResult.winsMissed}W terlewat</span>
                        </div>
                      </div>
                    </div>

                    {/* Recommendation Insight */}
                    <div className="px-2.5 py-2 bg-[#0b1826] border border-cyan-700/70 rounded text-xs text-cyan-100">
                      <strong className="text-cyan-300">Prediksi Auditor 6-TF:</strong> {whatIfResult.summary.recommendation}
                    </div>

                    {/* Per-Trade Replay List */}
                    <div className="space-y-1.5 max-h-[260px] overflow-y-auto ai-drawer-scroll pr-1">
                      {whatIfResult.results.map((item) => {
                        const verdictColor =
                          item.whatIfEval.verdict === 'LOSS_AVOIDED'
                            ? 'text-emerald-300'
                            : item.whatIfEval.verdict === 'WIN_MISSED'
                            ? 'text-rose-300'
                            : item.whatIfEval.verdict === 'BE_FILTERED'
                            ? 'text-amber-300'
                            : 'text-sky-300';
                        const verdictLabel =
                          item.whatIfEval.verdict === 'LOSS_AVOIDED'
                            ? 'LOSS TERHINDAR'
                            : item.whatIfEval.verdict === 'WIN_MISSED'
                            ? 'WIN TERLEWAT'
                            : item.whatIfEval.verdict === 'BE_FILTERED'
                            ? 'BE TERFILTER'
                            : 'TETAP EKSEKUSI';
                        const rec = item.reconstructedIndicators;

                        return (
                          <div
                            key={item.id}
                            className="p-2 bg-black/75 border border-slate-800 rounded text-[11px] space-y-1 font-mono tabular-nums"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-extrabold text-gray-200">#{item.index}</span>
                                <span className="text-gray-400">{item.date}</span>
                                <span className="text-cyan-300 font-bold">{item.session}</span>
                                <span className="text-amber-300 font-bold">
                                  {item.engineSource} {item.direction}
                                </span>
                                <span
                                  className={`font-bold ${
                                    item.actualStatus === 'WIN'
                                      ? 'text-emerald-300'
                                      : item.actualStatus === 'LOSS'
                                      ? 'text-rose-300'
                                      : 'text-gray-300'
                                  }`}
                                >
                                  Aktual: {item.actualStatus} ({formatSignedRupiah(item.actualPnlIdr)})
                                </span>
                              </div>
                              <span className={`text-[10px] font-extrabold ${verdictColor}`}>
                                {verdictLabel}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-gray-300">
                              <span>
                                6-TF ADX: H4 <strong>{rec.adxH4.toFixed(1)}</strong> · H1{' '}
                                <strong>{(rec.adxH1 ?? rec.adxH4).toFixed(1)}</strong> · M30{' '}
                                <strong>{(rec.adxM30 ?? rec.adxM15).toFixed(1)}</strong> · M15{' '}
                                <strong>{rec.adxM15.toFixed(1)}</strong> · M5{' '}
                                <strong>{(rec.adxM5 ?? rec.adxM1).toFixed(1)}</strong> · M1{' '}
                                <strong>{rec.adxM1.toFixed(1)}</strong>
                              </span>
                              <span className="text-slate-600">|</span>
                              <span>
                                Skor:{' '}
                                <strong className="text-cyan-300">
                                  {item.whatIfEval.computedScore ?? '-'}/{item.whatIfEval.appliedMinScore ?? hypMinScore}
                                </strong>
                              </span>
                              <span className="text-slate-600">|</span>
                              <span>
                                Fase: <strong className="text-amber-300">{item.whatIfEval.momentumPhase ?? '-'}</strong>
                              </span>
                              <span className="text-slate-600">|</span>
                              <span>
                                DMS: <strong>{rec.dmsBias}</strong>
                              </span>
                              <span className="ml-auto text-gray-500">[{rec.candleLabel}]</span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                              <span className={item.whatIfEval.wouldPass ? 'text-sky-300' : 'text-amber-300'}>
                                {item.whatIfEval.wouldPass
                                  ? `Lolos Gate 6-TF (${item.whatIfEval.ocoBracketPair || item.whatIfEval.configuredOrderMode} · LIM $${(item.whatIfEval.limitLegDistanceUsd ?? item.whatIfEval.ocoDistanceUsd).toFixed(2)} / STP $${(item.whatIfEval.stopLegDistanceUsd ?? item.whatIfEval.ocoDistanceUsd).toFixed(2)})`
                                  : `Ditolak Gate ${item.whatIfEval.blockingGate}: ${item.whatIfEval.reason}`}
                              </span>
                              <span className="text-gray-400">
                                Baseline:{' '}
                                <strong className={item.currentConfigEval.wouldPass ? 'text-emerald-300' : 'text-rose-300'}>
                                  {item.currentConfigEval.wouldPass
                                    ? `LOLOS (${item.currentConfigEval.computedScore ?? '-'}/${item.currentConfigEval.appliedMinScore ?? '-'})`
                                    : `BLOK (${item.currentConfigEval.blockingGate})`}
                                </strong>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Old vs New Session Parameters Comparison (14 Parameters · 6 Timeframes) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-cyan-300">
                    PERBANDINGAN PARAMETER 6-TF LAMA vs BARU (3 SESI WITA · 14 PARAMETER/SESI)
                  </div>
                  <div className="text-[11px] text-gray-400">
                    6 TF ADX Bebas 0–100 &amp; Op &ge;/&le; &middot; 6 TF DI_Diff (0.5–8.0) &middot; Sinergi Tim OCO &amp; Tim ICT &middot; Bias aktif + Prediksi pra-sesi (Carryover &amp; News)
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  {(['Asia', 'London', 'NewYork'] as TradingSessionKey[]).map((sessKey) => {
                    const fallbackSess = DEFAULT_ALL_SESSION_PARAMS[sessKey];
                    const prevP = auditorState.previousParams?.[sessKey] ?? fallbackSess;
                    const currP = auditorState.currentParams?.[sessKey] ?? fallbackSess;
                    const sessAdxOp = resolvedAdxOperators[sessKey] ?? 'GTE';
                    const sessOrderMode = resolvedOrderModes[sessKey] ?? 'STOP';
                    const isCurrentWita = resolvedSession === sessKey;
                    const predEntry = resolvedBiasPredictions[sessKey];
                    const sessBiasMandate: BiasMandate =
                      resolvedBiasMandates[sessKey] ?? predEntry?.mandate ?? 'AUTO_6TF';
                    const biasDirText =
                      sessBiasMandate === 'AUTO_6TF'
                        ? 'AUTO 6-TF'
                        : sessBiasMandate.replace('_ONLY', '');
                    const biasColorClass =
                      sessBiasMandate === 'BULLISH_ONLY'
                        ? 'text-emerald-300'
                        : sessBiasMandate === 'BEARISH_ONLY'
                          ? 'text-rose-300'
                          : sessBiasMandate === 'HOLD'
                            ? 'text-amber-300'
                            : 'text-cyan-300';
                    const predBasisText = predEntry?.basisSummary?.trim() || 'Carryover & News Meja 6';
                    const predConfPct = Math.round(Number(predEntry?.confidence ?? 58));
                    const predTooltip = [
                      predEntry?.rationale || 'Prediksi pra-sesi dari carryover sesi sebelumnya dan jadwal berita Forex Factory.',
                      predEntry?.catalystLabel ? `Katalis: ${predEntry.catalystLabel}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    const tfPairs: Array<{
                      tf: TopDownTimeframeKey;
                      adxKey: keyof SessionOcoParams;
                      diffKey: keyof SessionOcoParams;
                    }> = [
                      { tf: 'H4', adxKey: 'adxH4', diffKey: 'diffH4' },
                      { tf: 'H1', adxKey: 'adxH1', diffKey: 'diffH1' },
                      { tf: 'M30', adxKey: 'adxM30', diffKey: 'diffM30' },
                      { tf: 'M15', adxKey: 'adxM15', diffKey: 'diffM15' },
                      { tf: 'M5', adxKey: 'adxM5', diffKey: 'diffM5' },
                      { tf: 'M1', adxKey: 'adxM1', diffKey: 'diffM1' },
                    ];

                    const minScoreDelta = Math.round(currP.minScore - prevP.minScore);
                    const atrDelta = Number((currP.atrMult - prevP.atrMult).toFixed(1));

                    return (
                      <div
                        key={sessKey}
                        className={`p-3 rounded border ${
                          isCurrentWita
                            ? 'bg-[#091a24] border-cyan-400'
                            : 'bg-[#0b0f19] border-slate-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 pb-2 mb-2 border-b border-slate-800">
                          <div>
                            <div className="font-bold text-sm text-white flex items-center gap-1.5">
                              <span>Sesi {sessKey === 'NewYork' ? 'New York' : sessKey}</span>
                              {isCurrentWita && (
                                <span className="text-[10px] font-extrabold text-cyan-300">[AKTIF]</span>
                              )}
                            </div>
                            <div className="text-[11px] text-gray-400">
                              {getSessionTimeRangeLabel(sessKey)}
                            </div>
                          </div>
                          <div className="text-right text-[11px] font-mono leading-tight space-y-0.5 min-w-0">
                            {isCurrentWita ? (
                              <div className={`font-bold ${biasColorClass}`} title={predTooltip}>
                                BIAS {biasDirText}
                              </div>
                            ) : (
                              <>
                                <div className={`font-bold ${biasColorClass}`} title={predTooltip}>
                                  PREDIKSI {biasDirText}
                                </div>
                                <div
                                  className="text-[10px] text-slate-400 tabular-nums truncate max-w-[205px] ml-auto"
                                  title={predTooltip}
                                >
                                  Basis: {predBasisText} · {predConfPct}%
                                </div>
                              </>
                            )}
                            <div className="text-gray-300">
                              <span className={sessOrderMode === 'LIMIT' ? 'text-amber-300 font-bold' : 'text-sky-300 font-bold'}>
                                {sessOrderMode}
                              </span>{' '}
                              ·{' '}
                              <span className={sessAdxOp === 'LTE' ? 'text-purple-300 font-bold' : 'text-emerald-300 font-bold'}>
                                ADX {formatAdxOperatorSymbol(sessAdxOp)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Global Session Gates: Min Skor & ATR Mult */}
                        <div className="grid grid-cols-2 gap-2 pb-2 mb-2 border-b border-slate-800/80 text-[11px] font-mono tabular-nums">
                          <div>
                            <div className="text-[10px] text-gray-500">Min Skor 6-TF</div>
                            <div className="text-gray-300">
                              <span className="text-gray-500">{prevP.minScore}</span> &rarr;{' '}
                              <strong
                                className={
                                  minScoreDelta > 0
                                    ? 'text-emerald-300'
                                    : minScoreDelta < 0
                                    ? 'text-amber-300'
                                    : 'text-white'
                                }
                              >
                                {currP.minScore}
                                {minScoreDelta !== 0 && ` (${minScoreDelta > 0 ? `+${minScoreDelta}` : minScoreDelta})`}
                              </strong>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] text-gray-500">ATR Mult</div>
                            <div className="text-gray-300">
                              <span className="text-gray-500">{prevP.atrMult.toFixed(1)}x</span> &rarr;{' '}
                              <strong
                                className={
                                  atrDelta > 0
                                    ? 'text-emerald-300'
                                    : atrDelta < 0
                                    ? 'text-amber-300'
                                    : 'text-white'
                                }
                              >
                                {currP.atrMult.toFixed(1)}x
                                {atrDelta !== 0 && ` (${atrDelta > 0 ? `+${atrDelta.toFixed(1)}` : atrDelta.toFixed(1)})`}
                              </strong>
                            </div>
                          </div>
                        </div>

                        {/* Compact 6-TF Parameter Matrix (ADX & DIFF Lama -> Baru) */}
                        <div className="space-y-1 text-[11px] font-mono tabular-nums">
                          <div className="grid grid-cols-12 text-[10px] text-gray-500 font-bold pb-0.5">
                            <span className="col-span-2">TF</span>
                            <span className="col-span-5 text-right">ADX ({formatAdxOperatorSymbol(sessAdxOp)})</span>
                            <span className="col-span-5 text-right">DIFF (&ge;)</span>
                          </div>
                          {tfPairs.map(({ tf, adxKey, diffKey }) => {
                            const oldAdx = prevP[adxKey];
                            const newAdx = currP[adxKey];
                            const dAdx = Math.round(newAdx - oldAdx);
                            const oldDiff = prevP[diffKey];
                            const newDiff = currP[diffKey];
                            const dDiff = Number((newDiff - oldDiff).toFixed(1));
                            const diffLim = AUDITOR_PARAM_LIMITS[diffKey];

                            return (
                              <div
                                key={tf}
                                title={`ADX(${tf}) bebas [0..100] · DI_Diff(${tf}) [${diffLim.min}..${diffLim.max}] maks ±${diffLim.step}`}
                                className="grid grid-cols-12 items-center py-0.5 border-b border-slate-900/90"
                              >
                                <span className="col-span-2 font-bold text-gray-200">{tf}</span>
                                <span className="col-span-5 text-right">
                                  <span className="text-gray-500">{oldAdx}</span>
                                  <span className="text-gray-600 mx-0.5">&rarr;</span>
                                  <strong
                                    className={
                                      dAdx > 0
                                        ? 'text-emerald-300'
                                        : dAdx < 0
                                        ? 'text-amber-300'
                                        : 'text-white'
                                    }
                                  >
                                    {newAdx}
                                  </strong>
                                  {dAdx !== 0 && (
                                    <span className={`text-[9px] ml-0.5 ${dAdx > 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                                      ({dAdx > 0 ? `+${dAdx}` : dAdx})
                                    </span>
                                  )}
                                </span>
                                <span className="col-span-5 text-right">
                                  <span className="text-gray-500">{oldDiff.toFixed(1)}</span>
                                  <span className="text-gray-600 mx-0.5">&rarr;</span>
                                  <strong
                                    className={
                                      dDiff > 0
                                        ? 'text-emerald-300'
                                        : dDiff < 0
                                        ? 'text-amber-300'
                                        : 'text-white'
                                    }
                                  >
                                    {newDiff.toFixed(1)}
                                  </strong>
                                  {dDiff !== 0 && (
                                    <span className={`text-[9px] ml-0.5 ${dDiff > 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                                      ({dDiff > 0 ? `+${dDiff.toFixed(1)}` : dDiff.toFixed(1)})
                                    </span>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Dialog Action Bar */}
        <div className="px-4 py-3 bg-[#151c2f] border-t-4 border-[#0a0d16] flex items-center justify-between gap-3 shrink-0">
          <span className="font-vt text-base text-gray-400">
            Tekan ESC atau tombol Tutup untuk kembali ke ruangan kantor
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#334155] hover:bg-[#475569] text-white border-2 border-[#94a3b8] font-vt text-lg leading-none cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
