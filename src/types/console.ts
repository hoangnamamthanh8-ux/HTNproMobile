export type SoftwareTab =
  | 'FEEDBACK DETECTOR'
  | 'AUTO NOTCH / EQ'
  | 'FADER'
  | 'PARAMETRIC EQ'
  | 'DYNAMIC SUPPRESSOR'
  | 'EFFECTS RACK'
  | 'MATRIX ROUTING'
  | 'DRIVE RACK'
  | 'SETUP';

export type HardwareNavKey =
  | 'HOME'
  | 'FADER'
  | 'DYNAMICS'
  | 'EFFECTS'
  | 'EQ'
  | 'ROUTING'
  | 'SETUP'
  | 'DRIVE RACK';

export type BankKey =
  | '1-12'
  | '13-24'
  | '25-36'
  | '37-48'
  | 'BUS MASTER'
  | 'MAIN MATRIX'
  | 'DCA'
  | 'USER 1'
  | 'USER 2';

export type ChannelIconKind =
  | 'kick'
  | 'snare'
  | 'hihat'
  | 'tom'
  | 'floortom'
  | 'overhead'
  | 'room'
  | 'bass'
  | 'guitar'
  | 'vocal'
  | 'keys'
  | 'mic'
  | 'monitor'
  | 'fx'
  | 'drumkit'
  | 'bus'
  | 'matrix'
  | 'dca';

export type DetectionSpeed = 'Fast' | 'Med' | 'Slow';

export type TargetProfile = 'Live' | 'Concert' | 'Conference' | 'Speech' | 'Studio';

export interface NotchFilter {
  id: number; // 1..16 (and up to 24 internal)
  freq: number; // Hz (20..24000)
  gain: number; // dB (-24..+12)
  q: number; // Bandwidth / Q (1..80)
  active: boolean;
  locked: boolean;
  detected: boolean;
  severity: 'critical' | 'warning' | 'spot';
  label?: string;
  ageSeconds: number;
}

export interface ChannelStrip {
  id: string;
  number: number;
  name: string;
  icon: ChannelIconKind;
  ledColor: string;
  selected: boolean;
  solo: boolean;
  muted: boolean;
  fader: number; // 0..100 (75 = 0 dB unity)
  meterBase: number; // base signal energy 0..100
  gateActive: boolean;
  compActive: boolean;
  routing: boolean[]; // [Main L/R, Mon 1, Mon 2, Sub, Matrix A, Aux FX]
  phantom48v?: boolean;
  linked?: boolean;
  linkPair?: number;
  inputSource?: string;
  gainDb?: number; // -60..+12 dB
  pan?: number; // -100..+100 (0 = C)
  eqActive?: boolean;
}

export interface DetectorConfig {
  sensitivity: number; // 0..100
  detectionSpeed: DetectionSpeed;
  maxNotches: number; // 1..32
  recoveryTime: number; // 0.5..10s
  threshold: number; // -60..0 dB
  depth: number; // -30..-3 dB
  bandwidthQ: number; // 5..80
  filterLife: number; // 2..60s
  autoNotch: boolean;
  dynamicAttenuation: boolean;
  panicSuppression: boolean;
  bypass: boolean;
  eqMode: 'Active' | 'Analog';
  engineEnabled: boolean;
  targetProfile: TargetProfile;
}

export interface DynamicBand {
  id: number;
  name: string;
  range: string;
  freq: number;
  threshold: number;
  ratio: string;
  attackMs: number;
  releaseMs: number;
  reductionDb: number;
  enabled: boolean;
}

export interface FeedbackLogEntry {
  id: string;
  time: string;
  freq: number;
  peakDb: number;
  notchDepth: number;
  status: 'Notched' | 'Locked' | 'Suppressed' | 'Detected';
}

export type PluginFormat =
  | 'BUILTIN'
  | 'WORKLET_JS'
  | 'IR_CONVOLVER'
  | 'JSON_PRESET'
  | 'VST3_BRIDGE'
  | 'AU_BRIDGE';

export type PluginDspType =
  | 'eq'
  | 'compressor'
  | 'reverb'
  | 'delay'
  | 'saturation'
  | 'limiter'
  | 'worklet';

export interface PluginParameter {
  key: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit: string;
}

export interface EffectPlugin {
  id: string;
  slot: number;
  name: string;
  vendor: string;
  version: string;
  format: PluginFormat;
  dspType: PluginDspType;
  category: string;
  enabled: boolean;
  mix: number; // 0..100%
  inputGain: number; // -12..+12 dB
  outputGain: number; // -12..+12 dB
  sourceFileName?: string;
  processorName?: string; // for AudioWorkletNode
  sourceUrl?: string;
  externalNote?: string;
  parameters: PluginParameter[];
  isExternal: boolean;
}

export interface ComGateConfig {
  gate: {
    on: boolean;
    thr: number;
    range: number;
    attack: number;
    release: number;
    hold: number;
    hyst: number;
    hpf: number;
    lpf: number;
  };
  comp: {
    on: boolean;
    thr: number;
    ratio: number;
    attack: number;
    release: number;
    knee: number;
    makeup: number;
    mix: number;
    sc: number;
    model: 'Diode Bridge' | 'VCA' | 'FET' | 'Opto' | 'Tube';
    autoRel: boolean;
    autoMakeup: boolean;
  };
  lim: {
    on: boolean;
    ceiling: number;
    thr: number;
    release: number;
    lookahead: number;
    mode: 'Smooth' | 'Hard' | 'Safe';
    truePeak: boolean;
  };
  amount: number;
}

export interface Eq32Band {
  id: number;
  freq: number;
  gain: number;
  q: number;
  type: 'LPF' | 'HPF' | 'PEAK' | 'NOTCH' | 'HS' | 'LS';
  bypass: boolean;
}

export interface Eq32State {
  bands: Eq32Band[];
  bypass: boolean;
  channelMode: 'STEREO' | 'LEFT' | 'RIGHT' | 'MID' | 'SIDE';
  autoGain: boolean;
  hpfOn: boolean;
  hpfFreq: number;
  lpfOn: boolean;
  lpfFreq: number;
}

export interface FxMatrixBridge {
  muted: boolean[];
  returns: number[];
  returnDests: string[];
  bpm: number;
  on: boolean[];
}

export interface MatrixState {
  routing: boolean[][];
  signal: boolean[];
  globalSignal: boolean;
}

