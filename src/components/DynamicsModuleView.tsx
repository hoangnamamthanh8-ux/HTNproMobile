import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, ChevronRight, Power, Sparkles, Undo2 } from 'lucide-react';
import { audioEngine } from '../utils/audioEngine';

type CompModel = 'Diode Bridge' | 'VCA' | 'FET' | 'Opto' | 'Tube';
type LimMode = 'Smooth' | 'Hard' | 'Safe';
type SourceKind = 'mic';

interface DynamicsState {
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
    model: CompModel;
    autoRel: boolean;
    autoMakeup: boolean;
  };
  lim: {
    on: boolean;
    ceiling: number;
    thr: number;
    release: number;
    lookahead: number;
    mode: LimMode;
    truePeak: boolean;
  };
}

interface DynamicsModuleViewProps {
  audioMode: 'off' | 'mic';
  onNotify?: (msg: string) => void;
}

const STORAGE_KEY = 'htnprox_dynamics_v1';

const DEFAULT_STATE: DynamicsState = {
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
};

const CHAIN_STAGES = [
  'Saturation',
  'Tone',
  'EQ',
  'Cleaner',
  'Transients',
  'Compressor',
  'Clipper',
];

function cloneState(s: DynamicsState): DynamicsState {
  return JSON.parse(JSON.stringify(s));
}

function loadState(): DynamicsState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneState(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      gate: { ...DEFAULT_STATE.gate, ...(parsed.gate || {}) },
      comp: { ...DEFAULT_STATE.comp, ...(parsed.comp || {}) },
      lim: { ...DEFAULT_STATE.lim, ...(parsed.lim || {}) },
    };
  } catch {
    return cloneState(DEFAULT_STATE);
  }
}

function calcGateGr(inDb: number, g: DynamicsState['gate']): number {
  if (!g.on || inDb >= g.thr) return 0;
  return -Math.min(g.range, (g.thr - inDb) * 1.4);
}

function calcCompGr(inDb: number, c: DynamicsState['comp']): number {
  if (!c.on) return 0;
  const over = inDb - c.thr;
  const slope = 1 - 1 / Math.max(1, c.ratio);
  if (over <= -c.knee / 2) return 0;
  if (over >= c.knee / 2) return -over * slope;
  const x = over + c.knee / 2;
  return -(slope * x * x) / (2 * Math.max(1, c.knee));
}

function evalTransfer(inDb: number, s: DynamicsState, amountPct: number): number {
  const amt = amountPct / 100;
  let lvl = inDb + calcGateGr(inDb, s.gate) * amt;
  const cGr = calcCompGr(lvl, s.comp) * amt;
  const makeup = s.comp.on
    ? s.comp.autoMakeup
      ? Math.min(12, Math.abs(cGr) * 0.7)
      : s.comp.makeup
    : 0;
  lvl = lvl + cGr * (s.comp.mix / 100) + makeup * (s.comp.mix / 100);
  if (s.lim.on && lvl > s.lim.thr) {
    const target = Math.min(lvl, s.lim.ceiling);
    lvl = lvl + (target - lvl) * amt;
    if (amt >= 0.99) lvl = Math.min(lvl, s.lim.ceiling);
  }
  return Math.max(-70, lvl);
}

function liveNoiseFloorDb(): number {
  return -60;
}

interface ArcKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  color: string;
  size?: number;
  fmt?: (v: number) => string;
  onStart?: () => void;
  onChange: (v: number) => void;
}

function ArcKnob({
  label,
  value,
  min,
  max,
  unit = '',
  color,
  size = 62,
  fmt,
  onStart,
  onChange,
}: ArcKnobProps) {
  const norm = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const angle = -135 + norm * 270;
  const r = 40;
  const circ = 2 * Math.PI * r;
  const arcLen = circ * 0.75;
  const dragRef = useRef<{ y: number; v: number } | null>(null);
  const text = fmt
    ? fmt(value)
    : Math.abs(value) >= 100
      ? Math.round(value).toString()
      : value.toFixed(value % 1 === 0 ? 0 : 1);

  return (
    <div className="flex flex-col items-center gap-0.5 min-w-0">
      <div
        className="knob-touch relative shrink-0"
        style={{ width: size, height: size }}
        role="slider"
        tabIndex={0}
        aria-label={label || 'knob'}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value * 10) / 10}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          dragRef.current = { y: e.clientY, v: value };
          onStart?.();
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const sens = e.shiftKey ? 600 : 160;
          const next = dragRef.current.v + ((dragRef.current.y - e.clientY) / sens) * (max - min);
          onChange(Math.min(max, Math.max(min, next)));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onWheel={(e) => {
          e.preventDefault();
          onChange(Math.min(max, Math.max(min, value - Math.sign(e.deltaY) * ((max - min) / 60))));
        }}
        onKeyDown={(e) => {
          const step = (max - min) / 50;
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(Math.min(max, value + step));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(Math.max(min, value - step));
          }
        }}
      >
        <svg viewBox="0 0 100 100" className="w-full h-full block">
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${arcLen} ${circ}`}
            transform="rotate(135 50 50)"
          />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${arcLen * norm} ${circ}`}
            transform="rotate(135 50 50)"
            style={{ filter: `drop-shadow(0 0 5px ${color}99)` }}
          />
          <circle cx="50" cy="50" r="29" fill="#181820" stroke="#31313d" strokeWidth="2" />
          <g transform={`rotate(${angle} 50 50)`}>
            <line
              x1="50"
              y1="50"
              x2="50"
              y2="25"
              stroke={color}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </g>
        </svg>
        <span className="pointer-events-none absolute inset-0 flex items-end justify-center pb-0.5 font-mono-tech text-[9px] font-bold text-slate-100">
          {text}
        </span>
      </div>
      {label && (
        <span className="text-[9px] font-semibold tracking-wider text-[#9d9aab] text-center leading-tight truncate max-w-full">
          {label}
          {unit ? <span className="text-[#696678] ml-0.5">{unit}</span> : null}
        </span>
      )}
    </div>
  );
}

