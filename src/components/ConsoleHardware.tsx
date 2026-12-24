import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link2, SlidersHorizontal, X } from 'lucide-react';
import { BankKey, ChannelStrip } from '../types/console';
import { audioEngine } from '../utils/audioEngine';

export interface ConsoleHardwareProps {
  activeBank: BankKey;
  onSelectBank: (bank: BankKey) => void;
  channels: ChannelStrip[];
  onToggleSelect: (id: string) => void;
  onToggleSolo: (id: string) => void;
  onToggleMute: (id: string) => void;
  onToggleLink: (id: string) => void;
  onUpdateChannel: (id: string, patch: Partial<ChannelStrip>, usedColor?: string) => void;
  onChangeFader: (id: string, value: number) => void;
  recentColors: string[];
  masterFader: number;
  onChangeMasterFader: (value: number) => void;
  masterSelected: boolean;
  onToggleMasterSelect: () => void;
  masterSolo: boolean;
  onToggleMasterSolo: () => void;
  masterMuted: boolean;
  onToggleMasterMute: () => void;
  activePad: number;
  onSelectPad: (pad: number) => void;
  allMuted: boolean;
  onToggleAllMute: () => void;
  onTriggerScene: () => void;
  engineEnabled: boolean;
  onSelectChannelNumber?: (chNumber: number) => void;
  locked?: boolean;
  lockMessage?: string;
  onLocalStripChange?: (
    id: string,
    patch: { db?: number; mute?: boolean; solo?: boolean; name?: string; color?: string; label?: string }
  ) => void;
  remoteStripUpdate?: {
    seq: number;
    id: string;
    patch: { db?: number; mute?: boolean; solo?: boolean; name?: string; color?: string; label?: string };
  } | null;
  onExposeSnapshot?: (
    fn: () => Record<string, { db: number; mute: boolean; solo: boolean; name?: string; color?: string; label?: string }>
  ) => void;
}

type LayerKey = 'CH 1-10' | 'CH 11-18 + USB' | 'BUS' | 'AUX' | 'MON' | 'MATRIX';

interface NotchCut {
  id: number;
  freq: number;
  gain: number;
}

interface MixerStrip {
  id: string;
  label: string;
  name: string;
  sub: string;
  color: string;
  kind: 'in' | 'usb' | 'fx' | 'drive' | 'main';
  db: number; // -60 .. +10
  gain: number; // 0 .. 60
  pan: number; // -50 .. +50
  phantom: boolean;
  cmp: boolean;
  gate: boolean;
  linkStereo: boolean;
  solo: boolean;
  mute: boolean;
  hpfOn: boolean;
  hpfFreq: number;
  eq: [number, number, number, number];
  eqFreq: [number, number, number, number];
  eqQ: [number, number, number, number];
  gateTh: number;
  compTh: number;
  compRatio: number;
  compAttack: number;
  compRelease: number;
  busSends: [number, number, number, number, number, number];
  fxSends: [number, number];
  fxDecay: number;
  fxDelayMs: number;
  fxFeedback: number;
  xFreq: number;
  slope: 12 | 24 | 48;
  delay: number;
  limiter: number;
  autoFb: boolean;
  cuts: NotchCut[];
}

interface AuxSendStrip {
  id: string;
  name: string;
  color: string;
  level: number;
  pan: number;
  mute: boolean;
  pre: boolean;
  linked: boolean;
  source: string;
}

interface MonState {
  source: string;
  level: number;
  dim: boolean;
  mute: boolean;
  buses?: AuxSendStrip[];
}

const STORAGE_KEY = 'htnprox_mixer18_v3';
const LAYERS: LayerKey[] = ['CH 1-10', 'CH 11-18 + USB', 'BUS', 'AUX', 'MON', 'MATRIX'];
const PALETTE = [
  '#e11d48', '#dc2626', '#ea580c', '#d97706', '#ca8a04', '#65a30d', '#16a34a', '#0d9488',
  '#0891b2', '#0284c7', '#2563eb', '#7c3aed', '#9333ea', '#c026d3', '#db2777', '#334155',
];
const SOURCES = [
  ...Array.from({ length: 18 }, (_, i) => `INPUT ${String(i + 1).padStart(2, '0')}`),
  'USB L',
  'USB R',
  'RETURN',
];
const MON_SOURCES = ['MAIN LR', 'BUS 1', 'BUS 2', 'BUS 3', 'BUS 4', 'BUS 5', 'BUS 6', 'MTX 1', 'MTX 2', 'MTX 3', 'MTX 4'];
const MATRIX_SOURCES = ['MAIN LR', 'BUS 1', 'BUS 2', 'BUS 3', 'BUS 4', 'BUS 5', 'BUS 6'];

function mkStrip(
  id: string,
  label: string,
  name: string,
  color: string,
  db: number,
  kind: MixerStrip['kind'] = 'in',
  overrides: Partial<MixerStrip> = {}
): MixerStrip {
  return {
    id,
    label,
    name,
    sub:
      kind === 'in'
        ? `INPUT ${label.replace('CH', '').padStart(2, '0')}`
        : kind === 'usb'
          ? label
          : kind === 'drive'
            ? 'X-OVER'
            : kind === 'fx'
              ? 'FX RTN'
              : 'MAIN OUT',
    color,
    kind,
    db,
    gain: 30,
    pan: 0,
    phantom: false,
    cmp: kind === 'in',
    gate: false,
    linkStereo: false,
    solo: false,
    mute: false,
    hpfOn: false,
    hpfFreq: 80,
    eq: [0, 0, 0, 0],
    eqFreq: [100, 400, 2200, 8000],
    eqQ: [1.0, 1.4, 1.4, 0.9],
    gateTh: -38,
    compTh: -18,
    compRatio: 3.5,
    compAttack: 12,
    compRelease: 160,
    busSends: [-60, -60, -60, -60, -60, -60],
    fxSends: [-24, -30],
    fxDecay: 2.4,
    fxDelayMs: 360,
    fxFeedback: 35,
    xFreq: 120,
    slope: 24,
    delay: 0,
    limiter: -6,
    autoFb: false,
    cuts: [],
    ...overrides,
  };
}

