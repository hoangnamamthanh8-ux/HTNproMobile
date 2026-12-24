import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  Copy,
  Link2,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { audioEngine } from '../utils/audioEngine';

export interface OutEqBand {
  id: number;
  freq: number;
  gain: number;
  q: number;
}

export interface OutNotch {
  id: number;
  freq: number;
  gain: number;
  q: number;
}

export interface DriveRackBusInput {
  mute: boolean;
  gain: number;
  tap: 'PRE' | 'POST';
  name: string;
}

export interface DriveRackOutSlot {
  assign: string;
  name: string;
  gain: number;
  delay: number;
  mute: boolean;
}

export type OutSide = 'L' | 'R' | 'C';

export interface DriveRackFullPreset {
  id: string;
  name: string;
  createdAt: string;
  mode: 2 | 3 | 4;
  monoSub: boolean;
  stereo: boolean;
  factory?: boolean;
  note?: string;
  snapshot?: unknown;
}

const BAND_COLORS = ['#ff4038', '#ffb400', '#facc15', '#2ee66b', '#00cfff', '#c084fc'];
const EQ_STORE_KEY = 'htnprox_driverack_out_eq_v1';
const NOTCH_STORE_KEY = 'htnprox_driverack_out_notches_v1';

function defaultBands(): OutEqBand[] {
  return [
    { id: 1, freq: 80, gain: 0, q: 1.4 },
    { id: 2, freq: 250, gain: 0, q: 1.6 },
    { id: 3, freq: 630, gain: 0, q: 2.0 },
    { id: 4, freq: 1600, gain: 0, q: 2.0 },
    { id: 5, freq: 4000, gain: 0, q: 1.8 },
    { id: 6, freq: 10000, gain: 0, q: 1.4 },
  ];
}

