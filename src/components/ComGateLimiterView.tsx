import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Undo2,
  Volume2,
  Wand2,
  Zap,
} from 'lucide-react';
import { ComGateConfig, SoftwareTab } from '../types/console';
import { audioEngine } from '../utils/audioEngine';
import { cloneComGate, computeComGateTransferDb, DEFAULT_COM_GATE } from '../utils/consoleDefaults';

const STORAGE_KEY = 'htnprox_comgate_v1';

type CompModel = 'Diode Bridge' | 'VCA' | 'FET' | 'Opto' | 'Tube';
type LimMode = 'Smooth' | 'Hard' | 'Safe';
type TestSource = 'mic' | 'music' | 'drum';
type PresetKey = 'mic' | 'karaoke' | 'master' | 'drum' | 'safe' | 'bypass';

interface GateState {
  on: boolean;
  thr: number;
  range: number;
  attack: number;
  release: number;
  hold: number;
  hyst: number;
  hpf: number;
  lpf: number;
}

interface CompState {
  on: boolean;
  thr: number;
  ratio: number;
  attack: number;
  release: number;
  knee: number;
  makeup: number;
  mix: number;
  sc: number;
  model: CompModel;
  autoRel: boolean;
  autoMakeup: boolean;
}

interface LimState {
  on: boolean;
  ceiling: number;
  thr: number;
  release: number;
  lookahead: number;
  mode: LimMode;
  truePeak: boolean;
}

interface ComGateState {
  gate: GateState;
  comp: CompState;
  lim: LimState;
  amount: number;
}

const DEFAULT_STATE: ComGateState = {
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

const PRESETS: Record<PresetKey, { label: string; state: ComGateState }> = {
  mic: {
    label: 'Mic Live',
    state: {
      gate: { on: true, thr: -36, range: 48, attack: 1.5, release: 140, hold: 35, hyst: 3.5, hpf: 100, lpf: 11000 },
      comp: { on: true, thr: -19, ratio: 4, attack: 8, release: 150, knee: 10, makeup: 4.5, mix: 100, sc: 140, model: 'FET', autoRel: false, autoMakeup: false },
      lim: { on: true, ceiling: -1, thr: -3.5, release: 70, lookahead: 2, mode: 'Smooth', truePeak: true },
      amount: 100,
    },
  },
  karaoke: {
    label: 'Vocal Karaoke',
    state: {
      gate: { on: true, thr: -42, range: 36, attack: 2.5, release: 210, hold: 60, hyst: 3, hpf: 85, lpf: 13500 },
      comp: { on: true, thr: -16, ratio: 3, attack: 14, release: 220, knee: 14, makeup: 3.5, mix: 90, sc: 110, model: 'Opto', autoRel: true, autoMakeup: false },
      lim: { on: true, ceiling: -0.6, thr: -2.5, release: 95, lookahead: 3, mode: 'Smooth', truePeak: true },
      amount: 95,
    },
  },
  master: {
    label: 'Music Master',
    state: {
      gate: { on: false, thr: -58, range: 12, attack: 5, release: 300, hold: 50, hyst: 2, hpf: 20, lpf: 20000 },
      comp: { on: true, thr: -14, ratio: 2.2, attack: 22, release: 240, knee: 16, makeup: 2.5, mix: 85, sc: 90, model: 'Diode Bridge', autoRel: true, autoMakeup: true },
      lim: { on: true, ceiling: -0.3, thr: -2, release: 65, lookahead: 4, mode: 'Safe', truePeak: true },
      amount: 90,
    },
  },
  drum: {
    label: 'Drum Bus',
    state: {
      gate: { on: true, thr: -32, range: 54, attack: 0.8, release: 120, hold: 25, hyst: 4, hpf: 60, lpf: 16000 },
      comp: { on: true, thr: -20, ratio: 5.5, attack: 18, release: 110, knee: 6, makeup: 5.5, mix: 80, sc: 160, model: 'VCA', autoRel: false, autoMakeup: false },
      lim: { on: true, ceiling: -1.2, thr: -4, release: 45, lookahead: 1.5, mode: 'Hard', truePeak: true },
      amount: 100,
    },
  },
  safe: {
    label: 'Safe Master',
    state: {
      gate: { on: false, thr: -55, range: 18, attack: 4, release: 280, hold: 50, hyst: 2.5, hpf: 30, lpf: 18500 },
      comp: { on: true, thr: -17, ratio: 2.8, attack: 10, release: 200, knee: 18, makeup: 2, mix: 100, sc: 100, model: 'Tube', autoRel: true, autoMakeup: false },
      lim: { on: true, ceiling: -1.5, thr: -5, release: 110, lookahead: 5, mode: 'Safe', truePeak: true },
      amount: 100,
    },
  },
  bypass: {
    label: 'Bypass',
    state: {
      gate: { ...DEFAULT_STATE.gate, on: false },
      comp: { ...DEFAULT_STATE.comp, on: false },
      lim: { ...DEFAULT_STATE.lim, on: false },
      amount: 0,
    },
  },
};

const COMP_MODELS: CompModel[] = ['Diode Bridge', 'VCA', 'FET', 'Opto', 'Tube'];
const LIM_MODES: LimMode[] = ['Smooth', 'Hard', 'Safe'];

const CHAIN_ITEMS: { id: string; label: string; target?: SoftwareTab }[] = [
  { id: 'sat', label: 'Saturation', target: 'EFFECTS RACK' },
  { id: 'tone', label: 'Tone', target: 'PARAMETRIC EQ' },
  { id: 'eq', label: 'EQ', target: 'PARAMETRIC EQ' },
  { id: 'clean', label: 'Cleaner', target: 'AUTO NOTCH / EQ' },
  { id: 'trans', label: 'Transients' },
  { id: 'comp', label: 'Compressor' },
  { id: 'clip', label: 'Clipper' },
];

function cloneState(s: ComGateState): ComGateState {
  return { gate: { ...s.gate }, comp: { ...s.comp }, lim: { ...s.lim }, amount: s.amount };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeTransferDb(inputDb: number, s: ComGateState): {
  outDb: number;
  gateGr: number;
  compGr: number;
  limGr: number;
} {
  const amt = clamp(s.amount / 100, 0, 1);
  let y = inputDb;
  let gateGr = 0;
  let compGr = 0;
  let limGr = 0;

  // Gate / Expander
  if (s.gate.on && inputDb < s.gate.thr) {
    const diff = s.gate.thr - inputDb;
    const rawCut = Math.min(s.gate.range, diff * 1.85);
    gateGr = rawCut * amt;
    y -= gateGr;
  }

  // Compressor with soft knee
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
      s.comp.model === 'FET' ? 1.08 :
      s.comp.model === 'Opto' ? 0.92 :
      s.comp.model === 'Tube' ? 0.96 :
      s.comp.model === 'Diode Bridge' ? 1.04 : 1;
    compGr = rawGr * modelFactor * amt;
    const autoGain = s.comp.autoMakeup ? Math.max(0, (Math.abs(thr) * (1 - 1 / ratio)) * 0.25) : 0;
    const wet = y - compGr + (s.comp.makeup + autoGain) * amt;
    const mix = clamp(s.comp.mix / 100, 0, 1);
    y = y * (1 - mix) + wet * mix;
  }

  // Limiter / Clipper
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

  return { outDb: clamp(y, -60, 0), gateGr, compGr, limGr };
}

interface DynKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  display: string;
  color: string;
  size?: number;
  onChange: (val: number) => void;
}