function defaultStrips(): MixerStrip[] {
  return [
    mkStrip('ch1', 'CH1', 'VOCAL 1', '#e11d48', -4, 'in', { phantom: true, gain: 42, hpfOn: true, hpfFreq: 100, eq: [0, -2, 3, 2], fxSends: [-14, -20], busSends: [-10, -10, -60, -60, -60, -60] }),
    mkStrip('ch2', 'CH2', 'KICK', '#ea580c', -6, 'in', { gate: true, gain: 32, eq: [4, -2, 1, 0], hpfOn: true, hpfFreq: 40, gateTh: -30, fxSends: [-60, -60] }),
    mkStrip('ch3', 'CH3', 'SNARE', '#0d9488', -9, 'in', { gate: true, gain: 36, eq: [1, 2, 3, 2], hpfOn: true, hpfFreq: 90, fxSends: [-18, -26] }),
    mkStrip('ch4', 'CH4', 'HH', '#16a34a', -16, 'in', { phantom: true, pan: -18, eq: [-4, 0, 2, 4], hpfOn: true, hpfFreq: 250 }),
    mkStrip('ch5', 'CH5', 'TOM 1', '#65a30d', -13, 'in', { gate: true, pan: -10, eq: [3, 0, 1, 1], hpfOn: true, hpfFreq: 70 }),
    mkStrip('ch6', 'CH6', 'TOM 2', '#ca8a04', -13, 'in', { gate: true, pan: 10, eq: [3, 0, 1, 1], hpfOn: true, hpfFreq: 60 }),
    mkStrip('ch7', 'CH7', 'FLOOR', '#b45309', -11, 'in', { gate: true, pan: 20, eq: [4, -1, 0, 1], hpfOn: true, hpfFreq: 45 }),
    mkStrip('ch8', 'CH8', 'OH L', '#9333ea', -18, 'in', { phantom: true, pan: -42, linkStereo: true, eq: [-2, 0, 1, 3], hpfOn: true, hpfFreq: 180 }),
    mkStrip('ch9', 'CH9', 'OH R', '#c026d3', -18, 'in', { phantom: true, pan: 42, linkStereo: true, eq: [-2, 0, 1, 3], hpfOn: true, hpfFreq: 180 }),
    mkStrip('ch10', 'CH10', 'VOCAL 2', '#dc2626', -6, 'in', { phantom: true, gain: 40, eq: [0, -2, 3, 2], hpfOn: true, hpfFreq: 110, compTh: -16, fxSends: [-15, -18] }),
    mkStrip('ch11', 'CH11', 'BASS', '#0284c7', -7, 'in', { gain: 28, eq: [3, 0, -1, 0], hpfOn: true, hpfFreq: 35, compTh: -15 }),
    mkStrip('ch12', 'CH12', 'GUITAR L', '#d97706', -10, 'in', { pan: -28, linkStereo: true, eq: [-1, 1, 2, 1], hpfOn: true, hpfFreq: 85 }),
    mkStrip('ch13', 'CH13', 'GUITAR R', '#b45309', -10, 'in', { pan: 28, linkStereo: true, eq: [-1, 1, 2, 1], hpfOn: true, hpfFreq: 85 }),
    mkStrip('ch14', 'CH14', 'KEYS L', '#2563eb', -12, 'in', { pan: -35, linkStereo: true, eq: [0, 0, 1, 2] }),
    mkStrip('ch15', 'CH15', 'KEYS R', '#1d4ed8', -12, 'in', { pan: 35, linkStereo: true, eq: [0, 0, 1, 2] }),
    mkStrip('ch16', 'CH16', 'PERC', '#0f766e', -15, 'in', { pan: 14, eq: [-2, 0, 2, 3], hpfOn: true, hpfFreq: 150 }),
    mkStrip('ch17', 'CH17', 'VOCAL 3', '#be123c', -8, 'in', { phantom: true, gain: 40, pan: 10, eq: [0, -2, 3, 2], hpfOn: true, hpfFreq: 110, compTh: -16, fxSends: [-16, -19] }),
    mkStrip('ch18', 'CH18', 'MC / HOST', '#7c3aed', -5, 'in', { phantom: true, gain: 38, hpfOn: true, hpfFreq: 120, autoFb: true }),
    mkStrip('usbl', 'USB L', 'USB L', '#0369a1', -16, 'usb', { pan: -40, cmp: false, linkStereo: true, gain: 20, eq: [1, 0, 0, 1], fxSends: [-60, -60] }),
    mkStrip('usbr', 'USB R', 'USB R', '#1d4ed8', -16, 'usb', { pan: 40, cmp: false, linkStereo: true, gain: 20, eq: [1, 0, 0, 1], fxSends: [-60, -60] }),
    mkStrip('fx1', 'FX1', 'FX1 REV', '#7e22ce', -20, 'fx', { cmp: false, fxDecay: 2.6 }),
    mkStrip('fx2', 'FX2', 'FX2 DLY', '#9333ea', -24, 'fx', { cmp: false, fxDelayMs: 360, fxFeedback: 36 }),
    mkStrip('dl', 'DRV L', 'DRIVE LOW', '#ea580c', -3, 'drive', { cmp: false, gain: 20, xFreq: 120, slope: 24, delay: 0, limiter: -6 }),
    mkStrip('dm', 'DRV M', 'DRIVE MID', '#f59e0b', -4, 'drive', { cmp: false, gain: 20, xFreq: 1800, slope: 24, delay: 0.6, limiter: -7 }),
    mkStrip('dh', 'DRV H', 'DRIVE HIGH', '#f97316', -5, 'drive', { cmp: false, gain: 20, xFreq: 1800, slope: 24, delay: 1.2, limiter: -8 }),
    mkStrip('main', 'MAIN', 'MAIN LR', '#dc2626', -2, 'main', { cmp: false, gain: 20, eq: [1, 0, 0, 1] }),
  ];
}

