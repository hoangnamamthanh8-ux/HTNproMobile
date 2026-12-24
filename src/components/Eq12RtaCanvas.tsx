import React, { useEffect, useRef, useState } from 'react';
import { Lock, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { NotchFilter } from '../types/console';
import { formatFreq } from '../data/presets';
import { audioEngine } from '../utils/audioEngine';

export const EQ12_FREQS = [
  31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 12000, 16000, 20000,
] as const;

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const MIN_DB = -18;
const MAX_DB = 18;
const EQ_DB_LIMIT = 15;

export function evalEq12Db(freq: number, eqBands: number[], enabled: boolean): number {
  if (!enabled) return 0;
  let total = 0;
  for (let i = 0; i < EQ12_FREQS.length; i++) {
    const g = eqBands[i] ?? 0;
    if (Math.abs(g) < 0.05) continue;
    const oct = Math.log2(Math.max(15, freq) / EQ12_FREQS[i]);
    total += g * Math.exp(-(oct * oct) / (2 * 0.56 * 0.56));
  }
  return Math.max(-18, Math.min(18, total));
}

function evalNotchDb(freq: number, notches: NotchFilter[], bypass: boolean): number {
  if (bypass) return 0;
  let total = 0;
  for (const n of notches) {
    if (!n.active || n.gain >= -0.05) continue;
    const oct = Math.log2(Math.max(15, freq) / Math.max(15, n.freq));
    const bw = 1 / Math.max(1, n.q * 0.28);
    total += n.gain * Math.exp(-(oct * oct) / (2 * bw * bw));
  }
  return Math.max(-24, total);
}

function fToX(freq: number, padL: number, plotW: number, minF = MIN_FREQ, maxF = MAX_FREQ): number {
  const c = Math.max(minF, Math.min(maxF, freq));
  return padL + (Math.log(c / minF) / Math.log(maxF / minF)) * plotW;
}

function xToF(x: number, padL: number, plotW: number, minF = MIN_FREQ, maxF = MAX_FREQ): number {
  const norm = Math.max(0, Math.min(1, (x - padL) / Math.max(1, plotW)));
  return minF * Math.pow(maxF / minF, norm);
}

function dbToY(db: number, padT: number, plotH: number): number {
  const c = Math.max(MIN_DB, Math.min(MAX_DB, db));
  return padT + ((MAX_DB - c) / (MAX_DB - MIN_DB)) * plotH;
}

function yToDb(y: number, padT: number, plotH: number): number {
  const norm = Math.max(0, Math.min(1, (y - padT) / Math.max(1, plotH)));
  return MAX_DB - norm * (MAX_DB - MIN_DB);
}

export interface Eq12RtaCanvasProps {
  eqBands: number[];
  eqEnabled: boolean;
  onToggleEq: () => void;
  onUpdateEqBand: (idx: number, gainDb: number) => void;
  onFlatEq: () => void;
  notches: NotchFilter[];
  selectedNotchId: number;
  bypassNotches: boolean;
  channelNumber: number;
  fixedCount: number;
  opMode: 'SETUP' | 'LIVE';
  audioMode: 'off' | 'mic';
  onSelectNotch: (id: number) => void;
  onOpenNotchPopup: (id: number) => void;
  onUpdateNotch: (id: number, patch: Partial<NotchFilter>) => void;
  onSaveFixedAll: () => void;
  onClearFixed: () => void;
  onLockedToast: () => void;
}

type DragState =
  | { kind: 'eq'; idx: number }
  | { kind: 'notch'; id: number; moved: boolean; startX: number; startY: number }
  | null;

export function Eq12RtaCanvas({
  eqBands,
  eqEnabled,
  onToggleEq,
  onUpdateEqBand,
  onFlatEq,
  notches,
  selectedNotchId,
  bypassNotches,
  channelNumber,
  fixedCount,
  opMode,
  audioMode,
  onSelectNotch,
  onOpenNotchPopup,
  onUpdateNotch,
  onSaveFixedAll,
  onClearFixed,
  onLockedToast,
}: Eq12RtaCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState>(null);
  const hoverRef = useRef<{ x: number; y: number; freq: number; db: number; label?: string } | null>(null);
  const [size, setSize] = useState({ w: 640, h: 220 });

  const stateRef = useRef({
    eqBands,
    eqEnabled,
    notches,
    selectedNotchId,
    bypassNotches,
    audioMode,
    size,
  });
  stateRef.current = { eqBands, eqEnabled, notches, selectedNotchId, bypassNotches, audioMode, size };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(180, Math.floor(rect.height));
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let raf = 0;
    const padL = 34;
    const padR = 14;
    const padT = 14;
    const padB = 22;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const { eqBands: bands, eqEnabled: eqOn, notches: ns, selectedNotchId: selId, bypassNotches: bypass, audioMode: mode, size: sz } =
          stateRef.current;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(sz.w * dpr) || canvas.height !== Math.round(sz.h * dpr)) {
          canvas.width = Math.round(sz.w * dpr);
          canvas.height = Math.round(sz.h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const plotW = Math.max(1, sz.w - padL - padR);
          const plotH = Math.max(1, sz.h - padT - padB);

          // Background
          const bg = ctx.createLinearGradient(0, 0, 0, sz.h);
          bg.addColorStop(0, '#020b12');
          bg.addColorStop(1, '#041420');
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, sz.w, sz.h);

          // Horizontal dB grid
          const dbLines = [15, 10, 5, 0, -5, -10, -15];
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.textBaseline = 'middle';
          for (const d of dbLines) {
            const y = dbToY(d, padT, plotH);
            ctx.strokeStyle = d === 0 ? 'rgba(25,215,242,0.42)' : 'rgba(14,58,77,0.55)';
            ctx.lineWidth = d === 0 ? 1.2 : 1;
            ctx.beginPath();
            ctx.moveTo(padL, y);
            ctx.lineTo(sz.w - padR, y);
            ctx.stroke();

            ctx.fillStyle = d === 0 ? '#7df3ff' : '#7fa8b8';
            ctx.textAlign = 'right';
            ctx.fillText(d > 0 ? `+${d}` : `${d}`, padL - 5, y);
          }

          // Vertical log frequency grid
          const fTicks = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          for (const f of fTicks) {
            const x = fToX(f, padL, plotW);
            ctx.strokeStyle = 'rgba(14,58,77,0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, padT);
            ctx.lineTo(x, padT + plotH);
            ctx.stroke();

            ctx.fillStyle = '#7fa8b8';
            const lbl = f >= 1000 ? `${f / 1000}k` : `${f}`;
            ctx.fillText(lbl, x, padT + plotH + 5);
          }

          // Live FFT spectrum gradient fill (only when audio engine active)
          if (mode !== 'off') {
            const spec = audioEngine.sampleLogBands(120, MIN_FREQ, MAX_FREQ, 'hybrid');
            if (spec && spec.length > 1) {
              const sGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
              sGrad.addColorStop(0, 'rgba(25,215,242,0.34)');
              sGrad.addColorStop(0.55, 'rgba(25,215,242,0.12)');
              sGrad.addColorStop(1, 'rgba(25,215,242,0.01)');
              ctx.beginPath();
              ctx.moveTo(padL, padT + plotH);
              for (let i = 0; i < spec.length; i++) {
                const t = i / (spec.length - 1);
                const x = padL + t * plotW;
                const norm = Math.max(0, Math.min(1, (spec[i] + 92) / 76));
                const y = padT + (1 - norm) * plotH;
                ctx.lineTo(x, y);
              }
              ctx.lineTo(padL + plotW, padT + plotH);
              ctx.closePath();
              ctx.fillStyle = sGrad;
              ctx.fill();
            }
          }

          // Composite EQ + Notch curve
          const zeroY = dbToY(0, padT, plotH);
          const samples = 180;
          ctx.beginPath();
          for (let i = 0; i <= samples; i++) {
            const t = i / samples;
            const freq = MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, t);
            const eqDb = evalEq12Db(freq, bands, eqOn);
            const nDb = evalNotchDb(freq, ns, bypass);
            const y = dbToY(eqDb + nDb, padT, plotH);
            const x = padL + t * plotW;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = eqOn ? '#19d7f2' : '#537382';
          ctx.lineWidth = 2.2;
          ctx.stroke();

          // Subtle fill under composite curve relative to 0 dB
          ctx.lineTo(padL + plotW, zeroY);
          ctx.lineTo(padL, zeroY);
          ctx.closePath();
          const cGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          cGrad.addColorStop(0, eqOn ? 'rgba(25,215,242,0.18)' : 'rgba(127,168,184,0.08)');
          cGrad.addColorStop(0.5, 'rgba(25,215,242,0.04)');
          cGrad.addColorStop(1, 'rgba(255,59,78,0.18)');
          ctx.fillStyle = cGrad;
          ctx.fill();

          // EQ-only dashed curve when notches are active
          const activeNotches = ns.filter((n) => n.active).slice(0, 12);
          if (activeNotches.length > 0 && !bypass) {
            ctx.beginPath();
            for (let i = 0; i <= samples; i++) {
              const t = i / samples;
              const freq = MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, t);
              const eqDb = evalEq12Db(freq, bands, eqOn);
              const y = dbToY(eqDb, padT, plotH);
              const x = padL + t * plotW;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(125,243,255,0.45)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // 12 Cyan EQ Handles
          for (let i = 0; i < EQ12_FREQS.length; i++) {
            const freq = EQ12_FREQS[i];
            const gain = bands[i] ?? 0;
            const x = fToX(freq, padL, plotW);
            const y = dbToY(eqOn ? gain : 0, padT, plotH);
            const isDragging = dragRef.current?.kind === 'eq' && dragRef.current.idx === i;

            ctx.beginPath();
            ctx.arc(x, y, isDragging ? 7.5 : 5.5, 0, Math.PI * 2);
            ctx.fillStyle = eqOn ? (isDragging ? '#7df3ff' : '#082736') : '#1c2b33';
            ctx.fill();
            ctx.lineWidth = isDragging ? 2.4 : 1.8;
            ctx.strokeStyle = eqOn ? '#19d7f2' : '#5e7e8c';
            ctx.stroke();

            if (Math.abs(gain) >= 0.4 && eqOn) {
              ctx.fillStyle = '#dff6fc';
              ctx.font = 'bold 9px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = gain >= 0 ? 'bottom' : 'top';
              ctx.fillText(`${gain > 0 ? '+' : ''}${gain.toFixed(1)}`, x, gain >= 0 ? y - 8 : y + 8);
            }
          }

          // Red Diamond Notch Handles (up to 12)
          for (const n of activeNotches) {
            const x = fToX(n.freq, padL, plotW);
            const y = dbToY(Math.max(-18, Math.min(0, n.gain)), padT, plotH);
            const isSel = n.id === selId;
            const r = isSel ? 7.5 : 6;

            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = n.locked ? '#ff3b4e' : isSel ? '#ff5f6e' : 'rgba(255,59,78,0.82)';
            ctx.strokeStyle = n.locked ? '#ffc21f' : isSel ? '#fff' : '#ff9ca6';
            ctx.lineWidth = n.locked || isSel ? 2 : 1.2;
            ctx.fillRect(-r / 1.4, -r / 1.4, r * 1.4, r * 1.4);
            ctx.strokeRect(-r / 1.4, -r / 1.4, r * 1.4, r * 1.4);
            ctx.restore();
          }

          // Hover crosshair tooltip
          const hv = hoverRef.current;
          if (hv && hv.x >= padL && hv.x <= padL + plotW && hv.y >= padT && hv.y <= padT + plotH) {
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = 'rgba(125,243,255,0.35)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(hv.x, padT);
            ctx.lineTo(hv.x, padT + plotH);
            ctx.moveTo(padL, hv.y);
            ctx.lineTo(padL + plotW, hv.y);
            ctx.stroke();
            ctx.setLineDash([]);

            const txt = hv.label ?? `${formatFreq(Math.round(hv.freq))} · ${hv.db >= 0 ? '+' : ''}${hv.db.toFixed(1)} dB`;
            ctx.font = 'bold 10px "JetBrains Mono", monospace';
            const tw = ctx.measureText(txt).width + 14;
            const tx = Math.min(sz.w - padR - tw, Math.max(padL + 2, hv.x + 10));
            const ty = Math.max(padT + 2, hv.y - 24);
            ctx.fillStyle = 'rgba(2,14,22,0.92)';
            ctx.strokeStyle = 'rgba(25,215,242,0.65)';
            ctx.lineWidth = 1;
            ctx.fillRect(tx, ty, tw, 18);
            ctx.strokeRect(tx, ty, tw, 18);
            ctx.fillStyle = '#dff6fc';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, tx + 7, ty + 9);
          }
        }
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  const padL = 34;
  const padR = 14;
  const padT = 14;
  const padB = 22;

  const getLocal = (e: React.PointerEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      plotW: Math.max(1, rect.width - padL - padR),
      plotH: Math.max(1, rect.height - padT - padB),
    };
  };

  const activeNotches = notches.filter((n) => n.active).slice(0, 12);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y, plotW, plotH } = getLocal(e);

    // Hit test notch diamonds first
    for (const n of activeNotches) {
      const nx = fToX(n.freq, padL, plotW);
      const ny = dbToY(Math.max(-18, Math.min(0, n.gain)), padT, plotH);
      if (Math.hypot(x - nx, y - ny) <= 13) {
        onSelectNotch(n.id);
        if (opMode === 'LIVE') {
          onLockedToast();
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { kind: 'notch', id: n.id, moved: false, startX: x, startY: y };
        return;
      }
    }

    // Hit test 12 EQ band handles
    for (let i = 0; i < EQ12_FREQS.length; i++) {
      const bx = fToX(EQ12_FREQS[i], padL, plotW);
      const by = dbToY(eqEnabled ? eqBands[i] ?? 0 : 0, padT, plotH);
      if (Math.hypot(x - bx, y - by) <= 14) {
        if (opMode === 'LIVE') {
          onLockedToast();
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { kind: 'eq', idx: i };
        return;
      }
    }

    // Allow snapping nearest EQ band when clicking empty canvas area in SETUP mode
    if (x >= padL && x <= padL + plotW && y >= padT && y <= padT + plotH) {
      if (opMode === 'LIVE') {
        onLockedToast();
        return;
      }
      const freq = xToF(x, padL, plotW);
      let nearest = 0;
      let bestDist = Infinity;
      for (let i = 0; i < EQ12_FREQS.length; i++) {
        const d = Math.abs(Math.log(freq / EQ12_FREQS[i]));
        if (d < bestDist) {
          bestDist = d;
          nearest = i;
        }
      }
      const gainDb = Math.max(-EQ_DB_LIMIT, Math.min(EQ_DB_LIMIT, Number(yToDb(y, padT, plotH).toFixed(1))));
      if (!eqEnabled) onToggleEq();
      onUpdateEqBand(nearest, gainDb);
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { kind: 'eq', idx: nearest };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y, plotW, plotH } = getLocal(e);
    const freq = xToF(x, padL, plotW);
    const db = yToDb(y, padT, plotH);
    const drag = dragRef.current;

    if (drag?.kind === 'eq') {
      const gainDb = Math.max(-EQ_DB_LIMIT, Math.min(EQ_DB_LIMIT, Number(db.toFixed(1))));
      onUpdateEqBand(drag.idx, gainDb);
      hoverRef.current = {
        x: fToX(EQ12_FREQS[drag.idx], padL, plotW),
        y: dbToY(gainDb, padT, plotH),
        freq: EQ12_FREQS[drag.idx],
        db: gainDb,
        label: `EQ ${formatFreq(EQ12_FREQS[drag.idx])}: ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB`,
      };
      return;
    }

    if (drag?.kind === 'notch') {
      if (Math.hypot(x - drag.startX, y - drag.startY) > 3) drag.moved = true;
      const nFreq = Math.max(20, Math.min(20000, Math.round(freq)));
      const nGain = Math.max(-18, Math.min(0, Number(db.toFixed(1))));
      onUpdateNotch(drag.id, { freq: nFreq, gain: nGain });
      hoverRef.current = {
        x: fToX(nFreq, padL, plotW),
        y: dbToY(nGain, padT, plotH),
        freq: nFreq,
        db: nGain,
        label: `◆#${drag.id} ${formatFreq(nFreq)} · ${nGain.toFixed(1)} dB`,
      };
      return;
    }

    hoverRef.current = { x, y, freq, db };
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.kind === 'notch' && !drag.moved) {
      onOpenNotchPopup(drag.id);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (opMode === 'LIVE') {
      onLockedToast();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const plotW = Math.max(1, rect.width - padL - padR);
    const plotH = Math.max(1, rect.height - padT - padB);
    for (let i = 0; i < EQ12_FREQS.length; i++) {
      const bx = fToX(EQ12_FREQS[i], padL, plotW);
      const by = dbToY(eqEnabled ? eqBands[i] ?? 0 : 0, padT, plotH);
      if (Math.hypot(x - bx, y - by) <= 15) {
        onUpdateEqBand(i, 0);
        return;
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const { x, y, plotW, plotH } = getLocal(e);
    for (const n of activeNotches) {
      const nx = fToX(n.freq, padL, plotW);
      const ny = dbToY(Math.max(-18, Math.min(0, n.gain)), padT, plotH);
      if (Math.hypot(x - nx, y - ny) <= 16) {
        e.preventDefault();
        if (opMode === 'LIVE') {
          onLockedToast();
          return;
        }
        const nextQ = Math.max(1, Math.min(50, Number((n.q + (e.deltaY < 0 ? 1.5 : -1.5)).toFixed(1))));
        onUpdateNotch(n.id, { q: nextQ });
        hoverRef.current = { x: nx, y: ny, freq: n.freq, db: n.gain, label: `◆#${n.id} Q ${nextQ.toFixed(1)}` };
        return;
      }
    }
  };

  return (
    <div className="rounded-lg border border-[#0e3a4d] bg-[#04121a] p-2.5 flex flex-col gap-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-display text-[12px] font-bold tracking-wider text-[#dff6fc] uppercase">
            EQ/RTA 12 BAND · CH{channelNumber}
          </span>
          <span className="text-[10px] font-mono-tech font-semibold text-[#ff6b7a]">
            ◆{activeNotches.length} NOTCH
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#ffc21f]/15 border border-[#ffc21f]/45 text-[9px] font-mono-tech font-bold text-[#ffc21f]">
            <Lock className="w-2.5 h-2.5" />
            CH{channelNumber} FIXED {fixedCount}/12
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onToggleEq}
            className={`px-2 py-1 rounded text-[10px] font-bold border transition cursor-pointer ${
              eqEnabled
                ? 'bg-[#19d7f2]/20 border-[#19d7f2] text-[#7df3ff] shadow-[0_0_10px_rgba(25,215,242,0.28)]'
                : 'bg-[#061a26] border-[#0e3a4d] text-[#7fa8b8] hover:text-[#dff6fc]'
            }`}
          >
            {eqEnabled ? 'EQ ON' : 'EQ OFF'}
          </button>
          <button
            type="button"
            onClick={onFlatEq}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold border border-[#0e3a4d] bg-[#061a26] text-[#dff6fc] hover:border-[#19d7f2]/70 cursor-pointer"
            title="Đưa 12 band EQ về 0 dB (giữ nguyên notch)"
          >
            <RotateCcw className="w-3 h-3 text-[#19d7f2]" />
            FLAT EQ
          </button>
          <button
            type="button"
            onClick={onSaveFixedAll}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold border border-[#ffc21f]/60 bg-[#ffc21f]/15 text-[#ffc21f] hover:bg-[#ffc21f]/25 cursor-pointer"
            title="Khoá FIXED toàn bộ notch hiện có"
          >
            <ShieldCheck className="w-3 h-3" />
            SAVE FIXED ALL
          </button>
          <button
            type="button"
            onClick={onClearFixed}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold border border-[#ff3b4e]/55 bg-[#ff3b4e]/15 text-[#ff8793] hover:bg-[#ff3b4e]/25 cursor-pointer"
            title="Xoá toàn bộ notch FIXED của kênh này"
          >
            <Trash2 className="w-3 h-3" />
            CLEAR FIXED
          </button>
        </div>
      </div>

      <div
        ref={wrapRef}
        className="relative h-[210px] sm:h-[240px] w-full rounded-md border border-[#0e3a4d] bg-[#020b12] overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            hoverRef.current = null;
          }}
          onDoubleClick={handleDoubleClick}
          onWheel={handleWheel}
          className="w-full h-full block touch-none cursor-crosshair"
        />
        {audioMode === 'off' && (
          <div className="pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded bg-[#020b12]/80 border border-[#0e3a4d] text-[9px] font-mono-tech text-[#7fa8b8]">
            MIC OFF · CHỈ HIỂN THỊ EQ/NOTCH
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#7fa8b8] font-mono-tech">
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full border border-[#19d7f2] bg-[#082736] inline-block" />
            12-Band EQ (±15 dB, nháy đúp reset 0)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rotate-45 bg-[#ff3b4e] border border-[#ffc21f] inline-block" />
            Notch (kéo 2D, lăn chuột chỉnh Q)
          </span>
        </span>
        {opMode === 'LIVE' && (
          <span className="text-[#35e08a] font-bold">● LIVE LOCK</span>
        )}
      </div>
    </div>
  );
}
