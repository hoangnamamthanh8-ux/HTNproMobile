import {
  BankKey,
  ChannelStrip,
  DetectorConfig,
  DynamicBand,
  EffectPlugin,
  FeedbackLogEntry,
  NotchFilter,
} from '../types/console';

export const INITIAL_NOTCHES: NotchFilter[] = [
  { id: 1, freq: 214, gain: 0, q: 26, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 2, freq: 1240, gain: 0, q: 32, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 3, freq: 3680, gain: 0, q: 40, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 4, freq: 6220, gain: 0, q: 34, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 5, freq: 92, gain: 0, q: 18, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 6, freq: 460, gain: 0, q: 22, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 7, freq: 2480, gain: 0, q: 28, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 8, freq: 88, gain: 0, q: 35, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 9, freq: 145, gain: 0, q: 35, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 10, freq: 340, gain: 0, q: 40, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 11, freq: 680, gain: 0, q: 40, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 12, freq: 940, gain: 0, q: 45, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 13, freq: 1820, gain: 0, q: 45, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 14, freq: 4400, gain: 0, q: 50, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 15, freq: 8500, gain: 0, q: 50, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
  { id: 16, freq: 12200, gain: 0, q: 50, active: false, locked: false, detected: false, severity: 'spot', ageSeconds: 0 },
];

export const INITIAL_DETECTOR_CONFIG: DetectorConfig = {
  sensitivity: 85,
  detectionSpeed: 'Fast',
  maxNotches: 32,
  recoveryTime: 2.5,
  threshold: -35,
  depth: -18,
  bandwidthQ: 50.0,
  filterLife: 10,
  autoNotch: true,
  dynamicAttenuation: true,
  panicSuppression: false,
  bypass: false,
  eqMode: 'Active',
  engineEnabled: true,
  targetProfile: 'Live',
};

export const INITIAL_DYNAMIC_BANDS: DynamicBand[] = [
  { id: 1, name: 'Sub-Bass Control', range: '20 – 80 Hz', freq: 52, threshold: -28, ratio: '3.2:1', attackMs: 8, releaseMs: 180, reductionDb: -1.8, enabled: true },
  { id: 2, name: 'Low Resonance', range: '80 – 250 Hz', freq: 214, threshold: -31, ratio: '5.5:1', attackMs: 4, releaseMs: 140, reductionDb: -6.4, enabled: true },
  { id: 3, name: 'Low-Mid Mud Guard', range: '250 – 800 Hz', freq: 460, threshold: -33, ratio: '4.0:1', attackMs: 5, releaseMs: 120, reductionDb: -2.9, enabled: true },
  { id: 4, name: 'Mid Ringing Trap', range: '800 – 2.5 kHz', freq: 1240, threshold: -35, ratio: '8.0:1', attackMs: 2, releaseMs: 95, reductionDb: -8.2, enabled: true },
  { id: 5, name: 'Presence Tamer', range: '2.5 – 6 kHz', freq: 3680, threshold: -32, ratio: '6.0:1', attackMs: 2, releaseMs: 80, reductionDb: -4.1, enabled: true },
  { id: 6, name: 'Air / Sibilance Cap', range: '6 – 20 kHz', freq: 6220, threshold: -30, ratio: '5.0:1', attackMs: 1, releaseMs: 70, reductionDb: -5.3, enabled: true },
];

export const INITIAL_LOGS: FeedbackLogEntry[] = [
  { id: 'l1', time: '06:18:24', freq: 6220, peakDb: -14.1, notchDepth: -11.2, status: 'Notched' },
  { id: 'l2', time: '06:18:19', freq: 1240, peakDb: -12.4, notchDepth: -12.4, status: 'Notched' },
  { id: 'l3', time: '06:18:12', freq: 214, peakDb: -15.6, notchDepth: -14.8, status: 'Notched' },
  { id: 'l4', time: '06:18:04', freq: 3680, peakDb: -21.8, notchDepth: -7.6, status: 'Detected' },
  { id: 'l5', time: '06:17:58', freq: 2480, peakDb: -23.4, notchDepth: -8.2, status: 'Suppressed' },
  { id: 'l6', time: '06:17:45', freq: 460, peakDb: -25.1, notchDepth: -6.8, status: 'Suppressed' },
  { id: 'l7', time: '06:17:39', freq: 92, peakDb: -19.2, notchDepth: -10.5, status: 'Locked' },
];

const ch1To12: ChannelStrip[] = [
  { id: 'ch1', number: 1, name: 'KICK', icon: 'kick', ledColor: '#3b82f6', selected: true, solo: false, muted: false, fader: 55, meterBase: 76, gateActive: true, compActive: true, routing: [true, false, false, true, true, false] },
  { id: 'ch2', number: 2, name: 'SNARE', icon: 'snare', ledColor: '#38bdf8', selected: false, solo: false, muted: false, fader: 45, meterBase: 72, gateActive: true, compActive: true, routing: [true, true, false, false, true, true] },
  { id: 'ch3', number: 3, name: 'HH', icon: 'hihat', ledColor: '#4ade80', selected: false, solo: false, muted: true, fader: 36, meterBase: 54, gateActive: false, compActive: false, routing: [true, false, false, false, true, true] },
  { id: 'ch4', number: 4, name: 'TOM 1', icon: 'tom', ledColor: '#f59e0b', selected: false, solo: false, muted: false, fader: 46, meterBase: 66, gateActive: true, compActive: true, routing: [true, false, false, true, true, false] },

  { id: 'ch5', number: 5, name: 'TOM 2', icon: 'tom', ledColor: '#38bdf8', selected: false, solo: false, muted: false, fader: 55, meterBase: 68, gateActive: true, compActive: true, routing: [true, false, false, true, true, false] },
  { id: 'ch6', number: 6, name: 'FLOOR TOM', icon: 'floortom', ledColor: '#22d3ee', selected: false, solo: false, muted: false, fader: 40, meterBase: 74, gateActive: true, compActive: true, routing: [true, false, false, true, true, false] },
  { id: 'ch7', number: 7, name: 'OVERHEADS', icon: 'overhead', ledColor: '#facc15', selected: false, solo: true, muted: false, fader: 76, meterBase: 78, gateActive: false, compActive: true, routing: [true, true, true, false, true, true] },
  { id: 'ch8', number: 8, name: 'ROOM', icon: 'room', ledColor: '#fb923c', selected: false, solo: false, muted: false, fader: 68, meterBase: 64, gateActive: false, compActive: true, routing: [true, false, false, false, true, true] },

  { id: 'ch9', number: 9, name: 'BASS DI', icon: 'bass', ledColor: '#38bdf8', selected: false, solo: false, muted: true, fader: 76, meterBase: 70, gateActive: false, compActive: true, routing: [true, true, false, true, true, false] },
  { id: 'ch10', number: 10, name: 'BASS AMP', icon: 'bass', ledColor: '#818cf8', selected: false, solo: false, muted: true, fader: 72, meterBase: 65, gateActive: false, compActive: true, routing: [true, true, false, true, true, false] },
  { id: 'ch11', number: 11, name: 'EL GTR', icon: 'guitar', ledColor: '#a855f7', selected: false, solo: false, muted: true, fader: 74, meterBase: 69, gateActive: false, compActive: false, routing: [true, true, true, false, true, true] },
  { id: 'ch12', number: 12, name: 'LEAD VOCAL', icon: 'vocal', ledColor: '#38bdf8', selected: false, solo: false, muted: true, fader: 46, meterBase: 77, gateActive: false, compActive: true, routing: [true, true, true, false, true, true] },
];

const ch13To24: ChannelStrip[] = [
  'AC GTR L', 'AC GTR R', 'KEYS L', 'KEYS R',
  'SYNTH PAD', 'PIANO L', 'PIANO R', 'BACK VOX 1',
  'BACK VOX 2', 'BACK VOX 3', 'MC MIC', 'TALKBACK',
].map((name, i) => ({
  id: `ch${13 + i}`,
  number: 13 + i,
  name,
  icon: i < 2 ? 'guitar' : i < 7 ? 'keys' : 'vocal',
  ledColor: i < 2 ? '#a855f7' : i < 7 ? '#22d3ee' : '#f472b6',
  selected: i === 0,
  solo: false,
  muted: i === 11,
  fader: 50 + ((i * 7) % 28),
  meterBase: 55 + ((i * 9) % 25),
  gateActive: i >= 7,
  compActive: true,
  routing: [true, i >= 7, i < 7, false, true, i >= 4],
}));

const ch25To36: ChannelStrip[] = Array.from({ length: 12 }, (_, i) => ({
  id: `ch${25 + i}`,
  number: 25 + i,
  name: i < 4 ? `BRASS ${i + 1}` : i < 8 ? `STRINGS ${i - 3}` : `FX RTN ${i - 7}`,
  icon: i < 4 ? 'overhead' : i < 8 ? 'keys' : 'room',
  ledColor: i < 4 ? '#f59e0b' : i < 8 ? '#38bdf8' : '#34d399',
  selected: i === 0,
  solo: false,
  muted: false,
  fader: 48 + ((i * 5) % 26),
  meterBase: 48 + ((i * 6) % 28),
  gateActive: false,
  compActive: i < 8,
  routing: [true, false, false, false, true, true],
}));

const ch37To48: ChannelStrip[] = Array.from({ length: 12 }, (_, i) => ({
  id: `ch${37 + i}`,
  number: 37 + i,
  name: i < 4 ? `WIRELESS ${i + 1}` : i < 8 ? `AMBIENT ${i - 3}` : `AUX IN ${i - 7}`,
  icon: i < 4 ? 'vocal' : i < 8 ? 'room' : 'bus',
  ledColor: i < 4 ? '#f43f5e' : i < 8 ? '#38bdf8' : '#a3e635',
  selected: i === 0,
  solo: false,
  muted: i >= 10,
  fader: 42 + ((i * 8) % 30),
  meterBase: 50 + ((i * 7) % 26),
  gateActive: i < 4,
  compActive: i < 4,
  routing: [true, i < 4, i < 4, false, true, false],
}));

const busChannels: ChannelStrip[] = Array.from({ length: 12 }, (_, i) => ({
  id: `bus${i + 1}`,
  number: i + 1,
  name: i < 6 ? `MON ${i + 1}` : i < 10 ? `GRP ${i - 5}` : `FX SEND ${i - 9}`,
  icon: 'bus',
  ledColor: i < 6 ? '#22d3ee' : i < 10 ? '#facc15' : '#a855f7',
  selected: i === 0,
  solo: false,
  muted: false,
  fader: 68 + ((i * 3) % 14),
  meterBase: 64 + ((i * 5) % 20),
  gateActive: false,
  compActive: true,
  routing: [true, false, false, true, true, false],
}));

const matrixChannels: ChannelStrip[] = Array.from({ length: 12 }, (_, i) => ({
  id: `mtx${i + 1}`,
  number: i + 1,
  name: ['MAIN PA L', 'MAIN PA R', 'SUB L/R', 'FRONT FILL', 'DELAY L', 'DELAY R', 'LOBBY', 'BROADCAST', 'RECORD L', 'RECORD R', 'STREAM L', 'STREAM R'][i],
  icon: 'matrix',
  ledColor: i < 4 ? '#38bdf8' : i < 8 ? '#f59e0b' : '#4ade80',
  selected: i === 0,
  solo: false,
  muted: false,
  fader: 72,
  meterBase: 70,
  gateActive: false,
  compActive: true,
  routing: [true, false, false, true, true, false],
}));

const dcaChannels: ChannelStrip[] = Array.from({ length: 12 }, (_, i) => ({
  id: `dca${i + 1}`,
  number: i + 1,
  name: ['DRUMS', 'BASS', 'GUITARS', 'KEYS', 'VOCALS', 'BACK VOX', 'HORNS', 'STRINGS', 'FX ALL', 'CROWD', 'PLAYBACK', 'MASTER DCA'][i],
  icon: 'dca',
  ledColor: ['#f59e0b', '#38bdf8', '#a855f7', '#22d3ee', '#f43f5e', '#fb7185', '#facc15', '#818cf8', '#34d399', '#94a3b8', '#4ade80', '#e2e8f0'][i],
  selected: i === 0,
  solo: false,
  muted: false,
  fader: 74,
  meterBase: 66,
  gateActive: false,
  compActive: false,
  routing: [true, false, false, false, true, false],
}));

export const INITIAL_BANKS: Record<BankKey, ChannelStrip[]> = {
  '1-12': ch1To12,
  '13-24': ch13To24,
  '25-36': ch25To36,
  '37-48': ch37To48,
  'BUS MASTER': busChannels,
  'MAIN MATRIX': matrixChannels,
  'DCA': dcaChannels,
  'USER 1': ch1To12.slice(0, 6).concat(busChannels.slice(0, 6)).map((c, idx) => ({ ...c, id: `u1-${idx}` })),
  'USER 2': ch1To12.slice(6, 12).concat(dcaChannels.slice(0, 6)).map((c, idx) => ({ ...c, id: `u2-${idx}` })),
};

export const ROUTING_BUS_NAMES = ['MAIN L/R', 'MON 1', 'MON 2', 'SUB', 'MTX A', 'AUX FX'];

export function formatFreq(hz: number): string {
  if (hz >= 1000) {
    const k = hz / 1000;
    return `${k >= 10 ? k.toFixed(1) : k.toFixed(2)} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}

export function faderToDb(fader: number): string {
  if (fader <= 1) return '-∞';
  // 75 -> 0.0 dB, 100 -> +10 dB, 0 -> -∞
  if (fader >= 75) {
    const db = ((fader - 75) / 25) * 10;
    return `+${db.toFixed(1)}`;
  }
  const db = -(((75 - fader) / 75) ** 1.65) * 80;
  return db.toFixed(1);
}

export const INITIAL_PLUGINS: EffectPlugin[] = [
  {
    id: 'fx-eq-1',
    slot: 1,
    name: 'HTN Parametric EQ-8',
    vendor: 'HTNpro',
    version: '2.4.0',
    format: 'BUILTIN',
    dspType: 'eq',
    category: 'Equalizer',
    enabled: true,
    mix: 100,
    inputGain: 0,
    outputGain: 0,
    isExternal: false,
    parameters: [
      { key: 'freq', label: 'Center Freq', value: 1200, min: 60, max: 12000, step: 10, defaultValue: 1200, unit: 'Hz' },
      { key: 'gain', label: 'Gain', value: -2.0, min: -18, max: 18, step: 0.5, defaultValue: 0, unit: 'dB' },
      { key: 'q', label: 'Q Width', value: 1.8, min: 0.5, max: 12, step: 0.1, defaultValue: 1.8, unit: '' },
    ],
  },
  {
    id: 'fx-comp-2',
    slot: 2,
    name: 'HTN Optical Comp',
    vendor: 'HTNpro',
    version: '2.4.0',
    format: 'BUILTIN',
    dspType: 'compressor',
    category: 'Dynamics',
    enabled: true,
    mix: 85,
    inputGain: 0,
    outputGain: 1.5,
    isExternal: false,
    parameters: [
      { key: 'threshold', label: 'Threshold', value: -18, min: -50, max: 0, step: 1, defaultValue: -18, unit: 'dB' },
      { key: 'ratio', label: 'Ratio', value: 4, min: 1, max: 16, step: 0.5, defaultValue: 4, unit: ':1' },
      { key: 'attack', label: 'Attack', value: 12, min: 1, max: 120, step: 1, defaultValue: 12, unit: 'ms' },
      { key: 'release', label: 'Release', value: 140, min: 20, max: 600, step: 5, defaultValue: 140, unit: 'ms' },
    ],
  },
  {
    id: 'fx-rev-3',
    slot: 3,
    name: 'HTN Hall Reverb',
    vendor: 'HTNpro',
    version: '2.4.0',
    format: 'BUILTIN',
    dspType: 'reverb',
    category: 'Reverb / IR',
    enabled: true,
    mix: 28,
    inputGain: 0,
    outputGain: 0,
    isExternal: false,
    parameters: [
      { key: 'decay', label: 'Decay', value: 2.1, min: 0.3, max: 4.0, step: 0.1, defaultValue: 2.1, unit: 's' },
      { key: 'predelay', label: 'Pre-Delay', value: 22, min: 0, max: 120, step: 2, defaultValue: 22, unit: 'ms' },
    ],
  },
  {
    id: 'fx-lim-4',
    slot: 4,
    name: 'HTN Safety Limiter',
    vendor: 'HTNpro',
    version: '2.4.0',
    format: 'BUILTIN',
    dspType: 'limiter',
    category: 'Limiter',
    enabled: true,
    mix: 100,
    inputGain: 0,
    outputGain: 0,
    isExternal: false,
    parameters: [
      { key: 'ceiling', label: 'Ceiling', value: -1.0, min: -12, max: 0, step: 0.5, defaultValue: -1.0, unit: 'dB' },
      { key: 'release', label: 'Release', value: 85, min: 15, max: 400, step: 5, defaultValue: 85, unit: 'ms' },
    ],
  },
];

export const SAMPLE_PLUGIN_JSON = JSON.stringify(
  {
    name: 'HoangNam Warm Vocal Tube',
    vendor: 'HoangNamÂmThanh8',
    version: '1.0.0',
    category: 'Saturation',
    dspType: 'saturation',
    mix: 65,
    parameters: [
      { key: 'drive', label: 'Tube Drive', value: 4.2, min: 0.5, max: 12, step: 0.1, defaultValue: 4.2, unit: 'x' },
    ],
  },
  null,
  2
);

export const SAMPLE_WORKLET_JS = `// HTNpro External AudioWorklet DSP Plugin Sample
class HtnSoftClipProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'drive', defaultValue: 1.8, minValue: 1, maxValue: 8 },
      { name: 'trim', defaultValue: 0.85, minValue: 0.1, maxValue: 1.5 }
    ];
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    const drive = parameters.drive[0];
    const trim = parameters.trim[0];
    if (input && output) {
      for (let ch = 0; ch < output.length; ch++) {
        const inp = input[ch] || [];
        const out = output[ch];
        for (let i = 0; i < out.length; i++) {
          const x = (inp[i] || 0) * drive;
          out[i] = Math.tanh(x) * trim;
        }
      }
    }
    return true;
  }
}
registerProcessor('htn-soft-clip', HtnSoftClipProcessor);
`;

