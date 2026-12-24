import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Copy,
  ClipboardPaste,
  Maximize2,
  Mic,
  Minimize2,
  Play,
  Radio,
  Redo2,
  Square,
  Undo2,
  Waves,
} from 'lucide-react';
import { audioEngine } from '../utils/audioEngine';
import { EQ12_FREQS } from '../utils/eqLink';
import { NotchFilter } from '../types/console';

type EqFilterType = 'LPF' | 'HPF' | 'PEAK' | 'NOTCH' | 'HS' | 'LS';
type SourceKind = 'mic';
type HpfSlope = 12 | 24 | 48;

interface EqBand32 {
  id: number; // 1..32
  freq: number; // 20..20000 Hz
  gain: number; // -15..+15 dB
  q: number; // 0.4..20
  type: EqFilterType;
  bypass: boolean;
}

interface PersistedEq32State {
  bands: EqBand32[];
  hpfOn: boolean;
  hpfSlope: HpfSlope;
  lpfOn: boolean;
  dynOn: boolean;
  dynThr: number;
  dynRange: number;
  dynAtt: number;
  dynRel: number;
  autoGain: boolean;
  masterPct: number;
}

const STORAGE_KEY = 'htnprox_parametric_eq32_v2';
const MIN_F = 20;
const MAX_F = 20000;
const MAX_GAIN = 15;
const X_MARKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const Y_MARKS = [15, 12, 9, 6, 3, 0, -3, -6, -9, -12, -15];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function buildInitialBands(): EqBand32[] {
  return Array.from({ length: 32 }, (_, i) => {
    const id = i + 1;
    const rawFreq = MIN_F * Math.pow(MAX_F / MIN_F, i / 31);
    return {
      id,
      freq: id === 7 ? 76 : Math.round(rawFreq),
      gain: 0,
      q: 1.4,
      type: 'PEAK',
      bypass: false,
    };
  });
}

function bandColor(id: number): string {
  const hue = 228 - ((id - 1) / 31) * 228;
  return `hsl(${Math.round(hue)}, 86%, 56%)`;
}

function freqToNorm(freq: number): number {
  return (Math.log(clamp(freq, MIN_F, MAX_F) / MIN_F)) / Math.log(MAX_F / MIN_F);
}

function normToFreq(norm: number): number {
  return Math.round(MIN_F * Math.pow(MAX_F / MIN_F, clamp(norm, 0, 1)));
}

