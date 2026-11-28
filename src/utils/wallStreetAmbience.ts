// Procedural multi-layered Wall Street trading floor ambience synthesizer (Web Audio API).
// 100% offline-safe, zero external audio URLs, dynamically modulated by live market session & bot activity.

export type WallStreetPresetId =
  | 'nyse_main_floor'
  | 'bloomberg_desk'
  | 'ny_open_rush'
  | 'after_hours_floor';

export interface WallStreetAmbienceLayers {
  crowd: boolean;
  phones: boolean;
  keyboards: boolean;
  bell: boolean;
}

export interface WallStreetPreset {
  id: WallStreetPresetId;
  title: string;
  subtitle: string;
  badge: string;
  mood: string;
  baseIntensity: number; // 0.3..1.0
  crowdLevel: number;
  chatterRate: number; // distant floor call bursts multiplier
  keyboardRate: number;
  phoneRate: number;
  tickerRate: number;
  bellIntervalSec: number; // avg seconds between distant exchange bells
}

export const WALL_STREET_PRESETS: WallStreetPreset[] = [
  {
    id: 'nyse_main_floor',
    title: 'NYSE Main Floor',
    subtitle: 'Keramaian pit, telepon meja, ketikan & bel bursa',
    badge: 'FULL MIX',
    mood: 'Balanced Floor Bustle',
    baseIntensity: 0.72,
    crowdLevel: 0.78,
    chatterRate: 0.75,
    keyboardRate: 0.78,
    phoneRate: 0.72,
    tickerRate: 0.65,
    bellIntervalSec: 68,
  },
  {
    id: 'bloomberg_desk',
    title: 'Institutional Desk',
    subtitle: 'Ketikan mekanikal cepat, gumaman analis & dering halus',
    badge: 'DESK FOCUS',
    mood: 'Modern Trading Desk',
    baseIntensity: 0.56,
    crowdLevel: 0.48,
    chatterRate: 0.42,
    keyboardRate: 1.0,
    phoneRate: 0.55,
    tickerRate: 0.85,
    bellIntervalSec: 110,
  },
  {
    id: 'ny_open_rush',
    title: 'New York Open Rush',
    subtitle: 'Puncak kesibukan Wall Street: pit padat, telepon & bel aktif',
    badge: 'PEAK RUSH',
    mood: 'High-Energy Open',
    baseIntensity: 0.94,
    crowdLevel: 1.0,
    chatterRate: 1.15,
    keyboardRate: 1.05,
    phoneRate: 1.05,
    tickerRate: 1.0,
    bellIntervalSec: 46,
  },
  {
    id: 'after_hours_floor',
    title: 'After-Hours Desk',
    subtitle: 'Room tone bursa hangat, ketikan santai & telepon jauh',
    badge: 'AFTER HOURS',
    mood: 'Calm Late Session',
    baseIntensity: 0.36,
    crowdLevel: 0.32,
    chatterRate: 0.22,
    keyboardRate: 0.42,
    phoneRate: 0.26,
    tickerRate: 0.35,
    bellIntervalSec: 155,
  },
];

export interface FloorActivityTelemetry {
  activeSession?: string;
  isRunning?: boolean;
  isWeekend?: boolean;
  isMeetingActive?: boolean;
  adx14?: number;
  openPositionsCount?: number;
  pendingOrdersCount?: number;
  ringSquadEnabled?: boolean;
}

export interface WallStreetAmbiencePrefs {
  presetId: WallStreetPresetId;
  volume: number; // 0..1
  dynamicMode: boolean;
  layers: WallStreetAmbienceLayers;
}

export type DynamicIntensityLabel = 'TENANG' | 'AKTIF' | 'SIBUK' | 'PUNCAK';

const STORAGE_KEY = 'xauusd_wallstreet_ambience_v1';

const DEFAULT_LAYERS: WallStreetAmbienceLayers = {
  crowd: true,
  phones: true,
  keyboards: true,
  bell: true,
};

