import React, { useEffect, useState } from 'react';
import { Copy, Eraser, Link2, RotateCcw } from 'lucide-react';

export type ExtraLayerKind = '13-24' | '25-36' | 'BUS' | 'MATRIX' | '1-12' | 'MASTER' | 'MAIN';

interface SimpleStrip {
  id: string;
  label: string;
  sub: string;
  color: string;
  db: number; // -60..+10
  pan: number; // -100..+100
  mute: boolean;
  solo: boolean;
  link: boolean;
  prePost: 'PRE' | 'POST';
}

const STORAGE_KEY = 'htnprox_extra_layers_v1';

function buildInitialExtraLayers(): Record<'13-24' | '25-36' | 'BUS' | 'MATRIX', SimpleStrip[]> {
  return {
    '13-24': Array.from({ length: 12 }, (_, i) => ({
      id: `ch-${13 + i}`,
      label: `CH${13 + i}`,
      sub: `IN ${13 + i}`,
      color: ['#38bdf8', '#22d3ee', '#34d399', '#a78bfa', '#f59e0b', '#fb7185'][i % 6],
      db: i < 4 ? -6 + i : -18,
      pan: 0,
      mute: false,
      solo: false,
      link: false,
      prePost: 'POST',
    })),
    '25-36': Array.from({ length: 12 }, (_, i) => ({
      id: `ch-${25 + i}`,
      label: `CH${25 + i}`,
      sub: i < 8 ? `IN ${25 + i}` : `ST ${i - 7}`,
      color: ['#60a5fa', '#2dd4bf', '#4ade80', '#c084fc', '#fb923c', '#f472b6'][i % 6],
      db: i < 2 ? -8 : -24,
      pan: 0,
      mute: false,
      solo: false,
      link: false,
      prePost: 'POST',
    })),
    BUS: Array.from({ length: 8 }, (_, i) => ({
      id: `aux-${i + 1}`,
      label: `AUX${i + 1}`,
      sub: i < 2 ? 'MONITOR' : i < 4 ? 'SIDE FILL' : i < 6 ? 'SUB/ZONE' : 'FX SEND',
      color: i < 2 ? '#22d3ee' : i < 4 ? '#34d399' : i < 6 ? '#fb923c' : '#c084fc',
      db: -4 - i * 1.5,
      pan: 0,
      mute: false,
      solo: false,
      link: false,
      prePost: i < 4 ? 'PRE' : 'POST',
    })),
    MATRIX: [
      { id: 'mtx-1', label: 'MTX 1', sub: 'FOH L', color: '#38bdf8', db: 0, pan: -100, mute: false, solo: false, link: true, prePost: 'POST' },
      { id: 'mtx-2', label: 'MTX 2', sub: 'FOH R', color: '#38bdf8', db: 0, pan: 100, mute: false, solo: false, link: true, prePost: 'POST' },
      { id: 'mtx-3', label: 'MTX 3', sub: 'SUB MONO', color: '#ff4038', db: -2, pan: 0, mute: false, solo: false, link: false, prePost: 'POST' },
      { id: 'mtx-4', label: 'MTX 4', sub: 'RECORD', color: '#34d399', db: -6, pan: 0, mute: false, solo: false, link: false, prePost: 'PRE' },
      { id: 'mtx-5', label: 'MAIN L', sub: 'MASTER L', color: '#f87171', db: 0, pan: -100, mute: false, solo: false, link: true, prePost: 'POST' },
      { id: 'mtx-6', label: 'MAIN R', sub: 'MASTER R', color: '#f87171', db: 0, pan: 100, mute: false, solo: false, link: true, prePost: 'POST' },
      { id: 'mtx-7', label: 'M/C', sub: 'MONO/CENTER', color: '#f59e0b', db: -4, pan: 0, mute: false, solo: false, link: false, prePost: 'POST' },
    ],
  };
}

function fmtDb(db: number): string {
  if (db <= -59.5) return '-∞';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
}

interface ExtraLayerBayProps {
  layer: ExtraLayerKind;
  onBackToMain: () => void;
}