function formatEqFreq(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz`;
  return `${Math.round(hz)} Hz`;
}

function evaluateBandGain(b: EqBand32, freq: number): number {
  if (b.bypass || (b.type !== 'LPF' && b.type !== 'HPF' && Math.abs(b.gain) < 0.01)) return 0;
  const lf = Math.log10(freq);
  const lc = Math.log10(b.freq);
  const d = lf - lc;
  if (b.type === 'PEAK') {
    const sigma = Math.max(0.02, 0.2 / Math.sqrt(Math.max(0.3, b.q)));
    return b.gain * Math.exp(-(d * d) / (2 * sigma * sigma));
  }
  if (b.type === 'NOTCH') {
    const sigma = Math.max(0.012, 0.08 / Math.sqrt(Math.max(0.3, b.q)));
    const depth = b.gain < 0 ? b.gain : -12;
    return depth * Math.exp(-(d * d) / (2 * sigma * sigma));
  }
  if (b.type === 'HS') return b.gain / (1 + Math.exp(-Math.max(2, b.q * 3.5) * d));
  if (b.type === 'LS') return b.gain / (1 + Math.exp(Math.max(2, b.q * 3.5) * d));
  if (b.type === 'HPF') return freq >= b.freq ? 0 : Math.max(-18, d * (18 + b.q * 6));
  if (b.type === 'LPF') return freq <= b.freq ? 0 : Math.max(-18, -d * (18 + b.q * 6));
  return 0;
}

function evaluateHpfDb(freq: number, on: boolean, slope: HpfSlope): number {
  if (!on) return 0;
  const ratio = 80 / Math.max(10, freq);
  if (ratio <= 0.5) return 0;
  const order = slope === 48 ? 8 : slope === 24 ? 4 : 2;
  return Math.max(-18, -10 * Math.log10(1 + Math.pow(ratio, order * 2)));
}

function evaluateLpfDb(freq: number, on: boolean): number {
  if (!on) return 0;
  const ratio = freq / 16000;
  if (ratio <= 0.5) return 0;
  return Math.max(-18, -10 * Math.log10(1 + Math.pow(ratio, 8)));
}

function VerticalFaderControl({
  label,
  value01,
  display,
  color,
  height = 132,
  onChange,
  onCommit,
}: {
  label: string;
  value01: number;
  display: string;
  color: string;
  height?: number;
  onChange: (next01: number) => void;
  onCommit?: () => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const n = 1 - clamp((clientY - rect.top) / rect.height, 0, 1);
    onChange(n);
  };

  return (
    <div className="flex flex-1 flex-col items-center gap-1 select-none min-w-0">
      <span className="text-[9px] font-bold tracking-wider text-[#8b98a5]">{label}</span>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value01 * 100)}
        onPointerDown={(e) => {
          e.preventDefault();
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientY(e.clientY);
        }}
        onPointerUp={() => {
          if (draggingRef.current) {
            draggingRef.current = false;
            onCommit?.();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(clamp(value01 + 0.03, 0, 1));
            onCommit?.();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(clamp(value01 - 0.03, 0, 1));
            onCommit?.();
          }
        }}
        className="relative w-5 rounded bg-[#0d1217] border border-[#2a333e] cursor-ns-resize touch-none"
        style={{ height }}
      >
        <div
          className="absolute left-0.5 right-0.5 bottom-0.5 rounded-sm"
          style={{
            height: `calc(${clamp(value01, 0, 1) * 100}% - 4px)`,
            minHeight: value01 > 0.01 ? 2 : 0,
            background: color,
            opacity: 0.72,
          }}
        />
        <div
          className="absolute left-[-3px] right-[-3px] h-2.5 rounded-sm border border-black/60 shadow"
          style={{
            bottom: `calc(${clamp(value01, 0, 1) * 100}% - 5px)`,
            background: '#e8eef4',
          }}
        />
      </div>
      <span className="font-mono text-[9.5px] font-bold text-[#e8eef4] tabular-nums whitespace-nowrap">
        {display}
      </span>
    </div>
  );
}

function MiniParamSlider({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (val: number) => void;
}) {
  return (
    <label className="block space-y-0.5">
      <div className="flex items-center justify-between text-[9px] font-mono">
        <span className="text-[#8b98a5] font-bold">{label}</span>
        <span className="text-[#e8eef4] tabular-nums">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 accent-[#ff7a1a] cursor-pointer"
      />
    </label>
  );
}

interface ParametricEq32ViewProps {
  channelNumber: number;
  channelName: string;
  masterEnergy: number;
  audioMode: 'off' | 'mic';
  onNotify: (msg: string) => void;
  linkedEq12Gains?: number[];
  linkedNotches?: NotchFilter[];
  onSyncEq12FromEq32?: (freq: number, gain: number) => void;
}

export function ParametricEq32View({
  channelNumber,
  channelName,
  masterEnergy,
  audioMode,
  onNotify,
  linkedEq12Gains,
  linkedNotches,
  onSyncEq12FromEq32,
}: ParametricEq32ViewProps) {
  const initialState = (() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedEq32State>;
        if (Array.isArray(parsed.bands) && parsed.bands.length === 32) {
          return {
            bands: parsed.bands,
            hpfOn: Boolean(parsed.hpfOn ?? true),
            hpfSlope: (parsed.hpfSlope === 12 || parsed.hpfSlope === 48 ? parsed.hpfSlope : 24) as HpfSlope,
            lpfOn: Boolean(parsed.lpfOn ?? false),
            dynOn: Boolean(parsed.dynOn ?? true),
            dynThr: typeof parsed.dynThr === 'number' ? parsed.dynThr : -18,
            dynRange: typeof parsed.dynRange === 'number' ? parsed.dynRange : 12,
            dynAtt: typeof parsed.dynAtt === 'number' ? parsed.dynAtt : 10,
            dynRel: typeof parsed.dynRel === 'number' ? parsed.dynRel : 120,
            autoGain: Boolean(parsed.autoGain ?? false),
            masterPct: typeof parsed.masterPct === 'number' ? parsed.masterPct : 75,
          };
        }
      }
    } catch {
      // ignore corrupted storage
    }
    return {
      bands: buildInitialBands(),
      hpfOn: true,
      hpfSlope: 24 as HpfSlope,
      lpfOn: false,
      dynOn: true,
      dynThr: -18,
      dynRange: 12,
      dynAtt: 10,
      dynRel: 120,
      autoGain: false,
      masterPct: 75,
    };
  })();

  const [bands, setBands] = useState<EqBand32[]>(initialState.bands);
  const [selectedIdx, setSelectedIdx] = useState<number>(6); // Band 07 (76 Hz)
  const [inOn, setInOn] = useState<boolean>(true);
  const [outOn, setOutOn] = useState<boolean>(true);
  const [channelMode, setChannelMode] = useState<'STEREO' | 'MONO'>('STEREO');
  const [eqBypass, setEqBypass] = useState<boolean>(false);
  const [smoothDrag, setSmoothDrag] = useState<boolean>(true);
  const [showRta, setShowRta] = useState<boolean>(true);
  const [peakMode, setPeakMode] = useState<'FAST' | 'HOLD'>('HOLD');
  const [expanded, setExpanded] = useState<boolean>(false);

  const [hpfOn, setHpfOn] = useState<boolean>(initialState.hpfOn);
  const [hpfSlope, setHpfSlope] = useState<HpfSlope>(initialState.hpfSlope);
  const [lpfOn, setLpfOn] = useState<boolean>(initialState.lpfOn);
  const [dynOn, setDynOn] = useState<boolean>(initialState.dynOn);
  const [dynThr, setDynThr] = useState<number>(initialState.dynThr);
  const [dynRange, setDynRange] = useState<number>(initialState.dynRange);
  const [dynAtt, setDynAtt] = useState<number>(initialState.dynAtt);
  const [dynRel, setDynRel] = useState<number>(initialState.dynRel);
  const [autoGain, setAutoGain] = useState<boolean>(initialState.autoGain);
  const [masterPct, setMasterPct] = useState<number>(initialState.masterPct);

  // Local real Web Audio source controls (Micro / Soundcard only)
  const [inputGain, setInputGain] = useState<number>(0.75);
  const [running, setRunning] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('');

  // Undo / Redo / Copy / Paste
  const [undoStack, setUndoStack] = useState<EqBand32[][]>([]);
  const [redoStack, setRedoStack] = useState<EqBand32[][]>([]);
  const [clipboardBands, setClipboardBands] = useState<EqBand32[] | null>(null);

  // Live DOM meter refs (avoid 60fps React re-renders)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragIdxRef = useRef<number | null>(null);
  const dragSnapshotRef = useRef<EqBand32[] | null>(null);
  const peakHoldArrRef = useRef<Float32Array>(new Float32Array(180).fill(-45));
  const meterLRef = useRef<HTMLDivElement | null>(null);
  const meterRRef = useRef<HTMLDivElement | null>(null);
  const inDbTextRef = useRef<HTMLSpanElement | null>(null);
  const scDbTextRef = useRef<HTMLSpanElement | null>(null);
  const scBarRef = useRef<HTMLDivElement | null>(null);
  const grTextRef = useRef<HTMLSpanElement | null>(null);

  // Real Web Audio graph refs
  const audioRef = useRef<{
    ctx: AudioContext;
    srcNode: AudioNode;
    osc?: OscillatorNode;
    stream?: MediaStream;
    inGain: GainNode;
    hpfNodes: BiquadFilterNode[];
    eqNodes: BiquadFilterNode[];
    lpfNode: BiquadFilterNode;
    compNode: DynamicsCompressorNode;
    autoGainNode: GainNode;
    masterGain: GainNode;
    analyser: AnalyserNode;
    scFilter: BiquadFilterNode;
    scAnalyser: AnalyserNode;
  } | null>(null);

  const liveRef = useRef({
    bands,
    selectedIdx,
    eqBypass,
    hpfOn,
    hpfSlope,
    lpfOn,
    dynOn,
    dynThr,
    dynRange,
    dynAtt,
    dynRel,
    autoGain,
    showRta,
    peakMode,
    masterEnergy,
    inOn,
    outOn,
    running,
  });
  liveRef.current = {
    bands,
    selectedIdx,
    eqBypass,
    hpfOn,
    hpfSlope,
    lpfOn,
    dynOn,
    dynThr,
    dynRange,
    dynAtt,
    dynRel,
    autoGain,
    showRta,
    peakMode,
    masterEnergy,
    inOn,
    outOn,
    running,
  };

  // Sync incoming 12-band EQ + active Auto-Feedback Notches straight into 32-band EQ
  const linkedSigRef = useRef<string>('');
  useEffect(() => {
    const gains = linkedEq12Gains ?? [];
    const activeN = (linkedNotches ?? []).filter((n) => n.active && n.gain < -0.05);
    const sig = `${channelNumber}|${gains.join(',')}|${activeN.map((n) => `${Math.round(n.freq)}:${n.gain.toFixed(1)}`).join(';')}`;
    if (sig === linkedSigRef.current) return;
    linkedSigRef.current = sig;
    if (gains.length !== 12 && activeN.length === 0) return;

    setBands((prev) => {
      const next = prev.map((b) => ({ ...b }));
      // Map each of the 12 main-screen EQ bands to its nearest 32-band slot
      if (gains.length === 12) {
        EQ12_FREQS.forEach((f12, idx12) => {
          const g12 = gains[idx12] ?? 0;
          let bestIdx = 0;
          let bestDist = Infinity;
          next.forEach((b, bi) => {
            const d = Math.abs(Math.log10(Math.max(20, b.freq) / f12));
            if (d < bestDist) {
              bestDist = d;
              bestIdx = bi;
            }
          });
          if (Math.abs(g12) >= 0.05) {
            next[bestIdx] = {
              ...next[bestIdx],
              gain: clamp(g12, -MAX_GAIN, MAX_GAIN),
              bypass: false,
            };
          }
        });
      }
      // Stamp active Auto-Feedback notches directly onto nearest 32-band slots as NOTCH
      activeN.forEach((n) => {
        let bestIdx = 0;
        let bestDist = Infinity;
        next.forEach((b, bi) => {
          const d = Math.abs(Math.log10(Math.max(20, b.freq) / Math.max(20, n.freq)));
          if (d < bestDist) {
            bestDist = d;
            bestIdx = bi;
          }
        });
        next[bestIdx] = {
          ...next[bestIdx],
          freq: Math.round(clamp(n.freq, MIN_F, MAX_F)),
          gain: clamp(n.gain, -MAX_GAIN, 0),
          q: clamp(n.q / 2, 1.5, 20),
          type: 'NOTCH',
          bypass: false,
        };
      });
      return next;
    });
  }, [channelNumber, linkedEq12Gains, linkedNotches]);

  // Persist to localStorage & sync global audioEngine
  useEffect(() => {
    try {
      const payload: PersistedEq32State = {
        bands,
        hpfOn,
        hpfSlope,
        lpfOn,
        dynOn,
        dynThr,
        dynRange,
        dynAtt,
        dynRel,
        autoGain,
        masterPct,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota error
    }
    audioEngine.syncEq32(bands, eqBypass);
  }, [bands, eqBypass, hpfOn, hpfSlope, lpfOn, dynOn, dynThr, dynRange, dynAtt, dynRel, autoGain, masterPct]);

  // Push live DSP parameters into local Web Audio graph
  useEffect(() => {
    const g = audioRef.current;
    if (!g) return;
    const now = g.ctx.currentTime;
    g.inGain.gain.setTargetAtTime(inOn ? inputGain : 0, now, 0.02);
    g.masterGain.gain.setTargetAtTime(outOn ? (masterPct / 100) * 0.0 : 0, now, 0.02);
    g.autoGainNode.gain.setTargetAtTime(autoGain ? 1.32 : 1.0, now, 0.04);

    const activeStages = hpfSlope === 48 ? 4 : hpfSlope === 24 ? 2 : 1;
    g.hpfNodes.forEach((node, i) => {
      node.frequency.setTargetAtTime(!eqBypass && hpfOn && i < activeStages ? 80 : 10, now, 0.02);
    });
    g.lpfNode.frequency.setTargetAtTime(!eqBypass && lpfOn ? 16000 : 22000, now, 0.02);
    g.eqNodes.forEach((node, i) => {
      const b = bands[i];
      if (!b) return;
      node.type =
        b.type === 'HS' ? 'highshelf' : b.type === 'LS' ? 'lowshelf' : b.type === 'NOTCH' ? 'notch' : 'peaking';
      node.frequency.setTargetAtTime(clamp(b.freq, MIN_F, MAX_F), now, 0.02);
      node.Q.setTargetAtTime(clamp(b.q, 0.3, 20), now, 0.02);
      node.gain.setTargetAtTime(eqBypass || b.bypass ? 0 : clamp(b.gain, -MAX_GAIN, MAX_GAIN), now, 0.02);
    });
    g.compNode.threshold.setTargetAtTime(dynOn && !eqBypass ? dynThr : 0, now, 0.02);
    g.compNode.ratio.setTargetAtTime(dynOn && !eqBypass ? Math.max(1, 1 + dynRange / 4) : 1, now, 0.02);
    g.compNode.attack.setTargetAtTime(clamp(dynAtt / 1000, 0.001, 0.25), now, 0.02);
    g.compNode.release.setTargetAtTime(clamp(dynRel / 1000, 0.02, 1), now, 0.02);
  }, [bands, eqBypass, hpfOn, hpfSlope, lpfOn, dynOn, dynThr, dynRange, dynAtt, dynRel, autoGain, inputGain, masterPct, inOn, outOn]);

  const stopAudio = useCallback(() => {
    const g = audioRef.current;
    if (g) {
      try {
        if ('stop' in g.srcNode && typeof (g.srcNode as OscillatorNode).stop === 'function') {
          (g.srcNode as OscillatorNode).stop();
        }
      } catch {
        // ignore
      }
      g.stream?.getTracks().forEach((tr) => tr.stop());
      g.ctx.close().catch(() => {});
      audioRef.current = null;
    }
    setRunning(false);
    setStatusMsg('');
  }, []);

  const startAudio = useCallback(
    async () => {
      stopAudio();
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        await ctx.resume();

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        const srcNode: AudioNode = ctx.createMediaStreamSource(stream);
        setStatusMsg('MICRO đang chạy (ngắt loa tránh hú · chỉ đo RTA/Sidechain)');

        const inGain = ctx.createGain();
        inGain.gain.value = inOn ? inputGain : 0;

        const hpfNodes: BiquadFilterNode[] = Array.from({ length: 4 }, (_, i) => {
          const f = ctx.createBiquadFilter();
          f.type = 'highpass';
          f.Q.value = 0.707;
          const activeStages = hpfSlope === 48 ? 4 : hpfSlope === 24 ? 2 : 1;
          f.frequency.value = !eqBypass && hpfOn && i < activeStages ? 80 : 10;
          return f;
        });

        const eqNodes: BiquadFilterNode[] = bands.map((b) => {
          const f = ctx.createBiquadFilter();
          f.type = b.type === 'HS' ? 'highshelf' : b.type === 'LS' ? 'lowshelf' : b.type === 'NOTCH' ? 'notch' : 'peaking';
          f.frequency.value = clamp(b.freq, MIN_F, MAX_F);
          f.Q.value = clamp(b.q, 0.3, 20);
          f.gain.value = eqBypass || b.bypass ? 0 : clamp(b.gain, -MAX_GAIN, MAX_GAIN);
          return f;
        });

        const lpfNode = ctx.createBiquadFilter();
        lpfNode.type = 'lowpass';
        lpfNode.frequency.value = !eqBypass && lpfOn ? 16000 : 22000;
        lpfNode.Q.value = 0.707;

        const compNode = ctx.createDynamicsCompressor();
        compNode.threshold.value = dynOn && !eqBypass ? dynThr : 0;
        compNode.ratio.value = dynOn && !eqBypass ? Math.max(1, 1 + dynRange / 4) : 1;
        compNode.attack.value = clamp(dynAtt / 1000, 0.001, 0.25);
        compNode.release.value = clamp(dynRel / 1000, 0.02, 1);

        const autoGainNode = ctx.createGain();
        autoGainNode.gain.value = autoGain ? 1.32 : 1.0;

        const masterGain = ctx.createGain();
        masterGain.gain.value = 0.0;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.78;

        const scFilter = ctx.createBiquadFilter();
        scFilter.type = 'bandpass';
        scFilter.frequency.value = 76;
        scFilter.Q.value = 2.5;
        const scAnalyser = ctx.createAnalyser();
        scAnalyser.fftSize = 512;

        // Wire chain
        let cur: AudioNode = srcNode;
        cur.connect(inGain);
        inGain.connect(scFilter);
        scFilter.connect(scAnalyser);

        cur = inGain;
        for (const h of hpfNodes) {
          cur.connect(h);
          cur = h;
        }
        for (const eq of eqNodes) {
          cur.connect(eq);
          cur = eq;
        }
        cur.connect(lpfNode);
        lpfNode.connect(compNode);
        compNode.connect(autoGainNode);
        autoGainNode.connect(analyser);
        analyser.connect(masterGain);
        masterGain.connect(ctx.destination);

        audioRef.current = {
          ctx,
          srcNode,
          stream,
          inGain,
          hpfNodes,
          eqNodes,
          lpfNode,
          compNode,
          autoGainNode,
          masterGain,
          analyser,
          scFilter,
          scAnalyser,
        };
        setRunning(true);
        onNotify('EQ 32 Band: Đang đo MICRO thật');
      } catch {
        setRunning(false);
        setStatusMsg('Không mở được Micro / Soundcard (kiểm tra quyền truy cập Micro)');
        onNotify('Không khởi động được nguồn audio EQ 32 band');
      }
    },
    [autoGain, bands, dynAtt, dynOn, dynRange, dynRel, dynThr, eqBypass, hpfOn, hpfSlope, inOn, inputGain, lpfOn, onNotify, stopAudio]
  );

  useEffect(() => {
    return () => stopAudio();
  }, [stopAudio]);

  // High-DPI EQ + RTA + Peak Hold canvas renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let tick = 0;
    const fftBuf = new Float32Array(1024);
    const scBuf = new Float32Array(512);
    const timeBuf = new Float32Array(2048);

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(240, Math.floor(rect.width * dpr));
      canvas.height = Math.max(200, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(stage);

    const draw = () => {
      const st = liveRef.current;
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      if (w <= 0 || h <= 0) {
        raf = requestAnimationFrame(draw);
        return;
      }
      tick += 0.04;

      const padL = 34;
      const padR = 12;
      const padT = 14;
      const padB = 26;
      const uw = w - padL - padR;
      const uh = h - padT - padB;
      const xForF = (f: number) => padL + freqToNorm(f) * uw;
      const yForDb = (db: number) => padT + ((MAX_GAIN - clamp(db, -MAX_GAIN, MAX_GAIN)) / (MAX_GAIN * 2)) * uh;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#090d11';
      ctx.fillRect(0, 0, w, h);

      // Horizontal dB grid
      Y_MARKS.forEach((db) => {
        const y = Math.round(yForDb(db)) + 0.5;
        ctx.strokeStyle = db === 0 ? 'rgba(232,238,244,0.28)' : 'rgba(139,152,165,0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();

        ctx.fillStyle = db === 0 ? '#e8eef4' : '#7c8b99';
        ctx.font = '500 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(db > 0 ? `+${db}` : `${db}`, padL - 6, y + 3);
      });

      // Vertical freq grid
      X_MARKS.forEach((f) => {
        const x = Math.round(xForF(f)) + 0.5;
        ctx.strokeStyle = 'rgba(139,152,165,0.12)';
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, h - padB);
        ctx.stroke();

        ctx.fillStyle = '#7c8b99';
        ctx.font = '500 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, h - padB + 15);
      });

      // Read live audio or global engine audio
      const g = audioRef.current;
      const globalFft = !g ? audioEngine.getSpectrumDb() : null;
      let rmsDb = -60;
      let scDb = -60;
      let grDb = 0;

      if (g) {
        g.analyser.getFloatFrequencyData(fftBuf);
        g.analyser.getFloatTimeDomainData(timeBuf);
        let sum = 0;
        for (let i = 0; i < timeBuf.length; i++) sum += timeBuf[i] * timeBuf[i];
        rmsDb = Math.max(-60, 20 * Math.log10(Math.sqrt(sum / timeBuf.length) + 1e-6));

        g.scAnalyser.getFloatTimeDomainData(scBuf);
        let scSum = 0;
        for (let i = 0; i < scBuf.length; i++) scSum += scBuf[i] * scBuf[i];
        scDb = Math.max(-60, 20 * Math.log10(Math.sqrt(scSum / scBuf.length) + 1e-6));
        grDb = g.compNode.reduction;
      } else {
        const fallback = audioEngine.getRmsPeakDb();
        if (fallback) {
          rmsDb = fallback.rmsDb;
          scDb = fallback.rmsDb - 4;
        } else {
          rmsDb = -60;
          scDb = -60;
        }
      }

      // Update live meters via refs
      const normIn = clamp((rmsDb + 48) / 48, 0, 1);
      if (meterLRef.current) meterLRef.current.style.height = `${Math.round(normIn * 100)}%`;
      if (meterRRef.current) meterRRef.current.style.height = `${Math.round(clamp(normIn * 0.96, 0, 1) * 100)}%`;
      if (inDbTextRef.current) inDbTextRef.current.textContent = rmsDb > -59 ? `${rmsDb.toFixed(1)} dB` : '— dB';
      if (scDbTextRef.current) scDbTextRef.current.textContent = scDb > -59 ? `${scDb.toFixed(1)} dB` : '— dB';
      if (scBarRef.current) scBarRef.current.style.width = `${Math.round(clamp((scDb + 48) / 48, 0, 1) * 100)}%`;
      if (grTextRef.current) grTextRef.current.textContent = `${grDb.toFixed(1)} dB`;

      // RTA Spectrum + Peak Hold curve
      const samples = 180;
      const peaks = peakHoldArrRef.current;
      if (st.showRta) {
        ctx.beginPath();
        for (let i = 0; i < samples; i++) {
          const u = i / (samples - 1);
          const f = normToFreq(u);
          let dbVal = -15;
          if (g) {
            const bin = clamp(Math.round((f / (g.ctx.sampleRate / 2)) * fftBuf.length), 0, fftBuf.length - 1);
            dbVal = clamp((fftBuf[bin] + 64) * 0.42, -15, 14);
          } else if (globalFft) {
            const bin = clamp(Math.round((f / (globalFft.sampleRate / 2)) * globalFft.data.length), 0, globalFft.data.length - 1);
            dbVal = clamp((globalFft.data[bin] + 58) * 0.45, -15, 14);
          } else {
            dbVal = -15;
          }
          if (dbVal > peaks[i]) peaks[i] = dbVal;
          else peaks[i] = st.peakMode === 'HOLD' ? Math.max(dbVal, peaks[i] - 0.03) : Math.max(dbVal, peaks[i] - 0.35);

          const x = padL + u * uw;
          const y = yForDb(dbVal);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.lineTo(w - padR, h - padB);
        ctx.lineTo(padL, h - padB);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, padT, 0, h - padB);
        grad.addColorStop(0, 'rgba(34, 211, 238, 0.28)');
        grad.addColorStop(1, 'rgba(34, 211, 238, 0.03)');
        ctx.fillStyle = grad;
        ctx.fill();

        // Yellow peak hold trace
        ctx.beginPath();
        for (let i = 0; i < samples; i++) {
          const x = padL + (i / (samples - 1)) * uw;
          const y = yForDb(peaks[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = st.peakMode === 'HOLD' ? 'rgba(250, 204, 21, 0.72)' : 'rgba(250, 204, 21, 0.25)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Highlight selected band response curve fill
      const selBand = st.bands[st.selectedIdx];
      if (selBand && !st.eqBypass && !selBand.bypass) {
        ctx.beginPath();
        const zeroY = yForDb(0);
        ctx.moveTo(padL, zeroY);
        for (let i = 0; i <= 160; i++) {
          const u = i / 160;
          const f = normToFreq(u);
          ctx.lineTo(padL + u * uw, yForDb(evaluateBandGain(selBand, f)));
        }
        ctx.lineTo(w - padR, zeroY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 122, 26, 0.16)';
        ctx.fill();
      }

      // Composite EQ + HPF + LPF curve
      ctx.beginPath();
      for (let i = 0; i <= 240; i++) {
        const u = i / 240;
        const f = normToFreq(u);
        let total = 0;
        if (!st.eqBypass) {
          total += evaluateHpfDb(f, st.hpfOn, st.hpfSlope);
          total += evaluateLpfDb(f, st.lpfOn);
          for (const b of st.bands) total += evaluateBandGain(b, f);
        }
        const x = padL + u * uw;
        const y = yForDb(total);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = st.eqBypass ? '#64748b' : '#ff7a1a';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Selected band vertical cursor
      if (selBand) {
        const sx = Math.round(xForF(selBand.freq)) + 0.5;
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(232,238,244,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx, padT);
        ctx.lineTo(sx, h - padB);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, []);

  const pushUndo = useCallback((snapshot: EqBand32[]) => {
    setUndoStack((prev) => [...prev.slice(-19), snapshot.map((b) => ({ ...b }))]);
    setRedoStack([]);
  }, []);

  const updateBand = (idx: number, patch: Partial<EqBand32>) => {
    setBands((prev) => {
      const next = prev.map((b, i) => (i === idx ? { ...b, ...patch } : b));
      const updated = next[idx];
      if (updated && (typeof patch.gain === 'number' || typeof patch.freq === 'number')) {
        onSyncEq12FromEq32?.(updated.freq, updated.gain);
      }
      return next;
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r.slice(-19), bands.map((b) => ({ ...b }))]);
    setUndoStack((u) => u.slice(0, -1));
    setBands(prev);
    onNotify('EQ 32 Band: Undo');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u.slice(-19), bands.map((b) => ({ ...b }))]);
    setRedoStack((r) => r.slice(0, -1));
    setBands(next);
    onNotify('EQ 32 Band: Redo');
  };

  const handleFlat = () => {
    pushUndo(bands);
    setBands((prev) => prev.map((b) => ({ ...b, gain: 0 })));
    EQ12_FREQS.forEach((f) => onSyncEq12FromEq32?.(f, 0));
    onNotify('Parametric EQ 32 Band: PRESET FLAT (0.0 dB)');
  };

  const handleCopy = () => {
    setClipboardBands(bands.map((b) => ({ ...b })));
    onNotify('Đã COPY cấu hình 32 band');
  };

  const handlePaste = () => {
    if (!clipboardBands) return;
    pushUndo(bands);
    setBands(clipboardBands.map((b) => ({ ...b })));
    onNotify('Đã PASTE cấu hình 32 band');
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const idx = dragIdxRef.current;
    if (idx === null || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const padL = 34;
    const padR = 12;
    const padT = 14;
    const padB = 26;
    const nx = (e.clientX - rect.left - padL) / (rect.width - padL - padR);
    const ny = (e.clientY - rect.top - padT) / (rect.height - padT - padB);
    const nextFreq = normToFreq(nx);
    const nextGain = clamp(Math.round(((0.5 - ny) * MAX_GAIN * 2) * 10) / 10, -MAX_GAIN, MAX_GAIN);

    setBands((prev) => {
      const oldGain = prev[idx].gain;
      const delta = nextGain - oldGain;
      return prev.map((b, i) => {
        if (i === idx) return { ...b, freq: nextFreq, gain: nextGain };
        if (smoothDrag && Math.abs(i - idx) <= 2) {
          const weight = Math.abs(i - idx) === 1 ? 0.5 : 0.2;
          return { ...b, gain: clamp(Math.round((b.gain + delta * weight) * 10) / 10, -MAX_GAIN, MAX_GAIN) };
        }
        return b;
      });
    });
  };

  const finishDrag = () => {
    if (dragIdxRef.current !== null && dragSnapshotRef.current) {
      pushUndo(dragSnapshotRef.current);
    }
    dragIdxRef.current = null;
    dragSnapshotRef.current = null;
  };

  const sel = bands[selectedIdx] ?? bands[6];
  const selNormX = freqToNorm(sel.freq);
  const wrapperClass = expanded
    ? 'fixed inset-2 z-[70] flex flex-col rounded-lg border border-[#22d3ee]/55 bg-[#0a0d10] text-[#e8eef4] shadow-[0_30px_100px_rgba(0,0,0,0.95)] overflow-hidden'
    : 'flex flex-col rounded-md border border-[#2a333e] bg-[#0a0d10] text-[#e8eef4] overflow-hidden';

  return (
    <div className={wrapperClass}>
      {statusMsg && (
        <div role="status" className="border-b border-[#2a333e] bg-[#10161c] px-3 py-1 text-[10px] font-mono text-[#b9c7d4]">
          {statusMsg}
        </div>
      )}

      {/* Main 3-Column Studio Layout */}
      <div className="flex flex-1 flex-col lg:grid lg:grid-cols-[84px_1fr_200px] min-h-0">
        {/* LEFT RAIL */}
        <aside className="flex flex-row lg:flex-col items-center justify-between gap-2 border-b lg:border-b-0 lg:border-r border-[#2a333e] bg-[#141a20] px-2 py-2.5">
          <div className="text-center shrink-0">
            <div className="text-base font-black leading-none tracking-wide">
              CH<span className="text-[#ff7a1a]">{String(channelNumber).padStart(2, '0')}</span>
            </div>
            <div className="font-mono text-[8.5px] tracking-widest text-[#8b98a5] mt-0.5 truncate max-w-[68px]">
              {audioMode === 'mic' ? 'LIVE MIC' : channelName || 'KÊNH VÀO'}
            </div>
            <div
              className="mx-auto mt-1.5 h-2 w-2 rounded-full"
              style={{
                background: running ? '#34d399' : '#3a4552',
                boxShadow: running ? '0 0 8px #34d399' : 'none',
              }}
            />
          </div>

          <div className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible lg:w-full">
            {(
              [
                { label: 'IN', on: inOn, onClick: () => setInOn((v) => !v), color: '#34d399' },
                { label: 'OUT', on: outOn, onClick: () => setOutOn((v) => !v), color: '#34d399' },
                { label: 'STEREO', on: channelMode === 'STEREO', onClick: () => setChannelMode('STEREO'), color: '#22d3ee' },
                { label: 'MONO', on: channelMode === 'MONO', onClick: () => setChannelMode('MONO'), color: '#22d3ee' },
                { label: 'BYPASS', on: eqBypass, onClick: () => setEqBypass((v) => !v), color: '#ef4444' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={btn.onClick}
                className="min-w-[46px] lg:w-full rounded px-1.5 py-1 text-[9px] font-black tracking-wider border cursor-pointer transition-colors"
                style={{
                  background: btn.on ? `${btn.color}28` : '#1a2129',
                  borderColor: btn.on ? btn.color : '#2a333e',
                  color: btn.on ? '#e8eef4' : '#8b98a5',
                }}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* Live Dual Meters + Master */}
          <div className="hidden lg:flex flex-col items-center gap-2 w-full mt-auto pt-1">
            <div className="flex gap-1.5 h-24 items-end px-2 py-1 rounded bg-[#0a0d10] border border-[#2a333e]">
              <div className="w-2.5 h-full rounded-sm bg-[#161e26] overflow-hidden flex items-end">
                <div ref={meterLRef} className="w-full transition-all duration-75" style={{ height: '30%', background: 'linear-gradient(to top, #34d399, #facc15 78%, #ef4444)' }} />
              </div>
              <div className="w-2.5 h-full rounded-sm bg-[#161e26] overflow-hidden flex items-end">
                <div ref={meterRRef} className="w-full transition-all duration-75" style={{ height: '28%', background: 'linear-gradient(to top, #34d399, #facc15 78%, #ef4444)' }} />
              </div>
            </div>
            <label className="w-full text-center space-y-0.5">
              <div className="text-[8.5px] font-bold tracking-wider text-[#8b98a5]">MASTER</div>
              <input
                type="range"
                min={0}
                max={100}
                value={masterPct}
                onChange={(e) => setMasterPct(Number(e.target.value))}
                className="w-full h-1.5 accent-[#ff7a1a] cursor-pointer"
              />
              <div className="font-mono text-[9.5px] font-bold text-[#e8eef4]">{masterPct}%</div>
            </label>
          </div>
        </aside>

        {/* CENTER EQ 32-BAND CANVAS */}
        <section className="flex flex-col min-w-0 bg-[#090d11]">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-[#2a333e] bg-[#141a20]">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#e8eef4] leading-none">
                Parametric EQ 32 band
              </h2>
              {eqBypass && (
                <span className="rounded bg-[#ef4444]/20 border border-[#ef4444]/70 px-1.5 py-0.5 text-[9px] font-black text-[#fca5a5]">
                  BYPASS ĐANG BẬT
                </span>
              )}
              <span className="hidden md:inline text-[9.5px] text-[#8b98a5]">
                Nhấp đúp node = 0 dB
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSmoothDrag((v) => !v)}
                aria-pressed={smoothDrag}
                title="Kéo một band, các band kề bên đi theo mượt mà"
                className="rounded px-2.5 py-1 text-[9.5px] font-black border cursor-pointer"
                style={{
                  background: smoothDrag ? '#22d3ee' : '#1a2129',
                  borderColor: smoothDrag ? '#22d3ee' : '#2a333e',
                  color: smoothDrag ? '#08222a' : '#8b98a5',
                }}
              >
                SMOOTH
              </button>
              <button
                type="button"
                onClick={handleFlat}
                className="rounded px-2.5 py-1 text-[9.5px] font-black border border-[#2a333e] bg-[#232c36] text-[#e8eef4] hover:border-[#ff7a1a] cursor-pointer"
              >
                FLAT
              </button>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                title={expanded ? 'Thu gọn' : 'Phóng to'}
                className="rounded p-1 border border-[#2a333e] bg-[#1a2129] text-[#8b98a5] hover:text-white cursor-pointer"
              >
                {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <div
            ref={stageRef}
            onPointerMove={handleStagePointerMove}
            onPointerUp={finishDrag}
            onPointerLeave={finishDrag}
            className="relative flex-1 min-h-[300px] sm:min-h-[340px] select-none"
          >
            <canvas ref={canvasRef} className="eq block w-full h-full" />

            {/* Selected Band Floating Callout */}
            <div
              className="pointer-events-none absolute z-20 rounded border border-[#ff7a1a]/60 bg-[#10161c]/92 px-2 py-1 shadow-lg min-w-[76px]"
              style={{
                left: `min(calc(100% - 92px), max(40px, calc(34px + (100% - 46px) * ${selNormX} + 12px)))`,
                top: '14px',
              }}
            >
              <div className="font-mono text-[11px] font-black text-[#ff7a1a] leading-tight">
                {String(sel.id).padStart(2, '0')} / 32
              </div>
              <div className="font-mono text-[9.5px] text-[#e8eef4] leading-tight">{formatEqFreq(sel.freq)}</div>
              <div className="font-mono text-[9.5px] text-[#22d3ee] leading-tight">
                {sel.gain >= 0 ? `+${sel.gain.toFixed(1)}` : sel.gain.toFixed(1)} dB · Q {sel.q.toFixed(2)}
              </div>
            </div>

            {/* 32 Draggable Nodes */}
            {bands.map((b, idx) => {
              const xN = freqToNorm(b.freq);
              const yN = (MAX_GAIN - (eqBypass ? 0 : b.gain)) / (MAX_GAIN * 2);
              const isSel = idx === selectedIdx;
              return (
                <button
                  key={b.id}
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setSelectedIdx(idx);
                    dragIdxRef.current = idx;
                    dragSnapshotRef.current = bands.map((item) => ({ ...item }));
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    pushUndo(bands);
                    updateBand(idx, { gain: 0 });
                  }}
                  onWheel={(e) => {
                    e.preventDefault();
                    setSelectedIdx(idx);
                    updateBand(idx, { q: clamp(Math.round((b.q + (e.deltaY < 0 ? 0.15 : -0.15)) * 100) / 100, 0.4, 20) });
                  }}
                  title={`Band ${b.id}: ${formatEqFreq(b.freq)} · ${b.gain.toFixed(1)} dB · Q ${b.q.toFixed(2)}`}
                  style={{
                    left: `calc(34px + (100% - 46px) * ${xN})`,
                    top: `calc(14px + (100% - 40px) * ${yN})`,
                    backgroundColor: bandColor(b.id),
                    opacity: eqBypass || b.bypass ? 0.4 : 1,
                    transform: `translate(-50%, -50%) scale(${isSel ? 1.25 : 1})`,
                    zIndex: isSel ? 30 : 10 + (b.id % 5),
                  }}
                  className={`absolute w-[17px] h-[17px] rounded-full flex items-center justify-center font-mono text-[7.5px] font-bold text-[#05070a] cursor-grab active:cursor-grabbing transition-transform duration-75 ${
                    isSel ? 'ring-2 ring-white shadow-[0_0_12px_rgba(255,255,255,0.9)]' : 'ring-1 ring-black/55 hover:scale-110'
                  }`}
                >
                  {b.id}
                </button>
              );
            })}
          </div>
        </section>

        {/* RIGHT INSPECTOR PANEL */}
        <aside className="flex flex-col gap-2.5 border-t lg:border-t-0 lg:border-l border-[#2a333e] bg-[#141a20] p-2.5 overflow-y-auto">
          <div className="text-center rounded bg-[#1a2129] border border-[#2a333e] p-2">
            <div className="text-[8.5px] font-bold tracking-wider text-[#8b98a5]">DẢI ĐÃ CHỌN · SELECTED BAND</div>
            <div className="mt-1 font-mono text-lg font-black leading-none text-[#ff7a1a]">
              {String(sel.id).padStart(2, '0')} <span className="text-xs text-[#8b98a5]">/ 32</span>
            </div>
            <div className="mt-1.5 flex items-center justify-center gap-1.5">
              <button
                type="button"
                aria-label="Band trước"
                onClick={() => setSelectedIdx((i) => clamp(i - 1, 0, 31))}
                className="rounded bg-[#232c36] border border-[#2a333e] px-2.5 py-0.5 text-[10px] font-bold hover:border-[#22d3ee] cursor-pointer"
              >
                ◀
              </button>
              <button
                type="button"
                aria-label="Band sau"
                onClick={() => setSelectedIdx((i) => clamp(i + 1, 0, 31))}
                className="rounded bg-[#232c36] border border-[#2a333e] px-2.5 py-0.5 text-[10px] font-bold hover:border-[#22d3ee] cursor-pointer"
              >
                ▶
              </button>
            </div>
          </div>

          {/* 3 Vertical Faders: FREQ / GAIN / Q */}
          <div className="flex gap-1.5 px-1">
            <VerticalFaderControl
              label="FREQ"
              height={120}
              value01={freqToNorm(sel.freq)}
              display={formatEqFreq(sel.freq)}
              color="#22d3ee"
              onChange={(p) => updateBand(selectedIdx, { freq: normToFreq(p) })}
              onCommit={() => pushUndo(bands)}
            />
            <VerticalFaderControl
              label="GAIN"
              height={120}
              value01={(sel.gain + MAX_GAIN) / (MAX_GAIN * 2)}
              display={`${sel.gain >= 0 ? '+' : ''}${sel.gain.toFixed(1)}`}
              color="#ff7a1a"
              onChange={(p) => updateBand(selectedIdx, { gain: Math.round((p * 2 * MAX_GAIN - MAX_GAIN) * 10) / 10 })}
              onCommit={() => pushUndo(bands)}
            />
            <VerticalFaderControl
              label="Q"
              height={120}
              value01={Math.log(clamp(sel.q, 0.4, 20) / 0.4) / Math.log(20 / 0.4)}
              display={sel.q.toFixed(2)}
              color="#c084fc"
              onChange={(p) => updateBand(selectedIdx, { q: Math.round(0.4 * Math.pow(20 / 0.4, p) * 100) / 100 })}
              onCommit={() => pushUndo(bands)}
            />
          </div>

          {/* HPF 80Hz + Slope + LPF 16kHz */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setHpfOn((v) => !v)}
              className="w-full rounded py-1 text-[9.5px] font-black border cursor-pointer"
              style={{
                background: hpfOn ? '#ff7a1a' : '#1a2129',
                borderColor: hpfOn ? '#ff7a1a' : '#2a333e',
                color: hpfOn ? '#1a0e02' : '#8b98a5',
              }}
            >
              HPF 80Hz {hpfOn ? 'ON' : 'OFF'}
            </button>
            <div className="flex overflow-hidden rounded border border-[#2a333e]">
              {([12, 24, 48] as HpfSlope[]).map((sl) => (
                <button
                  key={sl}
                  type="button"
                  onClick={() => {
                    setHpfSlope(sl);
                    setHpfOn(true);
                  }}
                  className="flex-1 py-1 text-[9.5px] font-black cursor-pointer"
                  style={{
                    background: hpfSlope === sl && hpfOn ? '#ff7a1a' : '#1a2129',
                    color: hpfSlope === sl && hpfOn ? '#1a0e02' : '#8b98a5',
                  }}
                >
                  {sl}dB
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setLpfOn((v) => !v)}
              className="w-full rounded py-1 text-[9.5px] font-black border cursor-pointer"
              style={{
                background: lpfOn ? '#c084fc' : '#1a2129',
                borderColor: lpfOn ? '#c084fc' : '#2a333e',
                color: lpfOn ? '#160524' : '#8b98a5',
              }}
            >
              LPF 16kHz {lpfOn ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Dynamic EQ */}
          <div className="rounded bg-[#1a2129] border border-[#2a333e] p-2 space-y-1.5">
            <button
              type="button"
              onClick={() => setDynOn((v) => !v)}
              className="w-full rounded py-1 text-[9.5px] font-black border cursor-pointer"
              style={{
                background: dynOn ? '#34d399' : '#141a20',
                borderColor: dynOn ? '#34d399' : '#2a333e',
                color: dynOn ? '#042217' : '#8b98a5',
              }}
            >
              DYNAMIC EQ {dynOn ? 'ON' : 'OFF'}
            </button>
            <div className="flex justify-between font-mono text-[9.5px] text-[#8b98a5]">
              <span>GR (nén)</span>
              <span ref={grTextRef} className="font-bold text-[#34d399]">0.0 dB</span>
            </div>
            <MiniParamSlider label="THR" value={dynThr} min={-48} max={0} step={1} display={`${dynThr} dB`} onChange={setDynThr} />
            <MiniParamSlider label="RANGE" value={dynRange} min={0} max={24} step={1} display={`${dynRange} dB`} onChange={setDynRange} />
            <MiniParamSlider label="ATT" value={dynAtt} min={1} max={200} step={1} display={`${dynAtt} ms`} onChange={setDynAtt} />
            <MiniParamSlider label="REL" value={dynRel} min={20} max={1000} step={10} display={`${dynRel} ms`} onChange={setDynRel} />
          </div>

          {/* Sidechain INT 76Hz */}
          <div className="rounded bg-[#1a2129] border border-[#2a333e] p-2">
            <div className="flex items-baseline justify-between text-[9px] font-bold text-[#8b98a5]">
              <span>SIDECHAIN <span className="text-[#ffb37a]">INT 76Hz</span></span>
              <span ref={scDbTextRef} className="font-mono text-[#e8eef4]">— dB</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-sm bg-[#0d1116] border border-[#2a333e]">
              <div
                ref={scBarRef}
                className="h-full transition-all duration-75"
                style={{ width: '0%', background: 'linear-gradient(90deg, #b45309, #ff7a1a, #facc15)' }}
              />
            </div>
          </div>

          {/* Auto Gain */}
          <button
            type="button"
            onClick={() => setAutoGain((v) => !v)}
            className="w-full rounded py-1 text-[9.5px] font-black border cursor-pointer"
            style={{
              background: autoGain ? '#34d399' : '#1a2129',
              borderColor: autoGain ? '#34d399' : '#2a333e',
              color: autoGain ? '#042217' : '#8b98a5',
            }}
          >
            AUTO GAIN {autoGain ? 'ON +2.4dB' : 'OFF'}
          </button>
        </aside>
      </div>

      {/* BOTTOM AUDIO SOURCE & ACTION BAR */}
      <footer className="flex flex-wrap items-center gap-1.5 border-t border-[#2a333e] bg-[#141a20] px-2.5 py-2">
        <div className="flex items-center gap-1">
          <span className="text-[9px] font-bold tracking-wider text-[#8b98a5] mr-0.5">NGUỒN</span>
          <span
            className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold border"
            style={{
              background: running ? '#22d3ee' : '#232c36',
              borderColor: running ? '#22d3ee' : '#2a333e',
              color: running ? '#08222a' : '#8b98a5',
            }}
          >
            <Mic className="w-3 h-3" /> MICRO / LINE
          </span>
        </div>

        <label className="flex items-center gap-1.5 text-[9.5px] font-bold text-[#8b98a5]">
          GAIN VÀO
          <input
            type="range"
            min={0}
            max={150}
            value={Math.round(inputGain * 100)}
            onChange={(e) => setInputGain(Number(e.target.value) / 100)}
            className="w-16 accent-[#ff7a1a] cursor-pointer"
          />
          <span className="font-mono text-[10px] text-[#e8eef4]">{inputGain.toFixed(2)}×</span>
        </label>

        <div className="font-mono text-[10px] text-[#8b98a5]">
          MỨC VÀO <span ref={inDbTextRef} className="font-bold text-[#34d399]">— dB</span>
        </div>

        <button
          type="button"
          onClick={() => (running ? stopAudio() : void startAudio())}
          className="flex items-center gap-1.5 rounded px-3 py-1.5 text-[11px] font-black tracking-wide cursor-pointer"
          style={{
            background: running ? '#ef4444' : '#ff7a1a',
            color: running ? '#fff' : '#1a0e02',
          }}
        >
          {running ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          {running ? 'DỪNG' : 'BẮT ĐẦU'}
        </button>

        <button
          type="button"
          onClick={() => setShowRta((v) => !v)}
          className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold border border-[#2a333e] cursor-pointer"
          style={{ background: showRta ? '#22d3ee' : '#232c36', color: showRta ? '#08222a' : '#8b98a5' }}
        >
          <Activity className="w-3 h-3" /> RTA {showRta ? 'ON' : 'OFF'}
        </button>

        <button
          type="button"
          onClick={() => setPeakMode((m) => (m === 'HOLD' ? 'FAST' : 'HOLD'))}
          className="rounded px-2 py-1 text-[10px] font-bold border border-[#2a333e] cursor-pointer"
          style={{ background: peakMode === 'HOLD' ? '#facc15' : '#232c36', color: peakMode === 'HOLD' ? '#1a1602' : '#8b98a5' }}
        >
          PEAK HOLD {peakMode === 'HOLD' ? 'ON' : 'OFF'}
        </button>

        <button
          type="button"
          onClick={handleFlat}
          className="rounded px-2 py-1 text-[10px] font-bold border border-[#2a333e] bg-[#232c36] text-[#e8eef4] hover:border-[#ff7a1a] cursor-pointer"
        >
          PRESET FLAT
        </button>

        <div className="flex items-center gap-1 ml-auto">
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold border border-[#2a333e] bg-[#232c36] disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-3 h-3" /> UNDO
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold border border-[#2a333e] bg-[#232c36] disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-3 h-3" /> REDO
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold border border-[#2a333e] cursor-pointer"
            style={{ background: clipboardBands ? '#2c3a2e' : '#232c36' }}
          >
            <Copy className="w-3 h-3" /> COPY
          </button>
          <button
            type="button"
            disabled={!clipboardBands}
            onClick={handlePaste}
            className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold border border-[#2a333e] bg-[#232c36] disabled:opacity-35 cursor-pointer"
          >
            <ClipboardPaste className="w-3 h-3" /> PASTE
          </button>
        </div>

        <div className="hidden xl:flex items-center gap-1 font-mono text-[9px] text-[#8b98a5] w-full pt-0.5 border-t border-[#2a333e]/60">
          <Radio className="w-3 h-3 text-[#ff7a1a]" />
          CHUỖI: NGUỒN → GAIN → HPF {hpfOn ? `80Hz (${hpfSlope}dB)` : 'OFF'} → EQ×32 → LPF {lpfOn ? '16kHz' : 'OFF'} → DYN EQ {dynOn ? 'ON' : 'OFF'} → MASTER
        </div>
      </footer>
    </div>
  );
}