export function loadWallStreetAmbiencePrefs(): WallStreetAmbiencePrefs {
  try {
    if (typeof window === 'undefined') {
      return {
        presetId: 'nyse_main_floor',
        volume: 0.52,
        dynamicMode: true,
        layers: { ...DEFAULT_LAYERS },
      };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        presetId: 'nyse_main_floor',
        volume: 0.52,
        dynamicMode: true,
        layers: { ...DEFAULT_LAYERS },
      };
    }
    const parsed = JSON.parse(raw);
    const validPreset = WALL_STREET_PRESETS.some((p) => p.id === parsed?.presetId)
      ? (parsed.presetId as WallStreetPresetId)
      : 'nyse_main_floor';
    const volume =
      typeof parsed?.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(1, parsed.volume))
        : 0.52;
    const dynamicMode = typeof parsed?.dynamicMode === 'boolean' ? parsed.dynamicMode : true;
    const layers: WallStreetAmbienceLayers = {
      crowd: typeof parsed?.layers?.crowd === 'boolean' ? parsed.layers.crowd : true,
      phones: typeof parsed?.layers?.phones === 'boolean' ? parsed.layers.phones : true,
      keyboards: typeof parsed?.layers?.keyboards === 'boolean' ? parsed.layers.keyboards : true,
      bell: typeof parsed?.layers?.bell === 'boolean' ? parsed.layers.bell : true,
    };
    return { presetId: validPreset, volume, dynamicMode, layers };
  } catch {
    return {
      presetId: 'nyse_main_floor',
      volume: 0.52,
      dynamicMode: true,
      layers: { ...DEFAULT_LAYERS },
    };
  }
}

export function saveWallStreetAmbiencePrefs(prefs: WallStreetAmbiencePrefs): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getIntensityLabel(score: number): DynamicIntensityLabel {
  if (score >= 82) return 'PUNCAK';
  if (score >= 62) return 'SIBUK';
  if (score >= 42) return 'AKTIF';
  return 'TENANG';
}

class WallStreetAmbienceEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private wetBus: GainNode | null = null;

  // Continuous bed nodes (started once when audio graph is created, modulated via GainNode)
  private crowdBedGain: GainNode | null = null;
  private roomBedGain: GainNode | null = null;

  // Pre-rendered noise buffers for crisp transients (zero per-event buffer allocation)
  private shortClickNoiseBuf: AudioBuffer | null = null;
  private softBurstNoiseBuf: AudioBuffer | null = null;

  private isPlaying = false;
  private presetId: WallStreetPresetId = 'nyse_main_floor';
  private volume = 0.52;
  private dynamicMode = true;
  private layers: WallStreetAmbienceLayers = { ...DEFAULT_LAYERS };

  private telemetry: FloorActivityTelemetry = {};
  private liveIntensity = 0.68; // 0.25 .. 1.00

  private schedulerTimer: number | null = null;
  private nextKeyboardAt = 0;
  private nextPhoneAt = 0;
  private nextChatterAt = 0;
  private nextTickerAt = 0;
  private nextBellAt = 0;

  constructor() {
    const prefs = loadWallStreetAmbiencePrefs();
    this.presetId = prefs.presetId;
    this.volume = prefs.volume;
    this.dynamicMode = prefs.dynamicMode;
    this.layers = prefs.layers;
    this.liveIntensity = this.computeEffectiveIntensity();
  }

  private getPreset(): WallStreetPreset {
    return WALL_STREET_PRESETS.find((p) => p.id === this.presetId) || WALL_STREET_PRESETS[0];
  }

  private computeMarketActivityFactor(): number {
    const t = this.telemetry;
    if (t.isWeekend) return 0.3;

    const sess = String(t.activeSession || '').toLowerCase();
    let base = 0.62;
    if (sess.includes('new york') || sess.includes('ny') || sess.includes('us')) {
      base = 0.88;
    } else if (sess.includes('london') || sess.includes('eropa')) {
      base = 0.72;
    } else if (sess.includes('asia') || sess.includes('tokyo') || sess.includes('sydney')) {
      base = 0.45;
    }

    if (t.isRunning) base += 0.12;
    const activeOrders = Math.min(3, (t.openPositionsCount || 0) + (t.pendingOrdersCount || 0));
    base += activeOrders * 0.06;

    const adx = t.adx14 ?? 20;
    if (adx >= 32) base += 0.1;
    else if (adx >= 25) base += 0.06;

    if (t.ringSquadEnabled) base += 0.04;
    if (t.isMeetingActive) base *= 0.64;

    return Math.max(0.25, Math.min(1.0, base));
  }

  private computeEffectiveIntensity(): number {
    const preset = this.getPreset();
    if (!this.dynamicMode) {
      return preset.baseIntensity;
    }
    const marketFactor = this.computeMarketActivityFactor();
    // Blend 55% chosen preset character + 45% live market & bot activity
    return Math.max(0.24, Math.min(1.0, preset.baseIntensity * 0.55 + marketFactor * 0.45));
  }

  private ensureAudioGraph(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master acoustic shaping: warm marble trading hall body, smooth high-end roll-off (anti-fatigue)
    const lowWarmth = ctx.createBiquadFilter();
    lowWarmth.type = 'lowshelf';
    lowWarmth.frequency.value = 140;
    lowWarmth.gain.value = 2.0;

    const highTame = ctx.createBiquadFilter();
    highTame.type = 'lowpass';
    highTame.frequency.value = 6000;
    highTame.Q.value = 0.55;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -15;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.22;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.78;

    const reverb = ctx.createConvolver();
    reverb.buffer = this.createTradingHallImpulse(ctx, 1.55, 2.9);

    const wetBus = ctx.createGain();
    wetBus.gain.value = 0.36;

    dryBus.connect(lowWarmth);
    reverb.connect(wetBus);
    wetBus.connect(lowWarmth);
    lowWarmth.connect(highTame);
    highTame.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.masterGain = masterGain;
    this.dryBus = dryBus;
    this.reverbNode = reverb;
    this.wetBus = wetBus;

    this.shortClickNoiseBuf = this.createClickNoiseBuffer(ctx, 0.03);
    this.softBurstNoiseBuf = this.createSoftNoiseBuffer(ctx, 0.55);

    this.buildContinuousFloorBeds(ctx);
    return ctx;
  }

  private createTradingHallImpulse(
    ctx: AudioContext,
    durationSec: number,
    decay: number
  ): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        // High-ceiling marble/glass floor early reflections + warm tail
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * env * 0.55;
      }
    }
    return impulse;
  }

  private createClickNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const env = Math.exp(-i / (ctx.sampleRate * 0.0042));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    return buf;
  }

  private createSoftNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.018) * 1.9));
    }
    return buf;
  }

  private createSeamlessPinkLoop(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * durationSec);
    const buf = ctx.createBuffer(2, length, sr);
    const crossfadeSamples = Math.floor(sr * 0.25);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        data[i] = (b0 + b1 + b2 + b3 + w * 0.08) * 0.14;
      }
      // Seamless tail-to-head crossfade so loop boundary is completely inaudible
      for (let i = 0; i < crossfadeSamples; i++) {
        const alpha = i / crossfadeSamples;
        const tailIdx = length - crossfadeSamples + i;
        data[i] = data[i] * alpha + data[tailIdx] * (1 - alpha);
      }
    }
    return buf;
  }

  private buildContinuousFloorBeds(ctx: AudioContext): void {
    if (!this.dryBus || !this.reverbNode) return;

    const pinkLoop = this.createSeamlessPinkLoop(ctx, 8.5);

    // 1. Trading Hall Room Tone (Warm cavernous floor HVAC + distant murmur depth)
    const roomSrc = ctx.createBufferSource();
    roomSrc.buffer = pinkLoop;
    roomSrc.loop = true;

    const roomLp = ctx.createBiquadFilter();
    roomLp.type = 'lowpass';
    roomLp.frequency.value = 230;
    roomLp.Q.value = 0.6;

    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.22;

    roomSrc.connect(roomLp);
    roomLp.connect(roomGain);
    roomGain.connect(this.dryBus);
    roomGain.connect(this.reverbNode);
    roomSrc.start();
    this.roomBedGain = roomGain;

    // 2. Multi-Formant Stereo Crowd Murmur Bed (3 independent breathing human voice-band layers)
    const crowdMaster = ctx.createGain();
    crowdMaster.gain.value = 0.24;
    crowdMaster.connect(this.dryBus);
    crowdMaster.connect(this.reverbNode);
    this.crowdBedGain = crowdMaster;

    const crowdBands = [
      { freq: 340, q: 1.6, pan: -0.45, lfoHz: 0.16, depth: 0.06, base: 0.16, offset: 0.0 },
      { freq: 720, q: 1.9, pan: 0.38, lfoHz: 0.23, depth: 0.055, base: 0.13, offset: 2.3 },
      { freq: 1380, q: 2.1, pan: -0.15, lfoHz: 0.31, depth: 0.04, base: 0.085, offset: 5.1 },
    ];

    for (const band of crowdBands) {
      const src = ctx.createBufferSource();
      src.buffer = pinkLoop;
      src.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = band.freq;
      bp.Q.value = band.q;

      // Subtle formant drift LFO so crowd texture breathes organically
      const freqLfo = ctx.createOscillator();
      freqLfo.type = 'sine';
      freqLfo.frequency.value = band.lfoHz * 0.72;
      const freqLfoGain = ctx.createGain();
      freqLfoGain.gain.value = band.freq * 0.14;
      freqLfo.connect(freqLfoGain);
      freqLfoGain.connect(bp.frequency);

      const bandGain = ctx.createGain();
      bandGain.gain.value = band.base;

      const ampLfo = ctx.createOscillator();
      ampLfo.type = 'sine';
      ampLfo.frequency.value = band.lfoHz;
      const ampLfoGain = ctx.createGain();
      ampLfoGain.gain.value = band.depth;
      ampLfo.connect(ampLfoGain);
      ampLfoGain.connect(bandGain.gain);

      const panner = ctx.createStereoPanner();
      panner.pan.value = band.pan;

      src.connect(bp);
      bp.connect(bandGain);
      bandGain.connect(panner);
      panner.connect(crowdMaster);

      src.start(0, band.offset);
      freqLfo.start();
      ampLfo.start();
    }
  }

  private applyBedLevels(): void {
    if (!this.ctx || !this.crowdBedGain || !this.roomBedGain) return;
    const now = this.ctx.currentTime;
    const preset = this.getPreset();
    const intensity = this.liveIntensity;

    const targetRoom = 0.15 + intensity * 0.14;
    const targetCrowd = this.layers.crowd
      ? (0.14 + intensity * 0.38) * preset.crowdLevel
      : 0.0001;

    this.roomBedGain.gain.setTargetAtTime(targetRoom, now, 0.35);
    this.crowdBedGain.gain.setTargetAtTime(Math.max(0.0001, targetCrowd), now, 0.35);
  }

  // Event 1: Distant vocal cadence burst across the trading pit ("Buy! / Bid! / Sold!" formant contour)
  private triggerFloorChatterBurst(t0: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryBus || !this.reverbNode || !this.softBurstNoiseBuf || !this.layers.crowd) {
      return;
    }

    const syllables = 2 + Math.floor(Math.random() * 3); // 2..4 short syllabic pulses
    const pan = (Math.random() * 2 - 1) * 0.78;
    const pitchBase = 135 + Math.random() * 115; // male/female trading voice range
    const formant1 = 460 + Math.random() * 340;
    const formant2 = 1250 + Math.random() * 650;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, t0);
    // Distant floor call sits mostly in hall reverb so it sounds naturally across the trading pit
    const drySend = ctx.createGain();
    drySend.gain.value = 0.22;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.85;
    panner.connect(drySend);
    drySend.connect(this.dryBus);
    panner.connect(wetSend);
    wetSend.connect(this.reverbNode);

    let cursor = t0;
    for (let s = 0; s < syllables; s++) {
      const sylDur = 0.085 + Math.random() * 0.095;
      const gap = 0.045 + Math.random() * 0.07;

      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.softBurstNoiseBuf;

      // Soft glottal pulse mixed with filtered breath noise
      const voiceOsc = ctx.createOscillator();
      voiceOsc.type = 'sawtooth';
      const fStart = pitchBase * (0.94 + Math.random() * 0.14);
      voiceOsc.frequency.setValueAtTime(fStart, cursor);
      voiceOsc.frequency.exponentialRampToValueAtTime(
        fStart * (0.86 + Math.random() * 0.22),
        cursor + sylDur
      );

      const oscMix = ctx.createGain();
      oscMix.gain.value = 0.16;

      const bp1 = ctx.createBiquadFilter();
      bp1.type = 'bandpass';
      bp1.frequency.setValueAtTime(formant1 * (0.9 + Math.random() * 0.22), cursor);
      bp1.Q.value = 3.6;

      const bp2 = ctx.createBiquadFilter();
      bp2.type = 'bandpass';
      bp2.frequency.setValueAtTime(formant2 * (0.9 + Math.random() * 0.22), cursor);
      bp2.Q.value = 4.2;

      const env = ctx.createGain();
      const peak = (0.042 + Math.random() * 0.036) * (0.55 + this.liveIntensity * 0.65);
      env.gain.setValueAtTime(0.0001, cursor);
      env.gain.linearRampToValueAtTime(peak, cursor + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0001, cursor + sylDur);

      voiceOsc.connect(oscMix);
      oscMix.connect(bp1);
      noiseSrc.connect(bp1);
      noiseSrc.connect(bp2);
      bp1.connect(env);
      bp2.connect(env);
      env.connect(panner);

      voiceOsc.start(cursor);
      noiseSrc.start(cursor, Math.random() * 0.15);
      voiceOsc.stop(cursor + sylDur + 0.03);
      noiseSrc.stop(cursor + sylDur + 0.03);

      cursor += sylDur + gap;
    }
  }

  // Event 2: Mechanical Keyboard Typing Burst & Order Terminal Keystrokes
  private triggerKeyboardBurst(t0: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryBus || !this.reverbNode || !this.shortClickNoiseBuf || !this.layers.keyboards) {
      return;
    }

    const keyCount = 5 + Math.floor(Math.random() * 9);
    const deskPan = (Math.random() * 2 - 1) * 0.72;
    const baseBrightness = 2100 + Math.random() * 1400;
    const distanceScale = 0.55 + Math.random() * 0.55;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(deskPan, t0);
    panner.connect(this.dryBus);

    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.22;
    panner.connect(wetSend);
    wetSend.connect(this.reverbNode);

    let cursor = t0;
    for (let k = 0; k < keyCount; k++) {
      const isEnter = k === keyCount - 1 && Math.random() > 0.35;
      const src = ctx.createBufferSource();
      src.buffer = this.shortClickNoiseBuf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(
        isEnter ? baseBrightness * 0.65 : baseBrightness * (0.85 + Math.random() * 0.32),
        cursor
      );
      bp.Q.value = isEnter ? 1.8 : 2.6;

      const gain = ctx.createGain();
      const level = (isEnter ? 0.13 : 0.085) * distanceScale * (0.7 + Math.random() * 0.45);
      gain.gain.setValueAtTime(level, cursor);
      gain.gain.exponentialRampToValueAtTime(0.0001, cursor + 0.024);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(panner);

      src.start(cursor);
      src.stop(cursor + 0.028);

      // Subtle tactile keycap body thock on heavier strokes
      if (isEnter || k % 3 === 0) {
        const thock = ctx.createOscillator();
        thock.type = 'triangle';
        thock.frequency.setValueAtTime(isEnter ? 185 : 270 + Math.random() * 90, cursor);
        thock.frequency.exponentialRampToValueAtTime(95, cursor + 0.018);
        const thockGain = ctx.createGain();
        thockGain.gain.setValueAtTime(level * 0.22, cursor);
        thockGain.gain.exponentialRampToValueAtTime(0.0001, cursor + 0.02);
        thock.connect(thockGain);
        thockGain.connect(panner);
        thock.start(cursor);
        thock.stop(cursor + 0.022);
      }

      const stepMs = 46 + Math.random() * 72 + (Math.random() > 0.82 ? 85 : 0);
      cursor += stepMs / 1000;
    }
  }

  // Event 3: Wall Street Desk Turret Telephone Ring (Distant Corporate Twin-Tone / Trill)
  private triggerDeskPhoneRing(t0: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryBus || !this.reverbNode || !this.layers.phones) return;

    const pan = (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.48);
    const ringStyle = Math.random(); // classic turret warble vs modern institutional double-chirp
    const rings = Math.random() > 0.45 ? 2 : 1; // picked up quickly by a busy trader!

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, t0);

    // Distance filter so phones sound genuinely positioned on neighboring Wall Street desks
    const phoneLp = ctx.createBiquadFilter();
    phoneLp.type = 'bandpass';
    phoneLp.frequency.value = 1450;
    phoneLp.Q.value = 0.9;

    const drySend = ctx.createGain();
    drySend.gain.value = 0.45;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.72;

    phoneLp.connect(panner);
    panner.connect(drySend);
    drySend.connect(this.dryBus);
    panner.connect(wetSend);
    wetSend.connect(this.reverbNode);

    const level = 0.055 + Math.random() * 0.032;

    for (let r = 0; r < rings; r++) {
      const start = t0 + r * 0.92;
      if (ringStyle < 0.58) {
        // Classic corporate dealer-board warble trill (880Hz + 1140Hz modulated at 19Hz)
        const dur = 0.42;
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        oscA.type = 'sine';
        oscB.type = 'triangle';
        oscA.frequency.setValueAtTime(860, start);
        oscB.frequency.setValueAtTime(1120, start);

        const mod = ctx.createOscillator();
        mod.type = 'square';
        mod.frequency.setValueAtTime(18, start);
        const modDepth = ctx.createGain();
        modDepth.gain.value = 75;
        mod.connect(modDepth);
        modDepth.connect(oscA.frequency);
        modDepth.connect(oscB.frequency);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(level, start + 0.015);
        env.gain.setValueAtTime(level, start + dur - 0.03);
        env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        oscA.connect(env);
        oscB.connect(env);
        env.connect(phoneLp);

        oscA.start(start);
        oscB.start(start);
        mod.start(start);
        oscA.stop(start + dur + 0.02);
        oscB.stop(start + dur + 0.02);
        mod.stop(start + dur + 0.02);
      } else {
        // Crisp institutional turret double-tone chime (Bloomberg/Cisco desk phone)
        const notes = [1046.5, 1318.5, 1046.5, 1318.5];
        notes.forEach((freq, idx) => {
          const ns = start + idx * 0.072;
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, ns);
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, ns);
          env.gain.linearRampToValueAtTime(level * 0.9, ns + 0.008);
          env.gain.exponentialRampToValueAtTime(0.0001, ns + 0.068);
          osc.connect(env);
          env.connect(phoneLp);
          osc.start(ns);
          osc.stop(ns + 0.075);
        });
      }
    }
  }

  // Event 4: Subtle Electronic Quote Ticker / Order Printer Pulse
  private triggerTickerTapePulse(t0: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryBus || !this.shortClickNoiseBuf || !this.layers.keyboards) return;

    const pulses = 4 + Math.floor(Math.random() * 6);
    const pan = (Math.random() * 2 - 1) * 0.55;
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, t0);
    panner.connect(this.dryBus);

    for (let i = 0; i < pulses; i++) {
      const pt = t0 + i * 0.062;
      const src = ctx.createBufferSource();
      src.buffer = this.shortClickNoiseBuf;

      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(3600 + (i % 2) * 450, pt);
      hp.Q.value = 3.8;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.032 * (0.65 + this.liveIntensity * 0.5), pt);
      gain.gain.exponentialRampToValueAtTime(0.0001, pt + 0.015);

      src.connect(hp);
      hp.connect(gain);
      gain.connect(panner);
      src.start(pt);
      src.stop(pt + 0.018);
    }
  }

  // Event 5: Authentic Distant NYSE Brass Exchange Bell (Harmonic Partials + Hall Shimmer)
  public triggerExchangeBell(isManual = false): void {
    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.dryBus || !this.reverbNode || !this.masterGain) return;
    if (!isManual && !this.layers.bell) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    // If manual trigger while paused, briefly ensure masterGain is audible for the bell tail
    const now = ctx.currentTime + 0.02;
    if (isManual && !this.isPlaying) {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.volume * 0.9), now);
    }

    const strikes = isManual ? [0, 0.24, 0.48] : [0, 0.26];
    const baseGain = isManual ? 0.14 : 0.075;

    const bellBus = ctx.createGain();
    bellBus.gain.value = 1;
    const drySend = ctx.createGain();
    drySend.gain.value = isManual ? 0.72 : 0.34;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.92;
    bellBus.connect(drySend);
    drySend.connect(this.dryBus);
    bellBus.connect(wetSend);
    wetSend.connect(this.reverbNode);

    const partials = [
      { ratio: 1.0, amp: 1.0, decay: 2.3 },
      { ratio: 2.0, amp: 0.48, decay: 1.55 },
      { ratio: 2.756, amp: 0.32, decay: 1.15 },
      { ratio: 4.07, amp: 0.16, decay: 0.72 },
    ];
    const fundamental = 1174.66; // D6 NYSE Brass Bell resonance

    for (const offset of strikes) {
      const t0 = now + offset;
      // Crisp metallic mallet transient
      if (this.shortClickNoiseBuf) {
        const hit = ctx.createBufferSource();
        hit.buffer = this.shortClickNoiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(3200, t0);
        bp.Q.value = 2.2;
        const hg = ctx.createGain();
        hg.gain.setValueAtTime(baseGain * 0.55, t0);
        hg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.025);
        hit.connect(bp);
        bp.connect(hg);
        hg.connect(bellBus);
        hit.start(t0);
        hit.stop(t0 + 0.028);
      }

      for (const p of partials) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(fundamental * p.ratio, t0);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(baseGain * p.amp, t0 + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + p.decay);
        osc.connect(env);
        env.connect(bellBus);
        osc.start(t0);
        osc.stop(t0 + p.decay + 0.05);
      }
    }
  }

  private scheduleInitialEventClocks(now: number): void {
    const preset = this.getPreset();
    this.nextKeyboardAt = now + 0.4 + Math.random() * 0.9;
    this.nextChatterAt = now + 0.8 + Math.random() * 1.4;
    this.nextPhoneAt = now + 2.4 + Math.random() * 3.5;
    this.nextTickerAt = now + 1.5 + Math.random() * 2.2;
    this.nextBellAt = now + Math.max(18, preset.bellIntervalSec * (0.45 + Math.random() * 0.5));
  }

  private runScheduler = (): void => {
    if (!this.isPlaying || !this.ctx) return;
    const now = this.ctx.currentTime;
    const lookahead = 0.25;
    const preset = this.getPreset();
    const intensity = this.liveIntensity;
    // Higher intensity -> shorter interval between floor events
    const paceScale = 1.45 - intensity * 0.88; // 1.24 (calm) down to 0.57 (peak)

    if (now + lookahead >= this.nextKeyboardAt) {
      this.triggerKeyboardBurst(Math.max(now + 0.03, this.nextKeyboardAt));
      const baseGap = (1.1 + Math.random() * 2.1) / Math.max(0.25, preset.keyboardRate);
      this.nextKeyboardAt = now + Math.max(0.45, baseGap * paceScale);
    }

    if (now + lookahead >= this.nextChatterAt) {
      this.triggerFloorChatterBurst(Math.max(now + 0.03, this.nextChatterAt));
      const baseGap = (1.4 + Math.random() * 2.8) / Math.max(0.2, preset.chatterRate);
      this.nextChatterAt = now + Math.max(0.65, baseGap * paceScale);
    }

    if (now + lookahead >= this.nextPhoneAt) {
      this.triggerDeskPhoneRing(Math.max(now + 0.03, this.nextPhoneAt));
      const baseGap = (5.2 + Math.random() * 7.5) / Math.max(0.2, preset.phoneRate);
      this.nextPhoneAt = now + Math.max(3.2, baseGap * paceScale);
    }

    if (now + lookahead >= this.nextTickerAt) {
      this.triggerTickerTapePulse(Math.max(now + 0.03, this.nextTickerAt));
      const baseGap = (2.6 + Math.random() * 4.4) / Math.max(0.25, preset.tickerRate);
      this.nextTickerAt = now + Math.max(1.2, baseGap * paceScale);
    }

    if (now + lookahead >= this.nextBellAt) {
      this.triggerExchangeBell(false);
      const jitter = 0.75 + Math.random() * 0.55;
      this.nextBellAt = now + Math.max(28, preset.bellIntervalSec * jitter * paceScale);
    }
  };

  public updateTelemetry(telemetry: FloorActivityTelemetry): void {
    this.telemetry = { ...this.telemetry, ...telemetry };
    this.liveIntensity = this.computeEffectiveIntensity();
    if (this.isPlaying) {
      this.applyBedLevels();
    }
  }

  public async play(): Promise<boolean> {
    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.masterGain) return false;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    if (this.isPlaying) return true;
    this.isPlaying = true;
    this.liveIntensity = this.computeEffectiveIntensity();
    this.applyBedLevels();

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.linearRampToValueAtTime(Math.max(0.0001, this.volume * 0.95), now + 0.65);

    this.scheduleInitialEventClocks(now);
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
    }
    this.schedulerTimer = window.setInterval(this.runScheduler, 140);
    return true;
  }

  public pause(): void {
    this.isPlaying = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.45);
    }
  }

  public setPreset(presetId: WallStreetPresetId): void {
    if (this.presetId === presetId) return;
    this.presetId = presetId;
    this.liveIntensity = this.computeEffectiveIntensity();
    this.persist();

    if (this.isPlaying && this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(Math.max(0.0001, this.volume * 0.35), now + 0.16);
      this.applyBedLevels();
      this.scheduleInitialEventClocks(now + 0.18);
      this.masterGain.gain.linearRampToValueAtTime(
        Math.max(0.0001, this.volume * 0.95),
        now + 0.65
      );
    }
  }

  public setVolume(nextVol: number): void {
    const clamped = Math.max(0, Math.min(1, Number(nextVol) || 0));
    this.volume = clamped;
    this.persist();
    if (this.ctx && this.masterGain && this.isPlaying) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(Math.max(0.0001, clamped * 0.95), now, 0.06);
    }
  }

  public setDynamicMode(enabled: boolean): void {
    this.dynamicMode = enabled;
    this.liveIntensity = this.computeEffectiveIntensity();
    this.persist();
    if (this.isPlaying) {
      this.applyBedLevels();
    }
  }

  public toggleLayer(layer: keyof WallStreetAmbienceLayers): WallStreetAmbienceLayers {
    this.layers = {
      ...this.layers,
      [layer]: !this.layers[layer],
    };
    this.persist();
    if (this.isPlaying) {
      this.applyBedLevels();
    }
    return { ...this.layers };
  }

  private persist(): void {
    saveWallStreetAmbiencePrefs({
      presetId: this.presetId,
      volume: this.volume,
      dynamicMode: this.dynamicMode,
      layers: this.layers,
    });
  }

  public getState() {
    const intensityScore = Math.round(this.liveIntensity * 100);
    return {
      isPlaying: this.isPlaying,
      presetId: this.presetId,
      volume: this.volume,
      dynamicMode: this.dynamicMode,
      layers: { ...this.layers },
      intensityScore,
      intensityLabel: getIntensityLabel(intensityScore),
    };
  }
}

export const wallStreetAmbienceEngine = new WallStreetAmbienceEngine();
