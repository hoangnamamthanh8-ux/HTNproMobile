import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { audioEngine } from '../utils/audioEngine';

export type StripIconKey =
  | 'kick'
  | 'snare'
  | 'hihat'
  | 'tom'
  | 'overhead'
  | 'bass'
  | 'guitar'
  | 'keyboard'
  | 'vocal'
  | 'mic'
  | 'fx'
  | 'wave'
  | 'speaker'
  | 'master'
  | 'aux'
  | 'usb';

export interface NotchCut {
  id: number;
  freq: number;
  gain: number;
}

export interface BayChannel {
  id: string;
  name: string;
  sub: string;
  color: string;
  icon: StripIconKey;
  source: string;
  srcCh: number; // 0 = NONE, 1..32
  autoFb: boolean;
  db: number; // -60 .. +10
  gain: number; // 0 .. 60
  pan: number; // -50 .. +50
  phantom: boolean;
  cmp: boolean;
  gate: boolean;
  select: boolean;
  solo: boolean;
  mute: boolean;
  link: boolean;
  hpfOn: boolean;
  hpfFreq: number;
  eq: [number, number, number, number];
  eqFreq: [number, number, number, number];
  eqQ: [number, number, number, number];
  gateTh: number;
  compTh: number;
  compRatio: number;
  compAtk: number;
  compRel: number;
  fxSends: [number, number]; // dB sent to FX1, FX2
  fxDecay: number; // FX1 seconds
  fxTime: number; // FX2 ms
  fxFeedback: number; // FX2 %
  xFreq: number;
  slope: 12 | 24 | 48;
  delay: number;
  limiter: number;
  cuts: NotchCut[];
}

export interface BusState {
  label: string;
  level: number; // -60..+10
  trim: number; // -60..+10 (AUX send trim after BUS)
  on: boolean;
  pre: boolean;
  linked: boolean;
  pan: number; // -50..+50
}

export const INPUT_COUNT = 20; // CH01..CH18 (0..17) + USB L (18) + USB R (19)
export const FX1_IDX = 20;
export const FX2_IDX = 21;
export const LOW_IDX = 22;
export const MID_IDX = 23;
export const HIGH_IDX = 24;
export const MASTER_IDX = 25;
export const TOTAL_STRIPS = 26;
export const BUS_COUNT = 6;
export const MTX_COUNT = 4;

export const EQ_BANDS = [
  { label: 'LOW', defFreq: 100, color: '#0284c7' },
  { label: 'LMID', defFreq: 400, color: '#0d9488' },
  { label: 'HMID', defFreq: 2500, color: '#d97706' },
  { label: 'HIGH', defFreq: 10000, color: '#db2777' },
] as const;

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function fmtDb(db: number): string {
  if (db <= -59.5) return '-∞';
  const r = Math.round(db * 10) / 10;
  return `${r > 0 ? '+' : ''}${r.toFixed(1)}`;
}

export function fmtDbShort(db: number): string {
  if (db <= -59.5) return '-∞';
  return `${db > 0 ? '+' : ''}${Math.round(db)}`;
}

export function fmtHz(f: number): string {
  if (f >= 1000) {
    return `${(f / 1000).toFixed(f >= 10000 ? 1 : 2).replace(/\.0$/, '')}k`;
  }
  return `${Math.round(f)}`;
}

export function fmtPan(pan: number): string {
  if (Math.abs(pan) <= 2) return 'C';
  return pan < 0 ? `L${Math.round(Math.abs(pan))}` : `R${Math.round(pan)}`;
}

export function freqToLogPos(freq: number, min = 30, max = 16000): number {
  return clamp((Math.log(freq / min) / Math.log(max / min)) * 100, 0, 100);
}

export function logPosToFreq(pos: number, min = 30, max = 16000): number {
  return Math.round(min * Math.pow(max / min, clamp(pos, 0, 100) / 100));
}

export function freqToX(f: number, w: number): number {
  return (Math.log(clamp(f, 30, 16000) / 30) / Math.log(16000 / 30)) * w;
}

export function xToFreq(x: number, w: number): number {
  return 30 * Math.pow(16000 / 30, clamp(x / w, 0, 1));
}

