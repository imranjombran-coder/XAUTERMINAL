import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Cctv,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { SettingsModal } from './components/SettingsModal';
import { KillSwitchModal } from './components/KillSwitchModal';
import { TerminalToast, ToastMessage } from './components/TerminalToast';
import { TerminalLogs } from './components/TerminalLogs';
import {
  DESKS_META,
  DeskNumber,
  PixelOfficeRoom,
} from './components/PixelOfficeRoom';
import {
  CctvChannel,
  FloatingCctvOverlay,
  isIctTeamLog,
} from './components/FloatingCctvOverlay';
import { EngineDeskModal, AuditorTestResult } from './components/EngineDeskModal';
import { IctDmsRingSquadModal } from './components/IctDmsRingSquadModal';
import { HamburgerButton, TerminalNavDrawer } from './components/TerminalNavDrawer';
import { WallLcdExpandedOverlay } from './components/WallLcdExpandedOverlay';
import { SessionTargetProgressBar } from './components/SessionTargetProgressBar';
import type { WallLcdMonitorId } from './components/office3d/officeLayout';
import type { WallChartInterval } from './components/wallstreet/WallStreetTradingViewPanel';
import type { MonitorBTab } from './components/wallstreet/WallStreetPnlMonitor';
import {
  LocalDbBackupData,
  LocalDbBackupSummary,
  getLastLocalSavedAt,
  localDb,
  subscribeLocalDbSavedAt,
  touchLocalDbSavedAt,
} from './utils/localDb';

import {
  AdxOperator,
  AiAuditorDualTeamApprovalSnapshot,
  AiAuditorLearningBundle,
  AiAuditorState,
  AllSessionAdxOperators,
  AllSessionBiasMandates,
  AllSessionBiasPredictions,
  AllSessionOcoParams,
  AllSessionOrderModes,
  AtrVolatilitySynergySnapshot,
  AuditorAntiDeadlockSnapshot,
  AuditorDeliveryEvent,
  AuditorDeliveryStop,
  AuditorDirective,
  AuditorLesson,
  AuditorModelId,
  BiasMandate,
  CapitalEntry,
  CompoundingPlanConfig,
  CrossDeskLearningProfile,
  DeskDirectivesMap,
  DirectiveRetroEvaluation,
  DownTopFlipSnapshot,
  DualSessionTargetSnapshot,
  EffectiveDirectionalBias,
  EngineFeedData,
  ExnessAccountSummary,
  ExnessOpenPosition,
  ExnessPendingOrder,
  FlipVetoEvent,
  GlobalSessionClockSnapshot,
  IctDmsRingSquadSnapshot,
  LiquiditySweepSnapshot,
  MarketStructureSnapshot,
  Meja6NewsIntelSnapshot,
  OcoEngineSnapshot,
  OfficeMood,
  PriorityLeg,
  RingSquadAgentId,
  ScoutRelayEvent,
  SessionBiasFilterMode,
  SessionTargetTeamKey,
  SlRiskDirectivesMap,
  TeamDeskId,
  TeamDeskParameters,
  TeamLessonRecord,
  TeamMistakeTelemetry,
  TerminalLog,
  TradeRecord,
  TradingSessionKey,
} from './types/terminal';

import {
  DEFAULT_ALL_SESSION_ADX_OPERATORS,
  DEFAULT_ALL_SESSION_BIAS_MANDATES,
  DEFAULT_ALL_SESSION_ORDER_MODES,
  DEFAULT_ALL_SESSION_PARAMS,
  DEFAULT_TEAM_TELEMETRY,
  ExnessConfig,
  OCO_CONSTANTS,
  STORAGE_KEYS,
  computeAdaptiveCompoundingLot,
  computeAdaptiveM1SlUsd,
  computeDmsAndAsymmetricOco,
  computeScaledLot,
  formatAdxOperatorSymbol,
  formatRupiahPlain,
  getDefaultAiAuditorLearningBundle,
  getDefaultSessionBiasPredictions,
  getGlobalSessionClock,
  getStoredAdaptiveLearning,
  getStoredAiAuditorLearningBundle,
  getStoredAiAuditorState,
  getStoredAuditorDirective,
  getStoredAuditorLessons,
  getStoredCapitalEntries,
  getStoredCompoundingPlan,
  getStoredCooldownUntil,
  getStoredExnessConfig,
  getStoredFlipTimestamps,
  getStoredSessionAdxOperators,
  getStoredSessionBiasMandates,
  getStoredSessionBiasPredictions,
  getStoredSessionOrderModes,
  getStoredSoundMuted,
  getStoredTrades,
  enforceActiveSessionBiasMandates,
  getWitaMarketStatus,
  getWitaTradingSession,
  normalizeAiAuditorLearningBundle,
  normalizeAiAuditorState,
  passesAdxCondition,
  sanitizeAllSessionAdxOperators,
  sanitizeAllSessionBiasMandates,
  sanitizeAllSessionBiasPredictions,
  sanitizeAllSessionOrderModes,
  sanitizeCompoundingPlan,
  sanitizeDeskDirectivesMap,
  sanitizeFirestoreDocId,
  sanitizeSlRiskDirectivesMap,
  sanitizeTeamDeskParameters,
  saveStoredAdaptiveLearning,
  saveStoredAiAuditorLearningBundle,
  saveStoredAiAuditorState,
  saveStoredAuditorDirective,
  saveStoredAuditorLessons,
  saveStoredBaseBalanceIdr,
  saveStoredCapitalEntries,
  saveStoredCompoundingPlan,
  saveStoredCooldownUntil,
  saveStoredFlipTimestamps,
  saveStoredSessionAdxOperators,
  saveStoredSessionBiasMandates,
  saveStoredSessionBiasPredictions,
  saveStoredSessionOrderModes,
  saveStoredTrades,
  toAccountIdr,
} from './utils/storage';
import {
  playBuzzError,
  playCoinsFall,
  playKaChing,
  playRadarSiren,
  playSwoosh,
  setSoundMuted,
} from './utils/soundEffects';
import { safeFetchJson } from './utils/safeFetchJson';

interface PlacedPendingPayload {
  orderId: string;
  direction: 'BUY' | 'SELL';
  orderType: 'BUY_STOP' | 'SELL_STOP' | 'BUY_LIMIT' | 'SELL_LIMIT';
  price: number;
  sl: number;
  tp: number;
  volume: number;
  createdAt?: string;
}

interface NewlyActivatedPositionPayload {
  id: string;
  direction: 'BUY' | 'SELL';
  openPrice: number;
  sl: number;
  tp: number;
  volume: number;
}

interface AudioEventsPayload {
  radarBreakout?: boolean;
  orderFilled?: boolean;
  slMovedBe?: boolean;
  tradeWin?: boolean;
  tradeLossOrCooldown?: boolean;
}