export function ExtraLayerBay({ layer, onBackToMain }: ExtraLayerBayProps) {
  const key: '13-24' | '25-36' | 'BUS' | 'MATRIX' =
    layer === '13-24' || layer === '25-36' || layer === 'BUS' || layer === 'MATRIX' ? layer : '13-24';

  const [data, setData] = useState<Record<'13-24' | '25-36' | 'BUS' | 'MATRIX', SimpleStrip[]>>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed['13-24'] && parsed['25-36'] && parsed.BUS && parsed.MATRIX) return parsed;
      }
    } catch {
      // ignore
    }
    return buildInitialExtraLayers();
  });

  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }, [data]);

  const strips = data[key];

  const updateStrip = (idx: number, patch: Partial<SimpleStrip>) => {
    setData((prev) => {
      const list = [...prev[key]];
      const cur = list[idx];
      if (!cur) return prev;
      list[idx] = { ...cur, ...patch };
      if (cur.link && (patch.db !== undefined || patch.mute !== undefined)) {
        const mateIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
        if (list[mateIdx] && list[mateIdx].link) {
          list[mateIdx] = {
            ...list[mateIdx],
            ...(patch.db !== undefined ? { db: patch.db } : {}),
            ...(patch.mute !== undefined ? { mute: patch.mute } : {}),
          };
        }
      }
      return { ...prev, [key]: list };
    });
  };

  const handleClearBus = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    setData((prev) => ({
      ...prev,
      [key]: prev[key].map((s) => ({ ...s, db: -60, mute: true })),
    }));
    setConfirmClear(false);
  };

  const handleCopyOddToEven = () => {
    setData((prev) => ({
      ...prev,
      [key]: prev[key].map((s, i) => (i % 2 === 1 && prev[key][i - 1] ? { ...s, db: prev[key][i - 1].db, prePost: prev[key][i - 1].prePost } : s)),
    }));
  };

  const titleMap: Record<'13-24' | '25-36' | 'BUS' | 'MATRIX', string> = {
    '13-24': 'KÊNH INPUT 13–24 (BANK 2)',
    '25-36': 'KÊNH INPUT 25–36 (BANK 3)',
    BUS: 'SENDS ON FADER — AUX 1–8',
    MATRIX: 'MATRIX & MAIN OUTPUTS',
  };

  return (
    <div className="htn-alu rounded-lg border border-[#8f959c] p-2.5 space-y-2 text-[#1c1f22] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#8f959c]">
        <div className="flex items-center gap-2 font-mono text-[10px]">
          <span className="font-black tracking-widest text-[#1c1f22]">{titleMap[key]}</span>
          <span className="px-1.5 py-0.5 rounded bg-white/85 border border-[#8f959c] text-[#4b5056] text-[8.5px] font-bold">
            {strips.length} STRIPS
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {key === 'BUS' && (
            <>
              <button
                type="button"
                onClick={handleCopyOddToEven}
                className="htn-alu-btn flex items-center gap-1 px-2 py-1 rounded text-[9.5px] font-mono font-extrabold cursor-pointer"
              >
                <Copy size={10} /> COPY SENDS
              </button>
              <button
                type="button"
                onClick={handleClearBus}
                className={`flex items-center gap-1 px-2 py-1 rounded border text-[9.5px] font-mono font-extrabold cursor-pointer ${
                  confirmClear
                    ? 'border-red-700 bg-red-600 text-white'
                    : 'border-red-400 bg-red-50 text-red-700 hover:bg-red-100'
                }`}
              >
                <Eraser size={10} /> {confirmClear ? 'XÁC NHẬN XÓA?' : 'CLEAR SENDS'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onBackToMain}
            className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#075985] text-[9.5px] font-mono font-extrabold text-white cursor-pointer"
            style={{ background: 'linear-gradient(180deg, #0369a1, #075985)' }}
          >
            <RotateCcw size={10} /> VỀ LAYER 1-12
          </button>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="grid gap-1.5 min-w-max" style={{ gridTemplateColumns: `repeat(${strips.length}, minmax(76px, 1fr))` }}>
          {strips.map((st, idx) => (
            <div
              key={st.id}
              className={`htn-alu htn-alu-strip rounded-md border border-[#8f959c] p-1.5 flex flex-col items-center gap-1.5 font-mono transition ${
                st.mute ? 'opacity-75' : ''
              }`}
            >
              {/* Glossy Scribble Header */}
              <div
                className="w-full rounded-[4px] border border-black/35 px-1 py-1.5 text-center text-[9.5px] font-black text-white truncate"
                style={{
                  background: `linear-gradient(180deg, ${st.color} 0%, ${st.color}CC 100%)`,
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45), inset 0 -5px 8px rgba(0,0,0,0.22)',
                  textShadow: '0 1px 2px rgba(0,0,0,0.45)',
                }}
              >
                <div>{st.label}</div>
                <div className="text-[7.5px] opacity-90 font-bold">{st.sub}</div>
              </div>

              {key === 'BUS' && (
                <button
                  type="button"
                  onClick={() => updateStrip(idx, { prePost: st.prePost === 'PRE' ? 'POST' : 'PRE' })}
                  className="w-full py-0.5 rounded text-[8px] font-black border cursor-pointer"
                  style={{
                    borderColor: st.prePost === 'PRE' ? '#075985' : '#b45309',
                    backgroundColor: st.prePost === 'PRE' ? '#0369a1' : '#d97706',
                    color: '#ffffff',
                  }}
                >
                  {st.prePost}
                </button>
              )}

              <div className="w-full grid grid-cols-3 gap-0.5 text-[7.5px] font-black">
                <button
                  type="button"
                  onClick={() => updateStrip(idx, { solo: !st.solo })}
                  className={`py-0.5 rounded cursor-pointer ${st.solo ? 'htn-solo-active' : 'htn-solo-idle'}`}
                >
                  S
                </button>
                <button
                  type="button"
                  onClick={() => updateStrip(idx, { mute: !st.mute })}
                  className={`py-0.5 rounded cursor-pointer ${st.mute ? 'htn-mute-active' : 'htn-mute-idle'}`}
                >
                  M
                </button>
                <button
                  type="button"
                  onClick={() => updateStrip(idx, { link: !st.link })}
                  className="py-0.5 rounded border flex items-center justify-center cursor-pointer"
                  style={{
                    borderColor: st.link ? '#0f766e' : '#8f959c',
                    backgroundColor: st.link ? '#0d9488' : '#eef0f2',
                    color: st.link ? '#ffffff' : '#4b5056',
                  }}
                >
                  <Link2 size={9} />
                </button>
              </div>

              {/* Recessed Pan Box */}
              <div className="w-full rounded-[4px] border border-[#9aa1a8] bg-[#eef0f2]/85 px-1 py-0.5">
                <div className="flex justify-between text-[7.5px] font-black text-[#4b5056] mb-0.5">
                  <span>L</span>
                  <span style={{ color: st.color }}>
                    {st.pan === 0 ? 'C' : st.pan < 0 ? `L${Math.abs(st.pan)}` : `R${st.pan}`}
                  </span>
                  <span>R</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={st.pan}
                  onChange={(e) => updateStrip(idx, { pan: Number(e.target.value) })}
                  className="w-full h-2 cursor-pointer"
                  style={{ accentColor: st.color }}
                />
              </div>

              {/* Vertical fader track */}
              <div className="relative h-32 flex items-center justify-center">
                <input
                  type="range"
                  min={-60}
                  max={10}
                  step={0.5}
                  value={st.db}
                  onChange={(e) => updateStrip(idx, { db: Number(e.target.value) })}
                  style={{
                    writingMode: 'vertical-lr',
                    direction: 'rtl',
                    accentColor: st.color,
                  }}
                  className="h-32 w-6 cursor-pointer"
                />
              </div>

              {/* OLED dB Readout */}
              <div
                className="htn-oled w-full rounded-[4px] py-1 text-center text-[10px] font-black tabular-nums"
                style={{ color: st.mute ? '#f87171' : '#7dd3fc' }}
              >
                {fmtDb(st.db)} dB
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
