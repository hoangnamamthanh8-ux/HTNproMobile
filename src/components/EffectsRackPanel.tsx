import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardPaste,
  Copy,
  FolderPlus,
  Lock,
  Mic,
  Power,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Unlock,
  VolumeX,
  X,
} from 'lucide-react';
import { EffectPlugin, PluginDspType, PluginFormat, PluginParameter } from '../types/console';
import { audioEngine } from '../utils/audioEngine';
import { ReverbFaceplate, ReverbV2State, defaultReverbV2 } from './ReverbFaceplate';

export interface EffectsRackPanelProps {
  plugins: EffectPlugin[];
  onAddPlugin: (plugin: EffectPlugin) => void;
  onUpdatePlugin: (id: string, patch: Partial<EffectPlugin>) => void;
  onUpdateParam: (pluginId: string, paramKey: string, value: number) => void;
  onRemovePlugin: (id: string) => void;
  onMovePlugin: (id: string, direction: -1 | 1) => void;
  onNotify: (msg: string) => void;
}

type RackIdx = 0 | 1;
type FxGroup = 'VANG' | 'DELAY / ECHO' | 'MODULATION' | 'DYNAMICS / EQ' | 'KHÁC';
type FxKind = 'reverb' | 'delay' | 'echo' | 'chorus' | 'comp' | 'eq31' | 'eq4' | 'drive' | 'empty';
type AudioSourceMode = 'off' | 'mic';
type TempoSubdiv = 'FREE' | '1/4' | '1/8' | '1/8D' | '1/16' | '1/4T';

interface FxCatalogItem {
  id: string;
  name: string;
  group: FxGroup;
  kind: FxKind;
  desc: string;
  accent: string;
  isImported?: boolean;
  defaults: [number, number, number, number];
  paramLabels: [string, string, string, string];
  paramUnits: [string, string, string, string];
}

interface FxSlot {
  pluginId: string;
  on: boolean;
  solo: boolean;
  mix: number;
  p: [number, number, number, number];
  sync?: TempoSubdiv;
  eq31?: number[];
  rev?: ReverbV2State;
}

interface FxBusState {
  name: string;
  tag: string;
  on: boolean;
  send: number;
  ret: number;
  hpHz: number;
  lpHz: number;
  returnTo: { main: boolean; aux: boolean; mon: boolean };
  slots: [FxSlot, FxSlot, FxSlot, FxSlot];
}

interface ChSend {
  on: [boolean, boolean];
  pre: [boolean, boolean];
  send: [number, number];
  fader: number;
}

interface SavedPreset {
  name: string;
  bpm: number;
  masterFx: number;
  racks: [FxBusState, FxBusState];
  chSends: ChSend[];
}

interface PersistedFxState {
  activeRack: RackIdx;
  activeSlot: number;
  selCh: number;
  bpm: number;
  masterFx: number;
  muteFx: boolean;
  panic: boolean;
  presetName: string;
  racks: [FxBusState, FxBusState];
  chSends: ChSend[];
  importedPlugins: FxCatalogItem[];
  savedPresets: SavedPreset[];
  scenes: Array<SavedPreset | null>;
}

interface FxAudioBranch {
  gain: GainNode;
  hpFilter: BiquadFilterNode;
  lpFilter: BiquadFilterNode;
  convolver?: ConvolverNode;
  delay?: DelayNode;
  fb?: GainNode;
  damp?: BiquadFilterNode;
  lfo?: OscillatorNode;
  lfoDepth?: GainNode;
  comp?: DynamicsCompressorNode;
  eqNodes?: BiquadFilterNode[];
  shaper?: WaveShaperNode;
  toneFilter?: BiquadFilterNode;
  decaySec?: number;
}

const STORAGE_KEY = 'htnprox_fx_pro_state_v6';
const PREV_KEY_V5 = 'htnprox_fx_pro_state_v5';
const LEGACY_KEY = 'htnprox_fx_pro_state_v4';
const GROUPS: FxGroup[] = ['VANG', 'DELAY / ECHO', 'MODULATION', 'DYNAMICS / EQ', 'KHÁC'];
const RACK_COLORS: Record<RackIdx, string> = {
  0: '#22d3ee',
  1: '#fb923c',
};
const TEMPO_SUBDIVS: { key: TempoSubdiv; mult: number }[] = [
  { key: 'FREE', mult: 0 },
  { key: '1/4', mult: 1 },
  { key: '1/4T', mult: 2 / 3 },
  { key: '1/8D', mult: 0.75 },
  { key: '1/8', mult: 0.5 },
  { key: '1/16', mult: 0.25 },
];

const EQ31_FREQS = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160,
  200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
];

