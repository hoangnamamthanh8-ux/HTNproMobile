import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FolderOpen, RotateCcw, Search } from 'lucide-react';

export interface IrItem {
  id: string;
  name: string;
  len: number;
  cat: string;
  type: 'Real' | 'Hybrid';
  size: number;
  damp: number;
  diffusion: number;
  pre: number;
  face: string;
}

export interface ReverbV2State {
  irId: string;
  irName: string;
  irCat: string;
  irLen: number;
  irType: 'Real' | 'Hybrid';
  bypass: boolean;
  ab: 'A' | 'B';
  snapA: ReverbSnap | null;
  snapB: ReverbSnap | null;
  inDb: number;
  slotDb: number[];
  slotOn: boolean[];
  module: string;
  dir: number;
  early: number;
  tail: number;
  eqLow: number;
  eqMid: number;
  eqHigh: number;
  lowCut: number;
  highCut: number;
  damp: number;
  envAttack: number;
  envHold: number;
  envDecay: number;
  cutStart: number;
  cutEnd: number;
  modRate: number;
  modDepth: number;
  posPan: number;
  posWidth: number;
  sat: number;
  satTone: number;
  compThr: number;
  compRatio: number;
  gateThr: number;
  gateRange: number;
}

interface ReverbSnap {
  decay: number;
  pre: number;
  mix: number;
  size: number;
  irId: string;
  irName: string;
  irLen: number;
  slotDb: number[];
  slotOn: boolean[];
}

export const IR_CATEGORIES = [
  'Ambi', 'Room', 'Chamber', 'Hall', 'Plate', 'Church',
  'Location', 'Spring', 'Gated', 'Reverse', 'FX', 'Cabinet',
];