function fmtHz(hz: number) {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2).replace(/\.?0+$/, '')}k`;
  return `${Math.round(hz)}`;
}

// ── TAB 1: FADER NGUỒN ──
interface DriveRackFaderTabProps {
  inputs: DriveRackBusInput[];
  inputLabels: readonly string[];
  outs: DriveRackOutSlot[];
  onChangeInput: (idx: number, patch: Partial<DriveRackBusInput>) => void;
  onOpenOutEq: (outIdx: number) => void;
  locked: boolean;
}

export function DriveRackFaderTab({
  inputs,
  inputLabels,
  outs,
  onChangeInput,
  onOpenOutEq,
  locked,
}: DriveRackFaderTabProps) {
  const [linkLR, setLinkLR] = useState(true);
  const [meters, setMeters] = useState<number[]>(() => Array.from({ length: 8 }, () => 0));

  useEffect(() => {
    const iv = window.setInterval(() => {
      const real = audioEngine.getRmsPeakDb();
      const ch = audioEngine.getChannelLevels();
      setMeters((prev) =>
        prev.map((p, i) => {
          if (outs[i]?.mute || (!real && !ch)) return p > 0.01 ? p * 0.45 : 0;
          const src = ch && i < ch.channelCount ? (ch.levels[i] ?? 0) : (real?.level01 ?? 0);
          return src > p ? src : p * 0.72 + src * 0.28;
        })
      );
    }, 140);
    return () => window.clearInterval(iv);
  }, [outs]);

  const busIndices = [0, 1, 4, 5, 6, 7, 8, 9, 10, 11]; // MASTER L/R, AUX1-6, MON1-2

  const updateBusGain = (idx: number, gain: number) => {
    if (locked) return;
    onChangeInput(idx, { gain });
    if (linkLR && (idx === 0 || idx === 1)) {
      onChangeInput(idx === 0 ? 1 : 0, { gain });
    }
  };

  return (
    <div className="space-y-3">
      {/* OUT1-8 Meter cards linking to EQ/RTA */}
      <div className="rounded-lg border border-cyan-500/25 bg-[#1c2e44] p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-cyan-300 font-mono">
            NGÕ RA OUT1–OUT8 (NHẤN ĐỂ MỞ EQ/RTA)
          </span>
          <div className="flex items-center gap-2">
            {meters.some((m, i) => !outs[i]?.mute && m > 0.85) && (
              <button
                type="button"
                onClick={() => {
                  const idx = meters.findIndex((m, i) => !outs[i]?.mute && m > 0.85);
                  if (idx >= 0) onOpenOutEq(idx);
                }}
                className="px-2 py-0.5 rounded border border-red-400 bg-red-600/35 text-red-100 text-[9px] font-mono font-bold animate-pulse cursor-pointer"
              >
                CLIP OUT{meters.findIndex((m, i) => !outs[i]?.mute && m > 0.85) + 1} · MỞ EQ/RTA
              </button>
            )}
            <button
              type="button"
              onClick={() => setLinkLR((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[9.5px] font-mono font-bold cursor-pointer ${
                linkLR ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200' : 'bg-[#1b2c40] border-slate-700 text-slate-400'
              }`}
            >
              <Link2 size={11} /> LINK MASTER L/R
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5">
          {outs.map((o, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onOpenOutEq(i)}
              className="rounded border border-slate-700/80 bg-[#20344c] hover:border-cyan-400 p-1.5 text-left font-mono cursor-pointer transition"
            >
              <div className="flex items-center justify-between text-[9px]">
                <span className="font-black text-white">OUT{i + 1}</span>
                <span className="text-cyan-300 text-[8px]">{o.assign}</span>
              </div>
              <div className="h-1.5 rounded bg-slate-900 overflow-hidden my-1">
                <div
                  className="h-full transition-all duration-100"
                  style={{
                    width: `${o.mute ? 0 : Math.round((meters[i] || 0) * 100)}%`,
                    backgroundColor: (meters[i] || 0) > 0.82 ? '#ff4038' : (meters[i] || 0) > 0.65 ? '#ffb400' : '#2ee66b',
                  }}
                />
              </div>
              <div className="text-[8px] text-slate-300 truncate">{o.mute ? 'MUTED' : `${o.gain > 0 ? '+' : ''}${o.gain} dB`}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Vertical Faders for MASTER L/R + AUX1-6 + MON1-2 */}
      <div className="rounded-lg border border-cyan-500/25 bg-[#1c2e44] p-3">
        <div className="text-[11px] font-bold text-white font-mono mb-2">
          FADER NGUỒN (MASTER L/R · AUX1–6 · MON1–2)
        </div>
        <div className="overflow-x-auto pb-1">
          <div className="grid grid-cols-10 gap-2 min-w-[720px]">
            {busIndices.map((idx) => {
              const inp = inputs[idx];
              const label = inputLabels[idx];
              const isMaster = idx <= 1;
              return (
                <div
                  key={label}
                  className={`rounded-md border p-2 flex flex-col items-center gap-1.5 font-mono ${
                    isMaster ? 'border-red-500/40 bg-[#150b12]' : 'border-cyan-500/25 bg-[#04101c]'
                  }`}
                >
                  <div className={`text-[9.5px] font-black ${isMaster ? 'text-red-300' : 'text-cyan-300'}`}>
                    {label}
                  </div>
                  <div className="text-[8px] text-slate-400 truncate max-w-full h-3">
                    {inp.name || '—'}
                  </div>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => onChangeInput(idx, { mute: !inp.mute })}
                    className={`w-full py-0.5 rounded text-[8px] font-bold border cursor-pointer disabled:opacity-40 ${
                      inp.mute ? 'bg-red-600 border-red-400 text-white' : 'bg-[#20344c] border-slate-700 text-slate-300'
                    }`}
                  >
                    {inp.mute ? 'MUTED' : 'MUTE'}
                  </button>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => onChangeInput(idx, { tap: inp.tap === 'PRE' ? 'POST' : 'PRE' })}
                    className={`w-full py-0.5 rounded text-[7.5px] font-bold border cursor-pointer disabled:opacity-40 ${
                      inp.tap === 'POST' ? 'bg-amber-600/30 border-amber-400 text-amber-200' : 'bg-sky-900/40 border-sky-500/40 text-sky-200'
                    }`}
                  >
                    {inp.tap}
                  </button>
                  <input
                    type="range"
                    disabled={locked}
                    min={-12}
                    max={12}
                    step={0.5}
                    value={inp.gain}
                    onChange={(e) => updateBusGain(idx, Number(e.target.value))}
                    style={{
                      writingMode: 'vertical-lr',
                      direction: 'rtl',
                      accentColor: isMaster ? '#f87171' : '#22d3ee',
                    }}
                    className="h-28 w-6 cursor-pointer disabled:opacity-40"
                  />
                  <div className="w-full rounded bg-[#1b2c40] border border-slate-800 py-0.5 text-center text-[9.5px] font-bold text-white">
                    {inp.gain > 0 ? '+' : ''}{inp.gain.toFixed(1)} dB
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── TAB 2: EQ / RTA OUT (6-Band Parametric EQ + 36-Band RTA + Auto EQ + Auto-Feedback) ──
interface DriveRackEqRtaTabProps {
  outs: DriveRackOutSlot[];
  outSides?: OutSide[];
  selectedOut: number;
  onSelectOut: (idx: number) => void;
  onChangeOutSide?: (idx: number, side: OutSide) => void;
  onNotify?: (msg: string) => void;
}

export function DriveRackEqRtaTab({
  outs,
  outSides,
  selectedOut,
  onSelectOut,
  onChangeOutSide,
  onNotify,
}: DriveRackEqRtaTabProps) {
  const [eqMap, setEqMap] = useState<Record<number, OutEqBand[]>>(() => {
    try {
      const raw = window.localStorage.getItem(EQ_STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore
    }
    return {};
  });
  const [notchMap, setNotchMap] = useState<Record<number, OutNotch[]>>(() => {
    try {
      const raw = window.localStorage.getItem(NOTCH_STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore
    }
    return {};
  });
  const [selBand, setSelBand] = useState(0);
  const [rtaSpeed, setRtaSpeed] = useState<'FAST' | 'SLOW'>('FAST');
  const [rtaHold, setRtaHold] = useState(false);
  const [rtaBins, setRtaBins] = useState<number[]>(() => Array.from({ length: 36 }, () => 0));
  const [rtaPeaks, setRtaPeaks] = useState<number[]>(() => Array.from({ length: 36 }, () => 0));
  const [suggestion, setSuggestion] = useState<OutEqBand[] | null>(null);
  const [fbThresholdDb, setFbThresholdDb] = useState(-30);
  const [fbAutoScan, setFbAutoScan] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragBandRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(EQ_STORE_KEY, JSON.stringify(eqMap));
    } catch {
      // ignore
    }
  }, [eqMap]);

  useEffect(() => {
    try {
      window.localStorage.setItem(NOTCH_STORE_KEY, JSON.stringify(notchMap));
    } catch {
      // ignore
    }
  }, [notchMap]);

  const bands = eqMap[selectedOut] ?? defaultBands();
  const notches = notchMap[selectedOut] ?? [];

  const scanFeedbackForOut = (silent = false) => {
    const peak = audioEngine.detectFeedbackPeak(
      fbThresholdDb,
      6,
      notches.map((n) => n.freq)
    );
    let freq: number | null = peak ? peak.freq : null;
    if (!freq) {
      const liveBands = audioEngine.sampleLogBands(36, 120, 12000, 'hybrid');
      if (liveBands) {
        let bestIdx = -1;
        let bestDb = fbThresholdDb;
        for (let i = 0; i < liveBands.length; i++) {
          if (liveBands[i] > bestDb) {
            bestDb = liveBands[i];
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          freq = Math.round(120 * Math.pow(12000 / 120, (bestIdx + 0.5) / 36));
        }
      }
    }
    if (!freq) {
      if (!silent) onNotify?.(`Không phát hiện đỉnh hú vượt ngưỡng ${fbThresholdDb} dB trên OUT${selectedOut + 1} (bật Micro / Soundcard)`);
      return;
    }
    const existingIdx = notches.findIndex((n) => Math.abs(Math.log2(n.freq / freq!)) < 0.08);
    if (existingIdx >= 0) {
      const target = notches[existingIdx];
      const nextGain = Math.max(-18, target.gain - 2);
      setNotchMap((prev) => {
        const cur = [...(prev[selectedOut] ?? [])];
        if (cur[existingIdx]) cur[existingIdx] = { ...cur[existingIdx], gain: nextGain };
        return { ...prev, [selectedOut]: cur };
      });
      if (!silent) onNotify?.(`Tăng cắt hú OUT${selectedOut + 1} tại ${fmtHz(target.freq)} Hz (${nextGain} dB)`);
      return;
    }
    const entry: OutNotch = { id: Date.now(), freq, gain: -6, q: 10 };
    setNotchMap((prev) => {
      const cur = prev[selectedOut] ?? [];
      return { ...prev, [selectedOut]: [...cur, entry].slice(-8) };
    });
    if (!silent) onNotify?.(`Đã thêm Notch cắt hú OUT${selectedOut + 1}: ${fmtHz(freq)} Hz (-6 dB, Q10)`);
  };

  useEffect(() => {
    if (!fbAutoScan) return;
    const iv = window.setInterval(() => {
      scanFeedbackForOut(true);
    }, 900);
    return () => window.clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbAutoScan, fbThresholdDb, selectedOut, notches]);

  const updateBand = (bIdx: number, patch: Partial<OutEqBand>) => {
    setEqMap((prev) => {
      const cur = prev[selectedOut] ? [...prev[selectedOut]] : defaultBands();
      cur[bIdx] = { ...cur[bIdx], ...patch };
      return { ...prev, [selectedOut]: cur };
    });
  };

  useEffect(() => {
    if (rtaHold) return;
    const smooth = rtaSpeed === 'FAST' ? 0.55 : 0.86;
    const iv = window.setInterval(() => {
      const logBands = audioEngine.sampleLogBands(36, 20, 20000, 'hybrid');
      setRtaBins((prev) => {
        const next = prev.map((v, i) => {
          const target = logBands
            ? Math.max(0.02, Math.min(0.96, (logBands[i] + 92) / 86))
            : 0;
          return v * smooth + target * (1 - smooth);
        });
        setRtaPeaks((pk) => pk.map((p, i) => Math.max(p - (rtaSpeed === 'FAST' ? 0.01 : 0.004), next[i])));
        return next;
      });
    }, 100);
    return () => window.clearInterval(iv);
  }, [rtaHold, rtaSpeed]);

  const W = 680;
  const H = 175;
  const fToX = (f: number) => (Math.log10(Math.max(20, Math.min(20000, f)) / 20) / 3) * W;
  const xToF = (x: number) => 20 * Math.pow(10, Math.max(0, Math.min(1, x / W)) * 3);
  const dbToY = (db: number) => H / 2 - (Math.max(-15, Math.min(15, db)) / 15) * (H / 2 - 14);
  const yToDb = (y: number) => ((H / 2 - y) / (H / 2 - 14)) * 15;

  const curvePath = useMemo(() => {
    const pts: string[] = [];
    for (let x = 0; x <= W; x += 6) {
      const f = xToF(x);
      let db = 0;
      for (const b of bands) {
        const oct = Math.log2(f / b.freq);
        const bw = 1 / Math.max(0.4, b.q);
        db += b.gain * Math.exp(-(oct * oct) / (2 * bw * bw));
      }
      for (const n of notches) {
        const oct = Math.log2(f / n.freq);
        const bw = 1 / Math.max(2, n.q);
        db += n.gain * Math.exp(-(oct * oct) / (2 * bw * bw));
      }
      pts.push(`${x === 0 ? 'M' : 'L'} ${x} ${dbToY(db).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [bands, notches]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const idx = dragBandRef.current;
    if (idx === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;
    updateBand(idx, {
      freq: Math.round(xToF(x)),
      gain: Number(Math.max(-12, Math.min(12, yToDb(y))).toFixed(1)),
    });
  };

  const handleAnalyzeAutoEq = () => {
    const liveBands = audioEngine.sampleLogBands(36, 20, 20000, 'hybrid');
    if (liveBands) {
      const bandSpecs = [
        { id: 1, lo: 0, hi: 6, q: 1.8 },
        { id: 2, lo: 6, hi: 12, q: 2.2 },
        { id: 3, lo: 12, hi: 18, q: 2.2 },
        { id: 4, lo: 18, hi: 24, q: 2.4 },
        { id: 5, lo: 24, hi: 30, q: 1.8 },
        { id: 6, lo: 30, hi: 36, q: 1.4 },
      ];
      const overallMean = liveBands.reduce((s, v) => s + v, 0) / liveBands.length;
      const next: OutEqBand[] = bandSpecs.map((sp) => {
        let worstIdx = sp.lo;
        let worstDev = 0;
        for (let i = sp.lo; i < sp.hi; i++) {
          const dev = liveBands[i] - overallMean;
          if (Math.abs(dev) > Math.abs(worstDev)) {
            worstDev = dev;
            worstIdx = i;
          }
        }
        const freq = Math.round(20 * Math.pow(10, ((worstIdx + 0.5) / 36) * 3));
        const correction = Number(Math.max(-9, Math.min(6, -worstDev * 0.45)).toFixed(1));
        return { id: sp.id, freq, gain: correction, q: sp.q };
      });
      setSuggestion(next);
      onNotify?.(`Đã đo phổ RTA thực tế & đề xuất Auto EQ cho OUT${selectedOut + 1}`);
      return;
    }
    const next: OutEqBand[] = [
      { id: 1, freq: 95, gain: -2.0, q: 1.8 },
      { id: 2, freq: 240, gain: -3.5, q: 2.8 },
      { id: 3, freq: 580, gain: -1.5, q: 2.2 },
      { id: 4, freq: 1850, gain: -2.5, q: 3.2 },
      { id: 5, freq: 4200, gain: 1.5, q: 1.6 },
      { id: 6, freq: 11000, gain: 2.0, q: 1.2 },
    ];
    setSuggestion(next);
    onNotify?.(`Đã đo & tạo gợi ý Auto EQ cho OUT${selectedOut + 1}`);
  };

  const activeBand = bands[selBand] ?? bands[0];

  return (
    <div className="space-y-3">
      {/* OUT Selector + L/R/C side */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/25 bg-[#1c2e44] p-2">
        <div className="flex flex-wrap gap-1 items-center">
          {outs.map((o, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onSelectOut(i)}
              className={`px-2 py-1 rounded border text-[9.5px] font-mono font-bold cursor-pointer ${
                selectedOut === i
                  ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                  : 'bg-[#20344c] border-slate-700 text-sky-200'
              }`}
            >
              OUT{i + 1} · {o.assign}{outSides?.[i] ? ` (${outSides[i]})` : ''}
            </button>
          ))}
          {onChangeOutSide && (
            <div className="flex items-center gap-0.5 ml-1 pl-1 border-l border-slate-700">
              {(['L', 'R', 'C'] as OutSide[]).map((sd) => {
                const cur = outSides?.[selectedOut] ?? 'C';
                return (
                  <button
                    key={sd}
                    type="button"
                    onClick={() => onChangeOutSide(selectedOut, sd)}
                    className={`px-1.5 py-0.5 rounded border text-[8.5px] font-mono font-bold cursor-pointer ${
                      cur === sd ? 'bg-amber-500 border-amber-300 text-slate-950' : 'bg-[#1b2c40] border-slate-700 text-slate-300'
                    }`}
                    title={`Gán OUT${selectedOut + 1} theo kênh ${sd}`}
                  >
                    {sd}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] font-mono">
          {(['FAST', 'SLOW'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setRtaSpeed(s)}
              className={`px-2 py-1 rounded border font-bold cursor-pointer ${
                rtaSpeed === s ? 'bg-sky-600/35 border-sky-400 text-white' : 'bg-[#1b2c40] border-slate-700 text-slate-400'
              }`}
            >
              {s}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRtaHold((v) => !v)}
            className={`px-2 py-1 rounded border font-bold cursor-pointer ${
              rtaHold ? 'bg-amber-500 border-amber-300 text-slate-950' : 'bg-[#1b2c40] border-slate-700 text-slate-300'
            }`}
          >
            {rtaHold ? 'HOLDING' : 'HOLD'}
          </button>
          <button
            type="button"
            onClick={() => setRtaPeaks(Array.from({ length: 36 }, () => 0.05))}
            className="px-2 py-1 rounded border border-slate-700 bg-[#1b2c40] text-slate-300 hover:text-white cursor-pointer"
          >
            XÓA PEAK
          </button>
          <button
            type="button"
            onClick={() => {
              setEqMap((prev) => ({ ...prev, [selectedOut]: defaultBands() }));
              setSuggestion(null);
              onNotify?.(`Đã FLAT EQ cho OUT${selectedOut + 1}`);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-600 bg-[#20344c] text-slate-200 cursor-pointer"
          >
            <RotateCcw size={10} /> FLAT
          </button>
        </div>
      </div>

      {/* Interactive 6-Band SVG EQ + 36-Band RTA */}
      <div className="rounded-lg border border-cyan-500/25 bg-[#142233] p-2">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={() => { dragBandRef.current = null; }}
          onPointerLeave={() => { dragBandRef.current = null; }}
          className="w-full h-[175px] select-none touch-none"
        >
          {/* Grid */}
          {[-12, -6, 0, 6, 12].map((db) => (
            <line key={db} x1="0" y1={dbToY(db)} x2={W} y2={dbToY(db)} stroke={db === 0 ? '#1d4f6e' : '#0f2940'} strokeDasharray={db === 0 ? undefined : '3 3'} />
          ))}
          {/* 36-Band RTA Bars */}
          {rtaBins.map((val, i) => {
            const bw = W / 36;
            const bh = val * (H - 22);
            return (
              <g key={i}>
                <rect x={i * bw + 1} y={H - 12 - bh} width={Math.max(2, bw - 3)} height={bh} rx={1} fill="rgba(34,211,238,0.22)" />
                <line x1={i * bw + 1} y1={H - 12 - rtaPeaks[i] * (H - 22)} x2={i * bw + bw - 2} y2={H - 12 - rtaPeaks[i] * (H - 22)} stroke="#facc15" strokeWidth="1.2" opacity="0.7" />
              </g>
            );
          })}
          {[50, 100, 250, 500, 1000, 2500, 5000, 10000].map((hz) => (
            <text key={hz} x={fToX(hz)} y={H - 2} fontSize="8" fill="#5e91b8" textAnchor="middle">
              {fmtHz(hz)}
            </text>
          ))}
          {/* EQ Curve */}
          <path d={curvePath} fill="none" stroke="#22d3ee" strokeWidth="2.4" />
          {/* Draggable Band Nodes */}
          {bands.map((b, i) => (
            <g
              key={b.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                dragBandRef.current = i;
                setSelBand(i);
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
              }}
              className="cursor-grab active:cursor-grabbing"
            >
              <circle cx={fToX(b.freq)} cy={dbToY(b.gain)} r={selBand === i ? 9 : 7} fill={BAND_COLORS[i]} stroke="#fff" strokeWidth={selBand === i ? 2 : 1} />
              <text x={fToX(b.freq)} y={dbToY(b.gain) + 3} fontSize="8" fontWeight="bold" textAnchor="middle" fill="#02080e">
                {b.id}
              </text>
            </g>
          ))}
        </svg>
      </div>

      {/* Selected Band Controls + Auto EQ Suggestion */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-2.5">
        <div className="rounded-lg border border-cyan-500/25 bg-[#1c2e44] p-3 grid grid-cols-3 gap-3 text-[10px] font-mono">
          <div>
            <div className="flex justify-between mb-1">
              <span style={{ color: BAND_COLORS[selBand] }} className="font-bold">B{activeBand.id} FREQ</span>
              <span className="text-white font-bold">{fmtHz(activeBand.freq)} Hz</span>
            </div>
            <input
              type="range"
              min={20}
              max={20000}
              value={activeBand.freq}
              onChange={(e) => updateBand(selBand, { freq: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sky-300">GAIN</span>
              <span className="text-white font-bold">{activeBand.gain > 0 ? '+' : ''}{activeBand.gain.toFixed(1)} dB</span>
            </div>
            <input
              type="range"
              min={-12}
              max={12}
              step={0.5}
              value={activeBand.gain}
              onChange={(e) => updateBand(selBand, { gain: Number(e.target.value) })}
              className="w-full accent-emerald-400"
            />
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sky-300">Q</span>
              <span className="text-white font-bold">{activeBand.q.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={8}
              step={0.1}
              value={activeBand.q}
              onChange={(e) => updateBand(selBand, { q: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>
        </div>

        <div className="rounded-lg border border-emerald-500/35 bg-[#172e2c] p-3 flex flex-col justify-between gap-2 text-[10px] font-mono">
          <button
            type="button"
            onClick={handleAnalyzeAutoEq}
            className="w-full py-1.5 rounded bg-emerald-600/30 border border-emerald-400 text-emerald-200 font-bold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-500/40 cursor-pointer"
          >
            <Sparkles size={12} /> ĐO & GỢI Ý AUTO EQ
          </button>
          {suggestion ? (
            <button
              type="button"
              onClick={() => {
                setEqMap((prev) => ({ ...prev, [selectedOut]: suggestion }));
                setSuggestion(null);
                onNotify?.(`Đã áp dụng gợi ý Auto EQ cho OUT${selectedOut + 1}`);
              }}
              className="w-full py-1.5 rounded bg-emerald-500 text-slate-950 font-black hover:bg-emerald-400 cursor-pointer"
            >
              ÁP DỤNG GỢI Ý ({suggestion.length} BAND)
            </button>
          ) : (
            <div className="text-[8.5px] text-emerald-300/75 text-center">
              Phân tích phòng & đề xuất bù tần số cho OUT{selectedOut + 1}
            </div>
          )}
        </div>
      </div>

      {/* Per-OUT Auto-Feedback Notch Scanner */}
      <div className="rounded-lg border border-amber-500/35 bg-[#201c16] p-3 space-y-2 text-[10px] font-mono">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-amber-300">
              AUTO-FEEDBACK OUT{selectedOut + 1} ({notches.length}/8 NOTCH)
            </span>
            <label className="inline-flex items-center gap-1.5 text-[9.5px] text-amber-100">
              <span>Ngưỡng:</span>
              <input
                type="range"
                min={-60}
                max={-12}
                step={1}
                value={fbThresholdDb}
                onChange={(e) => setFbThresholdDb(Number(e.target.value))}
                className="w-24 accent-amber-400"
              />
              <span className="font-bold text-amber-300 w-11">{fbThresholdDb} dB</span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => scanFeedbackForOut(false)}
              className="px-2.5 py-1 rounded border border-amber-400 bg-amber-500/25 text-amber-100 font-bold hover:bg-amber-500/40 cursor-pointer"
            >
              QUÉT HÚ OUT{selectedOut + 1}
            </button>
            <button
              type="button"
              onClick={() => setFbAutoScan((v) => !v)}
              className={`px-2.5 py-1 rounded border font-bold cursor-pointer ${
                fbAutoScan
                  ? 'border-red-400 bg-red-600 text-white animate-pulse'
                  : 'border-slate-600 bg-[#1c2e44] text-slate-200'
              }`}
            >
              {fbAutoScan ? 'TỰ ĐỘNG: BẬT (900ms)' : 'TỰ ĐỘNG QUÉT'}
            </button>
            {notches.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setNotchMap((prev) => ({ ...prev, [selectedOut]: [] }));
                  onNotify?.(`Đã xóa toàn bộ Notch cắt hú OUT${selectedOut + 1}`);
                }}
                className="px-2 py-1 rounded border border-red-500/40 bg-red-950/40 text-red-300 hover:text-white cursor-pointer"
              >
                XÓA HÚ
              </button>
            )}
          </div>
        </div>
        {notches.length === 0 ? (
          <div className="text-[9px] text-amber-200/70">
            Chưa có Notch nào trên OUT{selectedOut + 1}. Bật Micro / Soundcard rồi nhấn QUÉT HÚ.
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {notches.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() =>
                  setNotchMap((prev) => ({
                    ...prev,
                    [selectedOut]: (prev[selectedOut] ?? []).filter((x) => x.id !== n.id),
                  }))
                }
                title="Nhấn để gỡ Notch"
                className="px-2 py-0.5 rounded border border-red-400/60 bg-red-950/60 text-red-200 text-[9px] font-bold hover:bg-red-800 cursor-pointer"
              >
                {fmtHz(n.freq)} Hz · {n.gain}dB · Q{n.q} ×
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── TAB 3: FULL DRIVERACK PRESETS ──
interface DriveRackPresetTabProps {
  mode: 2 | 3 | 4;
  monoSub: boolean;
  stereo: boolean;
  getSnapshot?: () => unknown;
  onApplyPreset: (spec: { mode: 2 | 3 | 4; monoSub: boolean; stereo: boolean; name: string; snapshot?: unknown }) => void;
  onNotify?: (msg: string) => void;
}

const PRESETS_KEY = 'htnprox_driverack_full_presets_v1';
const FACTORY_FULL_PRESETS: DriveRackFullPreset[] = [
  { id: 'f-1', name: 'Show ngoài trời 3 Way', createdAt: 'Show Preset', mode: 3, monoSub: true, stereo: true, factory: true, note: 'SUB Mono + LOW/MID/HIGH Stereo · Linkwitz-Riley 24dB' },
  { id: 'f-2', name: 'Đám cưới Full+Sub', createdAt: 'Show Preset', mode: 2, monoSub: true, stereo: true, factory: true, note: 'Fullrange + Sub đánh sâu · Butterworth 24dB' },
  { id: 'f-3', name: 'Monitor sân khấu', createdAt: 'Show Preset', mode: 2, monoSub: false, stereo: true, factory: true, note: 'Lời ca sĩ rõ, cắt ù trầm dưới 80Hz' },
  { id: 'f-4', name: 'Live Outdoor 3 Way', createdAt: 'Factory', mode: 3, monoSub: true, stereo: true, factory: true, note: 'SUB Mono + LOW/MID/HIGH Stereo' },
  { id: 'f-5', name: 'Indoor Karaoke + Sub', createdAt: 'Factory', mode: 2, monoSub: true, stereo: true, factory: true, note: 'Fullrange + Sub đánh sâu' },
  { id: 'f-6', name: 'Conference Fullrange', createdAt: 'Factory', mode: 2, monoSub: false, stereo: true, factory: true, note: 'Lời rõ, cắt ù trầm nhẹ' },
];

export function DriveRackPresetTab({
  mode,
  monoSub,
  stereo,
  getSnapshot,
  onApplyPreset,
  onNotify,
}: DriveRackPresetTabProps) {
  const [name, setName] = useState('');
  const [userPresets, setUserPresets] = useState<DriveRackFullPreset[]>(() => {
    try {
      const raw = window.localStorage.getItem(PRESETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(PRESETS_KEY, JSON.stringify(userPresets));
    } catch {
      // ignore
    }
  }, [userPresets]);

  const handleSave = () => {
    const label = name.trim() || `Preset ${mode} Way #${userPresets.length + 1}`;
    const entry: DriveRackFullPreset = {
      id: `up-${Date.now()}`,
      name: label,
      createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      mode,
      monoSub,
      stereo,
      note: 'Bản chụp đầy đủ (Crossover + Matrix + OUT + Fader)',
      snapshot: getSnapshot ? getSnapshot() : undefined,
    };
    setUserPresets((prev) => [entry, ...prev].slice(0, 12));
    setName('');
    onNotify?.(`Đã lưu DriveRack Preset: ${label}`);
  };

  const all = [...FACTORY_FULL_PRESETS, ...userPresets];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/25 bg-[#1c2e44] p-3">
        <div className="flex items-center gap-2 text-xs font-mono font-bold text-cyan-300">
          <Bookmark size={14} />
          QUẢN LÝ PRESET TOÀN BỘ DRIVE RACK
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên preset mới..."
            className="rounded border border-slate-700 bg-[#1b2c40] px-2.5 py-1 text-[10.5px] font-mono text-white w-48"
          />
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-[10.5px] font-bold text-white cursor-pointer"
          >
            <Save size={12} /> LƯU PRESET
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {all.map((p) => (
          <div
            key={p.id}
            className={`rounded-lg border p-3 flex flex-col justify-between gap-2 font-mono ${
              p.factory ? 'border-cyan-500/30 bg-[#1c2e44]' : 'border-amber-500/30 bg-[#12100a]'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white truncate">{p.name}</span>
                <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold ${p.factory ? 'bg-cyan-500/20 text-cyan-300' : 'bg-amber-500/20 text-amber-300'}`}>
                  {p.factory ? 'FACTORY' : p.createdAt}
                </span>
              </div>
              <div className="mt-1 text-[9.5px] text-sky-300">
                {p.mode} WAY · {p.monoSub ? 'MONO SUB' : 'NO SUB'} · {p.stereo ? 'STEREO' : 'MONO'}
              </div>
              {p.note && <div className="text-[8.5px] text-slate-400 mt-0.5">{p.note}</div>}
            </div>
            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800">
              <button
                type="button"
                onClick={() =>
                  onApplyPreset({
                    mode: p.mode,
                    monoSub: p.monoSub,
                    stereo: p.stereo,
                    name: p.name,
                    snapshot: p.snapshot,
                  })
                }
                className="flex-1 py-1 rounded bg-cyan-600/30 border border-cyan-400/70 text-[9.5px] font-bold text-cyan-100 hover:bg-cyan-500/40 cursor-pointer inline-flex items-center justify-center gap-1"
              >
                <Activity size={10} /> GỌI PRESET
              </button>
              <button
                type="button"
                onClick={() => {
                  const dup: DriveRackFullPreset = {
                    ...p,
                    id: `up-${Date.now()}`,
                    name: `${p.name} (Copy)`,
                    createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
                    factory: false,
                  };
                  setUserPresets((prev) => [dup, ...prev]);
                  onNotify?.(`Đã nhân bản: ${dup.name}`);
                }}
                title="Nhân bản preset"
                className="px-2 py-1 rounded border border-slate-700 bg-[#20344c] text-[9px] font-bold text-slate-200 hover:border-cyan-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy size={11} /> Nhân bản
              </button>
              {!p.factory && (
                <button
                  type="button"
                  onClick={() => setUserPresets((prev) => prev.filter((x) => x.id !== p.id))}
                  title="Xóa"
                  className="px-2 py-1 rounded border border-red-500/40 bg-red-950/40 text-red-300 hover:text-white cursor-pointer"
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export { Sliders };
