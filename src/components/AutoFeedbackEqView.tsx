import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Eraser,
  Hand,
  Link2,
  ListFilter,
  Lock,
  Menu,
  Mic,
  MicOff,
  Moon,
  Redo2,
  RotateCcw,
  Save,
  Sun,
  Trash2,
  Undo2,
  Unlock,
  Unlink,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { DetectionSpeed, DetectorConfig, NotchFilter } from '../types/console';
import { formatFreq } from '../data/presets';
import { RotaryKnob } from './RotaryKnob';
import { audioEngine } from '../utils/audioEngine';

export interface AutoFeedbackEqViewProps {
  notches: NotchFilter[];
  selectedNotchId: number;
  onSelectNotch: (id: number) => void;
  onUpdateNotch: (id: number, patch: Partial<NotchFilter>) => void;
  onSpotAdd: (freq: number) => void;
  onClearNotches: () => void;
  onLockAll: () => void;
  onFlattenAll: () => void;
  onResetAll: () => void;
  onRunDetection: () => void;
  onLearnFeedback: () => void;
  onHoldSuppressChange: (holding: boolean) => void;
  onEndSession: () => void;
  onImportNotches: (nextNotches: NotchFilter[], nextConfig?: Partial<DetectorConfig>) => void;
  config: DetectorConfig;
  onUpdateConfig: (patch: Partial<DetectorConfig>) => void;
  isHunting: boolean;
  isHoldingSuppress: boolean;
  isLearning: boolean;
  masterEnergy: number;
  audioMode: 'off' | 'mic';
  onToggleMic: () => void;
  onNotify: (msg: string) => void;
  selectedCh?: number;
  onChangeSelectedCh?: (ch: number) => void;
  externalEq12Gains?: number[];
  onChangeEq12Band?: (ch: number, bandIdx: number, gain: number) => void;
  onSetEq12All?: (ch: number, gains: number[]) => void;
  onOpenEqMenu?: () => void;
}

interface PresetSlot {
  name: string;
  notches: NotchFilter[];
  config: Partial<DetectorConfig>;
  eqGains: number[];
}

interface EqBand12 {
  id: number;
  freq: number;
  gain: number;
  q: number;
}

interface ChState {
  ch: number;
  muted: boolean;
  gain: number;
  linked: boolean;
  eqGains: number[];
}

type ZoomRange = 'FULL' | 'LOW' | 'MID' | 'HIGH';
type FontScale = 'S' | 'M' | 'L';

const PRESETS_STORAGE_KEY = 'htnprox_eq_presets_v3';
const EQ_CH_STORAGE_KEY = 'htnprox_afeq_channels_v1';
const EQ_FREQS = [31.5, 63, 125, 250, 500, 1000, 2000, 3150, 5000, 8000, 12000, 16000];

const ZOOM_BOUNDS: Record<ZoomRange, [number, number]> = {
  FULL: [20, 20000],
  LOW: [20, 500],
  MID: [200, 4000],
  HIGH: [2000, 20000],
};

const MIN_DB = -18;
const MAX_DB = 12;
const ALL_FREQ_TICKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const DB_TICKS = [12, 6, 0, -6, -12, -18];

function freqToNorm(f: number, minF = 20, maxF = 20000): number {
  const clamped = Math.max(minF, Math.min(maxF, f));
  return Math.log(clamped / minF) / Math.log(maxF / minF);
}

function normToFreq(n: number, minF = 20, maxF = 20000): number {
  const clamped = Math.max(0, Math.min(1, n));
  return minF * Math.pow(maxF / minF, clamped);
}

function dbToNorm(db: number): number {
  return (MAX_DB - Math.max(MIN_DB, Math.min(MAX_DB, db))) / (MAX_DB - MIN_DB);
}

function normToDb(n: number): number {
  return MAX_DB - Math.max(0, Math.min(1, n)) * (MAX_DB - MIN_DB);
}

function evalNotchDb(freq: number, notches: NotchFilter[], bypass: boolean): number {
  if (bypass) return 0;
  let total = 0;
  for (const n of notches) {
    if (!n.active || n.gain >= -0.05) continue;
    const oct = Math.log2(freq / n.freq);
    const bw = 1 / Math.max(1, n.q * 0.28);
    total += n.gain * Math.exp(-(oct * oct) / (2 * bw * bw));
  }
  return Math.max(-24, total);
}

function evalEq12Db(freq: number, bands: EqBand12[], enabled: boolean): number {
  if (!enabled) return 0;
  let total = 0;
  for (const b of bands) {
    if (Math.abs(b.gain) < 0.05) continue;
    const oct = Math.log2(freq / b.freq);
    const bw = 0.52 / Math.max(0.4, b.q * 0.35);
    total += b.gain * Math.exp(-(oct * oct) / (2 * bw * bw));
  }
  return Math.max(-18, Math.min(18, total));
}

function evalBeforeRoomDb(_freq: number): number {
  return 0;
}

function loadPresets(): (PresetSlot | null)[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [null, null, null, null, null];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 5) return parsed;
  } catch {
    // ignore
  }
  return [null, null, null, null, null];
}

function defaultChannels(): ChState[] {
  return Array.from({ length: 12 }, (_, i) => ({
    ch: i + 1,
    muted: false,
    gain: 0,
    linked: false,
    eqGains: EQ_FREQS.map(() => 0),
  }));
}

function loadChannels(): ChState[] {
  try {
    const raw = window.localStorage.getItem(EQ_CH_STORAGE_KEY);
    if (!raw) return defaultChannels();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 12) return parsed;
  } catch {
    // ignore
  }
  return defaultChannels();
}