function defaultAux(prefix: string, count: number, color: string): AuxSendStrip[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i + 1}`,
    name: `${prefix} ${i + 1}`,
    color,
    level: -6 - i * 2,
    pan: prefix === 'BUS' || prefix === 'AUX' ? (i % 2 === 0 ? -15 : 15) : 0,
    mute: false,
    pre: prefix === 'AUX',
    linked: prefix === 'BUS' && i < 2,
    source: prefix === 'MTX' ? (i === 0 ? 'MAIN LR' : `BUS ${i}`) : 'MAIN LR',
  }));
}

function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.strips) && parsed.strips.length === 26) {
        return {
          strips: parsed.strips as MixerStrip[],
          auxGroups: parsed.auxGroups as Record<'BUS' | 'AUX' | 'MATRIX', AuxSendStrip[]> | undefined,
          mon: parsed.mon as MonState | undefined,
        };
      }
    }
  } catch {
    // ignore corrupted cache
  }
  return { strips: defaultStrips(), auxGroups: undefined, mon: undefined };
}

function fmtDb(db: number): string {
  if (db <= -59.5) return '-∞';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
}

function faderPctToDb(pct: number): number {
  if (pct <= 0) return -60;
  if (pct <= 25) return Number((-60 + (pct / 25) * 30).toFixed(1)); // -60 .. -30
  if (pct <= 75) return Number((-30 + ((pct - 25) / 50) * 30).toFixed(1)); // -30 .. 0
  return Number((((pct - 75) / 25) * 10).toFixed(1)); // 0 .. +10
}

function dbToFaderPct(db: number): number {
  if (db <= -60) return 0;
  if (db <= -30) return ((db + 60) / 30) * 25;
  if (db <= 0) return 25 + ((db + 30) / 30) * 50;
  return Math.min(100, 75 + (db / 10) * 25);
}

const FADER_TICKS = [10, 5, 0, -5, -10, -20, -30, -45, -60];

export function ConsoleHardware({
  onSelectBank,
  masterFader,
  onChangeMasterFader,
  masterSolo,
  onToggleMasterSolo,
  masterMuted,
  onToggleMasterMute,
  allMuted,
  engineEnabled,
  onSelectChannelNumber,
  locked = false,
  lockMessage = 'Bàn mixer đang tạm khóa',
  onLocalStripChange,
  remoteStripUpdate,
  onExposeSnapshot,
}: ConsoleHardwareProps) {
  const initial = useMemo(() => loadState(), []);
  const [layer, setLayer] = useState<LayerKey>('CH 1-10');
  const [strips, setStrips] = useState<MixerStrip[]>(initial.strips);
  const [auxGroups, setAuxGroups] = useState<Record<'BUS' | 'AUX' | 'MATRIX', AuxSendStrip[]>>(
    initial.auxGroups ?? {
      BUS: defaultAux('BUS', 6, '#0284c7'),
      AUX: defaultAux('AUX', 6, '#0d9488'),
      MATRIX: defaultAux('MTX', 4, '#d97706'),
    }
  );
  const [mon, setMon] = useState<MonState>(() => {
    const base = initial.mon ?? { source: 'MAIN LR', level: -6, dim: false, mute: false };
    return {
      ...base,
      buses:
        Array.isArray(base.buses) && base.buses.length > 0
          ? base.buses
          : defaultAux('MON', 6, '#7c3aed'),
    };
  });
  const [selectedId, setSelectedId] = useState<string>('ch1');
  const [editId, setEditId] = useState<string | null>(null);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [peaks, setPeaks] = useState<Record<string, number>>({});
  const [liveDbfs, setLiveDbfs] = useState<number>(-68);
  const [hwLive, setHwLive] = useState<boolean>(() => audioEngine.mode === 'mic');
  const tapRef = useRef<number[]>([]);

  const selectedStrip = useMemo(
    () => strips.find((s) => s.id === selectedId) ?? strips[0],
    [strips, selectedId]
  );

  // Persist mixer state locally
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ strips, auxGroups, mon }));
    } catch {
      // ignore quota errors
    }
  }, [strips, auxGroups, mon]);

  // Keep MAIN strip aligned with parent App master fader / mute / solo
  const mainStrip = strips[25];
  useEffect(() => {
    const targetDb = faderPctToDb(masterFader);
    if (
      Math.abs(mainStrip.db - targetDb) > 0.6 ||
      mainStrip.mute !== masterMuted ||
      mainStrip.solo !== masterSolo
    ) {
      setStrips((prev) =>
        prev.map((s) =>
          s.id === 'main' ? { ...s, db: targetDb, mute: masterMuted, solo: masterSolo } : s
        )
      );
    }
  }, [masterFader, masterMuted, masterSolo, mainStrip.db, mainStrip.mute, mainStrip.solo]);

  // Sync initial channel fader/pan/mute/solo states into real Web Audio engine
  useEffect(() => {
    strips.forEach((s) => {
      const m = /^ch(\d+)$/i.exec(s.id);
      if (!m) return;
      const idx = Number(m[1]) - 1;
      audioEngine.setChannelControl(idx, {
        db: s.db,
        pan: s.pan,
        mute: s.mute || allMuted,
        solo: s.solo,
      });
    });
  }, [strips, allMuted]);

  // 16-segment meter + peak-hold driven STRICTLY by real Web Audio analysers (0 when offline)
  useEffect(() => {
    const iv = window.setInterval(() => {
      const isLive = audioEngine.mode === 'mic';
      setHwLive(isLive);
      const real = isLive ? audioEngine.getRmsPeakDb() : null;
      const chLevels = isLive ? audioEngine.getChannelLevels() : null;
      const busLevels = isLive ? audioEngine.getBusLevels() : null;
      setLiveDbfs(real ? real.peakDb : -68);

      setLevels((prev) => {
        const next: Record<string, number> = {};
        const smooth = (id: string, target: number) => {
          const old = prev[id] ?? 0;
          if (target <= 0.005) return old > 0.01 ? old * 0.45 : 0;
          return target >= old ? target : old * 0.62 + target * 0.38;
        };

        strips.forEach((s) => {
          if (!isLive || !engineEnabled || allMuted || s.mute || s.db <= -59) {
            next[s.id] = smooth(s.id, 0);
            return;
          }
          const faderFactor = Math.max(0, Math.min(1.25, dbToFaderPct(s.db) / 75));
          const chMatch = /^ch(\d+)$/i.exec(s.id);
          if (chMatch) {
            const idx = Number(chMatch[1]) - 1;
            const raw = chLevels && idx < chLevels.channelCount ? chLevels.levels[idx] : 0;
            next[s.id] = smooth(s.id, Math.min(1, raw * faderFactor));
          } else if (s.id === 'usbl') {
            const raw = chLevels && chLevels.channelCount > 0 ? chLevels.levels[0] : 0;
            next[s.id] = smooth(s.id, Math.min(1, raw * faderFactor));
          } else if (s.id === 'usbr') {
            const raw =
              chLevels && chLevels.channelCount > 1
                ? chLevels.levels[1]
                : chLevels && chLevels.channelCount > 0
                  ? chLevels.levels[0]
                  : 0;
            next[s.id] = smooth(s.id, Math.min(1, raw * faderFactor));
          } else if (s.id === 'fx1') {
            next[s.id] = smooth(s.id, Math.min(1, (busLevels?.fx1 ?? 0) * faderFactor));
          } else if (s.id === 'fx2') {
            next[s.id] = smooth(s.id, Math.min(1, (busLevels?.fx2 ?? 0) * faderFactor));
          } else if (s.id === 'dl') {
            next[s.id] = smooth(s.id, Math.min(1, (busLevels?.drvL ?? 0) * faderFactor));
          } else if (s.id === 'dm') {
            next[s.id] = smooth(s.id, Math.min(1, (busLevels?.drvM ?? 0) * faderFactor));
          } else if (s.id === 'dh') {
            next[s.id] = smooth(s.id, Math.min(1, (busLevels?.drvH ?? 0) * faderFactor));
          } else if (s.id === 'main') {
            next[s.id] = smooth(s.id, Math.min(1, busLevels?.main ?? real?.level01 ?? 0));
          } else {
            next[s.id] = smooth(s.id, 0);
          }
        });

        const busBase = isLive && real ? real.level01 : 0;
        auxGroups.BUS.forEach((a) => {
          const factor = !engineEnabled || allMuted || a.mute || a.level <= -59 ? 0 : Math.min(1.25, dbToFaderPct(a.level) / 75);
          next[a.id] = smooth(a.id, Math.min(1, busBase * factor));
        });
        auxGroups.AUX.forEach((a) => {
          const factor = !engineEnabled || allMuted || a.mute || a.level <= -59 ? 0 : Math.min(1.25, dbToFaderPct(a.level) / 75);
          next[a.id] = smooth(a.id, Math.min(1, busBase * factor));
        });
        auxGroups.MATRIX.forEach((a) => {
          const factor = !engineEnabled || allMuted || a.mute || a.level <= -59 ? 0 : Math.min(1.25, dbToFaderPct(a.level) / 75);
          next[a.id] = smooth(a.id, Math.min(1, busBase * factor));
        });
        (mon.buses ?? []).forEach((m) => {
          const factor = !engineEnabled || allMuted || m.mute || mon.mute || m.level <= -59 ? 0 : Math.min(1.25, dbToFaderPct(m.level) / 75);
          next[m.id] = smooth(m.id, Math.min(1, busBase * factor));
        });
        const monFactor =
          !engineEnabled || allMuted || mon.mute || (mon.dim ? mon.level - 20 : mon.level) <= -59
            ? 0
            : Math.min(1.25, dbToFaderPct(mon.dim ? mon.level - 20 : mon.level) / 75);
        next['mon-master'] = smooth('mon-master', Math.min(1, busBase * monFactor));

        setPeaks((old) => {
          const pNext: Record<string, number> = {};
          for (const k of Object.keys(next)) {
            pNext[k] = next[k] >= (old[k] ?? 0) ? next[k] : Math.max(0, (old[k] ?? 0) - 0.04);
          }
          return pNext;
        });
        return next;
      });
    }, 80);
    return () => window.clearInterval(iv);
  }, [strips, auxGroups, mon, engineEnabled, allMuted]);

  // (Docked DSP drawer disabled per user request — clicking fader selects channel only)

  const stripsRef = useRef<MixerStrip[]>(strips);
  stripsRef.current = strips;

  useEffect(() => {
    if (!onExposeSnapshot) return;
    onExposeSnapshot(() => {
      const map: Record<string, { db: number; mute: boolean; solo: boolean; name?: string; color?: string; label?: string }> = {};
      for (const s of stripsRef.current) {
        map[s.id] = { db: s.db, mute: s.mute, solo: s.solo, name: s.name, color: s.color, label: s.label };
      }
      return map;
    });
  }, [onExposeSnapshot]);

  const lastRemoteSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!remoteStripUpdate || remoteStripUpdate.seq === lastRemoteSeqRef.current) return;
    lastRemoteSeqRef.current = remoteStripUpdate.seq;
    const { id, patch } = remoteStripUpdate;
    setStrips((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s))
    );
    if (id === 'main') {
      if (typeof patch.db === 'number') onChangeMasterFader(Math.round(dbToFaderPct(patch.db)));
      if (typeof patch.mute === 'boolean' && patch.mute !== masterMuted) onToggleMasterMute();
      if (typeof patch.solo === 'boolean' && patch.solo !== masterSolo) onToggleMasterSolo();
    }
  }, [remoteStripUpdate, onChangeMasterFader, masterMuted, masterSolo, onToggleMasterMute, onToggleMasterSolo]);

  const updateStrip = (id: string, patch: Partial<MixerStrip>) => {
    setStrips((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx < 0) return prev;
      const cur = prev[idx];
      const partnerIdx = cur.linkStereo ? (idx % 2 === 0 ? idx + 1 : idx - 1) : -1;
      return prev.map((s, i) => {
        if (i === idx) return { ...s, ...patch };
        if (
          partnerIdx >= 0 &&
          i === partnerIdx &&
          s.linkStereo &&
          (s.kind === 'in' || s.kind === 'usb') &&
          typeof patch.db === 'number'
        ) {
          return { ...s, db: patch.db };
        }
        return s;
      });
    });
    if (
      onLocalStripChange &&
      (patch.db !== undefined ||
        patch.mute !== undefined ||
        patch.solo !== undefined ||
        patch.name !== undefined ||
        patch.color !== undefined)
    ) {
      onLocalStripChange(id, {
        ...(patch.db !== undefined ? { db: patch.db } : {}),
        ...(patch.mute !== undefined ? { mute: patch.mute } : {}),
        ...(patch.solo !== undefined ? { solo: patch.solo } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
      });
    }
    if (id === 'main') {
      if (typeof patch.db === 'number') onChangeMasterFader(Math.round(dbToFaderPct(patch.db)));
      if (typeof patch.mute === 'boolean' && patch.mute !== masterMuted) onToggleMasterMute();
      if (typeof patch.solo === 'boolean' && patch.solo !== masterSolo) onToggleMasterSolo();
    }
  };

  const handleScanFeedback = () => {
    const existingFreqs = selectedStrip.cuts.map((c) => c.freq);
    const peak = audioEngine.detectFeedbackPeak(-40, 82, existingFreqs);
    if (!peak || selectedStrip.cuts.length >= 8) return;
    updateStrip(selectedStrip.id, {
      cuts: [...selectedStrip.cuts, { id: Date.now(), freq: Math.round(peak.freq), gain: -9 }],
    });
  };

  const handleTapDelay = () => {
    const now = performance.now();
    const list = tapRef.current.filter((t) => now - t < 2400);
    list.push(now);
    tapRef.current = list.slice(-5);
    if (list.length >= 2) {
      const avg = (list[list.length - 1] - list[0]) / (list.length - 1);
      updateStrip(selectedStrip.id, { fxDelayMs: Math.round(Math.max(40, Math.min(1200, avg))) });
    }
  };

  const handleSelectLayer = (next: LayerKey) => {
    setLayer(next);
    if (next === 'CH 1-10') onSelectBank('1-12');
    else if (next === 'CH 11-18 + USB') onSelectBank('13-24');
    else if (next === 'BUS') onSelectBank('BUS MASTER');
    else if (next === 'MATRIX') onSelectBank('MAIN MATRIX');
  };

  const visibleInputs = layer === 'CH 1-10' ? strips.slice(0, 10) : strips.slice(10, 20);
  const fixedRight = strips.slice(20);
  const editingStrip = editId ? strips.find((s) => s.id === editId) ?? null : null;

  const renderFaderStrip = (opts: {
    keyId: string;
    label: string;
    name: string;
    sub: string;
    subNode?: React.ReactNode;
    color: string;
    isSel: boolean;
    db: number;
    pan: number;
    mute: boolean;
    muteLabel?: string;
    linkStereo?: boolean;
    actionLabel: string;
    actionActive: boolean;
    actionTone?: 'yellow' | 'blue' | 'amber';
    badges: Array<{ text: string; active: boolean; activeColor: string }>;
    showDbfs?: boolean;
    headerTitle?: string;
    onHeaderClick?: () => void;
    onHeaderDoubleClick?: () => void;
    onChangePan: (pan: number) => void;
    onChangeDb: (db: number) => void;
    onToggleAction: () => void;
    onToggleMute: () => void;
  }) => {
    const lvl = levels[opts.keyId] ?? 0;
    const pk = peaks[opts.keyId] ?? 0;
    const sigOn = lvl > 0.08;
    const peakOn = lvl > 0.88;
    const pct = dbToFaderPct(opts.db);
    const tone = opts.actionTone ?? 'yellow';
    const actionCls = opts.actionActive
      ? tone === 'blue'
        ? 'border-[#1e40af] bg-[#2563eb] text-white shadow-[0_0_8px_rgba(37,99,235,0.65)]'
        : tone === 'amber'
          ? 'border-[#b45309] bg-[#f59e0b] text-[#1c1917] shadow-[0_0_8px_rgba(245,158,11,0.65)]'
          : 'border-[#b45309] bg-[#facc15] text-[#1c1917] shadow-[0_0_8px_rgba(250,204,21,0.7)]'
      : 'border-[#7c828a] bg-[#d7dade] text-[#3a3f45] hover:bg-[#e8eaec]';

    return (
      <div
        key={opts.keyId}
        className="htn-alu flex flex-col gap-[3px] w-full min-w-0 h-full min-h-0 rounded-md border px-[4px] py-[4px]"
        style={{
          borderColor: opts.isSel ? opts.color : '#8f959c',
          boxShadow: opts.isSel
            ? `0 0 0 1.5px ${opts.color}, 0 2px 6px rgba(0,0,0,0.32)`
            : 'inset 0 1px 0 rgba(255,255,255,0.82), 0 1px 2px rgba(0,0,0,0.25)',
        }}
      >
        {/* Colored Scribble Button */}
        <div
          role="button"
          tabIndex={0}
          onClick={opts.onHeaderClick}
          onDoubleClick={opts.onHeaderDoubleClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') opts.onHeaderClick?.();
          }}
          title={opts.headerTitle ?? `${opts.label} ${opts.name}`}
          className="flex h-[46px] sm:h-[42px] shrink-0 flex-col items-center justify-center rounded-[5px] border border-black/40 px-1 cursor-pointer overflow-hidden active:brightness-95"
          style={{
            background: `linear-gradient(180deg, ${opts.color}, ${opts.color}cc)`,
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45), inset 0 -5px 8px rgba(0,0,0,0.25)',
          }}
        >
          <span className="font-mono-tech text-[7.5px] font-black leading-none tracking-wider text-white/85 flex items-center gap-0.5 truncate max-w-full">
            {opts.label}
            {opts.linkStereo && <Link2 className="w-2.5 h-2.5 shrink-0" />}
          </span>
          <span className="w-full truncate text-center text-[9.5px] font-black leading-tight text-white drop-shadow">
            {opts.name}
          </span>
          {opts.subNode ? (
            <div className="w-full flex justify-center mt-[1px]" onClick={(e) => e.stopPropagation()}>
              {opts.subNode}
            </div>
          ) : (
            <span className="w-full truncate text-center font-mono-tech text-[6.5px] font-bold text-white/80 leading-none">
              {opts.sub}
            </span>
          )}
        </div>

        {/* Badges + Live SIG / PEAK LEDs */}
        <div className="flex flex-col items-center gap-[1px] font-mono-tech text-[6.5px] font-black leading-none py-[1px]">
          <div className="flex items-center justify-center gap-1 truncate max-w-full">
            {opts.badges.map((b) => (
              <span key={b.text} style={{ color: b.active ? b.activeColor : '#858c94' }}>
                {b.text}
              </span>
            ))}
          </div>
          <div className="flex items-center justify-center gap-1.5">
            <span className="flex items-center gap-[2px]" style={{ color: sigOn ? '#15803d' : '#858c94' }}>
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  background: sigOn ? '#22c55e' : '#c3c8cd',
                  boxShadow: sigOn ? '0 0 5px #22c55e' : 'inset 0 1px 2px rgba(0,0,0,0.35)',
                }}
              />
              SIG
            </span>
            <span className="flex items-center gap-[2px]" style={{ color: peakOn ? '#dc2626' : '#858c94' }}>
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  background: peakOn ? '#ef4444' : '#c3c8cd',
                  boxShadow: peakOn ? '0 0 5px #ef4444' : 'inset 0 1px 2px rgba(0,0,0,0.35)',
                }}
              />
              PK
            </span>
          </div>
        </div>

        {/* Pan Control (double-click resets to Center) */}
        <div
          className="rounded border border-[#9aa1a8] bg-[#eef0f2]/85 px-1 py-[1px]"
          onDoubleClick={() => opts.onChangePan(0)}
          title="Nhấp đúp để đưa PAN về C"
        >
          <div className="flex justify-between font-mono-tech text-[6.5px] font-black text-[#4b5056] leading-tight">
            <span>L</span>
            <span>{opts.pan === 0 ? 'C' : opts.pan > 0 ? `R${opts.pan}` : `L${-opts.pan}`}</span>
            <span>R</span>
          </div>
          <input
            type="range"
            min={-50}
            max={50}
            value={opts.pan}
            onChange={(e) => opts.onChangePan(Number(e.target.value))}
            className="htn-mixer-range w-full block"
          />
        </div>

        {/* SOLO / LINK / PRE / DIM */}
        <button
          type="button"
          onClick={opts.onToggleAction}
          className={`h-[30px] sm:h-[24px] w-full shrink-0 truncate rounded-[4px] border text-[9px] sm:text-[8.5px] font-black tracking-wider cursor-pointer transition-colors active:scale-[0.97] ${actionCls}`}
        >
          {opts.actionLabel}
        </button>

        {/* OLED dB Readout */}
        <div className="shrink-0 rounded border border-black/50 bg-[#0d1117] py-[2px] text-center font-mono-tech leading-tight">
          <div className="text-[10px] sm:text-[9.5px] font-bold text-[#7df3ff] truncate">
            {fmtDb(opts.db)} <span className="text-[6.5px] text-slate-400">dB</span>
          </div>
          {opts.showDbfs && (
            <div className={`text-[6.5px] leading-none ${hwLive && !opts.mute && liveDbfs > -58 ? 'text-emerald-400/90' : 'text-slate-500'}`}>
              {hwLive && !opts.mute ? (liveDbfs > -58 ? `${liveDbfs.toFixed(0)} dBFS` : '-∞ dBFS') : 'NO SIG'}
            </div>
          )}
        </div>

        {/* Vertical Piecewise Fader + 16-Seg Peak-Hold LED Meter */}
        <div className="flex flex-1 min-h-[168px] sm:min-h-[180px] items-stretch justify-center gap-[5px] sm:gap-[4px] py-1 w-full min-w-0">
          <div className="hidden xl:flex flex-col justify-between py-2 font-mono-tech text-[6px] font-bold text-[#4b5056] leading-none shrink-0 text-right w-4">
            {FADER_TICKS.map((t) => (
              <span key={t}>{t === -60 ? '-∞' : t > 0 ? `+${t}` : t}</span>
            ))}
          </div>

          <div
            className="relative w-10 sm:w-8 h-full flex justify-center cursor-ns-resize touch-none shrink-0 select-none"
            onDoubleClick={() => opts.onChangeDb(0)}
            title="Kéo lên/xuống · nhấp đúp đặt về 0.0 dB"
            onPointerDown={(e) => {
              e.stopPropagation();
              const el = e.currentTarget;
              try {
                el.setPointerCapture(e.pointerId);
              } catch {
                // ignore if synthetic pointer
              }
              const rect = el.getBoundingClientRect();
              const apply = (cy: number) => {
                const n = Math.min(1, Math.max(0, (rect.bottom - 12 - cy) / Math.max(1, rect.height - 24)));
                opts.onChangeDb(faderPctToDb(n * 100));
              };
              apply(e.clientY);
              const onMove = (ev: PointerEvent) => {
                if (ev.pointerId !== e.pointerId) return;
                apply(ev.clientY);
              };
              const cleanup = (ev: PointerEvent) => {
                if (ev.pointerId !== e.pointerId) return;
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', cleanup);
                window.removeEventListener('pointercancel', cleanup);
                try {
                  el.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              };
              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', cleanup);
              window.addEventListener('pointercancel', cleanup);
            }}
          >
            <div className="pointer-events-none absolute inset-y-2.5 left-1 right-1 flex flex-col justify-between opacity-55">
              {FADER_TICKS.map((tk) => (
                <div key={tk} className={`w-full ${tk === 0 ? 'h-[2px] bg-[#0284c7]' : 'h-px bg-[#4b5056]'}`} />
              ))}
            </div>
            <div className="relative w-2 h-full rounded-full bg-[#1a1d20] shadow-inner overflow-hidden">
              <div
                className="absolute bottom-0 left-0 right-0 rounded-full"
                style={{ height: `${pct}%`, backgroundColor: opts.color }}
              />
            </div>
            <div
              className="fader-cap pointer-events-none absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-8 sm:w-6 h-10 sm:h-8 rounded-[4px] border border-black/75 flex items-center justify-center"
              style={{ bottom: `${8 + (pct / 100) * 84}%` }}
            >
              <span className="w-full h-[2.5px]" style={{ backgroundColor: opts.color }} />
            </div>
          </div>

          <div className="flex flex-col-reverse justify-between gap-[1.5px] w-[9px] sm:w-[8px] py-0.5 px-[1px] rounded bg-[#111519] border border-black/40 shrink-0">
            {Array.from({ length: 16 }).map((_, seg) => {
              const thresh = (seg + 1) / 16;
              const lit = lvl >= thresh;
              const isHold = pk >= thresh && pk < thresh + 0.08 && pk > 0.08;
              const col = seg >= 14 ? '#ef4444' : seg >= 11 ? '#facc15' : '#22c55e';
              return (
                <span
                  key={seg}
                  className="flex-1 w-full rounded-[1px]"
                  style={{
                    backgroundColor: lit || isHold ? col : '#262b30',
                    boxShadow: lit || isHold ? `0 0 3px ${col}` : 'none',
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* MUTE */}
        <button
          type="button"
          onClick={opts.onToggleMute}
          className={`h-[32px] sm:h-[26px] w-full shrink-0 truncate rounded-[4px] border text-[9px] sm:text-[8.5px] font-black tracking-wider cursor-pointer transition-colors active:scale-[0.97] ${
            opts.mute
              ? 'border-[#7f1d1d] bg-[#ef4444] text-white shadow-[0_0_8px_rgba(239,68,68,0.75)]'
              : 'border-[#7c828a] bg-[#d7dade] text-[#3a3f45] hover:bg-[#e8eaec]'
          }`}
        >
          {opts.mute ? 'MUTED' : opts.muteLabel ?? 'MUTE'}
        </button>
      </div>
    );
  };

  const renderStrip = (s: MixerStrip) =>
    renderFaderStrip({
      keyId: s.id,
      label: s.label,
      name: s.name,
      sub: s.sub,
      color: s.color,
      isSel: selectedId === s.id,
      db: s.db,
      pan: s.pan,
      mute: s.mute,
      linkStereo: s.linkStereo,
      actionLabel: 'SOLO',
      actionActive: s.solo,
      actionTone: 'yellow',
      badges: [
        { text: '+48', active: s.phantom, activeColor: '#dc2626' },
        { text: 'CMP', active: s.cmp, activeColor: '#b45309' },
        { text: 'GT', active: s.gate, activeColor: '#15803d' },
      ],
      showDbfs: selectedId === s.id,
      headerTitle: `${s.label} ${s.name} — chạm chọn kênh · nhấp đúp đổi tên/màu/nguồn`,
      onHeaderClick: () => {
        setSelectedId(s.id);
        const m = /^ch(\d+)$/i.exec(s.id);
        if (m) {
          const chNum = Number(m[1]);
          audioEngine.setSelectedChannel(chNum);
          onSelectChannelNumber?.(chNum);
        }
      },
      onHeaderDoubleClick: () => setEditId(s.id),
      onChangePan: (pan) => updateStrip(s.id, { pan }),
      onChangeDb: (db) => updateStrip(s.id, { db }),
      onToggleAction: () => updateStrip(s.id, { solo: !s.solo }),
      onToggleMute: () => updateStrip(s.id, { mute: !s.mute }),
    });

  const renderAuxStrip = (group: 'BUS' | 'AUX' | 'MATRIX', a: AuxSendStrip, idx: number) =>
    renderFaderStrip({
      keyId: a.id,
      label: group === 'MATRIX' ? `MTX ${idx + 1}` : `${group} ${idx + 1}`,
      name: a.name,
      sub: group === 'MATRIX' ? a.source : a.pre ? 'PRE FADER' : 'POST FADER',
      subNode:
        group === 'MATRIX' ? (
          <select
            value={a.source}
            onChange={(e) =>
              setAuxGroups((prev) => ({
                ...prev,
                MATRIX: prev.MATRIX.map((x) => (x.id === a.id ? { ...x, source: e.target.value } : x)),
              }))
            }
            className="w-full max-w-[96%] rounded bg-black/35 border border-white/30 px-0.5 py-0 text-[6.5px] font-mono-tech font-bold text-white outline-none cursor-pointer"
          >
            {MATRIX_SOURCES.map((ms) => (
              <option key={ms} value={ms} className="bg-[#0f172a] text-white">
                {ms}
              </option>
            ))}
          </select>
        ) : undefined,
      color: a.color,
      isSel: selectedId === a.id,
      db: a.level,
      pan: a.pan,
      mute: a.mute,
      linkStereo: a.linked,
      actionLabel: group === 'BUS' ? (a.linked ? 'LINKED' : 'LINK') : a.pre ? 'PRE' : 'POST',
      actionActive: group === 'BUS' ? a.linked : a.pre,
      actionTone: 'blue',
      badges: [
        { text: group === 'BUS' ? 'BUS' : group === 'AUX' ? 'AUX' : 'MTX', active: true, activeColor: a.color },
        { text: a.pre ? 'PRE' : 'PST', active: a.pre, activeColor: '#0284c7' },
        { text: 'LNK', active: a.linked, activeColor: '#b45309' },
      ],
      headerTitle: `${a.name} — fader ${group}`,
      onHeaderClick: () => setSelectedId(a.id),
      onChangePan: (pan) =>
        setAuxGroups((prev) => ({
          ...prev,
          [group]: prev[group].map((x) => (x.id === a.id ? { ...x, pan } : x)),
        })),
      onChangeDb: (val) =>
        setAuxGroups((prev) => {
          const list = prev[group];
          const pIdx = a.linked ? (idx % 2 === 0 ? idx + 1 : idx - 1) : -1;
          return {
            ...prev,
            [group]: list.map((x, i) => (i === idx || (i === pIdx && x.linked) ? { ...x, level: val } : x)),
          };
        }),
      onToggleAction: () =>
        setAuxGroups((prev) => ({
          ...prev,
          [group]: prev[group].map((x) =>
            x.id === a.id ? (group === 'BUS' ? { ...x, linked: !x.linked } : { ...x, pre: !x.pre }) : x
          ),
        })),
      onToggleMute: () =>
        setAuxGroups((prev) => ({
          ...prev,
          [group]: prev[group].map((x) => (x.id === a.id ? { ...x, mute: !x.mute } : x)),
        })),
    });

  const monBuses = mon.buses ?? [];

  const renderMonBusStrip = (m: AuxSendStrip, idx: number) =>
    renderFaderStrip({
      keyId: m.id,
      label: `MON ${idx + 1}`,
      name: m.name,
      sub: m.pre ? 'PRE FADER' : 'POST FADER',
      color: m.color,
      isSel: selectedId === m.id,
      db: m.level,
      pan: m.pan,
      mute: m.mute,
      linkStereo: m.linked,
      actionLabel: m.pre ? 'PRE' : 'POST',
      actionActive: m.pre,
      actionTone: 'blue',
      badges: [
        { text: 'MON', active: true, activeColor: m.color },
        { text: m.pre ? 'PRE' : 'PST', active: m.pre, activeColor: '#7c3aed' },
        { text: 'LNK', active: m.linked, activeColor: '#b45309' },
      ],
      headerTitle: `${m.name} — fader Monitor`,
      onHeaderClick: () => setSelectedId(m.id),
      onChangePan: (pan) =>
        setMon((prev) => ({
          ...prev,
          buses: (prev.buses ?? []).map((x) => (x.id === m.id ? { ...x, pan } : x)),
        })),
      onChangeDb: (level) =>
        setMon((prev) => ({
          ...prev,
          buses: (prev.buses ?? []).map((x) => (x.id === m.id ? { ...x, level } : x)),
        })),
      onToggleAction: () =>
        setMon((prev) => ({
          ...prev,
          buses: (prev.buses ?? []).map((x) => (x.id === m.id ? { ...x, pre: !x.pre } : x)),
        })),
      onToggleMute: () =>
        setMon((prev) => ({
          ...prev,
          buses: (prev.buses ?? []).map((x) => (x.id === m.id ? { ...x, mute: !x.mute } : x)),
        })),
    });

  const renderMonMasterStrip = () =>
    renderFaderStrip({
      keyId: 'mon-master',
      label: 'MON MST',
      name: 'MONITOR',
      sub: mon.source,
      subNode: (
        <select
          value={mon.source}
          onChange={(e) => setMon((m) => ({ ...m, source: e.target.value }))}
          className="w-full max-w-[96%] rounded bg-black/35 border border-white/30 px-0.5 py-0 text-[6.5px] font-mono-tech font-bold text-white outline-none cursor-pointer"
        >
          {MON_SOURCES.map((src) => (
            <option key={src} value={src} className="bg-[#0f172a] text-white">
              {src}
            </option>
          ))}
        </select>
      ),
      color: '#5b21b6',
      isSel: selectedId === 'mon-master',
      db: mon.level,
      pan: 0,
      mute: mon.mute,
      actionLabel: mon.dim ? 'DIM -20' : 'DIM',
      actionActive: mon.dim,
      actionTone: 'amber',
      badges: [
        { text: 'MST', active: true, activeColor: '#5b21b6' },
        { text: 'DIM', active: mon.dim, activeColor: '#b45309' },
      ],
      headerTitle: 'MON MASTER — chọn nguồn nghe Monitor',
      onHeaderClick: () => setSelectedId('mon-master'),
      onChangePan: () => undefined,
      onChangeDb: (level) => setMon((m) => ({ ...m, level })),
      onToggleAction: () => setMon((m) => ({ ...m, dim: !m.dim })),
      onToggleMute: () => setMon((m) => ({ ...m, mute: !m.mute })),
    });

  const bayDivider = (
    <div key="bay-divider" className="flex justify-center py-1.5">
      <div className="w-[2px] h-full rounded-full bg-[#7c828a]/85 shadow-[1px_0_0_rgba(255,255,255,0.45)]" />
    </div>
  );

  const layerLeftCount =
    layer === 'CH 1-10' || layer === 'CH 11-18 + USB'
      ? visibleInputs.length
      : layer === 'MON'
        ? monBuses.length + 1
        : auxGroups[layer].length;
  const totalStrips = layerLeftCount + fixedRight.length;

  const canEditSelected = strips.some((s) => s.id === selectedId);

  return (
    <div className="relative htn-alu-dark text-[#1c1f22] select-none flex flex-col flex-1 h-full min-h-0 overflow-hidden">
      {/* Top Brushed-Aluminum Pill Bar (scrollable on iPhone/Android) */}
      <div className="shrink-0 flex items-center gap-1.5 px-2 py-1.5 border-b border-[#8f959c]">
        <div className="flex items-center gap-1.5 flex-1 min-w-0 touch-scroll-x no-scrollbar">
          {LAYERS.map((l) => {
            const active = layer === l;
            return (
              <button
                key={l}
                type="button"
                aria-pressed={active}
                disabled={locked}
                onClick={() => !locked && handleSelectLayer(l)}
                className={`min-h-[34px] sm:min-h-[28px] shrink-0 sm:flex-1 sm:max-w-[140px] rounded-full border px-3 sm:px-2 py-1 text-center font-mono-tech text-[10.5px] sm:text-[9.5px] font-black tracking-wide whitespace-nowrap transition-all ${
                  locked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer active:scale-[0.97]'
                }`}
                style={
                  active
                    ? {
                        borderColor: '#1d4ed8',
                        background: 'linear-gradient(#3b82f6, #1d4ed8)',
                        color: '#fff',
                        boxShadow: '0 0 10px rgba(37,99,235,0.55), inset 0 1px 0 rgba(255,255,255,0.4)',
                        textShadow: '0 1px 2px rgba(0,0,0,0.5)',
                      }
                    : {
                        borderColor: '#8f959c',
                        background: 'linear-gradient(#f4f5f6, #c9ced3)',
                        color: '#4b5056',
                        boxShadow: 'inset 0 1px 0 #fff, 0 1px 2px rgba(0,0,0,0.22)',
                      }
                }
              >
                {l}
              </button>
            );
          })}
        </div>

        {/* Dedicated touch-friendly Edit Channel button for iPhone/Android */}
        {canEditSelected && !locked && (
          <button
            type="button"
            onClick={() => setEditId(selectedId)}
            title="Chỉnh sửa tên / màu / nguồn kênh đang chọn"
            className="shrink-0 min-h-[34px] sm:min-h-[28px] px-2.5 rounded-full border border-[#1e293b] bg-[#1e293b] text-white font-mono-tech text-[10px] sm:text-[9px] font-black tracking-wide flex items-center gap-1 cursor-pointer active:scale-[0.97] shadow-sm"
          >
            <SlidersHorizontal className="w-3 h-3 shrink-0" />
            <span>{selectedStrip.label}</span>
          </button>
        )}
      </div>

      {/* Main Fader Bay: Full-height touch-friendly motorized faders across ALL layers */}
      <div
        className={`relative flex-1 min-h-0 p-1.5 sm:p-2 touch-scroll-x overflow-y-hidden flex ${
          locked ? 'pointer-events-none opacity-45 grayscale-[35%]' : ''
        }`}
      >
        <div
          className="grid gap-1.5 sm:gap-1 items-stretch w-full h-full min-h-0"
          style={{
            gridTemplateColumns: `repeat(${layerLeftCount}, minmax(74px, 1fr)) 8px repeat(${fixedRight.length}, minmax(74px, 1fr))`,
            minWidth: `${totalStrips * 78 + 24}px`,
          }}
        >
          {layer === 'CH 1-10' || layer === 'CH 11-18 + USB'
            ? visibleInputs.map(renderStrip)
            : layer === 'MON'
              ? [...monBuses.map((m, i) => renderMonBusStrip(m, i)), renderMonMasterStrip()]
              : auxGroups[layer].map((a, i) => renderAuxStrip(layer, a, i))}
          {bayDivider}
          {fixedRight.map(renderStrip)}
        </div>
      </div>

      {locked && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
          <div className="px-4 py-1.5 rounded-full border border-amber-400/70 bg-[#0b131b]/95 text-amber-200 text-[11px] font-semibold tracking-wide shadow-[0_6px_24px_rgba(0,0,0,0.7)]">
            {lockMessage}
          </div>
        </div>
      )}

      {/* DSP drawer disabled */}
      {/* Channel Edit Modal */}
      {editingStrip && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setEditId(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-500 bg-[#e8eaec] text-[#1c1f22] p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-black text-sm">CHỈNH SỬA {editingStrip.label}</h3>
              <button type="button" onClick={() => setEditId(null)} className="p-1 rounded hover:bg-black/10 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-[1.4fr_1fr] gap-2.5">
              <div>
                <label className="block text-[10px] font-bold mb-1">TÊN KÊNH</label>
                <input
                  type="text"
                  maxLength={24}
                  value={editingStrip.name}
                  onChange={(e) => updateStrip(editingStrip.id, { name: e.target.value.toUpperCase() })}
                  className="w-full rounded border border-slate-400 bg-white px-2.5 py-2 text-base sm:text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">NGUỒN VÀO</label>
                <select
                  value={editingStrip.sub}
                  onChange={(e) => updateStrip(editingStrip.id, { sub: e.target.value })}
                  className="w-full rounded border border-slate-400 bg-white px-2 py-2 text-base sm:text-xs font-bold"
                >
                  {SOURCES.map((src) => (
                    <option key={src} value={src}>{src}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[10px] font-bold">MÀU KÊNH</label>
                <input
                  type="color"
                  value={editingStrip.color}
                  onChange={(e) => updateStrip(editingStrip.id, { color: e.target.value })}
                  className="w-7 h-5 rounded border border-slate-400 cursor-pointer"
                />
              </div>
              <div className="grid grid-cols-8 gap-1.5">
                {PALETTE.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => updateStrip(editingStrip.id, { color: col })}
                    className={`h-6 rounded border cursor-pointer ${
                      editingStrip.color === col ? 'border-black scale-110 ring-2 ring-black/40' : 'border-black/20'
                    }`}
                    style={{ backgroundColor: col }}
                  />
                ))}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: '+48V', active: editingStrip.phantom, toggle: () => updateStrip(editingStrip.id, { phantom: !editingStrip.phantom }) },
                { label: 'CMP', active: editingStrip.cmp, toggle: () => updateStrip(editingStrip.id, { cmp: !editingStrip.cmp }) },
                { label: 'GATE', active: editingStrip.gate, toggle: () => updateStrip(editingStrip.id, { gate: !editingStrip.gate }) },
                { label: 'LINK ST', active: editingStrip.linkStereo, toggle: () => updateStrip(editingStrip.id, { linkStereo: !editingStrip.linkStereo }) },
              ].map((b) => (
                <button
                  key={b.label}
                  type="button"
                  onClick={b.toggle}
                  className={`py-1.5 rounded border text-[10px] font-black cursor-pointer ${
                    b.active ? 'bg-[#1d4ed8] text-white border-[#1d4ed8]' : 'bg-white border-slate-400 text-slate-700'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 text-[10px] font-bold">
              <div>
                <div className="flex justify-between"><span>GAIN</span><span>+{editingStrip.gain} dB</span></div>
                <input type="range" min={0} max={60} value={editingStrip.gain} onChange={(e) => updateStrip(editingStrip.id, { gain: Number(e.target.value) })} className="htn-mixer-range w-full" />
              </div>
              <div>
                <div className="flex justify-between"><span>PAN</span><span>{editingStrip.pan === 0 ? 'C' : editingStrip.pan > 0 ? `R${editingStrip.pan}` : `L${-editingStrip.pan}`}</span></div>
                <input type="range" min={-50} max={50} value={editingStrip.pan} onChange={(e) => updateStrip(editingStrip.id, { pan: Number(e.target.value) })} className="htn-mixer-range w-full" />
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditId(null)}
              className="w-full py-1.5 rounded bg-[#1d4ed8] text-white text-xs font-black cursor-pointer"
            >
              XONG
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