function PowerBtn({
  on,
  onClick,
  label,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-all ${
        on
          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-[0_0_10px_rgba(74,222,128,0.45)]'
          : 'bg-[#1a1a22] border-[#393948] text-slate-500 hover:text-slate-300'
      }`}
    >
      <Power className="w-3.5 h-3.5" />
    </button>
  );
}

function SegChoice<T extends string>({
  options,
  value,
  color,
  onChange,
}: {
  options: T[];
  value: T;
  color: string;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            aria-pressed={active}
            className="px-2 py-0.5 rounded-md border text-[10px] font-bold cursor-pointer transition-all whitespace-nowrap"
            style={
              active
                ? {
                    backgroundColor: color,
                    color: '#09090d',
                    borderColor: 'transparent',
                    boxShadow: `0 0 10px ${color}66`,
                  }
                : {
                    backgroundColor: 'rgba(0,0,0,0.32)',
                    color: '#b4b1c2',
                    borderColor: '#2d2d39',
                  }
            }
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

function TogglePill({
  on,
  onClick,
  label,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold cursor-pointer transition-colors ${
        on
          ? 'border-[#22d3ee] bg-[#22d3ee]/20 text-[#67e8f9]'
          : 'border-[#2d2d39] bg-black/30 text-[#8f8ca0] hover:text-white'
      }`}
    >
      {label}: {on ? 'ON' : 'OFF'}
    </button>
  );
}

function GrBar({ gr, max, color }: { gr: number; max: number; color: string }) {
  const pct = Math.min(100, (Math.max(0, gr) / max) * 100);
  return (
    <div className="w-4 shrink-0 flex flex-col items-center gap-1">
      <div className="relative flex-1 w-2.5 min-h-[110px] rounded-full bg-[#09090d] border border-[#2d2d39] overflow-hidden">
        <div
          className="absolute top-0 left-0 right-0 transition-all duration-75 rounded-full"
          style={{
            height: `${pct}%`,
            backgroundColor: color,
            boxShadow: pct > 2 ? `0 0 8px ${color}` : 'none',
          }}
        />
      </div>
      <span className="font-mono-tech text-[8px] font-bold text-[#9d9aab]">GR</span>
      <span className="font-mono-tech text-[8px] font-bold" style={{ color }}>
        {gr.toFixed(0)}
      </span>
    </div>
  );
}

function LevelMeter({
  label,
  db,
  peak,
  color,
}: {
  label: string;
  db: number;
  peak: number;
  color: string;
}) {
  const norm = Math.min(100, Math.max(0, ((db + 60) / 60) * 100));
  const peakNorm = Math.min(100, Math.max(0, ((peak + 60) / 60) * 100));
  return (
    <div className="w-7 sm:w-8 shrink-0 flex flex-col items-center gap-1">
      <span className="text-[8.5px] font-black tracking-wider text-[#a6a3b5]">{label}</span>
      <div className="relative flex-1 w-3.5 min-h-[150px] rounded-full bg-[#08080c] border border-[#2d2d39] overflow-hidden">
        <div
          className="absolute bottom-0 left-0 right-0 rounded-full transition-all duration-75"
          style={{
            height: `${norm}%`,
            background: `linear-gradient(0deg, #22c55e 0%, ${color} 72%, #ef4444 100%)`,
          }}
        />
        <div
          className="absolute left-0 right-0 h-[2px] bg-white"
          style={{ bottom: `${peakNorm}%` }}
        />
      </div>
      <span className="font-mono-tech text-[8.5px] font-bold" style={{ color }}>
        {db.toFixed(0)}
      </span>
    </div>
  );
}

