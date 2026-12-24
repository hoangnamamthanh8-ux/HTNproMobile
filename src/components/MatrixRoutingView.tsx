import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Disc3,
  Grid,
  Headphones,
  Maximize2,
  Minimize2,
  Mic,
  Network,
  Power,
  RotateCcw,
  Shield,
  Sliders,
  SlidersVertical,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { ChannelStrip, SoftwareTab } from '../types/console';
import { audioEngine } from '../utils/audioEngine';

type TapMode = 'PRE' | 'POST';
type BusGroupKey = 'fx' | 'aux' | 'mon' | 'main';
type RoutingSubView = 'diagram' | 'matrix';

interface BusGroupDef {
  key: BusGroupKey;
  label: string;
  color: string;
  mode: TapMode;
  buses: string[];
}

interface BusColumnDef {
  name: string;
  fullName: string;
  color: string;
  mode: TapMode;
  group: BusGroupKey;
}

// Strictly follows the digital live mixer signal flow diagram:
// INPUT (CH1-CH32) -> GATE -> COMP -> EQ -> EQ OUT split to:
//   - FX SEND 1-2 (Orange) -> EFFECT RACK -> EFFECT RETURN 1-2 (to Main / AUX / MON)
//   - AUX SEND 1-8 (Green) -> AUX BUS 1-8 -> EQ BUS -> AUX MASTER FADER -> AUX OUT 1-8
//   - MON SEND 1-6 (Purple) -> MON BUS 1-6 -> EQ BUS -> MON MASTER FADER -> MON OUT 1-6
//   - MAIN (Blue) -> FADER / PAN -> MAIN L/R BUS -> MASTER EQ -> MASTER COMP -> LIMITER -> MAIN OUT L/R
const BUS_GROUPS: BusGroupDef[] = [
  { key: 'fx', label: 'FX', color: '#ff8a00', mode: 'POST', buses: ['FX 1', 'FX 2'] },
  {
    key: 'aux',
    label: 'AUX',
    color: '#2ee66b',
    mode: 'POST',
    buses: ['AUX 1', 'AUX 2', 'AUX 3', 'AUX 4', 'AUX 5', 'AUX 6', 'AUX 7', 'AUX 8'],
  },
  {
    key: 'mon',
    label: 'MON',
    color: '#b26bff',
    mode: 'POST',
    buses: ['MON 1', 'MON 2', 'MON 3', 'MON 4', 'MON 5', 'MON 6'],
  },
  { key: 'main', label: 'MAIN', color: '#38bdf8', mode: 'POST', buses: ['MAIN L/R'] },
];

const BUS_COLUMNS: BusColumnDef[] = BUS_GROUPS.flatMap((group) =>
  group.buses.map((name) => ({
    name,
    fullName: group.key === 'main' ? 'MAIN L/R BUS' : name,
    color: group.color,
    mode: group.mode,
    group: group.key,
  })),
);

const CH_COUNT = 32;
const BUS_COUNT = BUS_COLUMNS.length; // 17 real mixer buses
const STORAGE_KEY = 'htnprox_matrix_send_v2';
const METER_THRESHOLDS = [0.15, 0.35, 0.55, 0.75, 0.9];

function buildDefaultRouting(): boolean[][] {
  return Array.from({ length: CH_COUNT }, (_, chIdx) =>
    BUS_COLUMNS.map((col) => {
      if (col.group === 'main') return chIdx < 32;
      if (col.name === 'FX 1') return chIdx % 3 === 0;
      if (col.name === 'FX 2') return chIdx % 7 === 0;
      if (col.name === 'AUX 1') return chIdx % 2 === 0;
      if (col.name === 'AUX 2') return chIdx % 3 === 0;
      if (col.name === 'AUX 3') return chIdx < 8;
      if (col.name === 'MON 1') return chIdx % 4 === 0;
      if (col.name === 'MON 2') return chIdx % 5 === 0;
      return false;
    }),
  );
}

function buildDefaultSignal(): boolean[] {
  return Array.from({ length: CH_COUNT }, () => true);
}

function buildEmptyMeters(): number[] {
  return Array.from({ length: CH_COUNT }, () => 0);
}

interface SerializedMatrixState {
  routing: string[];
  signal: string;
  globalSignal: boolean;
}

function serializeState(
  routing: boolean[][],
  signal: boolean[],
  globalSignal: boolean,
): SerializedMatrixState {
  return {
    routing: routing.map((row) => row.map((v) => (v ? '1' : '0')).join('')),
    signal: signal.map((v) => (v ? '1' : '0')).join(''),
    globalSignal,
  };
}

function deserializeState(raw: unknown): {
  routing: boolean[][];
  signal: boolean[];
  globalSignal: boolean;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<SerializedMatrixState>;
  if (!Array.isArray(parsed.routing) || typeof parsed.signal !== 'string') return null;

  const routing = Array.from({ length: CH_COUNT }, (_, r) => {
    const rowStr = typeof parsed.routing?.[r] === 'string' ? parsed.routing[r] : '';
    return Array.from({ length: BUS_COUNT }, (__, c) => rowStr[c] === '1');
  });
  const signal = Array.from({ length: CH_COUNT }, (_, r) => parsed.signal?.[r] !== '0');
  const globalSignal = parsed.globalSignal !== false;
  return { routing, signal, globalSignal };
}

function loadSavedState(): {
  routing: boolean[][];
  signal: boolean[];
  globalSignal: boolean;
} | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return deserializeState(JSON.parse(raw));
  } catch {
    return null;
  }
}

interface MatrixRoutingViewProps {
  onNavigateTab: (tab: SoftwareTab) => void;
  onNotify: (msg: string) => void;
  consoleChannels?: ChannelStrip[];
  onToggleChannelMute?: (channelNumber: number) => void;
}

type GlowStyle = React.CSSProperties & { '--glow'?: string };

function SignalLed({
  active,
  live,
  color = '#2ee66b',
  className = '',
}: {
  active: boolean;
  live: boolean;
  color?: string;
  className?: string;
}) {
  const glow = active && live ? `0 0 8px ${color}, 0 0 14px ${color}` : active ? `0 0 4px ${color}99` : 'none';
  return (
    <span
      aria-hidden="true"
      title={active ? (live ? 'Có tín hiệu thật đang qua' : 'Đã nối tuyến — chờ tín hiệu') : 'Đang ngắt / Mute'}
      className={`inline-block h-2 w-2 shrink-0 rounded-full transition-all ${
        active && live ? 'animate-pulse' : ''
      } ${className}`}
      style={{
        backgroundColor: active ? (live ? color : `${color}88`) : '#1f2937',
        border: active ? '1px solid rgba(255,255,255,0.55)' : '1px solid rgba(148,163,184,0.35)',
        boxShadow: glow,
      }}
    />
  );
}