export function AutoFeedbackEqView({
  notches,
  selectedNotchId,
  onSelectNotch,
  onUpdateNotch,
  onSpotAdd,
  onClearNotches,
  onLockAll,
  onFlattenAll,
  onResetAll,
  onRunDetection,
  onLearnFeedback,
  onImportNotches,
  config,
  onUpdateConfig,
  isHunting,
  isHoldingSuppress,
  isLearning,
  masterEnergy,
  audioMode,
  onToggleMic,
  onNotify,
  selectedCh,
  onChangeSelectedCh,
  externalEq12Gains,
  onChangeEq12Band,
  onSetEq12All,
  onOpenEqMenu,
}: AutoFeedbackEqViewProps) {
  const rtaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eqCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const graphWrapRef = useRef<HTMLDivElement | null>(null);
  const eqWrapRef = useRef<HTMLDivElement | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [lockDrag, setLockDrag] = useState(false);
  const [fontScale, setFontScale] = useState<FontScale>('M');
  const [lightTheme, setLightTheme] = useState(false);
  const [flashAlertOn, setFlashAlertOn] = useState(true);
  const [showBefore, setShowBefore] = useState(true);
  const [showPeaks, setShowPeaks] = useState(true);
  const [zoom, setZoom] = useState<ZoomRange>('FULL');
  const [eqEnabled, setEqEnabled] = useState(true);
  const [channels, setChannels] = useState<ChState[]>(loadChannels);
  const [localActiveCh, setLocalActiveCh] = useState<number>(1);
  const activeCh = selectedCh ? Math.max(1, Math.min(12, selectedCh)) : localActiveCh;
  const setActiveCh = (ch: number) => {
    const clamped = Math.max(1, Math.min(12, ch));
    setLocalActiveCh(clamped);
    onChangeSelectedCh?.(clamped);
  };
  const [copiedEq, setCopiedEq] = useState<number[] | null>(null);
  const [undoStack, setUndoStack] = useState<number[][]>([]);
  const [redoStack, setRedoStack] = useState<number[][]>([]);
  const [alertNotch, setAlertNotch] = useState<{ freq: number; gain: number } | null>(null);
  const [fixedConfirmOpen, setFixedConfirmOpen] = useState(false);

  const [jsonModal, setJsonModal] = useState<'export' | 'import' | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState('');
  const [presets, setPresets] = useState<(PresetSlot | null)[]>(loadPresets);
  const [activePresetIdx, setActivePresetIdx] = useState<number | null>(null);
  const [saveArmed, setSaveArmed] = useState(false);
  const [popupNotchId, setPopupNotchId] = useState<number | null>(null);
  const [scanSlot, setScanSlot] = useState(0);
  const [inputDbfs, setInputDbfs] = useState(-68);
  const [meterLevel, setMeterLevel] = useState(0);

  const prevActiveCountRef = useRef<number>(notches.filter((n) => n.active).length);

  // Refs for animation loops
  const notchesRef = useRef(notches);
  const configRef = useRef(config);
  const energyRef = useRef(masterEnergy);
  const isHuntingRef = useRef(isHunting);
  const isHoldingRef = useRef(isHoldingSuppress);
  const isLearningRef = useRef(isLearning);
  const zoomRef = useRef(zoom);
  const showBeforeRef = useRef(showBefore);
  const showPeaksRef = useRef(showPeaks);
  const lightThemeRef = useRef(lightTheme);
  const eqEnabledRef = useRef(eqEnabled);
  const peakHoldRef = useRef<Float32Array>(new Float32Array(96));
  const simBinsRef = useRef<Float32Array>(new Float32Array(96));
  const dragNotchRef = useRef<number | null>(null);
  const dragEqIdxRef = useRef<number | null>(null);

  const curChObj = channels[activeCh - 1] ?? channels[0];
  const effectiveEqGains =
    externalEq12Gains && externalEq12Gains.length === 12
      ? externalEq12Gains
      : curChObj?.eqGains ?? EQ_FREQS.map(() => 0);
  const eqBands = useMemo<EqBand12[]>(
    () =>
      EQ_FREQS.map((freq, idx) => ({
        id: idx,
        freq,
        gain: effectiveEqGains[idx] ?? 0,
        q: 2.2,
      })),
    [effectiveEqGains]
  );
  const eqBandsRef = useRef(eqBands);

  useEffect(() => {
    notchesRef.current = notches;
  }, [notches]);
  useEffect(() => {
    configRef.current = config;
  }, [config]);
  useEffect(() => {
    energyRef.current = masterEnergy;
  }, [masterEnergy]);
  useEffect(() => {
    isHuntingRef.current = isHunting;
  }, [isHunting]);
  useEffect(() => {
    isHoldingRef.current = isHoldingSuppress;
  }, [isHoldingSuppress]);
  useEffect(() => {
    isLearningRef.current = isLearning;
  }, [isLearning]);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    showBeforeRef.current = showBefore;
  }, [showBefore]);
  useEffect(() => {
    showPeaksRef.current = showPeaks;
  }, [showPeaks]);
  useEffect(() => {
    lightThemeRef.current = lightTheme;
  }, [lightTheme]);
  useEffect(() => {
    eqEnabledRef.current = eqEnabled;
  }, [eqEnabled]);
  useEffect(() => {
    eqBandsRef.current = eqBands;
  }, [eqBands]);

  useEffect(() => {
    try {
      window.localStorage.setItem(EQ_CH_STORAGE_KEY, JSON.stringify(channels));
    } catch {
      // ignore
    }
  }, [channels]);

  useEffect(() => {
    audioEngine.syncEq12(effectiveEqGains, eqEnabled);
  }, [effectiveEqGains, eqEnabled]);

  const activeNotches = useMemo(() => notches.filter((n) => n.active), [notches]);
  const allLocked = activeNotches.length > 0 && activeNotches.every((n) => n.locked);
  const totalDepth = activeNotches.reduce((sum, n) => sum + Math.min(0, n.gain), 0);
  const gainMargin = Math.max(
    0,
    Math.min(18, Math.abs(totalDepth / 4.8) + (config.dynamicAttenuation ? 2.1 : 0))
  );
  const fontMul = fontScale === 'S' ? 0.88 : fontScale === 'L' ? 1.12 : 1;

  // Trigger feedback alert flash when a new notch activates
  useEffect(() => {
    if (activeNotches.length > prevActiveCountRef.current && flashAlertOn) {
      const latest = activeNotches[activeNotches.length - 1];
      if (latest) {
        setAlertNotch({ freq: latest.freq, gain: latest.gain });
        const t = window.setTimeout(() => setAlertNotch(null), 2200);
        prevActiveCountRef.current = activeNotches.length;
        return () => window.clearTimeout(t);
      }
    }
    prevActiveCountRef.current = activeNotches.length;
  }, [activeNotches, flashAlertOn]);

  // Chasing LED + strictly real RMS meter telemetry (0 / -68 dB when offline)
  useEffect(() => {
    const iv = window.setInterval(() => {
      if (isHunting || isLearning) {
        setScanSlot((s) => (s + 1) % 12);
      }
      if (!config.engineEnabled || config.panicSuppression) {
        setMeterLevel(0);
        setInputDbfs(-68);
        return;
      }
      const real = audioEngine.getRmsPeakDb();
      if (real) {
        setMeterLevel(real.level01);
        setInputDbfs(real.peakDb);
        return;
      }
      setMeterLevel(0);
      setInputDbfs(-68);
    }, 90);
    return () => window.clearInterval(iv);
  }, [isHunting, isLearning, config.engineEnabled, config.panicSuppression]);

  // Main RTA Canvas Loop + Mini EQ + 12-Band EQ/RTA Canvas Loop
  useEffect(() => {
    let rafId = 0;
    let t = 0;

    const draw = () => {
      t += 0.045;
      const [zMin, zMax] = ZOOM_BOUNDS[zoomRef.current];
      const light = lightThemeRef.current;

      // 1) Main RTA
      const canvas = rtaCanvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(280, Math.floor(rect.width));
        const h = Math.max(100, Math.floor(rect.height));
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = light ? '#f2f7fa' : '#02090e';
          ctx.fillRect(0, 0, w, h);

          const padL = 32;
          const padR = 8;
          const padT = 26;
          const padB = 18;
          const pw = w - padL - padR;
          const ph = h - padT - padB;

          if (!light) {
            const bgGrad = ctx.createRadialGradient(w * 0.5, padT + ph * 0.35, 10, w * 0.5, padT + ph * 0.5, w * 0.65);
            bgGrad.addColorStop(0, 'rgba(25,215,242,0.09)');
            bgGrad.addColorStop(1, 'rgba(1,5,7,0)');
            ctx.fillStyle = bgGrad;
            ctx.fillRect(padL, padT, pw, ph);
          }

          ctx.lineWidth = 1;
          ctx.font = '10px monospace';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          for (const db of DB_TICKS) {
            const y = padT + dbToNorm(db) * ph;
            ctx.strokeStyle =
              db === 0
                ? light
                  ? 'rgba(15,118,140,0.45)'
                  : 'rgba(125,243,255,0.32)'
                : light
                  ? 'rgba(148,180,196,0.45)'
                  : 'rgba(14,58,77,0.52)';
            ctx.beginPath();
            ctx.moveTo(padL, y);
            ctx.lineTo(padL + pw, y);
            ctx.stroke();
            ctx.fillStyle = light ? '#3c5d6e' : 'rgba(148,185,200,0.72)';
            ctx.fillText(`${db > 0 ? '+' : ''}${db}`, padL - 6, y);
          }

          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          for (const f of ALL_FREQ_TICKS) {
            if (f < zMin || f > zMax) continue;
            const x = padL + freqToNorm(f, zMin, zMax) * pw;
            ctx.strokeStyle = light ? 'rgba(148,180,196,0.42)' : 'rgba(14,58,77,0.48)';
            ctx.beginPath();
            ctx.moveTo(x, padT);
            ctx.lineTo(x, padT + ph);
            ctx.stroke();
            ctx.fillStyle = light ? '#3c5d6e' : 'rgba(148,185,200,0.72)';
            ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, padT + ph + 5);
          }

          // Spectrum bins (strictly real FFT data only; 0 when no soundcard/mic live)
          const bins = simBinsRef.current;
          const peaks = peakHoldRef.current;
          const numBins = bins.length;
          const curNotches = notchesRef.current;
          const curCfg = configRef.current;
          const fft = curCfg.engineEnabled && !curCfg.panicSuppression ? audioEngine.getSpectrumDb() : null;
          const barW = pw / numBins;

          for (let i = 0; i < numBins; i++) {
            const norm = (i + 0.5) / numBins;
            const freq = normToFreq(norm, zMin, zMax);
            let target = 0;
            if (fft) {
              const binIdx = Math.min(
                fft.data.length - 1,
                Math.max(0, Math.round((freq / (fft.sampleRate / 2)) * fft.data.length)),
              );
              const valDb = Number.isFinite(fft.data[binIdx]) ? fft.data[binIdx] : -100;
              target = valDb <= -88 ? 0 : Math.max(0, Math.min(0.99, (valDb + 90) / 72));
            }
            bins[i] = target >= bins[i] ? target : bins[i] * 0.68 + target * 0.32;
            if (bins[i] < 0.005) bins[i] = 0;
            peaks[i] = fft ? Math.max(peaks[i] - 0.004, bins[i]) : Math.max(0, peaks[i] - 0.04);

            if (bins[i] > 0.005) {
              const barH = bins[i] * ph;
              const x = padL + i * barW;
              const y = padT + ph - barH;
              const barGrad = ctx.createLinearGradient(0, padT + ph, 0, padT);
              barGrad.addColorStop(0, light ? 'rgba(14,165,233,0.45)' : 'rgba(25,215,242,0.52)');
              barGrad.addColorStop(0.55, 'rgba(53,224,138,0.58)');
              barGrad.addColorStop(0.88, 'rgba(255,194,31,0.72)');
              barGrad.addColorStop(1, 'rgba(255,59,78,0.85)');
              ctx.fillStyle = barGrad;
              ctx.fillRect(x + 1, y, Math.max(1, barW - 2), barH);
            }
          }

          if (!fft) {
            ctx.fillStyle = light ? 'rgba(15,37,48,0.5)' : 'rgba(148,185,200,0.42)';
            ctx.font = '600 11px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('CHƯA CÓ TÍN HIỆU THẬT — Bấm MIC hoặc vào SETUP kết nối USB Soundcard', padL + pw / 2, padT + ph * 0.66);
          }

          if (showPeaksRef.current) {
            ctx.strokeStyle = light ? 'rgba(15,37,48,0.55)' : 'rgba(255,248,220,0.72)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            for (let i = 0; i < numBins; i++) {
              const x = padL + (i + 0.5) * barW;
              const y = padT + ph - peaks[i] * ph;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }

          if (isLearningRef.current || isHuntingRef.current) {
            const sweepX = padL + ((t * (isLearningRef.current ? 0.32 : 0.14)) % 1) * pw;
            const sweepGrad = ctx.createLinearGradient(sweepX - 38, 0, sweepX + 12, 0);
            sweepGrad.addColorStop(0, 'rgba(25,215,242,0)');
            sweepGrad.addColorStop(0.75, 'rgba(25,215,242,0.18)');
            sweepGrad.addColorStop(1, 'rgba(125,243,255,0.45)');
            ctx.fillStyle = sweepGrad;
            ctx.fillRect(Math.max(padL, sweepX - 38), padT, 50, ph);
          }

          const steps = 160;
          const beforePts: [number, number][] = [];
          const afterPts: [number, number][] = [];
          for (let i = 0; i <= steps; i++) {
            const n = i / steps;
            const f = normToFreq(n, zMin, zMax);
            const beforeDb = evalBeforeRoomDb(f);
            const cutDb = evalNotchDb(f, curNotches, curCfg.bypass);
            const eqDb = evalEq12Db(f, eqBandsRef.current, eqEnabledRef.current);
            const x = padL + n * pw;
            beforePts.push([x, padT + dbToNorm(beforeDb) * ph]);
            afterPts.push([x, padT + dbToNorm(beforeDb + cutDb + eqDb * 0.45) * ph]);
          }

          if (showBeforeRef.current) {
            ctx.beginPath();
            beforePts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
            for (let i = afterPts.length - 1; i >= 0; i--) ctx.lineTo(afterPts[i][0], afterPts[i][1]);
            ctx.closePath();
            ctx.fillStyle = 'rgba(255,59,78,0.20)';
            ctx.fill();

            ctx.save();
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = light ? 'rgba(15,37,48,0.55)' : 'rgba(255,255,255,0.72)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            beforePts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
            ctx.stroke();
            ctx.restore();
          }

          ctx.save();
          ctx.shadowColor = '#19d7f2';
          ctx.shadowBlur = light ? 4 : 10;
          ctx.strokeStyle = light ? '#0284c7' : '#7df3ff';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          afterPts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2) Mini EQ curve
      const mini = miniCanvasRef.current;
      if (mini) {
        const mr = mini.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const mw = Math.max(110, Math.floor(mr.width));
        const mh = Math.max(36, Math.floor(mr.height));
        if (mini.width !== mw * dpr || mini.height !== mh * dpr) {
          mini.width = mw * dpr;
          mini.height = mh * dpr;
        }
        const mctx = mini.getContext('2d');
        if (mctx) {
          mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          mctx.fillStyle = light ? '#eef5f9' : '#020b10';
          mctx.fillRect(0, 0, mw, mh);
          const pL = 22;
          const pR = 8;
          const pT = 8;
          const pB = 12;
          const gw = mw - pL - pR;
          const gh = mh - pT - pB;

          mctx.font = '8px monospace';
          mctx.textAlign = 'right';
          mctx.textBaseline = 'middle';
          [0, -6, -12, -18].forEach((db) => {
            const y = pT + (Math.abs(db) / 20) * gh;
            mctx.strokeStyle = light ? 'rgba(148,180,196,0.4)' : 'rgba(14,58,77,0.55)';
            mctx.beginPath();
            mctx.moveTo(pL, y);
            mctx.lineTo(pL + gw, y);
            mctx.stroke();
            mctx.fillStyle = light ? '#3c5d6e' : 'rgba(148,185,200,0.65)';
            mctx.fillText(`${db}`, pL - 4, y);
          });

          mctx.strokeStyle = light ? '#0284c7' : '#19d7f2';
          mctx.lineWidth = 1.6;
          mctx.beginPath();
          for (let i = 0; i <= 100; i++) {
            const n = i / 100;
            const db = evalNotchDb(normToFreq(n, 20, 20000), notchesRef.current, configRef.current.bypass);
            const x = pL + n * gw;
            const y = pT + (Math.min(20, Math.abs(db)) / 20) * gh;
            if (i === 0) mctx.moveTo(x, y);
            else mctx.lineTo(x, y);
          }
          mctx.stroke();

          notchesRef.current.forEach((n) => {
            if (!n.active) return;
            const x = pL + freqToNorm(n.freq, 20, 20000) * gw;
            const y = pT + (Math.min(20, Math.abs(n.gain)) / 20) * gh;
            mctx.fillStyle = n.locked ? '#ffc21f' : '#ff3b4e';
            mctx.beginPath();
            mctx.arc(x, y, 3, 0, Math.PI * 2);
            mctx.fill();
          });
        }
      }

      // 3) Bottom-Right 12-Band EQ / RTA Canvas
      const eqc = eqCanvasRef.current;
      if (eqc) {
        const er = eqc.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const ew = Math.max(180, Math.floor(er.width));
        const eh = Math.max(60, Math.floor(er.height));
        if (eqc.width !== ew * dpr || eqc.height !== eh * dpr) {
          eqc.width = ew * dpr;
          eqc.height = eh * dpr;
        }
        const ectx = eqc.getContext('2d');
        if (ectx) {
          ectx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ectx.fillStyle = light ? '#eef5f9' : '#020b10';
          ectx.fillRect(0, 0, ew, eh);
          const pL = 26;
          const pR = 8;
          const pT = 8;
          const pB = 12;
          const gw = ew - pL - pR;
          const gh = eh - pT - pB;

          ectx.font = '8.5px monospace';
          ectx.textAlign = 'right';
          ectx.textBaseline = 'middle';
          [12, 6, 0, -6, -12, -18].forEach((db) => {
            const y = pT + dbToNorm(db) * gh;
            ectx.strokeStyle =
              db === 0
                ? light
                  ? 'rgba(2,132,199,0.4)'
                  : 'rgba(125,243,255,0.34)'
                : light
                  ? 'rgba(148,180,196,0.35)'
                  : 'rgba(14,58,77,0.42)';
            ectx.beginPath();
            ectx.moveTo(pL, y);
            ectx.lineTo(pL + gw, y);
            ectx.stroke();
            ectx.fillStyle = light ? '#3c5d6e' : 'rgba(148,185,200,0.68)';
            ectx.fillText(`${db > 0 ? '+' : ''}${db}`, pL - 4, y);
          });

          ectx.textAlign = 'center';
          ectx.textBaseline = 'top';
          [50, 125, 250, 500, 1000, 2000, 5000, 10000].forEach((f) => {
            const x = pL + freqToNorm(f, 20, 20000) * gw;
            ectx.strokeStyle = light ? 'rgba(148,180,196,0.28)' : 'rgba(14,58,77,0.35)';
            ectx.beginPath();
            ectx.moveTo(x, pT);
            ectx.lineTo(x, pT + gh);
            ectx.stroke();
            ectx.fillStyle = light ? '#3c5d6e' : 'rgba(148,185,200,0.65)';
            ectx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, pT + gh + 4);
          });

          // EQ + Notch combined response curve
          ectx.beginPath();
          const steps = 120;
          for (let i = 0; i <= steps; i++) {
            const n = i / steps;
            const f = normToFreq(n, 20, 20000);
            const yDb =
              evalEq12Db(f, eqBandsRef.current, eqEnabledRef.current) +
              evalNotchDb(f, notchesRef.current, configRef.current.bypass);
            const x = pL + n * gw;
            const y = pT + dbToNorm(yDb) * gh;
            if (i === 0) ectx.moveTo(x, y);
            else ectx.lineTo(x, y);
          }
          ectx.strokeStyle = eqEnabledRef.current ? (light ? '#0284c7' : '#22d3ee') : '#64748b';
          ectx.lineWidth = 2;
          ectx.shadowColor = eqEnabledRef.current ? '#22d3ee' : 'transparent';
          ectx.shadowBlur = light ? 0 : 8;
          ectx.stroke();
          ectx.shadowBlur = 0;

          // Fill under EQ curve to 0 dB
          ectx.lineTo(pL + gw, pT + dbToNorm(0) * gh);
          ectx.lineTo(pL, pT + dbToNorm(0) * gh);
          ectx.closePath();
          ectx.fillStyle = eqEnabledRef.current ? 'rgba(34,211,238,0.12)' : 'rgba(100,116,139,0.08)';
          ectx.fill();
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const blockIfLocked = () => {
    if (liveMode || lockDrag) {
      onNotify(liveMode ? 'Đang ở chế độ LIVE — chuyển về SETUP để chỉnh' : 'Đã khóa kéo thả (Lock Drag)');
      return true;
    }
    return false;
  };

  const updateChEq = (bandIdx: number, gain: number, pushHistory = false) => {
    const clamped = Number(Math.max(-15, Math.min(12, gain)).toFixed(1));
    if (pushHistory) {
      setUndoStack((u) => [...u.slice(-19), [...effectiveEqGains]]);
      setRedoStack([]);
    }
    setChannels((prev) =>
      prev.map((c) => {
        if (c.ch !== activeCh) return c;
        const g = [...c.eqGains];
        g[bandIdx] = clamped;
        return { ...c, eqGains: g };
      })
    );
    onChangeEq12Band?.(activeCh, bandIdx, clamped);
  };

  const handleUndoEq = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, [...effectiveEqGains]]);
    setUndoStack((u) => u.slice(0, -1));
    setChannels((prev) =>
      prev.map((c) => (c.ch === activeCh ? { ...c, eqGains: [...last] } : c))
    );
    onSetEq12All?.(activeCh, [...last]);
  };

  const handleRedoEq = () => {
    if (redoStack.length === 0) return;
    const nextG = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, [...effectiveEqGains]]);
    setRedoStack((r) => r.slice(0, -1));
    setChannels((prev) =>
      prev.map((c) => (c.ch === activeCh ? { ...c, eqGains: [...nextG] } : c))
    );
    onSetEq12All?.(activeCh, [...nextG]);
  };

  const handleFlatEq = () => {
    if (blockIfLocked()) return;
    setUndoStack((u) => [...u.slice(-19), [...effectiveEqGains]]);
    setRedoStack([]);
    const flat = EQ_FREQS.map(() => 0);
    setChannels((prev) =>
      prev.map((c) => (c.ch === activeCh ? { ...c, eqGains: flat } : c))
    );
    onSetEq12All?.(activeCh, flat);
    onNotify(`CH${activeCh}: Đã Flat 12-band EQ về 0 dB`);
  };

  const handleSaveFixedAll = () => {
    activeNotches.forEach((n) => {
      if (!n.locked) onUpdateNotch(n.id, { locked: true });
    });
    setFixedConfirmOpen(false);
    onNotify(`Đã lưu cố định ${activeNotches.length} notch cho CH${activeCh}`);
  };

  const handleClearFixed = () => {
    activeNotches.forEach((n) => {
      if (n.locked) onUpdateNotch(n.id, { locked: false, active: false, gain: 0 });
    });
    onNotify(`Đã xóa tất cả điểm FIXED trên CH${activeCh}`);
  };

  // Pointer drag for notch dots on main RTA
  const handleDotPointerDown = (e: React.PointerEvent, id: number) => {
    e.stopPropagation();
    if (blockIfLocked()) return;
    dragNotchRef.current = id;
    onSelectNotch(id);
    setPopupNotchId(id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleWrapPointerMove = (e: React.PointerEvent) => {
    const dragId = dragNotchRef.current;
    if (dragId === null || !graphWrapRef.current) return;
    const rect = graphWrapRef.current.getBoundingClientRect();
    const [zMin, zMax] = ZOOM_BOUNDS[zoom];
    const nx = (e.clientX - rect.left - 32) / (rect.width - 40);
    const ny = (e.clientY - rect.top - 26) / (rect.height - 44);
    const freq = Math.round(normToFreq(nx, zMin, zMax));
    const gain = Number(Math.max(-18, Math.min(0, normToDb(ny))).toFixed(1));
    onUpdateNotch(dragId, { freq, gain, active: true });
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent) => {
    if (blockIfLocked() || !graphWrapRef.current) return;
    const rect = graphWrapRef.current.getBoundingClientRect();
    const [zMin, zMax] = ZOOM_BOUNDS[zoom];
    const nx = (e.clientX - rect.left - 32) / (rect.width - 40);
    if (nx < 0 || nx > 1) return;
    onSpotAdd(Math.round(normToFreq(nx, zMin, zMax)));
  };

  // Dragging 12-band EQ cyan nodes
  const handleEqNodeDown = (e: React.PointerEvent, idx: number) => {
    e.stopPropagation();
    if (blockIfLocked()) return;
    setUndoStack((u) => [...u.slice(-19), [...curChObj.eqGains]]);
    setRedoStack([]);
    dragEqIdxRef.current = idx;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleEqWrapMove = (e: React.PointerEvent) => {
    const idx = dragEqIdxRef.current;
    if (idx === null || !eqWrapRef.current) return;
    const rect = eqWrapRef.current.getBoundingClientRect();
    const ny = (e.clientY - rect.top - 8) / (rect.height - 20);
    const gain = Math.max(-15, Math.min(12, normToDb(ny)));
    updateChEq(idx, gain);
  };

  // Presets P1-P5
  const savePreset = (idx: number) => {
    const next = [...presets];
    next[idx] = {
      name: `P${idx + 1}`,
      notches: notches.map((n) => ({ ...n })),
      config: {
        threshold: config.threshold,
        depth: config.depth,
        bandwidthQ: config.bandwidthQ,
        filterLife: config.filterLife,
        sensitivity: config.sensitivity,
        maxNotches: config.maxNotches,
        recoveryTime: config.recoveryTime,
        detectionSpeed: config.detectionSpeed,
      },
      eqGains: [...curChObj.eqGains],
    };
    setPresets(next);
    setActivePresetIdx(idx);
    setSaveArmed(false);
    try {
      window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    onNotify(`Đã lưu WAVE P${idx + 1} (${activeNotches.length} notch)`);
  };

  const handlePresetClick = (idx: number) => {
    if (saveArmed || !presets[idx]) {
      savePreset(idx);
      return;
    }
    const slot = presets[idx]!;
    onImportNotches(slot.notches, slot.config);
    if (Array.isArray(slot.eqGains) && slot.eqGains.length === 12) {
      setChannels((prev) =>
        prev.map((c) => (c.ch === activeCh ? { ...c, eqGains: [...slot.eqGains] } : c))
      );
    }
    setActivePresetIdx(idx);
    onNotify(`Đã gọi WAVE P${idx + 1}`);
  };

  const openExportModal = () => {
    setJsonError('');
    setJsonText(
      JSON.stringify(
        {
          app: 'HTNproX Auto Feedback EQ',
          channel: activeCh,
          notches: activeNotches,
          eqGains: curChObj.eqGains,
          config: {
            threshold: config.threshold,
            depth: config.depth,
            bandwidthQ: config.bandwidthQ,
            filterLife: config.filterLife,
            sensitivity: config.sensitivity,
            maxNotches: config.maxNotches,
            recoveryTime: config.recoveryTime,
            detectionSpeed: config.detectionSpeed,
          },
        },
        null,
        2
      )
    );
    setJsonModal('export');
  };

  const handleDownloadJson = () => {
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `htnprox-ch${activeCh}-eq.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Đã xuất htnprox-ch${activeCh}-eq.json`);
  };

  const handleApplyImport = () => {
    try {
      const parsed = JSON.parse(jsonText);
      if (!Array.isArray(parsed.notches)) {
        setJsonError('JSON thiếu mảng "notches" hợp lệ.');
        return;
      }
      onImportNotches(parsed.notches, parsed.config);
      if (Array.isArray(parsed.eqGains) && parsed.eqGains.length === 12) {
        setChannels((prev) =>
          prev.map((c) => (c.ch === activeCh ? { ...c, eqGains: parsed.eqGains } : c))
        );
      }
      setJsonModal(null);
      onNotify(`Đã nhập cấu hình (${parsed.notches.length} notch)`);
    } catch {
      setJsonError('Nội dung JSON không hợp lệ.');
    }
  };

  const [zMin, zMax] = ZOOM_BOUNDS[zoom];
  const popupNotch = notches.find((n) => n.id === popupNotchId && n.active) ?? null;
  const marginColor = gainMargin >= 8 ? '#35e08a' : gainMargin >= 4 ? '#19d7f2' : '#ffc21f';
  const statusInfo = config.panicSuppression
    ? { label: 'PANIC MUTED', dot: 'bg-[#ff3b4e]', color: 'text-[#ff3b4e]' }
    : isHoldingSuppress
      ? { label: 'SUPPRESSING', dot: 'bg-[#19d7f2] animate-pulse', color: 'text-[#7df3ff]' }
      : isLearning
        ? { label: 'LEARNING ROOM', dot: 'bg-[#ffc21f] animate-pulse', color: 'text-[#ffc21f]' }
        : isHunting
          ? { label: 'ACTIVE HUNTING', dot: 'bg-[#35e08a] animate-pulse', color: 'text-[#35e08a]' }
          : { label: 'STANDBY', dot: 'bg-slate-500', color: 'text-slate-400' };

  return (
    <div
      className={`relative flex flex-1 min-h-0 flex-col gap-1.5 select-none rounded-lg p-1 transition-colors ${
        lightTheme ? 'htn-afeq-light' : 'text-slate-100'
      }`}
    >
      {/* Collapsible MENU Control Panel */}
      {menuOpen && (
        <div className="afeq-panel p-2 grid grid-cols-1 md:grid-cols-3 gap-2 text-[9.5px] font-mono-tech">
          {/* Col 1: Transport / Tools / Display */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${statusInfo.dot}`} />
                <span className={`text-[8.5px] font-bold ${statusInfo.color}`}>{statusInfo.label}</span>
              </div>
              <button
                type="button"
                onClick={() => setLiveMode((v) => !v)}
                className={`px-1.5 py-0.5 rounded border text-[8.5px] font-bold cursor-pointer ${
                  liveMode
                    ? 'border-[#ff3b4e] bg-[#ff3b4e]/25 text-[#ff8b96]'
                    : 'border-[#35e08a]/70 bg-[#35e08a]/15 text-[#35e08a]'
                }`}
              >
                {liveMode ? 'LIVE LOCK' : 'SETUP'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <div className="flex rounded border border-[#0e3a4d] overflow-hidden">
                {(['FULL', 'LOW', 'MID', 'HIGH'] as ZoomRange[]).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoom(z)}
                    className={`px-1.5 py-0.5 text-[8.5px] font-bold cursor-pointer ${
                      zoom === z
                        ? 'bg-[#19d7f2] text-[#02141a]'
                        : 'bg-[#020b10] text-slate-400 hover:text-white'
                    }`}
                  >
                    {z}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setLightTheme((v) => !v)}
                title="Dark / Light"
                className="p-1 rounded border border-[#0e3a4d] bg-[#061e2b] text-cyan-200 hover:border-[#19d7f2] cursor-pointer"
              >
                {lightTheme ? <Moon className="w-3 h-3" /> : <Sun className="w-3 h-3" />}
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setLockDrag((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-bold cursor-pointer ${
                  lockDrag ? 'border-[#ffc21f] bg-[#ffc21f]/20 text-[#ffc21f]' : 'border-[#0e3a4d] text-slate-300'
                }`}
              >
                <Hand className="w-3 h-3" /> {lockDrag ? 'LOCK DRAG ON' : 'LOCK DRAG'}
              </button>
              <button
                type="button"
                onClick={() => setFlashAlertOn((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-bold cursor-pointer ${
                  flashAlertOn ? 'border-[#ff3b4e] bg-[#ff3b4e]/20 text-[#ff8b96]' : 'border-[#0e3a4d] text-slate-400'
                }`}
              >
                <Zap className="w-3 h-3" /> FLASH ALERT
              </button>
              <button
                type="button"
                onClick={() => setShowBefore((v) => !v)}
                className={`px-2 py-1 rounded border font-bold cursor-pointer ${
                  showBefore ? 'border-[#19d7f2] bg-[#19d7f2]/20 text-[#7df3ff]' : 'border-[#0e3a4d] text-slate-400'
                }`}
              >
                BEFORE
              </button>
              <button
                type="button"
                onClick={() => setShowPeaks((v) => !v)}
                className={`px-2 py-1 rounded border font-bold cursor-pointer ${
                  showPeaks ? 'border-[#35e08a] bg-[#35e08a]/20 text-[#35e08a]' : 'border-[#0e3a4d] text-slate-400'
                }`}
              >
                PEAKS
              </button>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-slate-400 mr-1">FONT:</span>
              {(['S', 'M', 'L'] as FontScale[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFontScale(f)}
                  className={`px-2 py-0.5 rounded border font-bold cursor-pointer ${
                    fontScale === f ? 'border-[#19d7f2] bg-[#19d7f2] text-[#02141a]' : 'border-[#0e3a4d] text-slate-400'
                  }`}
                >
                  {f}
                </button>
              ))}
              <button
                type="button"
                onClick={openExportModal}
                className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#0e3a4d] text-slate-200 hover:border-[#19d7f2] cursor-pointer"
              >
                <Download className="w-2.5 h-2.5" /> EXPORT
              </button>
              <button
                type="button"
                onClick={() => {
                  setJsonError('');
                  setJsonText('');
                  setJsonModal('import');
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#0e3a4d] text-slate-200 hover:border-[#19d7f2] cursor-pointer"
              >
                <Upload className="w-2.5 h-2.5" /> IMPORT
              </button>
            </div>
          </div>

          {/* Col 2: 12-CH Selector / Copy / Link */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[8.5px] font-bold tracking-[0.2em] text-slate-400">
                CHANNEL (CH{activeCh})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setCopiedEq([...curChObj.eqGains]);
                    onNotify(`Đã copy EQ từ CH${activeCh}`);
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#0e3a4d] text-cyan-200 hover:border-[#19d7f2] cursor-pointer"
                >
                  <Copy className="w-2.5 h-2.5" /> COPY
                </button>
                {copiedEq && (
                  <button
                    type="button"
                    onClick={() => {
                      setChannels((prev) =>
                        prev.map((c) => (c.ch === activeCh ? { ...c, eqGains: [...copiedEq] } : c))
                      );
                      onNotify(`Đã dán EQ vào CH${activeCh}`);
                    }}
                    className="px-1.5 py-0.5 rounded border border-[#35e08a] text-[#35e08a] cursor-pointer"
                  >
                    PASTE
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setChannels((prev) =>
                      prev.map((c) => (c.ch === activeCh ? { ...c, linked: !c.linked } : c))
                    );
                  }}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border cursor-pointer ${
                    curChObj.linked
                      ? 'border-[#ffc21f] bg-[#ffc21f]/20 text-[#ffc21f]'
                      : 'border-[#0e3a4d] text-slate-400'
                  }`}
                >
                  {curChObj.linked ? <Link2 className="w-2.5 h-2.5" /> : <Unlink className="w-2.5 h-2.5" />}
                  LINK
                </button>
              </div>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {channels.map((c) => (
                <button
                  key={c.ch}
                  type="button"
                  onClick={() => setActiveCh(c.ch)}
                  className={`py-1 rounded border text-[9px] font-bold cursor-pointer ${
                    activeCh === c.ch
                      ? 'border-[#19d7f2] bg-[#19d7f2]/25 text-[#7df3ff]'
                      : c.muted
                        ? 'border-[#ff3b4e]/60 bg-[#ff3b4e]/15 text-[#ff8b96]'
                        : 'border-[#0e3a4d] bg-[#020b10] text-slate-400 hover:text-white'
                  }`}
                >
                  CH{c.ch}
                </button>
              ))}
            </div>
          </div>

          {/* Col 3: Detection Quick Settings */}
          <div className="space-y-1.5">
            <div className="text-[8.5px] font-bold tracking-[0.2em] text-slate-400">DETECTION</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="flex justify-between">
                  <span className="text-slate-400">SENS</span>
                  <span className="text-[#7df3ff] font-bold">{config.sensitivity}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={config.sensitivity}
                  onChange={(e) => onUpdateConfig({ sensitivity: Number(e.target.value) })}
                  className="sw-slider w-full"
                />
              </div>
              <div>
                <div className="flex justify-between">
                  <span className="text-slate-400">MAX</span>
                  <span className="font-bold">{config.maxNotches}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={32}
                  value={config.maxNotches}
                  onChange={(e) => onUpdateConfig({ maxNotches: Number(e.target.value) })}
                  className="sw-slider w-full"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(['Fast', 'Med', 'Slow'] as DetectionSpeed[]).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onUpdateConfig({ detectionSpeed: spd })}
                  className={`py-0.5 rounded border text-[9px] font-bold cursor-pointer ${
                    config.detectionSpeed === spd
                      ? 'border-[#19d7f2] bg-[#19d7f2]/20 text-[#7df3ff]'
                      : 'border-[#0e3a4d] bg-[#020b10] text-slate-400'
                  }`}
                >
                  {spd}
                </button>
              ))}
            </div>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => onUpdateConfig({ autoNotch: !config.autoNotch })}
                className={`flex-1 py-0.5 rounded border text-[8.5px] font-bold cursor-pointer ${
                  config.autoNotch ? 'border-[#35e08a] bg-[#35e08a]/20 text-[#35e08a]' : 'border-[#0e3a4d] text-slate-500'
                }`}
              >
                AUTO NOTCH
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ panicSuppression: !config.panicSuppression })}
                className={`flex-1 py-0.5 rounded border text-[8.5px] font-bold cursor-pointer ${
                  config.panicSuppression ? 'border-[#ff3b4e] bg-[#ff3b4e]/25 text-[#ff8b96]' : 'border-[#0e3a4d] text-slate-400'
                }`}
              >
                PANIC
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Interactive RTA Canvas */}
      <div
        ref={graphWrapRef}
        onPointerMove={handleWrapPointerMove}
        onPointerUp={() => {
          dragNotchRef.current = null;
        }}
        onPointerLeave={() => {
          dragNotchRef.current = null;
        }}
        onDoubleClick={handleCanvasDoubleClick}
        className={`relative w-full flex-1 min-h-[175px] rounded-md border border-[#0e3a4d] bg-[#010507] overflow-hidden ${
          alertNotch ? 'rta-alert-flash' : ''
        }`}
      >
        <canvas ref={rtaCanvasRef} className="w-full h-full block" />

        {/* Live Feedback Alert Banner */}
        {alertNotch && (
          <div className="alert-banner pointer-events-none absolute top-1.5 left-1/2 z-30 px-2.5 py-0.5 rounded-full bg-[#ff3b4e]/95 border border-white/80 text-white font-mono-tech text-[9.5px] font-black shadow-[0_0_24px_rgba(255,59,78,0.85)] whitespace-nowrap">
            ● HÚ PHÁT HIỆN · {formatFreq(alertNotch.freq)} ({alertNotch.gain.toFixed(1)} dB)
          </div>
        )}

        {/* Top-Left GAIN MARGIN Badge */}
        <div
          className="absolute top-1.5 left-1.5 z-20 rounded border px-1.5 py-0.5 text-center backdrop-blur-sm"
          style={{
            borderColor: marginColor,
            background: 'rgba(3,20,29,0.9)',
            boxShadow: `0 0 12px ${marginColor}55`,
          }}
        >
          <div
            className="font-bold tracking-[0.1em] text-slate-300 whitespace-nowrap"
            style={{ fontSize: `${7.5 * fontMul}px` }}
          >
            GAIN MARGIN · CH{activeCh}
          </div>
          <div
            className="font-mono-tech font-bold leading-none"
            style={{
              color: marginColor,
              fontSize: `${15 * fontMul}px`,
              textShadow: `0 0 10px ${marginColor}`,
            }}
          >
            +{gainMargin.toFixed(1)}
            <span className="text-[9px]"> dB</span>
          </div>
        </div>

        {/* Top-Right Compact Controls: MIC, P1-P5, Save, List, MENU */}
        <div className="absolute top-1.5 right-1.5 z-20 flex flex-wrap items-center gap-1 justify-end max-w-[70%]">
          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8.5px] font-mono-tech font-bold border cursor-pointer ${
              audioMode === 'mic'
                ? 'border-[#35e08a] bg-[#35e08a]/25 text-[#35e08a]'
                : 'border-[#0e3a4d] bg-[#04121a]/90 text-cyan-200 hover:border-[#19d7f2]'
            }`}
          >
            {audioMode === 'mic' ? <Mic className="w-2.5 h-2.5" /> : <MicOff className="w-2.5 h-2.5" />}
            {audioMode === 'mic' ? 'LIVE' : 'MIC'}
          </button>
          {presets.map((slot, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handlePresetClick(idx)}
              className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono-tech font-bold border cursor-pointer ${
                saveArmed
                  ? 'border-[#ffc21f] bg-[#ffc21f]/25 text-[#ffc21f] animate-pulse'
                  : activePresetIdx === idx
                    ? 'border-[#19d7f2] bg-[#19d7f2]/25 text-[#7df3ff]'
                    : slot
                      ? 'border-[#0e3a4d] bg-[#04121a]/90 text-cyan-100 hover:border-[#19d7f2]'
                      : 'border-[#0e3a4d] bg-[#04121a]/75 text-slate-500'
              }`}
            >
              P{idx + 1}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSaveArmed((s) => !s)}
            className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono-tech font-bold border cursor-pointer ${
              saveArmed
                ? 'border-[#ffc21f] bg-[#ffc21f] text-[#02141a]'
                : 'border-[#0e3a4d] bg-[#04121a]/90 text-slate-300'
            }`}
          >
            <Save className="w-2.5 h-2.5 inline -mt-0.5" />
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[8.5px] font-mono-tech font-bold border border-[#19d7f2]/70 bg-[#06222f]/90 text-[#7df3ff] hover:bg-[#19d7f2]/20 cursor-pointer"
          >
            <ListFilter className="w-2.5 h-2.5" /> {activeNotches.length}
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[8.5px] font-mono-tech font-bold border cursor-pointer ${
              menuOpen
                ? 'border-[#19d7f2] bg-[#19d7f2] text-[#02141a]'
                : 'border-[#19d7f2]/70 bg-[#06222f]/90 text-[#7df3ff]'
            }`}
          >
            <Menu className="w-2.5 h-2.5" /> MENU
          </button>
        </div>

        {/* Draggable Notch Dots */}
        {activeNotches.map((n) => {
          if (n.freq < zMin || n.freq > zMax) return null;
          const leftPct = `calc(32px + (100% - 40px) * ${freqToNorm(n.freq, zMin, zMax)})`;
          const topPct = `calc(26px + (100% - 44px) * ${dbToNorm(Math.max(MIN_DB, n.gain))})`;
          const isSel = n.id === selectedNotchId;
          return (
            <button
              key={n.id}
              type="button"
              onPointerDown={(e) => handleDotPointerDown(e, n.id)}
              onWheel={(e) => {
                e.preventDefault();
                if (blockIfLocked()) return;
                const delta = e.deltaY < 0 ? 1.5 : -1.5;
                onUpdateNotch(n.id, { q: Math.max(1, Math.min(50, Number((n.q + delta).toFixed(1)))) });
              }}
              style={{ left: leftPct, top: topPct }}
              className="group absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-grab active:cursor-grabbing focus:outline-none"
            >
              <span
                className={`flex items-center justify-center w-4.5 h-4.5 rounded-full border-2 transition-transform ${
                  n.locked
                    ? 'bg-[#ffc21f] border-white text-[#1f1402] shadow-[0_0_12px_#ffc21f]'
                    : isSel
                      ? 'bg-[#ff3b4e] border-white scale-115 shadow-[0_0_16px_#ff3b4e]'
                      : 'bg-[#ff3b4e] border-[#ffd0d6] shadow-[0_0_10px_#ff3b4e]'
                }`}
              >
                {n.locked && <Lock className="w-2.5 h-2.5" />}
              </span>
              <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-1 px-1.5 py-0.5 rounded bg-[#020c12]/95 border border-[#ff3b4e]/60 font-mono-tech text-[8.5px] leading-tight text-white whitespace-nowrap shadow-lg">
                <span className="font-bold text-[#7df3ff]">{formatFreq(n.freq)}</span>{' '}
                <span className="text-[#ff8b96]">{n.gain.toFixed(1)}dB</span>
              </span>
            </button>
          );
        })}

        {/* Floating Notch Editor Popup */}
        {popupNotch && (
          <div
            className="absolute right-3 bottom-3 z-30 w-52 rounded-lg border border-[#19d7f2]/75 bg-[#04121a]/95 p-2 shadow-[0_12px_32px_rgba(0,0,0,0.8)] space-y-1.5 text-[9.5px] text-slate-100"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono-tech font-bold text-[#7df3ff]">
                CH{activeCh} NOTCH #{popupNotch.id} · {formatFreq(popupNotch.freq)}
              </span>
              <button
                type="button"
                onClick={() => setPopupNotchId(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div>
              <div className="flex justify-between font-mono-tech">
                <span>DEPTH</span>
                <span className="text-[#ff8b96]">{popupNotch.gain.toFixed(1)} dB</span>
              </div>
              <input
                type="range"
                min={-18}
                max={0}
                step={0.5}
                value={popupNotch.gain}
                onChange={(e) => onUpdateNotch(popupNotch.id, { gain: Number(e.target.value) })}
                className="sw-slider w-full"
              />
            </div>
            <div>
              <div className="flex justify-between font-mono-tech">
                <span>Q</span>
                <span>{popupNotch.q.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={1}
                max={50}
                step={0.5}
                value={popupNotch.q}
                onChange={(e) => onUpdateNotch(popupNotch.id, { q: Number(e.target.value) })}
                className="sw-slider w-full"
              />
            </div>
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => onUpdateNotch(popupNotch.id, { locked: !popupNotch.locked })}
                className={`py-0.5 rounded border font-bold cursor-pointer ${
                  popupNotch.locked
                    ? 'border-[#ffc21f] bg-[#ffc21f]/20 text-[#ffc21f]'
                    : 'border-[#0e3a4d] text-slate-200'
                }`}
              >
                {popupNotch.locked ? 'FIXED' : 'FIX'}
              </button>
              <button
                type="button"
                onClick={() => onUpdateNotch(popupNotch.id, { active: false })}
                className="py-0.5 rounded border border-[#0e3a4d] text-slate-300 font-bold cursor-pointer"
              >
                OFF
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateNotch(popupNotch.id, { active: false, gain: 0, locked: false });
                  setPopupNotchId(null);
                }}
                className="py-0.5 rounded border border-[#ff3b4e]/60 bg-[#ff3b4e]/15 text-[#ff8b96] font-bold cursor-pointer"
              >
                DEL
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Split: Expanded to fill screen cleanly without dead vertical space */}
      <div className="grid grid-cols-1 xl:grid-cols-[0.95fr_1.15fr] gap-1.5 shrink-0 h-[clamp(148px,24vh,220px)]">
        {/* LEFT: Notch Bank */}
        <div className="afeq-panel px-2.5 py-2 flex flex-col justify-between gap-1.5 min-h-0">
          <div className="flex items-center justify-between gap-1.5 shrink-0">
            <span className="text-[9.5px] font-bold tracking-wider uppercase text-[#7df3ff] whitespace-nowrap">
              Notch bank ({activeNotches.length}/{config.maxNotches})
            </span>
            <div className="flex items-center gap-1">
              <span className="font-mono-tech text-[8.5px] text-slate-400">
                IN <strong className={inputDbfs > -58 ? 'text-[#7df3ff]' : 'text-slate-500'}>{inputDbfs > -58 ? inputDbfs.toFixed(1) : '-∞'}</strong>
              </span>
              <button
                type="button"
                onClick={onLockAll}
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[8px] font-bold cursor-pointer ${
                  allLocked
                    ? 'border-[#ffc21f] bg-[#ffc21f]/20 text-[#ffc21f]'
                    : 'border-[#0e3a4d] text-slate-300 hover:border-[#ffc21f]'
                }`}
              >
                {allLocked ? <Unlock className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                {allLocked ? 'UNLOCK' : 'LOCK'}
              </button>
              <button
                type="button"
                onClick={onClearNotches}
                className="px-1.5 py-0.5 rounded border border-[#0e3a4d] text-[8px] font-bold text-[#ff8b96] hover:border-[#ff3b4e] cursor-pointer"
              >
                CLEAR
              </button>
            </div>
          </div>

          {/* 12-Slot LED Bank */}
          <div className="grid grid-cols-12 gap-0.5">
            {notches.slice(0, 12).map((n, idx) => {
              const scanning = (isHunting || isLearning) && scanSlot === idx;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    onSelectNotch(n.id);
                    if (!n.active) onUpdateNotch(n.id, { active: true, gain: Math.max(-18, config.depth * 0.65) });
                    setPopupNotchId(n.id);
                  }}
                  className={`relative h-5 rounded border font-mono-tech text-[8.5px] font-bold flex items-center justify-center cursor-pointer transition-all ${
                    n.active
                      ? n.locked
                        ? 'border-[#ffc21f] bg-[#ffc21f]/25 text-[#ffc21f]'
                        : 'border-[#ff3b4e] bg-[#ff3b4e]/25 text-white'
                      : scanning
                        ? 'border-[#19d7f2] bg-[#19d7f2]/20 text-[#7df3ff]'
                        : 'border-[#0e3a4d] bg-[#020b10] text-slate-500'
                  }`}
                >
                  {idx + 1}
                  {n.active && !n.locked && (
                    <span className="lamp-flash absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#ff3b4e]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* 26-seg meter */}
          <div className="grid grid-cols-[repeat(26,minmax(0,1fr))] gap-[1.5px] h-1.5 items-center bg-[#020b10] px-0.5 rounded border border-[#0e3a4d]">
            {Array.from({ length: 26 }).map((_, seg) => {
              const lit = meterLevel >= (seg + 1) / 26;
              const col = seg >= 23 ? '#ff3b4e' : seg >= 18 ? '#ffc21f' : '#35e08a';
              return (
                <span
                  key={seg}
                  className="h-full rounded-[1px]"
                  style={{ backgroundColor: lit ? col : '#0b222e' }}
                />
              );
            })}
          </div>

          {/* Mini EQ Response + 4 Rotary Knobs */}
          <div className="grid grid-cols-[0.88fr_1.12fr] gap-2 items-center flex-1 min-h-0">
            <div className="h-full min-h-[54px] w-full rounded border border-[#0e3a4d] bg-[#020b10] overflow-hidden">
              <canvas ref={miniCanvasRef} className="w-full h-full block" />
            </div>
            <div className="grid grid-cols-4 gap-0.5">
              <RotaryKnob
                label="THRS"
                value={config.threshold}
                min={-60}
                max={0}
                step={1}
                defaultValue={-35}
                size={32}
                displayValue={`${Math.round(config.threshold)}`}
                onChange={(threshold) => onUpdateConfig({ threshold })}
              />
              <RotaryKnob
                label="DPTH"
                value={config.depth}
                min={-24}
                max={0}
                step={1}
                defaultValue={-18}
                size={32}
                displayValue={`${Math.round(config.depth)}`}
                onChange={(depth) => {
                  onUpdateConfig({ depth });
                  onUpdateNotch(selectedNotchId, { gain: Math.max(-18, depth) });
                }}
              />
              <RotaryKnob
                label="Q/BW"
                value={config.bandwidthQ}
                min={1}
                max={50}
                step={0.5}
                defaultValue={18}
                size={32}
                displayValue={config.bandwidthQ.toFixed(0)}
                onChange={(bandwidthQ) => {
                  onUpdateConfig({ bandwidthQ });
                  onUpdateNotch(selectedNotchId, { q: bandwidthQ });
                }}
              />
              <RotaryKnob
                label="LIFE"
                value={config.filterLife}
                min={1}
                max={60}
                step={1}
                defaultValue={10}
                size={32}
                displayValue={`${Math.round(config.filterLife)}s`}
                onChange={(filterLife) => onUpdateConfig({ filterLife })}
              />
            </div>
          </div>
        </div>

        {/* RIGHT: Interactive 12-Band EQ / RTA */}
        <div className="afeq-panel px-2.5 py-2 flex flex-col justify-between gap-1.5 min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-1 shrink-0">
            <span className="text-[9.5px] font-bold tracking-wider uppercase text-[#7df3ff] whitespace-nowrap">
              12-Band EQ / RTA · CH{activeCh}
            </span>
            <div className="flex flex-wrap items-center gap-0.5">
              {onOpenEqMenu && (
                <button
                  type="button"
                  onClick={onOpenEqMenu}
                  title="Mở menu EQ 32-band đã đồng bộ với CH hiện tại"
                  className="px-1.5 py-0.5 rounded border border-purple-400/70 bg-purple-500/20 text-[8px] font-bold text-purple-200 hover:bg-purple-500/35 cursor-pointer"
                >
                  MENU EQ ↗
                </button>
              )}
              <button
                type="button"
                onClick={handleUndoEq}
                disabled={undoStack.length === 0}
                title="Undo EQ"
                className="p-0.5 rounded border border-[#0e3a4d] text-slate-300 hover:border-[#19d7f2] disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="w-2.5 h-2.5" />
              </button>
              <button
                type="button"
                onClick={handleRedoEq}
                disabled={redoStack.length === 0}
                title="Redo EQ"
                className="p-0.5 rounded border border-[#0e3a4d] text-slate-300 hover:border-[#19d7f2] disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="w-2.5 h-2.5" />
              </button>
              <button
                type="button"
                onClick={() => setEqEnabled((v) => !v)}
                className={`px-1.5 py-0.5 rounded border text-[8px] font-bold cursor-pointer ${
                  eqEnabled
                    ? 'border-[#19d7f2] bg-[#19d7f2]/20 text-[#7df3ff]'
                    : 'border-[#0e3a4d] text-slate-500'
                }`}
              >
                EQ {eqEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={handleFlatEq}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#0e3a4d] text-[8px] font-bold text-slate-200 hover:border-[#ffc21f] cursor-pointer"
              >
                <Eraser className="w-2.5 h-2.5" /> FLAT
              </button>
              <button
                type="button"
                onClick={() => setFixedConfirmOpen(true)}
                className="px-1.5 py-0.5 rounded border border-[#ffc21f]/70 bg-[#ffc21f]/15 text-[8px] font-bold text-[#ffc21f] hover:bg-[#ffc21f]/25 cursor-pointer"
              >
                FIX ALL
              </button>
              <button
                type="button"
                onClick={handleClearFixed}
                className="px-1.5 py-0.5 rounded border border-[#ff3b4e]/60 bg-[#ff3b4e]/15 text-[8px] font-bold text-[#ff8b96] hover:bg-[#ff3b4e]/25 cursor-pointer"
              >
                CLR FIX
              </button>
            </div>
          </div>

          <div
            ref={eqWrapRef}
            onPointerMove={handleEqWrapMove}
            onPointerUp={() => {
              dragEqIdxRef.current = null;
            }}
            onPointerLeave={() => {
              dragEqIdxRef.current = null;
            }}
            className="relative flex-1 min-h-[82px] w-full rounded border border-[#0e3a4d] bg-[#020b10] overflow-hidden"
          >
            <canvas ref={eqCanvasRef} className="w-full h-full block" />

            {/* Draggable Cyan 12-Band EQ Nodes */}
            {eqBands.map((b, idx) => {
              const leftPct = `calc(26px + (100% - 34px) * ${freqToNorm(b.freq, 20, 20000)})`;
              const topPct = `calc(8px + (100% - 20px) * ${dbToNorm(b.gain)})`;
              return (
                <button
                  key={b.id}
                  type="button"
                  title={`${formatFreq(b.freq)} · ${b.gain > 0 ? '+' : ''}${b.gain.toFixed(1)} dB`}
                  onPointerDown={(e) => handleEqNodeDown(e, idx)}
                  onDoubleClick={() => updateChEq(idx, 0, true)}
                  style={{ left: leftPct, top: topPct }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border border-white bg-[#22d3ee] shadow-[0_0_8px_rgba(34,211,238,0.85)] cursor-ns-resize flex items-center justify-center text-[6.5px] font-black text-[#02141a]"
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-1 text-[8px] font-mono-tech text-slate-400">
            <span className="truncate">Kéo chấm xanh 12-band EQ · đúp về 0 dB · đúp RTA thêm notch</span>
            <div className="flex gap-1 shrink-0">
              <button
                type="button"
                onClick={onRunDetection}
                className="px-1.5 py-0.5 rounded border border-[#35e08a]/60 text-[#35e08a] cursor-pointer"
              >
                {isHunting ? 'STOP' : 'SCAN'}
              </button>
              <button
                type="button"
                onClick={onLearnFeedback}
                className="px-1.5 py-0.5 rounded border border-[#ffc21f]/60 text-[#ffc21f] cursor-pointer"
              >
                LEARN
              </button>
              <button
                type="button"
                onClick={onFlattenAll}
                className="px-1.5 py-0.5 rounded border border-[#0e3a4d] text-slate-300 cursor-pointer"
              >
                FLAT
              </button>
              <button
                type="button"
                onClick={onResetAll}
                className="px-1.5 py-0.5 rounded border border-[#0e3a4d] text-slate-300 cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5 inline" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Notch List Slide-Over Drawer */}
      {drawerOpen && (
        <div
          className="absolute inset-0 z-40 bg-black/65 flex justify-end"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-w-xs h-full bg-[#04121a] border-l border-[#19d7f2]/50 p-3 flex flex-col gap-2 text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#0e3a4d] pb-2">
              <span className="font-mono-tech font-bold text-xs text-[#7df3ff]">
                NOTCH LIST ({activeNotches.length})
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto space-y-1.5">
              {activeNotches.length === 0 && (
                <p className="text-[10px] text-slate-400 text-center py-6">Chưa có điểm cắt nào.</p>
              )}
              {activeNotches.map((n) => (
                <div
                  key={n.id}
                  className="flex items-center justify-between px-2 py-1.5 rounded border border-[#0e3a4d] bg-[#020b10] font-mono-tech text-[10px]"
                >
                  <div>
                    <div className="font-bold text-[#7df3ff]">#{n.id} · {formatFreq(n.freq)}</div>
                    <div className="text-[9px] text-[#ff8b96]">
                      {n.gain.toFixed(1)} dB · Q {n.q.toFixed(1)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onUpdateNotch(n.id, { locked: !n.locked })}
                      className={`p-1 rounded border cursor-pointer ${
                        n.locked ? 'border-[#ffc21f] text-[#ffc21f]' : 'border-[#0e3a4d] text-slate-400'
                      }`}
                    >
                      {n.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateNotch(n.id, { active: false, gain: 0, locked: false })}
                      className="p-1 rounded border border-[#ff3b4e]/60 text-[#ff8b96] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Save Fixed All Modal */}
      {fixedConfirmOpen && (
        <div
          className="absolute inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setFixedConfirmOpen(false)}
        >
          <div
            className="w-full max-w-xs rounded-xl border border-[#ffc21f]/60 bg-[#04121a] p-4 space-y-3 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-bold text-sm text-[#ffc21f]">Lưu cố định tất cả Notch?</h3>
            <p className="text-[11px] text-slate-300">
              Khóa cố định {activeNotches.length} điểm cắt hiện tại trên CH{activeCh} để Filter Life không tự nhả.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFixedConfirmOpen(false)}
                className="px-3 py-1 rounded border border-[#0e3a4d] text-xs cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSaveFixedAll}
                className="px-3 py-1 rounded bg-[#ffc21f] text-[#02141a] font-bold text-xs cursor-pointer"
              >
                Lưu cố định
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export / Import JSON Modal */}
      {jsonModal && (
        <div
          className="absolute inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setJsonModal(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#19d7f2]/60 bg-[#04121a] p-4 space-y-2.5 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono-tech font-bold text-xs text-[#7df3ff]">
                {jsonModal === 'export' ? 'EXPORT JSON CONFIG' : 'IMPORT JSON CONFIG'}
              </span>
              <button
                type="button"
                onClick={() => setJsonModal(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              rows={8}
              className="w-full rounded border border-[#0e3a4d] bg-[#020b10] p-2 font-mono-tech text-[10px] text-cyan-100 focus:outline-none focus:border-[#19d7f2]"
            />
            {jsonError && <div className="text-[10px] text-[#ff8b96]">{jsonError}</div>}
            <div className="flex justify-end gap-2">
              {jsonModal === 'export' ? (
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="px-3 py-1 rounded bg-[#19d7f2] text-[#02141a] font-bold text-xs cursor-pointer"
                >
                  Tải file JSON
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleApplyImport}
                  className="px-3 py-1 rounded bg-[#35e08a] text-[#02141a] font-bold text-xs cursor-pointer"
                >
                  Áp dụng JSON
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