/**
 * Wrapper fetch dengan AbortController timeout agar koneksi ISP/proxy yang macet
 * tidak pernah membekukan loop 24/5 (`isTickBusyRef` / `isSyncingBrokerRef` / `isAuditorWorkingRef`).
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 20000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: init.signal ?? controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

class ModalErrorBoundary extends React.Component<
  { title: string; onClose: () => void; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { title: string; onClose: () => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || 'Gagal merender panel modal.',
    };
  }

  componentDidCatch(error: Error) {
    console.error(`[MODAL-BOUNDARY:${this.props.title}]`, error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 font-mono"
          onClick={this.props.onClose}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-md w-full bg-[#11161f] border border-rose-500/80 rounded-[3px] p-4 space-y-3 text-slate-100"
          >
            <div className="text-rose-300 font-bold text-sm">
              Gagal Memuat {this.props.title}
            </div>
            <p className="text-xs text-slate-300 break-words leading-relaxed">
              {this.state.message}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-[2px] cursor-pointer"
              >
                Coba Lagi
              </button>
              <button
                type="button"
                onClick={this.props.onClose}
                className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold rounded-[2px] cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  // Track apakah mesin dihentikan otomatis oleh jeda akhir pekan agar bisa auto-resume Senin WITA (24/5)
  const pausedByWeekendRef = useRef<boolean>(false);
  // 1. Core Configuration & Security State
  const [exnessConfig, setExnessConfig] = useState<ExnessConfig>(() => localDb.getExnessConfig());
  const exnessConfigRef = useRef<ExnessConfig>(exnessConfig);
  exnessConfigRef.current = exnessConfig;

  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'exness' | 'backup'>('exness');
  const [lastLocalSavedAt, setLastLocalSavedAt] = useState<string | null>(() => getLastLocalSavedAt());
  const openSettingsModal = useCallback((section: 'exness' | 'backup' = 'exness') => {
    setSettingsInitialSection(section);
    setIsSettingsOpen(true);
  }, []);
  const [isKillSwitchModalOpen, setIsKillSwitchModalOpen] = useState<boolean>(false);
  const [isFrontLogCollapsed, setIsFrontLogCollapsed] = useState<boolean>(false);
  const [isFrontLogExpanded, setIsFrontLogExpanded] = useState<boolean>(false);
  const [killSwitchActive, setKillSwitchActive] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.KILL_SWITCH) === 'true';
    } catch {
      return false;
    }
  });
  const killSwitchActiveRef = useRef<boolean>(killSwitchActive);
  killSwitchActiveRef.current = killSwitchActive;

  // 2. Live Market Engine Feed (Spot BBO Bid/Ask, Spread, USD/IDR, ADX(14) H4+M15 & Dynamic Breakout Stop Distance)
  const [feedData, setFeedData] = useState<EngineFeedData>({
    xauusd: 2685.5,
    xauusdChange: 0,
    bid: 2685.4,
    ask: 2685.6,
    spread: 0.2,
    priceSource: 'Swissquote Spot BBO',
    usdIdr: 15850,
    adx14: 24.2,
    adxH4Slope: 0.4,
    diDiffH4: 5.3,
    adxM15: 22.8,
    adxM15Slope: 0.9,
    adxM1: 18.5,
    adxM1Slope: 0.5,
    adxEffective: 23.64,
    plusDi14: 24.1,
    minusDi14: 18.2,
    diDiff: 5.9,
    dmsBias: 'BULLISH',
    ocoDistanceUsd: 2.1,
    buyStopDistanceUsd: 2.84,
    sellStopDistanceUsd: 1.58,
    limitLegDistanceUsd: 1.58,
    stopLegDistanceUsd: 2.84,
    priorityLeg: 'LIMIT',
    effectiveBias: 'BULLISH',
    biasAlignmentStatus: 'ALIGNED',
    ocoBracketPairLabel: 'BUY_LIMIT + BUY_STOP',
    adaptiveSlUsd: 4.0,
    adaptiveSlTierLabel: 'M1 Moderat (18-22.9)',
    activeOrderMode: getStoredSessionOrderModes()[getWitaTradingSession()],
    sessionOrderModes: getStoredSessionOrderModes(),
    activeAdxOperator: getStoredSessionAdxOperators()[getWitaTradingSession()],
    sessionAdxOperators: getStoredSessionAdxOperators(),
    activeBiasMandate: getStoredSessionBiasMandates()[getWitaTradingSession()],
    sessionBiasMandates: getStoredSessionBiasMandates(),
    sessionBiasPredictions: getStoredSessionBiasPredictions(),
    entryAllowed: false,
    antiFakeoutReason: 'ADX(H4) 24.2 < Target 33, OCO searah bias ditahan (Sideways)',
    adxSource: 'Top-Down 6-TF Wilder ADX(14) H4→H1→M30→M15→M5→M1 · DSM & DI_Diff',
    updatedAt: new Date().toISOString(),
  });
  const [isRefreshingFeeds, setIsRefreshingFeeds] = useState<boolean>(false);
  const [isReanalyzingStructure, setIsReanalyzingStructure] = useState<boolean>(false);
  const [isReevaluatingFlip, setIsReevaluatingFlip] = useState<boolean>(false);
  const [newsIntel, setNewsIntel] = useState<Meja6NewsIntelSnapshot | null>(null);
  const [isRefreshingNewsIntel, setIsRefreshingNewsIntel] = useState<boolean>(false);
  const lastNewsFeedLogSigRef = useRef<string>('');
  const lastNewsAiLogSigRef = useRef<string>('');
  const lastPsychIntelLogSigRef = useRef<string>('');
  const feedDataRef = useRef<EngineFeedData>(feedData);
  feedDataRef.current = feedData;

  // 3. Trading Journal & Capital Ledger State (100% LocalStorage via localDb)
  const LEDGER_AUTO_RESET_LOCAL_KEY = 'xauusd_auto_ledger_reset_local_v2';

  const [trades, setTrades] = useState<TradeRecord[]>(() => {
    try {
      if (localStorage.getItem(LEDGER_AUTO_RESET_LOCAL_KEY) !== 'done') return [];
    } catch {
      // ignore
    }
    return localDb.getTrades();
  });
  const tradesRef = useRef<TradeRecord[]>(trades);
  tradesRef.current = trades;

  const [capitalEntries, setCapitalEntries] = useState<CapitalEntry[]>(() => {
    try {
      if (localStorage.getItem(LEDGER_AUTO_RESET_LOCAL_KEY) !== 'done') return [];
    } catch {
      // ignore
    }
    return localDb.getCapitalEntries();
  });
  const capitalEntriesRef = useRef<CapitalEntry[]>(capitalEntries);
  capitalEntriesRef.current = capitalEntries;

  // Meja 7: AI Auditor Session-Based Optimization State (Auto-Evaluasi per 5 Trade · LocalStorage)
  const [auditorState, setAuditorState] = useState<AiAuditorState>(() => localDb.getAuditorState());
  const auditorStateRef = useRef<AiAuditorState>(auditorState);
  auditorStateRef.current = auditorState;
  const [sessionOrderModes, setSessionOrderModes] = useState<AllSessionOrderModes>(() =>
    localDb.getSessionOrderModes()
  );
  const sessionOrderModesRef = useRef<AllSessionOrderModes>(sessionOrderModes);
  sessionOrderModesRef.current = sessionOrderModes;
  const [sessionAdxOperators, setSessionAdxOperators] = useState<AllSessionAdxOperators>(() =>
    localDb.getSessionAdxOperators()
  );
  const sessionAdxOperatorsRef = useRef<AllSessionAdxOperators>(sessionAdxOperators);
  sessionAdxOperatorsRef.current = sessionAdxOperators;
  const [sessionBiasMandates, setSessionBiasMandates] = useState<AllSessionBiasMandates>(() =>
    localDb.getSessionBiasMandates()
  );
  const sessionBiasMandatesRef = useRef<AllSessionBiasMandates>(sessionBiasMandates);
  sessionBiasMandatesRef.current = sessionBiasMandates;
  const [sessionBiasPredictions, setSessionBiasPredictions] = useState<AllSessionBiasPredictions>(
    () => getStoredSessionBiasPredictions()
  );
  const sessionBiasPredictionsRef = useRef<AllSessionBiasPredictions>(sessionBiasPredictions);
  sessionBiasPredictionsRef.current = sessionBiasPredictions;
  const [auditorDirective, setAuditorDirective] = useState<AuditorDirective | null>(() =>
    localDb.getAuditorDirective()
  );
  const auditorDirectiveRef = useRef<AuditorDirective | null>(auditorDirective);
  auditorDirectiveRef.current = auditorDirective;
  const [auditorLessons, setAuditorLessons] = useState<AuditorLesson[]>(() =>
    localDb.getAuditorLessons()
  );
  const auditorLessonsRef = useRef<AuditorLesson[]>(auditorLessons);
  auditorLessonsRef.current = auditorLessons;
  const [learningBundle, setLearningBundle] = useState<AiAuditorLearningBundle>(() =>
    localDb.getLearningBundle()
  );
  const learningBundleRef = useRef<AiAuditorLearningBundle>(learningBundle);
  learningBundleRef.current = learningBundle;
  const [compoundingPlan, setCompoundingPlan] = useState<CompoundingPlanConfig>(() =>
    localDb.getCompoundingPlan()
  );
  const compoundingPlanRef = useRef<CompoundingPlanConfig>(compoundingPlan);
  compoundingPlanRef.current = compoundingPlan;
  const [teamTelemetry, setTeamTelemetry] = useState<TeamMistakeTelemetry>(DEFAULT_TEAM_TELEMETRY);
  const [crossDeskLearning, setCrossDeskLearning] = useState<CrossDeskLearningProfile | null>(null);
  const [isResettingLedger, setIsResettingLedger] = useState<boolean>(false);
  const isResettingLedgerRef = useRef<boolean>(false);
  const lastSyncedLearningSigRef = useRef<string>('');
  const lastSavedSessionTargetsSigRef = useRef<string>('');
  const hasRestoredLocalSessionTargetsRef = useRef<boolean>(false);
  const ledgerResetCutoffMsRef = useRef<number>(
    (() => {
      try {
        const raw = Number(localStorage.getItem('xauusd_ledger_reset_cutoff_v1') || '0');
        return Number.isFinite(raw) && raw > 0 ? raw : 0;
      } catch {
        return 0;
      }
    })()
  );
  const [auditorDelivery, setAuditorDelivery] = useState<AuditorDeliveryEvent | null>(null);
  const auditorDeliveryClearTimerRef = useRef<number | null>(null);
  const [scoutRelayEvent, setScoutRelayEvent] = useState<ScoutRelayEvent | null>(null);
  const lastScoutRelayIdRef = useRef<string>('');
  const [flipVetoEvent, setFlipVetoEvent] = useState<FlipVetoEvent | null>(null);
  const lastFlipVetoIdRef = useRef<string>('');
  const [isResyncingAtrRules, setIsResyncingAtrRules] = useState<boolean>(false);
  const [selectedRingAgent, setSelectedRingAgent] = useState<RingSquadAgentId | null>(null);
  const [isTogglingRingSquad, setIsTogglingRingSquad] = useState<boolean>(false);
  const [isEvaluatingRingSquad, setIsEvaluatingRingSquad] = useState<boolean>(false);
  const seenRingLogIdsRef = useRef<Set<string>>(new Set());
  const lastLoggedMeja5GuardReportIdRef = useRef<string>('');
  const lastFlipScoutDebugSigRef = useRef<string>('');
  const auditorCooldownUntilRef = useRef<number>(
    getStoredAuditorDirective()?.action === 'COOLDOWN'
      ? Math.min(Date.now() + 5 * 60_000, getStoredAuditorDirective()?.cooldownUntil || 0)
      : 0
  );
  const [activeWitaSession, setActiveWitaSession] = useState<TradingSessionKey>(() =>
    getWitaTradingSession()
  );
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState<boolean>(false);
  const [isAuditorWorking, setIsAuditorWorking] = useState<boolean>(false);
  const isAuditorWorkingRef = useRef<boolean>(false);
  const [auditorError, setAuditorError] = useState<string>('');
  const [isTestingAi, setIsTestingAi] = useState<boolean>(false);
  const [auditorTestResult, setAuditorTestResult] = useState<AuditorTestResult | null>(null);
  const lastAutoAuditBucketRef = useRef<number>(
    Math.floor((getStoredAiAuditorState().lastAuditedClosedCount || 0) / 5)
  );
  const lastAutoAuditAttemptAtRef = useRef<number>(0);
  const runEngineTickRef = useRef<(() => Promise<void>) | null>(null);
  const runAiAuditRef = useRef<
    | ((
        isManual: boolean,
        conflictContext?: {
          session: string;
          currentMandate: string;
          live6TfBias: string;
          live6TfScore: number;
          consecutiveTicks: number;
          reason: string;
        },
        lossStreakContext?: {
          session: string;
          consecutiveLosses: number;
          lastMeetingSummary: string;
          reason: string;
          triggeredAt?: string;
        },
        slPatternContext?: {
          session: string;
          patternCode: string;
          affectedSide: 'BUY' | 'SELL' | 'ALL';
          summary: string;
          reason: string;
          triggeredAt?: string;
        }
      ) => Promise<void>)
    | null
  >(null);

  // Subscribe to LocalStorage save timestamp so the header indicator updates live
  useEffect(() => {
    const initialSaved = getLastLocalSavedAt();
    if (initialSaved) {
      setLastLocalSavedAt(initialSaved);
    }
    return subscribeLocalDbSavedAt((iso) => {
      setLastLocalSavedAt(iso);
    });
  }, []);

  // Restore saved Session Targets (sessionPnL & Lock status) from LocalStorage to backend on startup
  useEffect(() => {
    if (hasRestoredLocalSessionTargetsRef.current) return;
    hasRestoredLocalSessionTargetsRef.current = true;
    const savedTargets = localDb.getSessionTargets();
    if (!savedTargets) return;
    void fetchWithTimeout(
      '/api/session-targets/restore',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionTargets: savedTargets,
          forceOverwrite: false,
        }),
      },
      10000
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.success && json.sessionTargets) {
          setFeedData((prev) => ({ ...prev, sessionTargets: json.sessionTargets }));
          setEngineSnapshot((prev) => ({ ...prev, sessionTargets: json.sessionTargets }));
        }
      })
      .catch(() => {});
  }, []);

  // 4. Exness Account Balance / Equity / Free Margin State
  const [exnessBalanceRefreshKey, setExnessBalanceRefreshKey] = useState<number>(0);
  const [isSyncingBroker, setIsSyncingBroker] = useState<boolean>(false);
  const isSyncingBrokerRef = useRef<boolean>(false);
  const lastSyncedExnessBalanceRef = useRef<number | null>(null);
  const [exnessAccount, setExnessAccount] = useState<ExnessAccountSummary>({
    status: 'idle',
    balance: null,
    equity: null,
    freeMargin: null,
    currency: 'IDR',
  });
  const exnessAccountRef = useRef<ExnessAccountSummary>(exnessAccount);
  exnessAccountRef.current = exnessAccount;

  // 5. 3D Trading Floor & Curved 5-LCD Wall Interactive State
  const [selectedDesk, setSelectedDesk] = useState<DeskNumber | null>(null);
  const [monitorBTab, setMonitorBTab] = useState<MonitorBTab>('PNL');
  const [wallChartInterval, setWallChartInterval] = useState<WallChartInterval>('15');
  const [expandedWallLcd, setExpandedWallLcd] = useState<WallLcdMonitorId | null>(null);
  const [activeCctvChannel, setActiveCctvChannel] = useState<CctvChannel | null>(null);
  const [lastSeenCctvCounts, setLastSeenCctvCounts] = useState<{ OCO: number; ICT: number }>({
    OCO: 0,
    ICT: 0,
  });
  const [isNavDrawerOpen, setIsNavDrawerOpen] = useState<boolean>(false);
  const [show3dLabels, setShow3dLabels] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(getStoredSoundMuted());
  const [hudNowMs, setHudNowMs] = useState<number>(() => Date.now());

  const [isEngineRunning, setIsEngineRunning] = useState<boolean>(false);
  const isEngineRunningRef = useRef<boolean>(false);
  isEngineRunningRef.current = isEngineRunning;

  const [alertPulseUntil, setAlertPulseUntil] = useState<number>(0);
  const [journalPulseUntil, setJournalPulseUntil] = useState<number>(0);
  const [radarBreakoutPulseActive, setRadarBreakoutPulseActive] = useState<boolean>(false);
  const radarBreakoutTimerRef = useRef<number | null>(null);
  const [officeMood, setOfficeMood] = useState<OfficeMood>('NEUTRAL');
  const officeMoodTimerRef = useRef<number | null>(null);

  const triggerRadarBreakoutPulse = useCallback((durationMs = 5500) => {
    if (radarBreakoutTimerRef.current !== null) {
      window.clearTimeout(radarBreakoutTimerRef.current);
      radarBreakoutTimerRef.current = null;
    }
    setRadarBreakoutPulseActive(true);
    radarBreakoutTimerRef.current = window.setTimeout(() => {
      setRadarBreakoutPulseActive(false);
      radarBreakoutTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (radarBreakoutTimerRef.current !== null) {
        window.clearTimeout(radarBreakoutTimerRef.current);
      }
    };
  }, []);

  const triggerOfficeMood = useCallback(
    (status: TradeRecord['status'], pnlIdr?: number, customDurationMs?: number) => {
      const isClosedStatus = status === 'WIN' || status === 'LOSS' || status === 'BE';
      if (!isClosedStatus) return;

      const isWin = status === 'WIN' || (pnlIdr !== undefined && pnlIdr > 0);
      if (officeMoodTimerRef.current !== null) {
        window.clearTimeout(officeMoodTimerRef.current);
        officeMoodTimerRef.current = null;
      }
      const nextMood: OfficeMood = isWin ? 'PARTY' : 'MEETING';
      const durationMs = customDurationMs ?? (isWin ? 10_000 : 30_000);
      setOfficeMood(nextMood);
      officeMoodTimerRef.current = window.setTimeout(() => {
        setOfficeMood('NEUTRAL');
        officeMoodTimerRef.current = null;
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (officeMoodTimerRef.current !== null) {
        window.clearTimeout(officeMoodTimerRef.current);
        officeMoodTimerRef.current = null;
      }
      if (auditorDeliveryClearTimerRef.current !== null) {
        window.clearTimeout(auditorDeliveryClearTimerRef.current);
        auditorDeliveryClearTimerRef.current = null;
      }
    };
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      setSoundMuted(next);
      return next;
    });
  }, []);

  const flipTimestampsRef = useRef<number[]>(getStoredFlipTimestamps());
  const cooldownUntilRef = useRef<number>(getStoredCooldownUntil());
  const learningRef = useRef(getStoredAdaptiveLearning());
  const resetBackendSyncRef = useRef<boolean>(false);
  const isTickBusyRef = useRef<boolean>(false);
  const lastLoggedHoldMsgRef = useRef<string>('');
  const lastLoggedApiErrRef = useRef<string>('');
  const lastGatewayDiagRef = useRef<string>('');
  const authRejectedKeyRef = useRef<string>('');
  const prevAdxPassedRef = useRef<boolean | null>(null);
  const lastProcessedClosedIdsRef = useRef<Set<string>>(new Set());

  const initialScale = computeScaledLot(null, exnessConfig.baseBalanceIdr);
  const initialWita = getWitaMarketStatus();
  const initialWitaSession = getWitaTradingSession();
  const initialSessionParams =
    auditorStateRef.current.currentParams[initialWitaSession];
  const initialOrderMode = sessionOrderModesRef.current[initialWitaSession] ?? 'STOP';
  const initialAdxOperator = sessionAdxOperatorsRef.current[initialWitaSession] ?? 'GTE';
  const initialBiasMandate = sessionBiasMandatesRef.current[initialWitaSession] ?? 'AUTO_6TF';
  const initialAdaptiveSl = computeAdaptiveM1SlUsd(18.5);
  const [engineSnapshot, setEngineSnapshot] = useState<OcoEngineSnapshot>({
    isRunning: false,
    condition: initialWita.isWeekend ? 'MARKET_CLOSED_WEEKEND' : 'IDLE',
    statusLabel: initialWita.isWeekend
      ? 'MARKET CLOSED - AKHIR PEKAN'
      : 'MESIN STANDBY · KLIK START ROBOT ENGINE',
    activeDesk: 0,
    activeSession: initialWitaSession,
    activeSessionParams: initialSessionParams,
    activeOrderMode: initialOrderMode,
    sessionOrderModes: sessionOrderModesRef.current,
    activeAdxOperator: initialAdxOperator,
    sessionAdxOperators: sessionAdxOperatorsRef.current,
    activeBiasMandate: initialBiasMandate,
    sessionBiasMandates: sessionBiasMandatesRef.current,
    effectiveBias: initialBiasMandate === 'HOLD' ? 'HOLD' : 'BULLISH',
    biasAlignmentStatus: initialBiasMandate === 'HOLD' ? 'HOLD' : 'ALIGNED',
    priorityLeg: 'LIMIT',
    ocoBracketPairLabel: initialBiasMandate === 'HOLD' ? 'HOLD' : 'BUY_LIMIT + BUY_STOP',
    adaptiveSlUsd: initialAdaptiveSl.slUsd,
    adaptiveSlTierLabel: initialAdaptiveSl.tierLabel,
    lotSize: initialScale.lotSize,
    nextScaleTargetIdr: initialScale.nextTargetBalanceIdr,
    baseBalanceIdr: exnessConfig.baseBalanceIdr,
    adx14: 24.2,
    adxH4Slope: 0.4,
    diDiffH4: 5.3,
    adxM15: 22.8,
    adxM15Slope: 0.9,
    adxM1: 18.5,
    adxM1Slope: 0.5,
    adxEffective: 23.64,
    plusDi14: 24.1,
    minusDi14: 18.2,
    diDiff: 5.9,
    dmsBias: 'BULLISH',
    adxPassed: passesAdxCondition(24.2, initialSessionParams.adxH4, initialAdxOperator),
    entryAllowed: false,
    antiFakeoutReason: `ADX(H4) 24.2 (${formatAdxOperatorSymbol(initialAdxOperator)} ${initialSessionParams.adxH4}), OCO Searah Bias standby`,
    ocoDistanceUsd: 2.1,
    buyStopDistanceUsd: 2.84,
    sellStopDistanceUsd: 1.58,
    limitLegDistanceUsd: 1.58,
    stopLegDistanceUsd: 2.84,
    currentAdxThreshold: initialSessionParams.adxH4,
    consecutiveWins: learningRef.current.consecutiveWins,
    consecutiveLosses: learningRef.current.consecutiveLosses,
    bid: 2685.4,
    ask: 2685.6,
    openPositions: [],
    pendingOrders: [],
    flipsLastHour: flipTimestampsRef.current.length,
    cooldownUntil: cooldownUntilRef.current,
    lastBeStatus: 'Menunggu posisi terbuka',
    lastTrailStatus: 'Step Trailing +$1.5 -> SL +$0.5',
    lastFlipInfo: 'Belum ada flip',
    lastSyncAt: '',
    lastError: '',
    lastRawResponse: '',
    isWeekendWita: initialWita.isWeekend,
    witaTimeLabel: initialWita.displayLabel,
  });

  // Keep footer cooldown timer ticking smoothly every second while cooldown is active
  useEffect(() => {
    if (engineSnapshot.cooldownUntil <= Date.now()) return;
    setHudNowMs(Date.now());
    const timer = window.setInterval(() => {
      setHudNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [engineSnapshot.cooldownUntil]);

  // 6. Terminal Logs & CCTV Auto-Cleanup (Meja 1–6: tiap 2 jam atau saat mencapai 500 entri)
  const CCTV_AUTO_CLEANUP_INTERVAL_MS = 2 * 60 * 60 * 1000;
  const CCTV_AUTO_CLEANUP_MAX_ENTRIES = 500;
  const ICT_LOG_MAX_ENTRIES = 200;
  const MEJA7_LOG_MAX_ENTRIES = 40;

  const isMeja7AuditLog = useCallback((log: Pick<TerminalLog, 'division'>): boolean => {
    const div = String(log.division || '').toUpperCase();
    return div.includes('MEJA 7') || div.includes('[7.') || div.includes('AI AUDITOR');
  }, []);

  const isMeja1To6CctvLog = useCallback(
    (log: Pick<TerminalLog, 'division' | 'message'>): boolean => {
      return !isIctTeamLog(log) && !isMeja7AuditLog(log);
    },
    [isMeja7AuditLog]
  );

  const lastCctvAutoCleanupAtRef = useRef<number>(Date.now());
  const lastHandledAutoCleanIdRef = useRef<string>('');
  const [lastCctvAutoCleanupAt, setLastCctvAutoCleanupAt] = useState<string | null>(null);

  const [logs, setLogs] = useState<TerminalLog[]>([
    {
      id: 'boot-1',
      timestamp: new Date().toLocaleTimeString('id-ID'),
      createdAtMs: Date.now(),
      division: '[OCO.SYS]',
      message: initialWita.isWeekend
        ? `MARKET CLOSED - AKHIR PEKAN (${initialWita.displayLabel}). Mesin OCO dinonaktifkan otomatis hingga Senin pagi WITA.`
        : `Mechanical OCO & Down-Top FLIP Engine siap (Loop 8 Detik). AI Indicator (Pure Wilder ADX/DMS) menganalisa Pullback/Reversal, Auto Partial TP 50%, Liquidity Sweep, OCO Top-Down (H4→M1), FLIP Down-Top (M1→H4 + CHoCH/MSS/Sweep), Compounding Live Exness Balance (Risk Cap Fleksibel Boost A+), Reward SL+ Toast Bir, dan Ruang Rapat Evaluasi 30 Detik saat SL BE / SL-.`,
      type: initialWita.isWeekend ? 'warning' : 'info',
    },
  ]);

  const appendLog = useCallback(
    (division: string, message: string, type: TerminalLog['type'] = 'info') => {
      const nowMs = Date.now();
      const timeLabel = new Date(nowMs).toLocaleTimeString('id-ID');
      const entry: TerminalLog = {
        id: `log-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: timeLabel,
        createdAtMs: nowMs,
        division,
        message,
        type,
      };

      setLogs((prev) => {
        const nextRaw = [...prev, entry];
        const meja1To6Logs: TerminalLog[] = [];
        const meja7Logs: TerminalLog[] = [];
        const ictChannelLogs: TerminalLog[] = [];

        for (const item of nextRaw) {
          if (isIctTeamLog(item)) {
            ictChannelLogs.push(item);
          } else if (isMeja7AuditLog(item)) {
            meja7Logs.push(item);
          } else {
            meja1To6Logs.push(item);
          }
        }

        const boundedIct =
          ictChannelLogs.length > ICT_LOG_MAX_ENTRIES
            ? ictChannelLogs.slice(-ICT_LOG_MAX_ENTRIES)
            : ictChannelLogs;
        const boundedMeja7 =
          meja7Logs.length > MEJA7_LOG_MAX_ENTRIES
            ? meja7Logs.slice(-MEJA7_LOG_MAX_ENTRIES)
            : meja7Logs;

        const intervalElapsed = nowMs - lastCctvAutoCleanupAtRef.current >= CCTV_AUTO_CLEANUP_INTERVAL_MS;
        const reachedCountLimit = meja1To6Logs.length >= CCTV_AUTO_CLEANUP_MAX_ENTRIES;

        if (reachedCountLimit || (intervalElapsed && meja1To6Logs.length > 1)) {
          const reason = reachedCountLimit ? 'COUNT_500' : 'INTERVAL_2H';
          const purgedCount = isMeja1To6CctvLog(entry)
            ? Math.max(0, meja1To6Logs.length - 1)
            : meja1To6Logs.length;
          const cleanupNotice: TerminalLog = {
            id: `cctv-autoclean-${reason}-${nowMs}`,
            timestamp: timeLabel,
            createdAtMs: nowMs,
            division: '[6. JURNAL CCTV]',
            message:
              reason === 'COUNT_500'
                ? `Pembersihan otomatis log CCTV (Meja 1–6): batas ${CCTV_AUTO_CLEANUP_MAX_ENTRIES} entri tercapai (${purgedCount} log lama dibersihkan) untuk menjaga performa terminal tetap ringan & responsif.`
                : `Pembersihan otomatis berkala (2 jam): ${purgedCount} entri log CCTV (Meja 1–6) dibersihkan untuk menjaga performa terminal tetap ringan & responsif.`,
            type: 'cyber',
          };

          const keptNewMeja1To6 = isMeja1To6CctvLog(entry) ? [cleanupNotice, entry] : [cleanupNotice];
          return [...boundedIct, ...boundedMeja7, ...keptNewMeja1To6].sort(
            (a, b) => (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0)
          );
        }

        if (
          boundedIct.length === ictChannelLogs.length &&
          boundedMeja7.length === meja7Logs.length
        ) {
          return nextRaw;
        }
        return [...boundedIct, ...boundedMeja7, ...meja1To6Logs].sort(
          (a, b) => (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0)
        );
      });
    },
    [isMeja1To6CctvLog, isMeja7AuditLog]
  );

  // Sync cleanup timestamp & unread counter reliably whenever a CCTV auto-cleanup entry is emitted
  useEffect(() => {
    for (let i = logs.length - 1; i >= 0; i--) {
      const item = logs[i];
      if (item.id.startsWith('cctv-autoclean-')) {
        if (lastHandledAutoCleanIdRef.current !== item.id) {
          lastHandledAutoCleanIdRef.current = item.id;
          lastCctvAutoCleanupAtRef.current = item.createdAtMs ?? Date.now();
          setLastCctvAutoCleanupAt(item.timestamp);
          setLastSeenCctvCounts((seen) => ({ ...seen, OCO: 0 }));
        }
        break;
      }
    }
  }, [logs]);

  // Periodic 2-hour auto-cleanup watcher for CCTV logs (Meja 1–6) even when feed is quiet
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      if (nowMs - lastCctvAutoCleanupAtRef.current < CCTV_AUTO_CLEANUP_INTERVAL_MS) {
        return;
      }
      const timeLabel = new Date(nowMs).toLocaleTimeString('id-ID');

      setLogs((prev) => {
        const meja1To6Count = prev.filter((item) => isMeja1To6CctvLog(item)).length;
        if (meja1To6Count === 0) {
          lastCctvAutoCleanupAtRef.current = nowMs;
          return prev;
        }
        const retained = prev.filter((item) => !isMeja1To6CctvLog(item));
        const cleanupNotice: TerminalLog = {
          id: `cctv-autoclean-2h-${nowMs}`,
          timestamp: timeLabel,
          createdAtMs: nowMs,
          division: '[6. JURNAL CCTV]',
          message: `Pembersihan otomatis berkala (2 jam): ${meja1To6Count} entri log CCTV (Meja 1–6) dibersihkan untuk menjaga performa terminal tetap ringan & responsif.`,
          type: 'cyber',
        };
        return [...retained, cleanupNotice];
      });
    }, 60_000);

    return () => window.clearInterval(timer);
  }, [isMeja1To6CctvLog]);

  // Log DNS Widget Gateway lookup diagnostic into LOG TERMINAL ROBOT
  const logGatewayDiagnostic = useCallback(
    (diag: any, contextLabel: string, forceLog = false) => {
      if (!diag || typeof diag !== 'object') return;
      const diagKey = `${diag.gatewayUrl}|${diag.accessPoint || 'NONE'}|${diag.statusCode}|${Boolean(
        diag.ok
      )}|${diag.fromCache ? 'CACHE' : 'LIVE'}`;
      if (!forceLog && lastGatewayDiagRef.current === diagKey) {
        return;
      }
      lastGatewayDiagRef.current = diagKey;

      if (diag.ok) {
        const modeLabel = diag.fromCache
          ? 'CACHE HIT'
          : diag.discovered
          ? `LIVE HTTP ${diag.statusCode} · ${diag.latencyMs}ms`
          : 'DIRECT';
        appendLog(
          '[DNS.GW]',
          `[${contextLabel}] DNS Gateway (${modeLabel}): ${diag.discoveryEndpoint} -> Access Point Aktif: ${diag.accessPoint}`,
          'cyber'
        );
      } else {
        appendLog(
          '[DNS.GW]',
          `[${contextLabel}] DNS Gateway Lookup GAGAL [HTTP ${diag.statusCode} · ${diag.latencyMs}ms]: ${diag.discoveryEndpoint} -> ${
            diag.rawResponse || diag.summary || 'Unknown error'
          }`,
          'error'
        );
      }
    },
    [appendLog]
  );

  // Detailed Debug Logging Hook for Meja 4 FLIP Scout inside runEngineTick:
  // Captures pure Down-Top ADX/DMS flow (M1 -> H4), CHoCH/BOS MSS detection, and Liquidity Sweep triggers
  // whenever a BUY/SELL FLIP signal is generated (plus clean build-up / state transitions).
  const logMeja4FlipScoutDebug = useCallback(
    (params: {
      downTopFlip: DownTopFlipSnapshot | undefined;
      marketStructure: MarketStructureSnapshot | undefined;
      liquiditySweep: LiquiditySweepSnapshot | undefined;
      effectiveBias: EffectiveDirectionalBias;
      scoutRelay: ScoutRelayEvent | null;
      openPositionCount: number;
      pendingOrderCount: number;
      bid: number;
      ask: number;
    }) => {
      const {
        downTopFlip: dt,
        marketStructure: ms,
        liquiditySweep: ls,
        effectiveBias,
        scoutRelay,
        openPositionCount,
        pendingOrderCount,
        bid,
        ask,
      } = params;
      if (!dt) return;

      const scout = dt.proactiveScout;
      const topDownBias: EffectiveDirectionalBias =
        scout?.topDownBiasBeforeOverride ?? effectiveBias ?? 'HOLD';
      const downTopTargetBias: 'BULLISH' | 'BEARISH' | 'CHOPPY' = dt.downTopBias ?? 'CHOPPY';

      const signalDir: 'BUY' | 'SELL' | 'NONE' =
        scout?.targetDirection && scout.targetDirection !== 'NONE'
          ? scout.targetDirection
          : dt.flipReady
            ? dt.flipAllowedDirection === 'BUY_ONLY'
              ? 'BUY'
              : dt.flipAllowedDirection === 'SELL_ONLY'
                ? 'SELL'
                : 'NONE'
            : scoutRelay?.direction ?? 'NONE';

      const isFlipSignalGenerated = Boolean(
        dt.flipReady ||
          scout?.proactiveTriggered ||
          signalDir !== 'NONE' ||
          scoutRelay
      );
      const isFlipSignalBuilding = Boolean(
        dt.alignedLowerTfCount >= 1 ||
          dt.structureTrigger !== 'NONE' ||
          Boolean(ls && ls.sweepType !== 'NONE')
      );
      const isInitialSnapshot = lastFlipScoutDebugSigRef.current === '';

      const verdict = scout?.auditorVerdict ?? (dt.flipReady ? 'APPROVED_OVERRIDE_OCO' : 'STANDBY');
      const overrides6Tf = Boolean(scout?.overridesTopDown6Tf || scoutRelay?.overridesTopDown6Tf);
      const proactiveMode = scout?.proactiveMode ?? (isFlipSignalGenerated ? 'REVERSAL' : 'STANDBY');

      // 1. Down-Top ADX/DMS Flow (M1 -> M5 -> M15 -> M30 -> H1 -> H4)
      const adxFlowParts = (dt.steps || []).map((s) => {
        const shortBias =
          s.dmsBias === 'BULLISH' ? 'BULL' : s.dmsBias === 'BEARISH' ? 'BEAR' : 'CHOP';
        const slopeStr = s.adxSlope >= 0 ? `+${s.adxSlope.toFixed(1)}` : s.adxSlope.toFixed(1);
        const ignMark = s.ignitionPassed && s.earnedScore > 0 ? '★' : '';
        return `${s.tf}:${shortBias}(ADX ${s.adx.toFixed(1)}[${slopeStr}] +DI ${s.plusDi.toFixed(1)}/-DI ${s.minusDi.toFixed(1)} Δ${s.diDiff.toFixed(1)} +${s.earnedScore}/${s.weight}${ignMark})`;
      });
      const adxFlowLine = adxFlowParts.length > 0 ? adxFlowParts.join(' → ') : 'N/A';

      // 2. CHoCH / BOS MSS Detection (M1, M5, M15, H1)
      const tfKeys: Array<'M1' | 'M5' | 'M15' | 'H1'> = ['M1', 'M5', 'M15', 'H1'];
      const chochMatchedTfs: string[] = [];
      const chochDetailParts = tfKeys.map((tfKey) => {
        const snap = ms?.timeframes?.[tfKey];
        if (!snap) return `${tfKey}:N/A`;
        const ts = snap.trendStructure;
        const isBullBreak = ts === 'CHOCH_BULL' || ts === 'BOS_BULL';
        const isBearBreak = ts === 'CHOCH_BEAR' || ts === 'BOS_BEAR';
        if (
          (downTopTargetBias === 'BULLISH' && isBullBreak) ||
          (downTopTargetBias === 'BEARISH' && isBearBreak)
        ) {
          chochMatchedTfs.push(`${tfKey}:${ts}`);
        }
        const levelTag =
          typeof snap.lastChochPrice === 'number' && snap.lastChochPrice > 0
            ? `@$${snap.lastChochPrice.toFixed(2)}`
            : typeof snap.lastBosPrice === 'number' && snap.lastBosPrice > 0
              ? `@$${snap.lastBosPrice.toFixed(2)}`
              : '';
        const protTag =
          snap.protectedLevelLabel && typeof snap.protectedLevelPrice === 'number'
            ? ` ${snap.protectedLevelLabel}=$${snap.protectedLevelPrice.toFixed(2)}`
            : '';
        return `${tfKey}:${ts}${levelTag}${protTag}`;
      });
      const chochLine = `${chochDetailParts.join(' · ')} | StructBias=${ms?.structureBias ?? 'NEUTRAL'} (${ms?.confluenceStatus ?? 'NEUTRAL'}) | Match=${chochMatchedTfs.length > 0 ? chochMatchedTfs.join('+') : 'NONE'}`;

      // 3. Liquidity Sweep (LS) Triggers
      const sweepPriceTag =
        ls && typeof ls.sweptLevelPrice === 'number' && ls.sweptLevelPrice > 0
          ? ` @$${ls.sweptLevelPrice.toFixed(2)}`
          : '';
      const lsLine = ls
        ? `${ls.sweepType} (TF=${ls.sweepTimeframe} · ${ls.levelKind}${sweepPriceTag} · Wick=$${ls.wickDepthUsd.toFixed(2)}/${ls.wickAtrRatio.toFixed(2)}xATR · Conf=${ls.confidenceScore}% · ADX/DMS=${ls.adxDmsConfirmed ? 'OK' : 'NO'}) | Trigger=${dt.structureTrigger}`
        : `NONE | Trigger=${dt.structureTrigger}`;

      const debugSignature = [
        topDownBias,
        downTopTargetBias,
        signalDir,
        dt.flipReady ? 'READY' : 'WAIT',
        verdict,
        dt.downTopScore,
        dt.minRequiredScore,
        dt.alignedLowerTfCount,
        dt.structureTrigger,
        chochMatchedTfs.join(','),
        ls?.sweepType ?? 'NONE',
        ls?.adxDmsConfirmed ? '1' : '0',
        scoutRelay?.id ?? '',
      ].join('|');

      // Emit full console.debug telemetry every tick when signal generated or state changes
      if (isFlipSignalGenerated || debugSignature !== lastFlipScoutDebugSigRef.current) {
        console.debug('[MEJA4_FLIP_SCOUT_DEBUG]', {
          timestamp: new Date().toISOString(),
          price: { bid, ask },
          openPositionCount,
          pendingOrderCount,
          isFlipSignalGenerated,
          topDownBias,
          downTopTargetBias,
          signalDir,
          proactiveMode,
          overrides6Tf,
          auditorVerdict: verdict,
          downTopScore: dt.downTopScore,
          minRequiredScore: dt.minRequiredScore,
          alignedLowerTfCount: dt.alignedLowerTfCount,
          microIgnitionActive: dt.microIgnitionActive !== false,
          opposingWallPenalty: dt.opposingWallPenalty ?? 0,
          downTopSteps: dt.steps,
          chochMss: {
            matched: chochMatchedTfs,
            structureBias: ms?.structureBias ?? 'NEUTRAL',
            confluenceStatus: ms?.confluenceStatus ?? 'NEUTRAL',
            M1: ms?.timeframes?.M1?.trendStructure ?? 'NEUTRAL',
            M5: ms?.timeframes?.M5?.trendStructure ?? 'NEUTRAL',
            M15: ms?.timeframes?.M15?.trendStructure ?? 'NEUTRAL',
            H1: ms?.timeframes?.H1?.trendStructure ?? 'NEUTRAL',
          },
          liquiditySweep: ls ?? null,
          structureTrigger: dt.structureTrigger,
          structureTriggerDetail: dt.structureTriggerDetail,
          scoutRelay,
        });
      }

      // Prevent duplicate terminal spam if nothing changed between ticks
      if (debugSignature === lastFlipScoutDebugSigRef.current) {
        return;
      }
      // Only write to terminal log when:
      // (a) a Down-Top BUY/SELL signal is generated, OR
      // (b) Down-Top ignition / CHoCH / BOS / LS is actively building, OR
      // (c) initial verification snapshot right after starting engine
      if (!isFlipSignalGenerated && !isFlipSignalBuilding && !isInitialSnapshot) {
        return;
      }
      lastFlipScoutDebugSigRef.current = debugSignature;

      const wallPen = dt.opposingWallPenalty ?? 0;
      const bracketLabel =
        signalDir === 'BUY'
          ? 'BUY LIMIT + BUY STOP'
          : signalDir === 'SELL'
            ? 'SELL LIMIT + SELL STOP'
            : downTopTargetBias === 'BULLISH'
              ? 'BUY LIMIT + BUY STOP'
              : downTopTargetBias === 'BEARISH'
                ? 'SELL LIMIT + SELL STOP'
                : 'NONE';

      const headerLine = isFlipSignalGenerated
        ? `[DOWN-TOP FLIP ${signalDir} SIGNAL] M1–M15 ${signalDir === 'BUY' ? 'BULLISH' : 'BEARISH'} (6-TF ${topDownBias} · ${proactiveMode}${overrides6Tf ? ' · OVERRIDE 6-TF' : ''}) | Verdict=${verdict} | Skor=${dt.downTopScore}/${dt.minRequiredScore}${wallPen > 0 ? ` (+${wallPen} Wall)` : ''} | Pos=${openPositionCount} Pnd=${pendingOrderCount}`
        : `[DOWN-TOP MONITOR] M1–M15 ${downTopTargetBias} (6-TF ${topDownBias}) | Verdict=${verdict} | Skor=${dt.downTopScore}/${dt.minRequiredScore}${wallPen > 0 ? ` (+${wallPen} Wall)` : ''} | LowerTF=${dt.alignedLowerTfCount}/3`;

      const lines = [
        headerLine,
        `  ↳ Down-Top ADX/DMS (M1→H4): ${adxFlowLine} | MicroIgn=${dt.microIgnitionActive !== false ? 'AKTIF' : 'MELANDAI'}`,
        `  ↳ CHoCH/BOS MSS: ${chochLine}`,
        `  ↳ Liquidity Sweep: ${lsLine}`,
      ];

      if (isFlipSignalGenerated) {
        const relayNote = scoutRelay
          ? ` | Relay=${scoutRelay.id} (Ganti ${scoutRelay.replacedPendingCount} pending · ${scoutRelay.meja1Ack})`
          : '';
        lines.push(
          `  ↳ Estafet M4→M7→M1: Target OCO ${bracketLabel} | ${scout?.auditorReason || dt.reason}${relayNote}`
        );
      }

      const logType: TerminalLog['type'] = isFlipSignalGenerated
        ? verdict === 'APPROVED_OVERRIDE_OCO' || verdict === 'APPROVED_COMMAND_OCO' || Boolean(scoutRelay)
          ? 'cyber'
          : 'warning'
        : 'info';

      appendLog('[4. FLIP DEBUG]', lines.join('\n'), logType);
    },
    [appendLog]
  );

  // Toast Notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const addToast = useCallback(
    (
      type: ToastMessage['type'],
      message: string,
      subMessage?: string,
      tag?: string
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        {
          id,
          type,
          message,
          subMessage,
          tag,
          timestamp: new Date().toLocaleTimeString('id-ID'),
        },
        ...prev.slice(0, 4),
      ]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6500);
    },
    []
  );

  // Escape key closes drawer, CCTV overlay, expanded 3D LCD wall, or desk modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isNavDrawerOpen) setIsNavDrawerOpen(false);
        else if (activeCctvChannel !== null) setActiveCctvChannel(null);
        else if (isKillSwitchModalOpen) setIsKillSwitchModalOpen(false);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (expandedWallLcd !== null) setExpandedWallLcd(null);
        else if (selectedRingAgent !== null) setSelectedRingAgent(null);
        else if (selectedDesk) setSelectedDesk(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isNavDrawerOpen,
    activeCctvChannel,
    isKillSwitchModalOpen,
    isSettingsOpen,
    expandedWallLcd,
    selectedRingAgent,
    selectedDesk,
  ]);

  // Mirror unseen ICT-DMS Ring Squad logs directly into CCTV Monitor (logs) without duplicates
  const syncRingSquadLogsToCctv = useCallback(
    (snapshot: IctDmsRingSquadSnapshot | null | undefined, seedOnly = false) => {
      if (!snapshot || !Array.isArray(snapshot.recentLogs) || snapshot.recentLogs.length === 0) {
        return;
      }
      const seen = seenRingLogIdsRef.current;
      // recentLogs is newest-first; iterate oldest-first so CCTV stays chronological
      const ordered = snapshot.recentLogs.slice().reverse();
      for (const entry of ordered) {
        if (!entry?.id || seen.has(entry.id)) continue;
        seen.add(entry.id);
        if (!seedOnly) {
          appendLog(entry.division || '[RING SQUAD]', entry.message, entry.type || 'info');
        }
      }
      if (seen.size > 400) {
        const keep = Array.from(seen).slice(-250);
        seenRingLogIdsRef.current = new Set(keep);
      }
    },
    [appendLog]
  );

  // Emit deduplicated Meja 5 Hybrid ATR Guard -> AI Indikator dual-squad reports into CCTV Monitor
  const logMeja5AtrGuardReportToCctv = useCallback(
    (synergy: AtrVolatilitySynergySnapshot | null | undefined, forceLog = false) => {
      const g = synergy?.meja5AtrGuard;
      if (!g || !g.reportId) return;
      if (!forceLog && lastLoggedMeja5GuardReportIdRef.current === g.reportId) return;
      lastLoggedMeja5GuardReportIdRef.current = g.reportId;

      const logLevel: TerminalLog['type'] =
        g.guardTier === 'BLOKIR' || g.guardTier === 'WASPADA' ? 'warning' : 'info';

      appendLog('[5. ANALIS ATR]', g.reportSummary, logLevel);
      appendLog(
        '[7. AI INDICATOR]',
        `${g.aiAckSummary} | OCO: ${g.ocoAdjustment.summary} | Ring Squad: ${g.ringSquadAdjustment.summary}`,
        synergy?.blocksNewEntry ? 'error' : g.guardTier === 'WASPADA' ? 'warning' : 'cyber'
      );
    },
    [appendLog]
  );

  // Sync Meja 6 Forex Factory News Intel -> Emit deduplicated Log Terminal Robot entries ([6. JURNAL NEWS] & [AI INDICATOR NEWS])
  const applyNewsIntelSnapshot = useCallback(
    (snapshot: Meja6NewsIntelSnapshot | null | undefined, isManual: boolean) => {
      if (!snapshot) return;
      setNewsIntel(snapshot);
      setEngineSnapshot((prev) => ({
        ...prev,
        newsIntel: snapshot,
      }));

      const nextEv = snapshot.nextEvent;
      const feedSig = `${snapshot.fetchedAt || 'none'}|${snapshot.counts.total}|${snapshot.counts.imminent}|${nextEv?.id || 'none'}`;
      if (isManual || (snapshot.fetchedAt && feedSig !== lastNewsFeedLogSigRef.current)) {
        lastNewsFeedLogSigRef.current = feedSig;
        const nextLabel = nextEv
          ? `Terdekat: [${nextEv.currency} · ${nextEv.impact.toUpperCase()}] ${nextEv.title} (${nextEv.witaDateLabel} ${nextEv.witaTimeLabel}, ${
              nextEv.minutesUntilRelease > 0
                ? `H-${nextEv.minutesUntilRelease}m`
                : nextEv.minutesUntilRelease === 0
                  ? 'RILIS SEKARANG'
                  : `T+${Math.abs(nextEv.minutesUntilRelease)}m`
            })`
          : 'Tidak ada rilis Medium/High CNY, GBP, atau USD mendekat';
        appendLog(
          '[6. JURNAL NEWS]',
          `${isManual ? '[REFRESH MANUAL] ' : ''}Forex Factory CNY/GBP/USD (${snapshot.counts.total} berita · High:${snapshot.counts.high} · Med:${snapshot.counts.medium} · Aktif:${snapshot.counts.imminent}) -> dilaporkan ke AI Indicator. ${nextLabel}.`,
          snapshot.counts.imminent > 0 ? 'warning' : 'info'
        );
      }

      const ai = snapshot.aiAnalysis;
      if (ai) {
        const aiSig = `${ai.analyzedAt}|${ai.xauBias}|${ai.confidence}|${ai.ocoAdvice.directionOverride}|${ai.ocoAdvice.limitDistanceMult}|${ai.ocoAdvice.stopDistanceMult}|${ai.ocoAdvice.isActivelySteeringOco}`;
        if (isManual || aiSig !== lastNewsAiLogSigRef.current) {
          lastNewsAiLogSigRef.current = aiSig;
          const dirLabel =
            ai.ocoAdvice.directionOverride === 'BUY_ONLY'
              ? 'ARAHKAN BUY LIMIT+BUY STOP'
              : ai.ocoAdvice.directionOverride === 'SELL_ONLY'
                ? 'ARAHKAN SELL LIMIT+SELL STOP'
                : 'IKUTI TEKNIKAL 6-TF';
          const activeTag = ai.ocoAdvice.isActivelySteeringOco
            ? 'OTOMATIS AKTIF DI MEJA 1 OCO'
            : 'STANDBY (LUAR JENDELA RILIS)';
          appendLog(
            '[AI INDICATOR NEWS]',
            `Prediksi XAU/USD: ${ai.xauBias} (${ai.confidence}% · Vol ${ai.volatilityLevel} · ${ai.modelUsed}) | Saran Meja 1 OCO [${activeTag}]: ${dirLabel} · Jarak LIM ${ai.ocoAdvice.limitDistanceMult.toFixed(2)}x / STP ${ai.ocoAdvice.stopDistanceMult.toFixed(2)}x — ${ai.ocoAdvice.advisoryHeadline}`,
            ai.ocoAdvice.isActivelySteeringOco ? 'cyber' : 'info'
          );
        }
      }

      const psych = snapshot.psychLevelIntel;
      if (psych && (psych.fetchedAt || psych.sourceStatus === 'NO_FRESH_EXTERNAL_INTEL')) {
        const psychSig = `${psych.fetchedAt || 'init'}|${psych.sourceStatus}|${psych.activeSession}|${psych.momentumPosture}|${psych.nearestAbove?.price ?? '-'}|${psych.nearestBelow?.price ?? '-'}`;
        if (isManual || psychSig !== lastPsychIntelLogSigRef.current) {
          lastPsychIntelLogSigRef.current = psychSig;
          const triggerLabel =
            psych.syncTrigger === 'SESSION_CHANGE'
              ? 'GANTI SESI'
              : psych.syncTrigger === 'AUTO_15M'
                ? 'AUTO 15M'
                : psych.syncTrigger === 'MANUAL_NEWS_SYNC'
                  ? 'SYNC BERITA'
                  : 'STARTUP';
          const aboveTxt = psych.nearestAbove
            ? `Atas $${psych.nearestAbove.price.toFixed(2)} (+$${psych.nearestAbove.distanceUsd.toFixed(2)} · ${psych.nearestAbove.contextLabel})`
            : 'Atas -';
          const belowTxt = psych.nearestBelow
            ? `Bawah $${psych.nearestBelow.price.toFixed(2)} (-$${psych.nearestBelow.distanceUsd.toFixed(2)} · ${psych.nearestBelow.contextLabel})`
            : 'Bawah -';
          const postureTxt =
            psych.momentumPosture === 'BREAKOUT_CONFIRMATION_SUPPORT'
              ? 'BREAKOUT KONFIRMASI'
              : psych.momentumPosture === 'REJECTION_SWEEP_RISK'
                ? 'WASPADA REJECTION/SWEEP'
                : psych.momentumPosture === 'CLEAR_FALLBACK_LIVE_STRUCTURE'
                  ? 'FALLBACK STRUKTUR LIVE'
                  : 'MOMENTUM IZIN + WASPADA';
          const detailMsg =
            psych.sourceStatus === 'EXTERNAL_FRESH'
              ? `[${triggerLabel} · Sesi ${psych.activeSession}] EXTERNAL_FRESH (${psych.freshCount} level segar · saring ${psych.staleFilteredCount} basi / ${psych.brokenInvalidatedCount} tertembus) -> dilaporkan ke Meja 7 AI Auditor | ${aboveTxt} | ${belowTxt} | Sikap Anti-Bumerang: ${postureTxt}.`
              : `[${triggerLabel} · Sesi ${psych.activeSession}] NO_FRESH_EXTERNAL_INTEL (saring ${psych.staleFilteredCount} basi / ${psych.brokenInvalidatedCount} tertembus) -> dilaporkan ke Meja 7 AI Auditor: fallback aman ke harga & Market Structure live.`;
          appendLog(
            '[6. JURNAL INTEL → M7]',
            detailMsg,
            psych.momentumPosture === 'REJECTION_SWEEP_RISK'
              ? 'warning'
              : psych.sourceStatus === 'EXTERNAL_FRESH'
                ? 'cyber'
                : 'info'
          );
        }
      }
    },
    [appendLog]
  );

  // Fetch Lightweight Market Feed (XAUUSD Spot BBO Bid/Ask, Spread, USD/IDR, H4 ADX, M15 DMS & Base Statis $1.50)
  const fetchMarketFeeds = useCallback(async (): Promise<EngineFeedData | null> => {
    setIsRefreshingFeeds(true);
    try {
      const json = await safeFetchJson<{ success: boolean; data?: EngineFeedData }>(
        '/api/market/engine-feed',
        undefined,
        { retries: 1, retryDelayMs: 600 }
      );
      if (json.success && json.data) {
        const wita = getWitaMarketStatus();
        const currSession = getWitaTradingSession();
        setActiveWitaSession(currSession);
        const sessParams = auditorStateRef.current.currentParams[currSession];
        const threshold = sessParams.adxH4;
        const activeAdxOp: AdxOperator = sessionAdxOperatorsRef.current[currSession] ?? 'GTE';
        const adxPassed = passesAdxCondition(json.data.adx14, threshold, activeAdxOp);
        const serverTopDown = json.data.topDown;
        const dmsCalc = computeDmsAndAsymmetricOco(
          json.data.plusDi14,
          json.data.minusDi14,
          json.data.adx14,
          json.data.adxM15 ?? 22.8,
          json.data.adxM15Slope ?? 0,
          sessParams
        );
        const dmsBias = (serverTopDown?.consensusBias ?? json.data.dmsBias ?? dmsCalc.dmsBias) as typeof engineSnapshot.dmsBias;
        const diDiff = Number(json.data.diDiff ?? dmsCalc.diDiff);
        const diDiffH4Val = Number(json.data.diDiffH4 ?? diDiff);
        const adxM15Val = Number(json.data.adxM15 ?? 22.8);
        const adxM1Val = Number(json.data.adxM1 ?? 18.5);
        const m15Passed = passesAdxCondition(adxM15Val, sessParams.adxM15, activeAdxOp);
        const m1Passed = passesAdxCondition(adxM1Val, sessParams.adxM1, activeAdxOp);
        const h4DiffPassed = diDiffH4Val >= sessParams.diffH4;
        const m15DiffPassed = diDiff >= sessParams.diffM15;
        const localFallbackAllowed =
          adxPassed && h4DiffPassed && m15Passed && m15DiffPassed && m1Passed && dmsBias !== 'CHOPPY';
        const entryAllowed =
          typeof json.data.entryAllowed === 'boolean' && serverTopDown
            ? json.data.entryAllowed
            : localFallbackAllowed;

        // Radar Siren sound effect when 6-TF Top-Down Momentum Gate passes
        if (!wita.isWeekend && prevAdxPassedRef.current === false && entryAllowed === true) {
          playRadarSiren();
        }
        prevAdxPassedRef.current = entryAllowed;

        const activeMode = sessionOrderModesRef.current[currSession] ?? 'STOP';
        const activeBiasMandate: BiasMandate =
          json.data.activeBiasMandate ?? sessionBiasMandatesRef.current[currSession] ?? 'AUTO_6TF';
        const resolvedBiasMandates = enforceActiveSessionBiasMandates(
          json.data.sessionBiasMandates
            ? sanitizeAllSessionBiasMandates(json.data.sessionBiasMandates, sessionBiasMandatesRef.current)
            : sessionBiasMandatesRef.current,
          currSession
        );
        const resolvedBiasPredictions = json.data.sessionBiasPredictions
          ? sanitizeAllSessionBiasPredictions(
              json.data.sessionBiasPredictions,
              sessionBiasPredictionsRef.current
            )
          : sessionBiasPredictionsRef.current;
        if (
          json.data.sessionBiasPredictions &&
          JSON.stringify(resolvedBiasPredictions) !== JSON.stringify(sessionBiasPredictionsRef.current)
        ) {
          setSessionBiasPredictions(resolvedBiasPredictions);
          sessionBiasPredictionsRef.current = resolvedBiasPredictions;
          saveStoredSessionBiasPredictions(resolvedBiasPredictions);
        }
        const effectiveBias: EffectiveDirectionalBias =
          json.data.effectiveBias ??
          serverTopDown?.effectiveBias ??
          (activeBiasMandate === 'HOLD' || dmsBias === 'CHOPPY'
            ? 'HOLD'
            : activeBiasMandate === 'BULLISH_ONLY'
              ? dmsBias === 'BULLISH'
                ? 'BULLISH'
                : 'HOLD'
              : activeBiasMandate === 'BEARISH_ONLY'
                ? dmsBias === 'BEARISH'
                  ? 'BEARISH'
                  : 'HOLD'
                : dmsBias);
        const biasAlignmentStatus: 'ALIGNED' | 'CONFLICT' | 'HOLD' =
          json.data.biasAlignmentStatus ??
          serverTopDown?.biasAlignmentStatus ??
          (activeBiasMandate === 'HOLD' || dmsBias === 'CHOPPY'
            ? 'HOLD'
            : effectiveBias === 'HOLD'
              ? 'CONFLICT'
              : 'ALIGNED');
        const priorityLeg: PriorityLeg =
          json.data.priorityLeg ?? serverTopDown?.priorityLeg ?? 'BALANCED';
        const ocoBracketPairLabel =
          json.data.ocoBracketPairLabel ??
          serverTopDown?.ocoBracketPairLabel ??
          (effectiveBias === 'BULLISH'
            ? 'BUY_LIMIT + BUY_STOP'
            : effectiveBias === 'BEARISH'
              ? 'SELL_LIMIT + SELL_STOP'
              : 'HOLD');
        const adaptiveSl = computeAdaptiveM1SlUsd(adxM1Val);
        const opFailSym = activeAdxOp === 'LTE' ? '>' : '<';

        setFeedData({
          ...json.data,
          activeOrderMode: activeMode,
          sessionOrderModes: sessionOrderModesRef.current,
          activeAdxOperator: activeAdxOp,
          sessionAdxOperators: sessionAdxOperatorsRef.current,
          activeBiasMandate,
          sessionBiasMandates: resolvedBiasMandates,
          sessionBiasPredictions: resolvedBiasPredictions,
          effectiveBias,
          biasAlignmentStatus,
          priorityLeg,
          ocoBracketPairLabel,
          limitLegDistanceUsd: json.data.limitLegDistanceUsd ?? json.data.sellStopDistanceUsd ?? dmsCalc.staticBaseOcoUsd,
          stopLegDistanceUsd: json.data.stopLegDistanceUsd ?? json.data.buyStopDistanceUsd ?? dmsCalc.staticBaseOcoUsd,
          adaptiveSlUsd: json.data.adaptiveSlUsd ?? adaptiveSl.slUsd,
          adaptiveSlTierLabel: json.data.adaptiveSlTierLabel ?? adaptiveSl.tierLabel,
          marketStructure: json.data.marketStructure,
          sessionClock: json.data.sessionClock ?? getGlobalSessionClock(),
          sessionBiasFilter: json.data.sessionBiasFilter,
          lotAudit: json.data.lotAudit,
          pullbackReversal: json.data.pullbackReversal,
          liquiditySweep: json.data.liquiditySweep,
          downTopFlip: json.data.downTopFlip,
          sharpBrief: json.data.sharpBrief,
          liveExnessCapital: json.data.liveExnessCapital,
          meetingSession: json.data.meetingSession,
          deskCompliance: json.data.deskCompliance,
          newsIntel: json.data.newsIntel ?? null,
          recentVolatilityBars: json.data.recentVolatilityBars ?? undefined,
          atrVolatilitySynergy: json.data.atrVolatilitySynergy,
          lastFlipVetoEvent: json.data.lastFlipVetoEvent ?? null,
          recentFlipVetoes: json.data.recentFlipVetoes ?? [],
          ringSquad: json.data.ringSquad,
          sessionTargets: json.data.sessionTargets,
          antiDeadlock: json.data.antiDeadlock,
          macroMicroBias: json.data.macroMicroBias ?? json.data.topDown?.macroMicroBias,
          dualTeamEntryApproval: json.data.dualTeamEntryApproval,
        });
        if (json.data.auditorUpdatedAt) {
          const feedAudMs = Date.parse(json.data.auditorUpdatedAt);
          const localAudMs = auditorStateRef.current.updatedAt
            ? Date.parse(auditorStateRef.current.updatedAt)
            : 0;
          if (Number.isFinite(feedAudMs) && feedAudMs > localAudMs + 500) {
            if (json.data.sessionBiasMandates) {
              setSessionBiasMandates(resolvedBiasMandates);
              sessionBiasMandatesRef.current = resolvedBiasMandates;
              saveStoredSessionBiasMandates(resolvedBiasMandates);
            }
            if (json.data.allSessionParams) {
              const hydratedFeedAud = normalizeAiAuditorState({
                ...auditorStateRef.current,
                previousParams: auditorStateRef.current.currentParams,
                currentParams: json.data.allSessionParams,
                sessionBiasMandates: resolvedBiasMandates,
                sessionBiasPredictions: resolvedBiasPredictions,
                updatedAt: json.data.auditorUpdatedAt,
              });
              setAuditorState(hydratedFeedAud);
              auditorStateRef.current = hydratedFeedAud;
              saveStoredAiAuditorState(hydratedFeedAud);
            }
          }
        }
        if (
          json.data.lastFlipVetoEvent &&
          json.data.lastFlipVetoEvent.id &&
          json.data.lastFlipVetoEvent.id !== lastFlipVetoIdRef.current
        ) {
          lastFlipVetoIdRef.current = json.data.lastFlipVetoEvent.id;
          setFlipVetoEvent(json.data.lastFlipVetoEvent);
        }
        setEngineSnapshot((prev) => {
          const ocoDistanceUsd =
            typeof json.data!.ocoDistanceUsd === 'number' && serverTopDown
              ? json.data!.ocoDistanceUsd
              : dmsCalc.staticBaseOcoUsd;
          const buyStopDistanceUsd =
            typeof json.data!.buyStopDistanceUsd === 'number' && serverTopDown
              ? json.data!.buyStopDistanceUsd
              : dmsCalc.buyStopDistanceUsd;
          const sellStopDistanceUsd =
            typeof json.data!.sellStopDistanceUsd === 'number' && serverTopDown
              ? json.data!.sellStopDistanceUsd
              : dmsCalc.sellStopDistanceUsd;
          const limitLegDistanceUsd =
            typeof json.data!.limitLegDistanceUsd === 'number'
              ? json.data!.limitLegDistanceUsd
              : sellStopDistanceUsd;
          const stopLegDistanceUsd =
            typeof json.data!.stopLegDistanceUsd === 'number'
              ? json.data!.stopLegDistanceUsd
              : buyStopDistanceUsd;
          const computedReason =
            serverTopDown && json.data!.antiFakeoutReason
              ? json.data!.antiFakeoutReason
              : !adxPassed
              ? `ADX(H4) ${json.data!.adx14.toFixed(1)} ${opFailSym} ${threshold} (Rules AI Auditor ${currSession} · Mandat ${activeBiasMandate} · ADX ${formatAdxOperatorSymbol(activeAdxOp)})`
              : !h4DiffPassed
              ? `DI_Diff(H4) ${diDiffH4Val.toFixed(1)} < ${sessParams.diffH4.toFixed(1)}`
              : !m15Passed
              ? `ADX(M15) ${adxM15Val.toFixed(1)} ${opFailSym} ${sessParams.adxM15}`
              : !m15DiffPassed
              ? `DI_Diff(M15) ${diDiff.toFixed(1)} < ${sessParams.diffM15.toFixed(1)}`
              : !m1Passed
              ? `ADX(M1) ${adxM1Val.toFixed(1)} ${opFailSym} ${sessParams.adxM1}`
              : json.data!.antiFakeoutReason;
          const accLive = exnessAccountRef.current;
          const feedUsdIdr = json.data!.usdIdr || 15850;
          const accCur = (accLive.currency || '').toUpperCase();
          const clientLiveExnessIdr =
            accLive.balance !== null && Number.isFinite(accLive.balance) && accLive.balance > 0
              ? accCur === 'USD'
                ? Math.round(accLive.balance * feedUsdIdr)
                : accCur === 'USC' || accCur === 'CENT'
                  ? Math.round((accLive.balance / 100) * feedUsdIdr)
                  : Math.round(accLive.balance)
              : null;
          const localManualBaseIdr = exnessConfigRef.current.baseBalanceIdr || prev.baseBalanceIdr;
          const serverLotAudit = json.data!.lotAudit;
          const needsClientScaleSync =
            !serverLotAudit ||
            (clientLiveExnessIdr !== null &&
              clientLiveExnessIdr > 0 &&
              serverLotAudit.capitalSource !== 'EXNESS_LIVE') ||
            (typeof serverLotAudit.manualBaseBalanceIdr === 'number' &&
              serverLotAudit.manualBaseBalanceIdr !== localManualBaseIdr);

          const effectiveLotAudit = needsClientScaleSync
            ? computeAdaptiveCompoundingLot({
                equityIdr:
                  clientLiveExnessIdr !== null && clientLiveExnessIdr > 0
                    ? clientLiveExnessIdr
                    : serverLotAudit?.capitalSource === 'EXNESS_LIVE' && serverLotAudit.equityIdr > 0
                      ? serverLotAudit.equityIdr
                      : localManualBaseIdr,
                manualBaseBalanceIdr: localManualBaseIdr,
                plan: compoundingPlanRef.current,
                effectiveSlUsd: json.data!.adaptiveSlUsd ?? adaptiveSl.slUsd,
                usdIdrRate: feedUsdIdr,
                setupGrade: serverLotAudit?.setupGrade ?? 'A',
                meja5Params: learningBundleRef.current.teamDeskParams.meja5Risk,
                capitalSource:
                  clientLiveExnessIdr !== null && clientLiveExnessIdr > 0
                    ? 'EXNESS_LIVE'
                    : serverLotAudit?.capitalSource ?? 'FALLBACK_PLAN',
                rawExnessBalance: accLive.balance ?? serverLotAudit?.rawExnessBalance ?? null,
                rawExnessCurrency: accLive.currency || serverLotAudit?.rawExnessCurrency || 'IDR',
              })
            : serverLotAudit;

          return {
            ...prev,
            activeSession: currSession,
            activeSessionParams: sessParams,
            activeOrderMode: activeMode,
            sessionOrderModes: sessionOrderModesRef.current,
            activeAdxOperator: activeAdxOp,
            sessionAdxOperators: sessionAdxOperatorsRef.current,
            activeBiasMandate,
            sessionBiasMandates: resolvedBiasMandates,
            sessionBiasPredictions: resolvedBiasPredictions,
            effectiveBias,
            biasAlignmentStatus,
            priorityLeg,
            ocoBracketPairLabel,
            adaptiveSlUsd: json.data!.adaptiveSlUsd ?? adaptiveSl.slUsd,
            adaptiveSlTierLabel: json.data!.adaptiveSlTierLabel ?? adaptiveSl.tierLabel,
            adx14: json.data!.adx14,
            adxH4Slope: json.data!.adxH4Slope,
            diDiffH4: json.data!.diDiffH4,
            adxH1: json.data!.adxH1,
            adxH1Slope: json.data!.adxH1Slope,
            diDiffH1: json.data!.diDiffH1,
            adxM30: json.data!.adxM30,
            adxM30Slope: json.data!.adxM30Slope,
            diDiffM30: json.data!.diDiffM30,
            adxM15: json.data!.adxM15,
            adxM15Slope: json.data!.adxM15Slope,
            adxM5: json.data!.adxM5,
            adxM5Slope: json.data!.adxM5Slope,
            diDiffM5: json.data!.diDiffM5,
            adxM1: json.data!.adxM1,
            adxM1Slope: json.data!.adxM1Slope,
            diDiffM1: json.data!.diDiffM1,
            adxEffective: json.data!.adxEffective,
            plusDi14: json.data!.plusDi14,
            minusDi14: json.data!.minusDi14,
            diDiff,
            dmsBias,
            topDown: serverTopDown ?? prev.topDown,
            precision: json.data!.precision ?? prev.precision,
            marketStructure: json.data!.marketStructure ?? prev.marketStructure,
            sessionClock: json.data!.sessionClock ?? prev.sessionClock ?? getGlobalSessionClock(),
            sessionBiasFilter: json.data!.sessionBiasFilter ?? prev.sessionBiasFilter,
            lotAudit: effectiveLotAudit ?? prev.lotAudit,
            pullbackReversal: json.data!.pullbackReversal ?? prev.pullbackReversal,
            liquiditySweep: json.data!.liquiditySweep ?? prev.liquiditySweep,
            downTopFlip: json.data!.downTopFlip ?? prev.downTopFlip,
            atrVolatilitySynergy: json.data!.atrVolatilitySynergy ?? prev.atrVolatilitySynergy,
            lastFlipVetoEvent: json.data!.lastFlipVetoEvent ?? prev.lastFlipVetoEvent ?? null,
            recentFlipVetoes: json.data!.recentFlipVetoes ?? prev.recentFlipVetoes ?? [],
            ringSquad: json.data!.ringSquad ?? prev.ringSquad,
            sessionTargets: json.data!.sessionTargets ?? prev.sessionTargets,
            antiDeadlock: json.data!.antiDeadlock ?? prev.antiDeadlock,
            macroMicroBias:
              json.data!.macroMicroBias ??
              json.data!.topDown?.macroMicroBias ??
              prev.macroMicroBias,
            dualTeamEntryApproval:
              json.data!.dualTeamEntryApproval ?? prev.dualTeamEntryApproval,
            sharpBrief: json.data!.sharpBrief ?? prev.sharpBrief,
            liveExnessCapital: json.data!.liveExnessCapital ?? prev.liveExnessCapital,
            meetingSession: json.data!.meetingSession ?? prev.meetingSession,
            deskCompliance: json.data!.deskCompliance ?? prev.deskCompliance,
            newsIntel: json.data!.newsIntel ?? prev.newsIntel,
            recentVolatilityBars: json.data!.recentVolatilityBars ?? prev.recentVolatilityBars,
            baseBalanceIdr: localManualBaseIdr,
            nextScaleTargetIdr:
              typeof effectiveLotAudit?.nextScaleTargetIdr === 'number'
                ? effectiveLotAudit.nextScaleTargetIdr
                : prev.nextScaleTargetIdr,
            lotSize:
              typeof effectiveLotAudit?.finalLot === 'number'
                ? effectiveLotAudit.finalLot
                : prev.lotSize,
            adxPassed: serverTopDown ? entryAllowed : adxPassed,
            entryAllowed,
            antiFakeoutReason: computedReason,
            ocoDistanceUsd,
            buyStopDistanceUsd,
            sellStopDistanceUsd,
            limitLegDistanceUsd,
            stopLegDistanceUsd,
            currentAdxThreshold: threshold,
            consecutiveWins: learningRef.current.consecutiveWins,
            consecutiveLosses: learningRef.current.consecutiveLosses,
            bid: json.data!.bid,
            ask: json.data!.ask,
            isWeekendWita: wita.isWeekend,
            witaTimeLabel: wita.displayLabel,
            condition: wita.isWeekend ? 'MARKET_CLOSED_WEEKEND' : prev.condition,
            statusLabel: wita.isWeekend ? 'MARKET CLOSED - AKHIR PEKAN' : prev.statusLabel,
          };
        });
        if (json.data.newsIntel) {
          applyNewsIntelSnapshot(json.data.newsIntel, false);
        }
        if (json.data.ringSquad) {
          syncRingSquadLogsToCctv(json.data.ringSquad, false);
        }
        if (json.data.atrVolatilitySynergy) {
          logMeja5AtrGuardReportToCctv(json.data.atrVolatilitySynergy, false);
        }
        if ((json.data as any).crossDeskLearning) {
          setCrossDeskLearning((json.data as any).crossDeskLearning as CrossDeskLearningProfile);
        }
        return json.data;
      }
      return null;
    } catch {
      return null;
    } finally {
      setIsRefreshingFeeds(false);
    }
  }, [applyNewsIntelSnapshot]);

  // Manual Refresh Forex Factory News (Meja 6 Jurnal button) -> Triggers immediate AI Indicator XAU/USD analysis
  const handleRefreshForexFactoryNews = useCallback(async () => {
    setIsRefreshingNewsIntel(true);
    try {
      const json = await safeFetchJson<{
        success: boolean;
        data?: Meja6NewsIntelSnapshot;
        message?: string;
      }>(
        '/api/news/forex-factory/refresh',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        },
        { retries: 0, timeoutMs: 35000 }
      );
      if (json.data) {
        applyNewsIntelSnapshot(json.data, true);
      } else if (json.message) {
        appendLog('[6. JURNAL NEWS]', `Gagal memperbarui Forex Factory: ${json.message}`, 'warning');
      }
    } catch (err: any) {
      appendLog(
        '[6. JURNAL NEWS]',
        `Gagal memperbarui Forex Factory: ${err?.message || 'Koneksi terganggu'}`,
        'warning'
      );
    } finally {
      setIsRefreshingNewsIntel(false);
    }
  }, [appendLog, applyNewsIntelSnapshot]);

  // Initial Forex Factory News fetch on mount + 15-minute client fallback sync
  useEffect(() => {
    let active = true;
    const pullNews = async () => {
      try {
        const json = await safeFetchJson<{
          success: boolean;
          data?: Meja6NewsIntelSnapshot;
        }>('/api/news/forex-factory', undefined, { retries: 1, retryDelayMs: 800, timeoutMs: 35000 });
        if (active && json.data) {
          applyNewsIntelSnapshot(json.data, false);
        }
      } catch {
        // Silent retry on next engine feed or 15m tick
      }
    };
    void pullNews();
    const timer = window.setInterval(() => {
      void pullNews();
    }, 15 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [applyNewsIntelSnapshot]);

  // Re-analyze structural M1/M5/M15 swing pivots & ATR on demand (Meja 1 Precision button)
  const handleReanalyzeStructure = useCallback(async () => {
    setIsReanalyzingStructure(true);
    try {
      const json = await safeFetchJson<{
        success: boolean;
        precision?: EngineFeedData['precision'];
        marketStructure?: EngineFeedData['marketStructure'];
        topDown?: EngineFeedData['topDown'];
        error?: string;
      }>('/api/market/reanalyze-structure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bid: feedDataRef.current.bid,
          ask: feedDataRef.current.ask,
          spread: feedDataRef.current.spread,
        }),
      });
      if (json.success && json.precision) {
        const nextPrecision = json.precision;
        const nextStructure = json.marketStructure;
        setFeedData((prev) => ({
          ...prev,
          topDown: json.topDown ?? prev.topDown,
          precision: nextPrecision,
          marketStructure: nextStructure ?? prev.marketStructure,
          limitLegDistanceUsd: nextPrecision.recommendedLimitDistUsd,
          stopLegDistanceUsd: nextPrecision.recommendedStopDistUsd,
          updatedAt: new Date().toISOString(),
        }));
        setEngineSnapshot((prev) => ({
          ...prev,
          topDown: json.topDown ?? prev.topDown,
          precision: nextPrecision,
          marketStructure: nextStructure ?? prev.marketStructure,
          limitLegDistanceUsd: nextPrecision.recommendedLimitDistUsd,
          stopLegDistanceUsd: nextPrecision.recommendedStopDistUsd,
        }));
        const structNote = nextStructure
          ? ` · Struktur ${nextStructure.structureBias} (${nextStructure.confluenceStatus}, ${nextStructure.zones.length} zona aktif)`
          : '';
        appendLog(
          '[1. SWING SNAP]',
          `Analisa ulang struktur selesai (${nextPrecision.precisionGrade}): LIMIT ${nextPrecision.limitAnchorSource} ($${nextPrecision.recommendedLimitDistUsd.toFixed(2)}) · STOP ${nextPrecision.stopAnchorSource} ($${nextPrecision.recommendedStopDistUsd.toFixed(2)}) · ATR M1 $${nextPrecision.atrM1.toFixed(2)} / M5 $${nextPrecision.atrM5.toFixed(2)}${structNote}.`,
          'info'
        );
        addToast(
          'INFO',
          `Struktur & Zona Diperbarui (${nextPrecision.precisionGrade})`,
          `LIMIT ${nextPrecision.limitAnchorSource} $${nextPrecision.recommendedLimitDistUsd.toFixed(2)} · STOP ${nextPrecision.stopAnchorSource} $${nextPrecision.recommendedStopDistUsd.toFixed(2)}${nextStructure ? ` · ${nextStructure.confluenceStatus}` : ''}`,
          'SWING SNAP'
        );
      } else {
        addToast(
          'WARN',
          'Analisa Ulang Struktur Gagal',
          json.error || 'Data OHLC sementara tidak tersedia',
          'SWING SNAP'
        );
      }
    } catch (err: any) {
      addToast(
        'ERROR',
        'Gagal Memperbarui Struktur',
        err?.message || 'Koneksi ke server terputus',
        'SWING SNAP'
      );
    } finally {
      setIsReanalyzingStructure(false);
    }
  }, [addToast, appendLog]);

  // Diagnostic-only force re-evaluation of Meja 4 FLIP structure bias & pure CHoCH detection
  const handleForceReevalFlip = useCallback(async () => {
    setIsReevaluatingFlip(true);
    try {
      const json = await safeFetchJson<{
        success: boolean;
        spotPrice?: number;
        bid?: number;
        ask?: number;
        spread?: number;
        effectiveBias?: EngineFeedData['effectiveBias'];
        topDown?: EngineFeedData['topDown'];
        precision?: EngineFeedData['precision'];
        marketStructure?: EngineFeedData['marketStructure'];
        liquiditySweep?: EngineFeedData['liquiditySweep'];
        pullbackReversal?: EngineFeedData['pullbackReversal'];
        downTopFlip?: EngineFeedData['downTopFlip'];
        diagnosticTree?: string;
        summary?: {
          macroReferenceBias: string;
          counterTargetBias: string;
          downTopScore: number;
          minRequiredScore: number;
          structureTrigger: string;
          flipQualificationPath: string;
          flipReady: boolean;
          flipAllowedDirection: string;
        };
        updatedAt?: string;
        error?: string;
      }>('/api/market/flip-force-reeval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (json.success && json.downTopFlip && json.diagnosticTree) {
        const nextUpdatedAt = json.updatedAt ?? new Date().toISOString();
        setFeedData((prev) => ({
          ...prev,
          xauusd: json.spotPrice && json.spotPrice > 100 ? json.spotPrice : prev.xauusd,
          bid: json.bid && json.bid > 100 ? json.bid : prev.bid,
          ask: json.ask && json.ask > 100 ? json.ask : prev.ask,
          spread: typeof json.spread === 'number' ? json.spread : prev.spread,
          effectiveBias: json.effectiveBias ?? prev.effectiveBias,
          topDown: json.topDown ?? prev.topDown,
          precision: json.precision ?? prev.precision,
          marketStructure: json.marketStructure ?? prev.marketStructure,
          liquiditySweep: json.liquiditySweep ?? prev.liquiditySweep,
          pullbackReversal: json.pullbackReversal ?? prev.pullbackReversal,
          downTopFlip: json.downTopFlip ?? prev.downTopFlip,
          updatedAt: nextUpdatedAt,
        }));
        setEngineSnapshot((prev) => ({
          ...prev,
          effectiveBias: json.effectiveBias ?? prev.effectiveBias,
          topDown: json.topDown ?? prev.topDown,
          precision: json.precision ?? prev.precision,
          marketStructure: json.marketStructure ?? prev.marketStructure,
          liquiditySweep: json.liquiditySweep ?? prev.liquiditySweep,
          pullbackReversal: json.pullbackReversal ?? prev.pullbackReversal,
          downTopFlip: json.downTopFlip ?? prev.downTopFlip,
        }));

        appendLog('[4. FLIP DIAG]', json.diagnosticTree, json.downTopFlip.flipReady ? 'success' : 'info');

        const s = json.summary;
        addToast(
          'INFO',
          `FLIP Force Re-Eval (${s ? `${s.downTopScore}/${s.minRequiredScore}` : 'OK'})`,
          s
            ? `Macro ${s.macroReferenceBias} → Target ${s.counterTargetBias} · ${s.structureTrigger} · ${
                s.flipReady ? `READY (${s.flipQualificationPath})` : 'STANDBY'
              } · Tree tercetak di Terminal Log`
            : 'Pohon diagnostik lengkap tercetak di Terminal Log (Diagnostic-Only).',
          'MEJA 4 FLIP'
        );
      } else {
        const reason = json.error || 'Data OHLC sementara tidak tersedia';
        appendLog(
          '[4. FLIP DIAG]',
          `Force Re-Evaluate CHoCH gagal (Diagnostic-Only): ${reason}`,
          'warning'
        );
        addToast('WARN', 'FLIP Force Re-Eval Gagal', reason, 'MEJA 4 FLIP');
      }
    } catch (err: any) {
      const reason = err?.message || 'Koneksi ke server terputus';
      appendLog(
        '[4. FLIP DIAG]',
        `Force Re-Evaluate CHoCH error (Diagnostic-Only): ${reason}`,
        'error'
      );
      addToast('ERROR', 'FLIP Force Re-Eval Error', reason, 'MEJA 4 FLIP');
    } finally {
      setIsReevaluatingFlip(false);
    }
  }, [addToast, appendLog]);

  const handleResyncAtrRules = useCallback(async () => {
    setIsResyncingAtrRules(true);
    try {
      const res = await fetch('/api/engine/resync-atr-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = (await res.json()) as {
        success?: boolean;
        message?: string;
        atrVolatilitySynergy?: AtrVolatilitySynergySnapshot;
        downTopFlip?: DownTopFlipSnapshot;
        sharpBrief?: EngineFeedData['sharpBrief'];
        lastFlipVetoEvent?: FlipVetoEvent | null;
        recentFlipVetoes?: FlipVetoEvent[];
      };
      if (json.success && json.atrVolatilitySynergy) {
        setFeedData((prev) => ({
          ...prev,
          atrVolatilitySynergy: json.atrVolatilitySynergy ?? prev.atrVolatilitySynergy,
          downTopFlip: json.downTopFlip ?? prev.downTopFlip,
          sharpBrief: json.sharpBrief ?? prev.sharpBrief,
          lastFlipVetoEvent: json.lastFlipVetoEvent ?? prev.lastFlipVetoEvent,
          recentFlipVetoes: json.recentFlipVetoes ?? prev.recentFlipVetoes,
        }));
        setEngineSnapshot((prev) => ({
          ...prev,
          atrVolatilitySynergy: json.atrVolatilitySynergy ?? prev.atrVolatilitySynergy,
          downTopFlip: json.downTopFlip ?? prev.downTopFlip,
          sharpBrief: json.sharpBrief ?? prev.sharpBrief,
          lastFlipVetoEvent: json.lastFlipVetoEvent ?? prev.lastFlipVetoEvent,
          recentFlipVetoes: json.recentFlipVetoes ?? prev.recentFlipVetoes,
        }));
        const m5g = json.atrVolatilitySynergy.meja5AtrGuard;
        if (m5g) {
          logMeja5AtrGuardReportToCctv(json.atrVolatilitySynergy, true);
        } else {
          appendLog(
            '[7. AI INDICATOR]',
            `Rule ATR & Volatility 4 sesi dikalibrasi ulang: ${json.atrVolatilitySynergy.activeProfileKey} · ${json.atrVolatilitySynergy.synergyLabel} (OCO ${json.atrVolatilitySynergy.appliedOcoMult.toFixed(2)}x · SL ${json.atrVolatilitySynergy.appliedSlMult.toFixed(2)}x).`,
            'cyber'
          );
        }
        addToast(
          json.atrVolatilitySynergy.blocksNewEntry ? 'WARN' : 'INFO',
          m5g
            ? `Analisa ATR M5 → AI Indikator (${
                m5g.guardTier === 'BLOKIR'
                  ? 'DARURAT'
                  : m5g.guardTier === 'WASPADA'
                    ? 'WASPADA/CATATAN'
                    : 'NORMAL'
              })`
            : 'Rule ATR Sesi Tersinkron',
          json.message || 'Rule 4 sesi berhasil dikalibrasi ulang.',
          'MEJA 5 → MEJA 7'
        );
      } else {
        addToast('WARN', 'Sinkronisasi ATR Gagal', json.message || 'Gagal menyinkronkan rule ATR.', 'MEJA 7');
      }
    } catch (err: any) {
      addToast('ERROR', 'Sinkronisasi ATR Error', err?.message || 'Koneksi server terputus.', 'MEJA 7');
    } finally {
      setIsResyncingAtrRules(false);
    }
  }, [addToast, appendLog, logMeja5AtrGuardReportToCctv]);

  const handleToggleRingSquad = useCallback(
    async (nextEnabled: boolean) => {
      setIsTogglingRingSquad(true);
      try {
        const res = await fetch('/api/ring-squad/toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: nextEnabled }),
        });
        const json = (await res.json()) as {
          success?: boolean;
          enabled?: boolean;
          ringSquad?: IctDmsRingSquadSnapshot;
          error?: string;
        };
        if (json.success) {
          if (json.ringSquad) {
            setFeedData((prev) => ({ ...prev, ringSquad: json.ringSquad }));
            setEngineSnapshot((prev) => ({ ...prev, ringSquad: json.ringSquad }));
            syncRingSquadLogsToCctv(json.ringSquad, false);
          } else {
            void fetchMarketFeeds();
          }
          addToast(
            nextEnabled ? 'SUCCESS' : 'INFO',
            nextEnabled ? 'ICT-DMS Ring Squad AKTIF' : 'ICT-DMS Ring Squad STANDBY',
            nextEnabled
              ? 'Eksekusi live Exness paralel M15 aktif (SL $10 / TP $10, wajib VETO AI Indikator).'
              : 'Tim Ring Squad dijeda — posisi paralel yang sudah terbuka tetap dikawal SL/TP $10.',
            'RING SQUAD'
          );
        } else {
          addToast(
            'WARN',
            'Toggle Ring Squad Gagal',
            json.error || 'Server gagal mengubah status Ring Squad.',
            'RING SQUAD'
          );
        }
      } catch (err: any) {
        addToast(
          'ERROR',
          'Koneksi Ring Squad Error',
          err?.message || 'Gagal menghubungi server Ring Squad.',
          'RING SQUAD'
        );
      } finally {
        setIsTogglingRingSquad(false);
      }
    },
    [addToast, syncRingSquadLogsToCctv]
  );

  const handleForceEvaluateRingSquad = useCallback(async () => {
    setIsEvaluatingRingSquad(true);
    try {
      const cfg = exnessConfigRef.current;
      const res = await fetch('/api/ring-squad/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseBalanceIdr: cfg.baseBalanceIdr > 0 ? cfg.baseBalanceIdr : 150000,
          manualBalanceIdr: exnessAccountRef.current.balance ?? undefined,
          currency: exnessAccountRef.current.currency || 'IDR',
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        ringSquad?: IctDmsRingSquadSnapshot;
        error?: string;
      };
      if (json.success && json.ringSquad) {
        setFeedData((prev) => ({ ...prev, ringSquad: json.ringSquad }));
        setEngineSnapshot((prev) => ({ ...prev, ringSquad: json.ringSquad }));
        syncRingSquadLogsToCctv(json.ringSquad, false);
        addToast(
          'INFO',
          `Scan M15 Ring Squad · ${json.ringSquad.bias}`,
          `ADX M15 ${json.ringSquad.adxM15.toFixed(1)} · AI Gate: ${json.ringSquad.aiGate.verdict} · Lot ${json.ringSquad.lotSize.toFixed(2)}`,
          'RING SQUAD'
        );
      } else {
        addToast(
          'WARN',
          'Scan M15 Gagal',
          json.error || 'Gagal menjalankan evaluasi M15 Ring Squad.',
          'RING SQUAD'
        );
      }
    } catch (err: any) {
      addToast(
        'ERROR',
        'Scan M15 Error',
        err?.message || 'Koneksi server terputus saat scan M15.',
        'RING SQUAD'
      );
    } finally {
      setIsEvaluatingRingSquad(false);
    }
  }, [addToast, syncRingSquadLogsToCctv]);

  const handleClearFlipVetoes = useCallback(async () => {
    try {
      const res = await fetch('/api/engine/clear-flip-vetoes', { method: 'POST' });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (json.success) {
        setFlipVetoEvent(null);
        setFeedData((prev) => ({ ...prev, lastFlipVetoEvent: null, recentFlipVetoes: [] }));
        setEngineSnapshot((prev) => ({
          ...prev,
          flipVetoEvent: null,
          lastFlipVetoEvent: null,
          recentFlipVetoes: [],
        }));
        appendLog('[7. AI INDICATOR VETO]', 'Riwayat log VETO FLIP dibersihkan oleh operator.', 'info');
      }
    } catch {
      // ignore network error
    }
  }, [appendLog]);

  // Poll Market Feed every 15s when robot loop is standby & enforce WITA weekend + session check every 15s
  useEffect(() => {
    void fetchMarketFeeds();
    const feedTimer = setInterval(() => {
      if (!isEngineRunningRef.current) {
        void fetchMarketFeeds();
      }
    }, OCO_CONSTANTS.LOOP_INTERVAL_MS);

    const witaTimer = setInterval(() => {
      const wita = getWitaMarketStatus();
      const currSession = getWitaTradingSession();
      setActiveWitaSession(currSession);
      const sessParams = auditorStateRef.current.currentParams[currSession];
      if (wita.isWeekend && isEngineRunningRef.current) {
        pausedByWeekendRef.current = true;
        setIsEngineRunning(false);
        isEngineRunningRef.current = false;
        appendLog(
          '[OCO.SYS]',
          `MARKET CLOSED - AKHIR PEKAN (${wita.displayLabel}). Mesin dijeda otomatis dan akan aktif kembali saat pasar Senin WITA dibuka.`,
          'warning'
        );
      } else if (!wita.isWeekend && pausedByWeekendRef.current && !killSwitchActiveRef.current) {
        pausedByWeekendRef.current = false;
        resetBackendSyncRef.current = true;
        setIsEngineRunning(true);
        isEngineRunningRef.current = true;
        appendLog(
          '[OCO.SYS]',
          `MARKET OPEN 24/5 (${wita.displayLabel}) — Mesin otomatis aktif kembali pasca jeda akhir pekan.`,
          'success'
        );
      }
      setEngineSnapshot((prev) => {
        if (wita.isWeekend) {
          return {
            ...prev,
            isRunning: false,
            condition: 'MARKET_CLOSED_WEEKEND',
            statusLabel: 'MARKET CLOSED - AKHIR PEKAN',
            activeDesk: 0,
            activeSession: currSession,
            activeSessionParams: sessParams,
            currentAdxThreshold: sessParams.adxH4,
            isWeekendWita: true,
            witaTimeLabel: wita.displayLabel,
          };
        }
        return {
          ...prev,
          isWeekendWita: false,
          witaTimeLabel: wita.displayLabel,
          activeSession: currSession,
          activeSessionParams: sessParams,
          activeOrderMode: sessionOrderModesRef.current[currSession] ?? 'STOP',
          sessionOrderModes: sessionOrderModesRef.current,
          activeAdxOperator: sessionAdxOperatorsRef.current[currSession] ?? 'GTE',
          sessionAdxOperators: sessionAdxOperatorsRef.current,
          activeBiasMandate: sessionBiasMandatesRef.current[currSession] ?? 'AUTO_6TF',
          sessionBiasMandates: sessionBiasMandatesRef.current,
          currentAdxThreshold: sessParams.adxH4,
          condition: prev.condition === 'MARKET_CLOSED_WEEKEND' ? 'IDLE' : prev.condition,
          statusLabel:
            prev.condition === 'MARKET_CLOSED_WEEKEND'
              ? 'MESIN STANDBY · KLIK START ROBOT ENGINE'
              : prev.statusLabel,
        };
      });
    }, 8000);

    return () => {
      clearInterval(feedTimer);
      clearInterval(witaTimer);
    };
  }, [appendLog, fetchMarketFeeds]);

  const persistLearningBundle = useCallback((nextBundle: AiAuditorLearningBundle) => {
    const normalized = normalizeAiAuditorLearningBundle(nextBundle);
    setLearningBundle(normalized);
    learningBundleRef.current = normalized;
    localDb.saveLearningBundle(normalized);
  }, []);

  // Meja 7: Sync session parameters + order modes + ADX operators + bias mandates + all-team learning bundle to backend
  const syncAuditorParamsToBackend = useCallback(
    async (state: AiAuditorState, forceReset = false): Promise<void> => {
      const sess = getWitaTradingSession();
      const activeParams = state.currentParams[sess];
      const activeModes = forceReset
        ? { ...DEFAULT_ALL_SESSION_ORDER_MODES }
        : sessionOrderModesRef.current;
      const activeAdxOps = forceReset
        ? { ...DEFAULT_ALL_SESSION_ADX_OPERATORS }
        : sessionAdxOperatorsRef.current;
      const activeBiasMandates = forceReset
        ? { ...DEFAULT_ALL_SESSION_BIAS_MANDATES }
        : sessionBiasMandatesRef.current;
      const activeBiasPredictions = forceReset
        ? getDefaultSessionBiasPredictions(sess)
        : sessionBiasPredictionsRef.current;
      const activeBundle = forceReset
        ? getDefaultAiAuditorLearningBundle()
        : learningBundleRef.current;
      setActiveWitaSession(sess);

      const nextLearning = {
        ...learningRef.current,
        currentAdxThreshold: activeParams.adxH4,
      };
      learningRef.current = nextLearning;
      saveStoredAdaptiveLearning(nextLearning);

      setEngineSnapshot((prev) => ({
        ...prev,
        activeSession: sess,
        activeSessionParams: activeParams,
        activeOrderMode: activeModes[sess] ?? 'STOP',
        sessionOrderModes: activeModes,
        activeAdxOperator: activeAdxOps[sess] ?? 'GTE',
        sessionAdxOperators: activeAdxOps,
        activeBiasMandate: activeBiasMandates[sess] ?? 'AUTO_6TF',
        sessionBiasMandates: activeBiasMandates,
        sessionBiasPredictions: activeBiasPredictions,
        currentAdxThreshold: activeParams.adxH4,
      }));

      const activeAudCd =
        !forceReset && auditorCooldownUntilRef.current > Date.now()
          ? Math.min(Date.now() + 5 * 60_000, auditorCooldownUntilRef.current)
          : 0;
      auditorCooldownUntilRef.current = activeAudCd;

      const closedForLearning = tradesRef.current
        .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
        .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0))
        .slice(0, 100);

      try {
        const syncRes = await fetchWithTimeout('/api/auditor/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionParams: state.currentParams,
            sessionOrderModes: activeModes,
            sessionAdxOperators: activeAdxOps,
            sessionBiasMandates: activeBiasMandates,
            sessionBiasPredictions: activeBiasPredictions,
            teamDeskParams: activeBundle.teamDeskParams,
            deskDirectives: activeBundle.deskDirectives,
            slRiskDirectives: activeBundle.slRiskDirectives,
            teamLessons: forceReset ? [] : activeBundle.teamLessons.slice(0, 24),
            retroEvaluations: forceReset ? [] : activeBundle.retroEvaluations.slice(0, 10),
            compoundingPlan: compoundingPlanRef.current,
            accountId: exnessConfigRef.current.accountId.trim(),
            auditorCooldownUntil: activeAudCd,
            directive: forceReset ? null : auditorDirectiveRef.current || undefined,
            lessons: forceReset ? [] : auditorLessonsRef.current.slice(0, 12),
            learningTrades: closedForLearning,
            updatedAt: state.updatedAt || activeBundle.updatedAt || '',
            forceReset,
          }),
        }, 12000);
        if (syncRes.ok) {
          const syncJson = await syncRes.json().catch(() => null);
          if (syncJson?.crossDeskLearning) {
            setCrossDeskLearning(syncJson.crossDeskLearning as CrossDeskLearningProfile);
          }
          if (syncJson?.sessionBiasPredictions) {
            const syncedPreds = sanitizeAllSessionBiasPredictions(
              syncJson.sessionBiasPredictions,
              sessionBiasPredictionsRef.current
            );
            setSessionBiasPredictions(syncedPreds);
            sessionBiasPredictionsRef.current = syncedPreds;
            saveStoredSessionBiasPredictions(syncedPreds);
          }
        }
        if (!isEngineRunningRef.current) {
          void fetchMarketFeeds();
        }
      } catch {
        // ignore transient network sync errors
      }
    },
    [fetchMarketFeeds]
  );

  // HYDRATE-FIRST, SYNC-AFTER: Tarik parameter otoritatif server terlebih dahulu agar state browser default
  // tidak pernah menimpa penyesuaian ADX multi-TF per sesi hasil audit Meja 7!
  useEffect(() => {
    void safeFetchJson<{
      success: boolean;
      serverKeyConfigured?: boolean;
      activeSession?: TradingSessionKey;
      activeSessionParams?: AllSessionOcoParams['Asia'];
      allSessionParams?: AllSessionOcoParams;
      sessionOrderModes?: AllSessionOrderModes;
      sessionAdxOperators?: AllSessionAdxOperators;
      sessionBiasMandates?: AllSessionBiasMandates;
      sessionBiasPredictions?: AllSessionBiasPredictions;
      teamDeskParams?: TeamDeskParameters;
      deskDirectives?: DeskDirectivesMap;
      slRiskDirectives?: SlRiskDirectivesMap;
      teamLessons?: TeamLessonRecord[];
      retroEvaluations?: DirectiveRetroEvaluation[];
      teamTelemetry?: TeamMistakeTelemetry;
      crossDeskLearning?: CrossDeskLearningProfile | null;
      compoundingPlan?: CompoundingPlanConfig;
      sessionClock?: GlobalSessionClockSnapshot;
      antiDeadlock?: AuditorAntiDeadlockSnapshot;
      dualTeamEntryApproval?: AiAuditorDualTeamApprovalSnapshot;
      updatedAt?: string;
      auditorCooldownUntil?: number;
      latestDirective?: (Omit<AuditorDirective, 'issuedAt'> & { issuedAt: string | number }) | null;
      lessons?: AuditorLesson[];
    }>('/api/auditor/status', undefined, { retries: 1, retryDelayMs: 500 })
      .then((res) => {
        if (!res?.success) return;
        setServerGeminiConfigured(Boolean(res.serverKeyConfigured));
        if (res.crossDeskLearning) {
          setCrossDeskLearning(res.crossDeskLearning);
        }

        const serverUpdatedMs = res.updatedAt ? Date.parse(res.updatedAt) : 0;
        const localUpdatedMs = auditorStateRef.current.updatedAt
          ? Date.parse(auditorStateRef.current.updatedAt)
          : 0;
        const hasNewerServerRules =
          Boolean(res.allSessionParams) &&
          Number.isFinite(serverUpdatedMs) &&
          serverUpdatedMs > 0 &&
          (!Number.isFinite(localUpdatedMs) || localUpdatedMs <= 0 || serverUpdatedMs > localUpdatedMs + 500);
        const hasNewerLocalRules =
          Number.isFinite(localUpdatedMs) &&
          localUpdatedMs > 0 &&
          (!Number.isFinite(serverUpdatedMs) || serverUpdatedMs <= 0 || localUpdatedMs > serverUpdatedMs + 500);

        if (res.latestDirective) {
          const issuedIso =
            typeof res.latestDirective.issuedAt === 'number'
              ? new Date(res.latestDirective.issuedAt).toISOString()
              : String(res.latestDirective.issuedAt || new Date().toISOString());
          const dirIssuedMs = Date.parse(issuedIso) || 0;
          const localDirMs = auditorDirectiveRef.current?.issuedAt
            ? Date.parse(auditorDirectiveRef.current.issuedAt) || 0
            : 0;
          if (!auditorDirectiveRef.current || dirIssuedMs > localDirMs) {
            const normalizedDir: AuditorDirective = {
              ...res.latestDirective,
              issuedAt: issuedIso,
            };
            setAuditorDirective(normalizedDir);
            auditorDirectiveRef.current = normalizedDir;
            saveStoredAuditorDirective(normalizedDir);
          }
        }

        if (hasNewerServerRules && res.sessionOrderModes) {
          const syncedModes = sanitizeAllSessionOrderModes(
            res.sessionOrderModes,
            sessionOrderModesRef.current
          );
          setSessionOrderModes(syncedModes);
          sessionOrderModesRef.current = syncedModes;
          saveStoredSessionOrderModes(syncedModes);
        }

        if (hasNewerServerRules && res.sessionAdxOperators) {
          const syncedOps = sanitizeAllSessionAdxOperators(
            res.sessionAdxOperators,
            sessionAdxOperatorsRef.current
          );
          setSessionAdxOperators(syncedOps);
          sessionAdxOperatorsRef.current = syncedOps;
          saveStoredSessionAdxOperators(syncedOps);
        }

        if (hasNewerServerRules && res.sessionBiasMandates) {
          const syncedMandates = enforceActiveSessionBiasMandates(
            sanitizeAllSessionBiasMandates(
              res.sessionBiasMandates,
              sessionBiasMandatesRef.current
            )
          );
          setSessionBiasMandates(syncedMandates);
          sessionBiasMandatesRef.current = syncedMandates;
          saveStoredSessionBiasMandates(syncedMandates);
        }

        if (
          res.sessionBiasPredictions &&
          (hasNewerServerRules ||
            sessionBiasPredictionsRef.current.Asia.source === 'DEFAULT' ||
            sessionBiasPredictionsRef.current.London.source === 'DEFAULT' ||
            sessionBiasPredictionsRef.current.NewYork.source === 'DEFAULT')
        ) {
          const syncedPredictions = sanitizeAllSessionBiasPredictions(
            res.sessionBiasPredictions,
            sessionBiasPredictionsRef.current
          );
          setSessionBiasPredictions(syncedPredictions);
          sessionBiasPredictionsRef.current = syncedPredictions;
          saveStoredSessionBiasPredictions(syncedPredictions);
        }

        const localBundleTs = learningBundleRef.current.updatedAt
          ? Date.parse(learningBundleRef.current.updatedAt)
          : 0;
        const shouldHydrateBundle =
          (hasNewerServerRules ||
            (Number.isFinite(serverUpdatedMs) && serverUpdatedMs > localBundleTs + 500) ||
            (Array.isArray(res.teamLessons) &&
              res.teamLessons.length > learningBundleRef.current.teamLessons.length)) &&
          Boolean(
            res.teamDeskParams ||
              res.deskDirectives ||
              res.slRiskDirectives ||
              res.teamLessons
          );
        if (shouldHydrateBundle) {
          const hydratedBundle = normalizeAiAuditorLearningBundle({
            teamDeskParams: res.teamDeskParams ?? learningBundleRef.current.teamDeskParams,
            deskDirectives: res.deskDirectives ?? learningBundleRef.current.deskDirectives,
            slRiskDirectives:
              res.slRiskDirectives ?? learningBundleRef.current.slRiskDirectives,
            teamLessons:
              Array.isArray(res.teamLessons) && res.teamLessons.length > 0
                ? res.teamLessons
                : learningBundleRef.current.teamLessons,
            retroEvaluations:
              Array.isArray(res.retroEvaluations) && res.retroEvaluations.length > 0
                ? res.retroEvaluations
                : learningBundleRef.current.retroEvaluations,
            updatedAt: res.updatedAt || new Date().toISOString(),
          });
          setLearningBundle(hydratedBundle);
          learningBundleRef.current = hydratedBundle;
          saveStoredAiAuditorLearningBundle(hydratedBundle);
        }
        if (res.teamTelemetry) {
          setTeamTelemetry(res.teamTelemetry);
        }
        if (res.compoundingPlan) {
          const serverCompMs = res.compoundingPlan.updatedAt
            ? Date.parse(res.compoundingPlan.updatedAt)
            : 0;
          const localCompMs = compoundingPlanRef.current.updatedAt
            ? Date.parse(compoundingPlanRef.current.updatedAt)
            : 0;
          if (Number.isFinite(serverCompMs) && serverCompMs > localCompMs + 500) {
            const hydratedPlan = sanitizeCompoundingPlan(res.compoundingPlan);
            setCompoundingPlan(hydratedPlan);
            compoundingPlanRef.current = hydratedPlan;
            saveStoredCompoundingPlan(hydratedPlan);
          }
        }
        if (res.sessionClock || res.antiDeadlock || res.dualTeamEntryApproval) {
          setEngineSnapshot((prev) => ({
            ...prev,
            sessionClock: res.sessionClock ?? prev.sessionClock,
            antiDeadlock: res.antiDeadlock ?? prev.antiDeadlock,
            dualTeamEntryApproval: res.dualTeamEntryApproval ?? prev.dualTeamEntryApproval,
          }));
          if (res.antiDeadlock || res.dualTeamEntryApproval) {
            setFeedData((prev) => ({
              ...prev,
              antiDeadlock: res.antiDeadlock ?? prev.antiDeadlock,
              dualTeamEntryApproval: res.dualTeamEntryApproval ?? prev.dualTeamEntryApproval,
            }));
          }
        }

        if (hasNewerServerRules && res.allSessionParams) {
          const hydratedState = normalizeAiAuditorState({
            ...auditorStateRef.current,
            previousParams: auditorStateRef.current.currentParams,
            currentParams: res.allSessionParams,
            sessionOrderModes: sessionOrderModesRef.current,
            sessionAdxOperators: sessionAdxOperatorsRef.current,
            sessionBiasMandates: sessionBiasMandatesRef.current,
            sessionBiasPredictions: sessionBiasPredictionsRef.current,
            auditorLessons: Array.isArray(res.lessons) ? res.lessons : auditorLessonsRef.current,
            reasoning: res.latestDirective?.reasoning || auditorStateRef.current.reasoning,
            lastAuditAt: res.updatedAt || auditorStateRef.current.lastAuditAt,
            updatedAt: res.updatedAt || new Date().toISOString(),
          });
          setAuditorState(hydratedState);
          auditorStateRef.current = hydratedState;
          saveStoredAiAuditorState(hydratedState);

          const sess = getWitaTradingSession();
          const sessCfg = hydratedState.currentParams[sess];
          const nextLearning = {
            ...learningRef.current,
            currentAdxThreshold: sessCfg.adxH4,
          };
          learningRef.current = nextLearning;
          saveStoredAdaptiveLearning(nextLearning);
          setEngineSnapshot((prev) => ({
            ...prev,
            activeSession: sess,
            activeSessionParams: sessCfg,
            activeOrderMode: sessionOrderModesRef.current[sess] ?? 'STOP',
            sessionOrderModes: sessionOrderModesRef.current,
            activeAdxOperator: sessionAdxOperatorsRef.current[sess] ?? 'GTE',
            sessionAdxOperators: sessionAdxOperatorsRef.current,
            activeBiasMandate: sessionBiasMandatesRef.current[sess] ?? 'AUTO_6TF',
            sessionBiasMandates: sessionBiasMandatesRef.current,
            sessionBiasPredictions: sessionBiasPredictionsRef.current,
            currentAdxThreshold: sessCfg.adxH4,
          }));
        } else if (hasNewerLocalRules) {
          // Hanya kirim parameter lokal ke server jika benar-benar punya timestamp audit/edit lebih baru
          void syncAuditorParamsToBackend(auditorStateRef.current);
        }

        if (typeof res.auditorCooldownUntil === 'number' && res.auditorCooldownUntil > Date.now()) {
          const cappedCd = Math.min(Date.now() + 5 * 60_000, res.auditorCooldownUntil);
          auditorCooldownUntilRef.current = cappedCd;
          cooldownUntilRef.current = cappedCd;
          saveStoredCooldownUntil(cappedCd);
        } else if (res.auditorCooldownUntil === 0 && hasNewerServerRules) {
          auditorCooldownUntilRef.current = 0;
          cooldownUntilRef.current = 0;
          saveStoredCooldownUntil(0);
        }

        if (Array.isArray(res.lessons) && res.lessons.length > auditorLessonsRef.current.length) {
          setAuditorLessons(res.lessons);
          auditorLessonsRef.current = res.lessons;
          saveStoredAuditorLessons(res.lessons);
        }
      })
      .catch(() => {});
  }, [syncAuditorParamsToBackend]);

  // (LocalStorage-first: parameter Meja 7 & memori tim tersimpan aman di perangkat lokal melalui localDb)

  // Sync closed trade history to backend Cross-Desk Learning Profile whenever closed trades change
  useEffect(() => {
    const closed = trades
      .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
      .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0))
      .slice(0, 100);
    if (closed.length === 0) return;
    const sig = `${closed.length}:${closed[0]?.id || ''}:${closed.reduce((s, t) => s + (Number(t.pnlIdr) || 0), 0)}`;
    if (sig === lastSyncedLearningSigRef.current) return;
    lastSyncedLearningSigRef.current = sig;
    void fetchWithTimeout(
      '/api/auditor/sync',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          learningTrades: closed,
          updatedAt: '',
        }),
      },
      10000
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.crossDeskLearning) {
          setCrossDeskLearning(json.crossDeskLearning as CrossDeskLearningProfile);
        }
      })
      .catch(() => {});
  }, [trades]);

  // Save Rp 1 Miliar Compounding Plan & push live to OCO backend + LocalStorage
  const handleSaveCompoundingPlan = useCallback(
    async (rawPlan: CompoundingPlanConfig) => {
      const nextPlan = sanitizeCompoundingPlan({
        ...rawPlan,
        updatedAt: new Date().toISOString(),
      });
      setCompoundingPlan(nextPlan);
      compoundingPlanRef.current = nextPlan;
      localDb.saveCompoundingPlan(nextPlan);

      // Sinkronkan Base Modal Manual dari startingCapitalIdr agar Settings, Buku Kas, dan Scale x3 100% seragam
      const syncedManualBase =
        nextPlan.startingCapitalIdr > 0
          ? saveStoredBaseBalanceIdr(nextPlan.startingCapitalIdr)
          : exnessConfigRef.current.baseBalanceIdr;
      if (syncedManualBase !== exnessConfigRef.current.baseBalanceIdr) {
        const nextCfg: ExnessConfig = {
          ...exnessConfigRef.current,
          baseBalanceIdr: syncedManualBase,
        };
        setExnessConfig(nextCfg);
        exnessConfigRef.current = nextCfg;
      }
      const rateNow = feedDataRef.current.usdIdr || 15850;
      const liveBalIdrNow = toAccountIdr(
        exnessAccountRef.current.balance,
        exnessAccountRef.current.currency,
        rateNow
      );
      const nextScaleNow = computeScaledLot(liveBalIdrNow, syncedManualBase);
      const previewLotAudit = computeAdaptiveCompoundingLot({
        equityIdr: liveBalIdrNow !== null && liveBalIdrNow > 0 ? liveBalIdrNow : syncedManualBase,
        manualBaseBalanceIdr: syncedManualBase,
        plan: nextPlan,
        effectiveSlUsd: computeAdaptiveM1SlUsd(feedDataRef.current.adxM1 ?? 18.5).slUsd,
        usdIdrRate: rateNow,
        setupGrade: feedDataRef.current.lotAudit?.setupGrade ?? 'A',
        meja5Params: learningBundleRef.current.teamDeskParams.meja5Risk,
        capitalSource: liveBalIdrNow !== null && liveBalIdrNow > 0 ? 'EXNESS_LIVE' : 'FALLBACK_PLAN',
        rawExnessBalance: exnessAccountRef.current.balance,
        rawExnessCurrency: exnessAccountRef.current.currency,
      });
      setEngineSnapshot((prev) => ({
        ...prev,
        baseBalanceIdr: syncedManualBase,
        nextScaleTargetIdr: nextScaleNow.nextTargetBalanceIdr,
        lotSize: previewLotAudit.finalLot,
        lotAudit: previewLotAudit,
      }));

      try {
        await fetchWithTimeout('/api/auditor/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            compoundingPlan: nextPlan,
            baseBalanceIdr: syncedManualBase,
            accountId: exnessConfigRef.current.accountId.trim(),
          }),
        }, 12000);
      } catch {
        // ignore transient network sync error
      }

      appendLog(
        '[5. API & RISK]',
        `Base Modal Manual & Scale x3 diperbarui: Base ${formatRupiahPlain(syncedManualBase)} · Step x3 ${formatRupiahPlain(syncedManualBase * 3)} (Next ${formatRupiahPlain(nextScaleNow.nextTargetBalanceIdr)}) · Batas Risiko ${nextPlan.enforceRiskCap ? `${nextPlan.maxRiskPercentPerTrade.toFixed(1)}%` : 'BEBAS'} · Boost A+ ${nextPlan.aPlusBoostEnabled ? `maks ${nextPlan.maxAPlusMultiplier.toFixed(2)}x` : 'OFF'}${nextPlan.manualLotOverride > 0 ? ` · Lot Manual ${nextPlan.manualLotOverride.toFixed(2)}` : ''}.`,
        'success'
      );
      addToast(
        'SUCCESS',
        'Base Modal Manual & Scale x3 Disimpan',
        `Base ${formatRupiahPlain(syncedManualBase)} · Next x3 ${formatRupiahPlain(nextScaleNow.nextTargetBalanceIdr)} · Boost A+ ${nextPlan.aPlusBoostEnabled ? `${nextPlan.maxAPlusMultiplier.toFixed(1)}x` : 'OFF'}`,
        'COMPOUNDING'
      );

      if (!isEngineRunningRef.current) {
        void fetchMarketFeeds();
      }
    },
    [addToast, appendLog, fetchMarketFeeds]
  );

  // Refresh combined Meja 1-6 mistake telemetry whenever a desk modal opens or closed trades update
  useEffect(() => {
    if (selectedDesk === null) return;
    const closedSnapshot = tradesRef.current
      .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
      .slice(0, 20);
    let cancelled = false;
    fetchWithTimeout('/api/auditor/team-telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trades: closedSnapshot }),
    }, 12000)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.success && json.teamTelemetry) {
          setTeamTelemetry(json.teamTelemetry);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedDesk, trades.length]);

  const handleSyncBaseBalance = useCallback((newBaseIdr: number) => {
    const normalized = saveStoredBaseBalanceIdr(newBaseIdr);
    const updatedCfg: ExnessConfig = {
      ...exnessConfigRef.current,
      baseBalanceIdr: normalized,
    };
    setExnessConfig(updatedCfg);
    exnessConfigRef.current = updatedCfg;

    const syncedPlan = sanitizeCompoundingPlan({
      ...compoundingPlanRef.current,
      startingCapitalIdr: normalized,
      updatedAt: new Date().toISOString(),
    });
    setCompoundingPlan(syncedPlan);
    compoundingPlanRef.current = syncedPlan;
    saveStoredCompoundingPlan(syncedPlan);

    const acc = exnessAccountRef.current;
    const rate = feedDataRef.current.usdIdr || 15850;
    const currCode = (acc.currency || '').toUpperCase();
    const currentIdr =
      acc.balance !== null && Number.isFinite(acc.balance) && acc.balance > 0
        ? currCode === 'USD'
          ? Math.round(acc.balance * rate)
          : currCode === 'USC' || currCode === 'CENT'
          ? Math.round((acc.balance / 100) * rate)
          : Math.round(acc.balance)
        : toAccountIdr(acc.balance);
    const scale = computeScaledLot(currentIdr, normalized);
    const previewLotAudit = computeAdaptiveCompoundingLot({
      equityIdr: currentIdr !== null && currentIdr > 0 ? currentIdr : normalized,
      manualBaseBalanceIdr: normalized,
      plan: syncedPlan,
      effectiveSlUsd: computeAdaptiveM1SlUsd(feedDataRef.current.adxM1 ?? 18.5).slUsd,
      usdIdrRate: rate,
      setupGrade: feedDataRef.current.lotAudit?.setupGrade ?? 'A',
      meja5Params: learningBundleRef.current.teamDeskParams.meja5Risk,
      capitalSource: currentIdr !== null && currentIdr > 0 ? 'EXNESS_LIVE' : 'FALLBACK_PLAN',
      rawExnessBalance: acc.balance,
      rawExnessCurrency: acc.currency,
    });
    setEngineSnapshot((prev) => ({
      ...prev,
      baseBalanceIdr: normalized,
      lotSize: previewLotAudit.finalLot,
      lotAudit: previewLotAudit,
      nextScaleTargetIdr: scale.nextTargetBalanceIdr,
    }));

    void fetchWithTimeout(
      '/api/auditor/sync',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseBalanceIdr: normalized,
          compoundingPlan: syncedPlan,
          accountId: updatedCfg.accountId.trim(),
        }),
      },
      10000
    ).catch(() => {});
  }, []);

  const sanitizeFirestoreId = useCallback((raw: string, prefix = ''): string => {
    const clean = raw
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    const combined = `${prefix}${clean || Date.now().toString(36)}`;
    return combined.slice(0, 62);
  }, []);

  const syncBrokerLedgerData = useCallback(
    (params: {
      accountBalance: number | null;
      accountCurrency?: string;
      recentClosed?: any[];
      brokerCashflows?: any[];
      openPositionIds?: string[];
      usdIdrRate?: number;
      allowReconcileDelta?: boolean;
      verboseLog?: boolean;
    }) => {
      // Sinkronkan riwayat broker langsung ke LocalStorage (bebas limit cloud)

      const rate =
        params.usdIdrRate && params.usdIdrRate > 1000
          ? params.usdIdrRate
          : feedDataRef.current.usdIdr || 15850;
      const accCurUpper = (params.accountCurrency || 'IDR').trim().toUpperCase();
      const toIdrAmt = (rawVal: number) => {
        if (!Number.isFinite(rawVal)) return 0;
        if (accCurUpper === 'USD') return Math.round(rawVal * rate);
        if (accCurUpper === 'USC' || accCurUpper === 'CENT') return Math.round((rawVal / 100) * rate);
        return Math.round(rawVal);
      };

      const liveOpenPosSet = new Set(params.openPositionIds || []);
      let workingTrades = [...tradesRef.current];
      let tradesDirty = false;
      const tradesToSave: TradeRecord[] = [];
      let syncedDealsCount = 0;

      // 1. Sinkronkan Riwayat Deal Exness (recentClosed) ke Jurnal Trading (trades)
      // Gabungkan seluruh deal close (termasuk Partial TP + Final Close) per positionId agar PnL 100% akurat!
      const resetCutoffMs = ledgerResetCutoffMsRef.current || 0;
      const incomingDeals = Array.isArray(params.recentClosed) ? params.recentClosed : [];
      const aggregatedByPosKey = new Map<
        string,
        {
          representative: any;
          totalPnlIdr: number;
          seenDealKeys: Set<string>;
        }
      >();
      for (const d of incomingDeals) {
        if (!d || typeof d !== 'object') continue;
        // Skip historical Exness deals closed before the user's ledger PnL=0 reset cutoff
        const dealClosedMs =
          typeof d.closedAtMs === 'number' && Number.isFinite(d.closedAtMs) && d.closedAtMs > 0
            ? d.closedAtMs
            : d.closedAt
              ? Date.parse(String(d.closedAt)) || 0
              : 0;
        if (resetCutoffMs > 0 && (dealClosedMs <= 0 || dealClosedMs <= resetCutoffMs)) {
          continue;
        }
        const dealPnlIdr =
          typeof d.profitIdr === 'number' && Number.isFinite(d.profitIdr)
            ? Math.round(d.profitIdr)
            : toIdrAmt(Number(d.profit ?? 0));
        const closePriceNum = Number(d.closePrice ?? 0);
        const isValidClosedDeal =
          Boolean(d.isCloseDeal) ||
          Math.abs(dealPnlIdr) > 0 ||
          (closePriceNum > 0 && Number(d.openPrice ?? 0) > 0);
        if (!isValidClosedDeal) continue;

        const posKey = String(
          d.positionId || d.id || d.orderId || d.dealId || `${dealClosedMs}-${d.openPrice}-${dealPnlIdr}`
        ).trim();
        const subDealKey = String(
          d.dealId || `${posKey}:${dealClosedMs}:${dealPnlIdr}:${closePriceNum}`
        ).trim();
        const prev = aggregatedByPosKey.get(posKey);
        if (!prev) {
          aggregatedByPosKey.set(posKey, {
            representative: d,
            totalPnlIdr: dealPnlIdr,
            seenDealKeys: new Set([subDealKey]),
          });
        } else if (!prev.seenDealKeys.has(subDealKey)) {
          prev.seenDealKeys.add(subDealKey);
          prev.totalPnlIdr = Math.round(prev.totalPnlIdr + dealPnlIdr);
          const prevClosedMs = Number(prev.representative?.closedAtMs || 0);
          if (dealClosedMs >= prevClosedMs || (d.isCloseDeal && !prev.representative?.isCloseDeal)) {
            prev.representative = {
              ...prev.representative,
              ...d,
              openPrice: d.openPrice || prev.representative.openPrice,
              closePrice: d.closePrice || prev.representative.closePrice,
              sl: d.sl || prev.representative.sl,
              tp: d.tp || prev.representative.tp,
              volume: Math.max(Number(d.volume || 0), Number(prev.representative.volume || 0)) || 0.01,
            };
          }
        }
      }

      for (const agg of aggregatedByPosKey.values()) {
        const d = agg.representative;
        const dealPosId = String(d.positionId || d.id || '');
        const dealTicket = d.dealId ? String(d.dealId) : '';
        if (dealPosId && liveOpenPosSet.has(dealPosId)) {
          continue;
        }

        const safeDealId = sanitizeFirestoreId(
          dealPosId || dealTicket || `${d.closedAtMs || Date.now()}-${Math.round((d.openPrice || 0) * 100)}`,
          'EXN-'
        );
        const pnlIdr = Math.round(agg.totalPnlIdr);
        const pnlUsd = Number((pnlIdr / rate).toFixed(2));
        const direction: 'BUY' | 'SELL' = d.direction === 'SELL' ? 'SELL' : 'BUY';
        const openPrice = Number(d.openPrice || d.closePrice || 0);
        const closePrice = Number(d.closePrice || d.openPrice || 0);
        const sl = Number(d.sl || 0);
        const tp = Number(d.tp || 0);
        const lotSize = Number(d.volume || 0.01) > 0 ? Number(d.volume) : 0.01;
        const closedIso = d.closedAt ? String(d.closedAt) : new Date().toISOString();
        const dealDate = closedIso.replace('T', ' ').slice(0, 16);

        const isSlPlus =
          sl > 0 &&
          openPrice > 0 &&
          ((direction === 'BUY' && sl > openPrice + 0.05) ||
            (direction === 'SELL' && sl < openPrice - 0.05));
        const status: 'WIN' | 'LOSS' | 'BE' =
          pnlIdr > 0 || (pnlIdr >= 0 && isSlPlus)
            ? 'WIN'
            : pnlIdr < 0
            ? 'LOSS'
            : 'BE';

        const signStr = pnlIdr > 0 ? '+' : pnlIdr < 0 ? '-' : '';
        const formattedPnl = `${signStr}Rp ${Math.abs(pnlIdr).toLocaleString('id-ID')}`;
        const labelOutcome =
          status === 'WIN' ? 'SL+ PROFIT' : status === 'LOSS' ? 'SL- LOSS' : 'SL BE';
        const slDist = sl > 0 && openPrice > 0 ? Number(Math.abs(openPrice - sl).toFixed(2)) : 0;
        const tpDist = tp > 0 && openPrice > 0 ? Number(Math.abs(tp - openPrice).toFixed(2)) : 0;

        const matchIdx = workingTrades.findIndex((t) => {
          if (t.id === safeDealId) return true;
          if (dealPosId && (t.positionId === dealPosId || t.externalOrderId === dealPosId)) {
            if ((t.status === 'ACTIVE' || t.status === 'OPEN') && liveOpenPosSet.has(dealPosId)) {
              return false;
            }
            return true;
          }
          if (dealTicket && (t.id === sanitizeFirestoreId(dealTicket, 'EXN-') || t.externalOrderId === dealTicket)) {
            return true;
          }
          if (
            (t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE') &&
            t.direction === direction &&
            openPrice > 0 &&
            Math.abs(t.entry - openPrice) < 0.15 &&
            t.date.slice(0, 13) === dealDate.slice(0, 13) &&
            (t.pnlIdr === 0 || Math.abs(t.pnlIdr - pnlIdr) < 500)
          ) {
            return true;
          }
          return false;
        });

        if (matchIdx >= 0) {
          const existing = workingTrades[matchIdx];
          const pnlSettledDiff = pnlIdr !== 0 && Math.abs(existing.pnlIdr - pnlIdr) >= 250;
          const needsUpdate =
            existing.status === 'ACTIVE' ||
            existing.status === 'OPEN' ||
            existing.status === 'PENDING' ||
            existing.status === 'PENDING ORDER' ||
            (existing.pnlIdr === 0 && pnlIdr !== 0) ||
            pnlSettledDiff ||
            (!existing.closePrice && closePrice > 0);
          if (needsUpdate) {
            const updatedRow: TradeRecord = {
              ...existing,
              positionId: existing.positionId || dealPosId || undefined,
              externalOrderId: existing.externalOrderId || dealTicket || undefined,
              status,
              closePrice: closePrice > 0 ? Number(closePrice.toFixed(2)) : existing.closePrice,
              sl: sl > 0 ? Number(sl.toFixed(2)) : existing.sl,
              tp: tp > 0 ? Number(tp.toFixed(2)) : existing.tp,
              pnlIdr: pnlIdr !== 0 ? pnlIdr : existing.pnlIdr,
              pnlUsd: pnlIdr !== 0 ? pnlUsd : existing.pnlUsd,
              triggeredAt: closedIso,
              notes: `[EXNESS ${labelOutcome}] ${direction} @ $${openPrice.toFixed(2)} → $${closePrice.toFixed(2)} | PnL: ${formattedPnl}`.slice(0, 500),
            };
            workingTrades[matchIdx] = updatedRow;
            tradesToSave.push(updatedRow);
            tradesDirty = true;
            syncedDealsCount += 1;
          }
        } else {
          const newRec: TradeRecord = {
            id: safeDealId,
            positionId: dealPosId || undefined,
            externalOrderId: dealTicket || undefined,
            date: dealDate,
            direction,
            orderType: 'EXNESS_HISTORY',
            entry: Number(openPrice.toFixed(2)),
            closePrice: closePrice > 0 ? Number(closePrice.toFixed(2)) : undefined,
            sl: Number(sl.toFixed(2)),
            tp: Number(tp.toFixed(2)),
            slDistanceUsd: slDist,
            tpDistanceUsd: tpDist,
            rrRatio: slDist > 0 && tpDist > 0 ? Number((tpDist / slDist).toFixed(2)) : 0,
            lotSize,
            status,
            pnlIdr,
            pnlUsd,
            triggeredAt: closedIso,
            notes: `[EXNESS ${labelOutcome}] ${direction} ${lotSize.toFixed(2)}L @ $${openPrice.toFixed(2)} → $${closePrice.toFixed(2)} | PnL: ${formattedPnl}`.slice(0, 500),
            divisionRef: 'Exness History Sync',
          };
          workingTrades = [newRec, ...workingTrades];
          tradesToSave.push(newRec);
          tradesDirty = true;
          syncedDealsCount += 1;
        }
      }

      if (tradesDirty) {
        workingTrades.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
        tradesRef.current = workingTrades;
        setTrades(workingTrades);
        localDb.saveTrades(workingTrades);
      }

      // 2. Sinkronkan Cashflow Broker (Deposit / Withdraw) & Rekonsiliasi Saldo Exness -> Buku Kas (capitalEntries)
      let workingCapital = [...capitalEntriesRef.current];
      let capitalDirty = false;
      const capitalToSave: CapitalEntry[] = [];
      let syncedCashflowsCount = 0;

      const cashflows = Array.isArray(params.brokerCashflows) ? params.brokerCashflows : [];
      for (const cf of cashflows) {
        if (!cf || typeof cf !== 'object') continue;
        const cfMs =
          typeof cf.closedAtMs === 'number' && Number.isFinite(cf.closedAtMs)
            ? cf.closedAtMs
            : cf.closedAt
              ? Date.parse(String(cf.closedAt))
              : cf.date
                ? Date.parse(String(cf.date))
                : 0;
        if (resetCutoffMs > 0 && (cfMs <= 0 || cfMs <= resetCutoffMs)) {
          continue;
        }
        const cfAmountIdr = Math.abs(toIdrAmt(Number(cf.amount || 0)));
        if (!Number.isFinite(cfAmountIdr) || cfAmountIdr <= 0) continue;

        const cfId = sanitizeFirestoreId(
          String(cf.id || `${cf.closedAtMs || Date.now()}-${cfAmountIdr}`),
          'EXN-CF-'
        );
        if (workingCapital.some((e) => e.id === cfId)) continue;

        const cfType: 'DEPOSIT' | 'WITHDRAW' = cf.type === 'WITHDRAW' ? 'WITHDRAW' : 'DEPOSIT';
        const cfDate = (
          cf.date ||
          (cf.closedAt
            ? new Date(cf.closedAt).toISOString().replace('T', ' ').slice(0, 16)
            : new Date().toISOString().replace('T', ' ').slice(0, 16))
        ).slice(0, 32);

        const cfEntry: CapitalEntry = {
          id: cfId,
          date: cfDate,
          type: cfType,
          amountIdr: cfAmountIdr,
          notes: `[EXNESS] ${cf.notes || (cfType === 'WITHDRAW' ? 'Withdraw Broker Exness' : 'Deposit Broker Exness')}`.slice(0, 300),
        };
        workingCapital = [cfEntry, ...workingCapital];
        capitalToSave.push(cfEntry);
        capitalDirty = true;
        syncedCashflowsCount += 1;
      }

      const rawAccBal = params.accountBalance;
      const exnessBalanceIdr =
        rawAccBal !== null && Number.isFinite(rawAccBal) && rawAccBal >= 0
          ? toIdrAmt(rawAccBal)
          : null;

      let adjustedDelta = 0;
      const skipAutoBookPopulateAfterWipe = resetCutoffMs > 0 && workingCapital.length === 0;
      if (exnessBalanceIdr !== null && !skipAutoBookPopulateAfterWipe) {
        const realizedPnlIdr = workingTrades
          .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
          .reduce((acc, t) => acc + (Number(t.pnlIdr) || 0), 0);
        const totalDeps = workingCapital
          .filter((e) => e.type === 'DEPOSIT')
          .reduce((acc, e) => acc + (Number(e.amountIdr) || 0), 0);
        const totalWds = workingCapital
          .filter((e) => e.type === 'WITHDRAW')
          .reduce((acc, e) => acc + (Number(e.amountIdr) || 0), 0);
        const baseEntries = workingCapital.filter((e) => e.type === 'BASE_BALANCE');

        const nowDateStr = new Date().toISOString().replace('T', ' ').slice(0, 16);

        if (baseEntries.length === 0 && exnessBalanceIdr > 0) {
          const impliedBase = Math.round(
            exnessBalanceIdr - totalDeps + totalWds - realizedPnlIdr
          );
          const resolvedBase = impliedBase > 0 ? impliedBase : exnessBalanceIdr;
          const baseEntry: CapitalEntry = {
            id: 'EXN-BASE-AUTO',
            date: nowDateStr,
            type: 'BASE_BALANCE',
            amountIdr: resolvedBase,
            notes: '[EXNESS] Modal Awal Tersinkron Saldo Akun',
          };
          workingCapital = [baseEntry, ...workingCapital];
          capitalToSave.push(baseEntry);
          capitalDirty = true;
          handleSyncBaseBalance(resolvedBase);
        }

        const updatedBaseEntries = workingCapital.filter((e) => e.type === 'BASE_BALANCE');
        if (updatedBaseEntries.length > 0) {
          const effectiveBase = updatedBaseEntries[0].amountIdr;
          const postDeps = workingCapital
            .filter((e) => e.type === 'DEPOSIT')
            .reduce((acc, e) => acc + (Number(e.amountIdr) || 0), 0);
          const postWds = workingCapital
            .filter((e) => e.type === 'WITHDRAW')
            .reduce((acc, e) => acc + (Number(e.amountIdr) || 0), 0);
          const bookEquity = effectiveBase + postDeps - postWds + realizedPnlIdr;
          const diffIdr = Math.round(exnessBalanceIdr - bookEquity);

          const prevKnownBal = lastSyncedExnessBalanceRef.current;
          const unexpectedBalanceShift =
            prevKnownBal !== null && exnessBalanceIdr !== prevKnownBal;

          if (
            Math.abs(diffIdr) >= 100 &&
            (params.allowReconcileDelta || unexpectedBalanceShift)
          ) {
            const adjEntry: CapitalEntry = {
              id: sanitizeFirestoreId(String(Date.now()), 'EXN-ADJ-'),
              date: nowDateStr,
              type: diffIdr > 0 ? 'DEPOSIT' : 'WITHDRAW',
              amountIdr: Math.abs(diffIdr),
              notes:
                diffIdr > 0
                  ? '[EXNESS] Sinkronisasi Mutasi/Selisih Masuk Broker'
                  : '[EXNESS] Sinkronisasi Penarikan/Selisih Keluar Broker',
            };
            workingCapital = [adjEntry, ...workingCapital];
            capitalToSave.push(adjEntry);
            capitalDirty = true;
            adjustedDelta = diffIdr;
          }
        }

        lastSyncedExnessBalanceRef.current = exnessBalanceIdr;
      }

      if (capitalDirty) {
        workingCapital.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
        capitalEntriesRef.current = workingCapital;
        setCapitalEntries(workingCapital);
        localDb.saveCapitalEntries(workingCapital);
      }

      if (
        (syncedDealsCount > 0 || syncedCashflowsCount > 0 || adjustedDelta !== 0 || params.verboseLog) &&
        (syncedDealsCount > 0 || syncedCashflowsCount > 0 || adjustedDelta !== 0)
      ) {
        const parts: string[] = [];
        if (syncedDealsCount > 0) parts.push(`${syncedDealsCount} riwayat deal Exness`);
        if (syncedCashflowsCount > 0) parts.push(`${syncedCashflowsCount} mutasi Deposit/Withdraw`);
        if (adjustedDelta !== 0) {
          const sign = adjustedDelta > 0 ? '+' : '-';
          parts.push(`rekonsiliasi selisih saldo ${sign}${formatRupiahPlain(Math.abs(adjustedDelta))}`);
        }
        appendLog(
          '[6. JURNAL]',
          `Auto-Sync Buku Kas & Exness selesai: ${parts.join(', ')}.`,
          'success'
        );
      }

      return {
        syncedDeals: syncedDealsCount,
        syncedCashflows: syncedCashflowsCount,
        adjustedDelta,
        deferred: false,
      };
    },
    [appendLog, handleSyncBaseBalance, sanitizeFirestoreId]
  );

  // Fetch Exness Account Balance, Deal History & Cashflows via CORS-free Backend Proxy (/api/exness/sync)
  const fetchAccountBalance = useCallback(
    async (isAutoPoll = false, allowReconcileDelta = true) => {
      const wita = getWitaMarketStatus();
      if (wita.isWeekend && isAutoPoll) {
        setEngineSnapshot((prev) => ({
          ...prev,
          isRunning: false,
          condition: 'MARKET_CLOSED_WEEKEND',
          statusLabel: 'MARKET CLOSED - AKHIR PEKAN',
          isWeekendWita: true,
          witaTimeLabel: wita.displayLabel,
        }));
        return null;
      }

      const cfg = exnessConfigRef.current;
      const apiKey = cfg.apiKey.trim();
      const secretKey = cfg.secretKey.trim();
      const accountId = cfg.accountId.trim();
      const baseUrl = cfg.baseUrl.trim() || OCO_CONSTANTS.DEFAULT_EXNESS_BASE_URL;
      const credKey = `${apiKey}|${accountId}|${baseUrl}`;

      if (!apiKey || !accountId) {
        authRejectedKeyRef.current = '';
        setExnessAccount({
          status: 'idle',
          balance: null,
          equity: null,
          freeMargin: null,
          currency: 'IDR',
        });
        return null;
      }

      if (isAutoPoll && authRejectedKeyRef.current === credKey) {
        return null;
      }

      if (isSyncingBrokerRef.current) return null;
      isSyncingBrokerRef.current = true;
      setIsSyncingBroker(true);

      setExnessAccount((prev) => ({
        ...prev,
        status: prev.balance !== null ? prev.status : 'loading',
      }));

      try {
        let res: Response;
        try {
          res = await fetchWithTimeout('/api/exness/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey, secretKey, accountId, baseUrl }),
          }, 18000);
          if (res.status === 502 || res.status === 503 || res.status === 504) {
            await new Promise((r) => setTimeout(r, 1000));
            res = await fetchWithTimeout('/api/exness/sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ apiKey, secretKey, accountId, baseUrl }),
            }, 18000);
          }
        } catch {
          await new Promise((r) => setTimeout(r, 1000));
          res = await fetchWithTimeout('/api/exness/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey, secretKey, accountId, baseUrl }),
          }, 18000);
        }
        const contentType = res.headers.get('content-type') || '';
        const bodyText = await res.text().catch(() => '');
        let json: any = null;
        if (bodyText.trim()) {
          try {
            json = JSON.parse(bodyText);
          } catch {
            json = null;
          }
        }
        logGatewayDiagnostic(json?.gatewayDiagnostic, 'SINKRON EXNESS');

        if (!res.ok || !json?.success || !json?.account) {
          if (res.status === 401 || res.status === 403 || res.status === 400) {
            authRejectedKeyRef.current = credKey;
          }
          const looksLikeHtml =
            contentType.toLowerCase().includes('text/html') ||
            bodyText.trim().toLowerCase().startsWith('<!doctype') ||
            bodyText.trim().toLowerCase().startsWith('<html');
          const nonJsonHint =
            json === null
              ? looksLikeHtml
                ? 'Backend API /api/exness/sync mengembalikan HTML (HTTP 200) — pastikan server Express (server.ts) aktif menangani rute /api.'
                : bodyText.trim()
                ? `Respons server bukan JSON (HTTP ${res.status}): ${bodyText.replace(/\s+/g, ' ').slice(0, 180)}`
                : `Respons server kosong (HTTP ${res.status}).`
              : '';
          const errorLabel =
            json?.errorLabel ||
            (json === null
              ? looksLikeHtml
                ? 'API HTML Fallback'
                : `Invalid JSON (${res.status})`
              : res.status === 401
              ? '401 Unauthorized'
              : res.status === 403
              ? '403 Forbidden'
              : res.status === 404
              ? '404 Not Found'
              : json?.success && !json?.account
              ? 'Missing Account Payload'
              : `HTTP ${res.status}`);
          const errorMessage =
            json?.message ||
            nonJsonHint ||
            (json?.success && !json?.account
              ? 'Payload saldo akun tidak ditemukan pada respons /api/exness/sync.'
              : errorLabel);
          const rawResponse =
            typeof json?.rawResponse === 'string' && json.rawResponse
              ? json.rawResponse
              : json === null
              ? bodyText.slice(0, 600)
              : '';
          const attemptedUrl = typeof json?.attemptedUrl === 'string' ? json.attemptedUrl : '';

          const isAuthFail = res.status === 400 || res.status === 401 || res.status === 403;
          setExnessAccount((prev) => ({
            status: 'error',
            balance: isAuthFail ? null : prev.balance,
            equity: isAuthFail ? null : prev.equity,
            freeMargin: isAuthFail ? null : prev.freeMargin,
            currency: prev.currency || 'IDR',
            errorLabel,
            errorMessage,
            rawResponse,
            attemptedUrl,
          }));

          setEngineSnapshot((prev) => ({
            ...prev,
            lastError: errorMessage,
            lastRawResponse: rawResponse,
          }));

          const logKey = `ACC:${errorLabel}:${rawResponse.slice(0, 80)}`;
          if (lastLoggedApiErrRef.current !== logKey) {
            lastLoggedApiErrRef.current = logKey;
            appendLog(
              '[5. API & RISK]',
              `${errorMessage}${rawResponse && !errorMessage.includes(rawResponse.slice(0, 60)) ? `\n[RAW response.text()]: ${rawResponse.slice(0, 500)}` : ''}`,
              'error'
            );
          }

          return { errorLabel, errorMessage, rawResponse };
        }

        const acc = json.account;
        authRejectedKeyRef.current = '';
        const summary: ExnessAccountSummary = {
          status: 'success',
          balance: typeof acc.balance === 'number' ? acc.balance : null,
          equity: typeof acc.equity === 'number' ? acc.equity : null,
          freeMargin: typeof acc.freeMargin === 'number' ? acc.freeMargin : null,
          currency: acc.currency || 'IDR',
          updatedAt: acc.updatedAt || new Date().toISOString(),
        };
        setExnessAccount(summary);

        const openPositions: ExnessOpenPosition[] = Array.isArray(json.positions)
          ? json.positions
          : [];
        const pendingOrders: ExnessPendingOrder[] = Array.isArray(json.pendingOrders)
          ? json.pendingOrders
          : [];
        const liveRate =
          typeof json.usdIdr === 'number' && json.usdIdr > 1000
            ? json.usdIdr
            : feedDataRef.current.usdIdr;

        if (
          (typeof json.usdIdr === 'number' && json.usdIdr > 1000) ||
          json.sessionTargets
        ) {
          setFeedData((prev) => ({
            ...prev,
            ...(typeof json.usdIdr === 'number' && json.usdIdr > 1000
              ? { usdIdr: json.usdIdr }
              : {}),
            ...(json.sessionTargets ? { sessionTargets: json.sessionTargets } : {}),
          }));
        }

        const syncOutcome = syncBrokerLedgerData({
          accountBalance: summary.balance,
          accountCurrency: summary.currency,
          recentClosed: Array.isArray(json.recentClosed) ? json.recentClosed : [],
          brokerCashflows: Array.isArray(json.brokerCashflows) ? json.brokerCashflows : [],
          openPositionIds: openPositions.map((p) => p.id),
          usdIdrRate: liveRate,
          allowReconcileDelta,
          verboseLog: !isAutoPoll,
        });

        const currCode = (summary.currency || '').toUpperCase();
        const currentIdr =
          summary.balance !== null
            ? currCode === 'USD'
              ? Math.round(summary.balance * liveRate)
              : currCode === 'USC' || currCode === 'CENT'
              ? Math.round((summary.balance / 100) * liveRate)
              : Math.round(summary.balance)
            : toAccountIdr(summary.balance);
        // Base Modal SELALU menggunakan input manual pengguna — JANGAN pernah ditimpa saldo live Exness
        const manualBaseIdr =
          exnessConfigRef.current.baseBalanceIdr > 0
            ? exnessConfigRef.current.baseBalanceIdr
            : compoundingPlanRef.current.startingCapitalIdr || 150000;
        const liveEquityComparatorIdr =
          currentIdr !== null && currentIdr > 0 ? currentIdr : manualBaseIdr;
        const liveLotPreview = computeAdaptiveCompoundingLot({
          equityIdr: liveEquityComparatorIdr,
          manualBaseBalanceIdr: manualBaseIdr,
          plan: compoundingPlanRef.current,
          effectiveSlUsd: computeAdaptiveM1SlUsd(feedDataRef.current.adxM1 ?? 18.5).slUsd,
          usdIdrRate: liveRate,
          setupGrade: feedDataRef.current.lotAudit?.setupGrade ?? 'A',
          meja5Params: learningBundleRef.current.teamDeskParams.meja5Risk,
          capitalSource: currentIdr !== null && currentIdr > 0 ? 'EXNESS_LIVE' : 'FALLBACK_PLAN',
          rawExnessBalance: summary.balance,
          rawExnessCurrency: summary.currency,
        });
        const scale = computeScaledLot(currentIdr, manualBaseIdr);
        setEngineSnapshot((prev) => ({
          ...prev,
          lotSize: liveLotPreview.finalLot,
          lotAudit: liveLotPreview,
          nextScaleTargetIdr: scale.nextTargetBalanceIdr,
          baseBalanceIdr: manualBaseIdr,
          openPositions,
          pendingOrders,
          ...(json.sessionTargets ? { sessionTargets: json.sessionTargets } : {}),
          lastSyncAt: new Date().toLocaleTimeString('id-ID'),
          lastError: '',
          lastRawResponse: '',
        }));

        if (!isAutoPoll && json.sessionTargets) {
          const ocoPnl = json.sessionTargets.oco?.sessionPnL ?? 0;
          const ictPnl = json.sessionTargets.ict?.sessionPnL ?? 0;
          const fetchedCnt = json.reconciledSessionDeals?.fetchedDealsCount ?? (Array.isArray(json.recentClosed) ? json.recentClosed.length : 0);
          appendLog(
            '[5. API & RISK]',
            `Sinkronisasi Log Deal Exness selesai (${fetchedCnt} deal diperiksa · ${syncOutcome.syncedDeals} jurnal diperbarui) → PnL Sesi ${json.sessionTargets.activeSession}: Tim OCO ${ocoPnl >= 0 ? '+' : '-'}Rp ${Math.abs(ocoPnl).toLocaleString('id-ID')} | Tim ICT ${ictPnl >= 0 ? '+' : '-'}Rp ${Math.abs(ictPnl).toLocaleString('id-ID')}.`,
            'info'
          );
        }

        return { ...summary, syncOutcome };
      } catch (err: any) {
        const errorMessage = err?.message || 'Network Error — Gagal menghubungi backend.';
        setExnessAccount({
          status: 'error',
          balance: null,
          equity: null,
          freeMargin: null,
          currency: 'IDR',
          errorLabel: 'Network Error',
          errorMessage,
        });
        setEngineSnapshot((prev) => ({
          ...prev,
          lastError: errorMessage,
          lastRawResponse: errorMessage,
        }));
        appendLog('[5. API & RISK]', `Network Error cek & sinkron Exness: ${errorMessage}`, 'error');
        return { errorLabel: 'Network Error', errorMessage };
      } finally {
        isSyncingBrokerRef.current = false;
        setIsSyncingBroker(false);
      }
    },
    [appendLog, logGatewayDiagnostic, syncBrokerLedgerData]
  );

  // Poll Exness Balance, Deal History & Cashflows every 60s when engine is standby & on config update
  useEffect(() => {
    authRejectedKeyRef.current = '';
    void fetchAccountBalance(false, true);
    const timer = setInterval(() => {
      if (!isEngineRunningRef.current) {
        void fetchAccountBalance(true, true);
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [fetchAccountBalance, exnessBalanceRefreshKey]);



  const handleManualBrokerSync = useCallback(() => {
    void fetchAccountBalance(false, true).then((res) => {
      if (res && 'balance' in res && res.balance !== null) {
        const rate = feedDataRef.current.usdIdr || 15850;
        const balIdr =
          (res.currency || '').toUpperCase() === 'USD'
            ? Math.round(res.balance * rate)
            : Math.round(res.balance);
        addToast(
          'INFO',
          'Buku Kas & Exness Sinkron',
          `Saldo Live Exness: ${formatRupiahPlain(balIdr)}`,
          '[EXNESS SYNC]'
        );
      } else if (res && 'errorMessage' in res && res.errorMessage) {
        addToast('ERROR', 'Sinkronisasi Exness Gagal', res.errorMessage, '[EXNESS SYNC]');
      }
    });
  }, [addToast, fetchAccountBalance]);

  // Journal CRUD Handlers (100% LocalStorage via localDb)
  const handleAddTrade = useCallback(
    (trade: TradeRecord) => {
      const updated = [trade, ...tradesRef.current];
      setTrades(updated);
      tradesRef.current = updated;
      localDb.saveTrades(updated);
      setJournalPulseUntil(Date.now() + 6500);
      triggerOfficeMood(trade.status, trade.pnlIdr);
    },
    [triggerOfficeMood]
  );

  const handleUpdateTradeStatus = useCallback(
    (id: string, status: TradeRecord['status'], pnlIdr?: number) => {
      let resolvedPnlIdr = pnlIdr;
      const updated = tradesRef.current.map((t) => {
        if (t.id !== id) return t;
        const rate = feedDataRef.current.usdIdr || 15850;
        const nextPnlIdr = pnlIdr !== undefined ? pnlIdr : t.pnlIdr;
        resolvedPnlIdr = nextPnlIdr;
        const nextPnlUsd =
          pnlIdr !== undefined ? Number((pnlIdr / rate).toFixed(2)) : t.pnlUsd;
        return {
          ...t,
          status,
          pnlIdr: nextPnlIdr,
          pnlUsd: nextPnlUsd,
        };
      });
      setTrades(updated);
      tradesRef.current = updated;
      localDb.saveTrades(updated);
      triggerOfficeMood(status, resolvedPnlIdr);
    },
    [triggerOfficeMood]
  );

  const handleDeleteTrade = useCallback((id: string) => {
    const updated = tradesRef.current.filter((t) => t.id !== id);
    setTrades(updated);
    tradesRef.current = updated;
    localDb.saveTrades(updated);
  }, []);

  // Capital Journal (Buku Kas IDR) Handlers (100% LocalStorage via localDb)
  const handleAddCapitalEntry = useCallback(
    (entry: CapitalEntry) => {
      const updated = [entry, ...capitalEntriesRef.current];
      setCapitalEntries(updated);
      capitalEntriesRef.current = updated;
      localDb.saveCapitalEntries(updated);
      appendLog(
        '[6. JURNAL]',
        `Buku Kas [${entry.type}]: ${formatRupiahPlain(entry.amountIdr)} — ${entry.notes}`,
        entry.type === 'WITHDRAW' ? 'warning' : 'success'
      );
    },
    [appendLog]
  );

  const handleDeleteCapitalEntry = useCallback((id: string) => {
    const updated = capitalEntriesRef.current.filter((e) => e.id !== id);
    setCapitalEntries(updated);
    capitalEntriesRef.current = updated;
    localDb.saveCapitalEntries(updated);
  }, []);

  // CORE MECHANICAL OCO ENGINE TICK (BACKEND-AUTHORITATIVE LOOP EVERY 15 SECONDS)
  const runEngineTick = useCallback(async () => {
    if (!isEngineRunningRef.current || killSwitchActiveRef.current) return;
    if (isTickBusyRef.current) return;

    // 0. Deteksi Hari Libur (Sabtu / Minggu waktu lokal WITA) -> Matikan mesin & blokir tembakan API
    const wita = getWitaMarketStatus();
    if (wita.isWeekend) {
      setIsEngineRunning(false);
      isEngineRunningRef.current = false;
      appendLog(
        '[OCO.SYS]',
        `MARKET CLOSED - AKHIR PEKAN (${wita.displayLabel}). Mesin dimatikan otomatis (tidak menembak API).`,
        'warning'
      );
      setEngineSnapshot((prev) => ({
        ...prev,
        isRunning: false,
        condition: 'MARKET_CLOSED_WEEKEND',
        statusLabel: 'MARKET CLOSED - AKHIR PEKAN',
        activeDesk: 0,
        isWeekendWita: true,
        witaTimeLabel: wita.displayLabel,
        lastError: '',
      }));
      return;
    }

    isTickBusyRef.current = true;
    try {
      const cfg = exnessConfigRef.current;
      const apiKey = cfg.apiKey.trim();
      const accountId = cfg.accountId.trim();
      const baseUrl = cfg.baseUrl.trim() || OCO_CONSTANTS.DEFAULT_EXNESS_BASE_URL;

      if (!apiKey || !accountId) {
        const currentIdr = toAccountIdr(
          exnessAccountRef.current.balance,
          exnessAccountRef.current.currency,
          feedDataRef.current.usdIdr || 15850
        );
        const scale = computeScaledLot(currentIdr, cfg.baseBalanceIdr);
        const msg = 'Exness API Key / Account ID belum diisi. Klik Meja 5 atau Set API.';
        if (lastLoggedApiErrRef.current !== 'NO_CREDS') {
          lastLoggedApiErrRef.current = 'NO_CREDS';
          appendLog('[5. API & RISK]', msg, 'warning');
        }
        setEngineSnapshot((prev) => ({
          ...prev,
          isRunning: true,
          condition: 'API_ERROR',
          statusLabel: 'BUTUH KREDENSIAL EXNESS (MEJA 5)',
          activeDesk: 5,
          lotSize: scale.lotSize,
          nextScaleTargetIdr: scale.nextTargetBalanceIdr,
          baseBalanceIdr: cfg.baseBalanceIdr,
          lastError: msg,
          lastSyncAt: new Date().toLocaleTimeString('id-ID'),
          isWeekendWita: false,
          witaTimeLabel: wita.displayLabel,
        }));
        return;
      }

      // Eksekusi state machine lengkap (Patuh AI Auditor Rules untuk OCO & FLIP, loop 8 detik, timeout keras 25 detik)
      const res = await fetchWithTimeout('/api/exness/engine-tick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey,
          secretKey: cfg.secretKey.trim(),
          accountId,
          baseUrl,
          baseBalanceIdr: cfg.baseBalanceIdr,
          resetSyncFlag: resetBackendSyncRef.current,
          clientState: {
            learning: learningRef.current,
            flipTimestamps: flipTimestampsRef.current,
            cooldownUntil: auditorCooldownUntilRef.current,
            auditorCooldownUntil: auditorCooldownUntilRef.current,
            auditorUpdatedAt: auditorStateRef.current.updatedAt || '',
            sessionParams: auditorStateRef.current.currentParams,
            sessionOrderModes: sessionOrderModesRef.current,
            sessionAdxOperators: sessionAdxOperatorsRef.current,
            sessionBiasMandates: sessionBiasMandatesRef.current,
            compoundingPlan: compoundingPlanRef.current,
          },
        }),
      }, 25000);
      const contentType = res.headers.get('content-type') || '';
      const bodyText = await res.text().catch(() => '');
      let json: any = null;
      if (bodyText.trim()) {
        try {
          json = JSON.parse(bodyText);
        } catch {
          json = null;
        }
      }
      logGatewayDiagnostic(json?.gatewayDiagnostic, 'ENGINE TICK');

      if (!res.ok || !json?.success) {
        if (res.status === 423 || json?.marketClosed) {
          setIsEngineRunning(false);
          isEngineRunningRef.current = false;
          appendLog('[OCO.SYS]', 'MARKET CLOSED - AKHIR PEKAN (diblokir backend).', 'warning');
          setEngineSnapshot((prev) => ({
            ...prev,
            isRunning: false,
            condition: 'MARKET_CLOSED_WEEKEND',
            statusLabel: 'MARKET CLOSED - AKHIR PEKAN',
            activeDesk: 0,
            isWeekendWita: true,
            witaTimeLabel: json?.witaTimeStr || wita.displayLabel,
          }));
          return;
        }

        if (res.status === 429 || json?.rateLimited) {
          appendLog(
            '[5. API & RISK]',
            'Menunggu 1 menit karena limit API Exness...',
            'warning'
          );
          const currentIdr = toAccountIdr(
            exnessAccountRef.current.balance,
            exnessAccountRef.current.currency,
            feedDataRef.current.usdIdr || 15850
          );
          const scale = computeScaledLot(currentIdr, cfg.baseBalanceIdr);
          setEngineSnapshot((prev) => ({
            ...prev,
            isRunning: true,
            condition: 'RATE_LIMITED_429',
            statusLabel: 'RATE LIMIT 429 · MENUNGGU 1 MENIT...',
            activeDesk: 5,
            lotSize: scale.lotSize,
            nextScaleTargetIdr: scale.nextTargetBalanceIdr,
            baseBalanceIdr: cfg.baseBalanceIdr,
            lastError: 'Menunggu 1 menit karena limit API Exness... (HTTP 429 Too Many Requests)',
            lastSyncAt: new Date().toLocaleTimeString('id-ID'),
            isWeekendWita: false,
            witaTimeLabel: wita.displayLabel,
          }));
          return;
        }

        const looksLikeHtml =
          contentType.toLowerCase().includes('text/html') ||
          bodyText.trim().toLowerCase().startsWith('<!doctype') ||
          bodyText.trim().toLowerCase().startsWith('<html');
        const nonJsonHint =
          json === null
            ? looksLikeHtml
              ? 'Backend API /api/exness/engine-tick mengembalikan HTML (HTTP 200) — pastikan server Express (server.ts) aktif menangani rute /api.'
              : bodyText.trim()
              ? `Respons server bukan JSON (HTTP ${res.status}): ${bodyText.replace(/\s+/g, ' ').slice(0, 180)}`
              : `Respons server kosong (HTTP ${res.status}).`
            : '';

        const errorLabel =
          json?.errorLabel ||
          (json === null
            ? looksLikeHtml
              ? 'API HTML Fallback'
              : `Invalid JSON (${res.status})`
            : res.status === 401
            ? '401 Unauthorized'
            : res.status === 403
            ? '403 Forbidden'
            : res.status === 404
            ? '404 Not Found'
            : `HTTP ${res.status}`);
        const errorMessage = json?.message || nonJsonHint || errorLabel;
        const rawResponse =
          typeof json?.rawResponse === 'string' && json.rawResponse
            ? json.rawResponse
            : json === null
            ? bodyText.slice(0, 600)
            : '';
        const attemptedUrl = typeof json?.attemptedUrl === 'string' ? json.attemptedUrl : '';

        const isAuthFail = res.status === 400 || res.status === 401 || res.status === 403;
        setExnessAccount((prev) => ({
          status: 'error',
          balance: isAuthFail ? null : prev.balance,
          equity: isAuthFail ? null : prev.equity,
          freeMargin: isAuthFail ? null : prev.freeMargin,
          currency: prev.currency || 'IDR',
          errorLabel,
          errorMessage,
          rawResponse,
          attemptedUrl,
        }));

        const errKey = `TICK:${errorLabel}:${rawResponse.slice(0, 80)}`;
        if (lastLoggedApiErrRef.current !== errKey) {
          lastLoggedApiErrRef.current = errKey;
          appendLog(
            '[5. API & RISK]',
            `Gagal engine-tick Exness: ${errorMessage}${rawResponse && !errorMessage.includes(rawResponse.slice(0, 60)) ? `\n[RAW response.text()]: ${rawResponse.slice(0, 600)}` : ''}`,
            'error'
          );
        }

        const scale = computeScaledLot(null, cfg.baseBalanceIdr);
        setEngineSnapshot((prev) => ({
          ...prev,
          isRunning: true,
          condition: 'API_ERROR',
          statusLabel: `EXNESS ERR: ${errorLabel}`,
          activeDesk: 5,
          lotSize: scale.lotSize,
          nextScaleTargetIdr: scale.nextTargetBalanceIdr,
          baseBalanceIdr: cfg.baseBalanceIdr,
          lastError: errorMessage,
          lastRawResponse: rawResponse,
          lastSyncAt: new Date().toLocaleTimeString('id-ID'),
          isWeekendWita: false,
          witaTimeLabel: wita.displayLabel,
        }));
        return;
      }

      // Tick sukses -> reset error cache & sync reset flag
      resetBackendSyncRef.current = false;
      lastLoggedApiErrRef.current = '';

      const acc = json.account;
      const balanceNum = typeof acc?.balance === 'number' ? acc.balance : null;
      setExnessAccount({
        status: 'success',
        balance: balanceNum,
        equity: typeof acc?.equity === 'number' ? acc.equity : null,
        freeMargin: typeof acc?.freeMargin === 'number' ? acc.freeMargin : null,
        currency: acc?.currency || 'IDR',
        updatedAt: acc?.updatedAt || new Date().toISOString(),
      });

      const quote = json.quote || {};
      const ind = json.indicators || {};
      const eng = json.engine || {};
      const positions: ExnessOpenPosition[] = Array.isArray(json.positions) ? json.positions : [];
      const pendingOrders: ExnessPendingOrder[] = Array.isArray(json.pendingOrders)
        ? json.pendingOrders
        : [];

      const fdSnap = feedDataRef.current;
      const liveBid = Number(quote.bid ?? fdSnap.bid);
      const liveAsk = Number(quote.ask ?? fdSnap.ask);
      const liveSpread = Number(quote.spread ?? fdSnap.spread);
      const liveAdx = Number(ind.adx14 ?? fdSnap.adx14);
      const liveAdxM15 = Number(ind.adxM15 ?? fdSnap.adxM15 ?? 22.8);
      const liveAdxM15Slope = Number(ind.adxM15Slope ?? fdSnap.adxM15Slope ?? 0);
      const liveAdxM1 = Number(ind.adxM1 ?? fdSnap.adxM1 ?? 18.5);
      const liveAdxM1Slope = Number(ind.adxM1Slope ?? fdSnap.adxM1Slope ?? 0);
      const livePlusDi = Number(ind.plusDi14 ?? fdSnap.plusDi14);
      const liveMinusDi = Number(ind.minusDi14 ?? fdSnap.minusDi14);
      const dmsFallback = computeDmsAndAsymmetricOco(
        livePlusDi,
        liveMinusDi,
        liveAdx,
        liveAdxM15,
        liveAdxM15Slope
      );
      const liveDiDiff = Number(ind.diDiff ?? dmsFallback.diDiff);
      const liveDmsBias = (ind.dmsBias ?? dmsFallback.dmsBias) as typeof engineSnapshot.dmsBias;
      const liveOcoDist = Number(ind.ocoDistanceUsd ?? fdSnap.ocoDistanceUsd ?? dmsFallback.staticBaseOcoUsd);
      const liveBuyDist = Number(ind.buyStopDistanceUsd ?? dmsFallback.buyStopDistanceUsd);
      const liveSellDist = Number(ind.sellStopDistanceUsd ?? dmsFallback.sellStopDistanceUsd);
      const liveLimitLegDist = Number(ind.limitLegDistanceUsd ?? eng.limitLegDistanceUsd ?? liveSellDist);
      const liveStopLegDist = Number(ind.stopLegDistanceUsd ?? eng.stopLegDistanceUsd ?? liveBuyDist);
      const liveEntryAllowed = Boolean(ind.entryAllowed ?? eng.entryAllowed ?? (eng.adxPassed && liveDmsBias !== 'CHOPPY'));
      const resolvedSessionOrderModes = eng.sessionOrderModes
        ? sanitizeAllSessionOrderModes(eng.sessionOrderModes, sessionOrderModesRef.current)
        : sessionOrderModesRef.current;
      const tickSession = (eng.activeSession as TradingSessionKey) || getWitaTradingSession();
      const resolvedActiveOrderMode =
        eng.activeOrderMode === 'LIMIT' || eng.activeOrderMode === 'STOP'
          ? eng.activeOrderMode
          : resolvedSessionOrderModes[tickSession] ?? 'STOP';
      if (
        eng.sessionOrderModes &&
        (resolvedSessionOrderModes.Asia !== sessionOrderModesRef.current.Asia ||
          resolvedSessionOrderModes.London !== sessionOrderModesRef.current.London ||
          resolvedSessionOrderModes.NewYork !== sessionOrderModesRef.current.NewYork)
      ) {
        setSessionOrderModes(resolvedSessionOrderModes);
        sessionOrderModesRef.current = resolvedSessionOrderModes;
        saveStoredSessionOrderModes(resolvedSessionOrderModes);
      }
      const resolvedSessionAdxOperators = eng.sessionAdxOperators
        ? sanitizeAllSessionAdxOperators(eng.sessionAdxOperators, sessionAdxOperatorsRef.current)
        : sessionAdxOperatorsRef.current;
      const resolvedActiveAdxOperator: AdxOperator =
        eng.activeAdxOperator === 'LTE' || eng.activeAdxOperator === 'GTE'
          ? eng.activeAdxOperator
          : resolvedSessionAdxOperators[tickSession] ?? 'GTE';
      if (
        eng.sessionAdxOperators &&
        (resolvedSessionAdxOperators.Asia !== sessionAdxOperatorsRef.current.Asia ||
          resolvedSessionAdxOperators.London !== sessionAdxOperatorsRef.current.London ||
          resolvedSessionAdxOperators.NewYork !== sessionAdxOperatorsRef.current.NewYork)
      ) {
        setSessionAdxOperators(resolvedSessionAdxOperators);
        sessionAdxOperatorsRef.current = resolvedSessionAdxOperators;
        saveStoredSessionAdxOperators(resolvedSessionAdxOperators);
      }
      const resolvedSessionBiasMandates = enforceActiveSessionBiasMandates(
        eng.sessionBiasMandates
          ? sanitizeAllSessionBiasMandates(eng.sessionBiasMandates, sessionBiasMandatesRef.current)
          : sessionBiasMandatesRef.current,
        tickSession
      );
      const resolvedActiveBiasMandate: BiasMandate =
        eng.activeBiasMandate === 'AUTO_6TF' ||
        eng.activeBiasMandate === 'BULLISH_ONLY' ||
        eng.activeBiasMandate === 'BEARISH_ONLY' ||
        eng.activeBiasMandate === 'HOLD'
          ? eng.activeBiasMandate
          : resolvedSessionBiasMandates[tickSession] ?? 'AUTO_6TF';
      if (
        eng.sessionBiasMandates &&
        (resolvedSessionBiasMandates.Asia !== sessionBiasMandatesRef.current.Asia ||
          resolvedSessionBiasMandates.London !== sessionBiasMandatesRef.current.London ||
          resolvedSessionBiasMandates.NewYork !== sessionBiasMandatesRef.current.NewYork)
      ) {
        setSessionBiasMandates(resolvedSessionBiasMandates);
        sessionBiasMandatesRef.current = resolvedSessionBiasMandates;
        saveStoredSessionBiasMandates(resolvedSessionBiasMandates);
      }
      const resolvedSessionBiasPredictions = eng.sessionBiasPredictions
        ? sanitizeAllSessionBiasPredictions(
            eng.sessionBiasPredictions,
            sessionBiasPredictionsRef.current
          )
        : sessionBiasPredictionsRef.current;
      if (
        eng.sessionBiasPredictions &&
        JSON.stringify(resolvedSessionBiasPredictions) !==
          JSON.stringify(sessionBiasPredictionsRef.current)
      ) {
        setSessionBiasPredictions(resolvedSessionBiasPredictions);
        sessionBiasPredictionsRef.current = resolvedSessionBiasPredictions;
        saveStoredSessionBiasPredictions(resolvedSessionBiasPredictions);
      }
      if (eng.auditorUpdatedAt) {
        const tickAudMs = Date.parse(eng.auditorUpdatedAt);
        const localAudMs = auditorStateRef.current.updatedAt
          ? Date.parse(auditorStateRef.current.updatedAt)
          : 0;
        if (Number.isFinite(tickAudMs) && tickAudMs > localAudMs + 500) {
          if (eng.allSessionParams) {
            const hydratedTickAud = normalizeAiAuditorState({
              ...auditorStateRef.current,
              previousParams: auditorStateRef.current.currentParams,
              currentParams: eng.allSessionParams,
              sessionBiasMandates: resolvedSessionBiasMandates,
              sessionBiasPredictions: resolvedSessionBiasPredictions,
              updatedAt: eng.auditorUpdatedAt,
            });
            setAuditorState(hydratedTickAud);
            auditorStateRef.current = hydratedTickAud;
            saveStoredAiAuditorState(hydratedTickAud);
          }
          if (eng.teamDeskParams) {
            const hydratedTickBundle = normalizeAiAuditorLearningBundle({
              ...learningBundleRef.current,
              teamDeskParams: eng.teamDeskParams,
              updatedAt: eng.auditorUpdatedAt,
            });
            setLearningBundle(hydratedTickBundle);
            learningBundleRef.current = hydratedTickBundle;
            saveStoredAiAuditorLearningBundle(hydratedTickBundle);
          }
        }
      }
      const resolvedEffectiveBias: EffectiveDirectionalBias =
        (eng.effectiveBias ?? ind.effectiveBias ?? ind.topDown?.effectiveBias ?? (liveDmsBias === 'CHOPPY' ? 'HOLD' : liveDmsBias)) as EffectiveDirectionalBias;
      const resolvedBiasAlignment: 'ALIGNED' | 'CONFLICT' | 'HOLD' =
        (eng.biasAlignmentStatus ?? ind.biasAlignmentStatus ?? ind.topDown?.biasAlignmentStatus ?? (resolvedEffectiveBias === 'HOLD' ? 'HOLD' : 'ALIGNED')) as 'ALIGNED' | 'CONFLICT' | 'HOLD';
      const resolvedPriorityLeg: PriorityLeg =
        (eng.priorityLeg ?? ind.priorityLeg ?? ind.topDown?.priorityLeg ?? 'BALANCED') as PriorityLeg;
      const resolvedBracketPairLabel: string =
        eng.ocoBracketPairLabel ??
        ind.ocoBracketPairLabel ??
        ind.topDown?.ocoBracketPairLabel ??
        (resolvedEffectiveBias === 'BULLISH'
          ? 'BUY_LIMIT + BUY_STOP'
          : resolvedEffectiveBias === 'BEARISH'
            ? 'SELL_LIMIT + SELL_STOP'
            : 'HOLD');
      const fallbackAdaptiveSl = computeAdaptiveM1SlUsd(liveAdxM1);
      const liveAdaptiveSlUsd =
        typeof ind.adaptiveSlUsd === 'number'
          ? ind.adaptiveSlUsd
          : typeof eng.adaptiveSlUsd === 'number'
          ? eng.adaptiveSlUsd
          : fallbackAdaptiveSl.slUsd;
      const liveAdaptiveSlTier =
        typeof ind.adaptiveSlTierLabel === 'string' && ind.adaptiveSlTierLabel
          ? ind.adaptiveSlTierLabel
          : typeof eng.adaptiveSlTierLabel === 'string' && eng.adaptiveSlTierLabel
          ? eng.adaptiveSlTierLabel
          : fallbackAdaptiveSl.tierLabel;

      setFeedData((prev) => ({
        ...prev,
        xauusd: Number(((liveBid + liveAsk) / 2).toFixed(2)),
        bid: liveBid,
        ask: liveAsk,
        spread: liveSpread,
        adx14: liveAdx,
        adxH4Slope: typeof ind.adxH4Slope === 'number' ? ind.adxH4Slope : prev.adxH4Slope,
        diDiffH4: typeof ind.diDiffH4 === 'number' ? ind.diDiffH4 : prev.diDiffH4,
        adxH1: typeof ind.adxH1 === 'number' ? ind.adxH1 : prev.adxH1,
        adxH1Slope: typeof ind.adxH1Slope === 'number' ? ind.adxH1Slope : prev.adxH1Slope,
        diDiffH1: typeof ind.diDiffH1 === 'number' ? ind.diDiffH1 : prev.diDiffH1,
        adxM30: typeof ind.adxM30 === 'number' ? ind.adxM30 : prev.adxM30,
        adxM30Slope: typeof ind.adxM30Slope === 'number' ? ind.adxM30Slope : prev.adxM30Slope,
        diDiffM30: typeof ind.diDiffM30 === 'number' ? ind.diDiffM30 : prev.diDiffM30,
        adxM15: liveAdxM15,
        adxM15Slope: liveAdxM15Slope,
        adxM5: typeof ind.adxM5 === 'number' ? ind.adxM5 : prev.adxM5,
        adxM5Slope: typeof ind.adxM5Slope === 'number' ? ind.adxM5Slope : prev.adxM5Slope,
        diDiffM5: typeof ind.diDiffM5 === 'number' ? ind.diDiffM5 : prev.diDiffM5,
        adxM1: liveAdxM1,
        adxM1Slope: liveAdxM1Slope,
        diDiffM1: typeof ind.diDiffM1 === 'number' ? ind.diDiffM1 : prev.diDiffM1,
        adxEffective: typeof ind.adxEffective === 'number' ? ind.adxEffective : prev.adxEffective,
        plusDi14: livePlusDi,
        minusDi14: liveMinusDi,
        diDiff: liveDiDiff,
        dmsBias: liveDmsBias,
        topDown: ind.topDown ?? prev.topDown,
        precision: ind.precision ?? eng.precision ?? prev.precision,
        marketStructure: ind.marketStructure ?? eng.marketStructure ?? prev.marketStructure,
        sessionClock: eng.sessionClock ?? ind.sessionClock ?? prev.sessionClock,
        sessionBiasFilter: eng.sessionBiasFilter ?? ind.sessionBiasFilter ?? prev.sessionBiasFilter,
        lotAudit: eng.lotAudit ?? ind.lotAudit ?? prev.lotAudit,
        pullbackReversal: eng.pullbackReversal ?? ind.pullbackReversal ?? prev.pullbackReversal,
        liquiditySweep: eng.liquiditySweep ?? ind.liquiditySweep ?? prev.liquiditySweep,
        downTopFlip: eng.downTopFlip ?? ind.downTopFlip ?? prev.downTopFlip,
        sharpBrief: eng.sharpBrief ?? ind.sharpBrief ?? prev.sharpBrief,
        liveExnessCapital: eng.liveExnessCapital ?? ind.liveExnessCapital ?? prev.liveExnessCapital,
        meetingSession: eng.meetingSession ?? prev.meetingSession,
        deskCompliance: eng.deskCompliance ?? ind.deskCompliance ?? prev.deskCompliance,
        ocoDistanceUsd: liveOcoDist,
        buyStopDistanceUsd: liveBuyDist,
        sellStopDistanceUsd: liveSellDist,
        limitLegDistanceUsd: liveLimitLegDist,
        stopLegDistanceUsd: liveStopLegDist,
        priorityLeg: resolvedPriorityLeg,
        effectiveBias: resolvedEffectiveBias,
        biasAlignmentStatus: resolvedBiasAlignment,
        ocoBracketPairLabel: resolvedBracketPairLabel,
        adaptiveSlUsd: liveAdaptiveSlUsd,
        adaptiveSlTierLabel: liveAdaptiveSlTier,
        activeOrderMode: resolvedActiveOrderMode,
        sessionOrderModes: resolvedSessionOrderModes,
        activeAdxOperator: resolvedActiveAdxOperator,
        sessionAdxOperators: resolvedSessionAdxOperators,
        activeBiasMandate: resolvedActiveBiasMandate,
        sessionBiasMandates: resolvedSessionBiasMandates,
        sessionBiasPredictions: resolvedSessionBiasPredictions,
        entryAllowed: liveEntryAllowed,
        antiFakeoutReason: typeof ind.antiFakeoutReason === 'string' ? ind.antiFakeoutReason : prev.antiFakeoutReason,
        antiDeadlock: eng.antiDeadlock ?? prev.antiDeadlock,
        macroMicroBias: eng.macroMicroBias ?? ind.topDown?.macroMicroBias ?? prev.macroMicroBias,
        dualTeamEntryApproval: eng.dualTeamEntryApproval ?? prev.dualTeamEntryApproval,
        updatedAt: new Date().toISOString(),
      }));

      // Sinkronkan Adaptive Learning & Cooldown ke localStorage
      const nextLearning = {
        version: 'h4_adx33' as const,
        currentAdxThreshold: Number(ind.currentAdxThreshold ?? learningRef.current.currentAdxThreshold),
        consecutiveWins: Number(ind.consecutiveWins ?? learningRef.current.consecutiveWins),
        consecutiveLosses: Number(ind.consecutiveLosses ?? learningRef.current.consecutiveLosses),
      };
      learningRef.current = nextLearning;
      saveStoredAdaptiveLearning(nextLearning);

      if (Array.isArray(eng.flipTimestamps)) {
        flipTimestampsRef.current = eng.flipTimestamps;
        saveStoredFlipTimestamps(eng.flipTimestamps);
      }
      if (typeof eng.auditorCooldownUntil === 'number') {
        auditorCooldownUntilRef.current =
          eng.auditorCooldownUntil > Date.now()
            ? Math.min(Date.now() + 5 * 60_000, eng.auditorCooldownUntil)
            : 0;
      }
      // Cooldown hanya berasal dari perintah AI Auditor (maks 5M); tidak ada cooldown pasca close
      cooldownUntilRef.current = auditorCooldownUntilRef.current;
      saveStoredCooldownUntil(cooldownUntilRef.current);

      const incomingScoutRelay: ScoutRelayEvent | null = eng.scoutRelayEvent ?? null;
      if (
        incomingScoutRelay &&
        incomingScoutRelay.id &&
        incomingScoutRelay.id !== lastScoutRelayIdRef.current
      ) {
        lastScoutRelayIdRef.current = incomingScoutRelay.id;
        setScoutRelayEvent(incomingScoutRelay);
      }

      const incomingFlipVeto: FlipVetoEvent | null =
        eng.flipVetoEvent ?? eng.lastFlipVetoEvent ?? null;
      if (
        incomingFlipVeto &&
        incomingFlipVeto.id &&
        incomingFlipVeto.id !== lastFlipVetoIdRef.current
      ) {
        lastFlipVetoIdRef.current = incomingFlipVeto.id;
        setFlipVetoEvent(incomingFlipVeto);
      }

      // Debug Logging Hook for Meja 4 FLIP Scout (Down-Top ADX/DMS, CHoCH/MSS, Liquidity Sweep)
      const resolvedDownTopFlip: DownTopFlipSnapshot | undefined =
        eng.downTopFlip ?? ind.downTopFlip;
      const resolvedMarketStructure: MarketStructureSnapshot | undefined =
        eng.marketStructure ?? ind.marketStructure;
      const resolvedLiquiditySweep: LiquiditySweepSnapshot | undefined =
        eng.liquiditySweep ?? ind.liquiditySweep;
      logMeja4FlipScoutDebug({
        downTopFlip: resolvedDownTopFlip,
        marketStructure: resolvedMarketStructure,
        liquiditySweep: resolvedLiquiditySweep,
        effectiveBias: resolvedEffectiveBias,
        scoutRelay: incomingScoutRelay,
        openPositionCount: positions.length,
        pendingOrderCount: pendingOrders.length,
        bid: liveBid,
        ask: liveAsk,
      });

      if (eng.newsIntel) {
        applyNewsIntelSnapshot(eng.newsIntel, false);
      }

      if (
        eng.conflictAutoAuditTrigger &&
        serverGeminiConfigured &&
        !isAuditorWorkingRef.current &&
        runAiAuditRef.current
      ) {
        void runAiAuditRef.current(false, eng.conflictAutoAuditTrigger);
      } else if (
        eng.lossStreakAutoAuditTrigger &&
        serverGeminiConfigured &&
        !isAuditorWorkingRef.current &&
        runAiAuditRef.current
      ) {
        void runAiAuditRef.current(false, undefined, eng.lossStreakAutoAuditTrigger);
      } else if (
        eng.slPatternAutoAuditTrigger &&
        serverGeminiConfigured &&
        !isAuditorWorkingRef.current &&
        runAiAuditRef.current
      ) {
        void runAiAuditRef.current(false, undefined, undefined, eng.slPatternAutoAuditTrigger);
      }

      // FASE 2 (#7): Audio Triggers via Howler.js
      const audioEvents: AudioEventsPayload = json.audioEvents || {};
      const nextReadyToArm = liveEntryAllowed;
      if (audioEvents.radarBreakout) {
        triggerRadarBreakoutPulse();
      }
      if (audioEvents.radarBreakout || (prevAdxPassedRef.current === false && nextReadyToArm)) {
        playRadarSiren();
      }
      prevAdxPassedRef.current = nextReadyToArm;
      if (audioEvents.orderFilled) playKaChing();
      if (audioEvents.slMovedBe) playSwoosh();
      if (audioEvents.tradeWin) playCoinsFall();
      if (audioEvents.tradeLossOrCooldown) playBuzzError();

      // FASE 4 (#13): Divisi 6 Auto-Journal Lifecycle (PENDING -> ACTIVE -> WIN/LOSS/BE) + Reward/Punishment Trigger
      const placedPending: PlacedPendingPayload[] = Array.isArray(json.placedPendingOrders)
        ? json.placedPendingOrders
        : [];
      const cancelledIds: string[] = Array.isArray(json.cancelledPendingIds)
        ? json.cancelledPendingIds
        : [];
      const newlyActivated: NewlyActivatedPositionPayload[] = Array.isArray(
        json.newlyActivatedPositions
      )
        ? json.newlyActivatedPositions
        : [];
      const closedRecs: TradeRecord[] = Array.isArray(json.closedRecords)
        ? json.closedRecords
        : [];

      let workingTrades = [...tradesRef.current];
      let tradesDirty = false;

      // 13a. Record new Pending Orders (SELL_LIMIT / BUY_LIMIT)
      for (const po of placedPending) {
        const exists = workingTrades.some(
          (t) =>
            (t.externalOrderId && t.externalOrderId === po.orderId) ||
            t.id === `OCO-PND-${po.orderId}`
        );
        if (!exists) {
          const slDist = Number(Math.abs(po.price - po.sl).toFixed(2));
          const tpDist = Number(Math.abs(po.tp - po.price).toFixed(2));
          const newPending: TradeRecord = {
            id: `OCO-PND-${po.orderId}`,
            externalOrderId: po.orderId,
            date: (po.createdAt || new Date().toISOString()).replace('T', ' ').slice(0, 16),
            direction: po.direction,
            orderType: po.orderType,
            entry: Number(po.price.toFixed(2)),
            sl: Number(po.sl.toFixed(2)),
            tp: Number(po.tp.toFixed(2)),
            slDistanceUsd: slDist,
            tpDistanceUsd: tpDist,
            rrRatio: slDist > 0 ? Number((tpDist / slDist).toFixed(2)) : 2.0,
            lotSize: po.volume,
            status: 'PENDING',
            pnlIdr: 0,
            pnlUsd: 0,
            notes: `Pending ${po.orderType} terpasang di Exness`,
            divisionRef: 'Divisi 1 OCO Setup',
          };
          workingTrades = [newPending, ...workingTrades];
          tradesDirty = true;
        }
      }

      // 13b. Remove netted/cancelled/expired Pending Orders
      if (cancelledIds.length > 0) {
        const placedIdSet = new Set(placedPending.map((po) => po.orderId));
        const livePendingIdSet = new Set(pendingOrders.map((po) => po.id));
        const noLiveUnfilledLeft = positions.length === 0 && pendingOrders.length === 0;
        const remaining: TradeRecord[] = [];
        for (const t of workingTrades) {
          const isPendingRow = t.status === 'PENDING' || t.status === 'PENDING ORDER';
          const matchesCancelledId = Boolean(t.externalOrderId && cancelledIds.includes(t.externalOrderId));
          const orphanedOldPending =
            noLiveUnfilledLeft &&
            isPendingRow &&
            (!t.externalOrderId || (!placedIdSet.has(t.externalOrderId) && !livePendingIdSet.has(t.externalOrderId)));
          if (isPendingRow && (matchesCancelledId || orphanedOldPending)) {
            tradesDirty = true;
          } else {
            remaining.push(t);
          }
        }
        workingTrades = remaining;
        if (
          Array.isArray(json.logs) &&
          json.logs.some((l: any) => typeof l?.message === 'string' && l.message.includes('MEJA 6 AUTO-DEL 5M'))
        ) {
          setJournalPulseUntil(Date.now() + 4500);
        }
      }

      // 13c. Upgrade matching PENDING -> ACTIVE (or add new ACTIVE e.g. Flip)
      for (const pos of newlyActivated) {
        const alreadyActiveIdx = workingTrades.findIndex(
          (t) =>
            (t.status === 'ACTIVE' || t.status === 'OPEN') &&
            t.positionId &&
            t.positionId === pos.id
        );
        if (alreadyActiveIdx >= 0) continue;

        const pendingIdx = workingTrades.findIndex(
          (t) =>
            (t.status === 'PENDING' || t.status === 'PENDING ORDER') &&
            t.direction === pos.direction
        );

        if (pendingIdx >= 0) {
          const prevRow = workingTrades[pendingIdx];
          const updatedRow: TradeRecord = {
            ...prevRow,
            positionId: pos.id,
            status: 'ACTIVE',
            entry: Number(pos.openPrice.toFixed(2)),
            sl: pos.sl > 0 ? Number(pos.sl.toFixed(2)) : prevRow.sl,
            tp: pos.tp > 0 ? Number(pos.tp.toFixed(2)) : prevRow.tp,
            lotSize: pos.volume || prevRow.lotSize,
            triggeredAt: new Date().toISOString(),
            notes: `Order Filled -> ACTIVE @ $${pos.openPrice.toFixed(2)} (#${pos.id})`,
          };
          workingTrades[pendingIdx] = updatedRow;
          tradesDirty = true;
        } else {
          const newActive: TradeRecord = {
            id: `OCO-ACT-${pos.id}`,
            positionId: pos.id,
            date: new Date().toISOString().replace('T', ' ').slice(0, 16),
            direction: pos.direction,
            orderType: pos.id.startsWith('FLIP') ? 'FLIP_MARKET' : 'OCO_ACTIVE',
            entry: Number(pos.openPrice.toFixed(2)),
            sl: Number((pos.sl || 0).toFixed(2)),
            tp: Number((pos.tp || 0).toFixed(2)),
            slDistanceUsd: pos.sl > 0 ? Number(Math.abs(pos.openPrice - pos.sl).toFixed(2)) : 0,
            tpDistanceUsd: 0,
            rrRatio: 0,
            lotSize: pos.volume || 0.01,
            status: 'ACTIVE',
            pnlIdr: 0,
            pnlUsd: 0,
            triggeredAt: new Date().toISOString(),
            notes: `Posisi ACTIVE @ $${pos.openPrice.toFixed(2)} (#${pos.id})`,
            divisionRef: 'Divisi 6 Auto-Journal',
          };
          workingTrades = [newActive, ...workingTrades];
          tradesDirty = true;
        }
      }

      // 13d. Close matching ACTIVE/OPEN -> WIN/LOSS/BE (Real Exness Deal History PnL IDR)
      if (closedRecs.length > 0) {
        for (const rec of closedRecs) {
          const dedupeKey = rec.positionId || rec.id;
          if (lastProcessedClosedIdsRef.current.has(dedupeKey)) continue;
          lastProcessedClosedIdsRef.current.add(dedupeKey);
          if (lastProcessedClosedIdsRef.current.size > 200) {
            lastProcessedClosedIdsRef.current.clear();
          }

          const activeIdx = workingTrades.findIndex(
            (t) =>
              (t.status === 'ACTIVE' || t.status === 'OPEN') &&
              ((t.positionId && rec.positionId && t.positionId === rec.positionId) ||
                (t.direction === rec.direction && Math.abs(t.entry - rec.entry) < 2.0))
          );

          if (activeIdx >= 0) {
            const prevRow = workingTrades[activeIdx];
            const closedRow: TradeRecord = {
              ...prevRow,
              status: rec.status,
              closePrice: rec.closePrice,
              sl: rec.sl,
              tp: rec.tp,
              slDistanceUsd: rec.slDistanceUsd,
              tpDistanceUsd: rec.tpDistanceUsd,
              rrRatio: rec.rrRatio,
              pnlIdr: rec.pnlIdr,
              pnlUsd: rec.pnlUsd,
              notes: rec.notes,
              triggeredAt: rec.triggeredAt || prevRow.triggeredAt,
            };
            workingTrades[activeIdx] = closedRow;
          } else {
            workingTrades = [rec, ...workingTrades];
          }

          tradesDirty = true;
          setJournalPulseUntil(Date.now() + 6500);
          triggerOfficeMood(rec.status, rec.pnlIdr);
        }
      }

      if (tradesDirty) {
        workingTrades.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
        tradesRef.current = workingTrades;
        setTrades(workingTrades);
        localDb.saveTrades(workingTrades);
      }

      // 13e. Sinkronisasi otomatis Buku Kas & Riwayat Broker Exness tiap engine-tick
      syncBrokerLedgerData({
        accountBalance: balanceNum,
        accountCurrency: acc?.currency || 'IDR',
        recentClosed: Array.isArray(json.recentClosed) ? json.recentClosed : [],
        brokerCashflows: Array.isArray(json.brokerCashflows) ? json.brokerCashflows : [],
        openPositionIds: positions.map((p) => p.id),
        usdIdrRate: typeof json.usdIdr === 'number' ? json.usdIdr : feedDataRef.current.usdIdr,
        allowReconcileDelta: true,
      });

      // Catat log dari backend (deduplikasi log tahan OCO yang sama persis beruntun agar terminal rapi)
      if (Array.isArray(json.logs)) {
        for (const l of json.logs as Array<{ division: string; message: string; type: TerminalLog['type'] }>) {
          const isHoldLog =
            l.message.includes('OCO ditahan') ||
            l.message.includes('Flip ditahan') ||
            l.message.includes('Tahan OCO') ||
            l.message.includes('Jeda 1 menit analisa ulang') ||
            l.message.includes('COOLDOWN AI AUDITOR') ||
            l.message.includes('Mesin PAUSE');
          if (isHoldLog) {
            if (lastLoggedHoldMsgRef.current !== l.message) {
              lastLoggedHoldMsgRef.current = l.message;
              appendLog(l.division, l.message, l.type);
            }
          } else {
            lastLoggedHoldMsgRef.current = '';
            appendLog(l.division, l.message, l.type);
          }
        }
      }

      if (Array.isArray(json.toasts)) {
        for (const t of json.toasts) {
          addToast(t.type, t.message, t.subMessage, t.tag);
        }
      }
      if (json.alertPulse) {
        setAlertPulseUntil(Date.now() + 6500);
      }

      const tickRate =
        typeof json.usdIdr === 'number' && json.usdIdr > 1000
          ? json.usdIdr
          : feedDataRef.current.usdIdr || 15850;
      const tickCurr = (acc?.currency || 'IDR').toUpperCase();
      const manualBaseIdr = cfg.baseBalanceIdr > 0 ? cfg.baseBalanceIdr : 150000;
      const liveTickBalanceIdr =
        typeof eng.liveExnessCapital?.liveBalanceIdr === 'number' && eng.liveExnessCapital.liveBalanceIdr > 0
          ? eng.liveExnessCapital.liveBalanceIdr
          : balanceNum !== null && balanceNum > 0
          ? tickCurr === 'USD'
            ? Math.round(balanceNum * tickRate)
            : tickCurr === 'USC' || tickCurr === 'CENT'
            ? Math.round((balanceNum / 100) * tickRate)
            : Math.round(balanceNum)
          : manualBaseIdr;
      // JANGAN pernah timpa cfg.baseBalanceIdr dengan saldo live Exness — hitung Scale x3 dari Base Modal Manual
      const fallbackScale = computeScaledLot(liveTickBalanceIdr, manualBaseIdr);

      // Sync 30s Meeting Room office mood directly with server-authoritative meetingSession
      if (eng.meetingSession?.active && typeof eng.meetingSession.endsAt === 'number' && eng.meetingSession.endsAt > Date.now()) {
        const remMs = Math.max(1500, eng.meetingSession.endsAt - Date.now());
        if (officeMoodTimerRef.current !== null) {
          window.clearTimeout(officeMoodTimerRef.current);
          officeMoodTimerRef.current = null;
        }
        setOfficeMood('MEETING');
        officeMoodTimerRef.current = window.setTimeout(() => {
          setOfficeMood('NEUTRAL');
          officeMoodTimerRef.current = null;
        }, remMs);
      } else if (eng.condition !== 'PAUSED_MEETING' && eng.meetingSession && !eng.meetingSession.active) {
        setOfficeMood((curr) => (curr === 'MEETING' ? 'NEUTRAL' : curr));
      }

      setEngineSnapshot((prev) => ({
        ...prev,
        isRunning: true,
        condition: eng.condition || 'IDLE',
        statusLabel: eng.statusLabel || 'MEMANTAU PASAR...',
        activeDesk: typeof eng.activeDesk === 'number' ? eng.activeDesk : 5,
        activeSession: tickSession,
        activeSessionParams:
          eng.activeSessionParams ||
          auditorStateRef.current.currentParams[getWitaTradingSession()],
        activeOrderMode: resolvedActiveOrderMode,
        sessionOrderModes: resolvedSessionOrderModes,
        activeAdxOperator: resolvedActiveAdxOperator,
        sessionAdxOperators: resolvedSessionAdxOperators,
        activeBiasMandate: resolvedActiveBiasMandate,
        sessionBiasMandates: resolvedSessionBiasMandates,
        effectiveBias: resolvedEffectiveBias,
        biasAlignmentStatus: resolvedBiasAlignment,
        priorityLeg: resolvedPriorityLeg,
        ocoBracketPairLabel: resolvedBracketPairLabel,
        adaptiveSlUsd: liveAdaptiveSlUsd,
        adaptiveSlTierLabel: liveAdaptiveSlTier,
        lotSize: typeof eng.lotSize === 'number' ? eng.lotSize : fallbackScale.lotSize,
        nextScaleTargetIdr:
          typeof eng.nextScaleTargetIdr === 'number'
            ? eng.nextScaleTargetIdr
            : fallbackScale.nextTargetBalanceIdr,
        baseBalanceIdr: manualBaseIdr,
        adx14: liveAdx,
        adxH4Slope: typeof ind.adxH4Slope === 'number' ? ind.adxH4Slope : prev.adxH4Slope,
        diDiffH4: typeof ind.diDiffH4 === 'number' ? ind.diDiffH4 : prev.diDiffH4,
        adxH1: typeof ind.adxH1 === 'number' ? ind.adxH1 : prev.adxH1,
        adxH1Slope: typeof ind.adxH1Slope === 'number' ? ind.adxH1Slope : prev.adxH1Slope,
        diDiffH1: typeof ind.diDiffH1 === 'number' ? ind.diDiffH1 : prev.diDiffH1,
        adxM30: typeof ind.adxM30 === 'number' ? ind.adxM30 : prev.adxM30,
        adxM30Slope: typeof ind.adxM30Slope === 'number' ? ind.adxM30Slope : prev.adxM30Slope,
        diDiffM30: typeof ind.diDiffM30 === 'number' ? ind.diDiffM30 : prev.diDiffM30,
        adxM15: liveAdxM15,
        adxM15Slope: liveAdxM15Slope,
        adxM5: typeof ind.adxM5 === 'number' ? ind.adxM5 : prev.adxM5,
        adxM5Slope: typeof ind.adxM5Slope === 'number' ? ind.adxM5Slope : prev.adxM5Slope,
        diDiffM5: typeof ind.diDiffM5 === 'number' ? ind.diDiffM5 : prev.diDiffM5,
        adxM1: liveAdxM1,
        adxM1Slope: liveAdxM1Slope,
        diDiffM1: typeof ind.diDiffM1 === 'number' ? ind.diDiffM1 : prev.diDiffM1,
        adxEffective: typeof ind.adxEffective === 'number' ? ind.adxEffective : prev.adxEffective,
        plusDi14: livePlusDi,
        minusDi14: liveMinusDi,
        diDiff: liveDiDiff,
        dmsBias: liveDmsBias,
        topDown: ind.topDown ?? prev.topDown,
        precision: eng.precision ?? ind.precision ?? prev.precision,
        marketStructure: eng.marketStructure ?? ind.marketStructure ?? prev.marketStructure,
        profitRuntime: eng.profitRuntime ?? prev.profitRuntime,
        sessionClock: eng.sessionClock ?? ind.sessionClock ?? prev.sessionClock ?? getGlobalSessionClock(),
        sessionBiasFilter: eng.sessionBiasFilter ?? ind.sessionBiasFilter ?? prev.sessionBiasFilter,
        lotAudit: eng.lotAudit ?? ind.lotAudit ?? prev.lotAudit,
        pullbackReversal: eng.pullbackReversal ?? ind.pullbackReversal ?? prev.pullbackReversal,
        liquiditySweep: eng.liquiditySweep ?? ind.liquiditySweep ?? prev.liquiditySweep,
        downTopFlip: eng.downTopFlip ?? ind.downTopFlip ?? prev.downTopFlip,
        atrVolatilitySynergy:
          eng.atrVolatilitySynergy ?? ind.atrVolatilitySynergy ?? prev.atrVolatilitySynergy,
        scoutRelayEvent: incomingScoutRelay ?? prev.scoutRelayEvent ?? null,
        lastScoutRelayEvent:
          eng.lastScoutRelayEvent ?? incomingScoutRelay ?? prev.lastScoutRelayEvent ?? null,
        flipVetoEvent: eng.flipVetoEvent ?? prev.flipVetoEvent ?? null,
        lastFlipVetoEvent:
          eng.lastFlipVetoEvent ?? eng.flipVetoEvent ?? prev.lastFlipVetoEvent ?? null,
        recentFlipVetoes: eng.recentFlipVetoes ?? prev.recentFlipVetoes ?? [],
        ringSquad: eng.ringSquad ?? prev.ringSquad,
        sessionTargets: eng.sessionTargets ?? prev.sessionTargets,
        antiDeadlock: eng.antiDeadlock ?? prev.antiDeadlock,
        macroMicroBias: eng.macroMicroBias ?? ind.topDown?.macroMicroBias ?? prev.macroMicroBias,
        dualTeamEntryApproval: eng.dualTeamEntryApproval ?? prev.dualTeamEntryApproval,
        sharpBrief: eng.sharpBrief ?? ind.sharpBrief ?? prev.sharpBrief,
        liveExnessCapital: eng.liveExnessCapital ?? ind.liveExnessCapital ?? prev.liveExnessCapital,
        meetingSession: eng.meetingSession ?? prev.meetingSession,
        deskCompliance: eng.deskCompliance ?? ind.deskCompliance ?? prev.deskCompliance,
        adxPassed: Boolean(eng.adxPassed),
        entryAllowed: liveEntryAllowed,
        antiFakeoutReason: typeof ind.antiFakeoutReason === 'string' ? ind.antiFakeoutReason : prev.antiFakeoutReason,
        ocoDistanceUsd: liveOcoDist,
        buyStopDistanceUsd: liveBuyDist,
        sellStopDistanceUsd: liveSellDist,
        limitLegDistanceUsd: liveLimitLegDist,
        stopLegDistanceUsd: liveStopLegDist,
        currentAdxThreshold: nextLearning.currentAdxThreshold,
        consecutiveWins: nextLearning.consecutiveWins,
        consecutiveLosses: nextLearning.consecutiveLosses,
        bid: liveBid,
        ask: liveAsk,
        openPositions: positions,
        pendingOrders,
        flipsLastHour:
          typeof eng.flipsLastHour === 'number'
            ? eng.flipsLastHour
            : flipTimestampsRef.current.length,
        cooldownUntil: cooldownUntilRef.current,
        lastBeStatus: eng.lastBeStatus || prev.lastBeStatus,
        lastTrailStatus: eng.lastTrailStatus || prev.lastTrailStatus,
        lastFlipInfo: eng.lastFlipInfo || prev.lastFlipInfo,
        lastError: eng.lastError || '',
        lastRawResponse: eng.lastRawResponse || '',
        lastSyncAt: new Date().toLocaleTimeString('id-ID'),
        isWeekendWita: false,
        witaTimeLabel: eng.witaTimeLabel || wita.displayLabel,
      }));
      if (eng.ringSquad) {
        syncRingSquadLogsToCctv(eng.ringSquad, true);
      }
      if (eng.atrVolatilitySynergy ?? ind.atrVolatilitySynergy) {
        logMeja5AtrGuardReportToCctv(eng.atrVolatilitySynergy ?? ind.atrVolatilitySynergy, false);
      }
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError' || err?.name === 'TimeoutError';
      const errMsg = isTimeout
        ? 'Timeout engine-tick (25s) — koneksi sementara lambat, otomatis lanjut siklus 8 detik berikutnya.'
        : err?.message || 'Network Error';
      if (lastLoggedApiErrRef.current !== errMsg) {
        lastLoggedApiErrRef.current = errMsg;
        appendLog('[5. API & RISK]', `Network Error engine-tick: ${errMsg}`, 'error');
      }
    } finally {
      isTickBusyRef.current = false;
    }
  }, [
    addToast,
    appendLog,
    applyNewsIntelSnapshot,
    logGatewayDiagnostic,
    logMeja4FlipScoutDebug,
    logMeja5AtrGuardReportToCctv,
    syncBrokerLedgerData,
    syncRingSquadLogsToCctv,
    triggerOfficeMood,
    triggerRadarBreakoutPulse,
  ]);

  runEngineTickRef.current = runEngineTick;

  // 15-Second Mechanical Engine Interval (stabil via ref — TIDAK pernah reset/menembak ulang saat bid/ask berubah!)
  useEffect(() => {
    if (!isEngineRunning || killSwitchActive) return;
    void runEngineTickRef.current?.();
    const timer = setInterval(() => {
      void runEngineTickRef.current?.();
    }, OCO_CONSTANTS.LOOP_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isEngineRunning, killSwitchActive]);

  // Start / Stop Robot Engine Handler (Auto-Sync Balance IDR as baseBalance on START)
  const handleToggleRobotEngine = async () => {
    if (killSwitchActive) {
      addToast('SL', 'KILL SWITCH AKTIF', 'Nonaktifkan Kill Switch terlebih dahulu.');
      return;
    }

    const wita = getWitaMarketStatus();
    if (wita.isWeekend) {
      setIsEngineRunning(false);
      isEngineRunningRef.current = false;
      appendLog(
        '[OCO.SYS]',
        `MARKET CLOSED - AKHIR PEKAN (${wita.displayLabel}). Tidak dapat menyalakan mesin di hari Sabtu/Minggu WITA.`,
        'warning'
      );
      addToast(
        'WARN',
        'MARKET CLOSED - AKHIR PEKAN',
        `Pasar tutup saat ini (${wita.displayLabel}). Robot otomatis siap saat pasar buka Senin pagi WITA.`,
        '[WEEKEND GUARD WITA]'
      );
      setEngineSnapshot((prev) => ({
        ...prev,
        isRunning: false,
        condition: 'MARKET_CLOSED_WEEKEND',
        statusLabel: 'MARKET CLOSED - AKHIR PEKAN',
        activeDesk: 0,
        isWeekendWita: true,
        witaTimeLabel: wita.displayLabel,
      }));
      return;
    }

    const nextState = !isEngineRunning;
    pausedByWeekendRef.current = false;
    lastLoggedHoldMsgRef.current = '';
    lastLoggedApiErrRef.current = '';

    if (nextState) {
      resetBackendSyncRef.current = true;
      appendLog(
        '[OCO.SYS]',
        `START ROBOT ENGINE — Patokan Base Modal Manual: ${formatRupiahPlain(exnessConfigRef.current.baseBalanceIdr)} (Step Scale x3: ${formatRupiahPlain(exnessConfigRef.current.baseBalanceIdr * 3)}). Menarik Saldo Live Exness sebagai pembanding...`,
        'info'
      );

      const cfg = exnessConfigRef.current;
      const manualBaseIdr = cfg.baseBalanceIdr > 0 ? cfg.baseBalanceIdr : 150000;
      if (cfg.apiKey.trim() && cfg.accountId.trim()) {
        const accRes = await fetchAccountBalance(false);
        if (accRes && 'balance' in accRes && typeof accRes.balance === 'number' && accRes.balance > 0) {
          const rate = feedDataRef.current.usdIdr || 15850;
          const accCurr = (accRes.currency || '').toUpperCase();
          const liveExnessIdr =
            accCurr === 'USD'
              ? Math.round(accRes.balance * rate)
              : accCurr === 'USC' || accCurr === 'CENT'
              ? Math.round((accRes.balance / 100) * rate)
              : Math.round(accRes.balance);
          const syncedScale = computeScaledLot(liveExnessIdr, manualBaseIdr);
          setEngineSnapshot((prev) => ({
            ...prev,
            baseBalanceIdr: manualBaseIdr,
            nextScaleTargetIdr: syncedScale.nextTargetBalanceIdr,
            lotSize: syncedScale.lotSize,
          }));
          appendLog(
            '[5. API & RISK]',
            `Base Modal Manual: ${formatRupiahPlain(manualBaseIdr)} · Saldo Live Exness: ${formatRupiahPlain(liveExnessIdr)} -> Scale x3 Lv.${syncedScale.scaleStepLevel} (${syncedScale.lotSize.toFixed(2)} Lot · Next x3: ${formatRupiahPlain(syncedScale.nextTargetBalanceIdr)})`,
            'success'
          );
        }
      }

      lastFlipScoutDebugSigRef.current = '';
      setIsEngineRunning(true);
      isEngineRunningRef.current = true;
      appendLog(
        '[OCO.SYS]',
        'START ROBOT ENGINE — Loop mekanis cepat 8 detik aktif (Patuh Rules AI Auditor · Early Ignition M1–M5 · Auto-Adapt)!',
        'success'
      );
      setEngineSnapshot((prev) => ({
        ...prev,
        isRunning: true,
        statusLabel: 'MENYALAKAN MESIN OCO (LOOP CEPAT 8 DETIK)...',
        activeDesk: 1,
        isWeekendWita: false,
        witaTimeLabel: wita.displayLabel,
      }));
    } else {
      setIsEngineRunning(false);
      isEngineRunningRef.current = false;
      appendLog('[OCO.SYS]', 'STOP ROBOT ENGINE — Mesin dihentikan manual.', 'warning');
      setEngineSnapshot((prev) => ({
        ...prev,
        isRunning: false,
        condition: 'IDLE',
        statusLabel: 'MESIN STANDBY · KLIK START ROBOT ENGINE',
        activeDesk: 0,
        isWeekendWita: false,
        witaTimeLabel: wita.displayLabel,
      }));
    }
  };

  // Emergency Kill Switch Handlers
  const handleToggleKillSwitch = () => {
    setIsKillSwitchModalOpen(true);
  };

  const confirmToggleKillSwitch = () => {
    const next = !killSwitchActive;
    setKillSwitchActive(next);
    killSwitchActiveRef.current = next;
    try {
      localStorage.setItem(STORAGE_KEYS.KILL_SWITCH, String(next));
    } catch {
      // ignore storage restriction
    }
    setIsKillSwitchModalOpen(false);
    if (next) {
      setIsEngineRunning(false);
      isEngineRunningRef.current = false;
      setEngineSnapshot((prev) => ({
        ...prev,
        isRunning: false,
        condition: 'IDLE',
        statusLabel: 'KILL SWITCH AKTIF — MESIN TERKUNCI',
        activeDesk: 0,
      }));
      appendLog('[OCO.SYS]', 'EMERGENCY KILL SWITCH DIAKTIFKAN! Semua eksekusi dihentikan.', 'error');
      addToast('SL', 'KILL SWITCH DIAKTIFKAN', 'Mesin OCO dimatikan segera.');
      playBuzzError();
    } else {
      appendLog('[OCO.SYS]', 'Kill Switch dinonaktifkan. Mesin siap dijalankan kembali.', 'info');
      addToast('INFO', 'Kill Switch Dinonaktifkan', 'Sistem siap menyalakan Robot Engine.');
    }
  };

  // Meja 7: AI Auditor Handlers (Save Model, Test Connection, Force/Auto Evaluate, Reset Default)
  const closedTrades = trades.filter(
    (t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE'
  );
  const closedTradesCount = closedTrades.length;

  const persistAuditorState = useCallback(
    (nextState: AiAuditorState, forceReset = false) => {
      const enriched: AiAuditorState = {
        ...nextState,
        sessionOrderModes: nextState.sessionOrderModes ?? sessionOrderModesRef.current,
        sessionAdxOperators: nextState.sessionAdxOperators ?? sessionAdxOperatorsRef.current,
        sessionBiasMandates: nextState.sessionBiasMandates ?? sessionBiasMandatesRef.current,
        sessionBiasPredictions: nextState.sessionBiasPredictions ?? sessionBiasPredictionsRef.current,
        auditorLessons: nextState.auditorLessons ?? auditorLessonsRef.current.slice(0, 20),
      };
      const normalized = normalizeAiAuditorState(enriched);
      setAuditorState(normalized);
      auditorStateRef.current = normalized;
      localDb.saveAuditorState(normalized);
      void syncAuditorParamsToBackend(normalized, forceReset);
    },
    [syncAuditorParamsToBackend]
  );

  // Hapus semua Trading Log (Jurnal) & Buku Kas -> PnL = Rp 0 sambil MEMPERTAHANKAN 100% seluruh logika & pembelajaran Meja 1-7
  const handleResetLedgerKeepLearning = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      isResettingLedgerRef.current = true;
      setIsResettingLedger(true);
      try {
        const cutoffNow = Date.now();
        ledgerResetCutoffMsRef.current = cutoffNow;
        try {
          localStorage.setItem('xauusd_ledger_reset_cutoff_v1', String(cutoffNow));
        } catch {
          // ignore
        }

        // 1. Bersihkan seluruh Jurnal Trading & Buku Kas lokal (PnL langsung 0)
        setTrades([]);
        tradesRef.current = [];
        localDb.saveTrades([]);

        setCapitalEntries([]);
        capitalEntriesRef.current = [];
        localDb.saveCapitalEntries([]);

        // 2. Reset penghitung streak/audit lokal tanpa menyentuh parameter ADX/Meja 1-7/Playbook pelajaran!
        const nextLearning = {
          ...learningRef.current,
          consecutiveWins: 0,
          consecutiveLosses: 0,
        };
        learningRef.current = nextLearning;
        saveStoredAdaptiveLearning(nextLearning);

        const preservedAuditorState: AiAuditorState = {
          ...auditorStateRef.current,
          lastAuditedClosedCount: 0,
          sessionOrderModes: sessionOrderModesRef.current,
          sessionAdxOperators: sessionAdxOperatorsRef.current,
          sessionBiasMandates: sessionBiasMandatesRef.current,
          auditorLessons: auditorLessonsRef.current.slice(0, 20),
        };
        setAuditorState(preservedAuditorState);
        auditorStateRef.current = preservedAuditorState;
        localDb.saveAuditorState(preservedAuditorState);
        lastAutoAuditBucketRef.current = 0;

        setEngineSnapshot((prev) => ({
          ...prev,
          consecutiveWins: 0,
          consecutiveLosses: 0,
        }));

        // 3. Reset counter PnL sementara di backend sambil mempertahankan 100% aturan & pelajaran Meja 1-7
        await fetchWithTimeout(
          '/api/ledger/reset-pnl-keep-learning',
          { method: 'POST', headers: { 'Content-Type': 'application/json' } },
          10000
        ).catch(() => {});

        // 4. Pastikan state lokal tetap 0 setelah seluruh operasi selesai
        setTrades([]);
        tradesRef.current = [];
        localDb.saveTrades([]);
        setCapitalEntries([]);
        capitalEntriesRef.current = [];
        localDb.saveCapitalEntries([]);

        setLogs([
          {
            id: `reset-ledger-${cutoffNow}`,
            timestamp: new Date(cutoffNow).toLocaleTimeString('id-ID'),
            division: '[6. JURNAL & KAS]',
            message:
              'Semua Jurnal Trading & Buku Kas lokal dibersihkan (PnL = Rp 0). Seluruh logika, parameter ADX & pembelajaran Meja 1–7 TETAP DIPERTAHANKAN 100%.',
            type: 'success',
          },
        ]);

        if (!silent) {
          addToast(
            'INFO',
            'Jurnal & Buku Kas Direset (PnL = Rp 0)',
            'Semua data jurnal & buku kas dihapus ke 0, sementara seluruh logika & pembelajaran Meja 1–7 tetap utuh.',
            '[MEJA 6]'
          );
        }
      } finally {
        isResettingLedgerRef.current = false;
        setIsResettingLedger(false);
      }
    },
    [addToast]
  );

  // Eksekusi satu kali otomatis pembersihan Jurnal & Buku Kas v2 (PnL = 0) sambil mempertahankan logika & pembelajaran semua meja
  useEffect(() => {
    try {
      if (localStorage.getItem(LEDGER_AUTO_RESET_LOCAL_KEY) !== 'done') {
        localStorage.setItem(LEDGER_AUTO_RESET_LOCAL_KEY, 'done');
        void handleResetLedgerKeepLearning({ silent: true });
      }
    } catch {
      // ignore storage access errors
    }
  }, [handleResetLedgerKeepLearning]);

  const handleSaveAiConfig = useCallback(
    (model: AuditorModelId) => {
      const nextState: AiAuditorState = {
        ...auditorStateRef.current,
        aiModel: model,
      };
      persistAuditorState(nextState);
      appendLog('[MEJA 7]', `Konfigurasi AI disimpan. Model aktif: ${model}.`, 'info');
      addToast('INFO', 'Konfigurasi AI Disimpan', `Model terpilih: ${model}`, '[MEJA 7]');
    },
    [addToast, appendLog, persistAuditorState]
  );

  const handleUpdateSessionBiasFilterMode = useCallback(
    async (mode: SessionBiasFilterMode) => {
      const nextBundle: AiAuditorLearningBundle = {
        ...learningBundleRef.current,
        teamDeskParams: {
          ...learningBundleRef.current.teamDeskParams,
          meja1Oco: {
            ...learningBundleRef.current.teamDeskParams.meja1Oco,
            sessionBiasFilterMode: mode,
          },
        },
        updatedAt: new Date().toISOString(),
      };
      persistLearningBundle(nextBundle);
      try {
        const res = await fetchWithTimeout('/api/exness/session-bias-filter-mode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode }),
        }, 12000);
        if (res.ok) {
          appendLog(
            '[1. OCO SETUP]',
            `Mode Filter Bias Sesi AI (DST) diubah ke ${mode}. Memperbarui evaluasi struktur momentum sesi...`,
            'cyber'
          );
          addToast(
            'INFO',
            'AI Session Bias Filter Diperbarui',
            `Mode aktif: ${mode === 'AI_ADAPTIVE' ? 'AI Adaptif (Prioritas Struktur Sesi)' : mode === 'STRICT_STRUCTURE' ? 'Strict Struktur Sesi' : 'Manual Passthrough'}`,
            '[MEJA 1]'
          );
          await fetchMarketFeeds();
        }
      } catch (err: any) {
        appendLog(
          '[1. OCO SETUP]',
          `Gagal sinkron mode filter bias sesi AI: ${err?.message || 'network error'}`,
          'warning'
        );
      }
    },
    [addToast, appendLog, fetchMarketFeeds, persistLearningBundle]
  );

  const handleTestAiConnection = useCallback(
    async (model: AuditorModelId) => {
      setIsTestingAi(true);
      setAuditorTestResult(null);
      try {
        const executeAttempt = async (useGetFallback: boolean) => {
          const url = useGetFallback
            ? `/api/auditor/test?model=${encodeURIComponent(model)}&t=${Date.now()}`
            : `/api/auditor/test?t=${Date.now()}`;
          const res = await fetchWithTimeout(
            url,
            useGetFallback
              ? {
                  method: 'GET',
                  headers: { Accept: 'application/json' },
                  cache: 'no-store',
                  credentials: 'same-origin',
                }
              : {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                  },
                  cache: 'no-store',
                  credentials: 'same-origin',
                  body: JSON.stringify({ model }),
                },
            22000
          );
          const rawBody = await res.text().catch(() => '');
          let json: any = null;
          try {
            json = rawBody ? JSON.parse(rawBody) : null;
          } catch {
            json = null;
          }
          const looksLikeHtml = /^\s*</.test(rawBody);
          return { res, rawBody, json, looksLikeHtml };
        };

        let lastResult: Awaited<ReturnType<typeof executeAttempt>> | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          const useGetFallback = attempt === 2;
          try {
            const current = await executeAttempt(useGetFallback);
            lastResult = current;
            if (current.res.ok && current.json?.success) {
              setServerGeminiConfigured(true);
              const latencySuffix =
                typeof current.json.latencyMs === 'number'
                  ? ` (${(current.json.latencyMs / 1000).toFixed(1)}s)`
                  : '';
              const msg = `Koneksi Gemini API OK (${current.json.model})${latencySuffix}: ${current.json.reply}`;
              setAuditorTestResult({ ok: true, message: msg });
              appendLog('[MEJA 7]', msg, 'success');
              return;
            }
            const isRetryableProxyResponse =
              current.looksLikeHtml ||
              !current.rawBody.trim() ||
              current.res.status === 502 ||
              current.res.status === 503 ||
              current.res.status === 504;
            if (!isRetryableProxyResponse || attempt === 2) {
              break;
            }
          } catch (attemptErr: any) {
            if (attempt === 2) throw attemptErr;
          }
          // Warm up preview proxy / backend container before retrying
          await fetchWithTimeout(
            `/api/health?t=${Date.now()}`,
            {
              method: 'GET',
              headers: { Accept: 'application/json' },
              cache: 'no-store',
              credentials: 'same-origin',
            },
            6000
          ).catch(() => null);
          await new Promise((r) => window.setTimeout(r, 900 * (attempt + 1)));
        }

        if (lastResult) {
          const { res, rawBody, json, looksLikeHtml } = lastResult;
          const fallbackDetail = !rawBody.trim()
            ? `Server tidak mengembalikan respons JSON (HTTP ${res.status} - kemungkinan timeout proxy).`
            : looksLikeHtml
              ? `Server preview sedang memuat ulang atau mengembalikan HTML non-JSON (HTTP ${res.status}). Coba klik Test Koneksi AI sekali lagi.`
              : `Respons tidak valid (HTTP ${res.status}): ${rawBody.slice(0, 120)}`;
          const msg =
            json?.message ||
            (res.ok ? fallbackDetail : `Gagal terhubung ke Gemini API (HTTP ${res.status}).`);
          if (res.status === 400 && String(msg).includes('GEMINI_API_KEY')) {
            setServerGeminiConfigured(false);
          }
          setAuditorTestResult({ ok: false, message: msg });
          appendLog('[MEJA 7]', `Test koneksi AI gagal: ${msg}`, 'error');
        }
      } catch (err: any) {
        const msg =
          err?.name === 'AbortError'
            ? 'Permintaan uji koneksi Gemini API melebihi batas waktu. Silakan coba ulangi.'
            : err?.message || 'Network error saat menguji Gemini API.';
        setAuditorTestResult({ ok: false, message: msg });
        appendLog('[MEJA 7]', `Test koneksi AI gagal: ${msg}`, 'error');
      } finally {
        setIsTestingAi(false);
      }
    },
    [appendLog]
  );

  const runAiAudit = useCallback(
    async (
      isManual: boolean,
      conflictContext?: {
        session: string;
        currentMandate: string;
        live6TfBias: string;
        live6TfScore: number;
        consecutiveTicks: number;
        reason: string;
      },
      lossStreakContext?: {
        session: string;
        consecutiveLosses: number;
        lastMeetingSummary: string;
        reason: string;
        triggeredAt?: string;
      },
      slPatternContext?: {
        session: string;
        patternCode: string;
        affectedSide: 'BUY' | 'SELL' | 'ALL';
        summary: string;
        reason: string;
        triggeredAt?: string;
      }
    ) => {
      if (isAuditorWorkingRef.current) return;
      if (!serverGeminiConfigured) {
        const msg =
          'Konfigurasi Gemini API belum diisi. Silakan isi di menu Meja 7 / Settings > Secrets.';
        setAuditorError(msg);
        if (isManual) {
          addToast('WARN', 'Gemini API Belum Dikonfigurasi', msg, '[MEJA 7]');
        }
        return;
      }

      isAuditorWorkingRef.current = true;
      setIsAuditorWorking(true);
      setAuditorError('');

      const snapshotTrades = tradesRef.current
        .filter((t) => t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BE')
        .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
      const last5Trades = snapshotTrades.slice(0, 5);
      const contextTrades100 = snapshotTrades.slice(0, 100);
      const isSpecialAutoTrigger = Boolean(conflictContext || lossStreakContext || slPatternContext);
      const triggerMode = conflictContext
        ? 'AUTO_CONFLICT'
        : lossStreakContext
          ? 'AUTO_LOSS_STREAK'
          : slPatternContext
            ? 'AUTO_SL_PATTERN'
            : isManual
              ? 'MANUAL'
              : 'AUTO_5_TRADES';

      appendLog(
        '[MEJA 7]',
        conflictContext
          ? `Auto-Evaluasi Konflik Berulang (${conflictContext.session}: ${conflictContext.currentMandate} vs 6-TF ${conflictContext.live6TfBias} · ${conflictContext.consecutiveTicks} siklus) dimulai (${auditorStateRef.current.aiModel})...`
          : lossStreakContext
            ? `Auto-Evaluasi Belajar Kesalahan (${lossStreakContext.consecutiveLosses}x LOSS beruntun · Sesi ${lossStreakContext.session}) dimulai (${auditorStateRef.current.aiModel})...`
            : slPatternContext
              ? `Auto-Kalibrasi SL-/BE/SL+ (${slPatternContext.patternCode} · ${slPatternContext.affectedSide} · Sesi ${slPatternContext.session}) dimulai (${auditorStateRef.current.aiModel})...`
              : `${isManual ? 'Paksa Evaluasi Semua Tim (M1–M6)' : 'Auto-Audit 5 Trade Semua Tim'} dimulai (${auditorStateRef.current.aiModel} · ${contextTrades100.length} trade lokal + ${learningBundleRef.current.teamLessons.length} playbook tim)...`,
        'cyber'
      );

      try {
        const res = await fetchWithTimeout('/api/auditor/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: auditorStateRef.current.aiModel,
            accountId: exnessConfigRef.current.accountId.trim(),
            triggerMode,
            conflictContext: conflictContext ?? undefined,
            lossStreakContext: lossStreakContext ?? undefined,
            slPatternContext: slPatternContext ?? undefined,
            currentParams: auditorStateRef.current.currentParams,
            sessionOrderModes: sessionOrderModesRef.current,
            sessionAdxOperators: sessionAdxOperatorsRef.current,
            sessionBiasMandates: sessionBiasMandatesRef.current,
            sessionBiasPredictions: sessionBiasPredictionsRef.current,
            teamDeskParams: learningBundleRef.current.teamDeskParams,
            deskDirectives: learningBundleRef.current.deskDirectives,
            slRiskDirectives: learningBundleRef.current.slRiskDirectives,
            teamLessons: learningBundleRef.current.teamLessons.slice(0, 24),
            retroEvaluations: learningBundleRef.current.retroEvaluations.slice(0, 10),
            trades: contextTrades100,
            lessonHistory: auditorLessonsRef.current.slice(0, 8),
          }),
        }, 75000);
        const rawBody = await res.text().catch(() => '');
        let json: any = null;
        try {
          json = rawBody ? JSON.parse(rawBody) : null;
        } catch {
          json = null;
        }
        if (!res.ok || !json?.success) {
          const looksLikeHtml = /^\s*</.test(rawBody);
          const nonJsonDetail = !rawBody.trim()
            ? `Permintaan evaluasi Gemini AI terputus sebelum selesai (HTTP ${res.status} / kosong). Coba ulangi atau pilih Gemini 3.1 Flash Lite.`
            : looksLikeHtml
              ? `Proxy preview timeout / mengembalikan HTML non-JSON (HTTP ${res.status}). Coba pilih model Gemini 3.1 Flash Lite atau ulangi.`
              : `Respons non-JSON dari server (HTTP ${res.status}): ${rawBody.slice(0, 140)}`;
          const errMsg =
            json?.message ||
            (res.ok ? nonJsonDetail : `Gagal evaluasi Gemini AI (HTTP ${res.status}).`);
          if (res.status === 400 && String(errMsg).includes('GEMINI_API_KEY')) {
            setServerGeminiConfigured(false);
          }
          setAuditorError(errMsg);
          appendLog('[MEJA 7]', `Evaluasi AI gagal: ${errMsg}`, 'error');
          if (isManual) {
            addToast('ERROR', 'Evaluasi Meja 7 Gagal', errMsg, '[MEJA 7]');
          }
          return;
        }

        const prevParamsSnapshot = auditorStateRef.current.currentParams;
        const actionType = json.action === 'COOLDOWN' ? 'COOLDOWN' : 'UPDATE_RULES';
        const cooldownMin =
          actionType === 'COOLDOWN'
            ? Math.min(5, Math.max(1, Math.round(Number(json.cooldownMinutes) || 3)))
            : 0;
        const nextAuditorCooldownUntil =
          actionType === 'COOLDOWN'
            ? Math.min(
                Date.now() + 5 * 60_000,
                typeof json.cooldownUntil === 'number' && json.cooldownUntil > Date.now()
                  ? json.cooldownUntil
                  : Date.now() + cooldownMin * 60_000
              )
            : 0;

        auditorCooldownUntilRef.current = nextAuditorCooldownUntil;
        if (actionType === 'COOLDOWN') {
          cooldownUntilRef.current = nextAuditorCooldownUntil;
          saveStoredCooldownUntil(nextAuditorCooldownUntil);
          setEngineSnapshot((prev) => ({
            ...prev,
            condition: 'PAUSED_COOLDOWN',
            activeDesk: 7,
            statusLabel: `AI AUDITOR COOLDOWN ${cooldownMin}M (MAKS 5M) · OCO & FLIP PAUSE`,
            cooldownUntil: nextAuditorCooldownUntil,
          }));
        } else {
          cooldownUntilRef.current = 0;
          saveStoredCooldownUntil(0);
        }

        const directiveTag =
          actionType === 'COOLDOWN' ? `[COOLDOWN ${cooldownMin}M]` : '[AUDIT TIM M1–M6]';
        const rawReasoning = String(
          json.reasoning ||
            (actionType === 'COOLDOWN'
              ? `Cooling down ${cooldownMin} menit pasca audit semua tim (Meja 1–6).`
              : 'Parameter sesi & arahan lintas Meja 1–6 diperbarui.')
        ).trim();
        const reasoningText = rawReasoning.startsWith('[')
          ? rawReasoning
          : `${directiveTag} ${rawReasoning}`;

        const nextTeamDeskParams = sanitizeTeamDeskParameters(
          json.teamDeskParams,
          learningBundleRef.current.teamDeskParams
        );
        const nextDeskDirectives = sanitizeDeskDirectivesMap(
          json.deskDirectives,
          learningBundleRef.current.deskDirectives
        );
        const nextSlRiskDirectives = sanitizeSlRiskDirectivesMap(
          json.slRiskDirectives,
          learningBundleRef.current.slRiskDirectives
        );
        const nextTeamLessons: TeamLessonRecord[] = Array.isArray(json.teamLessons)
          ? json.teamLessons
          : learningBundleRef.current.teamLessons;
        const nextRetroEvaluations: DirectiveRetroEvaluation[] = Array.isArray(json.retroEvaluations)
          ? json.retroEvaluations
          : learningBundleRef.current.retroEvaluations;
        const latestRetroEval: DirectiveRetroEvaluation | undefined =
          json.retroEvaluation && typeof json.retroEvaluation === 'object'
            ? (json.retroEvaluation as DirectiveRetroEvaluation)
            : undefined;
        const affectedDesks: TeamDeskId[] = Array.isArray(json.affectedDesks)
          ? (json.affectedDesks as TeamDeskId[])
          : ['MEJA_1', 'MEJA_4'];

        if (json.teamTelemetry && typeof json.teamTelemetry === 'object') {
          setTeamTelemetry(json.teamTelemetry as TeamMistakeTelemetry);
        }
        if (json.crossDeskLearning && typeof json.crossDeskLearning === 'object') {
          setCrossDeskLearning(json.crossDeskLearning as CrossDeskLearningProfile);
        }

        const nowIso = new Date().toISOString();
        persistLearningBundle({
          teamDeskParams: nextTeamDeskParams,
          deskDirectives: nextDeskDirectives,
          slRiskDirectives: nextSlRiskDirectives,
          teamLessons: nextTeamLessons,
          retroEvaluations: nextRetroEvaluations,
          updatedAt: json.auditedAt || nowIso,
        });

        const ocoMessage = String(json.ocoMessage || nextDeskDirectives.meja1).trim().slice(0, 64);
        const flipMessage = String(json.flipMessage || nextDeskDirectives.meja4).trim().slice(0, 64);

        const mistakeAnalysis =
          typeof json.mistakeAnalysis === 'string' ? json.mistakeAnalysis.trim() : undefined;
        const learnedRule =
          typeof json.learnedRule === 'string' ? json.learnedRule.trim() : undefined;
        const prevAdjustmentVerdict =
          json.prevAdjustmentVerdict === 'IMPROVED' ||
          json.prevAdjustmentVerdict === 'REPEATED_MISTAKE' ||
          json.prevAdjustmentVerdict === 'NEUTRAL' ||
          json.prevAdjustmentVerdict === 'INITIAL'
            ? json.prevAdjustmentVerdict
            : undefined;
        const lessonEntry =
          json.lessonEntry && typeof json.lessonEntry === 'object'
            ? (json.lessonEntry as AuditorLesson)
            : undefined;

        const nextOrderModes = sanitizeAllSessionOrderModes(
          json.nextOrderModes ?? json.orderModes ?? sessionOrderModesRef.current,
          sessionOrderModesRef.current
        );
        setSessionOrderModes(nextOrderModes);
        sessionOrderModesRef.current = nextOrderModes;
        saveStoredSessionOrderModes(nextOrderModes);

        const nextAdxOperators = sanitizeAllSessionAdxOperators(
          json.nextAdxOperators ?? json.adxOperators ?? sessionAdxOperatorsRef.current,
          sessionAdxOperatorsRef.current
        );
        setSessionAdxOperators(nextAdxOperators);
        sessionAdxOperatorsRef.current = nextAdxOperators;
        saveStoredSessionAdxOperators(nextAdxOperators);

        const nextBiasMandates = enforceActiveSessionBiasMandates(
          sanitizeAllSessionBiasMandates(
            json.nextBiasMandates ?? json.biasMandates ?? sessionBiasMandatesRef.current,
            sessionBiasMandatesRef.current
          )
        );
        setSessionBiasMandates(nextBiasMandates);
        sessionBiasMandatesRef.current = nextBiasMandates;
        saveStoredSessionBiasMandates(nextBiasMandates);

        const nextBiasPredictions = sanitizeAllSessionBiasPredictions(
          json.nextBiasPredictions ??
            json.sessionBiasPredictions ??
            sessionBiasPredictionsRef.current,
          sessionBiasPredictionsRef.current
        );
        setSessionBiasPredictions(nextBiasPredictions);
        sessionBiasPredictionsRef.current = nextBiasPredictions;
        saveStoredSessionBiasPredictions(nextBiasPredictions);

        const directiveObj: AuditorDirective = {
          id: String(json.directiveId || `aud-dir-${Date.now()}`),
          action: actionType,
          cooldownMinutes: cooldownMin,
          cooldownUntil: nextAuditorCooldownUntil,
          ocoMessage,
          flipMessage,
          deskDirectives: nextDeskDirectives,
          slRiskDirectives: nextSlRiskDirectives,
          teamDeskParams: nextTeamDeskParams,
          affectedDesks,
          retroEvaluation: latestRetroEval,
          reasoning: reasoningText,
          orderModes: nextOrderModes,
          adxOperators: nextAdxOperators,
          biasMandates: nextBiasMandates,
          sessionBiasPredictions: nextBiasPredictions,
          issuedAt: json.auditedAt || nowIso,
          tradesEvaluated: last5Trades.length,
          mistakeAnalysis,
          learnedRule,
          prevAdjustmentVerdict,
          lessonEntry,
        };
        setAuditorDirective(directiveObj);
        auditorDirectiveRef.current = directiveObj;
        saveStoredAuditorDirective(directiveObj);

        if (Array.isArray(json.lessons) && json.lessons.length > 0) {
          const nextLessons = (json.lessons as AuditorLesson[]).slice(0, 20);
          setAuditorLessons(nextLessons);
          auditorLessonsRef.current = nextLessons;
          saveStoredAuditorLessons(nextLessons);
        } else if (lessonEntry) {
          const nextLessons = [lessonEntry, ...auditorLessonsRef.current].slice(0, 20);
          setAuditorLessons(nextLessons);
          auditorLessonsRef.current = nextLessons;
          saveStoredAuditorLessons(nextLessons);
        }

        const nextState: AiAuditorState = {
          aiModel: auditorStateRef.current.aiModel,
          previousParams: prevParamsSnapshot,
          currentParams: json.nextParams,
          sessionOrderModes: nextOrderModes,
          sessionAdxOperators: nextAdxOperators,
          sessionBiasMandates: nextBiasMandates,
          sessionBiasPredictions: nextBiasPredictions,
          auditorLessons: auditorLessonsRef.current.slice(0, 20),
          reasoning: reasoningText,
          lastAuditAt: json.auditedAt || nowIso,
          lastAuditedClosedCount: isSpecialAutoTrigger
            ? auditorStateRef.current.lastAuditedClosedCount
            : snapshotTrades.length,
          updatedAt: json.auditedAt || nowIso,
        };

        persistAuditorState(nextState);
        if (!isSpecialAutoTrigger) {
          lastAutoAuditBucketRef.current = Math.floor(snapshotTrades.length / 5);
        }

        const currSessAfterAudit = getWitaTradingSession();
        const newSessParams = nextState.currentParams[currSessAfterAudit];
        if (newSessParams) {
          setEngineSnapshot((prev) => ({
            ...prev,
            activeSession: currSessAfterAudit,
            activeSessionParams: newSessParams,
            activeOrderMode: nextOrderModes[currSessAfterAudit] ?? 'STOP',
            sessionOrderModes: nextOrderModes,
            activeAdxOperator: nextAdxOperators[currSessAfterAudit] ?? 'GTE',
            sessionAdxOperators: nextAdxOperators,
            activeBiasMandate: nextBiasMandates[currSessAfterAudit] ?? 'AUTO_6TF',
            sessionBiasMandates: nextBiasMandates,
            sessionBiasPredictions: nextBiasPredictions,
            currentAdxThreshold: newSessParams.adxH4,
            cooldownUntil: nextAuditorCooldownUntil,
            ...(actionType === 'UPDATE_RULES' && prev.condition === 'PAUSED_COOLDOWN'
              ? {
                  condition: prev.isRunning ? 'IDLE' : prev.condition,
                  statusLabel: prev.isRunning
                    ? 'RULES BARU AI AUDITOR AKTIF (MEJA 1–6)'
                    : prev.statusLabel,
                }
              : {}),
          }));
        }
        void fetchMarketFeeds();

        // Build multi-desk patrol stops across affected desks (Desks 1..6)
        const deskIdToStop = (deskId: TeamDeskId): AuditorDeliveryStop => {
          switch (deskId) {
            case 'MEJA_1':
              return {
                deskId: 1,
                speech: nextDeskDirectives.meja1.slice(0, 68),
                ack: actionType === 'COOLDOWN' ? `🫡 OCO pause ${cooldownMin}M!` : '🫡 Siap! OCO patuh rules!',
              };
            case 'MEJA_2':
              return {
                deskId: 2,
                speech: nextDeskDirectives.meja2.slice(0, 68),
                ack: '🫡 Siap! BUY update SL/Trail!',
              };
            case 'MEJA_3':
              return {
                deskId: 3,
                speech: nextDeskDirectives.meja3.slice(0, 68),
                ack: '🫡 Siap! SELL update SL/Trail!',
              };
            case 'MEJA_4':
              return {
                deskId: 4,
                speech: nextDeskDirectives.meja4.slice(0, 68),
                ack: actionType === 'COOLDOWN' ? `⏸️ FLIP pause ${cooldownMin}M!` : '⚡ Siap! FLIP patuh reversal!',
              };
            case 'MEJA_5':
              return {
                deskId: 5,
                speech: nextDeskDirectives.meja5.slice(0, 68),
                ack: '🛡️ Siap! Risk & Lot Live dikunci!',
              };
            case 'MEJA_6':
              return {
                deskId: 6,
                speech: nextDeskDirectives.meja6.slice(0, 68),
                ack: '🧹 Siap! Cleaner & Expiry aktif!',
              };
          }
        };

        const patrolStops: AuditorDeliveryStop[] = (
          affectedDesks.length > 0 ? affectedDesks : (['MEJA_1', 'MEJA_4'] as TeamDeskId[])
        )
          .slice(0, 6)
          .map(deskIdToStop);

        if (auditorDeliveryClearTimerRef.current !== null) {
          window.clearTimeout(auditorDeliveryClearTimerRef.current);
          auditorDeliveryClearTimerRef.current = null;
        }
        const deliveryEvent: AuditorDeliveryEvent = {
          id: Date.now(),
          action: actionType,
          cooldownMinutes: cooldownMin,
          ocoSpeech: ocoMessage,
          flipSpeech: flipMessage,
          ocoAck:
            actionType === 'COOLDOWN'
              ? `🫡 Siap Bos! OCO pause ${cooldownMin}M!`
              : '🫡 Siap Bos! OCO update rules!',
          flipAck:
            actionType === 'COOLDOWN'
              ? `⏸️ Siap Bos! Flip pause ${cooldownMin}M!`
              : '⚡ Siap Bos! Flip ikuti rules!',
          stops: patrolStops,
        };
        setAuditorDelivery(deliveryEvent);
        const patrolDurationMs = patrolStops.length * 3900 + 3200;
        auditorDeliveryClearTimerRef.current = window.setTimeout(() => {
          setAuditorDelivery(null);
          auditorDeliveryClearTimerRef.current = null;
        }, patrolDurationMs);

        const fallbackNote =
          json.model && json.model !== auditorStateRef.current.aiModel
            ? ` [Fallback cepat: ${json.model}]`
            : '';
        const deskTagList = patrolStops.map((s) => `M${s.deskId}`).join(', ');
        appendLog(
          '[MEJA 7]',
          `Audit Lintas Tim Selesai${fallbackNote} (${deskTagList}). Perintah: ${
            actionType === 'COOLDOWN'
              ? `COOLING DOWN ${cooldownMin} MENIT`
              : 'UPDATE PARAMETER & ARAHAN MEJA 1–6'
          }.${learnedRule ? ` Pelajaran: "${learnedRule}".` : ''} Alasan: ${reasoningText}`,
          actionType === 'COOLDOWN' ? 'warning' : 'success'
        );
        patrolStops.forEach((s) => {
          appendLog(`[MEJA 7 -> MEJA ${s.deskId}]`, `📢 "${s.speech}"`, 'cyber');
        });
        if (Array.isArray(json.pendingReconciliation)) {
          const syncedOpenItems = json.pendingReconciliation.filter(
            (r: any) => r?.recommendedAction === 'OPEN_POSITION_SL_SYNCED' && Number(r?.updatedCount) > 0
          );
          if (syncedOpenItems.length > 0) {
            const syncDetails = syncedOpenItems
              .flatMap((r: any) => (Array.isArray(r.reasons) ? r.reasons : []))
              .slice(0, 3)
              .join(' | ');
            appendLog(
              '[MEJA 2/3 SL SYNC]',
              `Arahan SL-/BE/SL+ langsung diterapkan ke posisi berjalan: ${syncDetails || 'SL broker diperbarui (One-Way Ratchet)'}`,
              'success'
            );
          }
        }
        addToast(
          actionType === 'COOLDOWN' ? 'WARN' : 'INFO',
          actionType === 'COOLDOWN'
            ? `Meja 7: Cooldown ${cooldownMin}M (${deskTagList})`
            : `Meja 7: Arahan Baru -> ${deskTagList}`,
          reasoningText,
          '[MEJA 7]'
        );

        if (isEngineRunningRef.current && !isTickBusyRef.current && runEngineTickRef.current) {
          void runEngineTickRef.current();
        }
      } catch (err: any) {
        const errMsg = err?.message || 'Network error saat memanggil Gemini API.';
        setAuditorError(errMsg);
        appendLog('[MEJA 7]', `Error evaluasi AI: ${errMsg}`, 'error');
      } finally {
        isAuditorWorkingRef.current = false;
        setIsAuditorWorking(false);
      }
    },
    [addToast, appendLog, fetchMarketFeeds, persistAuditorState, persistLearningBundle, serverGeminiConfigured]
  );

  useEffect(() => {
    runAiAuditRef.current = runAiAudit;
  }, [runAiAudit]);

  // Auto-trigger Meja 7 evaluation repeatedly every 5 closed trades in Jurnal
  useEffect(() => {
    if (!serverGeminiConfigured || isAuditorWorking) return;
    if (closedTradesCount < 5) return;
    if (closedTradesCount < auditorState.lastAuditedClosedCount + 5) return;
    const currentBucket = Math.floor(closedTradesCount / 5);
    if (lastAutoAuditBucketRef.current >= currentBucket) return;
    const now = Date.now();
    if (now - lastAutoAuditAttemptAtRef.current < 60_000) return;
    lastAutoAuditAttemptAtRef.current = now;
    void runAiAudit(false);
  }, [
    auditorState.lastAuditedClosedCount,
    closedTradesCount,
    isAuditorWorking,
    runAiAudit,
    serverGeminiConfigured,
  ]);

  const handleDeleteTeamLesson = useCallback(
    async (lessonId: string) => {
      const targetId = String(lessonId || '').trim();
      if (!targetId) return;
      const nextLessons = learningBundleRef.current.teamLessons.filter((l) => l.id !== targetId);
      const nextBundle: AiAuditorLearningBundle = {
        ...learningBundleRef.current,
        teamLessons: nextLessons,
        updatedAt: new Date().toISOString(),
      };
      persistLearningBundle(nextBundle);
      try {
        await fetchWithTimeout(`/api/auditor/lessons/${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
        }, 12000);
      } catch {
        // ignore transient errors; local + cloud already updated
      }
      appendLog('[MEJA 7]', `Pelajaran tim (${targetId}) dihapus dari Playbook jangka panjang.`, 'info');
    },
    [appendLog, persistLearningBundle]
  );

  const handleResetAuditorDefaults = useCallback(() => {
    auditorCooldownUntilRef.current = 0;
    cooldownUntilRef.current = 0;
    saveStoredCooldownUntil(0);
    setAuditorDirective(null);
    auditorDirectiveRef.current = null;
    saveStoredAuditorDirective(null);
    setAuditorLessons([]);
    auditorLessonsRef.current = [];
    saveStoredAuditorLessons([]);

    const resetBundle = getDefaultAiAuditorLearningBundle();
    persistLearningBundle(resetBundle);
    setTeamTelemetry(DEFAULT_TEAM_TELEMETRY);

    const resetModes: AllSessionOrderModes = { ...DEFAULT_ALL_SESSION_ORDER_MODES };
    setSessionOrderModes(resetModes);
    sessionOrderModesRef.current = resetModes;
    saveStoredSessionOrderModes(resetModes);

    const resetAdxOps: AllSessionAdxOperators = { ...DEFAULT_ALL_SESSION_ADX_OPERATORS };
    setSessionAdxOperators(resetAdxOps);
    sessionAdxOperatorsRef.current = resetAdxOps;
    saveStoredSessionAdxOperators(resetAdxOps);

    const resetBiasMandates: AllSessionBiasMandates = { ...DEFAULT_ALL_SESSION_BIAS_MANDATES };
    setSessionBiasMandates(resetBiasMandates);
    sessionBiasMandatesRef.current = resetBiasMandates;
    saveStoredSessionBiasMandates(resetBiasMandates);

    const resetBiasPredictions = getDefaultSessionBiasPredictions(getWitaTradingSession());
    setSessionBiasPredictions(resetBiasPredictions);
    sessionBiasPredictionsRef.current = resetBiasPredictions;
    saveStoredSessionBiasPredictions(resetBiasPredictions);

    const nextState: AiAuditorState = {
      ...auditorStateRef.current,
      previousParams: {
        Asia: { ...DEFAULT_ALL_SESSION_PARAMS.Asia },
        London: { ...DEFAULT_ALL_SESSION_PARAMS.London },
        NewYork: { ...DEFAULT_ALL_SESSION_PARAMS.NewYork },
      },
      currentParams: {
        Asia: { ...DEFAULT_ALL_SESSION_PARAMS.Asia },
        London: { ...DEFAULT_ALL_SESSION_PARAMS.London },
        NewYork: { ...DEFAULT_ALL_SESSION_PARAMS.NewYork },
      },
      sessionBiasPredictions: resetBiasPredictions,
      reasoning: '',
      lastAuditAt: '',
      lastAuditedClosedCount: closedTradesCount,
      updatedAt: new Date().toISOString(),
    };
    setAuditorError('');
    lastAutoAuditBucketRef.current = Math.floor(closedTradesCount / 5);
    persistAuditorState(nextState, true);
    setEngineSnapshot((prev) => ({
      ...prev,
      cooldownUntil: 0,
      activeOrderMode: resetModes[getWitaTradingSession()],
      sessionOrderModes: resetModes,
      activeAdxOperator: resetAdxOps[getWitaTradingSession()],
      sessionAdxOperators: resetAdxOps,
      activeBiasMandate: resetBiasMandates[getWitaTradingSession()],
      sessionBiasMandates: resetBiasMandates,
      sessionBiasPredictions: resetBiasPredictions,
      condition: prev.condition === 'PAUSED_COOLDOWN' ? 'IDLE' : prev.condition,
    }));
    appendLog(
      '[MEJA 7]',
      'Reset ke Default selesai. Seluruh parameter sesi 6-TF, parameter Meja 1–6, dan Playbook jangka panjang kembali ke standar pabrik.',
      'warning'
    );
    addToast(
      'INFO',
      'Meja 7 Reset Default',
      'Parameter 6-TF & semua 6 meja (M1–M6) kembali ke pengaturan pabrik.',
      '[MEJA 7]'
    );
  }, [addToast, appendLog, closedTradesCount, persistAuditorState, persistLearningBundle]);

  const isExnessConfigured = Boolean(exnessConfig.apiKey.trim() && exnessConfig.accountId.trim());
  const cooldownRemSec =
    engineSnapshot.cooldownUntil > hudNowMs
      ? Math.ceil((engineSnapshot.cooldownUntil - hudNowMs) / 1000)
      : 0;
  const cooldownLabel =
    cooldownRemSec > 0
      ? `${String(Math.floor(cooldownRemSec / 60)).padStart(2, '0')}:${String(
          cooldownRemSec % 60
        ).padStart(2, '0')}`
      : null;

  const isScenePaused =
    selectedDesk !== null ||
    selectedRingAgent !== null ||
    isSettingsOpen ||
    isKillSwitchModalOpen ||
    expandedWallLcd !== null;

  const activeRingSquad = engineSnapshot.ringSquad ?? feedData.ringSquad ?? null;
  const activeSessionTargets: DualSessionTargetSnapshot | null = useMemo(() => {
    const engTargets = engineSnapshot.sessionTargets ?? null;
    const feedTargets = feedData.sessionTargets ?? null;
    if (engTargets && feedTargets) {
      const engTs = Date.parse(engTargets.updatedAt || '') || 0;
      const feedTs = Date.parse(feedTargets.updatedAt || '') || 0;
      return feedTs > engTs ? feedTargets : engTargets;
    }
    return engTargets ?? feedTargets ?? null;
  }, [engineSnapshot.sessionTargets, feedData.sessionTargets]);

  // Auto-persist Status Target Sesi (sessionPnL & Lock) into LocalStorage on change
  useEffect(() => {
    if (!activeSessionTargets) return;
    const sig = [
      activeSessionTargets.activeSession,
      activeSessionTargets.sessionInstanceKey,
      activeSessionTargets.oco.realizedPnlIdr,
      activeSessionTargets.oco.floatingPnlIdr,
      activeSessionTargets.oco.sessionPnL,
      activeSessionTargets.oco.locked ? 1 : 0,
      activeSessionTargets.oco.lockReason ?? '',
      activeSessionTargets.oco.maxLossIdr,
      activeSessionTargets.oco.targetProfitIdr,
      activeSessionTargets.ict.realizedPnlIdr,
      activeSessionTargets.ict.floatingPnlIdr,
      activeSessionTargets.ict.sessionPnL,
      activeSessionTargets.ict.locked ? 1 : 0,
      activeSessionTargets.ict.lockReason ?? '',
      activeSessionTargets.ict.maxLossIdr,
      activeSessionTargets.ict.targetProfitIdr,
    ].join('|');
    if (sig === lastSavedSessionTargetsSigRef.current) return;
    lastSavedSessionTargetsSigRef.current = sig;
    localDb.saveSessionTargets(activeSessionTargets);
  }, [activeSessionTargets]);

  // Hydrate all live React state & backend state immediately after JSON Backup Restore
  const handleBackupRestored = useCallback(
    (restoredData: LocalDbBackupData, summary: LocalDbBackupSummary) => {
      ledgerResetCutoffMsRef.current = 0;

      setTrades(restoredData.trades);
      tradesRef.current = restoredData.trades;

      setCapitalEntries(restoredData.capitalEntries);
      capitalEntriesRef.current = restoredData.capitalEntries;

      setCompoundingPlan(restoredData.compoundingPlan);
      compoundingPlanRef.current = restoredData.compoundingPlan;

      setExnessConfig(restoredData.exnessConfig);
      exnessConfigRef.current = restoredData.exnessConfig;

      setSessionOrderModes(restoredData.sessionOrderModes);
      sessionOrderModesRef.current = restoredData.sessionOrderModes;

      setSessionAdxOperators(restoredData.sessionAdxOperators);
      sessionAdxOperatorsRef.current = restoredData.sessionAdxOperators;

      setSessionBiasMandates(restoredData.sessionBiasMandates);
      sessionBiasMandatesRef.current = restoredData.sessionBiasMandates;

      const restoredPredictions = sanitizeAllSessionBiasPredictions(
        restoredData.auditorState.sessionBiasPredictions,
        getDefaultSessionBiasPredictions(getWitaTradingSession())
      );
      setSessionBiasPredictions(restoredPredictions);
      sessionBiasPredictionsRef.current = restoredPredictions;
      saveStoredSessionBiasPredictions(restoredPredictions);

      setAuditorLessons(restoredData.auditorLessons);
      auditorLessonsRef.current = restoredData.auditorLessons;

      setAuditorDirective(restoredData.auditorDirective);
      auditorDirectiveRef.current = restoredData.auditorDirective;

      setLearningBundle(restoredData.learningBundle);
      learningBundleRef.current = restoredData.learningBundle;

      setAuditorState(restoredData.auditorState);
      auditorStateRef.current = restoredData.auditorState;
      lastAutoAuditBucketRef.current = Math.floor(
        (restoredData.auditorState.lastAuditedClosedCount || 0) / 5
      );

      setExnessBalanceRefreshKey((n) => n + 1);
      if (restoredData.exnessConfig.baseBalanceIdr > 0) {
        handleSyncBaseBalance(restoredData.exnessConfig.baseBalanceIdr);
      }

      void syncAuditorParamsToBackend(restoredData.auditorState, false);

      if (restoredData.sessionTargets) {
        void fetchWithTimeout(
          '/api/session-targets/restore',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionTargets: restoredData.sessionTargets,
              forceOverwrite: true,
            }),
          },
          10000
        )
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            if (json?.success && json.sessionTargets) {
              setFeedData((prev) => ({ ...prev, sessionTargets: json.sessionTargets }));
              setEngineSnapshot((prev) => ({ ...prev, sessionTargets: json.sessionTargets }));
            }
          })
          .catch(() => {});
      }

      appendLog(
        '[LOCAL DB]',
        `Restore Backup JSON selesai: ${summary.tradesCount} trade (${summary.closedTradesCount} closed), ${summary.capitalEntriesCount} kas, ${summary.teamLessonsCount} playbook AI (${summary.aiModel}), & status Target Sesi dipulihkan.`,
        'success'
      );
      addToast(
        'INFO',
        'Restore Backup JSON Berhasil',
        `${summary.tradesCount} trade, Exness API, parameter AI Meja 7 & Target Sesi aktif kembali.`,
        '[LOCAL STORAGE]'
      );
    },
    [addToast, appendLog, handleSyncBaseBalance, syncAuditorParamsToBackend]
  );

  const lastLocalSavedTimeLabel = useMemo(() => {
    if (!lastLocalSavedAt) return '';
    try {
      const dt = new Date(lastLocalSavedAt);
      if (Number.isNaN(dt.getTime())) return '';
      return dt.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
    } catch {
      return '';
    }
  }, [lastLocalSavedAt]);

  const handleUpdateSessionTargetConfig = useCallback(
    async (
      team: SessionTargetTeamKey,
      payload: { maxLossIdr: number; targetProfitIdr: number }
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/session-targets/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ team, ...payload }),
        });
        const json = await res.json();
        if (!res.ok || !json?.success) {
          return { ok: false, error: json?.message || 'Gagal memperbarui target sesi.' };
        }
        if (json.sessionTargets) {
          setFeedData((prev) => ({ ...prev, sessionTargets: json.sessionTargets }));
          setEngineSnapshot((prev) => ({ ...prev, sessionTargets: json.sessionTargets }));
        }
        if (json.log?.division && json.log?.message) {
          appendLog(json.log.division, json.log.message, json.log.type || 'cyber');
        }
        addToast(
          'INFO',
          `Target Sesi ${team === 'oco' ? 'Tim OCO' : 'Tim ICT'} Diperbarui`,
          `Limit -Rp ${payload.maxLossIdr.toLocaleString('id-ID')} | Target +Rp ${payload.targetProfitIdr.toLocaleString('id-ID')}`,
          '[SESSION TARGET]'
        );
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Koneksi ke server gagal.' };
      }
    },
    [appendLog, addToast]
  );

  const handleUnlockSessionTarget = useCallback(
    async (team: SessionTargetTeamKey): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/session-targets/unlock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ team }),
        });
        const json = await res.json();
        if (!res.ok || !json?.success) {
          return { ok: false, error: json?.message || 'Gagal membuka blokir sesi.' };
        }
        if (json.sessionTargets) {
          setFeedData((prev) => ({ ...prev, sessionTargets: json.sessionTargets }));
          setEngineSnapshot((prev) => ({ ...prev, sessionTargets: json.sessionTargets }));
        }
        if (json.log?.division && json.log?.message) {
          appendLog(json.log.division, json.log.message, json.log.type || 'warning');
        }
        addToast(
          'WARN',
          `Session Lock ${team === 'oco' ? 'Tim OCO' : 'Tim ICT'} Dibuka`,
          'Blokir manual dibuka dengan baseline PnL terbaru untuk sisa sesi ini.',
          '[MANUAL UNLOCK]'
        );
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Koneksi ke server gagal.' };
      }
    },
    [appendLog, addToast]
  );

  const { ocoLogs, ictLogs } = useMemo(() => {
    const oco: TerminalLog[] = [];
    const ict: TerminalLog[] = [];
    for (const log of logs) {
      if (isIctTeamLog(log)) {
        ict.push(log);
      } else {
        oco.push(log);
      }
    }
    return { ocoLogs: oco, ictLogs: ict };
  }, [logs]);

  const unreadOcoCount =
    activeCctvChannel === 'OCO' ? 0 : Math.max(0, ocoLogs.length - lastSeenCctvCounts.OCO);
  const unreadIctCount =
    activeCctvChannel === 'ICT' ? 0 : Math.max(0, ictLogs.length - lastSeenCctvCounts.ICT);

  const handleToggleCctvChannel = useCallback(
    (channel: CctvChannel) => {
      setActiveCctvChannel((prev) => {
        const next = prev === channel ? null : channel;
        if (next) {
          setLastSeenCctvCounts((seen) => ({
            ...seen,
            [next]: next === 'OCO' ? ocoLogs.length : ictLogs.length,
          }));
        }
        return next;
      });
    },
    [ocoLogs.length, ictLogs.length]
  );

  const handleSelectCctvChannel = useCallback(
    (channel: CctvChannel) => {
      setActiveCctvChannel(channel);
      setLastSeenCctvCounts((seen) => ({
        ...seen,
        [channel]: channel === 'OCO' ? ocoLogs.length : ictLogs.length,
      }));
    },
    [ocoLogs.length, ictLogs.length]
  );

  const handleClearCctvChannel = useCallback((channel: CctvChannel) => {
    setLogs((prev) =>
      prev.filter((log) => (channel === 'ICT' ? !isIctTeamLog(log) : isIctTeamLog(log)))
    );
    if (channel === 'OCO') {
      lastCctvAutoCleanupAtRef.current = Date.now();
    }
    setLastSeenCctvCounts((seen) => ({
      ...seen,
      [channel]: 0,
    }));
  }, []);

  const handleClearAllLogs = useCallback(() => {
    setLogs([]);
    lastCctvAutoCleanupAtRef.current = Date.now();
    setLastSeenCctvCounts({ OCO: 0, ICT: 0 });
  }, []);

  useEffect(() => {
    if (activeCctvChannel === 'OCO' && lastSeenCctvCounts.OCO !== ocoLogs.length) {
      setLastSeenCctvCounts((seen) => ({ ...seen, OCO: ocoLogs.length }));
    } else if (activeCctvChannel === 'ICT' && lastSeenCctvCounts.ICT !== ictLogs.length) {
      setLastSeenCctvCounts((seen) => ({ ...seen, ICT: ictLogs.length }));
    }
  }, [activeCctvChannel, ocoLogs.length, ictLogs.length, lastSeenCctvCounts.OCO, lastSeenCctvCounts.ICT]);

  const isPriceUp = feedData.xauusdChange >= 0;

  return (
    <div className="relative w-screen h-screen overflow-hidden m-0 p-0 bg-[#0b111c] text-[#f1f5f9]">
      {/* THIN TRANSLUCENT TOP STATUS BAR + DUAL SESSION TARGET PROGRESS BAR FLOATING OVER FULL-SCREEN 3D FLOOR */}
      <div className="absolute top-0 inset-x-0 z-40 flex flex-col pointer-events-none">
      <header className="pointer-events-auto bg-[#0b111c]/82 border-b border-slate-400/35 px-3 py-1.5 flex items-center justify-between gap-2.5">
        {/* Left Zone: Brand + Live XAUUSD Price + Compact Live Telemetry */}
        <div className="flex items-center gap-2.5 min-w-0 overflow-x-auto">
          <span className="font-bold text-xs sm:text-sm tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            XAUUSD FLOOR
          </span>

          <span className="h-3.5 w-px bg-slate-500/50 shrink-0" aria-hidden="true" />

          {/* Live Primary XAUUSD Spot Bid/Ask */}
          <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
            <span
              className="font-bold text-amber-300 text-xs sm:text-[13px] whitespace-nowrap"
              title={`Sumber Harga Live: ${feedData.priceSource || 'Spot BBO'}`}
            >
              ${feedData.bid.toFixed(2)} / ${feedData.ask.toFixed(2)}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 font-semibold text-[11px] whitespace-nowrap ${
                isPriceUp ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {isPriceUp ? (
                <TrendingUp className="w-3 h-3" />
              ) : (
                <TrendingDown className="w-3 h-3" />
              )}
              {isPriceUp ? '+' : ''}
              {feedData.xauusdChange.toFixed(2)}
            </span>
            <button
              type="button"
              onClick={() => void fetchMarketFeeds()}
              title="Refresh harga pasar live Spot XAUUSD"
              className="p-0.5 text-slate-300 hover:text-sky-300 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 ${isRefreshingFeeds ? 'animate-spin text-sky-300' : ''}`}
              />
            </button>
          </div>

          <span className="hidden md:inline h-3.5 w-px bg-slate-500/50 shrink-0" aria-hidden="true" />

          {/* Compact Status Readout: Session, 6-TF Bias, Cooldown, Ring Squad, Exness Balance */}
          <div className="hidden md:flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
            <span
              className={`font-bold whitespace-nowrap ${
                engineSnapshot.isWeekendWita ? 'text-rose-400' : 'text-slate-100'
              }`}
            >
              {engineSnapshot.isWeekendWita ? 'WEEKEND' : activeWitaSession.toUpperCase()}
            </span>

            <span className="text-slate-500" aria-hidden="true">·</span>

            <span
              className={`font-bold whitespace-nowrap ${
                engineSnapshot.entryAllowed ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {engineSnapshot.topDown
                ? `6-TF ${engineSnapshot.topDown.totalScore}/${engineSnapshot.topDown.minScoreRequired} ${engineSnapshot.topDown.consensusBias}`
                : `ADX ${engineSnapshot.adx14.toFixed(1)}`}
            </span>

            {cooldownLabel && (
              <>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className="font-bold text-rose-300 whitespace-nowrap">
                  CD {cooldownLabel}
                </span>
              </>
            )}

            <span className="hidden xl:inline text-slate-500" aria-hidden="true">·</span>

            <button
              type="button"
              onClick={() => setSelectedRingAgent(1)}
              title="Buka Modal ICT-DMS Ring Squad"
              className="hidden xl:inline-flex items-center gap-1 text-slate-200 hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap font-semibold"
            >
              <span
                className={
                  !activeRingSquad?.enabled
                    ? 'text-slate-400'
                    : activeRingSquad.bias === 'BUY'
                      ? 'text-emerald-300'
                      : activeRingSquad.bias === 'SELL'
                        ? 'text-rose-300'
                        : 'text-cyan-300'
                }
              >
                RING {activeRingSquad?.enabled ? activeRingSquad.bias : 'OFF'}
              </span>
            </button>

            <span className="hidden lg:inline text-slate-500" aria-hidden="true">·</span>

            <div className="hidden lg:flex items-center gap-1 whitespace-nowrap">
              <span className="text-slate-400">EXNESS</span>
              {exnessAccount.status === 'success' && exnessAccount.balance !== null ? (
                <>
                  <span className="font-bold text-emerald-300">
                    {formatRupiahPlain(exnessAccount.balance)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void fetchAccountBalance()}
                    title="Refresh saldo Exness"
                    className="p-0.5 text-slate-300 hover:text-emerald-300 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                  </button>
                </>
              ) : exnessAccount.status === 'loading' ? (
                <span className="text-slate-300">Sync...</span>
              ) : exnessAccount.status === 'error' ? (
                <button
                  type="button"
                  onClick={async () => {
                    const result = await fetchAccountBalance();
                    if (result && 'errorLabel' in result && result.errorMessage) {
                      addToast(
                        'ERROR',
                        `Saldo Exness Gagal: ${result.errorLabel}`,
                        result.errorMessage,
                        '[EXNESS API DIAGNOSTIC]'
                      );
                    }
                  }}
                  className="text-rose-400 hover:text-rose-300 font-semibold cursor-pointer underline underline-offset-2"
                >
                  API ERR
                </button>
              ) : (
                <span className="text-slate-300">Standby</span>
              )}
            </div>
          </div>
        </div>

        {/* Right Zone: Saved Locally Indicator + Quick Translucent Controls (START ENGINE + KILL + CCTV OCO + CCTV ICT + Drawer) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openSettingsModal('backup')}
            title="Data tersimpan aman di LocalStorage browser (Firefox). Klik untuk membuka panel Download & Restore Backup JSON."
            className="h-7 px-2 border border-emerald-500/45 bg-emerald-950/55 hover:bg-emerald-900/65 hover:border-emerald-400/75 text-emerald-200 rounded-[3px] font-mono text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <span aria-hidden="true">💾</span>
            <span className="hidden xl:inline">Saved Locally (Firefox)</span>
            <span className="xl:hidden hidden sm:inline">Saved Locally</span>
            {lastLocalSavedTimeLabel && (
              <span className="hidden md:inline text-[10px] text-emerald-300/90 tabular-nums border-l border-emerald-500/35 pl-1.5">
                {lastLocalSavedTimeLabel}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleRobotEngine}
            className={`h-7 px-2.5 border rounded-[3px] text-[11px] font-bold tracking-wide flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
              engineSnapshot.isWeekendWita
                ? 'bg-[#2a1d20]/85 text-rose-300 border-rose-500/70 hover:bg-[#382328]'
                : engineSnapshot.isRunning
                  ? 'bg-rose-600/90 hover:bg-rose-500 text-white border-rose-300/80'
                  : 'bg-emerald-500/90 hover:bg-emerald-400 text-slate-950 border-emerald-300'
            }`}
          >
            {engineSnapshot.isRunning ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                <span className="hidden sm:inline">STOP ENGINE</span>
                <span className="sm:hidden">STOP</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" />
                <span className="hidden sm:inline">
                  {engineSnapshot.isWeekendWita ? 'CLOSED (WITA)' : 'START ENGINE'}
                </span>
                <span className="sm:hidden">START</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleKillSwitch}
            className={`h-7 flex items-center gap-1 px-2 border rounded-[3px] text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              killSwitchActive
                ? 'bg-rose-600/95 text-white border-rose-300'
                : 'bg-rose-950/78 hover:bg-rose-600/90 text-rose-100 border-rose-500/70'
            }`}
          >
            {killSwitchActive ? (
              <ShieldAlert className="w-3.5 h-3.5" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span>{killSwitchActive ? 'KILL AKTIF' : 'KILL'}</span>
          </button>

          {/* Dual Animated CCTV Triggers beside KILL: CCTV Tim OCO & CCTV Tim ICT */}
          <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Kanal CCTV Tim">
            <button
              type="button"
              onClick={() => handleToggleCctvChannel('OCO')}
              title="CCTV Tim OCO — Log aktivitas Meja 1–7, OCO, FLIP & AI Indikator"
              className={`h-7 px-2 border rounded-[3px] font-mono text-[11px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                activeCctvChannel === 'OCO'
                  ? 'bg-sky-500/25 text-sky-200 border-sky-400'
                  : 'bg-[#111827]/78 hover:bg-[#1e293b]/90 text-sky-300 border-slate-500/50 hover:border-sky-400/70'
              }`}
            >
              <Cctv className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">CCTV OCO</span>
              <span className="sm:hidden">OCO</span>
              {unreadOcoCount > 0 && (
                <span className="text-[10px] font-bold text-amber-300 tabular-nums">
                  +{unreadOcoCount > 99 ? '99' : unreadOcoCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleToggleCctvChannel('ICT')}
              title="CCTV Tim ICT — Log aktivitas ICT-DMS Ring Squad, Auto-BE 50% TP & Isolasi Posisi"
              className={`h-7 px-2 border rounded-[3px] font-mono text-[11px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                activeCctvChannel === 'ICT'
                  ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400'
                  : 'bg-[#111827]/78 hover:bg-[#1e293b]/90 text-cyan-300 border-slate-500/50 hover:border-cyan-400/70'
              }`}
            >
              <Cctv className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">CCTV ICT</span>
              <span className="sm:hidden">ICT</span>
              {unreadIctCount > 0 && (
                <span className="text-[10px] font-bold text-emerald-300 tabular-nums">
                  +{unreadIctCount > 99 ? '99' : unreadIctCount}
                </span>
              )}
            </button>
          </div>

          <HamburgerButton
            isOpen={isNavDrawerOpen}
            onToggle={() => setIsNavDrawerOpen((v) => !v)}
          />
        </div>
      </header>

      <SessionTargetProgressBar
        sessionTargets={activeSessionTargets}
        activeSessionFallback={activeWitaSession}
        onUpdateConfig={handleUpdateSessionTargetConfig}
        onUnlockTeam={handleUnlockSessionTarget}
        onSyncExness={() => void fetchAccountBalance(false, true)}
        isSyncingExness={isSyncingBroker}
      />
      </div>

      {/* FULL-SCREEN 3D TRADING FLOOR (2D MONITOR WALL COMPLETELY REMOVED; ALL 5 MONITORS LIVE ON 3D LCD WALL) */}
      <main className="w-full h-full overflow-hidden">
        <PixelOfficeRoom
          engine={engineSnapshot}
          feed={feedData}
          trades={trades}
          selectedDesk={selectedDesk}
          onSelectDesk={(desk) => setSelectedDesk(desk)}
          alertPulseUntil={alertPulseUntil}
          journalPulseUntil={journalPulseUntil}
          officeMood={officeMood}
          meetingSession={engineSnapshot.meetingSession ?? feedData.meetingSession ?? null}
          isHudVisible={false}
          isAuditorWorking={isAuditorWorking}
          auditorReasoning={auditorState.reasoning}
          auditorDelivery={auditorDelivery}
          scoutRelayEvent={scoutRelayEvent}
          flipVetoEvent={flipVetoEvent}
          ringSquad={activeRingSquad}
          sessionTargets={activeSessionTargets}
          onSelectRingAgent={(agentId) => setSelectedRingAgent(agentId)}
          show3dLabels={show3dLabels}
          onToggle3dLabels={() => setShow3dLabels((v) => !v)}
          isScenePaused={isScenePaused}
          killSwitchActive={killSwitchActive}
          newsIntel={newsIntel ?? engineSnapshot.newsIntel ?? null}
          ocoLogCount={ocoLogs.length}
          ictLogCount={ictLogs.length}
          exnessBalanceIdr={exnessAccount.balance}
          onOpenWallLcd={(tab) => setExpandedWallLcd(tab)}
        />
      </main>

      {/* Transparent Front-of-Animation LOG TERMINAL ROBOT Overlay */}
      <div
        aria-label="Log Terminal Robot Transparan"
        className={`fixed bottom-16 left-3 z-30 pointer-events-none transition-[width] duration-150 ${
          isFrontLogCollapsed
            ? 'w-[min(92vw,380px)]'
            : isFrontLogExpanded
              ? 'w-[min(94vw,640px)]'
              : 'w-[min(92vw,470px)]'
        }`}
      >
        <div className="pointer-events-auto">
          <TerminalLogs
            logs={logs}
            isRunning={engineSnapshot.isRunning}
            currentStepMessage={engineSnapshot.isRunning ? engineSnapshot.statusLabel : undefined}
            onClearLogs={handleClearAllLogs}
            variant="transparentOverlay"
            maxHeightClass={
              isFrontLogExpanded
                ? 'max-h-[300px] sm:max-h-[380px]'
                : 'max-h-[175px] sm:max-h-[210px]'
            }
            isCollapsed={isFrontLogCollapsed}
            onToggleCollapse={() => setIsFrontLogCollapsed((v) => !v)}
            isExpandedSize={isFrontLogExpanded}
            onToggleExpandSize={() => setIsFrontLogExpanded((v) => !v)}
          />
        </div>
      </div>

      {/* RETRO COMPUTER WINDOW MODAL FOR DESKS 1–7 (mounted only when open) */}
      {selectedDesk !== null && (
        <ModalErrorBoundary
          key={`desk-modal-${selectedDesk}`}
          title={`Meja ${selectedDesk}`}
          onClose={() => setSelectedDesk(null)}
        >
          <EngineDeskModal
            selectedDesk={selectedDesk}
            onSelectDesk={(desk) => setSelectedDesk(desk)}
            onClose={() => setSelectedDesk(null)}
            engine={engineSnapshot}
            exnessAccount={exnessAccount}
            logs={logs}
            onClearLogs={handleClearAllLogs}
            trades={trades}
            onAddTrade={handleAddTrade}
            onUpdateTradeStatus={handleUpdateTradeStatus}
            onDeleteTrade={handleDeleteTrade}
            usdIdrRate={feedData.usdIdr}
            livePrice={feedData.xauusd}
            onOpenSettings={() => {
              setSelectedDesk(null);
              openSettingsModal('exness');
            }}
            auditorState={auditorState}
            activeWitaSession={activeWitaSession}
            closedTradesCount={closedTradesCount}
            serverGeminiConfigured={serverGeminiConfigured}
            isAuditorWorking={isAuditorWorking}
            auditorError={auditorError}
            isTestingAi={isTestingAi}
            auditorTestResult={auditorTestResult}
            onSaveAiConfig={handleSaveAiConfig}
            onTestAiConnection={handleTestAiConnection}
            onForceEvaluate={() => void runAiAudit(true)}
            onResetAuditorDefaults={handleResetAuditorDefaults}
            auditorDirective={auditorDirective}
            auditorLessons={auditorLessons}
            learningBundle={learningBundle}
            teamTelemetry={teamTelemetry}
            onDeleteTeamLesson={handleDeleteTeamLesson}
            sessionOrderModes={sessionOrderModes}
            sessionAdxOperators={sessionAdxOperators}
            sessionBiasMandates={sessionBiasMandates}
            sessionBiasPredictions={sessionBiasPredictions}
            compoundingPlan={compoundingPlan}
            onReanalyzeStructure={handleReanalyzeStructure}
            isReanalyzingStructure={isReanalyzingStructure}
            onForceReevalFlip={handleForceReevalFlip}
            isReevaluatingFlip={isReevaluatingFlip}
            onUpdateSessionBiasFilterMode={handleUpdateSessionBiasFilterMode}
            newsIntel={newsIntel}
            isRefreshingNewsIntel={isRefreshingNewsIntel}
            onRefreshNewsIntel={handleRefreshForexFactoryNews}
            crossDeskLearning={crossDeskLearning}
            lastLocalSavedAt={lastLocalSavedAt}
            onResetLedgerKeepLearning={() => void handleResetLedgerKeepLearning()}
            isResettingLedger={isResettingLedger}
            onResyncAtrRules={handleResyncAtrRules}
            isResyncingAtrRules={isResyncingAtrRules}
            onClearFlipVetoes={handleClearFlipVetoes}
          />
        </ModalErrorBoundary>
      )}

      {/* DEDICATED ICT-DMS RING SQUAD MODAL (6 AGENTS + AI VETO GATE + AUDIT) */}
      {selectedRingAgent !== null && (
        <ModalErrorBoundary
          key="ring-squad-modal"
          title="ICT-DMS Ring Squad"
          onClose={() => setSelectedRingAgent(null)}
        >
          <IctDmsRingSquadModal
            ringSquad={activeRingSquad}
            meja5AtrGuard={
              engineSnapshot.atrVolatilitySynergy?.meja5AtrGuard ??
              feedData.atrVolatilitySynergy?.meja5AtrGuard ??
              null
            }
            focusedAgentId={selectedRingAgent}
            onSelectAgent={(id) => setSelectedRingAgent(id)}
            onToggleEnabled={handleToggleRingSquad}
            onForceEvaluate={handleForceEvaluateRingSquad}
            isToggling={isTogglingRingSquad}
            isEvaluating={isEvaluatingRingSquad}
            onClose={() => setSelectedRingAgent(null)}
          />
        </ModalErrorBoundary>
      )}

      {/* TRANSLUCENT EXPANDED 3D WALL LCD MONITOR OVERLAY (5 SCREENS: COMMAND, DESKS, CHART, PNL, NEWS) */}
      <WallLcdExpandedOverlay
        activeLcd={expandedWallLcd}
        onSelectLcd={(lcd) => setExpandedWallLcd(lcd)}
        onClose={() => setExpandedWallLcd(null)}
        engine={engineSnapshot}
        feed={feedData}
        trades={trades}
        capitalEntries={capitalEntries}
        exnessAccount={exnessAccount}
        activeRingSquad={activeRingSquad}
        activeWitaSession={activeWitaSession}
        cooldownLabel={cooldownLabel}
        killSwitchActive={killSwitchActive}
        onToggleRobotEngine={handleToggleRobotEngine}
        onToggleKillSwitch={handleToggleKillSwitch}
        ocoLogCount={ocoLogs.length}
        ictLogCount={ictLogs.length}
        onOpenCctvChannel={(channel) => {
          setExpandedWallLcd(null);
          handleSelectCctvChannel(channel);
        }}
        onOpenRingSquad={() => {
          setExpandedWallLcd(null);
          setSelectedRingAgent(1);
        }}
        isSyncingBroker={isSyncingBroker}
        onSyncWithExness={handleManualBrokerSync}
        isReanalyzingStructure={isReanalyzingStructure}
        onReanalyzeStructure={handleReanalyzeStructure}
        selectedDesk={selectedDesk}
        isAuditorWorking={isAuditorWorking}
        onSelectDesk={(desk) => {
          setExpandedWallLcd(null);
          setSelectedDesk(desk);
        }}
        wallChartInterval={wallChartInterval}
        onChangeWallChartInterval={setWallChartInterval}
        monitorBTab={monitorBTab}
        onChangeMonitorBTab={setMonitorBTab}
        logs={logs}
        onClearLogs={handleClearAllLogs}
        onAddTrade={handleAddTrade}
        onUpdateTradeStatus={handleUpdateTradeStatus}
        onDeleteTrade={handleDeleteTrade}
        onAddCapitalEntry={handleAddCapitalEntry}
        onDeleteCapitalEntry={handleDeleteCapitalEntry}
        onResetLedgerKeepLearning={() => void handleResetLedgerKeepLearning()}
        isResettingLedger={isResettingLedger}
        onSyncBaseBalance={handleSyncBaseBalance}
        compoundingPlan={compoundingPlan}
        onSaveCompoundingPlan={handleSaveCompoundingPlan}
        meja5Params={learningBundle.teamDeskParams.meja5Risk}
        meja6ExpiryMinutes={learningBundle.teamDeskParams.meja6Cleaner.pendingExpiryMinutes}
        newsIntel={newsIntel ?? engineSnapshot.newsIntel ?? null}
        volatilityBars={feedData.recentVolatilityBars ?? engineSnapshot.recentVolatilityBars}
        isRadarBreakoutActive={radarBreakoutPulseActive}
        isRefreshingNews={isRefreshingNewsIntel}
        onRefreshNews={() => void handleRefreshForexFactoryNews()}
      />

      {/* Toast Notifications */}
      <TerminalToast
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      {/* Exness API, Backup JSON & Robot OCO Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        initialSection={settingsInitialSection}
        currentExnessConfig={exnessConfig}
        onSaveExnessConfig={(cfg) => {
          setExnessConfig(cfg);
          exnessConfigRef.current = cfg;
          touchLocalDbSavedAt();
          setExnessBalanceRefreshKey((n) => n + 1);
          handleSyncBaseBalance(cfg.baseBalanceIdr);
        }}
        liveSessionTargets={activeSessionTargets}
        onBackupRestored={handleBackupRestored}
      />

      {/* Kill Switch Modal */}
      <KillSwitchModal
        isOpen={isKillSwitchModalOpen}
        isActive={killSwitchActive}
        onConfirm={confirmToggleKillSwitch}
        onCancel={() => setIsKillSwitchModalOpen(false)}
      />

      {/* Lightweight Translucent Animated Dual CCTV Overlay (Tim OCO & Tim ICT) */}
      <FloatingCctvOverlay
        channel={activeCctvChannel}
        onChangeChannel={handleSelectCctvChannel}
        onClose={() => setActiveCctvChannel(null)}
        ocoLogs={ocoLogs}
        ictLogs={ictLogs}
        onClearChannel={handleClearCctvChannel}
        ringSquad={activeRingSquad}
        sessionTargets={activeSessionTargets}
        lastAutoCleanupAt={lastCctvAutoCleanupAt}
      />

      {/* Right Slide-In Animated Hamburger Navigation Drawer */}
      <TerminalNavDrawer
        isOpen={isNavDrawerOpen}
        onClose={() => setIsNavDrawerOpen(false)}
        activeWallLcd={expandedWallLcd}
        onOpenWallLcd={(lcd) => setExpandedWallLcd(lcd)}
        show3dLabels={show3dLabels}
        onToggle3dLabels={() => setShow3dLabels((v) => !v)}
        desksMeta={DESKS_META}
        selectedDesk={selectedDesk}
        onSelectDesk={(desk) => setSelectedDesk(desk)}
        engineSnapshot={engineSnapshot}
        isAuditorWorking={isAuditorWorking}
        activeRingSquad={activeRingSquad}
        selectedRingAgent={selectedRingAgent}
        onOpenRingSquad={() => setSelectedRingAgent(1)}
        lastLocalSavedAt={lastLocalSavedAt}
        onOpenBackupSettings={() => openSettingsModal('backup')}
        isExnessConfigured={isExnessConfigured}
        exnessAccountId={exnessConfig.accountId}
        onOpenSettings={() => openSettingsModal('exness')}
        isMuted={isMuted}
        onToggleMute={handleToggleMute}
        isSyncingBroker={isSyncingBroker}
        onSyncBroker={handleManualBrokerSync}
        isReanalyzingStructure={isReanalyzingStructure}
        onReanalyzeStructure={handleReanalyzeStructure}
      />
    </div>
  );
}
