import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  ChevronDown,
  Keyboard,
  Pause,
  Phone,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  FloorActivityTelemetry,
  WALL_STREET_PRESETS,
  WallStreetAmbienceLayers,
  WallStreetPresetId,
  loadWallStreetAmbiencePrefs,
  wallStreetAmbienceEngine,
} from '../utils/wallStreetAmbience';

interface WallStreetAmbiencePlayerProps {
  telemetry?: FloorActivityTelemetry;
}

export const WallStreetAmbiencePlayer: React.FC<WallStreetAmbiencePlayerProps> = ({
  telemetry,
}) => {
  const initialPrefs = loadWallStreetAmbiencePrefs();
  const initialState = wallStreetAmbienceEngine.getState();

  const [isPlaying, setIsPlaying] = useState<boolean>(initialState.isPlaying);
  const [presetId, setPresetId] = useState<WallStreetPresetId>(initialPrefs.presetId);
  const [volume, setVolume] = useState<number>(initialPrefs.volume);
  const [dynamicMode, setDynamicMode] = useState<boolean>(initialPrefs.dynamicMode);
  const [layers, setLayers] = useState<WallStreetAmbienceLayers>(initialPrefs.layers);
  const [intensityScore, setIntensityScore] = useState<number>(initialState.intensityScore);
  const [intensityLabel, setIntensityLabel] = useState(initialState.intensityLabel);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  // Sync live market session & bot telemetry into the procedural Wall Street ambience engine
  useEffect(() => {
    if (!telemetry) return;
    wallStreetAmbienceEngine.updateTelemetry(telemetry);
    const next = wallStreetAmbienceEngine.getState();
    setIntensityScore(next.intensityScore);
    setIntensityLabel(next.intensityLabel);
  }, [
    telemetry?.activeSession,
    telemetry?.isRunning,
    telemetry?.isWeekend,
    telemetry?.isMeetingActive,
    telemetry?.adx14,
    telemetry?.openPositionsCount,
    telemetry?.pendingOrdersCount,
    telemetry?.ringSquadEnabled,
  ]);

  const currentPresetIndex = Math.max(
    0,
    WALL_STREET_PRESETS.findIndex((p) => p.id === presetId)
  );
  const currentPreset = WALL_STREET_PRESETS[currentPresetIndex] || WALL_STREET_PRESETS[0];

  const syncIntensityFromEngine = () => {
    const st = wallStreetAmbienceEngine.getState();
    setIntensityScore(st.intensityScore);
    setIntensityLabel(st.intensityLabel);
  };

  const handleTogglePlay = async () => {
    if (isPlaying) {
      wallStreetAmbienceEngine.pause();
      setIsPlaying(false);
    } else {
      const ok = await wallStreetAmbienceEngine.play();
      setIsPlaying(ok);
      syncIntensityFromEngine();
    }
  };

  const handleSelectPreset = async (nextId: WallStreetPresetId) => {
    setPresetId(nextId);
    wallStreetAmbienceEngine.setPreset(nextId);
    if (!isPlaying) {
      const ok = await wallStreetAmbienceEngine.play();
      setIsPlaying(ok);
    }
    syncIntensityFromEngine();
  };

  const handleStepPreset = async (dir: -1 | 1) => {
    const nextIdx =
      (currentPresetIndex + dir + WALL_STREET_PRESETS.length) % WALL_STREET_PRESETS.length;
    await handleSelectPreset(WALL_STREET_PRESETS[nextIdx].id);
  };

  const handleVolumeChange = (nextVol: number) => {
    setVolume(nextVol);
    wallStreetAmbienceEngine.setVolume(nextVol);
  };

  const handleToggleDynamicMode = () => {
    const next = !dynamicMode;
    setDynamicMode(next);
    wallStreetAmbienceEngine.setDynamicMode(next);
    syncIntensityFromEngine();
  };

  const handleToggleLayer = (key: keyof WallStreetAmbienceLayers) => {
    const updated = wallStreetAmbienceEngine.toggleLayer(key);
    setLayers(updated);
  };

  const handleRingBell = () => {
    wallStreetAmbienceEngine.triggerExchangeBell(true);
  };

  const intensityBadgeTone =
    intensityLabel === 'PUNCAK'
      ? 'bg-amber-500/20 text-amber-300 border-amber-400/60'
      : intensityLabel === 'SIBUK'
        ? 'bg-sky-500/20 text-sky-300 border-sky-400/60'
        : intensityLabel === 'AKTIF'
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50'
          : 'bg-slate-800 text-slate-300 border-slate-600';

  const layerItems: Array<{
    key: keyof WallStreetAmbienceLayers;
    label: string;
    icon: React.ReactNode;
  }> = [
    { key: 'crowd', label: 'Keramaian', icon: <Users className="w-3 h-3" /> },
    { key: 'phones', label: 'Telepon', icon: <Phone className="w-3 h-3" /> },
    { key: 'keyboards', label: 'Ketikan', icon: <Keyboard className="w-3 h-3" /> },
    { key: 'bell', label: 'Bel Bursa', icon: <Bell className="w-3 h-3" /> },
  ];

  return (
    <div className="w-full bg-[#18202c] border border-[#2e3a4d] rounded-[3px] overflow-hidden">
      {/* Compact Primary Row: Play/Pause + Preset Name + Live Intensity + Expand */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <button
          type="button"
          onClick={handleTogglePlay}
          title={
            isPlaying
              ? `Jeda Audio Wall Street (${currentPreset.title})`
              : `Putar Audio Kesibukan Wall Street (${currentPreset.title})`
          }
          className={`flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group`}
        >
          <span
            className={`w-7 h-7 rounded-[3px] border flex items-center justify-center shrink-0 transition-colors ${
              isPlaying
                ? 'bg-sky-500/20 border-sky-400/80 text-sky-300'
                : 'bg-[#121822] border-[#394659] text-slate-300 group-hover:border-sky-400/60 group-hover:text-sky-200'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-100 truncate">
                {isPlaying ? currentPreset.title : 'Audio Wall Street'}
              </span>
              {isPlaying && (
                <span className="font-mono text-[9px] font-bold px-1 py-0.5 rounded-[2px] bg-sky-500/20 text-sky-300 border border-sky-400/50 shrink-0">
                  LIVE
                </span>
              )}
            </div>
            <div className="text-[10.5px] font-mono text-slate-400 truncate tabular-nums">
              {dynamicMode
                ? `Dinamis · ${intensityLabel} (${intensityScore}%)`
                : `${currentPreset.badge} · Stabil`}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-expanded={isExpanded}
          title="Atur Preset, Volume & Layer Suara Wall Street"
          className={`flex items-center gap-1 px-2 py-1 border rounded-[3px] text-[11px] font-mono font-semibold cursor-pointer transition-colors shrink-0 ${
            isExpanded
              ? 'bg-[#223149] border-sky-400/70 text-sky-200'
              : 'bg-[#121822] hover:bg-[#1f2a3b] border-[#394659] text-slate-300'
          }`}
        >
          <Radio className="w-3 h-3 text-sky-400" />
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-150 ${
              isExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {/* Expandable Inline Wall Street Ambience Mixer (Never clips inside drawer) */}
      {isExpanded && (
        <div className="border-t border-[#2d3848] bg-[#121822] px-2.5 py-2.5 space-y-2.5">
          {/* Dynamic Intensity Readout + Transport */}
          <div className="flex items-center justify-between gap-2 bg-[#18202c] border border-[#2d3848] rounded-[3px] px-2.5 py-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-100 truncate">
                  {currentPreset.title}
                </span>
                <span
                  className={`font-mono text-[9px] font-bold px-1.5 py-0.5 rounded-[2px] border shrink-0 tabular-nums ${intensityBadgeTone}`}
                >
                  {intensityLabel} {intensityScore}%
                </span>
              </div>
              <div className="text-[10.5px] text-slate-400 truncate mt-0.5">
                {currentPreset.subtitle}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleStepPreset(-1)}
                title="Preset Sebelumnya"
                className="p-1 bg-[#121822] hover:bg-[#232f42] border border-[#394659] rounded-[2px] text-slate-200 cursor-pointer"
              >
                <SkipBack className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => void handleStepPreset(1)}
                title="Preset Berikutnya"
                className="p-1 bg-[#121822] hover:bg-[#232f42] border border-[#394659] rounded-[2px] text-slate-200 cursor-pointer"
              >
                <SkipForward className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleRingBell}
                title="Bunyikan Bel Bursa Wall Street"
                className="p-1 bg-amber-950/70 hover:bg-amber-900/80 border border-amber-500/60 rounded-[2px] text-amber-300 cursor-pointer"
              >
                <Bell className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Master Volume Slider */}
          <div className="flex items-center gap-2 px-0.5">
            <button
              type="button"
              onClick={() => handleVolumeChange(volume > 0 ? 0 : 0.52)}
              title={volume > 0 ? 'Senyapkan Ambience' : 'Aktifkan Volume Ambience'}
              className="text-sky-300 hover:text-sky-200 cursor-pointer shrink-0"
            >
              {volume <= 0.01 ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volume * 100)}
              onChange={(e) => handleVolumeChange(Number(e.target.value) / 100)}
              aria-label="Volume Audio Kesibukan Wall Street"
              className="flex-1 h-1.5 accent-sky-400 bg-[#273244] cursor-pointer"
            />
            <span className="font-mono text-[10px] text-slate-300 w-8 text-right tabular-nums">
              {Math.round(volume * 100)}%
            </span>
          </div>

          {/* Dynamic Market & Bot Intensity Toggle */}
          <button
            type="button"
            onClick={handleToggleDynamicMode}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[3px] border text-left cursor-pointer transition-colors ${
              dynamicMode
                ? 'bg-[#152638] border-sky-500/60 text-sky-100'
                : 'bg-[#18202c] border-[#2d3848] text-slate-300 hover:border-slate-500'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Activity
                className={`w-3.5 h-3.5 shrink-0 ${dynamicMode ? 'text-sky-300' : 'text-slate-400'}`}
              />
              <span className="text-[11px] font-semibold truncate">
                Dinamis Ikut Sesi &amp; Bot
              </span>
            </div>
            <span
              className={`font-mono text-[9.5px] font-bold px-1.5 py-0.5 rounded-[2px] border shrink-0 ${
                dynamicMode
                  ? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {dynamicMode ? 'AUTO' : 'STABIL'}
            </span>
          </button>

          {/* Individual Layer Mix Toggles */}
          <div className="grid grid-cols-2 gap-1">
            {layerItems.map((item) => {
              const on = layers[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleToggleLayer(item.key)}
                  className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-[2px] border text-[11px] font-medium cursor-pointer transition-colors ${
                    on
                      ? 'bg-[#1a2838] border-sky-500/55 text-sky-100'
                      : 'bg-[#161c26] border-[#283242] text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-mono text-[9px] font-bold shrink-0">
                    {on ? 'ON' : 'OFF'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 4 Wall Street Ambience Presets */}
          <div className="space-y-1">
            {WALL_STREET_PRESETS.map((preset) => {
              const active = preset.id === presetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void handleSelectPreset(preset.id)}
                  className={`w-full text-left px-2.5 py-1.5 border rounded-[3px] transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-sky-500/14 border-sky-400/70 text-sky-100'
                      : 'bg-[#161e2a] border-[#283344] text-slate-300 hover:border-[#475569] hover:bg-[#1c2635]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-semibold truncate flex items-center gap-1.5">
                      <span>{preset.title}</span>
                      {active && isPlaying && (
                        <span className="font-mono text-[9px] font-bold text-sky-300">PLAY</span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">{preset.mood}</div>
                  </div>
                  <span className="font-mono text-[9px] text-slate-400 shrink-0">
                    {preset.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
