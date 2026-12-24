import {
  ComGateConfig,
  Eq32Band,
  Eq32State,
  FxMatrixBridge,
  MatrixState,
} from '../types/console';

export const DEFAULT_COM_GATE: ComGateConfig = {
  gate: {
    on: true,
    thr: -38,
    range: 42,
    attack: 2,
    release: 180,
    hold: 40,
    hyst: 3,
    hpf: 80,
    lpf: 12000,
  },
  comp: {
    on: true,
    thr: -18,
    ratio: 3.5,
    attack: 12,
    release: 180,
    knee: 12,
    makeup: 4,
    mix: 100,
    sc: 120,
    model: 'VCA',
    autoRel: false,
    autoMakeup: false,
  },
  lim: {
    on: true,
    ceiling: -0.8,
    thr: -3,
    release: 80,
    lookahead: 2.5,
    mode: 'Smooth',
    truePeak: true,
  },
  amount: 100,
};

export function cloneComGate(s: ComGateConfig): ComGateConfig {
  return {
    gate: { ...s.gate },
    comp: { ...s.comp },
    lim: { ...s.lim },
    amount: s.amount,
  };
}

export function buildInitialEq32Bands(): Eq32Band[] {
  const minF = 20;
  const maxF = 20000;
  return Array.from({ length: 32 }, (_, i) => {
    const id = i + 1;
    const t = i / 31;
    const rawFreq = minF * Math.pow(maxF / minF, t);
    const freq = id === 7 ? 76 : Math.round(rawFreq);
    return {
      id,
      freq,
      gain: 0,
      q: 1.2,
      type: 'PEAK' as const,
      bypass: false,
    };
  });
}

export function createInitialEq32State(): Eq32State {
  return {
    bands: buildInitialEq32Bands(),
    bypass: false,
    channelMode: 'STEREO',
    autoGain: false,
    hpfOn: false,
    hpfFreq: 80,
    lpfOn: false,
    lpfFreq: 16000,
  };
}

export const MATRIX_CH_COUNT = 18;
export const MATRIX_BUS_COUNT = 21;

const INITIAL_SILENT_CHANNELS = new Set([4, 8, 12, 17]);

export function buildDefaultMatrixRouting(): boolean[][] {
  // Columns: [FX1..4 (0..3), AUX1..8 (4..11), MON1..6 (12..17), DRV (18), MASTER (19), MAIN L/R (20)]
  return Array.from({ length: MATRIX_CH_COUNT }, (_, chIdx) =>
    Array.from({ length: MATRIX_BUS_COUNT }, (__, colIdx) => {
      if (colIdx === 19 || colIdx === 20) return chIdx < 16; // MASTER & MAIN L/R
      if (colIdx === 18) return chIdx < 12 && chIdx % 2 === 0; // DRV DRIVE
      if (colIdx === 0) return chIdx === 0 || chIdx === 3 || chIdx === 8 || chIdx === 15; // FX 1
      if (colIdx === 1) return chIdx === 0 || chIdx === 15; // FX 2
      if (colIdx === 2) return chIdx === 1 || chIdx === 7; // FX 3
      if (colIdx === 3) return chIdx === 0 || chIdx === 2; // FX 4
      if (colIdx === 4) return chIdx % 2 === 0; // AUX 1
      if (colIdx === 5) return chIdx % 3 === 0; // AUX 2
      if (colIdx === 6) return chIdx < 8; // AUX 3
      if (colIdx === 12) return chIdx % 4 === 0; // MON 1
      if (colIdx === 13) return chIdx % 5 === 0; // MON 2
      return false;
    })
  );
}

export function buildDefaultMatrixSignal(): boolean[] {
  return Array.from({ length: MATRIX_CH_COUNT }, (_, chIdx) => !INITIAL_SILENT_CHANNELS.has(chIdx));
}

export function createInitialMatrixState(): MatrixState {
  return {
    routing: buildDefaultMatrixRouting(),
    signal: buildDefaultMatrixSignal(),
    globalSignal: true,
  };
}

export const DEFAULT_FX_BRIDGE: FxMatrixBridge = {
  muted: [false, false, false, false],
  returns: [70, 68, 64, 62],
  returnDests: ['MAIN', 'MAIN', 'MAIN', 'MAIN'],
  bpm: 120,
  on: [true, true, true, true],
};

export function serializeMatrixState(state: MatrixState): {
  routing: string[];
  signal: string;
  globalSignal: boolean;
} {
  return {
    routing: state.routing.map((row) => row.map((v) => (v ? '1' : '0')).join('')),
    signal: state.signal.map((v) => (v ? '1' : '0')).join(''),
    globalSignal: state.globalSignal,
  };
}

