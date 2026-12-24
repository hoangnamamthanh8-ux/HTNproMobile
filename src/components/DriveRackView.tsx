import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { audioEngine } from '../utils/audioEngine';

export interface DriveRackViewProps {
  onNotify?: (msg: string) => void;
}

type WayId = 'SUB' | 'LOW' | 'MID' | 'HIGH';
type WayMode = 2 | 3 | 4;
type SlopeId = 'OFF' | '12BW' | '24LR' | '24BW' | '48LR';

const ACTIVE_WAYS_MAP: Record<WayMode, WayId[]> = {
  2: ['LOW', 'HIGH'],
  3: ['LOW', 'MID', 'HIGH'],
  4: ['SUB', 'LOW', 'MID', 'HIGH'],
};

interface WayConfig {
  hpf: number;
  hpfSlope: SlopeId;
  lpf: number;
  lpfSlope: SlopeId;
  gain: number;
  delay: number;
  invert: boolean;
  limiter: number;
  comp: number;
}

interface DriveRackState {
  wayMode: WayMode;
  ways: Record<WayId, WayConfig>;
  assigns: WayId[];
  matrix: boolean[][];
}

const STORAGE_KEY = 'htnprox_driverack_dsp_v3';
const WAYS: WayId[] = ['SUB', 'LOW', 'MID', 'HIGH'];
const WAY_COLOR: Record<WayId, string> = {
  SUB: '#ff4038',
  LOW: '#ffb400',
  MID: '#2ee66b',
  HIGH: '#00cfff',
};
const SOURCES = ['MASTER L', 'MASTER R', 'AUX1', 'AUX2', 'AUX3', 'AUX4', 'MON1', 'MON2'];
const SOURCE_COLORS = ['#ff6a00', '#ff6a00', '#00cfff', '#00cfff', '#00cfff', '#00cfff', '#2ee66b', '#2ee66b'];
const OUT_COUNT = 6;

const SLOPES: { id: SlopeId; order: number; lr: boolean }[] = [
  { id: 'OFF', order: 0, lr: false },
  { id: '12BW', order: 2, lr: false },
  { id: '24LR', order: 4, lr: true },
  { id: '24BW', order: 4, lr: false },
  { id: '48LR', order: 8, lr: true },
];

const clampFreq = (f: number) => Math.min(20000, Math.max(20, f));
const fmtFreq = (f: number) => {
  if (f >= 1000) {
    const k = f / 1000;
    return `${k >= 10 ? k.toFixed(1).replace(/\.0$/, '') : k.toFixed(2).replace(/0$/, '')} kHz`;
  }
  return `${Math.round(f)} Hz`;
};

function defaultWays(): Record<WayId, WayConfig> {
  return {
    SUB: { hpf: 35, hpfSlope: '24BW', lpf: 100, lpfSlope: '24LR', gain: 2, delay: 0, invert: false, limiter: -4, comp: -16 },
    LOW: { hpf: 100, hpfSlope: '24LR', lpf: 800, lpfSlope: '24LR', gain: 0, delay: 0.4, invert: false, limiter: -6, comp: -18 },
    MID: { hpf: 800, hpfSlope: '24LR', lpf: 3500, lpfSlope: '24LR', gain: -1, delay: 0.2, invert: false, limiter: -6, comp: -18 },
    HIGH: { hpf: 3500, hpfSlope: '24LR', lpf: 20000, lpfSlope: 'OFF', gain: -2, delay: 0.1, invert: false, limiter: -8, comp: -20 },
  };
}

function defaultMatrix(): boolean[][] {
  const m = SOURCES.map(() => Array.from({ length: OUT_COUNT }, () => false));
  [
    [2, 0],
    [0, 1],
    [1, 2],
    [0, 3],
    [1, 3],
    [0, 4],
    [1, 5],
  ].forEach(([r, c]) => {
    m[r][c] = true;
  });
  return m;
}