const CORE_CATALOG: FxCatalogItem[] = [
  { id: 'bolero-reverb', name: 'Bolero Reverb', group: 'VANG', kind: 'reverb', desc: 'Plate ấm hợp bolero', accent: '#f59a23', defaults: [2.3, 20, 38, 58], paramLabels: ['Decay', 'Pre-Delay', 'Mix', 'Size'], paramUnits: ['s', 'ms', '%', '%'] },
  { id: 'vintage-reverb', name: 'Vintage Reverb', group: 'VANG', kind: 'reverb', desc: 'Vang cổ điển ấm áp', accent: '#38bdf8', defaults: [2.4, 24, 34, 65], paramLabels: ['Decay', 'Pre-Delay', 'Mix', 'Size'], paramUnits: ['s', 'ms', '%', '%'] },
  { id: 'plate-reverb', name: 'Plate Reverb', group: 'VANG', kind: 'reverb', desc: 'Plate sáng, mượt giọng', accent: '#60a5fa', defaults: [1.8, 14, 30, 55], paramLabels: ['Decay', 'Pre-Delay', 'Mix', 'Size'], paramUnits: ['s', 'ms', '%', '%'] },
  { id: 'hall-reverb', name: 'Hall Reverb', group: 'VANG', kind: 'reverb', desc: 'Sảnh lớn tự nhiên', accent: '#38bdf8', defaults: [2.6, 28, 32, 72], paramLabels: ['Decay', 'Pre-Delay', 'Mix', 'Size'], paramUnits: ['s', 'ms', '%', '%'] },
  { id: 'room-reverb', name: 'Room Reverb', group: 'VANG', kind: 'reverb', desc: 'Phòng nhỏ, gần tiếng', accent: '#22d3ee', defaults: [1.0, 8, 26, 32], paramLabels: ['Decay', 'Pre-Delay', 'Mix', 'Size'], paramUnits: ['s', 'ms', '%', '%'] },
  { id: 'ambience-plate', name: 'Ambience Plate', group: 'VANG', kind: 'reverb', desc: 'Vang tấm mở không gian', accent: '#34d399', defaults: [1.35, 12, 28, 46], paramLabels: ['Decay', 'Pre-Delay', 'Mix', 'Size'], paramUnits: ['s', 'ms', '%', '%'] },
  { id: 'cathedral', name: 'Cathedral', group: 'VANG', kind: 'reverb', desc: 'Vang nhà thờ dài', accent: '#818cf8', defaults: [4.9, 44, 34, 95], paramLabels: ['Decay', 'Pre-Delay', 'Mix', 'Size'], paramUnits: ['s', 'ms', '%', '%'] },
  { id: 'karaoke-reverb', name: 'Karaoke Reverb', group: 'VANG', kind: 'reverb', desc: 'Vang dày kiểu karaoke', accent: '#fb923c', defaults: [3.4, 32, 42, 84], paramLabels: ['Decay', 'Pre-Delay', 'Mix', 'Size'], paramUnits: ['s', 'ms', '%', '%'] },
  { id: 'stereo-delay', name: 'Stereo Delay', group: 'DELAY / ECHO', kind: 'delay', desc: 'Delay stereo đa năng', accent: '#f5b53f', defaults: [375, 34, 28, 65], paramLabels: ['Time', 'Feedback', 'Mix', 'Tone'], paramUnits: ['ms', '%', '%', '%'] },
  { id: 'pingpong-delay', name: 'Ping Pong Delay', group: 'DELAY / ECHO', kind: 'delay', desc: 'Nảy trái – phải rõ', accent: '#facc15', defaults: [320, 42, 32, 80], paramLabels: ['Time', 'Feedback', 'Mix', 'Spread'], paramUnits: ['ms', '%', '%', '%'] },
  { id: 'tape-echo', name: 'Tape Echo', group: 'DELAY / ECHO', kind: 'echo', desc: 'Echo băng tối dần', accent: '#d97706', defaults: [500, 38, 30, 52], paramLabels: ['Time', 'Feedback', 'Mix', 'Warmth'], paramUnits: ['ms', '%', '%', '%'] },
  { id: 'slap-delay', name: 'Slap Delay', group: 'DELAY / ECHO', kind: 'delay', desc: 'Vỗ ngắn 110 ms', accent: '#fbbf24', defaults: [110, 12, 24, 70], paramLabels: ['Time', 'Feedback', 'Mix', 'Tone'], paramUnits: ['ms', '%', '%', '%'] },
  { id: 'dub-delay', name: 'Dub Delay', group: 'DELAY / ECHO', kind: 'echo', desc: 'Lặp dài ấm áp lọc tối', accent: '#f97316', defaults: [460, 56, 36, 44], paramLabels: ['Time', 'Feedback', 'Mix', 'Warmth'], paramUnits: ['ms', '%', '%', '%'] },
  { id: 'chorus', name: 'Chorus', group: 'MODULATION', kind: 'chorus', desc: 'Chorus mềm stereo', accent: '#c084fc', defaults: [1.1, 45, 35, 70], paramLabels: ['Rate', 'Depth', 'Mix', 'Width'], paramUnits: ['Hz', '%', '%', '%'] },
  { id: 'dimension', name: 'Dimension', group: 'MODULATION', kind: 'chorus', desc: 'Mở rộng không gian', accent: '#a855f7', defaults: [0.8, 60, 40, 88], paramLabels: ['Rate', 'Depth', 'Mix', 'Width'], paramUnits: ['Hz', '%', '%', '%'] },
  { id: 'doubler', name: 'Doubler', group: 'MODULATION', kind: 'chorus', desc: 'Nhân đôi giọng vocal', accent: '#f472b6', defaults: [1.6, 38, 32, 85], paramLabels: ['Rate', 'Depth', 'Mix', 'Width'], paramUnits: ['Hz', '%', '%', '%'] },
  { id: 'pitch', name: 'Pitch', group: 'MODULATION', kind: 'chorus', desc: 'Dịch cao độ / bè', accent: '#32d583', defaults: [2.0, 50, 30, 75], paramLabels: ['Shift', 'Fine', 'Mix', 'Tone'], paramUnits: ['Hz', '%', '%', '%'] },
  { id: 'micropitch', name: 'MicroPitch', group: 'MODULATION', kind: 'chorus', desc: 'Rộng giọng kiểu studio', accent: '#e879f9', defaults: [0.9, 42, 34, 92], paramLabels: ['Rate', 'Detune', 'Mix', 'Width'], paramUnits: ['Hz', '%', '%', '%'] },
  { id: 'flanger', name: 'Flanger', group: 'MODULATION', kind: 'chorus', desc: 'Hiệu ứng xoáy pha', accent: '#22d3ee', defaults: [0.6, 68, 30, 55], paramLabels: ['Rate', 'Depth', 'Mix', 'Regen'], paramUnits: ['Hz', '%', '%', '%'] },
  { id: 'combinator', name: 'Combinator', group: 'DYNAMICS / EQ', kind: 'comp', desc: 'Nén đa băng mượt', accent: '#32d583', defaults: [-18, 4, 25, 60], paramLabels: ['Thresh', 'Ratio', 'Attack', 'Release'], paramUnits: ['dB', ':1', 'ms', 'ms'] },
  { id: 'compressor', name: 'Compressor', group: 'DYNAMICS / EQ', kind: 'comp', desc: 'Nén kiểm soát vocal', accent: '#34d399', defaults: [-20, 4, 15, 120], paramLabels: ['Thresh', 'Ratio', 'Attack', 'Release'], paramUnits: ['dB', ':1', 'ms', 'ms'] },
  { id: 'gate', name: 'Gate', group: 'DYNAMICS / EQ', kind: 'comp', desc: 'Cắt nhiễu nền', accent: '#94a3b8', defaults: [-36, 8, 5, 180], paramLabels: ['Thresh', 'Ratio', 'Attack', 'Hold'], paramUnits: ['dB', ':1', 'ms', 'ms'] },
  { id: 'de-esser', name: 'De-Esser', group: 'DYNAMICS / EQ', kind: 'comp', desc: 'Giảm tiếng xì s/sh', accent: '#2dd4bf', defaults: [-22, 6, 4, 80], paramLabels: ['Thresh', 'Ratio', 'Attack', 'Freq'], paramUnits: ['dB', ':1', 'ms', 'ms'] },
  { id: 'graphic-eq-31', name: 'Graphic EQ 31', group: 'DYNAMICS / EQ', kind: 'eq31', desc: '31-band · 20 Hz – 20 kHz · ±15 dB', accent: '#38bdf8', defaults: [0, 0, 0, 0], paramLabels: ['Low', 'Mid', 'High', 'Gain'], paramUnits: ['dB', 'dB', 'dB', 'dB'] },
  { id: 'f6-eq', name: 'F6 EQ', group: 'DYNAMICS / EQ', kind: 'eq4', desc: 'EQ 4-band tinh chỉnh FX', accent: '#2dd4bf', defaults: [1.5, -2.0, 1.0, 2.5], paramLabels: ['Low', 'Lo-Mid', 'Hi-Mid', 'High'], paramUnits: ['dB', 'dB', 'dB', 'dB'] },
  { id: 'vocal-rider', name: 'Vocal Rider', group: 'DYNAMICS / EQ', kind: 'comp', desc: 'Tự cân mức giọng', accent: '#facc15', defaults: [-16, 3, 20, 200], paramLabels: ['Target', 'Range', 'Speed', 'Out'], paramUnits: ['dB', ':1', 'ms', 'ms'] },
  { id: 'feedback-killer', name: 'Feedback Killer', group: 'DYNAMICS / EQ', kind: 'eq4', desc: 'Triệt tần số hú tự động', accent: '#f04438', defaults: [-6, -9, -4, -3], paramLabels: ['250Hz', '1kHz', '3.2kHz', '8kHz'], paramUnits: ['dB', 'dB', 'dB', 'dB'] },
  { id: 'tape-drive', name: 'Tape Drive', group: 'KHÁC', kind: 'drive', desc: 'Bão hòa ấm analog', accent: '#f04438', defaults: [38, 62, 45, 70], paramLabels: ['Drive', 'Tone', 'Mix', 'Output'], paramUnits: ['%', '%', '%', '%'] },
  { id: 'filter', name: 'Filter', group: 'KHÁC', kind: 'eq4', desc: 'Bộ lọc sắc màu âm', accent: '#60a5fa', defaults: [0, 0, -2, -4], paramLabels: ['Sub', 'Body', 'Pres', 'Air'], paramUnits: ['dB', 'dB', 'dB', 'dB'] },
  { id: 'empty', name: 'Empty', group: 'KHÁC', kind: 'empty', desc: 'Khe trống', accent: '#475569', defaults: [0, 0, 0, 0], paramLabels: ['P1', 'P2', 'P3', 'P4'], paramUnits: ['', '', '', ''] },
];

const SAMPLE_IMPORT_JSON = JSON.stringify(
  { name: 'Vang Bolero Của Tôi', group: 'VANG', kind: 'reverb', desc: 'Custom Reverb JSON', accent: '#f59a23', defaults: [2.8, 22, 40, 70] },
  null,
  2
);

function makeSlot(pluginId: string, on = true, mixOverride?: number, sync?: TempoSubdiv): FxSlot {
  const def = CORE_CATALOG.find((c) => c.id === pluginId) ?? CORE_CATALOG[0];
  const p: [number, number, number, number] = [...def.defaults];
  if (typeof mixOverride === 'number' && def.kind !== 'comp' && def.kind !== 'eq4' && def.kind !== 'eq31') {
    p[2] = mixOverride;
  }
  return {
    pluginId,
    on,
    solo: false,
    mix: typeof mixOverride === 'number' ? mixOverride : def.defaults[2] || 65,
    p,
    sync: sync ?? (def.kind === 'delay' || def.kind === 'echo' ? 'FREE' : undefined),
    eq31: pluginId === 'graphic-eq-31' ? Array(31).fill(0) : undefined,
    rev: def.kind === 'reverb' ? defaultReverbV2(def.name.split(' ')[0]) : undefined,
  };
}

function defaultChSends(): ChSend[] {
  return Array.from({ length: 18 }, (_, i) => ({
    on: i < 2 ? [true, true] : i < 5 ? [true, false] : [false, false],
    pre: [false, false],
    send: [
      i === 0 ? 78 : i === 1 ? 66 : 48,
      i === 0 ? 64 : i === 1 ? 52 : 34,
    ],
    fader: i === 0 ? 82 : i === 1 ? 76 : 68,
  }));
}

function makeFxBus(
  name: string,
  tag: string,
  slots: [FxSlot, FxSlot, FxSlot, FxSlot],
  overrides: Partial<FxBusState> = {}
): FxBusState {
  return {
    name,
    tag,
    on: true,
    send: 74,
    ret: 72,
    hpHz: 140,
    lpHz: 10500,
    returnTo: { main: true, aux: false, mon: true },
    slots,
    ...overrides,
  };
}