export function MatrixRoutingView({
  onNavigateTab,
  onNotify,
  consoleChannels,
  onToggleChannelMute,
}: MatrixRoutingViewProps) {
  const [subView, setSubView] = useState<RoutingSubView>('diagram');
  const [expanded, setExpanded] = useState(false);

  const initial = useMemo(() => loadSavedState(), []);
  const [routing, setRouting] = useState<boolean[][]>(() => initial?.routing ?? buildDefaultRouting());
  const [signal, setSignal] = useState<boolean[]>(() => initial?.signal ?? buildDefaultSignal());
  const [globalSignal, setGlobalSignal] = useState<boolean>(() => initial?.globalSignal ?? true);
  const [meters, setMeters] = useState<number[]>(() => buildEmptyMeters());
  const [liveInputDb, setLiveInputDb] = useState<number | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');

  const persistState = useCallback(
    (nextRouting: boolean[][], nextSignal: boolean[], nextGlobal: boolean) => {
      setSaveStatus('saving');
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(serializeState(nextRouting, nextSignal, nextGlobal)),
        );
      } catch {
        // ignore quota errors
      }
      setSaveStatus('saved');
    },
    [],
  );

  const commitState = useCallback(
    (nextRouting: boolean[][], nextSignal: boolean[], nextGlobal: boolean) => {
      setRouting(nextRouting);
      setSignal(nextSignal);
      setGlobalSignal(nextGlobal);
      persistState(nextRouting, nextSignal, nextGlobal);
    },
    [persistState],
  );

  const channelStripMap = useMemo(() => {
    const map = new Map<number, ChannelStrip>();
    (consoleChannels ?? []).forEach((ch) => map.set(ch.number, ch));
    return map;
  }, [consoleChannels]);

  const effectiveSignal = useMemo(
    () =>
      signal.map((active, idx) => {
        const strip = channelStripMap.get(idx + 1);
        const consoleLive = strip ? !strip.muted && strip.fader > 1 : true;
        return globalSignal && active && consoleLive;
      }),
    [signal, globalSignal, channelStripMap],
  );

  const columnHasSignal = useMemo(
    () =>
      BUS_COLUMNS.map((_, c) =>
        routing.some((row, r) => row[c] && effectiveSignal[r]),
      ),
    [routing, effectiveSignal],
  );

  const isLiveAudio = liveInputDb !== null && liveInputDb > -60;

  // Strictly real Web Audio metering (0 when no real live input is present)
  useEffect(() => {
    const id = window.setInterval(() => {
      const real = audioEngine.getRmsPeakDb();
      setLiveInputDb(real ? real.peakDb : null);
      setMeters((prev) =>
        prev.map((v, idx) => {
          if (!effectiveSignal[idx] || !real || real.level01 <= 0.02) {
            return v > 0.02 ? v * 0.45 : 0;
          }
          const strip = channelStripMap.get(idx + 1);
          const faderScale = strip ? Math.max(0.05, strip.fader / 100) : 0.78;
          const target = Math.min(1, Math.max(0, real.level01 * faderScale));
          return target > v ? target : v * 0.65 + target * 0.35;
        }),
      );
    }, 120);
    return () => window.clearInterval(id);
  }, [effectiveSignal, channelStripMap]);

  const toggleCell = (rowIdx: number, colIdx: number) => {
    const next = routing.map((row, r) =>
      r === rowIdx ? row.map((val, c) => (c === colIdx ? !val : val)) : row,
    );
    commitState(next, signal, globalSignal);
  };

  const toggleRow = (rowIdx: number) => {
    const allOn = routing[rowIdx].every(Boolean);
    const next = routing.map((row, r) =>
      r === rowIdx ? row.map(() => !allOn) : row,
    );
    commitState(next, signal, globalSignal);
    onNotify(`Đã ${allOn ? 'tắt' : 'bật'} toàn bộ send cho CH${rowIdx + 1}`);
  };

  const toggleColumn = (colIdx: number) => {
    const allOn = routing.every((row) => row[colIdx]);
    const next = routing.map((row) =>
      row.map((val, c) => (c === colIdx ? !allOn : val)),
    );
    commitState(next, signal, globalSignal);
    onNotify(`Đã ${allOn ? 'tắt' : 'bật'} cả cột ${BUS_COLUMNS[colIdx].fullName}`);
  };

  const toggleChannelSignal = (rowIdx: number) => {
    const strip = channelStripMap.get(rowIdx + 1);
    if (strip && onToggleChannelMute) {
      onToggleChannelMute(rowIdx + 1);
      if (!signal[rowIdx]) {
        const next = signal.map((val, r) => (r === rowIdx ? true : val));
        commitState(routing, next, globalSignal);
      }
      return;
    }
    const next = signal.map((val, r) => (r === rowIdx ? !val : val));
    commitState(routing, next, globalSignal);
  };

  const toggleGlobalRouting = () => {
    const next = !globalSignal;
    commitState(routing, signal, next);
    onNotify(next ? 'Đã mở đường truyền Matrix Bus (BUS ON)' : 'Đã ngắt toàn bộ Matrix Bus (MUTE ALL)');
  };

  const handleReset = () => {
    const defRouting = buildDefaultRouting();
    const defSignal = buildDefaultSignal();
    commitState(defRouting, defSignal, true);
    setMeters(buildEmptyMeters());
    onNotify('Đã đặt lại ma trận CH1–CH32 × 17 bus mặc định');
  };

  const anyChActive = effectiveSignal.some(Boolean);
  const fxActive = columnHasSignal[0] || columnHasSignal[1];
  const auxActive = BUS_COLUMNS.some((col, i) => col.group === 'aux' && columnHasSignal[i]);
  const monActive = BUS_COLUMNS.some((col, i) => col.group === 'mon' && columnHasSignal[i]);
  const mainActive = BUS_COLUMNS.some((col, i) => col.group === 'main' && columnHasSignal[i]);

  const wrapperClass = expanded
    ? 'fixed inset-2 z-[70] flex flex-col overflow-hidden rounded-lg border border-sky-500/35 bg-[#050a12] text-white shadow-[0_30px_100px_rgba(0,0,0,0.95)]'
    : 'flex flex-1 min-h-0 flex-col overflow-hidden rounded-md border border-[#1d3047] bg-[#050a12] text-white';

  return (
    <div className={wrapperClass}>
      {/* HEADER */}
      <header className="shrink-0 border-b border-[#1c2d42] bg-[#060c16] px-3 pb-2 pt-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md border border-sky-400/50 bg-sky-500/15 text-sky-300">
                <SlidersVertical size={15} />
              </div>
              <div>
                <h2 className="font-mono-tech text-sm font-bold tracking-[0.14em] text-white sm:text-base leading-none">
                  {subView === 'diagram' ? (
                    <>
                      SƠ ĐỒ <span className="text-sky-400">MATRIX LIÊN KẾT</span>
                    </>
                  ) : (
                    <>
                      MATRIX <span className="text-[#2ee66b]">SEND 32CH × 17 BUS</span>
                    </>
                  )}
                </h2>
                <div className="mt-0.5 font-mono-tech text-[9px] tracking-wider text-slate-400">
                  CH1–CH32 → GATE → COMP → EQ → FX / AUX / MON / MAIN → MASTER
                </div>
              </div>
            </div>

            {subView === 'matrix' && (
              <>
                <button
                  type="button"
                  aria-pressed={globalSignal}
                  onClick={toggleGlobalRouting}
                  className={`flex h-7 items-center gap-1.5 rounded-full border px-3 text-[10px] font-bold tracking-wide transition-colors cursor-pointer ${
                    globalSignal
                      ? 'border-[#2ee66b] bg-[#06280f] text-[#2ee66b]'
                      : 'border-rose-500/60 bg-rose-950/30 text-rose-300'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                      globalSignal ? 'bg-[#2ee66b]' : 'bg-rose-400'
                    }`}
                  />
                  {globalSignal ? 'BUS ON' : 'BUS MUTE'}
                </button>
                <span className="text-[10px] font-mono-tech text-slate-400" role="status">
                  {isLiveAudio
                    ? `LIVE IN: ${liveInputDb!.toFixed(1)} dB`
                    : 'CHỜ TÍN HIỆU THẬT'} · {saveStatus === 'saving' ? 'Đang lưu…' : 'Đã lưu'}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {subView === 'diagram' && (
              <span className="hidden md:inline-flex items-center gap-1 pr-1 font-mono-tech text-[9.5px] text-slate-400">
                <ArrowRight className="h-3 w-3 text-sky-400" />
                Đọc từ trái sang phải
                <ArrowRight className="h-3 w-3 text-sky-400" />
                <span className="text-slate-300 font-semibold">LEFT TO RIGHT</span>
              </span>
            )}

            <div className="flex items-center rounded border border-[#1f324a] bg-[#0a1320] p-0.5">
              <button
                type="button"
                onClick={() => setSubView('diagram')}
                className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  subView === 'diagram'
                    ? 'border border-sky-400/60 bg-sky-950/50 text-sky-300'
                    : 'border border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <Network className="h-3 w-3" /> Sơ đồ liên kết
              </button>
              <button
                type="button"
                onClick={() => setSubView('matrix')}
                className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  subView === 'matrix'
                    ? 'border border-[#2ee66b]/60 bg-[#06280f] text-[#2ee66b]'
                    : 'border border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <Grid className="h-3 w-3" /> Matrix Send
              </button>
            </div>

            {subView === 'matrix' && (
              <button
                type="button"
                onClick={handleReset}
                title="Đặt lại ma trận mặc định"
                className="flex items-center gap-1 rounded border border-[#1f324a] bg-[#0d1826] px-2 py-1.5 text-[10px] font-semibold text-slate-300 hover:border-sky-400/50 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Đặt lại</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              title={expanded ? 'Thu nhỏ' : 'Phóng to'}
              className="flex items-center gap-1 rounded border border-[#1f324a] bg-[#0d1826] px-2 py-1.5 text-[10px] font-semibold text-slate-300 hover:border-sky-400/50 hover:text-white cursor-pointer"
            >
              {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
              <span className="hidden sm:inline">{expanded ? 'Thu nhỏ' : 'Phóng to'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* VIEW 1: EXACT DIGITAL LIVE MIXER SIGNAL FLOW DIAGRAM */}
      {subView === 'diagram' && (
        <div className="flex flex-1 flex-col justify-between gap-2.5 overflow-auto bg-[#040912] p-3">
          <div className="relative min-w-[960px] flex-1">
            {/* Background SVG connector lines matching the attached mixer diagram */}
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox="0 0 1200 500"
              preserveAspectRatio="none"
            >
              <defs>
                <marker id="arr-orange" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0,1 L9,5 L0,9 Z" fill="#ff8a00" />
                </marker>
                <marker id="arr-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0,1 L9,5 L0,9 Z" fill="#2ee66b" />
                </marker>
                <marker id="arr-purple" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0,1 L9,5 L0,9 Z" fill="#b26bff" />
                </marker>
                <marker id="arr-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0,1 L9,5 L0,9 Z" fill="#38bdf8" />
                </marker>
              </defs>

              {/* Dashed Orange Return line: EFFECT RETURN 1-2 -> MAIN L/R BUS / MASTER EQ */}
              <path
                d="M 960 112 L 580 112 C 555 112 548 124 548 148 L 548 395 C 548 418 558 426 582 426 L 620 426"
                fill="none"
                stroke="#ff8a00"
                strokeWidth="2.5"
                strokeDasharray="6 5"
                opacity="0.85"
                markerEnd="url(#arr-orange)"
              />

              {/* Orange Return arrow to AUX OUT 1-8 */}
              <path
                d="M 1110 112 L 1110 176"
                fill="none"
                stroke="#ff8a00"
                strokeWidth="2.5"
                opacity="0.9"
                markerEnd="url(#arr-orange)"
              />

              {/* Orange Return arrow to MON BUS / MON MASTER */}
              <path
                d="M 605 268 L 965 268 L 965 288"
                fill="none"
                stroke="#ff8a00"
                strokeWidth="2.5"
                opacity="0.85"
                markerEnd="url(#arr-orange)"
              />
            </svg>

            {/* Diagram Grid Layout */}
            <div className="relative z-10 grid grid-cols-[120px_1fr] items-stretch gap-3">
              {/* COLUMN 1: 1. ĐẦU VÀO (CH1 - CH32) */}
              <div className="flex flex-col justify-between rounded-xl border border-slate-500/60 bg-gradient-to-b from-[#0b1320] to-[#060c14] p-2.5 shadow-[inset_0_0_20px_rgba(56,189,248,0.06)]">
                <div>
                  <div className="flex items-center justify-between gap-1.5 border-b border-slate-700/70 pb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="flex h-4 w-4 items-center justify-center rounded border border-sky-400/70 bg-sky-500/20 text-[9px] font-bold text-sky-200">
                        1
                      </span>
                      <span className="text-[10px] font-bold tracking-wide text-white">ĐẦU VÀO</span>
                    </div>
                    <SignalLed active={anyChActive} live={isLiveAudio} color="#38bdf8" />
                  </div>
                  <div className="py-1 text-center font-mono-tech text-[8px] tracking-widest text-slate-400">
                    INPUT
                  </div>
                </div>

                <div className="my-1.5 space-y-1.5 font-mono-tech text-[10px]">
                  {[0, 1, 2, 3].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSubView('matrix')}
                      className="flex w-full items-center justify-between rounded border border-slate-700/80 bg-[#0b1624] px-2 py-1 text-slate-100 hover:border-sky-400/70 cursor-pointer"
                    >
                      <SignalLed active={effectiveSignal[idx]} live={isLiveAudio && (meters[idx] ?? 0) > 0.05} color="#2ee66b" />
                      <span className="font-bold">CH{idx + 1}</span>
                      {idx === 0 ? <Mic className="h-2.5 w-2.5 text-slate-300" /> : <span className="w-2.5" />}
                    </button>
                  ))}
                  <div className="py-0.5 text-center text-slate-500">⋮</div>
                  {[30, 31].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSubView('matrix')}
                      className="flex w-full items-center justify-between rounded border border-slate-700/80 bg-[#0b1624] px-2 py-1 text-slate-100 hover:border-sky-400/70 cursor-pointer"
                    >
                      <SignalLed active={effectiveSignal[idx]} live={isLiveAudio && (meters[idx] ?? 0) > 0.05} color="#2ee66b" />
                      <span className="font-bold">CH{idx + 1}</span>
                      <span className="w-2.5" />
                    </button>
                  ))}
                </div>

                <div className="border-t border-slate-800 pt-1.5 text-center text-[8px] text-slate-300">
                  32 kênh độc lập
                </div>
              </div>

              {/* RIGHT SIDE: UPPER (PER-CHANNEL -> EQ OUT -> FX / AUX / MON) + BOTTOM (MAIN L/R -> MASTER) */}
              <div className="flex flex-col justify-between gap-3">
                {/* UPPER FLOW */}
                <div className="grid grid-cols-[296px_64px_1fr] items-stretch gap-3">
                  {/* 2. XỬ LÝ THEO KÊNH (PER-CHANNEL) */}
                  <div className="flex flex-col justify-center gap-2.5 rounded-xl border border-slate-600/60 bg-[#07101c]/90 p-2.5">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-sky-400/70 bg-sky-500/20 text-[9px] font-bold text-sky-200">
                        2
                      </span>
                      <div>
                        <div className="text-[10px] font-bold leading-tight text-white">
                          XỬ LÝ THEO KÊNH <span className="font-normal text-slate-300">(CH1–CH32)</span>
                        </div>
                        <div className="font-mono-tech text-[8px] tracking-wider text-slate-400">
                          PER-CHANNEL
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onNavigateTab('DYNAMIC SUPPRESSOR')}
                        className="relative cursor-pointer rounded-lg border-2 border-sky-400/75 bg-gradient-to-b from-[#0b1f33] to-[#06121f] px-1.5 py-3 text-center transition-all hover:brightness-125"
                      >
                        <SignalLed active={anyChActive} live={isLiveAudio} color="#38bdf8" className="absolute right-1.5 top-1.5" />
                        <Activity className="mx-auto mb-1.5 h-5 w-5 text-sky-300" />
                        <div className="text-[10px] font-bold text-white">GATE</div>
                        <div className="mt-0.5 text-[7px] leading-tight text-slate-300">Loại bỏ tạp âm</div>
                      </button>

                      <ArrowRight className="h-4 w-4 text-sky-400" />

                      <button
                        type="button"
                        onClick={() => onNavigateTab('DYNAMIC SUPPRESSOR')}
                        className="relative cursor-pointer rounded-lg border-2 border-emerald-400/75 bg-gradient-to-b from-[#09241b] to-[#05140f] px-1.5 py-3 text-center transition-all hover:brightness-125"
                      >
                        <SignalLed active={anyChActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1.5 top-1.5" />
                        <Sliders className="mx-auto mb-1.5 h-5 w-5 text-emerald-300" />
                        <div className="text-[10px] font-bold text-white">COMP</div>
                        <div className="mt-0.5 text-[7px] leading-tight text-slate-300">Nén động</div>
                      </button>

                      <ArrowRight className="h-4 w-4 text-purple-400" />

                      <button
                        type="button"
                        onClick={() => onNavigateTab('PARAMETRIC EQ')}
                        className="relative cursor-pointer rounded-lg border-2 border-purple-400/75 bg-gradient-to-b from-[#1a1030] to-[#0c0718] px-1.5 py-3 text-center transition-all hover:brightness-125"
                      >
                        <SignalLed active={anyChActive} live={isLiveAudio} color="#c084fc" className="absolute right-1.5 top-1.5" />
                        <Sparkles className="mx-auto mb-1.5 h-5 w-5 text-purple-300" />
                        <div className="text-[10px] font-bold text-white">EQ</div>
                        <div className="mt-0.5 text-[7px] leading-tight text-slate-300">Equalizer</div>
                      </button>
                    </div>
                  </div>

                  {/* 3. SAU EQ: CHIA NHÁNH GỬI (EQ OUT) */}
                  <div className="relative flex flex-col items-center justify-between rounded-xl border-2 border-sky-300/80 bg-gradient-to-b from-[#0d2238] via-[#091829] to-[#0d2238] px-1 py-2.5 shadow-[0_0_20px_rgba(56,189,248,0.22)]">
                    <SignalLed active={anyChActive} live={isLiveAudio} color="#38bdf8" className="absolute right-1.5 top-1.5" />
                    <div className="text-center">
                      <span className="mx-auto mb-1 flex h-4 w-4 items-center justify-center rounded border border-sky-200 bg-sky-500/30 text-[9px] font-bold text-white">
                        3
                      </span>
                      <div className="text-[7px] font-bold leading-tight text-sky-200">
                        SAU EQ
                        <br />
                        CHIA GỬI
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      {Array.from({ length: 9 }, (_, i) => (
                        <span
                          key={i}
                          className="h-1.5 w-1.5 rounded-[1px] bg-sky-300/70"
                        />
                      ))}
                    </div>

                    <div className="text-center font-mono-tech">
                      <div className="text-[11px] font-bold leading-tight text-white">EQ</div>
                      <div className="text-[11px] font-bold leading-tight text-sky-300">OUT</div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <SignalLed active={fxActive} live={isLiveAudio} color="#ff8a00" />
                      <SignalLed active={auxActive} live={isLiveAudio} color="#2ee66b" />
                      <SignalLed active={monActive} live={isLiveAudio} color="#b26bff" />
                      <SignalLed active={mainActive} live={isLiveAudio} color="#38bdf8" />
                    </div>
                  </div>

                  {/* PARALLEL BUSES: FX / AUX / MON */}
                  <div className="flex flex-col gap-2.5">
                    {/* ORANGE: FX SEND 1-2 -> EFFECT RACK */}
                    <div className="flex items-center gap-2 rounded-xl border-2 border-[#ff8a00]/75 bg-gradient-to-r from-[#1c1005] to-[#110a04] p-2">
                      <button
                        type="button"
                        onClick={() => setSubView('matrix')}
                        className="relative w-[100px] shrink-0 cursor-pointer rounded-lg border border-[#ff8a00]/70 bg-[#2a1606] p-2 text-center hover:brightness-125"
                      >
                        <SignalLed active={fxActive} live={isLiveAudio} color="#ff8a00" className="absolute right-1.5 top-1.5" />
                        <div className="text-[9.5px] font-bold text-[#ffb156]">FX SEND 1–2</div>
                        <div className="mt-0.5 text-[7.5px] text-orange-200/80">→ EFFECT RACK</div>
                      </button>

                      <ArrowRight className="h-4 w-4 shrink-0 text-[#ff8a00]" />

                      <div className="flex-1">
                        <div className="mb-1 flex items-center justify-between px-1">
                          <span className="text-[8.5px] font-bold tracking-wider text-[#ffb156]">
                            EFFECT RACK · Hiệu ứng dùng chung
                          </span>
                          <span className="font-mono-tech text-[7.5px] text-orange-300/90">
                            EFFECT RETURN 1–2 → Main / AUX / MON
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[
                            { id: 'FX 1', name: 'REVERB', sub: 'Vang không gian', colIdx: 0 },
                            { id: 'FX 2', name: 'DELAY', sub: 'Lặp tiếng vang', colIdx: 1 },
                          ].map((fx) => (
                            <button
                              key={fx.id}
                              type="button"
                              onClick={() => onNavigateTab('EFFECTS RACK')}
                              className="relative cursor-pointer rounded-lg border border-[#ff8a00]/55 bg-[#241305] px-1.5 py-2 text-center hover:bg-[#331a07]"
                            >
                              <SignalLed active={Boolean(columnHasSignal[fx.colIdx])} live={isLiveAudio} color="#ff8a00" className="absolute right-1.5 top-1.5" />
                              <Disc3 className="mx-auto mb-0.5 h-3.5 w-3.5 text-[#ffb156]" />
                              <div className="text-[8.5px] font-bold text-[#ffb156]">{fx.id}</div>
                              <div className="text-[8px] font-bold text-white">{fx.name}</div>
                              <div className="truncate text-[6.5px] text-orange-200/75">{fx.sub}</div>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* GREEN: AUX SEND 1-8 -> AUX BUS -> EQ BUS -> AUX MASTER FADER -> AUX OUT 1-8 */}
                    <div className="flex items-center gap-2 rounded-xl border-2 border-[#2ee66b]/70 bg-gradient-to-r from-[#06180f] to-[#04100a] p-2">
                      <button
                        type="button"
                        onClick={() => setSubView('matrix')}
                        className="relative w-[100px] shrink-0 cursor-pointer rounded-lg border border-[#2ee66b]/65 bg-[#092917] p-2 text-center hover:brightness-125"
                      >
                        <SignalLed active={auxActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1.5 top-1.5" />
                        <div className="text-[9.5px] font-bold text-[#62f294]">AUX SEND 1–8</div>
                        <div className="mt-0.5 text-[7px] text-emerald-200/80">Bus gửi phụ</div>
                      </button>

                      <ArrowRight className="h-4 w-4 shrink-0 text-[#2ee66b]" />

                      <div className="relative flex-1 rounded-lg border border-[#2ee66b]/45 bg-[#071f13] p-1.5">
                        <SignalLed active={auxActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1.5 top-1.5" />
                        <div className="mb-1 text-center text-[8px] font-bold tracking-wider text-[#62f294]">
                          AUX BUS 1–8
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {Array.from({ length: 8 }, (_, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center justify-center gap-1 rounded border border-[#2ee66b]/45 bg-[#0b2e1b] py-0.5 text-center font-mono-tech text-[7.5px] font-semibold text-emerald-100"
                            >
                              <SignalLed active={Boolean(columnHasSignal[2 + i])} live={isLiveAudio} color="#2ee66b" className="h-1.5 w-1.5" />
                              A{i + 1}
                            </span>
                          ))}
                        </div>
                      </div>

                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#2ee66b]" />

                      <button
                        type="button"
                        onClick={() => onNavigateTab('PARAMETRIC EQ')}
                        className="relative w-[68px] shrink-0 cursor-pointer rounded-lg border border-[#2ee66b]/55 bg-[#092416] p-1.5 text-center hover:brightness-125"
                      >
                        <SignalLed active={auxActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1 top-1 h-1.5 w-1.5" />
                        <div className="text-[8.5px] font-bold text-white">EQ BUS</div>
                        <div className="text-[6.5px] text-emerald-200/80">EQ tổng AUX</div>
                      </button>

                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#2ee66b]" />

                      <div className="relative w-[74px] shrink-0 rounded-lg border border-[#2ee66b]/55 bg-[#092416] p-1.5 text-center">
                        <SignalLed active={auxActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1 top-1 h-1.5 w-1.5" />
                        <SlidersVertical className="mx-auto mb-0.5 h-3.5 w-3.5 text-[#62f294]" />
                        <div className="text-[8px] font-bold leading-tight text-white">AUX MASTER</div>
                        <div className="text-[6.5px] text-emerald-200/80">Fader tổng</div>
                      </div>

                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#2ee66b]" />

                      <div className="relative w-[72px] shrink-0 rounded-lg border-2 border-[#2ee66b]/80 bg-[#0d331f] p-1.5 text-center">
                        <SignalLed active={auxActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1 top-1" />
                        <div className="text-[8.5px] font-bold text-white">AUX OUT</div>
                        <div className="font-mono-tech text-[8px] font-bold text-[#62f294]">1–8</div>
                        <div className="text-[6.5px] text-emerald-200/80">Ra ngoài</div>
                      </div>
                    </div>

                    {/* PURPLE: MON SEND 1-6 -> MON BUS -> EQ BUS -> MON MASTER FADER -> MON OUT 1-6 */}
                    <div className="flex items-center gap-2 rounded-xl border-2 border-[#b26bff]/70 bg-gradient-to-r from-[#130921] to-[#0b0614] p-2">
                      <button
                        type="button"
                        onClick={() => setSubView('matrix')}
                        className="relative w-[100px] shrink-0 cursor-pointer rounded-lg border border-[#b26bff]/65 bg-[#201038] p-2 text-center hover:brightness-125"
                      >
                        <SignalLed active={monActive} live={isLiveAudio} color="#b26bff" className="absolute right-1.5 top-1.5" />
                        <div className="flex items-center justify-center gap-1 text-[9.5px] font-bold text-[#d0a3ff]">
                          <Headphones className="h-3 w-3" /> MON 1–6
                        </div>
                        <div className="mt-0.5 text-[7px] text-purple-200/80">Gửi kiểm âm</div>
                      </button>

                      <ArrowRight className="h-4 w-4 shrink-0 text-[#b26bff]" />

                      <div className="relative flex-1 rounded-lg border border-[#b26bff]/45 bg-[#180c29] p-1.5">
                        <SignalLed active={monActive} live={isLiveAudio} color="#b26bff" className="absolute right-1.5 top-1.5" />
                        <div className="mb-1 text-center text-[8px] font-bold tracking-wider text-[#d0a3ff]">
                          MON BUS 1–6
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {Array.from({ length: 6 }, (_, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center justify-center gap-1 rounded border border-[#b26bff]/45 bg-[#261342] py-0.5 text-center font-mono-tech text-[7.5px] font-semibold text-purple-100"
                            >
                              <SignalLed active={Boolean(columnHasSignal[10 + i])} live={isLiveAudio} color="#b26bff" className="h-1.5 w-1.5" />
                              M{i + 1}
                            </span>
                          ))}
                        </div>
                      </div>

                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#b26bff]" />

                      <button
                        type="button"
                        onClick={() => onNavigateTab('PARAMETRIC EQ')}
                        className="relative w-[68px] shrink-0 cursor-pointer rounded-lg border border-[#b26bff]/55 bg-[#1e0f33] p-1.5 text-center hover:brightness-125"
                      >
                        <SignalLed active={monActive} live={isLiveAudio} color="#b26bff" className="absolute right-1 top-1 h-1.5 w-1.5" />
                        <div className="text-[8.5px] font-bold text-white">EQ BUS</div>
                        <div className="text-[6.5px] text-purple-200/80">EQ Monitor</div>
                      </button>

                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#b26bff]" />

                      <div className="relative w-[74px] shrink-0 rounded-lg border border-[#b26bff]/55 bg-[#1e0f33] p-1.5 text-center">
                        <SignalLed active={monActive} live={isLiveAudio} color="#b26bff" className="absolute right-1 top-1 h-1.5 w-1.5" />
                        <SlidersVertical className="mx-auto mb-0.5 h-3.5 w-3.5 text-[#d0a3ff]" />
                        <div className="text-[8px] font-bold leading-tight text-white">MON MASTER</div>
                        <div className="text-[6.5px] text-purple-200/80">Fader tổng</div>
                      </div>

                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#b26bff]" />

                      <div className="relative w-[72px] shrink-0 rounded-lg border-2 border-[#b26bff]/80 bg-[#2b154a] p-1.5 text-center">
                        <SignalLed active={monActive} live={isLiveAudio} color="#b26bff" className="absolute right-1 top-1" />
                        <div className="text-[8.5px] font-bold text-white">MON OUT</div>
                        <div className="font-mono-tech text-[8px] font-bold text-[#d0a3ff]">1–6</div>
                        <div className="text-[6.5px] text-purple-200/80">Kiểm âm / IEM</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* BOTTOM BLUE: ĐƯỜNG CHÍNH MAIN -> FADER/PAN -> MAIN L/R BUS -> MASTER EQ -> MASTER COMP -> LIMITER -> MAIN OUT L/R */}
                <div className="flex items-center justify-between gap-2 rounded-xl border-2 border-[#38bdf8]/75 bg-gradient-to-r from-[#07182b] via-[#061322] to-[#082038] p-2.5 shadow-[0_0_24px_rgba(56,189,248,0.16)]">
                  <div className="relative shrink-0 rounded-lg border border-[#38bdf8]/70 bg-[#0b2742] px-3 py-2 text-center">
                    <SignalLed active={mainActive} live={isLiveAudio} color="#38bdf8" className="absolute right-1.5 top-1.5" />
                    <div className="text-[9.5px] font-bold text-[#7dd3fc]">ĐƯỜNG CHÍNH MAIN</div>
                    <div className="text-[7px] text-slate-300">Qua Fader / Pan tới Master</div>
                  </div>

                  <ArrowRight className="h-4 w-4 shrink-0 text-[#38bdf8]" />

                  <div className="relative flex-1 rounded-lg border border-[#38bdf8]/55 bg-[#092036] px-2.5 py-2 text-center">
                    <SignalLed active={mainActive} live={isLiveAudio} color="#38bdf8" className="absolute right-1.5 top-1.5" />
                    <SlidersVertical className="mx-auto mb-0.5 h-3.5 w-3.5 text-[#7dd3fc]" />
                    <div className="text-[9px] font-bold text-white">FADER / PAN</div>
                    <div className="text-[6.5px] text-slate-300">Mỗi kênh CH1–CH32</div>
                  </div>

                  <ArrowRight className="h-4 w-4 shrink-0 text-[#38bdf8]" />

                  <div className="relative flex-1 rounded-lg border border-[#38bdf8]/70 bg-[#0b2742] px-2.5 py-2 text-center">
                    <SignalLed active={mainActive || fxActive} live={isLiveAudio} color="#38bdf8" className="absolute right-1.5 top-1.5" />
                    <div className="text-[9px] font-bold text-[#7dd3fc]">MAIN L / R BUS</div>
                    <div className="text-[6.5px] text-slate-300">Bus tổng + FX Return</div>
                  </div>

                  <ArrowRight className="h-4 w-4 shrink-0 text-[#38bdf8]" />

                  <button
                    type="button"
                    onClick={() => onNavigateTab('AUTO NOTCH / EQ')}
                    className="relative flex-1 cursor-pointer rounded-lg border border-emerald-400/70 bg-[#082419] px-2.5 py-2 text-center hover:brightness-125"
                  >
                    <SignalLed active={mainActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1.5 top-1.5" />
                    <div className="text-[9px] font-bold text-emerald-200">MASTER EQ</div>
                    <div className="text-[6.5px] text-slate-300">EQ tổng hệ thống</div>
                  </button>

                  <ArrowRight className="h-4 w-4 shrink-0 text-[#38bdf8]" />

                  <button
                    type="button"
                    onClick={() => onNavigateTab('DYNAMIC SUPPRESSOR')}
                    className="relative flex-1 cursor-pointer rounded-lg border border-emerald-400/70 bg-[#082419] px-2.5 py-2 text-center hover:brightness-125"
                  >
                    <SignalLed active={mainActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1.5 top-1.5" />
                    <div className="text-[9px] font-bold text-emerald-200">MASTER COMP</div>
                    <div className="text-[6.5px] text-slate-300">Nén tổng, kiểm soát</div>
                  </button>

                  <ArrowRight className="h-4 w-4 shrink-0 text-rose-400" />

                  <button
                    type="button"
                    onClick={() => onNavigateTab('DYNAMIC SUPPRESSOR')}
                    className="relative flex-1 cursor-pointer rounded-lg border border-rose-400/75 bg-[#290b0f] px-2.5 py-2 text-center hover:brightness-125"
                  >
                    <SignalLed active={mainActive} live={isLiveAudio} color={isLiveAudio && (liveInputDb ?? -60) > -6 ? '#ef4444' : '#fb7185'} className="absolute right-1.5 top-1.5" />
                    <Shield className="mx-auto mb-0.5 h-3.5 w-3.5 text-rose-300" />
                    <div className="text-[9px] font-bold text-rose-200">LIMITER</div>
                    <div className="text-[6.5px] text-rose-200/80">Chặn vỡ tiếng, đỉnh</div>
                  </button>

                  <ArrowRight className="h-4 w-4 shrink-0 text-[#38bdf8]" />

                  <div className="relative shrink-0 rounded-lg border-2 border-sky-300 bg-[#0d3357] px-3 py-2 text-center shadow-[0_0_16px_rgba(56,189,248,0.35)]">
                    <SignalLed active={mainActive} live={isLiveAudio} color="#2ee66b" className="absolute right-1.5 top-1.5" />
                    <div className="flex items-center justify-center gap-1 text-[9.5px] font-bold text-white">
                      <Volume2 className="h-3.5 w-3.5 text-sky-300" /> MAIN OUT L / R
                    </div>
                    <div className="text-[6.5px] text-sky-200">Ra loa chính / FOH</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* BOTTOM LEGEND & NOTES matching the image */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1d3047] bg-[#060c16] px-3 py-2 text-[9px]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold tracking-wider text-slate-300">
                CHÚ THÍCH MÀU BUS • LEGEND
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#ff8a00]">
                <span className="h-[3px] w-4 rounded-full bg-[#ff8a00]" /> FX SEND / EFFECT RETURN
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#2ee66b]">
                <span className="h-[3px] w-4 rounded-full bg-[#2ee66b]" /> AUX BUS
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#b26bff]">
                <span className="h-[3px] w-4 rounded-full bg-[#b26bff]" /> MON BUS
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#38bdf8]">
                <span className="h-[3px] w-4 rounded-full bg-[#38bdf8]" /> MAIN BUS
              </span>
            </div>
            <div className="text-slate-300">
              <span className="text-sky-400">●</span> Tín hiệu qua Gate → Comp → EQ trước khi chia nhánh
              {' · '}
              <span className="text-[#ff8a00]">●</span> FX Send dùng chung, Return quay về Master/MON/AUX.
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: MATRIX SEND 32CH x 17 BUS */}
      {subView === 'matrix' && (
        <>
          <div className="matrix-scroll min-h-0 flex-1 overflow-auto bg-[#03070e]">
            <table
              className="border-separate border-spacing-0"
              aria-label="Ma trận gửi tín hiệu CH1 đến CH32"
            >
              <colgroup>
                <col className="w-[144px]" />
                {BUS_COLUMNS.map((col) => (
                  <col
                    key={col.fullName}
                    className={col.group === 'main' ? 'w-[68px]' : 'w-[54px]'}
                  />
                ))}
              </colgroup>

              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-30 h-[28px] border-b border-r border-[#1f324a] bg-[#060c16] px-2 text-left align-middle">
                    <span className="font-mono-tech text-[11px] font-bold tracking-widest text-slate-300">
                      CH
                    </span>
                  </th>
                  {BUS_GROUPS.map((group) => (
                    <th
                      key={group.key}
                      colSpan={group.buses.length}
                      className="sticky top-0 z-20 h-[28px] border-b border-l border-[#1f324a] bg-[#060c16] px-1 text-center align-middle"
                    >
                      <span
                        className="font-mono-tech text-xs font-bold tracking-[0.2em]"
                        style={{ color: group.color }}
                      >
                        {group.label}
                      </span>{' '}
                      <span className="font-mono-tech text-[9.5px] font-bold text-slate-500">
                        {group.mode}
                      </span>
                    </th>
                  ))}
                </tr>

                <tr>
                  <th className="sticky left-0 top-[28px] z-30 h-[54px] border-b border-r border-[#1f324a] bg-[#060c16] px-2 text-left align-middle">
                    <span className="block text-[9.5px] leading-tight text-slate-400">
                      GATE → COMP → EQ
                      <br />
                      Sau EQ chia nhánh
                    </span>
                  </th>
                  {BUS_COLUMNS.map((col, colIdx) => {
                    const activeCol = columnHasSignal[colIdx] && isLiveAudio;
                    return (
                      <th
                        key={col.fullName}
                        className="sticky top-[28px] z-20 h-[54px] border-b border-l border-[#162436] bg-[#060c16] p-0 align-middle"
                      >
                        <button
                          type="button"
                          onClick={() => toggleColumn(colIdx)}
                          title={`${col.fullName} · ${col.mode} — bấm để bật/tắt cả cột`}
                          className="flex h-full w-full flex-col items-center justify-center gap-1 px-0.5 py-1 cursor-pointer hover:bg-white/5 transition-colors"
                        >
                          <span
                            aria-hidden="true"
                            className={`inline-block h-2.5 w-2.5 rounded-full border-2 ${
                              activeCol ? 'led-blink' : ''
                            }`}
                            style={
                              {
                                borderColor: columnHasSignal[colIdx] ? col.color : '#334155',
                                backgroundColor: activeCol ? col.color : '#050a12',
                                '--glow': col.color,
                              } as GlowStyle
                            }
                          />
                          <span
                            className="font-mono-tech whitespace-nowrap text-[10px] font-bold leading-none"
                            style={{ color: col.color }}
                          >
                            {col.name}
                          </span>
                          <span className="font-mono-tech text-[8.5px] leading-none text-slate-500">
                            {col.mode}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {routing.map((row, rowIdx) => {
                  const hasLiveSig = effectiveSignal[rowIdx] && isLiveAudio;
                  const level = meters[rowIdx];
                  const rowBg = rowIdx % 2 === 1 ? 'bg-[#070d18]' : 'bg-[#040912]';

                  return (
                    <tr key={rowIdx} className={rowBg}>
                      <th
                        scope="row"
                        className={`sticky left-0 z-10 h-[44px] border-b border-r border-[#1f324a] px-2 py-1 text-left align-middle ${rowBg}`}
                      >
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleChannelSignal(rowIdx)}
                            title={`Bật/tắt kênh CH${rowIdx + 1}`}
                            className="flex h-8 w-6 shrink-0 items-center justify-center cursor-pointer"
                          >
                            <span
                              aria-hidden="true"
                              className={`inline-block h-3 w-3 rounded-full border-2 ${
                                hasLiveSig ? 'led-blink' : ''
                              }`}
                              style={
                                {
                                  borderColor: hasLiveSig
                                    ? '#2ee66b'
                                    : effectiveSignal[rowIdx]
                                      ? '#475569'
                                      : '#7f1d1d',
                                  backgroundColor: hasLiveSig ? '#2ee66b' : '#050a12',
                                  '--glow': 'rgba(46,230,107,0.8)',
                                } as GlowStyle
                              }
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleRow(rowIdx)}
                            title={`CH${rowIdx + 1} — bấm để bật/tắt cả hàng`}
                            className="font-mono-tech min-h-8 shrink-0 text-xs font-bold tracking-wide text-white cursor-pointer hover:text-[#2ee66b] transition-colors"
                          >
                            CH{rowIdx + 1}
                          </button>

                          <span
                            className="ml-auto flex shrink-0 items-end gap-[2px]"
                            aria-hidden="true"
                          >
                            {METER_THRESHOLDS.map((threshold, segIdx) => {
                              const lit = hasLiveSig && level >= threshold;
                              const segColor =
                                segIdx < 3 ? '#2ee66b' : segIdx === 3 ? '#ffd400' : '#ff3b30';
                              return (
                                <span
                                  key={segIdx}
                                  className="inline-block w-[4px] rounded-[1px]"
                                  style={{
                                    height: `${6 + segIdx * 3}px`,
                                    backgroundColor: lit ? segColor : '#1e293b',
                                    opacity: lit ? 1 : 0.65,
                                  }}
                                />
                              );
                            })}
                          </span>
                        </div>
                      </th>

                      {row.map((isSelected, colIdx) => {
                        const col = BUS_COLUMNS[colIdx];
                        const isSendingLive = isSelected && hasLiveSig;
                        return (
                          <td
                            key={col.fullName}
                            className="h-[44px] border-b border-l border-[#142030] p-0 text-center align-middle"
                          >
                            <button
                              type="button"
                              onClick={() => toggleCell(rowIdx, colIdx)}
                              aria-pressed={isSelected}
                              title={`CH${rowIdx + 1} → ${col.fullName} (${col.mode})`}
                              className="mx-auto flex h-10 w-10 items-center justify-center rounded-full cursor-pointer hover:bg-white/5 transition-colors"
                            >
                              {isSelected ? (
                                <span
                                  aria-hidden="true"
                                  className={`inline-block h-6 w-6 rounded-full border-2 ${
                                    isSendingLive ? 'send-blink' : ''
                                  }`}
                                  style={
                                    {
                                      borderColor: col.color,
                                      backgroundColor: isSendingLive ? col.color : 'rgba(5,10,18,0.9)',
                                      '--glow': col.color,
                                    } as GlowStyle
                                  }
                                />
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className="inline-block h-2.5 w-2.5 rounded-full border border-[#2b3b52] bg-[#0c1624]"
                                />
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <footer className="flex shrink-0 items-center gap-2 border-t border-[#1c2d42] bg-[#060c16] px-3 py-1.5 text-[10.5px] text-slate-300 sm:px-4">
            <Power
              size={13}
              aria-hidden="true"
              className={isLiveAudio ? 'text-[#2ee66b]' : 'text-slate-500'}
            />
            {isLiveAudio ? (
              <span>
                Đang nhận tín hiệu thật từ <strong className="text-[#2ee66b]">MIC / Soundcard</strong> — đường tín hiệu đi đúng chuẩn
                {' '}CH1–CH32 → Gate → Comp → EQ → FX / AUX / MON / MAIN → Master.
              </span>
            ) : (
              <span>
                Chưa có tín hiệu đầu vào thật (đã tắt hoàn toàn nguồn phát test) — bật Micro / Soundcard để xem LED và đồng hồ mức thật.
              </span>
            )}
          </footer>
        </>
      )}
    </div>
  );
}