export function deserializeMatrixState(raw: unknown): MatrixState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as { routing?: unknown; signal?: unknown; globalSignal?: unknown };
  if (!Array.isArray(parsed.routing) || typeof parsed.signal !== 'string') return null;
  const rawRows: unknown[] = parsed.routing;
  const rawSignal = parsed.signal;
  const routing = Array.from({ length: MATRIX_CH_COUNT }, (_, r) => {
    const rowStr = typeof rawRows[r] === 'string' ? (rawRows[r] as string) : '';
    if (rowStr.length === 16) {
      // Legacy 16-col upgrade: [FX1..2, AUX1..6, MON1..6, MAIN, RACK]
      return [
        rowStr[0] === '1', rowStr[1] === '1', false, false,
        rowStr[2] === '1', rowStr[3] === '1', rowStr[4] === '1', rowStr[5] === '1',
        rowStr[6] === '1', rowStr[7] === '1', false, false,
        rowStr[8] === '1', rowStr[9] === '1', rowStr[10] === '1', rowStr[11] === '1',
        rowStr[12] === '1', rowStr[13] === '1',
        rowStr[15] === '1', rowStr[14] === '1', rowStr[14] === '1',
      ];
    }
    return Array.from({ length: MATRIX_BUS_COUNT }, (__, c) => rowStr[c] === '1');
  });
  const signal = Array.from({ length: MATRIX_CH_COUNT }, (_, r) => rawSignal[r] !== '0');
  const globalSignal = parsed.globalSignal !== false;
  return { routing, signal, globalSignal };
}

export function computeComGateTransferDb(
  inputDb: number,
  s: ComGateConfig
): { outDb: number; gateGr: number; compGr: number; limGr: number } {
  const amt = Math.max(0, Math.min(1, s.amount / 100));
  let y = inputDb;
  let gateGr = 0;
  let compGr = 0;
  let limGr = 0;

  if (s.gate.on && inputDb < s.gate.thr) {
    const diff = s.gate.thr - inputDb;
    const rawCut = Math.min(s.gate.range, diff * 1.85);
    gateGr = rawCut * amt;
    y -= gateGr;
  }

  if (s.comp.on && s.comp.ratio > 1) {
    const thr = s.comp.thr;
    const ratio = s.comp.ratio;
    const knee = Math.max(0, s.comp.knee);
    const over = y - thr;
    let rawGr = 0;
    if (knee > 0 && over > -knee / 2 && over < knee / 2) {
      const x = over + knee / 2;
      rawGr = ((1 - 1 / ratio) * x * x) / (2 * knee);
    } else if (over >= knee / 2) {
      rawGr = over * (1 - 1 / ratio);
    }
    const modelFactor =
      s.comp.model === 'FET'
        ? 1.08
        : s.comp.model === 'Opto'
          ? 0.92
          : s.comp.model === 'Tube'
            ? 0.96
            : s.comp.model === 'Diode Bridge'
              ? 1.04
              : 1;
    compGr = rawGr * modelFactor * amt;
    const autoGain = s.comp.autoMakeup ? Math.max(0, Math.abs(thr) * (1 - 1 / ratio) * 0.25) : 0;
    const wet = y - compGr + (s.comp.makeup + autoGain) * amt;
    const mix = Math.max(0, Math.min(1, s.comp.mix / 100));
    y = y * (1 - mix) + wet * mix;
  }

  if (s.lim.on) {
    const thr = Math.min(s.lim.thr, s.lim.ceiling);
    if (y > thr) {
      const over = y - thr;
      const limitSlope = s.lim.mode === 'Hard' ? 0.98 : s.lim.mode === 'Safe' ? 0.95 : 0.88;
      limGr = over * limitSlope * amt;
      y -= limGr;
    }
    const ceil = s.lim.truePeak ? s.lim.ceiling - 0.15 : s.lim.ceiling;
    if (y > ceil) {
      limGr += (y - ceil) * amt;
      y = y - (y - ceil) * amt;
    }
  }

  return { outDb: Math.max(-60, Math.min(0, y)), gateGr, compGr, limGr };
}

export function loadSavedComGate(): ComGateConfig {
  try {
    const raw = localStorage.getItem('htnprox_comgate_v1');
    if (raw) {
      const p = JSON.parse(raw);
      if (p?.gate && p?.comp && p?.lim) {
        return {
          gate: { ...DEFAULT_COM_GATE.gate, ...p.gate },
          comp: { ...DEFAULT_COM_GATE.comp, ...p.comp },
          lim: { ...DEFAULT_COM_GATE.lim, ...p.lim },
          amount: typeof p.amount === 'number' ? Math.max(0, Math.min(100, p.amount)) : 100,
        };
      }
    }
  } catch {
    // ignore
  }
  return cloneComGate(DEFAULT_COM_GATE);
}

export function loadSavedEq32(): Eq32State {
  try {
    const raw = localStorage.getItem('htnprox_parametric_eq32_v2');
    if (raw) {
      const p = JSON.parse(raw);
      if (p && Array.isArray(p.bands) && p.bands.length === 32) {
        return { ...createInitialEq32State(), ...p };
      }
    }
    const legacy = localStorage.getItem('htnprox_parametric_eq32_v1');
    if (legacy) {
      const bands = JSON.parse(legacy);
      if (Array.isArray(bands) && bands.length === 32) {
        return { ...createInitialEq32State(), bands };
      }
    }
  } catch {
    // ignore
  }
  return createInitialEq32State();
}

export function loadSavedMatrix(): MatrixState {
  try {
    const raw = localStorage.getItem('htnprox_matrix_send_18ch_v1');
    if (raw) {
      const parsed = deserializeMatrixState(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch {
    // ignore
  }
  return createInitialMatrixState();
}