const DynKnob = React.memo(function DynKnob({
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  display,
  color,
  size = 44,
  onChange,
}: DynKnobProps) {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const norm = clamp((value - min) / Math.max(0.0001, max - min), 0, 1);
  const startDeg = -135;
  const sweepDeg = 270;
  const angleDeg = startDeg + norm * sweepDeg;

  const r = size * 0.4;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const arcLen = circ * (sweepDeg / 360);
  const activeLen = arcLen * norm;

  const roundStep = useCallback(
    (v: number) => {
      const clamped = clamp(v, min, max);
      const snapped = Math.round(clamped / step) * step;
      return Number(clamp(snapped, min, max).toFixed(2));
    },
    [min, max, step]
  );

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: value };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const sensitivity = e.shiftKey ? 450 : 150;
    const next = dragRef.current.startVal + (dy / sensitivity) * (max - min);
    onChange(roundStep(next));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const onWheel = (e: React.WheelEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const mult = e.shiftKey ? 0.25 : 1;
    onChange(roundStep(value + dir * step * mult));
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(roundStep(value + step));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(roundStep(value - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(defaultValue);
    }
  };

  return (
    <div className="flex flex-col items-center gap-0.5 select-none">
      <button
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        onDoubleClick={() => onChange(defaultValue)}
        title={`${label}: ${display} (Kéo dọc, Shift để tinh chỉnh, double-click mặc định)`}
        className="relative cursor-ns-resize focus:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 rounded-full"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
          <g transform={`rotate(${135} ${cx} ${cy})`}>
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="rgba(148,163,184,0.18)"
              strokeWidth={3.2}
              strokeDasharray={`${arcLen} ${circ}`}
              strokeLinecap="round"
            />
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={color}
              strokeWidth={3.2}
              strokeDasharray={`${activeLen} ${circ}`}
              strokeLinecap="round"
            />
          </g>
          <circle cx={cx} cy={cy} r={size * 0.28} fill="#141d26" stroke="#334155" strokeWidth={1.2} />
          <g transform={`rotate(${angleDeg} ${cx} ${cy})`}>
            <line
              x1={cx}
              y1={cy - size * 0.08}
              x2={cx}
              y2={cy - size * 0.24}
              stroke={color}
              strokeWidth={2}
              strokeLinecap="round"
            />
          </g>
        </svg>
      </button>
      <span className="text-[8.5px] font-semibold uppercase tracking-wide text-slate-400 leading-none">
        {label}
      </span>
      <span className="text-[9px] font-mono-tech text-slate-100 leading-none">{display}</span>
    </div>
  );
});

interface ComGateLimiterViewProps {
  lowSpec: boolean;
  onNavigateTab: (tab: SoftwareTab) => void;
  onNotify: (msg: string) => void;
  value?: ComGateConfig;
  onChange?: (next: ComGateConfig) => void;
  channelNumber?: number;
  channelName?: string;
}