export const BUILTIN_IRS: IrItem[] = [
  { id: 'dried', name: 'Dried', len: 0.36, cat: 'Ambi', type: 'Real', size: 100, damp: 62, diffusion: 38, pre: 0, face: 'Room' },
  { id: 'spin', name: 'Spin', len: 0.36, cat: 'Ambi', type: 'Hybrid', size: 34, damp: 44, diffusion: 70, pre: 10, face: 'Hall' },
  { id: 'ambi-tight', name: 'Ambi Tight', len: 0.42, cat: 'Ambi', type: 'Real', size: 24, damp: 58, diffusion: 42, pre: 6, face: 'Room' },
  { id: 'square', name: 'Square', len: 0.44, cat: 'Ambi', type: 'Real', size: 30, damp: 52, diffusion: 48, pre: 8, face: 'Room' },
  { id: 'next-room', name: 'Next Room', len: 0.44, cat: 'Ambi', type: 'Real', size: 38, damp: 66, diffusion: 45, pre: 14, face: 'Room' },
  { id: 'ambi-big', name: 'Ambi Big Stereo', len: 0.45, cat: 'Ambi', type: 'Hybrid', size: 58, damp: 50, diffusion: 66, pre: 16, face: 'Hall' },
  { id: 'control-a', name: 'Control A', len: 0.46, cat: 'Ambi', type: 'Real', size: 28, damp: 60, diffusion: 40, pre: 5, face: 'Room' },
  { id: 'small-attack', name: 'Small Attack', len: 0.49, cat: 'Ambi', type: 'Real', size: 36, damp: 55, diffusion: 58, pre: 9, face: 'Chamber' },
  { id: 'office', name: 'Office', len: 0.49, cat: 'Ambi', type: 'Real', size: 32, damp: 64, diffusion: 44, pre: 7, face: 'Room' },
  { id: 'control-b', name: 'Control B', len: 0.51, cat: 'Ambi', type: 'Real', size: 30, damp: 58, diffusion: 44, pre: 6, face: 'Room' },
  { id: 'context', name: 'Context', len: 0.51, cat: 'Ambi', type: 'Real', size: 46, damp: 48, diffusion: 62, pre: 12, face: 'Hall' },
  { id: 'little-room', name: 'Little Room', len: 0.54, cat: 'Ambi', type: 'Real', size: 22, damp: 57, diffusion: 41, pre: 6, face: 'Room' },
  { id: 'strut', name: 'Strut', len: 0.56, cat: 'Ambi', type: 'Real', size: 34, damp: 50, diffusion: 52, pre: 8, face: 'Room' },
  { id: 'tiny-bathroom', name: 'Tiny Bathroom Depressed', len: 0.58, cat: 'Ambi', type: 'Hybrid', size: 26, damp: 46, diffusion: 60, pre: 4, face: 'Room' },
  { id: 'small-loose', name: 'Small Reflect Loose', len: 0.58, cat: 'Ambi', type: 'Real', size: 28, damp: 54, diffusion: 47, pre: 5, face: 'Room' },
  { id: 'small-firm', name: 'Small Reflect Firm', len: 0.63, cat: 'Ambi', type: 'Real', size: 30, damp: 56, diffusion: 49, pre: 5, face: 'Room' },
  { id: 'hall-lon', name: 'Hall Lớn', len: 2.86, cat: 'Hall', type: 'Real', size: 78, damp: 46, diffusion: 76, pre: 28, face: 'Hall' },
  { id: 'concert-hall', name: 'Concert Hall A', len: 2.42, cat: 'Hall', type: 'Real', size: 70, damp: 44, diffusion: 74, pre: 24, face: 'Hall' },
  { id: 'bolero-hall', name: 'Bolero Hall', len: 2.3, cat: 'Hall', type: 'Hybrid', size: 58, damp: 64, diffusion: 86, pre: 20, face: 'Bolero' },
  { id: 'vintage-plate', name: 'Vintage Plate', len: 2.4, cat: 'Plate', type: 'Real', size: 68, damp: 48, diffusion: 72, pre: 24, face: 'Hall' },
  { id: 'plate-vocal', name: 'Plate Vocal', len: 1.74, cat: 'Plate', type: 'Hybrid', size: 54, damp: 34, diffusion: 90, pre: 14, face: 'Plate' },
  { id: 'plate-140', name: 'Plate 140 Sáng', len: 1.96, cat: 'Plate', type: 'Real', size: 60, damp: 30, diffusion: 92, pre: 12, face: 'Plate' },
  { id: 'room-studio', name: 'Studio Room', len: 0.94, cat: 'Room', type: 'Real', size: 40, damp: 60, diffusion: 50, pre: 9, face: 'Room' },
  { id: 'chamber-echo', name: 'Echo Chamber', len: 1.58, cat: 'Chamber', type: 'Real', size: 50, damp: 52, diffusion: 64, pre: 18, face: 'Chamber' },
  { id: 'church', name: 'Church Nave', len: 4.9, cat: 'Church', type: 'Real', size: 95, damp: 68, diffusion: 80, pre: 44, face: 'Cathedral' },
  { id: 'cathedral', name: 'Cathedral Dài', len: 6.2, cat: 'Church', type: 'Hybrid', size: 98, damp: 72, diffusion: 82, pre: 52, face: 'Cathedral' },
  { id: 'spring', name: 'Spring Tank', len: 1.18, cat: 'Spring', type: 'Real', size: 40, damp: 38, diffusion: 55, pre: 8, face: 'Plate' },
  { id: 'gated', name: 'Gated 80s', len: 0.88, cat: 'Gated', type: 'Hybrid', size: 44, damp: 40, diffusion: 68, pre: 10, face: 'Hall' },
  { id: 'reverse', name: 'Reverse Swell', len: 2.1, cat: 'Reverse', type: 'Hybrid', size: 62, damp: 46, diffusion: 78, pre: 60, face: 'Hall' },
  { id: 'karaoke-room', name: 'Karaoke Room', len: 3.4, cat: 'FX', type: 'Hybrid', size: 84, damp: 42, diffusion: 94, pre: 32, face: 'Karaoke' },
  { id: 'location-hall', name: 'Location Hall', len: 1.86, cat: 'Location', type: 'Real', size: 64, damp: 52, diffusion: 70, pre: 18, face: 'Hall' },
  { id: 'cabinet', name: 'Cabinet Room', len: 0.72, cat: 'Cabinet', type: 'Real', size: 26, damp: 66, diffusion: 40, pre: 3, face: 'Room' },
];

export function defaultReverbV2(face = 'Bolero'): ReverbV2State {
  const ir =
    BUILTIN_IRS.find((x) => x.face.toLowerCase() === face.toLowerCase()) ??
    BUILTIN_IRS.find((x) => x.id === 'bolero-hall')!;
  return {
    irId: ir.id,
    irName: ir.name,
    irCat: ir.cat,
    irLen: ir.len,
    irType: ir.type,
    bypass: false,
    ab: 'A',
    snapA: null,
    snapB: null,
    inDb: 0,
    slotDb: [0, 0, 0, 0, 0, 0, 0],
    slotOn: [true, false, false, false, false, false, true],
    module: 'Dir/Early/Tail',
    dir: 18,
    early: 55,
    tail: 82,
    eqLow: 0,
    eqMid: 0,
    eqHigh: 0,
    lowCut: 120,
    highCut: 12000,
    damp: ir.damp,
    envAttack: 8,
    envHold: 70,
    envDecay: 85,
    cutStart: 0,
    cutEnd: 100,
    modRate: 0.8,
    modDepth: 25,
    posPan: 0,
    posWidth: 80,
    sat: 12,
    satTone: 6500,
    compThr: -20,
    compRatio: 2,
    gateThr: -52,
    gateRange: 24,
  };
}