function defaultState(wayMode: WayMode = 4): DriveRackState {
  const ways = defaultWays();
  if (wayMode === 2) {
    ways.LOW = { ...ways.LOW, hpf: 35, hpfSlope: '24BW', lpf: 1800, lpfSlope: '24LR' };
    ways.HIGH = { ...ways.HIGH, hpf: 1800, hpfSlope: '24LR', lpf: 20000, lpfSlope: 'OFF' };
    return {
      wayMode,
      ways,
      assigns: ['LOW', 'LOW', 'LOW', 'HIGH', 'HIGH', 'HIGH'],
      matrix: defaultMatrix(),
    };
  }
  if (wayMode === 3) {
    ways.LOW = { ...ways.LOW, hpf: 35, hpfSlope: '24BW', lpf: 140, lpfSlope: '24LR' };
    ways.MID = { ...ways.MID, hpf: 140, hpfSlope: '24LR', lpf: 2400, lpfSlope: '24LR' };
    ways.HIGH = { ...ways.HIGH, hpf: 2400, hpfSlope: '24LR', lpf: 20000, lpfSlope: 'OFF' };
    return {
      wayMode,
      ways,
      assigns: ['LOW', 'LOW', 'MID', 'MID', 'HIGH', 'HIGH'],
      matrix: defaultMatrix(),
    };
  }
  return {
    wayMode: 4,
    ways,
    assigns: ['SUB', 'LOW', 'LOW', 'MID', 'HIGH', 'HIGH'],
    matrix: defaultMatrix(),
  };
}

function loadState(): DriveRackState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem('htnprox_driverack_dsp_v2');
    if (!raw) return defaultState();
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return defaultState();
    const wayMode: WayMode = p.wayMode === 2 || p.wayMode === 3 || p.wayMode === 4 ? p.wayMode : 4;
    const ways = defaultWays();
    if (p.ways && typeof p.ways === 'object') {
      WAYS.forEach((w) => {
        if (p.ways[w]) ways[w] = { ...ways[w], ...p.ways[w] };
      });
    }
    const assigns: WayId[] =
      Array.isArray(p.assigns) && p.assigns.length === OUT_COUNT
        ? p.assigns.map((v: unknown) => (WAYS.includes(v as WayId) ? (v as WayId) : 'LOW'))
        : defaultState(wayMode).assigns;
    const matrix: boolean[][] =
      Array.isArray(p.matrix) && p.matrix.length === SOURCES.length
        ? p.matrix.map((row: unknown) =>
            Array.isArray(row) && row.length === OUT_COUNT
              ? row.map((v) => v === true)
              : Array.from({ length: OUT_COUNT }, () => false)
          )
        : defaultMatrix();
    return { wayMode, ways, assigns, matrix };
  } catch {
    return defaultState();
  }
}

function evalWayDb(way: WayConfig, freq: number): number {
  let mag = 1;
  const hp = SLOPES.find((s) => s.id === way.hpfSlope) ?? SLOPES[2];
  if (hp.order > 0) {
    const ratio = way.hpf / freq;
    mag *= hp.lr
      ? 1 / (1 + Math.pow(ratio, hp.order))
      : 1 / Math.sqrt(1 + Math.pow(ratio, 2 * hp.order));
  }
  const lp = SLOPES.find((s) => s.id === way.lpfSlope) ?? SLOPES[2];
  if (lp.order > 0) {
    const ratio = freq / way.lpf;
    mag *= lp.lr
      ? 1 / (1 + Math.pow(ratio, lp.order))
      : 1 / Math.sqrt(1 + Math.pow(ratio, 2 * lp.order));
  }
  return 20 * Math.log10(Math.max(mag, 1e-5)) + way.gain;
}

interface MiniFaderProps {
  label: string;
  value: number;
  color: string;
  format: (v: number) => string;
  onChange: (v: number) => void;
  log?: boolean;
  min?: number;
  max?: number;
}