export const ComGateLimiterView = React.memo(function ComGateLimiterView({
  lowSpec,
  onNavigateTab,
  onNotify,
  value,
  onChange,
  channelNumber = 1,
  channelName = 'LIVE MIC',
}: ComGateLimiterViewProps) {
  const [internalState, setInternalState] = useState<ComGateState>(() => {
    if (value) return cloneComGate(value);
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p?.gate && p?.comp && p?.lim) {
          return {
            gate: { ...DEFAULT_COM_GATE.gate, ...p.gate },
            comp: { ...DEFAULT_COM_GATE.comp, ...p.comp },
            lim: { ...DEFAULT_COM_GATE.lim, ...p.lim },
            amount: typeof p.amount === 'number' ? clamp(p.amount, 0, 100) : 100,
          };
        }
      }
    } catch {
      // ignore storage errors
    }
    return cloneComGate(DEFAULT_COM_GATE);
  });

  const state = value ?? internalState;
  const setState = useCallback(
    (updater: ComGateState | ((prev: ComGateState) => ComGateState)) => {
      const cur = stateRef.current;
      const next = typeof updater === 'function' ? updater(cur) : updater;
      if (onChange) {
        onChange(next);
      } else {
        setInternalState(next);
      }
    },
    [onChange]
  );

  const [activePreset, setActivePreset] = useState<PresetKey | 'custom'>('mic');
  const [activeChain, setActiveChain] = useState<string>('comp');
  const [undoStack, setUndoStack] = useState<ComGateState[]>([]);
  const [testSource, setTestSource] = useState<TestSource>('mic');
  const [isPlaying, setIsPlaying] = useState(false);
  const [statusHint, setStatusHint] = useState('Sẵn sàng • Kéo núm để chỉnh, Shift để tinh chỉnh, double-click về mặc định.');
  const [meterSnap, setMeterSnap] = useState({
    inDb: -24,
    outDb: -21,
    inPeak: -18,
    outPeak: -15,
    gateGr: 0,
    compGr: 2.1,
    limGr: 0,
    gateOpen: true,
    clip: false,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const playingRef = useRef(isPlaying);
  const sourceRef = useRef(testSource);
  const peakRef = useRef({ inPeak: -18, outPeak: -15, tick: 0 });
  const audioRef = useRef<{
    ctx: AudioContext | null;
    timer: number | null;
    master: GainNode | null;
    pendingTimeouts: number[];
  }>({ ctx: null, timer: null, master: null, pendingTimeouts: [] });

  stateRef.current = state;
  playingRef.current = isPlaying;
  sourceRef.current = testSource;

  // Debounced persistence (only when uncontrolled; App handles controlled persistence)
  useEffect(() => {
    if (onChange) return;
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // ignore quota errors
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [state, onChange]);

  const pushUndo = useCallback((snapshot: ComGateState) => {
    setUndoStack((prev) => [cloneState(snapshot), ...prev.slice(0, 19)]);
  }, []);

  const updateGate = useCallback((patch: Partial<GateState>) => {
    setActivePreset('custom');
    setState((prev) => ({ ...prev, gate: { ...prev.gate, ...patch } }));
  }, []);

  const updateComp = useCallback((patch: Partial<CompState>) => {
    setActivePreset('custom');
    setState((prev) => ({ ...prev, comp: { ...prev.comp, ...patch } }));
  }, []);

  const updateLim = useCallback((patch: Partial<LimState>) => {
    setActivePreset('custom');
    setState((prev) => ({ ...prev, lim: { ...prev.lim, ...patch } }));
  }, []);

  const applyPreset = (key: PresetKey) => {
    pushUndo(stateRef.current);
    setState(cloneState(PRESETS[key].state));
    setActivePreset(key);
    const msg = `Đã nạp preset ${PRESETS[key].label}`;
    setStatusHint(msg);
    onNotify(msg);
  };

  const handleReset = () => {
    pushUndo(stateRef.current);
    setState(cloneState(DEFAULT_STATE));
    setActivePreset('custom');
    setStatusHint('Đã khôi phục cấu hình COM · GATE · LIMITER mặc định.');
    onNotify('COM/GATE đã đặt lại mặc định');
  };

  const handleNatural = () => {
    pushUndo(stateRef.current);
    setState((prev) => ({
      ...prev,
      comp: { ...prev.comp, on: true, ratio: 2.2, knee: 16, attack: 18, release: 240, mix: 78, model: 'Opto' },
      lim: { ...prev.lim, mode: 'Smooth', ceiling: -1, lookahead: 3 },
      amount: 80,
    }));
    setActivePreset('custom');
    setStatusHint('Chế độ Natural: giữ động lực tự nhiên, độ nén mềm mại.');
  };

  const handleAuto = () => {
    pushUndo(stateRef.current);
    setState((prev) => ({
      ...prev,
      comp: { ...prev.comp, on: true, autoRel: true, autoMakeup: true, knee: 12 },
      lim: { ...prev.lim, on: true, truePeak: true, mode: 'Safe' },
    }));
    setActivePreset('custom');
    setStatusHint('Chế độ Auto: bật Auto Release, Auto Makeup và True Peak Limiter.');
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const [last, ...rest] = prev;
      setState(last);
      setActivePreset('custom');
      setStatusHint('Đã hoàn tác thao tác gần nhất.');
      return rest;
    });
  };

  const handleSense = () => {
    const map: Record<TestSource, PresetKey> = {
      mic: 'mic',
      music: 'master',
      drum: 'drum',
    };
    applyPreset(map[testSource]);
    setStatusHint(`SENSE phân tích nguồn "${testSource.toUpperCase()}" và tối ưu thông số tự động.`);
  };

  // Web Audio Test Signal generator with guaranteed cleanup
  const stopAudioTest = useCallback(() => {
    const ref = audioRef.current;
    if (ref.timer !== null) {
      window.clearInterval(ref.timer);
      ref.timer = null;
    }
    ref.pendingTimeouts.forEach((id) => window.clearTimeout(id));
    ref.pendingTimeouts = [];
    if (ref.master) {
      try {
        ref.master.disconnect();
      } catch {
        // ignore
      }
      ref.master = null;
    }
    if (ref.ctx) {
      ref.ctx.close().catch(() => {});
      ref.ctx = null;
    }
    setIsPlaying(false);
  }, []);

  const togglePlayTest = () => {
    stopAudioTest();
    setStatusHint('Chỉ sử dụng tín hiệu thật từ MIC / Soundcard (đã bỏ phát tín hiệu test).');
  };

  useEffect(() => {
    return () => stopAudioTest();
  }, [stopAudioTest]);

  // Throttled transfer curve + RTA canvas + live meter updates
  useEffect(() => {
    const intervalMs = lowSpec ? 110 : 55;
    const bars = lowSpec ? 28 : 56;
    const bins = new Float32Array(bars);

    const tick = () => {
      if (document.hidden) return;
      const s = stateRef.current;
      const active = playingRef.current;
      const src = sourceRef.current;
      peakRef.current.tick += 1;
      const t = peakRef.current.tick * (intervalMs / 1000);

      // Use real Web Audio dynamics metering when live mic/tone is active, else quiet (-60 dB)
      const dynLive = audioEngine.mode !== 'off' ? audioEngine.getDynamicsMetering() : null;
      const inDb = clamp(dynLive ? dynLive.inDb : -60, -60, -0.2);
      const calc = computeComGateTransferDb(inDb, s);
      const outDb = dynLive ? clamp(dynLive.outDb, -60, -0.1) : calc.outDb;
      const gateGr = dynLive ? dynLive.gateGr : calc.gateGr;
      const compGr = dynLive ? dynLive.compGr : calc.compGr;
      const limGr = dynLive ? dynLive.limGr : calc.limGr;
      const gateOpen = dynLive ? dynLive.gateOpen : !s.gate.on || inDb >= s.gate.thr - s.gate.hyst * 0.5;
      const clip = dynLive ? dynLive.clip : outDb >= -0.35;

      peakRef.current.inPeak = Math.max(inDb, peakRef.current.inPeak - 0.45);
      peakRef.current.outPeak = Math.max(outDb, peakRef.current.outPeak - 0.45);

      // Update meters roughly every tick (already throttled)
      setMeterSnap({
        inDb,
        outDb,
        inPeak: peakRef.current.inPeak,
        outPeak: peakRef.current.outPeak,
        gateGr,
        compGr,
        limGr,
        gateOpen,
        clip,
      });

      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const dpr = lowSpec ? 1 : Math.min(1.5, window.devicePixelRatio || 1);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const w = rect.width;
      const h = rect.height;
      const padL = 28;
      const padR = 10;
      const padT = 10;
      const padB = 20;
      const gw = w - padL - padR;
      const gh = h - padT - padB;
      const dbToX = (db: number) => padL + ((db + 60) / 60) * gw;
      const dbToY = (db: number) => padT + (1 - (db + 60) / 60) * gh;

      // Background
      ctx.fillStyle = '#070d14';
      ctx.fillRect(0, 0, w, h);

      // Gate zone shade
      if (s.gate.on) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.fillRect(padL, padT, dbToX(s.gate.thr) - padL, gh);
      }

      // Grid lines (-60..0 dB)
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      for (let db = -60; db <= 0; db += 12) {
        const x = dbToX(db);
        const y = dbToY(db);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, h - padB);
        ctx.stroke();
        ctx.fillText(`${db}`, 4, y + 3);
        ctx.fillText(`${db}`, x - 8, h - 6);
      }

      // RTA background bars (real log-band FFT when live audio is active)
      const liveLogBands = audioEngine.sampleLogBands(bars, 20, 20000, 'hybrid');
      const bw = gw / bars;
      for (let i = 0; i < bars; i++) {
        const f = i / bars;
        const energy = liveLogBands ? (liveLogBands[i] + 92) / 86 : 0;
        bins[i] = bins[i] * 0.65 + clamp(energy, 0, 0.96) * 0.35;
        const bh = bins[i] * gh * 0.72;
        ctx.fillStyle = f < 0.35 ? 'rgba(34,211,238,0.16)' : f < 0.72 ? 'rgba(167,139,250,0.15)' : 'rgba(251,146,60,0.15)';
        ctx.fillRect(padL + i * bw + 1, padT + gh - bh, Math.max(1, bw - 2), bh);
      }

      // Unity diagonal dashed line
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.beginPath();
      ctx.moveTo(dbToX(-60), dbToY(-60));
      ctx.lineTo(dbToX(0), dbToY(0));
      ctx.stroke();
      ctx.restore();

      // Transfer curve
      const grad = ctx.createLinearGradient(padL, 0, w - padR, 0);
      grad.addColorStop(0, '#22d3ee');
      grad.addColorStop(0.55, '#a78bfa');
      grad.addColorStop(1, '#fb923c');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.4;
      if (!lowSpec) {
        ctx.shadowColor = 'rgba(34,211,238,0.45)';
        ctx.shadowBlur = 8;
      }
      ctx.beginPath();
      const steps = lowSpec ? 48 : 80;
      for (let i = 0; i <= steps; i++) {
        const db = -60 + (60 * i) / steps;
        const { outDb } = computeTransferDb(db, s);
        const px = dbToX(db);
        const py = dbToY(outDb);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Threshold labels
      const markers: { db: number; label: string; color: string; show: boolean }[] = [
        { db: s.gate.thr, label: 'GATE', color: '#22d3ee', show: s.gate.on },
        { db: s.comp.thr, label: 'COMP', color: '#a78bfa', show: s.comp.on },
        { db: s.lim.thr, label: 'LIMIT', color: '#fb923c', show: s.lim.on },
        { db: s.lim.ceiling, label: 'CEIL', color: '#f87171', show: s.lim.on },
      ];
      ctx.font = 'bold 8px "JetBrains Mono", monospace';
      markers.forEach((m, idx) => {
        if (!m.show) return;
        const mx = dbToX(m.db);
        ctx.strokeStyle = m.color;
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.moveTo(mx, padT);
        ctx.lineTo(mx, h - padB);
        ctx.stroke();
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = m.color;
        ctx.fillText(m.label, Math.min(w - 30, mx + 2), padT + 9 + (idx % 2) * 10);
      });
      ctx.globalAlpha = 1;

      // Live operating dot
      const dotX = dbToX(inDb);
      const dotY = dbToY(calc.outDb);
      ctx.fillStyle = clip ? '#ef4444' : '#ffffff';
      ctx.beginPath();
      ctx.arc(dotX, dotY, lowSpec ? 3.5 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = clip ? '#fca5a5' : '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    };

    tick();
    const id = window.setInterval(tick, intervalMs);
    return () => window.clearInterval(id);
  }, [lowSpec]);

  const inPct = useMemo(() => clamp(((meterSnap.inDb + 60) / 60) * 100, 0, 100), [meterSnap.inDb]);
  const outPct = useMemo(() => clamp(((meterSnap.outDb + 60) / 60) * 100, 0, 100), [meterSnap.outDb]);
  const inPeakPct = clamp(((meterSnap.inPeak + 60) / 60) * 100, 0, 100);
  const outPeakPct = clamp(((meterSnap.outPeak + 60) / 60) * 100, 0, 100);

  return (
    <div className="flex flex-col gap-1.5 min-h-[290px] xl:min-h-[340px] text-slate-100">
      {/* Header bar: Presets + Test Signal */}
      <div className="sw-panel rounded-md px-2.5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded bg-cyan-500/15 border border-cyan-400/50 flex items-center justify-center">
            <Sliders className="w-3.5 h-3.5 text-cyan-300" />
          </div>
          <div>
            <div className="font-display text-xs font-bold tracking-wider text-white flex items-center gap-1.5">
              COM · GATE · LIMITER
              <span className="px-1.5 py-0.5 rounded text-[8px] font-mono-tech bg-sky-500/20 border border-sky-400/50 text-sky-200">
                CH{String(channelNumber).padStart(2, '0')} · {channelName}
              </span>
              {lowSpec && (
                <span className="px-1 py-0.5 rounded text-[8px] font-mono-tech bg-emerald-500/20 border border-emerald-400/40 text-emerald-300">
                  LITE
                </span>
              )}
            </div>
            <div className="text-[9px] font-mono-tech text-slate-400">
              {audioEngine.mode !== 'off'
                ? 'Đang xử lý Web Audio DSP thực tế (Gate → Comp → Safety Limiter)'
                : 'Bộ xử lý động lực 3 tầng thời gian thực — sẵn sàng liên kết'}
            </div>
          </div>
        </div>

        {/* Presets */}
        <div className="flex flex-wrap items-center gap-1">
          {(Object.keys(PRESETS) as PresetKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => applyPreset(key)}
              className={`px-2 py-1 rounded text-[9.5px] font-semibold border cursor-pointer transition-colors ${
                activePreset === key
                  ? key === 'bypass'
                    ? 'bg-red-500/25 border-red-400 text-red-200'
                    : 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                  : 'bg-[#1e3046] border-slate-700/80 text-slate-300 hover:border-cyan-500/60'
              }`}
            >
              {PRESETS[key].label}
            </button>
          ))}
          <button
            type="button"
            onClick={handleReset}
            className="px-2 py-1 rounded text-[9.5px] font-semibold border border-slate-700 bg-[#1e3046] text-slate-300 hover:border-amber-400/70 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" /> Mặc định
          </button>
        </div>

        {/* Live Signal Source Indicator */}
        <div className="flex items-center gap-1.5 bg-[#1c2d42] border border-slate-700/70 rounded px-2 py-1 text-[9px] font-mono-tech">
          <Volume2 className="w-3 h-3 text-cyan-400" />
          <span className={audioEngine.mode === 'mic' ? 'text-emerald-300 font-bold' : 'text-slate-400'}>
            {audioEngine.mode === 'mic' ? 'MIC / LIVE IN' : 'CHỜ TÍN HIỆU THẬT'}
          </span>
        </div>
      </div>

      {/* Main Middle Row: Transfer Curve + Meters */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_210px] gap-2">
        <div className="sw-panel rounded-md p-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[9.5px] font-mono-tech px-0.5">
            <span className="text-cyan-300 font-semibold flex items-center gap-1">
              <Activity className="w-3 h-3" /> TRANSFER CURVE &amp; RTA
            </span>
            <div className="flex items-center gap-2">
              <span
                className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold border ${
                  meterSnap.gateOpen
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-slate-800 border-slate-600 text-slate-400'
                }`}
              >
                {meterSnap.gateOpen ? 'GATE OPEN' : 'GATE CLOSE'}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold border ${
                  meterSnap.clip
                    ? 'bg-red-500/30 border-red-400 text-red-200'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                CLIP
              </span>
            </div>
          </div>
          <canvas
            ref={canvasRef}
            className="w-full h-[142px] rounded border border-slate-800 block bg-[#070d14]"
          />
          {/* Signal chain strip */}
          <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
            {CHAIN_ITEMS.map((item, idx) => {
              const isActive = item.id === activeChain;
              return (
                <React.Fragment key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChain(item.id);
                      if (item.target) {
                        onNavigateTab(item.target);
                      } else {
                        setStatusHint(`Đang xem tầng ${item.label} trong chuỗi xử lý.`);
                      }
                    }}
                    className={`px-2 py-0.5 rounded text-[8.5px] font-semibold border whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-cyan-500/25 border-cyan-400/70 text-cyan-100'
                        : 'bg-[#0c141d] border-slate-700/80 text-slate-300 hover:border-cyan-500/50'
                    }`}
                  >
                    {item.label}
                  </button>
                  {idx < CHAIN_ITEMS.length - 1 && (
                    <span className="text-slate-300 text-[9px] select-none">›</span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Meters + Gain Reduction */}
        <div className="sw-panel rounded-md p-2.5 flex flex-col justify-between gap-2">
          <div className="grid grid-cols-2 gap-2.5 h-[108px]">
            {/* INPUT */}
            <div className="flex flex-col items-center gap-1">
              <div className="relative w-6 flex-1 rounded bg-[#070d14] border border-slate-800 overflow-hidden">
                <div
                  className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-emerald-500 via-cyan-400 to-amber-400"
                  style={{ height: `${inPct}%` }}
                />
                <div
                  className="absolute left-0 right-0 h-[2px] bg-white/90"
                  style={{ bottom: `${inPeakPct}%` }}
                />
              </div>
              <span className="text-[8.5px] font-mono-tech text-slate-400">IN</span>
              <span className="text-[9px] font-mono-tech text-cyan-200">{meterSnap.inDb.toFixed(1)}</span>
            </div>

            {/* OUTPUT */}
            <div className="flex flex-col items-center gap-1">
              <div className="relative w-6 flex-1 rounded bg-[#070d14] border border-slate-800 overflow-hidden">
                <div
                  className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-cyan-500 via-violet-400 to-orange-400"
                  style={{ height: `${outPct}%` }}
                />
                <div
                  className="absolute left-0 right-0 h-[2px] bg-amber-200"
                  style={{ bottom: `${outPeakPct}%` }}
                />
              </div>
              <span className="text-[8.5px] font-mono-tech text-slate-400">OUT</span>
              <span className="text-[9px] font-mono-tech text-orange-200">{meterSnap.outDb.toFixed(1)}</span>
            </div>
          </div>

          <div className="space-y-1.5 border-t border-slate-800/80 pt-2">
            {[
              { label: 'GR GATE', val: meterSnap.gateGr, max: 40, color: 'bg-cyan-400' },
              { label: 'GR COMP', val: meterSnap.compGr, max: 20, color: 'bg-violet-400' },
              { label: 'GR LIM', val: meterSnap.limGr, max: 16, color: 'bg-orange-400' },
            ].map((bar) => (
              <div key={bar.label}>
                <div className="flex justify-between text-[8.5px] font-mono-tech mb-0.5">
                  <span className="text-slate-400">{bar.label}</span>
                  <span className="text-slate-200">-{bar.val.toFixed(1)} dB</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-900 overflow-hidden">
                  <div
                    className={`h-full ${bar.color}`}
                    style={{ width: `${clamp((bar.val / bar.max) * 100, 0, 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Three Processing Module Panels */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-2">
        {/* GATE / EXPANDER */}
        <div
          className={`sw-panel rounded-md p-2.5 flex flex-col gap-2 ${
            state.gate.on ? 'border-cyan-500/40' : 'opacity-65'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-display font-bold tracking-wider text-cyan-300">
              1. GATE / EXPANDER
            </span>
            <button
              type="button"
              onClick={() => updateGate({ on: !state.gate.on })}
              className={`px-2 py-0.5 rounded text-[8.5px] font-bold border cursor-pointer ${
                state.gate.on
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {state.gate.on ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <DynKnob label="Thr" value={state.gate.thr} min={-60} max={0} step={0.5} defaultValue={-38} display={`${state.gate.thr}dB`} color="#22d3ee" onChange={(v) => updateGate({ thr: v })} />
            <DynKnob label="Range" value={state.gate.range} min={0} max={80} step={1} defaultValue={42} display={`${state.gate.range}dB`} color="#22d3ee" onChange={(v) => updateGate({ range: v })} />
            <DynKnob label="Attack" value={state.gate.attack} min={0.1} max={100} step={0.1} defaultValue={2} display={`${state.gate.attack}ms`} color="#22d3ee" onChange={(v) => updateGate({ attack: v })} />
            <DynKnob label="Rel" value={state.gate.release} min={10} max={1000} step={5} defaultValue={180} display={`${state.gate.release}ms`} color="#22d3ee" onChange={(v) => updateGate({ release: v })} />
            <DynKnob label="Hold" value={state.gate.hold} min={0} max={500} step={5} defaultValue={40} display={`${state.gate.hold}ms`} color="#38bdf8" onChange={(v) => updateGate({ hold: v })} />
            <DynKnob label="Hyst" value={state.gate.hyst} min={0} max={12} step={0.5} defaultValue={3} display={`${state.gate.hyst}dB`} color="#38bdf8" onChange={(v) => updateGate({ hyst: v })} />
            <DynKnob label="HPF" value={state.gate.hpf} min={20} max={1000} step={5} defaultValue={80} display={`${state.gate.hpf}Hz`} color="#67e8f9" onChange={(v) => updateGate({ hpf: v })} />
            <DynKnob label="LPF" value={state.gate.lpf} min={1000} max={20000} step={250} defaultValue={12000} display={`${(state.gate.lpf / 1000).toFixed(1)}k`} color="#67e8f9" onChange={(v) => updateGate({ lpf: v })} />
          </div>
        </div>

        {/* COMPRESSOR */}
        <div
          className={`sw-panel rounded-md p-2.5 flex flex-col gap-2 ${
            state.comp.on ? 'border-violet-500/40' : 'opacity-65'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-display font-bold tracking-wider text-violet-300">
              2. COMPRESSOR
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => updateComp({ autoRel: !state.comp.autoRel })}
                className={`px-1.5 py-0.5 rounded text-[8px] font-semibold border cursor-pointer ${
                  state.comp.autoRel
                    ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                A.REL
              </button>
              <button
                type="button"
                onClick={() => updateComp({ autoMakeup: !state.comp.autoMakeup })}
                className={`px-1.5 py-0.5 rounded text-[8px] font-semibold border cursor-pointer ${
                  state.comp.autoMakeup
                    ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                A.MKP
              </button>
              <button
                type="button"
                onClick={() => updateComp({ on: !state.comp.on })}
                className={`px-2 py-0.5 rounded text-[8.5px] font-bold border cursor-pointer ${
                  state.comp.on
                    ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {state.comp.on ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1">
            {COMP_MODELS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => updateComp({ model: m })}
                className={`px-1.5 py-0.5 rounded text-[8px] font-semibold border cursor-pointer ${
                  state.comp.model === m
                    ? 'bg-violet-500/30 border-violet-400 text-violet-100'
                    : 'bg-[#0b131c] border-slate-700/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-4 gap-2">
            <DynKnob label="Thr" value={state.comp.thr} min={-48} max={0} step={0.5} defaultValue={-18} display={`${state.comp.thr}dB`} color="#a78bfa" onChange={(v) => updateComp({ thr: v })} />
            <DynKnob label="Ratio" value={state.comp.ratio} min={1} max={20} step={0.1} defaultValue={3.5} display={`${state.comp.ratio}:1`} color="#a78bfa" onChange={(v) => updateComp({ ratio: v })} />
            <DynKnob label="Attack" value={state.comp.attack} min={0.1} max={200} step={0.5} defaultValue={12} display={`${state.comp.attack}ms`} color="#a78bfa" onChange={(v) => updateComp({ attack: v })} />
            <DynKnob label="Rel" value={state.comp.release} min={10} max={1000} step={5} defaultValue={180} display={`${state.comp.release}ms`} color="#a78bfa" onChange={(v) => updateComp({ release: v })} />
            <DynKnob label="Knee" value={state.comp.knee} min={0} max={24} step={1} defaultValue={12} display={`${state.comp.knee}dB`} color="#c4b5fd" onChange={(v) => updateComp({ knee: v })} />
            <DynKnob label="Makeup" value={state.comp.makeup} min={0} max={24} step={0.5} defaultValue={4} display={`+${state.comp.makeup}`} color="#c4b5fd" onChange={(v) => updateComp({ makeup: v })} />
            <DynKnob label="Mix" value={state.comp.mix} min={0} max={100} step={1} defaultValue={100} display={`${state.comp.mix}%`} color="#c4b5fd" onChange={(v) => updateComp({ mix: v })} />
            <DynKnob label="SC HPF" value={state.comp.sc} min={20} max={500} step={5} defaultValue={120} display={`${state.comp.sc}Hz`} color="#c4b5fd" onChange={(v) => updateComp({ sc: v })} />
          </div>
        </div>

        {/* LIMITER / CLIPPER */}
        <div
          className={`sw-panel rounded-md p-2.5 flex flex-col gap-2 ${
            state.lim.on ? 'border-orange-500/40' : 'opacity-65'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10.5px] font-display font-bold tracking-wider text-orange-300">
              3. LIMITER / CLIPPER
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => updateLim({ truePeak: !state.lim.truePeak })}
                className={`px-1.5 py-0.5 rounded text-[8px] font-semibold border cursor-pointer flex items-center gap-0.5 ${
                  state.lim.truePeak
                    ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                <ShieldCheck className="w-2.5 h-2.5" /> TP
              </button>
              <button
                type="button"
                onClick={() => updateLim({ on: !state.lim.on })}
                className={`px-2 py-0.5 rounded text-[8.5px] font-bold border cursor-pointer ${
                  state.lim.on
                    ? 'bg-orange-500/25 border-orange-400 text-orange-100'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {state.lim.on ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div className="flex gap-1">
            {LIM_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => updateLim({ mode: m })}
                className={`flex-1 py-0.5 rounded text-[8.5px] font-semibold border cursor-pointer ${
                  state.lim.mode === m
                    ? 'bg-orange-500/30 border-orange-400 text-orange-100'
                    : 'bg-[#0b131c] border-slate-700/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-4 gap-2">
            <DynKnob label="Ceil" value={state.lim.ceiling} min={-12} max={0} step={0.1} defaultValue={-0.8} display={`${state.lim.ceiling}dB`} color="#fb923c" onChange={(v) => updateLim({ ceiling: v })} />
            <DynKnob label="Thr" value={state.lim.thr} min={-24} max={0} step={0.5} defaultValue={-3} display={`${state.lim.thr}dB`} color="#fb923c" onChange={(v) => updateLim({ thr: v })} />
            <DynKnob label="Rel" value={state.lim.release} min={5} max={500} step={5} defaultValue={80} display={`${state.lim.release}ms`} color="#fdba74" onChange={(v) => updateLim({ release: v })} />
            <DynKnob label="Look" value={state.lim.lookahead} min={0} max={10} step={0.5} defaultValue={2.5} display={`${state.lim.lookahead}ms`} color="#fdba74" onChange={(v) => updateLim({ lookahead: v })} />
          </div>

          {/* 3-card Limiter Telemetry Strip */}
          <div className="mt-auto grid grid-cols-3 gap-1.5 font-mono-tech">
            <div className="rounded bg-[#0a121b] border border-slate-800/90 px-2 py-1.5 text-center">
              <div className="text-[7.5px] text-slate-400 uppercase tracking-wide">Trước Lim</div>
              <div className="text-[11px] font-bold text-cyan-200 leading-tight mt-0.5">
                {clamp(meterSnap.outDb + meterSnap.limGr, -60, 6).toFixed(1)} dB
              </div>
            </div>
            <div className="rounded bg-[#0a121b] border border-orange-500/35 px-2 py-1.5 text-center">
              <div className="text-[7.5px] text-orange-300/90 uppercase tracking-wide">GR Lim</div>
              <div className="text-[11px] font-bold text-orange-300 leading-tight mt-0.5">
                -{meterSnap.limGr.toFixed(1)} dB
              </div>
            </div>
            <div className="rounded bg-[#0a121b] border border-slate-800/90 px-2 py-1.5 text-center">
              <div className="text-[7.5px] text-slate-400 uppercase tracking-wide">Đỉnh Out</div>
              <div className={`text-[11px] font-bold leading-tight mt-0.5 ${meterSnap.outPeak >= -0.5 ? 'text-red-300' : 'text-emerald-300'}`}>
                {meterSnap.outPeak.toFixed(1)} dB
              </div>
            </div>
          </div>

          <div className="rounded bg-[#0a121b] border border-slate-800/80 px-2.5 py-2 flex items-center justify-between text-[9px] font-mono-tech">
            <span className="text-slate-400">Chế độ đỉnh thực:</span>
            <span className={state.lim.truePeak ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
              {state.lim.truePeak ? 'TRUE PEAK GUARD ON' : 'SAMPLE PEAK'}
            </span>
          </div>
        </div>
      </div>

      {/* Footer Actions: Natural / Auto / Undo / SENSE / AMOUNT */}
      <div className="sw-panel rounded-md px-2.5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleNatural}
            className="px-2.5 py-1 rounded bg-[#0d1924] border border-cyan-500/40 text-[9.5px] font-semibold text-cyan-200 hover:bg-cyan-500/20 flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" /> Natural
          </button>
          <button
            type="button"
            onClick={handleAuto}
            className="px-2.5 py-1 rounded bg-[#0d1924] border border-violet-500/40 text-[9.5px] font-semibold text-violet-200 hover:bg-violet-500/20 flex items-center gap-1 cursor-pointer"
          >
            <Wand2 className="w-3 h-3" /> Auto
          </button>
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="px-2.5 py-1 rounded bg-[#0d1924] border border-slate-700 text-[9.5px] font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
          >
            <Undo2 className="w-3 h-3" /> Undo ({undoStack.length})
          </button>
          <button
            type="button"
            onClick={handleSense}
            className="px-3 py-1 rounded bg-gradient-to-r from-cyan-600/35 to-amber-500/35 border border-amber-400/70 text-[9.5px] font-bold text-amber-100 hover:brightness-115 flex items-center gap-1 cursor-pointer"
          >
            <Zap className="w-3 h-3" /> SENSE
          </button>
        </div>

        <p className="text-[9.5px] text-slate-400 flex-1 min-w-[180px] text-center truncate">
          {statusHint}
        </p>

        <div className="flex items-center gap-2">
          <span className="text-[9px] font-mono-tech text-slate-400 uppercase">Amount</span>
          <input
            type="range"
            min={0}
            max={100}
            value={state.amount}
            onChange={(e) => {
              setActivePreset('custom');
              setState((prev) => ({ ...prev, amount: Number(e.target.value) }));
            }}
            className="sw-slider w-24"
          />
          <span className="text-[10px] font-mono-tech font-bold text-cyan-200 w-9 text-right">
            {state.amount}%
          </span>
        </div>
      </div>
    </div>
  );
});