const SLOT_NAMES = ['IR 1', 'IR 2', 'IR 3', 'IR 4', 'AlgoVerb 1', 'AlgoVerb 2', 'Master'];

const MODULES: { id: string; icon: string }[] = [
  { id: 'Reverb Time', icon: 'M4 20 A10 10 0 1 1 20 20 M12 12 L16 7' },
  { id: 'Dir/Early/Tail', icon: 'M3 21 L8 5 L11 21 M13 21 L16 12 L19 21 M20 21 L22 16' },
  { id: 'EQ', icon: 'M2 14 C6 14 7 6 11 6 C15 6 16 17 22 15' },
  { id: 'IR Envelope', icon: 'M2 20 L7 5 L14 8 L22 20' },
  { id: 'IR Cut', icon: 'M2 12 H7 M17 12 H22 M7 5 V19 M17 5 V19' },
  { id: 'Modulation', icon: 'M2 12 Q6 4 10 12 T18 12 T22 12' },
  { id: 'Positioner', icon: 'M12 4 A8 8 0 1 0 12 20 A8 8 0 1 0 12 4 M12 12 L17 8' },
  { id: 'Saturator', icon: 'M2 19 C6 19 8 5 12 5 C16 5 18 19 22 19' },
  { id: 'Compressor', icon: 'M3 20 L12 11 L21 8' },
  { id: 'Gate', icon: 'M2 20 H8 V6 H22' },
];

const HEAT_STOPS: [number, number, number][] = [
  [11, 63, 143],
  [18, 135, 201],
  [18, 181, 165],
  [143, 212, 26],
  [247, 209, 23],
  [245, 130, 31],
  [232, 50, 30],
];