const FACTORY_PRESETS: SavedPreset[] = [
  {
    name: 'FX1–FX2 Live Default',
    bpm: 120,
    masterFx: 80,
    racks: [
      makeFxBus('FX1 · REVERB', 'Vang không gian', [makeSlot('bolero-reverb', true, 38), makeSlot('hall-reverb', false, 28), makeSlot('graphic-eq-31', true), makeSlot('compressor', true)], { send: 78, ret: 76, hpHz: 160, lpHz: 9500 }),
      makeFxBus('FX2 · DELAY', 'Lặp tiếng vang', [makeSlot('stereo-delay', true, 30, '1/8D'), makeSlot('tape-echo', false, 26, '1/4'), makeSlot('de-esser', true), makeSlot('f6-eq', true)], { send: 68, ret: 70, hpHz: 220, lpHz: 7800 }),
    ],
    chSends: defaultChSends(),
  },
  {
    name: 'Bolero Sân Khấu',
    bpm: 92,
    masterFx: 84,
    racks: [
      makeFxBus('FX1 · REVERB', 'Vang Bolero ấm', [makeSlot('bolero-reverb', true, 44), makeSlot('hall-reverb', true, 26), makeSlot('de-esser', true), makeSlot('f6-eq', true)], { send: 82, ret: 78, hpHz: 180, lpHz: 8500 }),
      makeFxBus('FX2 · DELAY', 'Tape Echo sâu', [makeSlot('tape-echo', true, 36, '1/4'), makeSlot('slap-delay', false, 20, '1/8'), makeSlot('f6-eq', true), makeSlot('feedback-killer', true)], { send: 74, ret: 72, hpHz: 240, lpHz: 6800 }),
    ],
    chSends: defaultChSends(),
  },
  {
    name: 'Karaoke Dày Ấm',
    bpm: 112,
    masterFx: 88,
    racks: [
      makeFxBus('FX1 · REVERB', 'Karaoke dày vang', [makeSlot('karaoke-reverb', true, 48), makeSlot('hall-reverb', false, 28), makeSlot('vocal-rider', true), makeSlot('graphic-eq-31', true)], { send: 86, ret: 82, hpHz: 150, lpHz: 9800 }),
      makeFxBus('FX2 · DELAY', 'Ping Pong Echo', [makeSlot('pingpong-delay', true, 34, '1/8D'), makeSlot('dub-delay', false, 28, '1/4'), makeSlot('de-esser', true), makeSlot('f6-eq', true)], { send: 78, ret: 74, hpHz: 210, lpHz: 7500 }),
    ],
    chSends: defaultChSends(),
  },
  {
    name: 'MC / Phát Biểu Sạch',
    bpm: 120,
    masterFx: 52,
    racks: [
      makeFxBus('FX1 · REVERB', 'Room ngắn gọn', [makeSlot('room-reverb', true, 16), makeSlot('ambience-plate', false, 14), makeSlot('compressor', true), makeSlot('feedback-killer', true)], { send: 50, ret: 48, hpHz: 240, lpHz: 7200 }),
      makeFxBus('FX2 · DELAY', 'Slap nhẹ', [makeSlot('slap-delay', false, 10), makeSlot('stereo-delay', false, 10), makeSlot('gate', true), makeSlot('f6-eq', true)], { on: false, send: 30, ret: 32 }),
    ],
    chSends: defaultChSends(),
  },
  {
    name: 'Acoustic / Ballad',
    bpm: 84,
    masterFx: 76,
    racks: [
      makeFxBus('FX1 · REVERB', 'Hall tự nhiên', [makeSlot('hall-reverb', true, 36), makeSlot('vintage-reverb', false, 28), makeSlot('compressor', true), makeSlot('f6-eq', true)], { send: 74, ret: 72, hpHz: 170, lpHz: 11200 }),
      makeFxBus('FX2 · DELAY', 'Delay mềm 1/4', [makeSlot('stereo-delay', true, 22, '1/4'), makeSlot('tape-echo', false, 24, '1/8D'), makeSlot('f6-eq', true), makeSlot('de-esser', true)], { send: 58, ret: 56, hpHz: 250, lpHz: 6500 }),
    ],
    chSends: defaultChSends(),
  },
];

function buildDefaultState(): PersistedFxState {
  const def = FACTORY_PRESETS[0];
  return {
    activeRack: 0,
    activeSlot: 0,
    selCh: 0,
    bpm: def.bpm,
    masterFx: def.masterFx,
    muteFx: false,
    panic: false,
    presetName: def.name,
    racks: JSON.parse(JSON.stringify(def.racks)),
    chSends: JSON.parse(JSON.stringify(def.chSends)),
    importedPlugins: [],
    savedPresets: [],
    scenes: Array(8).fill(null),
  };
}

function loadPersistedState(): PersistedFxState {
  const def = buildDefaultState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<PersistedFxState>;
      if (p.racks?.length === 2 && Array.isArray(p.chSends) && p.chSends.length >= 12) {
        const chSends: ChSend[] = p.chSends.slice(0, 18).map((c) => ({
          on: [Boolean(c.on?.[0]), Boolean(c.on?.[1])],
          pre: [Boolean(c.pre?.[0]), Boolean(c.pre?.[1])],
          send: [Number(c.send?.[0] ?? 0), Number(c.send?.[1] ?? 0)],
          fader: Number(c.fader ?? 70),
        }));
        while (chSends.length < 18) chSends.push(def.chSends[chSends.length]);
        return { ...def, ...p, activeRack: p.activeRack === 1 ? 1 : 0, racks: [p.racks[0], p.racks[1]], chSends };
      }
    }
    const prevRaw = window.localStorage.getItem(PREV_KEY_V5) ?? window.localStorage.getItem(LEGACY_KEY);
    if (prevRaw) {
      const old = JSON.parse(prevRaw) as {
        bpm?: number;
        masterFx?: number;
        racks?: FxBusState[];
        importedPlugins?: FxCatalogItem[];
      };
      if (Array.isArray(old.racks) && old.racks.length >= 2) {
        const racks: [FxBusState, FxBusState] = [
          { ...def.racks[0], ...old.racks[0], name: 'FX1 · REVERB' },
          { ...def.racks[1], ...old.racks[1], name: 'FX2 · DELAY' },
        ];
        return {
          ...def,
          bpm: old.bpm ?? def.bpm,
          masterFx: old.masterFx ?? def.masterFx,
          racks,
          importedPlugins: old.importedPlugins ?? [],
        };
      }
    }
  } catch {
    // ignore corrupted cache
  }
  return def;
}

function bpmSubdivToMs(bpm: number, subdiv: TempoSubdiv): number {
  const entry = TEMPO_SUBDIVS.find((s) => s.key === subdiv);
  if (!entry || entry.mult === 0) return 0;
  return Math.round(Math.max(30, Math.min(1400, (60000 / Math.max(40, bpm)) * entry.mult)));
}

function pctToDb(pct: number): string {
  if (pct <= 0) return '-∞';
  const db = -48 + (pct / 100) * 54;
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

function makeImpulseBuffer(ctx: AudioContext, seconds = 2.4): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * Math.min(6, Math.max(0.3, seconds))));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    }
  }
  return buf;
}