function MiniFader({
  label,
  value,
  color,
  format,
  onChange,
  log = false,
  min = -12,
  max = 12,
}: MiniFaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const norm = log
    ? Math.log10(clampFreq(value) / 20) / 3
    : (Math.min(max, Math.max(min, value)) - min) / (max - min);

  const applyY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const w = Math.min(1, Math.max(0, (rect.bottom - 8 - clientY) / Math.max(1, rect.height - 16)));
    if (log) onChange(Math.round(20 * Math.pow(10, w * 3)));
    else onChange(Math.round((min + w * (max - min)) * 2) / 2);
  };

  return (
    <div className="flex flex-col items-center gap-1 select-none">
      <span className="font-mono-tech text-[8.5px] font-bold tracking-wider" style={{ color }}>
        {label}
      </span>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={log ? 20 : min}
        aria-valuemax={log ? 20000 : max}
        aria-valuenow={Math.round(value)}
        onPointerDown={(e) => {
          draggingRef.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          applyY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) applyY(e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        onWheel={(e) => {
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          if (log) onChange(Math.round(clampFreq(value * (dir > 0 ? 1.122 : 0.891))));
          else onChange(Math.min(max, Math.max(min, Math.round((value + dir * 0.5) * 2) / 2)));
        }}
        className="relative w-6 h-[68px] rounded-full bg-[#0d1317] border border-[#24323b] cursor-ns-resize touch-none"
      >
        <div
          className="absolute bottom-1 left-1/2 -translate-x-1/2 w-[3px] rounded-full"
          style={{
            height: `${Math.max(4, norm * 88)}%`,
            backgroundColor: color,
            boxShadow: `0 0 6px ${color}`,
          }}
        />
        <div
          className="absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-4 h-2.5 rounded-sm border border-white/80 bg-[#182026]"
          style={{
            bottom: `${8 + norm * 82}%`,
            boxShadow: `0 0 8px ${color}88`,
          }}
        />
      </div>
      <span className="font-mono-tech text-[8.5px] font-bold text-slate-200 whitespace-nowrap">
        {format(value)}
      </span>
    </div>
  );
}

export function DriveRackView({ onNotify }: DriveRackViewProps) {
  const [state, setState] = useState<DriveRackState>(loadState);
  const [activeWay, setActiveWay] = useState<WayId>('LOW');
  const [dragSplit, setDragSplit] = useState<number | null>(null);
  const [size, setSize] = useState({ w: 860, h: 250 });

  const graphWrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  // Sync active way with real Web Audio crossover filter
  useEffect(() => {
    const w = state.ways[activeWay];
    audioEngine.syncDriveRack({
      enabled: true,
      masterOn: true,
      selectedWay: activeWay,
      hpf: w.hpf,
      hpfOff: w.hpfSlope === 'OFF',
      lpf: w.lpf,
      lpfOff: w.lpfSlope === 'OFF',
      gainDb: w.gain,
      muted: false,
    });
  }, [activeWay, state.ways]);

  useEffect(() => {
    const el = graphWrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 120 && r.height > 80) {
        setSize({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = size.w;
  const H = size.h;
  const pL = 36;
  const pR = 10;
  const pT = 26;
  const pB = 22;
  const pw = Math.max(50, W - pL - pR);
  const ph = Math.max(50, H - pT - pB);
  const maxDb = 15;
  const minDb = -45;

  const xOf = (f: number) => pL + (Math.log10(clampFreq(f) / 20) / 3) * pw;
  const yOf = (db: number) => pT + ((maxDb - Math.max(minDb, Math.min(maxDb, db))) / (maxDb - minDb)) * ph;
  const freqOfX = (x: number) => clampFreq(20 * Math.pow(10, ((x - pL) / pw) * 3));
  const fs = Math.min(13, Math.max(9.5, W * 0.015));
  const ticks = W < 520 ? [20, 100, 1000, 10000] : [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

  const activeWays = ACTIVE_WAYS_MAP[state.wayMode];

  const wayPaths = useMemo(() => {
    const out: Record<WayId, string> = { SUB: '', LOW: '', MID: '', HIGH: '' };
    activeWays.forEach((w) => {
      const pts: string[] = [];
      for (let i = 0; i <= 160; i++) {
        const f = 20 * Math.pow(10, (i / 160) * 3);
        pts.push(`${i === 0 ? 'M' : 'L'}${xOf(f).toFixed(1)},${yOf(evalWayDb(state.ways[w], f)).toFixed(1)}`);
      }
      out[w] = pts.join(' ');
    });
    return out;
  }, [state.ways, activeWays, W, H]);

  const sumPath = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 160; i++) {
      const f = 20 * Math.pow(10, (i / 160) * 3);
      let sumPow = 0;
      activeWays.forEach((w) => {
        const lin = Math.pow(10, evalWayDb(state.ways[w], f) / 20);
        sumPow += lin * lin;
      });
      const db = sumPow > 0 ? 10 * Math.log10(sumPow) : minDb;
      pts.push(`${i === 0 ? 'M' : 'L'}${xOf(f).toFixed(1)},${yOf(db).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [state.ways, activeWays, W, H]);

  const splits = activeWays.slice(0, -1).map((lower, idx) => {
    const upper = activeWays[idx + 1];
    const freq = Math.sqrt(clampFreq(state.ways[lower].lpf) * clampFreq(state.ways[upper].hpf));
    return { lower, upper, freq };
  });

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragSplit === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const nextFreq = Math.round(freqOfX(x));
    const sp = splits[dragSplit];
    if (!sp) return;
    setState((prev) => ({
      ...prev,
      ways: {
        ...prev.ways,
        [sp.lower]: {
          ...prev.ways[sp.lower],
          lpf: Math.max(prev.ways[sp.lower].hpf + 10, nextFreq),
          lpfSlope: prev.ways[sp.lower].lpfSlope === 'OFF' ? '24LR' : prev.ways[sp.lower].lpfSlope,
        },
        [sp.upper]: {
          ...prev.ways[sp.upper],
          hpf: Math.min(prev.ways[sp.upper].lpf - 10, nextFreq),
          hpfSlope: prev.ways[sp.upper].hpfSlope === 'OFF' ? '24LR' : prev.ways[sp.upper].hpfSlope,
        },
      },
    }));
  };

  const updateWay = (w: WayId, patch: Partial<WayConfig>) => {
    setState((prev) => ({
      ...prev,
      ways: { ...prev.ways, [w]: { ...prev.ways[w], ...patch } },
    }));
  };

  const toggleMatrix = (r: number, c: number) => {
    setState((prev) => ({
      ...prev,
      matrix: prev.matrix.map((row, ri) =>
        ri === r ? row.map((v, ci) => (ci === c ? !v : v)) : row
      ),
    }));
  };

  const handleSelectWayMode = (mode: WayMode) => {
    const nextDef = defaultState(mode);
    setState((prev) => ({
      ...prev,
      wayMode: mode,
      ways: nextDef.ways,
      assigns: nextDef.assigns,
    }));
    const validWays = ACTIVE_WAYS_MAP[mode];
    if (!validWays.includes(activeWay)) setActiveWay(validWays[0]);
    onNotify?.(`Đã chuyển chế độ chia loa: ${mode}-WAY (${validWays.join(' / ')})`);
  };

  const cycleAssign = (col: number) => {
    setState((prev) => {
      const pool = ACTIVE_WAYS_MAP[prev.wayMode];
      const curIdx = pool.indexOf(prev.assigns[col]);
      const nextWay = pool[(curIdx + 1) % pool.length];
      const next = prev.assigns.map((a, i) => (i === col ? nextWay : a));
      onNotify?.(`OUT${col + 1} → ${nextWay}`);
      return { ...prev, assigns: next };
    });
  };

  const activeCfg = state.ways[activeWay];
  const activeCol = WAY_COLOR[activeWay];

  return (
    <div className="flex flex-col flex-1 min-h-0 rounded-lg overflow-hidden border border-[#1c262d] bg-black text-[#e8eef2] select-none">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#07090b] border-b border-[#1c262d]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-display text-xs font-extrabold tracking-widest text-[#00cfff]">
            CHIA WAY DSP
          </span>
          {/* 2-WAY / 3-WAY / 4-WAY Mode Switcher */}
          <div className="flex items-center rounded border border-[#24323b] bg-[#0d1317] p-0.5 gap-0.5">
            {([2, 3, 4] as WayMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => handleSelectWayMode(m)}
                aria-pressed={state.wayMode === m}
                className={`px-2 py-0.5 rounded text-[9.5px] font-black font-mono-tech cursor-pointer transition-all ${
                  state.wayMode === m
                    ? 'bg-[#00cfff] text-black shadow-[0_0_8px_rgba(0,207,255,0.6)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {m}WAY
              </button>
            ))}
          </div>
          <span className="text-[9.5px] font-mono-tech text-[#8b9aa4]">
            {state.wayMode}-Way Crossover · Matrix 8×6
          </span>
        </div>
        <div className="flex items-center gap-1">
          {activeWays.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setActiveWay(w)}
              className="px-2 py-0.5 rounded text-[9.5px] font-extrabold cursor-pointer transition-all"
              style={
                activeWay === w
                  ? { backgroundColor: WAY_COLOR[w], color: '#000', boxShadow: `0 0 10px ${WAY_COLOR[w]}88` }
                  : { backgroundColor: '#0e1419', color: WAY_COLOR[w], border: `1px solid ${WAY_COLOR[w]}44` }
              }
            >
              {w}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setState(defaultState(state.wayMode));
              onNotify?.(`Đã reset Chia way ${state.wayMode}-Way mặc định`);
            }}
            title="Reset mặc định"
            className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#24323b] bg-[#0e1419] text-[9.5px] font-bold text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" /> RESET
          </button>
        </div>
      </div>

      {/* Top 45%: Interactive SVG 4-Way Crossover Graph */}
      <div ref={graphWrapRef} className="relative h-[230px] sm:h-[250px] bg-black">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="absolute inset-0 w-full h-full touch-none"
          onPointerMove={handleSvgPointerMove}
          onPointerUp={() => setDragSplit(null)}
          onPointerLeave={() => setDragSplit(null)}
        >
          {/* dB horizontal grid */}
          {[12, 6, 0, -6, -12, -24, -36].map((db) => (
            <g key={db} pointerEvents="none">
              <line
                x1={pL}
                x2={W - pR}
                y1={yOf(db)}
                y2={yOf(db)}
                stroke={db === 0 ? '#3d4d57' : '#1c262d'}
                strokeWidth={db === 0 ? 1.4 : 1}
              />
              <text
                x={pL - 6}
                y={yOf(db) + 3.5}
                textAnchor="end"
                fontSize={fs - 1}
                fill="#7d8f99"
                fontFamily="monospace"
              >
                {db > 0 ? `+${db}` : db}
              </text>
            </g>
          ))}

          {/* Frequency vertical grid */}
          {ticks.map((f) => (
            <g key={f} pointerEvents="none">
              <line x1={xOf(f)} x2={xOf(f)} y1={pT} y2={H - pB} stroke="#182228" />
              <text
                x={xOf(f)}
                y={H - 6}
                textAnchor="middle"
                fontSize={fs - 1}
                fill="#7d8f99"
                fontFamily="monospace"
              >
                {f >= 1000 ? `${f / 1000}k` : f}
              </text>
            </g>
          ))}

          {/* Translucent band fills */}
          {activeWays.map((w) => (
            <path
              key={`fill-${w}`}
              d={`${wayPaths[w]} L${W - pR},${H - pB} L${pL},${H - pB} Z`}
              fill={WAY_COLOR[w]}
              opacity={activeWay === w ? 0.18 : 0.08}
              pointerEvents="none"
            />
          ))}

          {/* Dashed white power-sum curve */}
          <path
            d={sumPath}
            fill="none"
            stroke="#ffffff"
            strokeWidth={1.6}
            strokeDasharray="7 5"
            opacity={0.55}
            pointerEvents="none"
          />

          {/* Main curves */}
          {activeWays.map((w) => (
            <path
              key={w}
              d={wayPaths[w]}
              fill="none"
              stroke={WAY_COLOR[w]}
              strokeWidth={activeWay === w ? 3.5 : 2.1}
              opacity={activeWay === w ? 1 : 0.58}
              style={{
                filter: activeWay === w ? `drop-shadow(0 0 6px ${WAY_COLOR[w]}88)` : 'none',
                cursor: 'pointer',
              }}
              onClick={() => setActiveWay(w)}
            />
          ))}

          {/* Wide transparent hit area for clicking ways */}
          {activeWays.map((w) => (
            <path
              key={`hit-${w}`}
              d={wayPaths[w]}
              fill="none"
              stroke="transparent"
              strokeWidth={18}
              style={{ cursor: 'pointer' }}
              onClick={() => setActiveWay(w)}
            />
          ))}

          {/* Glowing Way Labels */}
          {activeWays.map((w) => {
            const cfg = state.ways[w];
            const midF = Math.sqrt(clampFreq(cfg.hpf) * clampFreq(cfg.lpf));
            const lx = Math.min(W - pR - 30, Math.max(pL + 30, xOf(midF)));
            const ly = Math.max(pT + 20, Math.min(H - pB - 14, yOf(evalWayDb(cfg, midF)) - 12));
            return (
              <g key={`lbl-${w}`} opacity={activeWay === w ? 1 : 0.72} pointerEvents="none">
                <text
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  fontSize={fs + 3}
                  fontWeight={800}
                  fill={WAY_COLOR[w]}
                  style={{ filter: `drop-shadow(0 0 4px ${WAY_COLOR[w]})` }}
                >
                  {w}
                </text>
                <text
                  x={lx}
                  y={ly + fs + 2}
                  textAnchor="middle"
                  fontSize={fs - 1.5}
                  fill="#8b9aa4"
                  fontFamily="monospace"
                >
                  {fmtFreq(cfg.hpf)}–{cfg.lpfSlope === 'OFF' ? '20k' : fmtFreq(cfg.lpf)}
                </text>
              </g>
            );
          })}

          {/* Draggable Vertical Crossover Split Lines */}
          {splits.map((sp, idx) => {
            const sx = xOf(sp.freq);
            const col = WAY_COLOR[sp.upper];
            return (
              <g
                key={sp.lower}
                style={{ cursor: 'ew-resize', touchAction: 'none' }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  (e.currentTarget as SVGGElement).setPointerCapture?.(e.pointerId);
                  setDragSplit(idx);
                  setActiveWay(sp.upper);
                }}
              >
                <rect x={sx - 20} y={pT} width={40} height={ph} fill="transparent" />
                <line
                  x1={sx}
                  x2={sx}
                  y1={pT}
                  y2={H - pB}
                  stroke={col}
                  strokeWidth={dragSplit === idx ? 2.6 : 1.4}
                  strokeDasharray="4 4"
                  opacity={0.92}
                />
                <circle
                  cx={sx}
                  cy={yOf(state.ways[sp.upper].gain - 6)}
                  r={dragSplit === idx ? 12 : 10}
                  fill="#0b0f12"
                  stroke={col}
                  strokeWidth={2.8}
                />
                <rect
                  x={Math.min(W - pR - 80, Math.max(pL, sx - 40))}
                  y={pT - 21}
                  width={80}
                  height={18}
                  rx={5}
                  fill="#0b0f12"
                  stroke={col}
                />
                <text
                  x={Math.min(W - pR - 40, Math.max(pL + 40, sx))}
                  y={pT - 8}
                  textAnchor="middle"
                  fontSize={fs - 0.5}
                  fontWeight={700}
                  fill={col}
                  fontFamily="monospace"
                >
                  {fmtFreq(sp.freq)}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Floating Mini-Fader Box for Active Way */}
        <div
          className="absolute right-2 bottom-2 rounded-lg border bg-black/80 px-2.5 py-1.5 backdrop-blur-sm"
          style={{ borderColor: `${activeCol}88` }}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-sm font-extrabold leading-none" style={{ color: activeCol }}>
              {activeWay}
            </span>
            <span className="font-mono-tech text-[9.5px] text-[#8b9aa4]">
              {fmtFreq(activeCfg.hpf)}–{activeCfg.lpfSlope === 'OFF' ? '20k' : fmtFreq(activeCfg.lpf)}
            </span>
          </div>
          <div className="flex gap-2.5">
            <MiniFader
              label="HPF"
              log
              value={activeCfg.hpf}
              color={activeCol}
              format={fmtFreq}
              onChange={(hpf) => updateWay(activeWay, { hpf })}
            />
            <MiniFader
              label="LPF"
              log
              value={activeCfg.lpf}
              color={activeCol}
              format={fmtFreq}
              onChange={(lpf) => updateWay(activeWay, { lpf })}
            />
            <MiniFader
              label="GAIN"
              value={activeCfg.gain}
              color={activeCol}
              format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
              onChange={(gain) => updateWay(activeWay, { gain })}
            />
          </div>
          <div className="flex items-center gap-1 mt-1.5 pt-1 border-t border-[#1c262d]">
            <select
              value={activeCfg.hpfSlope}
              onChange={(e) => updateWay(activeWay, { hpfSlope: e.target.value as SlopeId })}
              title="HPF Slope"
              className="bg-[#0b1014] border border-[#24323b] rounded px-1 py-0.5 font-mono-tech text-[8.5px] text-slate-200 cursor-pointer"
            >
              {SLOPES.map((s) => (
                <option key={s.id} value={s.id}>
                  HP {s.id}
                </option>
              ))}
            </select>
            <select
              value={activeCfg.lpfSlope}
              onChange={(e) => updateWay(activeWay, { lpfSlope: e.target.value as SlopeId })}
              title="LPF Slope"
              className="bg-[#0b1014] border border-[#24323b] rounded px-1 py-0.5 font-mono-tech text-[8.5px] text-slate-200 cursor-pointer"
            >
              {SLOPES.map((s) => (
                <option key={s.id} value={s.id}>
                  LP {s.id}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Bottom 55%: 8×6 Routing Matrix */}
      <div className="border-t border-[#1c262d] flex-1 min-h-[235px]">
        <div
          className="grid h-full gap-px bg-[#1c262d]"
          style={{
            gridTemplateColumns: '86px repeat(6, 1fr)',
            gridTemplateRows: '40px repeat(8, minmax(26px, 1fr))',
          }}
        >
          <div className="bg-[#07090b] flex items-center justify-center font-mono-tech text-[8.5px] text-[#6d7f8a]">
            IN \ OUT
          </div>
          {state.assigns.map((way, col) => {
            const c = WAY_COLOR[way];
            return (
              <button
                key={col}
                type="button"
                onClick={() => cycleAssign(col)}
                title={`OUT${col + 1} (${way}) — chạm để đổi way`}
                className="bg-[#07090b] flex flex-col items-center justify-center leading-none cursor-pointer hover:bg-[#10161b] transition-colors"
                style={{ boxShadow: `inset 0 3px 0 ${c}` }}
              >
                <span className="font-mono-tech text-[8.5px] text-[#8b9aa4]">OUT{col + 1}</span>
                <span className="text-[13px] font-extrabold mt-0.5" style={{ color: c }}>
                  {way}
                </span>
              </button>
            );
          })}

          {SOURCES.map((src, row) => {
            const anyOn = state.matrix[row].some(Boolean);
            return (
              <React.Fragment key={src}>
                <div className="bg-[#07090b] flex items-center px-2 min-w-0">
                  <span
                    className="font-mono-tech text-[10px] font-bold truncate"
                    style={{ color: SOURCE_COLORS[row], opacity: anyOn ? 1 : 0.48 }}
                  >
                    {src}
                  </span>
                </div>
                {state.assigns.map((way, col) => {
                  const on = state.matrix[row][col];
                  const c = WAY_COLOR[way];
                  return (
                    <button
                      key={col}
                      type="button"
                      onClick={() => toggleMatrix(row, col)}
                      aria-pressed={on}
                      aria-label={`${src} tới OUT${col + 1} ${way}`}
                      className="bg-black w-full h-full grid place-items-center cursor-pointer hover:bg-[#0b1014] transition-colors"
                    >
                      <span
                        className="rounded-full block transition-all"
                        style={
                          on
                            ? {
                                width: 20,
                                height: 20,
                                backgroundColor: c,
                                border: '2px solid rgba(255,255,255,0.88)',
                                boxShadow: `0 0 13px ${c}`,
                              }
                            : {
                                width: 10,
                                height: 10,
                                backgroundColor: '#232e35',
                                border: '1px solid #333f47',
                              }
                        }
                      />
                    </button>
                  );
                })}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
