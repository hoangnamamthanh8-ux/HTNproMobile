import { NotchFilter } from '../types/console';

export const EQ12_FREQS = [31.5, 63, 125, 250, 500, 1000, 2000, 3150, 5000, 8000, 12000, 16000];
export const EQ_CH_STORAGE_KEY = 'htnprox_afeq_channels_v1';
export const EQ32_STORAGE_KEY = 'htnprox_parametric_eq32_v2';

export interface ChEq12State {
  ch: number;
  muted: boolean;
  gain: number;
  linked: boolean;
  eqGains: number[];
}

export function createDefaultEq12Channels(): ChEq12State[] {
  return Array.from({ length: 12 }, (_, i) => ({
    ch: i + 1,
    muted: false,
    gain: 0,
    linked: false,
    eqGains: EQ12_FREQS.map(() => 0),
  }));
}

export function loadEq12Channels(): ChEq12State[] {
  try {
    const raw = window.localStorage.getItem(EQ_CH_STORAGE_KEY);
    if (!raw) return createDefaultEq12Channels();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 12) return parsed as ChEq12State[];
  } catch {
    // ignore corrupted cache
  }
  return createDefaultEq12Channels();
}

export function saveEq12Channels(channels: ChEq12State[]): void {
  try {
    window.localStorage.setItem(EQ_CH_STORAGE_KEY, JSON.stringify(channels));
  } catch {
    // ignore quota errors
  }
}

export function findNearestEq12Index(freqHz: number): number {
  const lf = Math.log10(Math.max(20, Math.min(20000, freqHz)));
  let bestIdx = 0;
  let bestDist = Infinity;
  EQ12_FREQS.forEach((f, idx) => {
    const dist = Math.abs(Math.log10(f) - lf);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export function createEmptyNotches(template: NotchFilter[]): NotchFilter[] {
  return template.map((n) => ({
    ...n,
    active: false,
    detected: false,
    locked: false,
    gain: 0,
    ageSeconds: 0,
  }));
}