function makeDriveCurve(amount = 40): Float32Array<ArrayBuffer> {
  const k = Math.max(1, amount) * 1.4;
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

export function EffectsRackPanel({
  plugins,
  onAddPlugin,
  onNotify,
}: EffectsRackPanelProps) {
  const [state, setState] = useState<PersistedFxState>(loadPersistedState);
  const [locked, setLocked] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [pickerTarget, setPickerTarget] = useState<{ rack: RackIdx; slot: number } | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState(SAMPLE_IMPORT_JSON);
  const [quickName, setQuickName] = useState('');
  const [quickKind, setQuickKind] = useState<FxKind>('reverb');
  const [copiedSlot, setCopiedSlot] = useState<FxSlot | null>(null);
  const [tapFlash, setTapFlash] = useState(false);
  const [audioSource, setAudioSource] = useState<AudioSourceMode>('off');
  const [meters, setMeters] = useState<number[]>(() => Array(8).fill(0));
  const tapTimesRef = useRef<number[]>([]);

  const audioRef = useRef<{
    ctx: AudioContext | null;
    stream: MediaStream | null;
    master: GainNode | null;
    branches: FxAudioBranch[];
  }>({ ctx: null, stream: null, master: null, branches: [] });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  const fullCatalog = useMemo<FxCatalogItem[]>(() => {
    const extItems: FxCatalogItem[] = plugins
      .filter((p) => p.isExternal)
      .map((p) => ({
        id: `ext-${p.id}`,
        name: p.name,
        group: p.dspType === 'reverb' ? 'VANG' : p.dspType === 'delay' ? 'DELAY / ECHO' : 'KHÁC',
        kind: p.dspType === 'reverb' ? 'reverb' : p.dspType === 'delay' ? 'delay' : p.dspType === 'compressor' ? 'comp' : p.dspType === 'saturation' ? 'drive' : 'eq4',
        desc: `${p.vendor} · ${p.format}`,
        accent: '#c084fc',
        isImported: true,
        defaults: [p.parameters[0]?.value ?? 1.5, p.parameters[1]?.value ?? 20, p.mix, p.parameters[2]?.value ?? 50],
        paramLabels: [p.parameters[0]?.label ?? 'P1', p.parameters[1]?.label ?? 'P2', 'Mix', p.parameters[2]?.label ?? 'P4'],
        paramUnits: [p.parameters[0]?.unit ?? '', p.parameters[1]?.unit ?? '', '%', p.parameters[2]?.unit ?? ''],
      }));
    return [...CORE_CATALOG.filter((c) => c.id !== 'empty'), ...state.importedPlugins, ...extItems, CORE_CATALOG.find((c) => c.id === 'empty')!];
  }, [plugins, state.importedPlugins]);

  const getDef = useCallback((id: string) => fullCatalog.find((c) => c.id === id) ?? CORE_CATALOG[0], [fullCatalog]);

  const stopAudio = useCallback(() => {
    const a = audioRef.current;
    a.branches.forEach((b) => {
      try {
        b.lfo?.stop();
      } catch {
        // already stopped
      }
    });
    a.stream?.getTracks().forEach((t) => t.stop());
    a.stream = null;
    if (a.ctx) {
      a.ctx.close().catch(() => {});
      a.ctx = null;
    }
    a.branches = [];
    a.master = null;
    setAudioSource('off');
  }, []);

  useEffect(() => () => stopAudio(), [stopAudio]);

  // Real-time Web Audio parameter sync for all 4 FX buses x 4 parallel slots
  useEffect(() => {
    const a = audioRef.current;
    if (!a.ctx || !a.master) return;
    const now = a.ctx.currentTime;
    const masterGain = state.muteFx || state.panic ? 0 : state.masterFx / 100;
    a.master.gain.setTargetAtTime(masterGain, now, 0.04);

    state.racks.forEach((rack, ri) => {
      const anySolo = rack.slots.some((s) => s.solo && s.on);
      rack.slots.forEach((slot, si) => {
        const b = a.branches[ri * 4 + si];
        if (!b) return;
        const active =
          rack.on &&
          slot.on &&
          (!anySolo || slot.solo) &&
          slot.pluginId !== 'empty' &&
          !state.muteFx &&
          !state.panic &&
          !slot.rev?.bypass;
        const target = active ? (slot.mix / 100) * (rack.ret / 100) * 0.55 : 0;
        b.gain.gain.setTargetAtTime(target, now, 0.05);
        b.hpFilter.frequency.setTargetAtTime(Math.max(20, Math.min(2000, rack.hpHz)), now, 0.04);
        b.lpFilter.frequency.setTargetAtTime(Math.max(1500, Math.min(20000, rack.lpHz)), now, 0.04);

        if (b.delay && !b.lfo) {
          const ms = slot.sync && slot.sync !== 'FREE' ? bpmSubdivToMs(state.bpm, slot.sync) : slot.p[0];
          b.delay.delayTime.setTargetAtTime(Math.max(0.03, Math.min(1.5, ms / 1000)), now, 0.05);
        }
        if (b.fb) {
          b.fb.gain.setTargetAtTime(Math.max(0, Math.min(0.86, slot.p[1] / 100)), now, 0.05);
        }
        if (b.damp) {
          const cutoff = 1200 + (Math.max(0, Math.min(100, slot.p[3])) / 100) * 14000;
          b.damp.frequency.setTargetAtTime(cutoff, now, 0.05);
        }
        if (b.lfo && b.lfoDepth) {
          b.lfo.frequency.setTargetAtTime(Math.max(0.1, Math.min(8, slot.p[0])), now, 0.05);
          b.lfoDepth.gain.setTargetAtTime(0.001 + (Math.max(0, Math.min(100, slot.p[1])) / 100) * 0.008, now, 0.05);
        }
        if (b.comp) {
          b.comp.threshold.setTargetAtTime(Math.max(-60, Math.min(0, slot.p[0])), now, 0.04);
          b.comp.ratio.setTargetAtTime(Math.max(1, Math.min(20, slot.p[1])), now, 0.04);
          b.comp.attack.setTargetAtTime(Math.max(0.001, Math.min(0.5, slot.p[2] / 1000)), now, 0.04);
          b.comp.release.setTargetAtTime(Math.max(0.01, Math.min(1.0, slot.p[3] / 1000)), now, 0.04);
        }
        if (b.eqNodes && b.eqNodes.length === 4) {
          b.eqNodes.forEach((node, idx) => {
            node.gain.setTargetAtTime(Math.max(-15, Math.min(15, slot.p[idx])), now, 0.04);
          });
        }
        if (b.toneFilter) {
          b.toneFilter.frequency.setTargetAtTime(1400 + (slot.p[1] / 100) * 12000, now, 0.05);
        }
        if (b.convolver && Math.abs((b.decaySec ?? 2.4) - slot.p[0]) > 0.35 && a.ctx) {
          b.convolver.buffer = makeImpulseBuffer(a.ctx, slot.p[0]);
          b.decaySec = slot.p[0];
        }
      });
    });
  }, [state]);

  const startAudio = async () => {
    stopAudio();
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      const srcBus = ctx.createGain();
      master.connect(ctx.destination);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
      ctx.createMediaStreamSource(stream).connect(srcBus);

      const branches: FxAudioBranch[] = [];
      state.racks.forEach((rack) => {
        rack.slots.forEach((slot) => {
          const def = getDef(slot.pluginId);
          const bg = ctx.createGain();
          const hpFilter = ctx.createBiquadFilter();
          hpFilter.type = 'highpass';
          hpFilter.frequency.value = Math.max(20, rack.hpHz);
          const lpFilter = ctx.createBiquadFilter();
          lpFilter.type = 'lowpass';
          lpFilter.frequency.value = Math.min(20000, rack.lpHz);
          bg.gain.value = rack.on && slot.on && !state.muteFx && !state.panic ? 0.25 : 0;

          const branch: FxAudioBranch = { gain: bg, hpFilter, lpFilter };

          if (def.kind === 'reverb') {
            const conv = ctx.createConvolver();
            conv.buffer = makeImpulseBuffer(ctx, slot.p[0]);
            srcBus.connect(conv);
            conv.connect(hpFilter);
            branch.convolver = conv;
            branch.decaySec = slot.p[0];
          } else if (def.kind === 'delay' || def.kind === 'echo') {
            const dl = ctx.createDelay(2.0);
            const fb = ctx.createGain();
            const damp = ctx.createBiquadFilter();
            damp.type = 'lowpass';
            damp.frequency.value = 1200 + (slot.p[3] / 100) * 14000;
            dl.delayTime.value = Math.max(0.04, Math.min(1.5, slot.p[0] / 1000));
            fb.gain.value = Math.max(0, Math.min(0.85, slot.p[1] / 100));
            srcBus.connect(dl);
            dl.connect(damp);
            damp.connect(fb);
            fb.connect(dl);
            damp.connect(hpFilter);
            branch.delay = dl;
            branch.fb = fb;
            branch.damp = damp;
          } else if (def.kind === 'chorus') {
            const dl = ctx.createDelay(0.1);
            dl.delayTime.value = 0.018;
            const lfo = ctx.createOscillator();
            lfo.type = 'sine';
            lfo.frequency.value = Math.max(0.1, Math.min(8, slot.p[0]));
            const lfoDepth = ctx.createGain();
            lfoDepth.gain.value = 0.001 + (slot.p[1] / 100) * 0.008;
            lfo.connect(lfoDepth);
            lfoDepth.connect(dl.delayTime);
            lfo.start();
            srcBus.connect(dl);
            dl.connect(hpFilter);
            branch.delay = dl;
            branch.lfo = lfo;
            branch.lfoDepth = lfoDepth;
          } else if (def.kind === 'comp') {
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = Math.max(-60, Math.min(0, slot.p[0]));
            comp.ratio.value = Math.max(1, Math.min(20, slot.p[1]));
            comp.attack.value = Math.max(0.001, Math.min(0.5, slot.p[2] / 1000));
            comp.release.value = Math.max(0.01, Math.min(1.0, slot.p[3] / 1000));
            srcBus.connect(comp);
            comp.connect(hpFilter);
            branch.comp = comp;
          } else if (def.kind === 'eq4') {
            const f1 = ctx.createBiquadFilter();
            f1.type = 'lowshelf';
            f1.frequency.value = 120;
            const f2 = ctx.createBiquadFilter();
            f2.type = 'peaking';
            f2.frequency.value = 500;
            f2.Q.value = 1.2;
            const f3 = ctx.createBiquadFilter();
            f3.type = 'peaking';
            f3.frequency.value = 2800;
            f3.Q.value = 1.2;
            const f4 = ctx.createBiquadFilter();
            f4.type = 'highshelf';
            f4.frequency.value = 8000;
            const nodes = [f1, f2, f3, f4];
            nodes.forEach((n, idx) => {
              n.gain.value = Math.max(-15, Math.min(15, slot.p[idx]));
            });
            srcBus.connect(f1);
            f1.connect(f2);
            f2.connect(f3);
            f3.connect(f4);
            f4.connect(hpFilter);
            branch.eqNodes = nodes;
          } else if (def.kind === 'drive') {
            const ws = ctx.createWaveShaper();
            ws.curve = makeDriveCurve(slot.p[0]);
            const toneFilter = ctx.createBiquadFilter();
            toneFilter.type = 'lowpass';
            toneFilter.frequency.value = 1400 + (slot.p[1] / 100) * 12000;
            srcBus.connect(ws);
            ws.connect(toneFilter);
            toneFilter.connect(hpFilter);
            branch.shaper = ws;
            branch.toneFilter = toneFilter;
          } else {
            srcBus.connect(hpFilter);
          }

          hpFilter.connect(lpFilter);
          lpFilter.connect(bg);
          bg.connect(master);
          branches.push(branch);
        });
      });

      audioRef.current = { ctx, stream, master, branches };
      setAudioSource('mic');
      onNotify('FX Rack 2-Bus (FX1 / FX2): đang chạy MICRO thật');
    } catch {
      onNotify('Không thể mở thiết bị âm thanh / Micro');
    }
  };

  useEffect(() => {
    const iv = window.setInterval(() => {
      const real = audioEngine.getRmsPeakDb();
      const baseLevel = real ? real.level01 : 0;
      setMeters(() =>
        state.racks.flatMap((rack) => {
          const anySolo = rack.slots.some((s) => s.solo && s.on);
          return rack.slots.map((slot) => {
            if (!rack.on || !slot.on || (anySolo && !slot.solo) || state.muteFx || state.panic || slot.pluginId === 'empty' || slot.rev?.bypass) return 0;
            if (baseLevel <= 0.001) return 0;
            return Math.min(1, baseLevel * (rack.ret / 100) * (state.masterFx / 100));
          });
        })
      );
    }, 110);
    return () => window.clearInterval(iv);
  }, [state.racks, state.muteFx, state.panic, state.masterFx]);

  const activeRack = state.racks[state.activeRack];
  const activeSlot = activeRack.slots[state.activeSlot];
  const activeDef = getDef(activeSlot.pluginId);
  const accent = RACK_COLORS[state.activeRack];
  const curCh = state.chSends[state.selCh];

  const updateRack = (ri: RackIdx, fn: (r: FxBusState) => FxBusState) => {
    if (locked) return;
    setState((prev) => {
      const racks = [...prev.racks] as [FxBusState, FxBusState];
      racks[ri] = fn(racks[ri]);
      return { ...prev, racks };
    });
  };

  const updateSlot = (ri: RackIdx, si: number, fn: (s: FxSlot) => FxSlot) => {
    updateRack(ri, (r) => {
      const slots = [...r.slots] as FxBusState['slots'];
      slots[si] = fn(slots[si]);
      return { ...r, slots };
    });
  };

  const updateCh = (fn: (c: ChSend) => ChSend) => {
    if (locked) return;
    setState((prev) => ({
      ...prev,
      chSends: prev.chSends.map((c, idx) => (idx === prev.selCh ? fn(c) : c)),
    }));
  };

  const handleTap = () => {
    setTapFlash(true);
    window.setTimeout(() => setTapFlash(false), 120);
    const now = performance.now();
    const list = tapTimesRef.current.filter((t) => now - t < 2600);
    list.push(now);
    tapTimesRef.current = list.slice(-5);
    if (list.length >= 2) {
      const bpm = Math.round(Math.max(50, Math.min(200, 60000 / ((list[list.length - 1] - list[0]) / (list.length - 1)))));
      setState((p) => ({
        ...p,
        bpm,
        racks: p.racks.map((r) => ({
          ...r,
          slots: r.slots.map((s) =>
            s.sync && s.sync !== 'FREE' ? { ...s, p: [bpmSubdivToMs(bpm, s.sync), s.p[1], s.p[2], s.p[3]] } : s
          ) as FxBusState['slots'],
        })) as [FxBusState, FxBusState],
      }));
    }
  };

  const handleImportJson = () => {
    try {
      const obj = JSON.parse(importJsonText);
      const name = String(obj.name || 'Imported FX').slice(0, 32);
      const kind: FxKind = ['reverb', 'delay', 'echo', 'chorus', 'comp', 'eq31', 'eq4', 'drive'].includes(obj.kind) ? obj.kind : 'reverb';
      const item: FxCatalogItem = {
        id: `imp-${Date.now()}`,
        name,
        group: (GROUPS.includes(obj.group) ? obj.group : 'VANG') as FxGroup,
        kind,
        desc: String(obj.desc || 'Plugin nhập từ JSON'),
        accent: String(obj.accent || '#c084fc'),
        isImported: true,
        defaults: Array.isArray(obj.defaults) && obj.defaults.length === 4 ? (obj.defaults as [number, number, number, number]) : [2.4, 20, 35, 65],
        paramLabels: ['P1', 'P2', 'Mix', 'P4'],
        paramUnits: ['', '', '%', ''],
      };
      setState((p) => ({ ...p, importedPlugins: [...p.importedPlugins, item] }));
      const dspType: PluginDspType = kind === 'reverb' ? 'reverb' : kind === 'delay' || kind === 'echo' ? 'delay' : kind === 'comp' ? 'compressor' : kind === 'drive' ? 'saturation' : 'eq';
      const parameters: PluginParameter[] = [
        { key: 'p0', label: 'P1', value: item.defaults[0], min: 0, max: 100, step: 0.1, defaultValue: item.defaults[0], unit: '' },
        { key: 'p1', label: 'P2', value: item.defaults[1], min: 0, max: 100, step: 0.1, defaultValue: item.defaults[1], unit: '' },
      ];
      onAddPlugin({
        id: item.id, slot: plugins.length + 1, name, vendor: 'User JSON', version: '1.0', format: 'JSON_PRESET' as PluginFormat,
        dspType, category: item.group, enabled: true, mix: item.defaults[2], inputGain: 0, outputGain: 0, parameters, isExternal: true,
      });
      setImportOpen(false);
      onNotify(`Đã import plugin: ${name}`);
    } catch {
      onNotify('JSON không hợp lệ — kiểm tra lại cú pháp');
    }
  };

  const handleLoadIrFile = async (file: File) => {
    const a = audioRef.current;
    if (!a.ctx) return;
    try {
      const buf = await a.ctx.decodeAudioData(await file.arrayBuffer());
      const branch = a.branches[state.activeRack * 4 + state.activeSlot];
      if (branch?.convolver) branch.convolver.buffer = buf;
    } catch {
      onNotify('File IR không thể giải mã bằng Web Audio');
    }
  };

  const saveCurrentAsPreset = () => {
    const nm = saveName.trim() || `User ${state.savedPresets.length + 1}`;
    const snap: SavedPreset = { name: nm, bpm: state.bpm, masterFx: state.masterFx, racks: JSON.parse(JSON.stringify(state.racks)), chSends: JSON.parse(JSON.stringify(state.chSends)) };
    setState((p) => ({
      ...p,
      presetName: nm,
      savedPresets: [...p.savedPresets.filter((x) => x.name !== nm), snap],
    }));
    setSaveOpen(false);
    setSaveName('');
    onNotify(`Đã lưu preset: ${nm}`);
  };

  const loadPresetObj = (pr: SavedPreset) => {
    setState((p) => ({
      ...p,
      presetName: pr.name,
      bpm: pr.bpm,
      masterFx: pr.masterFx,
      racks: JSON.parse(JSON.stringify(pr.racks)),
      chSends: JSON.parse(JSON.stringify(pr.chSends)),
    }));
    setPresetOpen(false);
    onNotify(`Đã nạp preset: ${pr.name}`);
  };

  const renderNonReverbVisualizer = () => {
    if (activeDef.kind === 'eq31') {
      const bands = activeSlot.eq31 ?? Array(31).fill(0);
      return (
        <div className="bg-[#090d12] rounded border border-white/10 p-1.5 flex flex-col gap-1">
          <div className="flex justify-between text-[9.5px] font-mono-tech text-cyan-300">
            <span>31-BAND GRAPHIC EQ (±15 dB · đúp reset 0 dB)</span>
            <button
              type="button"
              onClick={() => updateSlot(state.activeRack, state.activeSlot, (s) => ({ ...s, eq31: Array(31).fill(0) }))}
              className="px-1.5 py-0.5 rounded border border-white/15 text-[8.5px] text-white/75 hover:border-cyan-400 cursor-pointer"
            >
              FLAT
            </button>
          </div>
          <div className="grid grid-cols-[repeat(31,minmax(0,1fr))] gap-[2px] h-[86px] items-end">
            {bands.map((db, idx) => (
              <div
                key={idx}
                className="relative h-full bg-white/[0.04] rounded-sm cursor-ns-resize touch-none flex items-center"
                title={`${EQ31_FREQS[idx]} Hz: ${db.toFixed(1)} dB`}
                onDoubleClick={() =>
                  updateSlot(state.activeRack, state.activeSlot, (s) => {
                    const next = [...(s.eq31 ?? Array(31).fill(0))];
                    next[idx] = 0;
                    return { ...s, eq31: next };
                  })
                }
                onPointerDown={(e) => {
                  const el = e.currentTarget;
                  el.setPointerCapture(e.pointerId);
                  const rect = el.getBoundingClientRect();
                  const apply = (cy: number) => {
                    const n = Math.max(0, Math.min(1, (rect.bottom - cy) / Math.max(1, rect.height)));
                    const v = Number((-15 + n * 30).toFixed(1));
                    updateSlot(state.activeRack, state.activeSlot, (s) => {
                      const next = [...(s.eq31 ?? Array(31).fill(0))];
                      next[idx] = v;
                      return { ...s, eq31: next };
                    });
                  };
                  apply(e.clientY);
                  const mv = (ev: PointerEvent) => apply(ev.clientY);
                  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
                  window.addEventListener('pointermove', mv);
                  window.addEventListener('pointerup', up);
                }}
              >
                <div
                  className="absolute left-0 right-0 rounded-sm"
                  style={{
                    background: db >= 0 ? '#22d3ee' : '#f59a23',
                    bottom: db >= 0 ? '50%' : `${50 + (db / 30) * 100}%`,
                    height: `${Math.max(3, (Math.abs(db) / 30) * 100)}%`,
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      );
    }

    const activeDelayMs = activeSlot.sync && activeSlot.sync !== 'FREE' ? bpmSubdivToMs(state.bpm, activeSlot.sync) : activeSlot.p[0];

    return (
      <svg viewBox="0 0 360 76" className="w-full h-[76px] rounded bg-[#090d12] border border-white/10">
        <line x1="0" y1="38" x2="360" y2="38" stroke="rgba(255,255,255,0.08)" />
        <line x1="0" y1="19" x2="360" y2="19" stroke="rgba(255,255,255,0.04)" />
        <line x1="0" y1="57" x2="360" y2="57" stroke="rgba(255,255,255,0.04)" />
        {(activeDef.kind === 'delay' || activeDef.kind === 'echo') &&
          Array.from({ length: 10 }).map((_, i) => {
            const spacing = Math.max(18, Math.min(34, activeDelayMs / 15));
            const x = 18 + i * spacing;
            const h = 58 * Math.pow(Math.max(0.22, activeSlot.p[1] / 100), i);
            const isPingPong = activeDef.id === 'pingpong-delay';
            const barY = isPingPong ? (i % 2 === 0 ? 38 - h / 2 : 38) : 68 - h;
            const barH = isPingPong ? h / 2 : h;
            return (
              <g key={i}>
                <rect x={x} y={barY} width="10" height={Math.max(2, barH)} rx="2" fill={isPingPong && i % 2 === 1 ? '#22d3ee' : activeDef.accent} opacity={Math.max(0.18, 1 - i * 0.085)} />
                {isPingPong && <text x={x + 5} y={10} fill="rgba(255,255,255,0.45)" fontSize="6" textAnchor="middle">{i % 2 === 0 ? 'L' : 'R'}</text>}
              </g>
            );
          })}
        {activeDef.kind === 'comp' && (
          <>
            <line x1="20" y1="68" x2="340" y2="10" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
            <path
              d={`M 20 68 L ${Math.max(80, Math.min(260, 20 + ((activeSlot.p[0] + 48) / 48) * 240))} ${Math.max(16, Math.min(60, 68 - ((activeSlot.p[0] + 48) / 48) * 48))} L 340 ${Math.max(10, 44 - (28 / Math.max(1, activeSlot.p[1])))}`}
              fill="none"
              stroke={activeDef.accent}
              strokeWidth="2.8"
            />
          </>
        )}
        {activeDef.kind === 'chorus' && (
          <>
            <path
              d={`M0 38 ${Array.from({ length: 6 }, (_, i) => `Q ${i * 60 + 15} ${38 - (activeSlot.p[1] / 100) * 28} ${i * 60 + 30} 38 T ${i * 60 + 60} 38`).join(' ')}`}
              fill="none"
              stroke={activeDef.accent}
              strokeWidth="2.3"
            />
            <path
              d={`M0 38 ${Array.from({ length: 6 }, (_, i) => `Q ${i * 60 + 15} ${38 + (activeSlot.p[1] / 100) * 26} ${i * 60 + 30} 38 T ${i * 60 + 60} 38`).join(' ')}`}
              fill="none"
              stroke="#22d3ee"
              strokeWidth="1.5"
              opacity="0.72"
            />
          </>
        )}
        {(activeDef.kind === 'eq4' || activeDef.kind === 'drive') && (
          <>
            <path
              d={`M 0 ${38 - activeSlot.p[0] * 1.4} C 90 ${38 - activeSlot.p[1] * 1.4}, 210 ${38 - activeSlot.p[2] * 1.4}, 360 ${38 - activeSlot.p[3] * 1.4}`}
              fill="none"
              stroke={activeDef.accent}
              strokeWidth="2.8"
            />
            {activeDef.kind === 'eq4' &&
              [25, 115, 225, 330].map((cx, i) => (
                <circle key={i} cx={cx} cy={Math.max(8, Math.min(68, 38 - activeSlot.p[i] * 1.4))} r="4" fill="#fff" stroke={activeDef.accent} strokeWidth="2" />
              ))}
          </>
        )}
      </svg>
    );
  };

  return (
    <div className="rounded-md bg-[#07090c] border border-slate-700/70 text-slate-100 flex flex-col gap-1.5 p-1.5">
      {/* Top 4-Bus FX Header */}
      <div className="flex flex-wrap items-center justify-between gap-1 bg-[#10141a] border border-white/10 rounded-md px-2 py-1">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-display text-[11px] font-black tracking-wider text-white mr-0.5">
            FX RACK <span style={{ color: accent }}>FX{state.activeRack + 1}</span>
          </span>
          {([0, 1] as RackIdx[]).map((r) => {
            const bus = state.racks[r];
            const col = RACK_COLORS[r];
            const isActive = state.activeRack === r;
            return (
              <button
                key={r}
                type="button"
                onClick={() => setState((p) => ({ ...p, activeRack: r }))}
                className="px-2 py-0.5 rounded text-[9.5px] font-black border cursor-pointer flex items-center gap-1"
                style={
                  isActive
                    ? { borderColor: col, background: `${col}2e`, color: '#fff' }
                    : { borderColor: 'rgba(255,255,255,0.14)', color: bus.on ? '#cbd5e1' : '#475569' }
                }
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: bus.on ? '#32d583' : '#475569' }} />
                FX{r + 1}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => updateRack(state.activeRack, (r) => ({ ...r, on: !r.on }))}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-black border cursor-pointer ${
              activeRack.on ? 'border-[#32d583] bg-[#32d583]/20 text-[#32d583]' : 'border-white/15 text-white/50'
            }`}
          >
            <Power className="w-2.5 h-2.5" /> {activeRack.on ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => !locked && setPickerTarget({ rack: state.activeRack, slot: state.activeSlot })}
            className="px-1.5 py-0.5 rounded border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 text-[9px] font-bold cursor-pointer"
          >
            CHỌN FX
          </button>
          <button
            type="button"
            onClick={() => {
              setCopiedSlot(JSON.parse(JSON.stringify(activeSlot)));
              onNotify(`Đã copy ${activeDef.name}`);
            }}
            title="Copy slot hiện tại"
            className="p-1 rounded border border-white/15 bg-black/40 text-white/75 hover:border-cyan-400 cursor-pointer"
          >
            <Copy className="w-3 h-3" />
          </button>
          {copiedSlot && (
            <button
              type="button"
              onClick={() => {
                updateSlot(state.activeRack, state.activeSlot, () => JSON.parse(JSON.stringify(copiedSlot)));
                onNotify(`Đã dán vào FX${state.activeRack + 1}·${state.activeSlot + 1}`);
              }}
              title="Dán vào slot hiện tại"
              className="p-1 rounded border border-emerald-400/60 bg-emerald-500/15 text-emerald-300 cursor-pointer"
            >
              <ClipboardPaste className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-purple-500/40 bg-purple-500/10 text-purple-200 text-[9px] font-bold cursor-pointer"
          >
            <FolderPlus className="w-2.5 h-2.5" /> IMPORT
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setPresetOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-white/15 bg-black/40 text-[9.5px] font-bold cursor-pointer"
            >
              {state.presetName} <ChevronDown className="w-2.5 h-2.5" />
            </button>
            {presetOpen && (
              <div className="absolute left-0 top-full mt-1 z-40 w-52 rounded border border-white/15 bg-[#12161d] shadow-2xl overflow-hidden">
                {[...FACTORY_PRESETS, ...state.savedPresets].map((pr) => (
                  <button
                    key={pr.name}
                    type="button"
                    onClick={() => loadPresetObj(pr)}
                    className="w-full px-2.5 py-1.5 text-left text-[10px] font-semibold hover:bg-white/10 cursor-pointer flex justify-between"
                  >
                    <span className="truncate">{pr.name}</span>
                    <span className="text-[8.5px] text-white/40">{pr.bpm} BPM</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSaveOpen(true)}
            className="p-1 rounded border border-white/15 bg-black/40 text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
            title="Lưu preset"
          >
            <Save className="w-3 h-3" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => (audioSource === 'mic' ? stopAudio() : startAudio())}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold cursor-pointer ${
              audioSource === 'mic' ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300' : 'border-white/15 text-white/65'
            }`}
          >
            <Mic className="w-2.5 h-2.5" /> {audioSource === 'mic' ? 'MIC LIVE' : 'MIC'}
          </button>
          <button
            type="button"
            onClick={handleTap}
            className={`px-1.5 py-0.5 rounded border text-[9px] font-mono-tech font-black cursor-pointer ${
              tapFlash ? 'border-amber-300 bg-amber-400 text-black' : 'border-white/15 text-amber-300'
            }`}
          >
            TAP {state.bpm}
          </button>
          <button
            type="button"
            onClick={() => setState((p) => ({ ...p, muteFx: !p.muteFx }))}
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[9px] font-black cursor-pointer ${
              state.muteFx ? 'border-red-400 bg-red-600 text-white' : 'border-white/15 text-white/70'
            }`}
          >
            <VolumeX className="w-2.5 h-2.5" /> MUTE
          </button>
          <button
            type="button"
            onClick={() => {
              setState((p) => ({ ...p, panic: !p.panic }));
              onNotify(!state.panic ? 'PANIC: Đã ngắt toàn bộ FX output' : 'Đã mở lại FX output');
            }}
            className={`px-1.5 py-0.5 rounded border text-[9px] font-black cursor-pointer ${
              state.panic ? 'border-red-300 bg-red-600 text-white animate-pulse' : 'border-red-500/60 bg-red-500/15 text-red-300'
            }`}
          >
            {state.panic ? 'UNPANIC' : 'PANIC'}
          </button>
          <button
            type="button"
            onClick={() => setLocked((v) => !v)}
            className={`p-1 rounded border cursor-pointer ${
              locked ? 'border-amber-400 bg-amber-500/20 text-amber-300' : 'border-white/15 text-white/70'
            }`}
            title={locked ? 'Mở khoá màn hình' : 'Khoá màn hình tránh chạm nhầm'}
          >
            {locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Bus Return Routing & Filter Strip + 4 Parallel Slots */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-1.5">
        <div className="grid grid-cols-4 gap-1">
          {activeRack.slots.map((s, si) => {
            const def = getDef(s.pluginId);
            const sel = state.activeSlot === si;
            const m = meters[state.activeRack * 4 + si] ?? 0;
            return (
              <button
                key={si}
                type="button"
                onClick={() => setState((p) => ({ ...p, activeSlot: si }))}
                className="rounded border px-1.5 py-1 text-left transition-all cursor-pointer flex flex-col gap-0.5"
                style={{
                  borderColor: sel ? accent : 'rgba(255,255,255,0.1)',
                  background: sel ? '#161d26' : '#0e1318',
                }}
              >
                <div className="flex items-center justify-between text-[8.5px] font-mono-tech">
                  <span style={{ color: s.on ? '#32d583' : '#64748b' }}>S{si + 1} · {s.on ? 'ON' : 'OFF'}</span>
                  <span className="text-white/50">{Math.round(s.mix)}%</span>
                </div>
                <div className="truncate text-[10px] font-black text-white">{def.name}</div>
                <div className="h-1 w-full rounded-full bg-black overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${m * 100}%`, backgroundColor: def.accent }} />
                </div>
              </button>
            );
          })}
        </div>

        {/* FX Bus Return Filter (HPF / LPF) & Destination Routing (MAIN / AUX / MON) */}
        <div className="rounded border border-white/10 bg-[#0e1318] px-2 py-1 flex flex-wrap items-center justify-between gap-2 text-[8.5px] font-mono-tech">
          <div className="flex items-center gap-1">
            <span className="text-white/50">RTN→</span>
            {(['main', 'aux', 'mon'] as const).map((dest) => {
              const onDest = activeRack.returnTo[dest];
              return (
                <button
                  key={dest}
                  type="button"
                  onClick={() =>
                    updateRack(state.activeRack, (r) => ({
                      ...r,
                      returnTo: { ...r.returnTo, [dest]: !r.returnTo[dest] },
                    }))
                  }
                  className={`px-1.5 py-0.5 rounded border font-black uppercase cursor-pointer ${
                    onDest ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300' : 'border-white/10 text-white/40'
                  }`}
                >
                  {dest}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 flex-1 min-w-[160px]">
            <label className="flex items-center gap-1 flex-1">
              <span className="text-amber-300">HP</span>
              <input
                type="range"
                min={20}
                max={1200}
                step={10}
                value={activeRack.hpHz}
                onChange={(e) => updateRack(state.activeRack, (r) => ({ ...r, hpHz: Number(e.target.value) }))}
                className="mini-range flex-1"
              />
              <span className="w-8 text-right text-white/75">{activeRack.hpHz}</span>
            </label>
            <label className="flex items-center gap-1 flex-1">
              <span className="text-cyan-300">LP</span>
              <input
                type="range"
                min={1800}
                max={20000}
                step={100}
                value={activeRack.lpHz}
                onChange={(e) => updateRack(state.activeRack, (r) => ({ ...r, lpHz: Number(e.target.value) }))}
                className="mini-range flex-1"
              />
              <span className="w-8 text-right text-white/75">{(activeRack.lpHz / 1000).toFixed(1)}k</span>
            </label>
          </div>
        </div>
      </div>

      {/* Main Plugin Faceplate: Full IQ SERIES Reverb V2 OR Non-Reverb DSP */}
      {activeDef.kind === 'reverb' ? (
        <ReverbFaceplate
          title={activeDef.name}
          rackIndex={state.activeRack}
          slotIndex={state.activeSlot}
          accent={accent}
          on={activeSlot.on}
          solo={activeSlot.solo}
          decay={activeSlot.p[0]}
          preDelay={activeSlot.p[1]}
          mix={activeSlot.mix}
          size={activeSlot.p[3]}
          rev={activeSlot.rev ?? defaultReverbV2(activeDef.name.split(' ')[0])}
          onToggleOn={() => updateSlot(state.activeRack, state.activeSlot, (s) => ({ ...s, on: !s.on }))}
          onToggleSolo={() => updateSlot(state.activeRack, state.activeSlot, (s) => ({ ...s, solo: !s.solo }))}
          onOpenPicker={() => !locked && setPickerTarget({ rack: state.activeRack, slot: state.activeSlot })}
          onReset={() => {
            const def = getDef(activeSlot.pluginId);
            updateSlot(state.activeRack, state.activeSlot, (s) => ({
              ...s, p: [...def.defaults], mix: def.defaults[2], rev: defaultReverbV2(def.name.split(' ')[0]),
            }));
          }}
          onChangeParams={(patch) =>
            updateSlot(state.activeRack, state.activeSlot, (s) => ({
              ...s,
              mix: patch.mix ?? s.mix,
              p: [patch.decay ?? s.p[0], patch.preDelay ?? s.p[1], patch.mix ?? s.p[2], patch.size ?? s.p[3]],
            }))
          }
          onChangeRev={(patch) =>
            updateSlot(state.activeRack, state.activeSlot, (s) => ({
              ...s,
              rev: { ...(s.rev ?? defaultReverbV2()), ...patch },
            }))
          }
          onLoadIrFile={handleLoadIrFile}
          onNotify={onNotify}
        />
      ) : (
        <div className="rounded-lg border border-white/10 bg-[#10141a] p-2 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="text-[11px] font-black text-white flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ background: activeDef.accent }} />
              {activeDef.name}
              <span className="text-[9.5px] font-mono-tech text-white/50">{activeDef.desc}</span>
            </div>
            <div className="flex items-center gap-1">
              {(activeDef.kind === 'delay' || activeDef.kind === 'echo') && (
                <div className="flex rounded border border-white/15 overflow-hidden mr-1">
                  {TEMPO_SUBDIVS.map((sub) => {
                    const active = (activeSlot.sync ?? 'FREE') === sub.key;
                    return (
                      <button
                        key={sub.key}
                        type="button"
                        onClick={() => {
                          const ms = sub.key === 'FREE' ? activeSlot.p[0] : bpmSubdivToMs(state.bpm, sub.key);
                          updateSlot(state.activeRack, state.activeSlot, (s) => ({
                            ...s,
                            sync: sub.key,
                            p: [ms, s.p[1], s.p[2], s.p[3]],
                          }));
                        }}
                        className={`px-1.5 py-0.5 text-[8.5px] font-mono-tech font-bold cursor-pointer ${
                          active ? 'bg-amber-400 text-black' : 'bg-black/40 text-white/60 hover:text-white'
                        }`}
                      >
                        {sub.key}
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  const def = getDef(activeSlot.pluginId);
                  updateSlot(state.activeRack, state.activeSlot, (s) => ({ ...s, p: [...def.defaults], mix: def.defaults[2], sync: 'FREE' }));
                }}
                className="p-1 rounded border border-white/15 text-white/70 hover:text-white cursor-pointer"
                title="Reset thông số"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => updateSlot(state.activeRack, state.activeSlot, (s) => ({ ...s, on: !s.on }))}
                className={`px-2 py-0.5 rounded border text-[9.5px] font-black cursor-pointer ${
                  activeSlot.on ? 'border-[#32d583] bg-[#32d583] text-black' : 'border-white/15 text-white/60'
                }`}
              >
                {activeSlot.on ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => updateSlot(state.activeRack, state.activeSlot, (s) => ({ ...s, solo: !s.solo }))}
                className={`px-2 py-0.5 rounded border text-[9.5px] font-black cursor-pointer ${
                  activeSlot.solo ? 'border-[#f5b53f] bg-[#f5b53f] text-black' : 'border-white/15 text-white/60'
                }`}
              >
                SOLO
              </button>
            </div>
          </div>

          {renderNonReverbVisualizer()}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {activeDef.paramLabels.map((lbl, idx) => (
              <div key={lbl} className="bg-black/40 border border-white/10 rounded p-1.5">
                <div className="flex justify-between text-[9px] font-mono-tech mb-0.5">
                  <span className="text-white/70">{lbl}</span>
                  <span style={{ color: activeDef.accent }}>
                    {activeSlot.p[idx].toFixed(activeDef.paramUnits[idx] === 'ms' ? 0 : 1)} {activeDef.paramUnits[idx]}
                  </span>
                </div>
                <input
                  type="range"
                  min={activeDef.kind === 'comp' && idx === 0 ? -48 : activeDef.kind === 'eq4' ? -15 : activeDef.kind === 'chorus' && idx === 0 ? 0.1 : 0}
                  max={
                    (activeDef.kind === 'delay' || activeDef.kind === 'echo') && idx === 0
                      ? 1200
                      : activeDef.kind === 'eq4'
                        ? 15
                        : activeDef.kind === 'chorus' && idx === 0
                          ? 8
                          : activeDef.kind === 'comp' && idx === 1
                            ? 20
                            : activeDef.kind === 'comp' && idx === 3
                              ? 600
                              : 100
                  }
                  step={activeDef.kind === 'chorus' && idx === 0 ? 0.1 : 0.5}
                  value={activeSlot.p[idx]}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateSlot(state.activeRack, state.activeSlot, (s) => {
                      const p = [...s.p] as [number, number, number, number];
                      p[idx] = v;
                      return {
                        ...s,
                        p,
                        ...(idx === 0 && (activeDef.kind === 'delay' || activeDef.kind === 'echo') ? { sync: 'FREE' } : {}),
                        ...(idx === 2 && activeDef.kind !== 'comp' && activeDef.kind !== 'eq4' ? { mix: v } : {}),
                      };
                    });
                  }}
                  className="mini-range w-full"
                />
              </div>
            ))}
            <div className="bg-black/40 border border-white/10 rounded p-1.5">
              <div className="flex justify-between text-[9px] font-mono-tech mb-0.5">
                <span className="text-white/70">DRY/WET</span>
                <span className="text-white font-bold">{Math.round(activeSlot.mix)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={activeSlot.mix}
                onChange={(e) => updateSlot(state.activeRack, state.activeSlot, (s) => ({ ...s, mix: Number(e.target.value) }))}
                className="mini-range w-full"
              />
            </div>
          </div>
        </div>
      )}

      {/* Compact 2-Bus SEND FX1–FX2 & RETURN Console Strip (18 Channels) */}
      <div className="rounded-lg border border-white/10 bg-[#0d1218] p-2 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
            {Array.from({ length: 18 }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setState((p) => ({ ...p, selCh: i }))}
                className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono-tech font-black border cursor-pointer shrink-0 ${
                  state.selCh === i
                    ? 'border-[#22d3ee] bg-[#22d3ee]/20 text-white'
                    : 'border-white/10 bg-black/40 text-white/55 hover:text-white'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 text-[9px] font-mono-tech shrink-0">
            <span className="text-white/55">CH{state.selCh + 1}:</span>
            <input
              type="range"
              min={0}
              max={100}
              value={curCh.fader}
              onChange={(e) => updateCh((c) => ({ ...c, fader: Number(e.target.value) }))}
              className="mini-range w-20"
            />
            <span className="text-cyan-300 font-bold w-12 text-right">{pctToDb(curCh.fader)}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          {([0, 1] as RackIdx[]).map((r) => {
            const col = RACK_COLORS[r];
            return (
              <div key={r} className="rounded border border-white/10 bg-black/40 p-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[9px] font-black">
                  <button
                    type="button"
                    onClick={() =>
                      updateCh((c) => {
                        const on = [...c.on] as ChSend['on'];
                        on[r] = !on[r];
                        return { ...c, on };
                      })
                    }
                    className="flex items-center gap-1 cursor-pointer"
                    style={{ color: curCh.on[r] ? col : '#64748b' }}
                  >
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: curCh.on[r] ? '#32d583' : '#475569' }} />
                    FX{r + 1}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateCh((c) => {
                        const pre = [...c.pre] as ChSend['pre'];
                        pre[r] = !pre[r];
                        return { ...c, pre };
                      })
                    }
                    className={`px-1 py-0 rounded border text-[7.5px] font-black cursor-pointer ${
                      curCh.pre[r] ? 'border-[#f5b53f] bg-[#f5b53f]/20 text-[#f5b53f]' : 'border-white/15 text-white/55'
                    }`}
                  >
                    {curCh.pre[r] ? 'PRE' : 'POST'}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={curCh.send[r]}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updateCh((c) => {
                      const send = [...c.send] as ChSend['send'];
                      send[r] = v;
                      return { ...c, send };
                    });
                  }}
                  className="send-range w-full"
                  style={{ color: col }}
                />
                <div className="flex justify-between text-[8px] font-mono-tech text-white/65">
                  <span>{pctToDb(curCh.send[r])}</span>
                  <span>RTN {state.racks[r].ret}%</span>
                </div>
              </div>
            );
          })}

          <div className="col-span-2 lg:col-span-1 rounded border border-white/10 bg-black/40 p-1.5 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between text-[9px] font-mono-tech">
              <span className="font-black text-emerald-300">MASTER</span>
              <span className="font-bold text-white">{pctToDb(state.masterFx)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={state.masterFx}
              onChange={(e) => !locked && setState((p) => ({ ...p, masterFx: Number(e.target.value) }))}
              className="send-range w-full"
              style={{ color: '#32d583' }}
            />
            <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
              {state.scenes.slice(0, 6).map((sc, i) => (
                <button
                  key={i}
                  type="button"
                  title={sc ? `Nạp Scene ${i + 1} (nhấp đúp xoá)` : `Lưu Scene ${i + 1}`}
                  onClick={() => {
                    if (locked) return;
                    if (sc) {
                      loadPresetObj(sc);
                    } else {
                      const snap: SavedPreset = { name: `Scene ${i + 1}`, bpm: state.bpm, masterFx: state.masterFx, racks: JSON.parse(JSON.stringify(state.racks)), chSends: JSON.parse(JSON.stringify(state.chSends)) };
                      setState((p) => { const scenes = [...p.scenes]; scenes[i] = snap; return { ...p, scenes }; });
                      onNotify(`Đã lưu Scene ${i + 1}`);
                    }
                  }}
                  onDoubleClick={() => {
                    if (locked || !sc) return;
                    setState((p) => { const scenes = [...p.scenes]; scenes[i] = null; return { ...p, scenes }; });
                    onNotify(`Đã xoá Scene ${i + 1}`);
                  }}
                  className={`px-1 py-0.5 rounded border text-[7.5px] font-mono-tech font-bold cursor-pointer ${
                    sc ? 'border-amber-400/70 bg-amber-500/20 text-amber-200' : 'border-white/10 text-white/40'
                  }`}
                >
                  S{i + 1}
                </button>
              ))}
              <button
                type="button"
                onClick={() => { if (!locked) { setState(buildDefaultState()); onNotify('Đã đặt lại FX về mặc định'); } }}
                title="Đặt lại mặc định"
                className="ml-auto p-0.5 rounded border border-white/15 text-white/75 hover:border-cyan-400 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-2.5 h-2.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modal: Plugin Picker */}
      {pickerTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setPickerTarget(null)}>
          <div className="w-full max-w-xl rounded-xl border border-white/15 bg-[#0f141b] p-4 space-y-3 max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-black text-white">Chọn hiệu ứng cho FX{pickerTarget.rack + 1} · Bộ {pickerTarget.slot + 1}</h3>
              <button type="button" onClick={() => setPickerTarget(null)} className="p-1 text-white/70 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} placeholder="Tìm plugin..." className="w-full rounded-lg border border-white/15 bg-black pl-9 pr-3 py-1.5 text-xs text-white outline-none focus:border-cyan-400" />
            </div>
            <div className="overflow-y-auto space-y-2 pr-1">
              {GROUPS.map((g) => {
                const q = pickerSearch.trim().toLowerCase();
                const items = fullCatalog.filter((c) => c.group === g && (!q || c.name.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)));
                if (!items.length) return null;
                return (
                  <div key={g}>
                    <div className="text-[9.5px] font-black tracking-widest text-cyan-300/80 mb-1">{g}</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {items.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => {
                            updateSlot(pickerTarget.rack, pickerTarget.slot, () => ({
                              pluginId: it.id,
                              on: it.id !== 'empty',
                              solo: false,
                              mix: it.defaults[2] || 50,
                              p: [...it.defaults],
                              sync: it.kind === 'delay' || it.kind === 'echo' ? 'FREE' : undefined,
                              eq31: it.kind === 'eq31' ? Array(31).fill(0) : undefined,
                              rev: it.kind === 'reverb' ? defaultReverbV2(it.name.split(' ')[0]) : undefined,
                            }));
                            setPickerTarget(null);
                            onNotify(`Gắn ${it.name} vào FX${pickerTarget.rack + 1}·${pickerTarget.slot + 1}`);
                          }}
                          className="rounded-lg border border-white/10 bg-black/50 p-2 text-left hover:border-cyan-400 cursor-pointer"
                        >
                          <div className="text-[11px] font-black text-white truncate flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: it.accent }} />
                            {it.name}
                          </div>
                          <div className="text-[9px] text-white/50 truncate">{it.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Import JSON / Quick Create */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setImportOpen(false)}>
          <div className="w-full max-w-lg rounded-xl border border-purple-400/40 bg-[#0f141b] p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-black text-white">Import / Tạo Plugin rời</h3>
              <button type="button" onClick={() => setImportOpen(false)} className="p-1 text-white/70 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <textarea rows={6} value={importJsonText} onChange={(e) => setImportJsonText(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black p-2.5 font-mono-tech text-[11px] text-emerald-300 outline-none focus:border-purple-400" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setImportJsonText(SAMPLE_IMPORT_JSON)} className="flex-1 py-1.5 rounded border border-purple-400/50 text-purple-200 text-xs font-bold cursor-pointer">MẪU JSON</button>
              <button type="button" onClick={handleImportJson} className="flex-1 py-1.5 rounded bg-gradient-to-r from-purple-500 to-cyan-400 text-black text-xs font-black cursor-pointer">IMPORT PLUGIN</button>
            </div>
            <div className="border-t border-white/10 pt-2.5 flex gap-2">
              <input value={quickName} onChange={(e) => setQuickName(e.target.value)} placeholder="Tên tạo nhanh..." className="flex-1 rounded border border-white/15 bg-black px-2.5 py-1 text-xs text-white" />
              <select value={quickKind} onChange={(e) => setQuickKind(e.target.value as FxKind)} className="rounded border border-white/15 bg-black px-2 py-1 text-xs text-white">
                {(['reverb', 'delay', 'echo', 'chorus', 'comp', 'eq4', 'drive'] as FxKind[]).map((k) => (
                  <option key={k} value={k}>{k.toUpperCase()}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!quickName.trim()) return;
                  const item: FxCatalogItem = { id: `q-${Date.now()}`, name: quickName.trim(), group: quickKind === 'reverb' ? 'VANG' : 'KHÁC', kind: quickKind, desc: 'Tạo nhanh', accent: '#c084fc', isImported: true, defaults: [2.2, 20, 35, 60], paramLabels: ['P1', 'P2', 'Mix', 'P4'], paramUnits: ['', '', '%', ''] };
                  setState((p) => ({ ...p, importedPlugins: [...p.importedPlugins, item] }));
                  setQuickName('');
                  onNotify(`Đã tạo plugin: ${item.name}`);
                }}
                className="px-3 py-1 rounded bg-emerald-500 text-black text-xs font-black cursor-pointer"
              >
                TẠO
              </button>
            </div>
            {state.importedPlugins.length > 0 && (
              <div className="max-h-24 overflow-y-auto space-y-1">
                {state.importedPlugins.map((ip) => (
                  <div key={ip.id} className="flex items-center justify-between bg-black/40 rounded px-2 py-1 text-[10.5px]">
                    <span className="truncate font-bold text-white">{ip.name} ({ip.kind})</span>
                    <button type="button" onClick={() => setState((p) => ({ ...p, importedPlugins: p.importedPlugins.filter((x) => x.id !== ip.id) }))} className="text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Save Preset */}
      {saveOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setSaveOpen(false)}>
          <div className="w-full max-w-sm rounded-xl border border-white/15 bg-[#0f141b] p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-sm font-black text-white">Lưu Preset FX1–FX2</h3>
            <input value={saveName} onChange={(e) => setSaveName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveCurrentAsPreset()} placeholder={`User ${state.savedPresets.length + 1}`} className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setSaveOpen(false)} className="flex-1 py-1.5 rounded border border-white/15 text-xs font-bold text-white/70 cursor-pointer">HUỶ</button>
              <button type="button" onClick={saveCurrentAsPreset} className="flex-1 py-1.5 rounded bg-emerald-500 text-black text-xs font-black cursor-pointer">SAVE</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
