import { Howl, Howler } from 'howler';
import { getStoredSoundMuted, saveStoredSoundMuted } from './storage';

type ToneSegment = {
  freq: number;
  endFreq?: number;
  durationSec: number;
  gain: number;
  wave?: 'sine' | 'square' | 'triangle';
};

/**
 * Generates an uncompressed PCM WAV data URI in memory so Howler.js plays crisp
 * offline-safe sound effects with zero external asset dependencies or 404 errors.
 */
function buildWavDataUri(segments: ToneSegment[], sampleRate = 22050): string {
  const totalSamples = segments.reduce(
    (sum, seg) => sum + Math.max(1, Math.floor(seg.durationSec * sampleRate)),
    0
  );
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let sampleIdx = 0;
  let phase = 0;

  for (const seg of segments) {
    const segSamples = Math.max(1, Math.floor(seg.durationSec * sampleRate));
    const startFreq = seg.freq;
    const endFreq = seg.endFreq ?? seg.freq;
    const wave = seg.wave ?? 'sine';

    for (let i = 0; i < segSamples; i++) {
      const t = i / segSamples;
      const curFreq = startFreq + (endFreq - startFreq) * t;
      phase += (2 * Math.PI * curFreq) / sampleRate;

      let rawSample = Math.sin(phase);
      if (wave === 'square') {
        rawSample = Math.sin(phase) >= 0 ? 0.85 : -0.85;
      } else if (wave === 'triangle') {
        rawSample = (2 / Math.PI) * Math.asin(Math.sin(phase));
      }

      // Smooth fade-in and fade-out envelope per segment to eliminate clicks
      const attack = Math.min(1, i / Math.max(1, sampleRate * 0.008));
      const release = Math.min(1, (segSamples - i) / Math.max(1, sampleRate * 0.025));
      const env = attack * release;

      const pcm = Math.max(-1, Math.min(1, rawSample * seg.gain * env));
      view.setInt16(44 + sampleIdx * 2, Math.floor(pcm * 32767), true);
      sampleIdx++;
    }
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

let isMutedCache = getStoredSoundMuted();
try {
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
    Howler.mute(isMutedCache);
  }
} catch {
  // ignore audio mute errors in restricted environments
}

const howlCache: Partial<Record<'radar' | 'kaching' | 'swoosh' | 'coins' | 'buzz' | 'bell', Howl>> = {};

function getHowl(kind: 'radar' | 'kaching' | 'swoosh' | 'coins' | 'buzz' | 'bell'): Howl | null {
  if (typeof window === 'undefined' || typeof btoa === 'undefined') return null;
  if (howlCache[kind]) return howlCache[kind]!;

  let segments: ToneSegment[] = [];
  if (kind === 'radar') {
    // 1. Sirene / Radar (ADX > 25 breakout alert)
    segments = [
      { freq: 680, endFreq: 1120, durationSec: 0.18, gain: 0.42, wave: 'triangle' },
      { freq: 1120, endFreq: 720, durationSec: 0.16, gain: 0.35, wave: 'triangle' },
      { freq: 720, endFreq: 1280, durationSec: 0.22, gain: 0.45, wave: 'triangle' },
    ];
  } else if (kind === 'kaching') {
    // 2. "Ka-ching!" (Pending Order Filled / Active)
    segments = [
      { freq: 987.77, durationSec: 0.075, gain: 0.45, wave: 'triangle' }, // B5
      { freq: 1318.51, durationSec: 0.09, gain: 0.48, wave: 'triangle' }, // E6
      { freq: 2093.0, endFreq: 2140, durationSec: 0.24, gain: 0.44, wave: 'sine' }, // Bright bell ring
    ];
  } else if (kind === 'swoosh') {
    // 3. "Swoosh" (SL moved to Instant BE / Step Trail)
    segments = [
      { freq: 260, endFreq: 880, durationSec: 0.14, gain: 0.38, wave: 'sine' },
      { freq: 880, endFreq: 420, durationSec: 0.16, gain: 0.28, wave: 'sine' },
    ];
  } else if (kind === 'coins') {
    // 4. Koin Berjatuhan (TP / WIN celebration)
    segments = [
      { freq: 1396.91, durationSec: 0.07, gain: 0.4, wave: 'sine' },
      { freq: 1760.0, durationSec: 0.07, gain: 0.42, wave: 'sine' },
      { freq: 2093.0, durationSec: 0.08, gain: 0.44, wave: 'sine' },
      { freq: 2637.02, durationSec: 0.11, gain: 0.45, wave: 'sine' },
      { freq: 3135.96, durationSec: 0.22, gain: 0.38, wave: 'sine' },
    ];
  } else if (kind === 'bell') {
    // 5. Wall Street Brass Opening Bell triple-ring shimmer
    segments = [
      { freq: 1174.66, endFreq: 1168, durationSec: 0.18, gain: 0.52, wave: 'triangle' },
      { freq: 1760.0, endFreq: 1748, durationSec: 0.14, gain: 0.36, wave: 'sine' },
      { freq: 1174.66, endFreq: 1165, durationSec: 0.24, gain: 0.48, wave: 'triangle' },
      { freq: 2349.32, endFreq: 2320, durationSec: 0.42, gain: 0.34, wave: 'sine' },
    ];
  } else {
    // 6. "Buzz" Error (LOSS or Cooldown)
    segments = [
      { freq: 185, endFreq: 145, durationSec: 0.16, gain: 0.38, wave: 'square' },
      { freq: 140, endFreq: 110, durationSec: 0.22, gain: 0.36, wave: 'square' },
    ];
  }

  const howl = new Howl({
    src: [buildWavDataUri(segments)],
    format: ['wav'],
    volume: kind === 'bell' ? 0.62 : 0.55,
  });
  howlCache[kind] = howl;
  return howl;
}

export function isSoundMuted(): boolean {
  return isMutedCache;
}

export function setSoundMuted(muted: boolean): boolean {
  isMutedCache = muted;
  try {
    Howler.mute(muted);
  } catch {
    // ignore audio mute errors
  }
  saveStoredSoundMuted(muted);
  return muted;
}

export function playRadarSiren(): void {
  if (isMutedCache) return;
  try {
    getHowl('radar')?.play();
  } catch {
    // ignore autoplay restriction
  }
}

export function playKaChing(): void {
  if (isMutedCache) return;
  try {
    getHowl('kaching')?.play();
  } catch {
    // ignore autoplay restriction
  }
}

export function playSwoosh(): void {
  if (isMutedCache) return;
  try {
    getHowl('swoosh')?.play();
  } catch {
    // ignore autoplay restriction
  }
}

export function playCoinsFall(): void {
  if (isMutedCache) return;
  try {
    getHowl('coins')?.play();
  } catch {
    // ignore autoplay restriction
  }
}

export function playBuzzError(): void {
  if (isMutedCache) return;
  try {
    getHowl('buzz')?.play();
  } catch {
    // ignore autoplay restriction
  }
}

export function playExchangeBell(): void {
  if (isMutedCache) return;
  try {
    getHowl('bell')?.play();
  } catch {
    // ignore autoplay restriction
  }
}