export function DynamicsModuleView({ audioMode, onNotify }: DynamicsModuleViewProps) {
  const [state, setState] = useState<DynamicsState>(loadState);
  const [history, setHistory] = useState<DynamicsState[]>([]);
  const [source, setSource] = useState<SourceKind>('mic');
  const [amount, setAmount] = useState<number>(100);
  const [stage, setStage] = useState<string>('Compressor');
  const [presetMode, setPresetMode] = useState<'natural' | 'auto' | null>(null);
  const [hint, setHint] = useState<string>(
    'Kéo knob lên/xuống để chỉnh (Shift = mịn, lăn chuột / phím ↑↓ cũng được).'
  );
  const [meters, setMeters] = useState({
    t: 0,
    inp: -18,
    out: -14,
    preLim: -12,
    peakIn: -12,
    peakOut: -8,
    gGR: 0,
    cGR: 0,
    lGR: 0,
    gateOpen: true,
    clip: false,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const sourceRef = useRef(source);
  const amountRef = useRef(amount);
  const peakInRef = useRef(-60);
  const peakOutRef = useRef(-60);

  useEffect(() => {
    stateRef.current = state;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);
  useEffect(() => {
    sourceRef.current = source;
  }, [source]);
  useEffect(() => {
    amountRef.current = amount;
  }, [amount]);

  const pushUndo = () => {
    setHistory((h) => [...h.slice(-19), cloneState(stateRef.current)]);
  };

  const handleUndo = () => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setState(prev);
      setHint('Đã hoàn tác bước chỉnh trước đó.');
      onNotify?.('Đã hoàn tác Dynamics');
      return h.slice(0, -1);
    });
  };

  // Live Web Audio RMS bridge (real input only, -60 dB when idle)
  useEffect(() => {
    const start = performance.now();
    const iv = window.setInterval(() => {
      const t = (performance.now() - start) / 1000;
      const real = audioEngine.getRmsPeakDb();
      const inp = real ? Math.max(-60, Math.min(0, real.peakDb)) : liveNoiseFloorDb();
      const s = stateRef.current;
      const amt = amountRef.current / 100;
      const gGRRaw = calcGateGr(inp, s.gate) * amt;
      const afterGate = inp + gGRRaw;
      const cGRRaw = calcCompGr(afterGate, s.comp) * amt;
      const makeup = s.comp.on
        ? s.comp.autoMakeup
          ? Math.min(12, Math.abs(cGRRaw) * 0.7)
          : s.comp.makeup
        : 0;
      const preLim = afterGate + cGRRaw * (s.comp.mix / 100) + makeup * (s.comp.mix / 100);
      let out = preLim;
      let lGR = 0;
      let clip = false;
      if (s.lim.on && preLim > s.lim.thr) {
        const capped = Math.min(preLim, s.lim.ceiling);
        out = preLim + (capped - preLim) * amt;
        if (amt >= 0.99) out = Math.min(out, s.lim.ceiling);
        lGR = Math.max(0, preLim - out);
        clip = preLim >= s.lim.ceiling - 0.1;
      }
      peakInRef.current = Math.max(inp, peakInRef.current - 0.25);
      peakOutRef.current = Math.max(out, peakOutRef.current - 0.25);
      setMeters({
        t,
        inp,
        out,
        preLim,
        peakIn: peakInRef.current,
        peakOut: peakOutRef.current,
        gGR: Math.abs(gGRRaw),
        cGR: Math.abs(cGRRaw),
        lGR,
        gateOpen: !s.gate.on || inp >= s.gate.thr,
        clip,
      });
    }, 60);
    return () => window.clearInterval(iv);
  }, [audioMode]);

  // Transfer Curve + RTA Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, Math.floor(rect.width));
    const h = Math.max(165, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#09090d';
    ctx.fillRect(0, 0, w, h);

    const pL = 28;
    const pR = 10;
    const pT = 10;
    const pB = 18;
    const pw = w - pL - pR;
    const ph = h - pT - pB;
    const toX = (db: number) => pL + ((Math.max(-60, Math.min(0, db)) + 60) / 60) * pw;
    const toY = (db: number) => pT + (1 - (Math.max(-60, Math.min(0, db)) + 60) / 60) * ph;

    // Background RTA bars (strictly real FFT data only — blank when offline)
    const realBands = audioEngine.sampleLogBands(38, 25, 18000);
    if (realBands) {
      const bars = realBands.length;
      for (let i = 0; i < bars; i++) {
        const n = i / bars;
        const val = Math.max(0, Math.min(1, (realBands[i] + 85) / 65));
        if (val <= 0.01) continue;
        const bh = ph * val;
        const hue = 265 - n * 85;
        ctx.fillStyle = `hsla(${hue}, 90%, 62%, 0.34)`;
        ctx.fillRect(pL + n * pw + 1, pT + ph - bh, Math.max(2, pw / bars - 2.5), bh);
      }
    }

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.fillStyle = 'rgba(220,218,235,0.55)';
    ctx.font = '9px monospace';
    ctx.lineWidth = 1;
    [-60, -48, -36, -24, -12, 0].forEach((db) => {
      ctx.beginPath();
      ctx.moveTo(toX(db), pT);
      ctx.lineTo(toX(db), pT + ph);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pL, toY(db));
      ctx.lineTo(pL + pw, toY(db));
      ctx.stroke();
      ctx.fillText(String(db), toX(db) - 7, h - 5);
      ctx.fillText(String(db), 4, toY(db) + 3);
    });
    ctx.fillText('IN dB →', pL + pw - 42, h - 5);

    // Gate shaded zone
    if (state.gate.on) {
      ctx.fillStyle = 'rgba(239,68,68,0.13)';
      ctx.fillRect(pL, pT, Math.max(0, toX(state.gate.thr) - pL), ph);
    }

    // Transfer curve fill
    ctx.beginPath();
    for (let db = -60; db <= 0; db += 1) {
      const x = toX(db);
      const y = toY(evalTransfer(db, state, amount));
      if (db === -60) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let db = 0; db >= -60; db -= 1) {
      ctx.lineTo(toX(db), toY(db));
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(167,139,250,0.20)';
    ctx.fill();

    // Unity diagonal line
    ctx.strokeStyle = 'rgba(255,255,255,0.26)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(toX(-60), toY(-60));
    ctx.lineTo(toX(0), toY(0));
    ctx.stroke();
    ctx.setLineDash([]);

    // Main transfer curve
    const grad = ctx.createLinearGradient(pL, 0, pL + pw, 0);
    grad.addColorStop(0, '#22d3ee');
    grad.addColorStop(0.55, '#a78bfa');
    grad.addColorStop(1, '#fb923c');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.6;
    ctx.shadowColor = 'rgba(167,139,250,0.8)';
    ctx.shadowBlur = 7;
    ctx.beginPath();
    for (let db = -60; db <= 0; db += 0.75) {
      const x = toX(db);
      const y = toY(evalTransfer(db, state, amount));
      if (db === -60) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Threshold markers
    const markers: [number, string, string, boolean][] = [
      [state.gate.thr, '#22d3ee', 'GATE', state.gate.on],
      [state.comp.thr, '#a78bfa', 'COMP', state.comp.on],
      [state.lim.thr, '#fb923c', 'LIMIT', state.lim.on],
    ];
    ctx.font = 'bold 9px sans-serif';
    markers.forEach(([db, col, lbl, on], idx) => {
      if (!on) return;
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.78;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(toX(db), pT);
      ctx.lineTo(toX(db), pT + ph);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = col;
      ctx.fillText(`${lbl} ${db.toFixed(0)}`, Math.min(pL + pw - 52, toX(db) + 4), pT + 11 + idx * 12);
    });

    if (state.lim.on) {
      ctx.strokeStyle = '#fb923c';
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(pL, toY(state.lim.ceiling));
      ctx.lineTo(pL + pw, toY(state.lim.ceiling));
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fb923c';
      ctx.fillText(`CEILING ${state.lim.ceiling.toFixed(1)}`, pL + 5, toY(state.lim.ceiling) - 4);
    }

    // Live operating point
    const ox = toX(Math.max(-60, meters.inp));
    const oy = toY(Math.max(-60, meters.out));
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(ox, pT + ph);
    ctx.lineTo(ox, oy);
    ctx.lineTo(pL, oy);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(ox, oy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }, [meters, state, amount]);

  const setGate = (p: Partial<DynamicsState['gate']>) =>
    setState((prev) => ({ ...prev, gate: { ...prev.gate, ...p } }));
  const setComp = (p: Partial<DynamicsState['comp']>) =>
    setState((prev) => ({ ...prev, comp: { ...prev.comp, ...p } }));
  const setLim = (p: Partial<DynamicsState['lim']>) =>
    setState((prev) => ({ ...prev, lim: { ...prev.lim, ...p } }));

  const applySense = () => {
    pushUndo();
    if (source === 'mic') {
      setState({
        gate: { on: true, thr: -42, range: 36, attack: 1, release: 220, hold: 60, hyst: 4, hpf: 90, lpf: 10000 },
        comp: { on: true, thr: -20, ratio: 3, attack: 8, release: 160, knee: 14, makeup: 5, mix: 100, sc: 100, model: 'Opto', autoRel: true, autoMakeup: true },
        lim: { on: true, ceiling: -1, thr: -4, release: 90, lookahead: 2, mode: 'Safe', truePeak: true },
      });
      setHint('SENSE: nguồn Mic — Gate -42dB chống hú/rè, Comp Opto 3:1 mềm, Limiter Safe -1.0dB.');
    } else if (source === 'music') {
      setState({
        gate: { on: false, thr: -50, range: 20, attack: 5, release: 300, hold: 20, hyst: 2, hpf: 30, lpf: 18000 },
        comp: { on: true, thr: -14, ratio: 2, attack: 30, release: 240, knee: 16, makeup: 2.5, mix: 70, sc: 150, model: 'Diode Bridge', autoRel: true, autoMakeup: false },
        lim: { on: true, ceiling: -0.5, thr: -2.5, release: 60, lookahead: 4, mode: 'Smooth', truePeak: true },
      });
      setHint('SENSE: nguồn Music — tắt Gate, Comp Diode 2:1 parallel 70%, Limiter -0.5dB True Peak.');
    } else {
      setState({
        gate: { on: true, thr: -30, range: 55, attack: 0.5, release: 90, hold: 10, hyst: 2, hpf: 60, lpf: 16000 },
        comp: { on: true, thr: -16, ratio: 6, attack: 3, release: 110, knee: 6, makeup: 5, mix: 80, sc: 90, model: 'FET', autoRel: false, autoMakeup: false },
        lim: { on: true, ceiling: -0.6, thr: -2, release: 45, lookahead: 1.5, mode: 'Hard', truePeak: true },
      });
      setHint('SENSE: nguồn Drum — Gate nhanh -30dB, Comp FET 6:1 attack 3ms, Limiter Hard chặn đỉnh.');
    }
    onNotify?.(`Đã tối ưu SENSE cho nguồn ${source.toUpperCase()}`);
  };

  const applyPresetMode = (mode: 'natural' | 'auto') => {
    pushUndo();
    setPresetMode(mode);
    if (mode === 'natural') {
      setState((prev) => ({
        ...prev,
        comp: {
          ...prev.comp,
          on: true,
          ratio: Math.min(prev.comp.ratio, 2.5),
          knee: 18,
          attack: Math.max(prev.comp.attack, 20),
          mix: Math.min(prev.comp.mix, 80),
        },
        gate: {
          ...prev.gate,
          range: Math.min(prev.gate.range, 30),
          release: Math.max(prev.gate.release, 260),
        },
      }));
      setHint('Natural: ratio thấp, knee mềm, parallel mix — giữ dynamics tự nhiên.');
    } else {
      setState((prev) => ({
        ...prev,
        comp: { ...prev.comp, on: true, autoRel: true, autoMakeup: true },
        lim: { ...prev.lim, on: true, truePeak: true },
      }));
      setHint('Auto: bật Auto Release + Auto Makeup + True Peak, máy tự cân gain.');
    }
  };

  const fmtMs = (v: number) => (v < 10 ? v.toFixed(1) : String(Math.round(v)));
  const fmtHz = (v: number) =>
    v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : String(Math.round(v));

  const cardClass =
    'rounded-2xl border border-[#2a2a36] bg-[#12121a] shadow-[0_10px_28px_rgba(0,0,0,0.45)]';

  return (
    <div
      className="flex flex-col gap-2.5 text-slate-100 select-none rounded-xl p-2"
      style={{
        background:
          'radial-gradient(900px 300px at 50% -60px, rgba(124,58,237,0.22), transparent 65%), radial-gradient(600px 240px at 90% 0%, rgba(239,68,68,0.12), transparent 60%), #09090d',
      }}
    >
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <div className="text-[10px] font-black tracking-[0.26em] text-[#22d3ee]">
            HTNproX · MIXER MODULE
          </div>
          <h2 className="font-display text-lg sm:text-xl font-black tracking-wide leading-tight">
            COM <span className="text-[#a78bfa]">·</span> GATE{' '}
            <span className="text-[#fb923c]">·</span> LIMITER
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[9.5px] font-bold text-[#9d9aab] uppercase tracking-wider">Nguồn vào:</span>
          <span
            className={`px-2.5 py-1 rounded-md border text-[10px] font-bold uppercase ${
              audioMode === 'mic'
                ? 'border-[#2ee66b] bg-[#2ee66b]/15 text-[#2ee66b]'
                : 'border-[#2a2a36] bg-[#12121a] text-[#9d9aab]'
            }`}
          >
            {audioMode === 'mic' ? 'LIVE MIC' : 'CHỜ TÍN HIỆU'}
          </span>
        </div>
      </header>

      {/* Top Visualizer: INPUT Meter | Transfer Curve + RTA | OUTPUT Meter */}
      <section className={`${cardClass} px-2.5 sm:px-3.5 py-2.5`}>
        <div className="flex items-stretch gap-2 sm:gap-3.5">
          <LevelMeter label="INPUT" db={meters.inp} peak={meters.peakIn} color="#facc15" />
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pb-1">
              <span className="text-[10.5px] font-black tracking-widest flex items-center gap-1.5">
                <AudioLines className="w-3.5 h-3.5 text-[#a78bfa]" /> TRANSFER CURVE + RTA
              </span>
              <span className="font-mono-tech text-[10.5px] text-[#9d9aab]">
                GR Gate <b className="text-[#22d3ee]">{meters.gGR.toFixed(1)}</b> · Comp{' '}
                <b className="text-[#a78bfa]">{meters.cGR.toFixed(1)}</b> · Lim{' '}
                <b className="text-[#fb923c]">{meters.lGR.toFixed(1)} dB</b>
              </span>
              <span
                className={`ml-auto text-[9.5px] font-black px-2 py-0.5 rounded-full ${
                  meters.gateOpen
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-red-500/15 text-red-400'
                }`}
              >
                {meters.gateOpen ? '● GATE OPEN' : '● GATE CLOSE'}
              </span>
            </div>
            <canvas
              ref={canvasRef}
              className="w-full h-[178px] sm:h-[200px] rounded-xl border border-[#2a2a36] block"
            />
          </div>
          <LevelMeter label="OUTPUT" db={meters.out} peak={meters.peakOut} color="#fb923c" />
        </div>

        {/* Signal Chain Nav */}
        <nav className="flex items-center gap-0.5 sm:gap-1 mt-2 overflow-x-auto pb-0.5">
          {CHAIN_STAGES.map((st, idx) => (
            <span key={st} className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setStage(st)}
                aria-pressed={stage === st}
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-[10.5px] font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                  stage === st
                    ? 'bg-[#a78bfa] text-black border-transparent shadow-[0_0_12px_rgba(167,139,250,0.45)]'
                    : 'border-[#2a2a36] bg-black/30 text-[#9d9aab] hover:text-white'
                }`}
              >
                {st}
              </button>
              {idx < CHAIN_STAGES.length - 1 && (
                <ChevronRight className="w-3 h-3 text-[#55555f]" />
              )}
            </span>
          ))}
          <span className="ml-auto hidden md:block text-[10px] text-[#9d9aab] whitespace-nowrap pl-2">
            Đang chỉnh: <b className="text-white">{stage}</b>
          </span>
        </nav>
      </section>

      {/* 3 Processor Cards */}
      <main className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 items-stretch">
        {/* Card 1: GATE / EXPANDER */}
        <section className={`${cardClass} p-3 border-t-2 border-t-[#22d3ee]`}>
          <div className="flex items-center gap-2 mb-2">
            <PowerBtn
              on={state.gate.on}
              onClick={() => {
                pushUndo();
                setGate({ on: !state.gate.on });
              }}
              label="Bật/tắt Gate"
            />
            <div className="min-w-0">
              <h3 className="font-black tracking-wide text-[14px] leading-tight">
                GATE <span className="text-[#22d3ee]">/ EXPANDER</span>
              </h3>
              <div className="text-[10px] text-[#9d9aab]">Cắt rè · chống hú · mở khi có tiếng</div>
            </div>
            <span
              className={`ml-auto flex items-center gap-1 text-[9.5px] font-black px-2 py-0.5 rounded-full ${
                state.gate.on && meters.gateOpen
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-red-500/15 text-red-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  state.gate.on && meters.gateOpen
                    ? 'bg-emerald-400 shadow-[0_0_8px_#4ade80]'
                    : 'bg-red-500 shadow-[0_0_8px_#ef4444]'
                }`}
              />
              {state.gate.on && meters.gateOpen ? 'OPEN' : 'CLOSE'}
            </span>
          </div>
          <div
            className={`flex gap-2 transition-opacity ${
              state.gate.on ? '' : 'opacity-40 saturate-50 pointer-events-none'
            }`}
          >
            <div className="flex-1 grid grid-cols-4 gap-x-1 gap-y-2 justify-items-center">
              <ArcKnob label="Threshold" value={state.gate.thr} min={-60} max={0} unit="dB" color="#22d3ee" onStart={pushUndo} onChange={(v) => setGate({ thr: v })} />
              <ArcKnob label="Range" value={state.gate.range} min={0} max={80} unit="dB" color="#22d3ee" onStart={pushUndo} onChange={(v) => setGate({ range: v })} />
              <ArcKnob label="Attack" value={state.gate.attack} min={0.1} max={100} unit="ms" color="#22d3ee" fmt={fmtMs} onStart={pushUndo} onChange={(v) => setGate({ attack: v })} />
              <ArcKnob label="Release" value={state.gate.release} min={10} max={1000} unit="ms" color="#22d3ee" fmt={fmtMs} onStart={pushUndo} onChange={(v) => setGate({ release: v })} />
              <ArcKnob label="Hold" value={state.gate.hold} min={0} max={500} unit="ms" color="#38bdf8" fmt={fmtMs} onStart={pushUndo} onChange={(v) => setGate({ hold: v })} />
              <ArcKnob label="Hysteresis" value={state.gate.hyst} min={0} max={12} unit="dB" color="#38bdf8" onStart={pushUndo} onChange={(v) => setGate({ hyst: v })} />
              <ArcKnob label="HPF" value={state.gate.hpf} min={20} max={2000} unit="Hz" color="#67e8f9" fmt={fmtHz} onStart={pushUndo} onChange={(v) => setGate({ hpf: v })} />
              <ArcKnob label="LPF" value={state.gate.lpf} min={1000} max={20000} unit="Hz" color="#67e8f9" fmt={fmtHz} onStart={pushUndo} onChange={(v) => setGate({ lpf: v })} />
            </div>
            <GrBar gr={meters.gGR} max={60} color="#22d3ee" />
          </div>
        </section>

        {/* Card 2: COMPRESSOR */}
        <section className={`${cardClass} p-3 border-t-2 border-t-[#a78bfa]`}>
          <div className="flex items-center gap-2 mb-2">
            <PowerBtn
              on={state.comp.on}
              onClick={() => {
                pushUndo();
                setComp({ on: !state.comp.on });
              }}
              label="Bật/tắt Compressor"
            />
            <div className="min-w-0">
              <h3 className="font-black tracking-wide text-[14px] leading-tight">
                COMPRESSOR <span className="text-[#a78bfa]">/ {state.comp.model}</span>
              </h3>
              <div className="text-[10px] text-[#9d9aab]">Cân động lực · dày tiếng vocal & nhạc</div>
            </div>
          </div>
          <div
            className={`flex gap-2 transition-opacity ${
              state.comp.on ? '' : 'opacity-40 saturate-50 pointer-events-none'
            }`}
          >
            <div className="flex-1 grid grid-cols-4 gap-x-1 gap-y-2 justify-items-center">
              <ArcKnob label="Threshold" value={state.comp.thr} min={-48} max={0} unit="dB" color="#a78bfa" onStart={pushUndo} onChange={(v) => setComp({ thr: v })} />
              <ArcKnob label="Ratio" value={state.comp.ratio} min={1} max={20} unit=":1" color="#a78bfa" fmt={(v) => v.toFixed(1)} onStart={pushUndo} onChange={(v) => setComp({ ratio: v })} />
              <ArcKnob label="Attack" value={state.comp.attack} min={0.1} max={200} unit="ms" color="#a78bfa" fmt={fmtMs} onStart={pushUndo} onChange={(v) => setComp({ attack: v })} />
              <ArcKnob label="Release" value={state.comp.release} min={10} max={1000} unit="ms" color="#a78bfa" fmt={fmtMs} onStart={pushUndo} onChange={(v) => setComp({ release: v })} />
              <ArcKnob label="Knee" value={state.comp.knee} min={0} max={30} unit="dB" color="#c084fc" onStart={pushUndo} onChange={(v) => setComp({ knee: v })} />
              <ArcKnob label="Makeup" value={state.comp.makeup} min={0} max={24} unit="dB" color="#c084fc" fmt={(v) => v.toFixed(1)} onStart={pushUndo} onChange={(v) => setComp({ makeup: v })} />
              <ArcKnob label="Mix" value={state.comp.mix} min={0} max={100} unit="%" color="#c084fc" fmt={(v) => String(Math.round(v))} onStart={pushUndo} onChange={(v) => setComp({ mix: v })} />
              <ArcKnob label="SC Filter" value={state.comp.sc} min={20} max={500} unit="Hz" color="#c084fc" fmt={fmtHz} onStart={pushUndo} onChange={(v) => setComp({ sc: v })} />
            </div>
            <GrBar gr={meters.cGR} max={20} color="#facc15" />
          </div>
          <div
            className={`mt-2.5 flex flex-col gap-2 transition-opacity ${
              state.comp.on ? '' : 'opacity-40 pointer-events-none'
            }`}
          >
            <SegChoice
              options={['Diode Bridge', 'VCA', 'FET', 'Opto', 'Tube'] as CompModel[]}
              value={state.comp.model}
              color="#a78bfa"
              onChange={(model) => {
                pushUndo();
                setComp({ model });
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              <TogglePill
                on={state.comp.autoRel}
                onClick={() => setComp({ autoRel: !state.comp.autoRel })}
                label="Auto Release"
              />
              <TogglePill
                on={state.comp.autoMakeup}
                onClick={() => setComp({ autoMakeup: !state.comp.autoMakeup })}
                label="Auto Makeup"
              />
            </div>
          </div>
        </section>

        {/* Card 3: LIMITER / CLIPPER */}
        <section className={`${cardClass} p-3 border-t-2 border-t-[#fb923c]`}>
          <div className="flex items-center gap-2 mb-2">
            <PowerBtn
              on={state.lim.on}
              onClick={() => {
                pushUndo();
                setLim({ on: !state.lim.on });
              }}
              label="Bật/tắt Limiter"
            />
            <div className="min-w-0">
              <h3 className="font-black tracking-wide text-[14px] leading-tight">
                LIMITER <span className="text-[#fb923c]">/ CLIPPER</span>
              </h3>
              <div className="text-[10px] text-[#9d9aab]">Chặn đỉnh · bảo vệ loa / stream</div>
            </div>
            <span
              className={`ml-auto flex items-center gap-1 text-[9.5px] font-black px-2 py-0.5 rounded-full ${
                meters.clip
                  ? 'bg-red-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.85)]'
                  : 'bg-[#26262f] text-[#9d9aab]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${meters.clip ? 'bg-white' : 'bg-[#55555f]'}`} />
              CLIP
            </span>
          </div>
          <div
            className={`flex gap-2 transition-opacity ${
              state.lim.on ? '' : 'opacity-40 saturate-50 pointer-events-none'
            }`}
          >
            <div className="flex-1 grid grid-cols-4 gap-x-1 gap-y-2 justify-items-center">
              <ArcKnob label="Ceiling" value={state.lim.ceiling} min={-12} max={0} unit="dB" color="#fb923c" size={66} fmt={(v) => v.toFixed(1)} onStart={pushUndo} onChange={(v) => setLim({ ceiling: v })} />
              <ArcKnob label="Threshold" value={state.lim.thr} min={-24} max={0} unit="dB" color="#fb923c" size={66} onStart={pushUndo} onChange={(v) => setLim({ thr: v })} />
              <ArcKnob label="Release" value={state.lim.release} min={5} max={500} unit="ms" color="#fb923c" size={66} fmt={fmtMs} onStart={pushUndo} onChange={(v) => setLim({ release: v })} />
              <ArcKnob label="Lookahead" value={state.lim.lookahead} min={0} max={10} unit="ms" color="#fbbf24" size={66} fmt={(v) => v.toFixed(1)} onStart={pushUndo} onChange={(v) => setLim({ lookahead: v })} />
            </div>
            <GrBar gr={meters.lGR} max={16} color="#fb923c" />
          </div>
          <div
            className={`mt-2.5 flex flex-col gap-2 transition-opacity ${
              state.lim.on ? '' : 'opacity-40 pointer-events-none'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <SegChoice
                options={['Smooth', 'Hard', 'Safe'] as LimMode[]}
                value={state.lim.mode}
                color="#fb923c"
                onChange={(mode) => {
                  pushUndo();
                  setLim({ mode });
                }}
              />
              <TogglePill
                on={state.lim.truePeak}
                onClick={() => setLim({ truePeak: !state.lim.truePeak })}
                label="True Peak"
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center">
              {[
                ['Trước Lim', `${meters.preLim.toFixed(1)} dB`],
                ['GR Lim', `${meters.lGR.toFixed(1)} dB`],
                ['Đỉnh Out', `${meters.peakOut.toFixed(1)} dB`],
              ].map(([k, v]) => (
                <div
                  key={k}
                  className="rounded-lg bg-black/35 border border-[#2a2a36] px-1 py-1.5"
                >
                  <div className="text-[8.5px] font-bold tracking-wider text-[#9d9aab]">{k}</div>
                  <div className="font-mono-tech text-[11.5px] font-black text-[#fb923c]">{v}</div>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-[#9d9aab] leading-snug">
              {state.lim.mode === 'Safe'
                ? 'Safe: lookahead dài, release chậm — không méo, hợp master/stream.'
                : state.lim.mode === 'Hard'
                  ? 'Hard: cắt đỉnh gắt kiểu clipper — to, sáng, hợp drum/EDM.'
                  : 'Smooth: nén đỉnh mượt, ít pumping — hợp vocal & nhạc tổng.'}
              {state.lim.truePeak ? ' True Peak giữ đỉnh liên mẫu dưới ceiling.' : ''}
            </p>
          </div>
        </section>
      </main>

      {/* Footer Bar */}
      <footer className={`${cardClass} px-3 py-2 flex flex-wrap items-center gap-x-2.5 gap-y-2`}>
        <button
          type="button"
          onClick={() => applyPresetMode('natural')}
          aria-pressed={presetMode === 'natural'}
          className={`px-3.5 py-1.5 rounded-full text-[12px] font-bold border cursor-pointer transition-colors ${
            presetMode === 'natural'
              ? 'bg-emerald-400 text-black border-transparent'
              : 'border-[#2a2a36] text-[#d8d5e6] hover:border-emerald-400'
          }`}
        >
          Natural
        </button>
        <button
          type="button"
          onClick={() => applyPresetMode('auto')}
          aria-pressed={presetMode === 'auto'}
          className={`px-3.5 py-1.5 rounded-full text-[12px] font-bold border cursor-pointer transition-colors ${
            presetMode === 'auto'
              ? 'bg-[#22d3ee] text-black border-transparent'
              : 'border-[#2a2a36] text-[#d8d5e6] hover:border-[#22d3ee]'
          }`}
        >
          Auto
        </button>
        <button
          type="button"
          onClick={handleUndo}
          disabled={history.length === 0}
          className="flex items-center gap-1 px-3 py-1.5 rounded-full text-[12px] font-bold border border-[#2a2a36] text-[#d8d5e6] hover:border-white disabled:opacity-40 cursor-pointer"
        >
          <Undo2 className="w-3.5 h-3.5" /> Undo
        </button>
        <button
          type="button"
          onClick={applySense}
          className="flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[12px] font-black tracking-widest text-black bg-gradient-to-r from-[#22d3ee] via-[#a78bfa] to-[#fb923c] shadow-[0_0_18px_rgba(167,139,250,0.45)] hover:brightness-110 active:scale-[0.98] transition cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" /> SENSE
        </button>

        <div className="flex items-center gap-2 ml-auto">
          <span className="text-[9.5px] font-black tracking-widest text-[#9d9aab]">AMOUNT</span>
          <ArcKnob
            label=""
            value={amount}
            min={0}
            max={100}
            unit="%"
            color="#facc15"
            size={48}
            fmt={(v) => String(Math.round(v))}
            onChange={(v) => setAmount(Math.round(v))}
          />
        </div>
        {hint && (
          <p className="w-full text-[11px] text-[#cfd8e3] bg-black/35 border border-[#2a2a36] rounded-lg px-2.5 py-1.5">
            {hint}
          </p>
        )}
      </footer>
    </div>
  );
}