function heatColor(v: number): string {
  const c = Math.max(0, Math.min(1, v)) * (HEAT_STOPS.length - 1);
  const i = Math.min(HEAT_STOPS.length - 2, Math.floor(c));
  const f = c - i;
  const a = HEAT_STOPS[i];
  const b = HEAT_STOPS[i + 1];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)})`;
}

function IqKnob({
  label,
  value,
  min,
  max,
  defaultValue,
  display,
  unit,
  size = 46,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  display: string;
  unit: string;
  size?: number;
  onChange: (v: number) => void;
}) {
  const norm = Math.max(0, Math.min(1, (value - min) / Math.max(0.0001, max - min)));
  const circ = 2 * Math.PI * 42;
  const arc = circ * 0.75;

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startVal = value;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(min, Math.min(max, startVal + ((startY - ev.clientY) / 140) * (max - min)));
      onChange(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="flex flex-col items-center min-w-0">
      <div
        role="slider"
        aria-label={label}
        aria-valuetext={`${display} ${unit}`}
        tabIndex={0}
        onPointerDown={startDrag}
        onDoubleClick={() => onChange(defaultValue)}
        className="knob-drag relative shrink-0 rounded-full"
        style={{
          width: size,
          height: size,
          background: 'radial-gradient(circle at 38% 32%, #3d3d40 0%, #232325 60%, #141415 100%)',
          boxShadow: '0 3px 8px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.14)',
        }}
      >
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full">
          <circle cx="50" cy="50" r="42" fill="none" stroke="#4a4a4d" strokeWidth="5.5" strokeDasharray={`${arc} ${circ}`} transform="rotate(135 50 50)" strokeLinecap="round" />
          <circle cx="50" cy="50" r="42" fill="none" stroke="#f59a23" strokeWidth="5.5" strokeDasharray={`${arc * norm} ${circ}`} transform="rotate(135 50 50)" strokeLinecap="round" />
        </svg>
        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="font-mono-tech font-bold text-white" style={{ fontSize: size >= 70 ? 15 : 10 }}>{display}</span>
          <span className="text-white/65" style={{ fontSize: size >= 70 ? 10 : 7.5 }}>{unit}</span>
        </span>
      </div>
      <div className="mt-1 w-full truncate text-center text-[9.5px] text-white/80">{label}</div>
    </div>
  );
}

function ModSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  dec = 0,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  dec?: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="bg-[#232325] border border-white/10 rounded px-2 py-1.5 min-w-0">
      <div className="flex items-center justify-between text-[9.5px] font-mono-tech mb-1">
        <span className="text-white/75 truncate">{label}</span>
        <span className="text-[#f59a23] font-bold">
          {value.toFixed(dec)}{unit ? ` ${unit}` : ''}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mini-range amber w-full"
      />
    </div>
  );
}

export interface ReverbFaceplateProps {
  title: string;
  rackIndex: 0 | 1 | 2 | 3;
  slotIndex: number;
  accent: string;
  on: boolean;
  solo: boolean;
  decay: number;
  preDelay: number;
  mix: number;
  size: number;
  rev: ReverbV2State;
  onToggleOn: () => void;
  onToggleSolo: () => void;
  onOpenPicker: () => void;
  onReset: () => void;
  onChangeParams: (patch: { decay?: number; preDelay?: number; mix?: number; size?: number }) => void;
  onChangeRev: (patch: Partial<ReverbV2State>) => void;
  onLoadIrFile?: (file: File) => void;
  onNotify: (msg: string) => void;
}

export function ReverbFaceplate({
  title,
  rackIndex,
  slotIndex,
  accent,
  on,
  solo,
  decay,
  preDelay,
  mix,
  size,
  rev,
  onToggleOn,
  onToggleSolo,
  onOpenPicker,
  onReset,
  onChangeParams,
  onChangeRev,
  onLoadIrFile,
  onNotify,
}: ReverbFaceplateProps) {
  const [showBrowser, setShowBrowser] = useState(true);
  const [browserTab, setBrowserTab] = useState<'IR' | 'AlgoVerb' | 'Global'>('IR');
  const [selCat, setSelCat] = useState<string>('All');
  const [search, setSearch] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filteredIrs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return BUILTIN_IRS.filter((ir) => {
      if (browserTab === 'AlgoVerb' && ir.type !== 'Hybrid') return false;
      if (selCat !== 'All' && ir.cat !== selCat) return false;
      if (q && !ir.name.toLowerCase().includes(q) && !ir.cat.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [browserTab, selCat, search]);

  // Live 3D Waterfall Tail Spectrum Canvas (46x56 heat mesh)
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(150, Math.floor(rect.height));
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0e0e10';
    ctx.fillRect(0, 0, w, h);

    const rows = 36;
    const cols = 42;
    const decayFactor = Math.max(0.25, Math.min(1.6, decay / 2.4));
    const dampNorm = rev.damp / 100;
    const seed = rev.irName.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);

    for (let r = rows - 1; r >= 0; r--) {
      const z = r / (rows - 1); // 0 = front (0s), 1 = back (tail end)
      const baseX = 28 + z * (w * 0.24);
      const baseY = h - 22 - z * (h * 0.42);
      const spanW = w * (0.68 - z * 0.12);
      const timeEnv = Math.exp((-z * 3.1) / decayFactor);
      const envAtk = Math.min(1, z * (12 - (rev.envAttack / 100) * 8) + 0.18);
      const cutMask = z * 100 < rev.cutStart || z * 100 > rev.cutEnd ? 0.15 : 1;

      ctx.beginPath();
      let maxEnergy = 0;
      for (let k = 0; k < cols; k++) {
        const xNorm = k / (cols - 1);
        const eqTilt =
          (rev.eqLow / 15) * (1 - xNorm) * 0.35 +
          (rev.eqMid / 15) * Math.exp(-Math.pow((xNorm - 0.45) / 0.28, 2)) * 0.35 +
          (rev.eqHigh / 15) * xNorm * 0.35;
        const hiDamp = Math.exp(-z * xNorm * (1.2 + dampNorm * 2.4));
        const ripple =
          0.74 +
          0.26 * Math.sin(k * 0.72 + r * 0.5 + seed * 0.13) * Math.cos(k * 0.31 - r * 0.4);
        const energy = Math.max(
          0,
          Math.min(1, timeEnv * envAtk * hiDamp * ripple * cutMask * (1 + eqTilt) * (mix / 50 + 0.35) * (on && !rev.bypass ? 1 : 0.25))
        );
        if (energy > maxEnergy) maxEnergy = energy;
        const px = baseX + xNorm * spanW;
        const py = baseY - energy * (h * 0.36);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.lineTo(baseX + spanW, baseY + 12);
      ctx.lineTo(baseX, baseY + 12);
      ctx.closePath();
      ctx.fillStyle = 'rgba(14,14,16,0.78)';
      ctx.fill();
      ctx.strokeStyle = heatColor(maxEnergy * 0.95);
      ctx.lineWidth = r % 2 === 0 ? 1.55 : 0.95;
      ctx.stroke();
    }

    // Orange axis guides matching IQ Series style
    ctx.strokeStyle = 'rgba(245,154,35,0.65)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(28, h - 22);
    ctx.lineTo(28 + w * 0.68, h - 22);
    ctx.moveTo(28, h - 22);
    ctx.lineTo(28 + w * 0.24, h - 22 - h * 0.42);
    ctx.stroke();

    ctx.fillStyle = '#f59a23';
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    ctx.fillText('20 Hz', 26, h - 8);
    ctx.fillText('1 kHz', 28 + w * 0.3, h - 8);
    ctx.fillText('20 kHz', 28 + w * 0.61, h - 8);
    ctx.fillText(`TAIL ${decay.toFixed(2)}s`, w - 82, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillText(`PRE ${Math.round(preDelay)}ms · IR ${rev.irLen.toFixed(2)}s`, 12, 16);
  }, [decay, preDelay, mix, size, on, rev]);

  const handleToggleAB = (target: 'A' | 'B') => {
    if (target === rev.ab) return;
    const curSnap: ReverbSnap = {
      decay,
      pre: preDelay,
      mix,
      size,
      irId: rev.irId,
      irName: rev.irName,
      irLen: rev.irLen,
      slotDb: [...rev.slotDb],
      slotOn: [...rev.slotOn],
    };
    const nextSnap = target === 'A' ? rev.snapA : rev.snapB;
    onChangeRev({
      ab: target,
      ...(rev.ab === 'A' ? { snapA: curSnap } : { snapB: curSnap }),
      ...(nextSnap
        ? {
            irId: nextSnap.irId,
            irName: nextSnap.irName,
            irLen: nextSnap.irLen,
            slotDb: [...nextSnap.slotDb],
            slotOn: [...nextSnap.slotOn],
          }
        : {}),
    });
    if (nextSnap) {
      onChangeParams({
        decay: nextSnap.decay,
        preDelay: nextSnap.pre,
        mix: nextSnap.mix,
        size: nextSnap.size,
      });
    }
    onNotify(`Chuyển Compare sang ${target}`);
  };

  const applyIr = (ir: IrItem) => {
    onChangeRev({
      irId: ir.id,
      irName: ir.name,
      irCat: ir.cat,
      irLen: ir.len,
      irType: ir.type,
      damp: ir.damp,
    });
    onChangeParams({
      decay: Math.max(0.2, Math.min(8, ir.len)),
      size: ir.size,
      preDelay: ir.pre,
    });
    onNotify(`Đã nạp IR: ${ir.name} (${ir.len.toFixed(2)}s)`);
  };

  const renderModuleDrawer = () => {
    switch (rev.module) {
      case 'Reverb Time':
        return (
          <>
            <ModSlider label="Decay Time" value={decay} min={0.2} max={8} step={0.05} unit="s" dec={2} onChange={(v) => onChangeParams({ decay: v })} />
            <ModSlider label="Room Size" value={size} min={10} max={100} unit="%" onChange={(v) => onChangeParams({ size: v })} />
            <ModSlider label="Pre-Delay" value={preDelay} min={0} max={200} unit="ms" onChange={(v) => onChangeParams({ preDelay: v })} />
            <ModSlider label="Damping" value={rev.damp} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ damp: v })} />
          </>
        );
      case 'EQ':
        return (
          <>
            <ModSlider label="Low Shelf" value={rev.eqLow} min={-15} max={15} step={0.5} unit="dB" dec={1} onChange={(v) => onChangeRev({ eqLow: v })} />
            <ModSlider label="Mid" value={rev.eqMid} min={-15} max={15} step={0.5} unit="dB" dec={1} onChange={(v) => onChangeRev({ eqMid: v })} />
            <ModSlider label="High Shelf" value={rev.eqHigh} min={-15} max={15} step={0.5} unit="dB" dec={1} onChange={(v) => onChangeRev({ eqHigh: v })} />
            <ModSlider label="Low Cut" value={rev.lowCut} min={20} max={500} step={5} unit="Hz" onChange={(v) => onChangeRev({ lowCut: v })} />
            <ModSlider label="High Cut" value={rev.highCut} min={2000} max={16000} step={100} unit="Hz" onChange={(v) => onChangeRev({ highCut: v })} />
            <ModSlider label="Damping" value={rev.damp} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ damp: v })} />
          </>
        );
      case 'IR Envelope':
        return (
          <>
            <ModSlider label="Attack" value={rev.envAttack} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ envAttack: v })} />
            <ModSlider label="Hold" value={rev.envHold} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ envHold: v })} />
            <ModSlider label="Decay Shape" value={rev.envDecay} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ envDecay: v })} />
          </>
        );
      case 'IR Cut':
        return (
          <>
            <ModSlider label="Cut Start" value={rev.cutStart} min={0} max={60} unit="%" onChange={(v) => onChangeRev({ cutStart: v })} />
            <ModSlider label="Cut End" value={rev.cutEnd} min={30} max={100} unit="%" onChange={(v) => onChangeRev({ cutEnd: v })} />
            <ModSlider label="Predelay" value={preDelay} min={0} max={200} unit="ms" onChange={(v) => onChangeParams({ preDelay: v })} />
          </>
        );
      case 'Modulation':
        return (
          <>
            <ModSlider label="Mod Rate" value={rev.modRate} min={0.1} max={8} step={0.05} unit="Hz" dec={2} onChange={(v) => onChangeRev({ modRate: v })} />
            <ModSlider label="Mod Depth" value={rev.modDepth} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ modDepth: v })} />
          </>
        );
      case 'Positioner':
        return (
          <>
            <ModSlider label="Pan L/R" value={rev.posPan} min={-100} max={100} unit="" onChange={(v) => onChangeRev({ posPan: v })} />
            <ModSlider label="Width" value={rev.posWidth} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ posWidth: v })} />
            <ModSlider label="Predelay" value={preDelay} min={0} max={200} unit="ms" onChange={(v) => onChangeParams({ preDelay: v })} />
          </>
        );
      case 'Saturator':
        return (
          <>
            <ModSlider label="Drive" value={rev.sat} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ sat: v })} />
            <ModSlider label="Tone" value={rev.satTone} min={800} max={16000} step={100} unit="Hz" onChange={(v) => onChangeRev({ satTone: v })} />
          </>
        );
      case 'Compressor':
        return (
          <>
            <ModSlider label="Threshold" value={rev.compThr} min={-48} max={0} step={0.5} unit="dB" dec={1} onChange={(v) => onChangeRev({ compThr: v })} />
            <ModSlider label="Ratio" value={rev.compRatio} min={1} max={20} step={0.5} unit=":1" dec={1} onChange={(v) => onChangeRev({ compRatio: v })} />
          </>
        );
      case 'Gate':
        return (
          <>
            <ModSlider label="Gate Thresh" value={rev.gateThr} min={-60} max={0} step={0.5} unit="dB" dec={1} onChange={(v) => onChangeRev({ gateThr: v })} />
            <ModSlider label="Gate Range" value={rev.gateRange} min={0} max={60} unit="dB" onChange={(v) => onChangeRev({ gateRange: v })} />
          </>
        );
      default:
        return (
          <>
            <ModSlider label="Direct" value={rev.dir} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ dir: v })} />
            <ModSlider label="Early" value={rev.early} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ early: v })} />
            <ModSlider label="Tail" value={rev.tail} min={0} max={100} unit="%" onChange={(v) => onChangeRev({ tail: v })} />
          </>
        );
    }
  };

  return (
    <div className="rounded-lg border border-black/70 bg-[#1c1c1e] text-[#e5e5e7] overflow-hidden flex flex-col select-none">
      <input
        ref={fileRef}
        type="file"
        accept="audio/*,.wav,.mp3,.flac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onChangeRev({ irName: f.name.replace(/\.[^.]+$/, '').slice(0, 32), irCat: 'User', irType: 'Real' });
            onLoadIrFile?.(f);
            onNotify(`Đã nạp file IR: ${f.name}`);
          }
          e.target.value = '';
        }}
      />

      {/* Top Studio Bar */}
      <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 bg-[#2a2a2d] border-b border-black/60 text-[11px]">
        <span className="font-display font-black tracking-wider text-white">
          IQ SERIES <span className="text-[#f59a23]">Reverb V2</span>
        </span>
        <button
          type="button"
          onClick={() => onChangeRev({ bypass: !rev.bypass })}
          className={`px-2 py-0.5 border text-[10px] font-bold cursor-pointer ${
            rev.bypass ? 'border-[#f59a23] bg-[#f59a23] text-black' : 'border-[#555] bg-[#333336] text-white/80'
          }`}
        >
          BYPASS
        </button>
        <span className="flex items-center">
          {(['A', 'B'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={rev.ab === k}
              onClick={() => handleToggleAB(k)}
              className="min-w-[24px] border px-1.5 py-0.5 text-[10px] font-bold cursor-pointer"
              style={
                rev.ab === k
                  ? { background: '#e8e8ea', borderColor: '#e8e8ea', color: '#000' }
                  : { background: '#2b2b2d', borderColor: '#555', color: '#bbb' }
              }
            >
              {k}
            </button>
          ))}
        </span>
        <span className="min-w-0 flex-1 truncate text-center font-bold text-[#f59a23]">
          {rev.irName} · {title}
        </span>
        <button
          type="button"
          onClick={() => {
            onChangeRev({ irId: 'dried', irName: 'Dried', irCat: 'Ambi', irLen: 0.36 });
            onNotify('Đã xoá IR về mặc định (Dried)');
          }}
          className="text-white/70 hover:text-white cursor-pointer"
        >
          Clear IR
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1 text-white/85 hover:text-white cursor-pointer"
        >
          <FolderOpen className="w-3 h-3" /> Load IR
        </button>
        <button
          type="button"
          onClick={() => setShowBrowser((b) => !b)}
          className="text-white/70 hover:text-white cursor-pointer"
        >
          {showBrowser ? 'Hide Browser' : 'Show Browser'}
        </button>
        <button
          type="button"
          onClick={onOpenPicker}
          className="flex items-center gap-0.5 border px-1.5 py-0.5 font-bold cursor-pointer"
          style={{ borderColor: accent, color: accent }}
        >
          FX{rackIndex + 1}·{slotIndex + 1} <ChevronDown className="w-3 h-3" />
        </button>
      </div>

      {/* Parallel Slot Row: In + 7 Slots + Wet Mix */}
      <div className="flex items-stretch gap-2 px-2 py-1.5 bg-[#202023] border-b border-black/60 overflow-x-auto">
        <div className="shrink-0 flex items-center gap-1.5 pr-1 border-r border-white/10">
          <IqKnob
            label="In"
            value={rev.inDb}
            min={-24}
            max={12}
            defaultValue={0}
            display={rev.inDb > 0 ? `+${rev.inDb.toFixed(1)}` : rev.inDb.toFixed(1)}
            unit="dB"
            size={42}
            onChange={(v) => onChangeRev({ inDb: v })}
          />
        </div>

        <div className="grid flex-1 grid-cols-7 gap-1 min-w-[440px]">
          {SLOT_NAMES.map((name, i) => {
            const active = rev.slotOn[i];
            const db = rev.slotDb[i];
            return (
              <div
                key={name}
                className="border px-1 py-1 text-center flex flex-col justify-between"
                style={{
                  borderColor: active ? '#5c4b34' : '#3f3f42',
                  background: active ? '#282520' : '#232325',
                  opacity: active ? 1 : 0.65,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    const slotOn = [...rev.slotOn];
                    slotOn[i] = !slotOn[i];
                    onChangeRev({ slotOn });
                  }}
                  className="flex items-center justify-center gap-1 text-[9.5px] font-bold text-white/85 cursor-pointer"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: active ? '#f59a23' : '#555' }}
                  />
                  <span className="truncate">{name}</span>
                </button>
                <div
                  className="fader-drag mt-1 py-0.5 font-mono-tech text-[10px] font-bold text-[#f59a23] bg-black/45 rounded border border-white/10"
                  title="Kéo lên/xuống chỉnh dB · nhấp đúp về 0.0 dB"
                  onDoubleClick={() => {
                    const slotDb = [...rev.slotDb];
                    slotDb[i] = 0;
                    onChangeRev({ slotDb });
                  }}
                  onPointerDown={(e) => {
                    const el = e.currentTarget;
                    el.setPointerCapture(e.pointerId);
                    const startY = e.clientY;
                    const startDb = db;
                    const onMove = (ev: PointerEvent) => {
                      const next = Math.max(-36, Math.min(6, startDb + ((startY - ev.clientY) / 100) * 42));
                      const slotDb = [...rev.slotDb];
                      slotDb[i] = Number(next.toFixed(1));
                      onChangeRev({ slotDb });
                    };
                    const onUp = () => {
                      window.removeEventListener('pointermove', onMove);
                      window.removeEventListener('pointerup', onUp);
                    };
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                  }}
                >
                  {db > 0 ? `+${db.toFixed(1)}` : db.toFixed(1)}
                </div>
              </div>
            );
          })}
        </div>

        <div className="shrink-0 flex items-center pl-1 border-l border-white/10">
          <IqKnob
            label="Wet Mix"
            value={mix}
            min={0}
            max={100}
            defaultValue={36}
            display={`${Math.round(mix)}`}
            unit="%"
            size={42}
            onChange={(v) => onChangeParams({ mix: v })}
          />
        </div>
      </div>

      {/* Main 3-Column Body */}
      <div className={`grid grid-cols-1 ${showBrowser ? 'lg:grid-cols-[190px_minmax(0,1fr)_250px]' : 'lg:grid-cols-[190px_minmax(0,1fr)]'} gap-0 min-h-[192px]`}>
        {/* Left: Primary Knobs & Quick Buttons */}
        <div className="p-2 bg-[#232326] border-b lg:border-b-0 lg:border-r border-black/60 flex flex-col justify-between gap-1.5">
          <div className="flex flex-col items-center">
            <IqKnob
              label="Reverb Time"
              value={decay}
              min={0.2}
              max={8}
              defaultValue={2.1}
              display={`${Math.round((decay / 8) * 100)}`}
              unit={`${decay.toFixed(2)}s`}
              size={78}
              onChange={(v) => onChangeParams({ decay: v })}
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <IqKnob
              label="Size"
              value={size}
              min={10}
              max={100}
              defaultValue={60}
              display={`${Math.round(size)}`}
              unit="%"
              size={48}
              onChange={(v) => onChangeParams({ size: v })}
            />
            <IqKnob
              label="Predelay"
              value={preDelay}
              min={0}
              max={200}
              defaultValue={18}
              display={`${Math.round(preDelay)}`}
              unit="ms"
              size={48}
              onChange={(v) => onChangeParams({ preDelay: v })}
            />
          </div>
          <div className="text-[9.5px] font-mono-tech text-white/70 bg-black/35 rounded px-2 py-1 flex justify-between">
            <span>IR: {rev.irLen.toFixed(2)}s</span>
            <span>RT60: {decay.toFixed(2)}s</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={onReset}
              className="flex items-center justify-center gap-0.5 py-1 rounded border border-white/15 bg-[#333336] text-[9.5px] font-bold hover:bg-[#3f3f44] cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" /> RST
            </button>
            <button
              type="button"
              onClick={onToggleOn}
              className={`py-1 rounded border text-[9.5px] font-black cursor-pointer ${
                on ? 'border-[#32d583] bg-[#32d583] text-black' : 'border-white/15 bg-[#333336] text-white/65'
              }`}
            >
              {on ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={onToggleSolo}
              className={`py-1 rounded border text-[9.5px] font-black cursor-pointer ${
                solo ? 'border-[#f5b53f] bg-[#f5b53f] text-black' : 'border-white/15 bg-[#333336] text-white/65'
              }`}
            >
              SOLO
            </button>
          </div>
        </div>

        {/* Center: 3D Waterfall Tail Spectrum Canvas */}
        <div className="relative bg-[#0e0e10] flex flex-col h-[176px] lg:h-[196px]">
          <canvas ref={canvasRef} className="w-full h-full flex-1 block" />
        </div>

        {/* Right: Collapsible IR Browser */}
        {showBrowser && (
          <aside className="bg-[#262628] border-t lg:border-t-0 lg:border-l border-black/60 flex flex-col text-[10.5px] max-h-[196px]">
            <div className="flex items-center gap-1 px-2 pt-1.5 border-b border-black/60">
              {(['IR', 'AlgoVerb', 'Global'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setBrowserTab(t)}
                  className={`px-2 py-1 rounded-t text-[10px] font-bold cursor-pointer ${
                    browserTab === t ? 'bg-[#333336] text-[#f59a23]' : 'text-white/60 hover:text-white'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="p-1.5 border-b border-black/50 flex items-center gap-1">
              <div className="relative flex-1">
                <Search className="w-3 h-3 text-white/40 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm IR..."
                  className="w-full bg-[#18181a] border border-white/10 rounded pl-6 pr-2 py-1 text-[10px] text-white outline-none focus:border-[#f59a23]"
                />
              </div>
              <select
                value={selCat}
                onChange={(e) => setSelCat(e.target.value)}
                className="bg-[#18181a] border border-white/10 rounded px-1.5 py-1 text-[10px] text-white outline-none"
              >
                <option value="All">All (32)</option>
                {IR_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-white/5">
              {filteredIrs.map((ir) => {
                const active = rev.irId === ir.id;
                return (
                  <button
                    key={ir.id}
                    type="button"
                    onClick={() => applyIr(ir)}
                    className={`w-full px-2 py-1 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-white/5 ${
                      active ? 'bg-[#f59a23]/20 text-[#f59a23]' : 'text-white/80'
                    }`}
                  >
                    <span className="truncate font-semibold">{ir.name}</span>
                    <span className="shrink-0 font-mono-tech text-[9px] text-white/50">
                      {ir.cat} · {ir.len.toFixed(2)}s
                    </span>
                  </button>
                );
              })}
              {filteredIrs.length === 0 && (
                <div className="py-6 text-center text-[10px] text-white/45">Không tìm thấy IR khớp</div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom 10-Module Bar */}
      <div className="grid grid-cols-5 md:grid-cols-10 bg-[#2a2a2d] border-t border-black/60">
        {MODULES.map((m) => {
          const active = rev.module === m.id;
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChangeRev({ module: m.id })}
              className="border-r border-black/50 last:border-r-0 px-0.5 py-1 text-center hover:bg-white/[0.04] cursor-pointer"
            >
              <span
                className="block truncate text-[9px] font-semibold leading-tight"
                style={{ color: active ? '#fff' : '#b9b9bd' }}
              >
                {m.id}
              </span>
              <svg viewBox="0 0 24 24" className="mx-auto mt-0.5 h-[18px] w-[26px]" aria-hidden="true">
                <path d={m.icon} fill="none" stroke={active ? '#f59a23' : '#8a8a8e'} strokeWidth="1.7" strokeLinejoin="round" />
              </svg>
            </button>
          );
        })}
      </div>

      {/* Expandable Active Module Drawer */}
      <div className="p-2 bg-[#171719] border-t border-black/60 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {renderModuleDrawer()}
      </div>
    </div>
  );
}