interface ChannelDspDrawerProps {
  ch: BayChannel;
  index: number;
  titleTag: string;
  lowCutFreq: number;
  highCutFreq: number;
  buses: BusState[];
  sendsRow: number[];
  engineEnabled: boolean;
  scanning: boolean;
  scanMsg: string;
  tapBpm: number | null;
  onPatch: (patch: Partial<BayChannel>) => void;
  onBusSend: (busIdx: number, db: number) => void;
  onToggleScan: () => void;
  onScanNow: () => void;
  onTapTempo: () => void;
  onOpenEdit: () => void;
  onClose: () => void;
}

function ParamSlider({
  label,
  value,
  min,
  max,
  step = 1,
  display,
  color,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display: string;
  color: string;
  onChange: (val: number) => void;
}) {
  return (
    <label className="block min-w-0">
      <span className="flex items-baseline justify-between gap-1 font-mono text-[9px] font-extrabold tracking-wide text-[#4b5056]">
        <span className="truncate">{label}</span>
        <span style={{ color }}>{display}</span>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ accentColor: color }}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full"
      />
    </label>
  );
}

export function ChannelDspDrawer({
  ch,
  index,
  titleTag,
  lowCutFreq,
  highCutFreq,
  buses,
  sendsRow,
  engineEnabled,
  scanning,
  scanMsg,
  tapBpm,
  onPatch,
  onBusSend,
  onToggleScan,
  onScanNow,
  onTapTempo,
  onOpenEdit,
  onClose,
}: ChannelDspDrawerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number>(0);

  const isInput = index >= 0 && index < INPUT_COUNT;
  const isFx = index === FX1_IDX || index === FX2_IDX;
  const isDrive = index === LOW_IDX || index === MID_IDX || index === HIGH_IDX;
  const isMaster = index === MASTER_IDX;

  const driveNote =
    index === LOW_IDX
      ? `Lowpass tại ${Math.round(lowCutFreq)}Hz — điểm cắt LOW/MID, MID nhận phần trên điểm này.`
      : index === MID_IDX
        ? `Bandpass ${Math.round(lowCutFreq)}Hz – ${Math.round(highCutFreq)}Hz: highpass theo LOW/MID, lowpass theo MID/HIGH.`
        : index === HIGH_IDX
          ? `Highpass tại ${Math.round(highCutFreq)}Hz — điểm cắt MID/HIGH dùng chung với DRIVE MID.`
          : '';

  // Real-time Canvas RTA + EQ / 3-Way Crossover Curve
  useEffect(() => {
    const chRef = ch;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const W = canvas.clientWidth;
        const H = canvas.clientHeight;
        if (W > 0 && H > 0) {
          if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
            canvas.width = Math.round(W * dpr);
            canvas.height = Math.round(H * dpr);
          }
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.fillStyle = '#101214';
            ctx.fillRect(0, 0, W, H);

            // Grid lines & labels
            ctx.strokeStyle = 'rgba(255,255,255,0.14)';
            ctx.fillStyle = 'rgba(255,255,255,0.6)';
            ctx.font = '8px monospace';
            const freqs = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
            for (const f of freqs) {
              const x = freqToX(f, W);
              ctx.beginPath();
              ctx.moveTo(x, 0);
              ctx.lineTo(x, H);
              ctx.stroke();
              ctx.fillText(fmtHz(f), x + 2, H - 3);
            }

            // 0dB centerline
            ctx.strokeStyle = 'rgba(148,163,184,0.35)';
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(0, H / 2);
            ctx.lineTo(W, H / 2);
            ctx.stroke();
            ctx.setLineDash([]);

            // Live RTA bars from real audioEngine FFT
            const bands = engineEnabled ? audioEngine.sampleLogBands(64, 30, 16000, 'hybrid') : null;
            if (bands) {
              const bw = W / bands.length;
              ctx.fillStyle = 'rgba(34,197,94,0.38)';
              for (let i = 0; i < bands.length; i++) {
                const norm = clamp((bands[i] + 95) / 85, 0.02, 0.98);
                const bh = norm * (H - 12);
                ctx.fillRect(i * bw + 0.5, H - bh - 2, Math.max(1.5, bw - 1), bh);
              }
            } else {
              ctx.fillStyle = 'rgba(148,163,184,0.55)';
              ctx.font = 'bold 10px monospace';
              ctx.fillText('RTA: chưa có tín hiệu vào', 10, 16);
            }

            // Curve overlay: Crossover for DRIVE, EQ + HPF + Notches for others
            ctx.beginPath();
            ctx.lineWidth = 2.2;
            if (isDrive) {
              ctx.strokeStyle = '#fb923c';
              for (let x = 0; x <= W; x += 3) {
                const f = xToFreq(x, W);
                let att = 0;
                const slopeFactor = chRef.slope / 6;
                if (index === LOW_IDX) {
                  if (f > lowCutFreq) att = slopeFactor * 3 * Math.log2(f / lowCutFreq);
                } else if (index === HIGH_IDX) {
                  if (f < highCutFreq) att = slopeFactor * 3 * Math.log2(highCutFreq / f);
                } else {
                  if (f < lowCutFreq) att += slopeFactor * 3 * Math.log2(lowCutFreq / f);
                  if (f > highCutFreq) att += slopeFactor * 3 * Math.log2(f / highCutFreq);
                }
                const y = clamp(18 + att * 2.1, 10, H - 10);
                if (x === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();

              // Crossover markers
              ctx.strokeStyle = 'rgba(251,146,60,0.6)';
              ctx.setLineDash([4, 3]);
              if (index === LOW_IDX || index === MID_IDX) {
                const x1 = freqToX(lowCutFreq, W);
                ctx.beginPath();
                ctx.moveTo(x1, 0);
                ctx.lineTo(x1, H);
                ctx.stroke();
              }
              if (index === MID_IDX || index === HIGH_IDX) {
                const x2 = freqToX(highCutFreq, W);
                ctx.beginPath();
                ctx.moveTo(x2, 0);
                ctx.lineTo(x2, H);
                ctx.stroke();
              }
              ctx.setLineDash([]);
            } else {
              ctx.strokeStyle = '#38bdf8';
              for (let x = 0; x <= W; x += 3) {
                const f = xToFreq(x, W);
                let g = 0;
                if (chRef.hpfOn && f < chRef.hpfFreq) {
                  g -= 18 * Math.log2(chRef.hpfFreq / f);
                }
                chRef.eq.forEach((gain, bi) => {
                  const fc = chRef.eqFreq[bi] ?? EQ_BANDS[bi].defFreq;
                  const q = chRef.eqQ[bi] ?? 1.0;
                  const oct = Math.log2(f / fc) * q;
                  g += gain * Math.exp(-oct * oct * 1.4);
                });
                chRef.cuts.forEach((c) => {
                  const oct = Math.log2(f / c.freq) * 4.2;
                  g += c.gain * Math.exp(-oct * oct * 2.2);
                });
                const y = clamp(H / 2 - g * 2.1, 6, H - 6);
                if (x === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();

              // Red notch dots
              chRef.cuts.forEach((c) => {
                const cx = freqToX(c.freq, W);
                const cy = clamp(H / 2 - c.gain * 2.1, 8, H - 8);
                ctx.beginPath();
                ctx.fillStyle = '#ef4444';
                ctx.arc(cx, cy, 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 1;
                ctx.stroke();
              });
            }
          }
        }
      }
      rafRef.current = window.requestAnimationFrame(render);
    };
    rafRef.current = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafRef.current);
  }, [ch, index, isDrive, lowCutFreq, highCutFreq, engineEnabled]);

  return (
    <div
      className="htn-alu fixed inset-x-0 bottom-0 z-40 max-h-[64dvh] overflow-y-auto border-t-2 pb-3 text-[#1c1f22]"
      style={{ borderColor: ch.color, boxShadow: '0 -8px 32px rgba(0,0,0,0.48)' }}
      role="dialog"
      aria-label={`DSP ${ch.name}`}
    >
      {/* Sticky Header */}
      <div className="htn-alu sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-[#8f959c] px-3 py-1.5">
        <span className="truncate text-[13px] font-black tracking-wide">
          {titleTag} · <span style={{ color: ch.color }}>{ch.name}</span>
        </span>
        <span className="hidden font-mono text-[9px] font-bold text-[#5b6167] sm:inline">
          {isDrive
            ? 'DRIVE 3 WAY · CROSSOVER LINKWITZ-RILEY'
            : isFx
              ? index === FX1_IDX
                ? 'FX1 HALL REVERB · FX RETURN THẬT'
                : 'FX2 STEREO DELAY · FX RETURN THẬT'
              : isMaster
                ? 'MAIN OUT · 4-BAND EQ · AUTO FEEDBACK'
                : 'GAIN → HPF → 4-BAND EQ → GATE → COMP → SENDS → FADER'}
        </span>
        <button
          type="button"
          onClick={onOpenEdit}
          className="ml-auto rounded border border-[#8f959c] bg-[#f4f5f6] px-2.5 py-1 font-mono text-[9.5px] font-black text-[#1c1f22] hover:bg-white cursor-pointer"
        >
          TÊN / MÀU / NGUỒN
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng panel hiệu chỉnh"
          className="rounded border border-[#8f959c] bg-[#f4f5f6] p-1 hover:bg-white cursor-pointer"
        >
          <X size={15} />
        </button>
      </div>

      <div className="grid gap-3 px-3 pt-2.5 lg:grid-cols-[minmax(280px,1fr)_2.1fr]">
        {/* Left Column: Real-Time Canvas RTA + Auto Feedback + Quick Preamp */}
        <div className="space-y-2">
          <div className="overflow-hidden rounded-md border border-black bg-[#101214] p-1">
            <div className="mb-1 flex items-center justify-between px-1 font-mono text-[8.5px] font-bold text-slate-300">
              <span>
                {isDrive
                  ? `CROSSOVER ${ch.name} (${ch.slope} dB/oct)`
                  : `RTA phổ tín hiệu thật — ${ch.name}`}
              </span>
              <span className="text-sky-300">
                {isDrive
                  ? index === MID_IDX
                    ? `${fmtHz(lowCutFreq)}–${fmtHz(highCutFreq)}Hz`
                    : `${fmtHz(index === LOW_IDX ? lowCutFreq : highCutFreq)}Hz`
                  : ch.hpfOn
                    ? `HPF ${ch.hpfFreq}Hz`
                    : 'HPF OFF'}
              </span>
            </div>
            <canvas ref={canvasRef} className="block h-[98px] w-full rounded-sm" />
          </div>

          {driveNote && (
            <div className="rounded-md border border-orange-400 bg-orange-50 px-2.5 py-1.5 font-mono text-[9.5px] font-bold leading-snug text-orange-900">
              {driveNote}
            </div>
          )}

          {(isInput || isMaster) && (
            <div className="rounded-md border border-red-400 bg-red-50 px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[9.5px] font-black tracking-widest text-red-700">
                  AUTO FEEDBACK
                </span>
                <button
                  type="button"
                  onClick={onToggleScan}
                  className="rounded border px-2 py-0.5 font-mono text-[9px] font-black cursor-pointer"
                  style={{
                    borderColor: scanning ? '#991b1b' : '#dc2626',
                    backgroundColor: scanning ? '#dc2626' : '#ffffff',
                    color: scanning ? '#ffffff' : '#b91c1c',
                  }}
                >
                  {scanning ? 'ĐANG QUÉT' : 'BẬT QUÉT'}
                </button>
                <button
                  type="button"
                  onClick={onScanNow}
                  className="rounded border border-red-500 bg-red-600 px-2 py-0.5 font-mono text-[9px] font-black text-white hover:bg-red-700 cursor-pointer"
                >
                  QUÉT NGAY
                </button>
                <button
                  type="button"
                  onClick={() => onPatch({ hpfOn: !ch.hpfOn })}
                  className="ml-auto rounded border px-2 py-0.5 font-mono text-[9px] font-black cursor-pointer"
                  style={{
                    borderColor: ch.hpfOn ? '#0369a1' : '#8f959c',
                    backgroundColor: ch.hpfOn ? '#0369a1' : '#f4f5f6',
                    color: ch.hpfOn ? '#fff' : '#4b5056',
                  }}
                >
                  HPF {ch.hpfOn ? 'ON' : 'OFF'}
                </button>
              </div>
              {scanMsg && <div className="mt-1 font-mono text-[9px] font-bold text-red-700">{scanMsg}</div>}
              {ch.cuts.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {ch.cuts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onPatch({ cuts: ch.cuts.filter((x) => x.id !== c.id) })}
                      className="rounded border border-red-400 bg-white px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      NOTCH {fmtHz(c.freq)}Hz {c.gain}dB ×
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {isInput && (
            <div className="grid grid-cols-2 gap-2 rounded-md border border-[#9aa1a8] bg-white/80 p-2">
              <ParamSlider
                label="GAIN"
                value={ch.gain}
                min={0}
                max={60}
                display={`+${ch.gain}dB`}
                color={ch.color}
                onChange={(v) => onPatch({ gain: v })}
              />
              <ParamSlider
                label="Tần số HPF"
                value={ch.hpfFreq}
                min={20}
                max={400}
                step={5}
                display={`${ch.hpfFreq}Hz`}
                color="#0369a1"
                onChange={(v) => onPatch({ hpfFreq: v, hpfOn: true })}
              />
              <ParamSlider
                label="PAN"
                value={ch.pan}
                min={-50}
                max={50}
                display={fmtPan(ch.pan)}
                color="#0d9488"
                onChange={(v) => onPatch({ pan: v })}
              />
              <ParamSlider
                label="FADER"
                value={ch.db}
                min={-60}
                max={10}
                step={0.5}
                display={`${fmtDb(ch.db)}dB`}
                color={ch.color}
                onChange={(v) => onPatch({ db: v })}
              />
            </div>
          )}
        </div>

        {/* Right Column: Specific DSP Modules */}
        <div className="space-y-2.5">
          {index === FX1_IDX && (
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2.5">
                <ParamSlider
                  label="REVERB DECAY"
                  value={ch.fxDecay}
                  min={0.4}
                  max={6.0}
                  step={0.1}
                  display={`${ch.fxDecay.toFixed(1)} s`}
                  color="#7e22ce"
                  onChange={(v) => onPatch({ fxDecay: v, sub: `${v.toFixed(1)}s` })}
                />
              </div>
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2.5">
                <ParamSlider
                  label="RETURN LEVEL"
                  value={ch.db}
                  min={-60}
                  max={10}
                  step={0.5}
                  display={`${fmtDb(ch.db)} dB`}
                  color="#7e22ce"
                  onChange={(v) => onPatch({ db: v })}
                />
              </div>
            </div>
          )}

          {index === FX2_IDX && (
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2.5">
                <ParamSlider
                  label="DELAY TIME"
                  value={ch.fxTime}
                  min={80}
                  max={1200}
                  step={5}
                  display={`${ch.fxTime} ms`}
                  color="#9333ea"
                  onChange={(v) => onPatch({ fxTime: v, sub: `${v}ms` })}
                />
              </div>
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2.5">
                <ParamSlider
                  label="FEEDBACK"
                  value={ch.fxFeedback}
                  min={0}
                  max={85}
                  step={1}
                  display={`${ch.fxFeedback}%`}
                  color="#9333ea"
                  onChange={(v) => onPatch({ fxFeedback: v })}
                />
              </div>
              <button
                type="button"
                onClick={onTapTempo}
                className="rounded-md border border-purple-700 bg-purple-600 px-3 py-2 font-mono text-[11px] font-black text-white hover:bg-purple-700 cursor-pointer"
              >
                TAP TEMPO{tapBpm ? ` · ${tapBpm} BPM` : ''}
              </button>
            </div>
          )}

          {isDrive && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <ParamSlider
                  label={index === LOW_IDX ? 'CẮT LOW/MID' : 'CẮT MID/HIGH'}
                  value={ch.xFreq}
                  min={index === LOW_IDX ? 40 : 250}
                  max={index === LOW_IDX ? 1000 : 8000}
                  step={10}
                  display={`${fmtHz(ch.xFreq)}Hz`}
                  color="#ea580c"
                  onChange={(v) => onPatch({ xFreq: v })}
                />
              </div>
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <div className="mb-1 font-mono text-[9px] font-black text-[#4b5056]">SLOPE LR</div>
                <div className="flex gap-1">
                  {([12, 24, 48] as const).map((sl) => (
                    <button
                      key={sl}
                      type="button"
                      onClick={() => onPatch({ slope: sl })}
                      className="flex-1 rounded border py-1 font-mono text-[9px] font-black cursor-pointer"
                      style={{
                        borderColor: ch.slope === sl ? '#c2410c' : '#8f959c',
                        backgroundColor: ch.slope === sl ? '#ea580c' : '#fff',
                        color: ch.slope === sl ? '#fff' : '#33383d',
                      }}
                    >
                      {sl}dB
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <ParamSlider
                  label="DELAY"
                  value={ch.delay}
                  min={0}
                  max={50}
                  step={0.1}
                  display={`${ch.delay.toFixed(1)}ms`}
                  color="#0369a1"
                  onChange={(v) => onPatch({ delay: v })}
                />
              </div>
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <ParamSlider
                  label="LIMITER"
                  value={ch.limiter}
                  min={-30}
                  max={0}
                  step={0.5}
                  display={`${ch.limiter}dB`}
                  color="#dc2626"
                  onChange={(v) => onPatch({ limiter: v })}
                />
              </div>
            </div>
          )}

          {/* 4-Band Parametric EQ */}
          {!isFx && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {EQ_BANDS.map((b, bi) => {
                const gain = ch.eq[bi] ?? 0;
                const freq = ch.eqFreq[bi] ?? b.defFreq;
                const qVal = ch.eqQ[bi] ?? 0.9;
                return (
                  <div key={b.label} className="rounded-md border border-[#9aa1a8] bg-[#eef0f2] px-2 py-1.5">
                    <div className="mb-0.5 text-center font-mono text-[9px] font-black tracking-widest" style={{ color: ch.color }}>
                      {b.label}
                    </div>
                    <ParamSlider
                      label="GAIN"
                      value={gain}
                      min={-15}
                      max={15}
                      step={0.5}
                      display={`${gain > 0 ? '+' : ''}${gain.toFixed(1)}dB`}
                      color={ch.color}
                      onChange={(v) => {
                        const nextEq = [...ch.eq] as [number, number, number, number];
                        nextEq[bi] = v;
                        onPatch({ eq: nextEq });
                      }}
                    />
                    <ParamSlider
                      label="FREQ"
                      value={freqToLogPos(freq)}
                      min={0}
                      max={100}
                      step={1}
                      display={`${fmtHz(freq)}Hz`}
                      color="#0369a1"
                      onChange={(pos) => {
                        const nextF = [...ch.eqFreq] as [number, number, number, number];
                        nextF[bi] = logPosToFreq(pos);
                        onPatch({ eqFreq: nextF });
                      }}
                    />
                    <ParamSlider
                      label="Q"
                      value={qVal}
                      min={0.3}
                      max={8.0}
                      step={0.1}
                      display={qVal.toFixed(1)}
                      color="#0d9488"
                      onChange={(v) => {
                        const nextQ = [...ch.eqQ] as [number, number, number, number];
                        nextQ[bi] = v;
                        onPatch({ eqQ: nextQ });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Input Channel: GATE + COMP + SEND BUS 1-6 + SEND FX */}
          {isInput && (
            <div className="grid gap-2 lg:grid-cols-[1.15fr_1.45fr_0.9fr]">
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <div className="mb-1 flex items-center justify-between gap-1 font-mono text-[9px] font-black">
                  <span className="text-amber-700">GATE & COMP</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => onPatch({ gate: !ch.gate })}
                      className="rounded border px-1.5 py-0.5 text-[8px] cursor-pointer"
                      style={{
                        borderColor: ch.gate ? '#15803d' : '#8f959c',
                        backgroundColor: ch.gate ? '#16a34a' : '#f4f5f6',
                        color: ch.gate ? '#fff' : '#4b5056',
                      }}
                    >
                      GATE {ch.gate ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onPatch({ cmp: !ch.cmp })}
                      className="rounded border px-1.5 py-0.5 text-[8px] cursor-pointer"
                      style={{
                        borderColor: ch.cmp ? '#b45309' : '#8f959c',
                        backgroundColor: ch.cmp ? '#d97706' : '#f4f5f6',
                        color: ch.cmp ? '#fff' : '#4b5056',
                      }}
                    >
                      CMP {ch.cmp ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                  <ParamSlider
                    label="GATE TH"
                    value={ch.gateTh}
                    min={-60}
                    max={-10}
                    display={`${ch.gateTh}dB`}
                    color="#15803d"
                    onChange={(v) => onPatch({ gateTh: v, gate: true })}
                  />
                  <ParamSlider
                    label="CMP THR"
                    value={ch.compTh}
                    min={-40}
                    max={0}
                    display={`${ch.compTh}dB`}
                    color="#b45309"
                    onChange={(v) => onPatch({ compTh: v })}
                  />
                  <ParamSlider
                    label="RATIO"
                    value={ch.compRatio}
                    min={1}
                    max={12}
                    step={0.5}
                    display={`${ch.compRatio.toFixed(1)}:1`}
                    color="#b45309"
                    onChange={(v) => onPatch({ compRatio: v })}
                  />
                  <ParamSlider
                    label="ATK/REL"
                    value={ch.compAtk}
                    min={1}
                    max={80}
                    display={`${ch.compAtk}/${ch.compRel}ms`}
                    color="#b45309"
                    onChange={(v) => onPatch({ compAtk: v })}
                  />
                </div>
              </div>

              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <div className="mb-1 font-mono text-[9px] font-black text-teal-700">SEND BUS 1–6</div>
                <div className="grid grid-cols-2 gap-x-2 gap-y-1 sm:grid-cols-3">
                  {buses.map((b, bi) => {
                    const val = sendsRow[bi] ?? -60;
                    return (
                      <ParamSlider
                        key={b.label}
                        label={`${b.label}${b.pre ? ' (PRE)' : ''}`}
                        value={val}
                        min={-60}
                        max={10}
                        step={1}
                        display={fmtDbShort(val)}
                        color={b.on ? '#0d9488' : '#9aa1a8'}
                        onChange={(v) => onBusSend(bi, v)}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <div className="mb-1 font-mono text-[9px] font-black text-purple-700">SEND FX</div>
                <div className="space-y-1.5">
                  {(['FX1 REV', 'FX2 DLY'] as const).map((lbl, fi) => {
                    const val = ch.fxSends[fi] ?? -60;
                    return (
                      <ParamSlider
                        key={lbl}
                        label={lbl}
                        value={val}
                        min={-60}
                        max={10}
                        step={1}
                        display={`${fmtDbShort(val)} dB`}
                        color="#7e22ce"
                        onChange={(v) => {
                          const nextFx: [number, number] = [...ch.fxSends] as [number, number];
                          nextFx[fi] = v;
                          onPatch({ fxSends: nextFx });
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Master Controls */}
          {isMaster && (
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <ParamSlider
                  label="MASTER"
                  value={ch.db}
                  min={-60}
                  max={10}
                  step={0.5}
                  display={`${fmtDb(ch.db)} dB`}
                  color="#dc2626"
                  onChange={(v) => onPatch({ db: v })}
                />
              </div>
              <div className="rounded-md border border-[#9aa1a8] bg-white/85 p-2">
                <ParamSlider
                  label="BALANCE"
                  value={ch.pan}
                  min={-50}
                  max={50}
                  display={fmtPan(ch.pan)}
                  color="#dc2626"
                  onChange={(v) => onPatch({ pan: v })}
                />
              </div>
              <button
                type="button"
                onClick={() => onPatch({ mute: !ch.mute })}
                className={`rounded-md py-2 font-mono text-[10px] font-black cursor-pointer ${
                  ch.mute ? 'htn-mute-active' : 'htn-mute-idle'
                }`}
              >
                {ch.mute ? 'MAIN MUTED' : 'MUTE MAIN'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
