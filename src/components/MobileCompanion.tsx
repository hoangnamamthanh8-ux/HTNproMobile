import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Headphones, Link2, Smartphone, Sun, Wifi, WifiOff } from 'lucide-react';
import {
  AuxSendState,
  HtnSyncClient,
  StripSyncState,
  SyncClientInfo,
} from '../utils/syncClient';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';

type MobileTab = 'CH 1-6' | 'CH 7-12' | 'CH 13-18' | 'USB / FX' | 'EQ 32' | 'SCENE';
const MOBILE_TABS: MobileTab[] = ['CH 1-6', 'CH 7-12', 'CH 13-18', 'USB / FX', 'EQ 32', 'SCENE'];

interface MobileStripDef {
  id: string;
  label: string;
  name: string;
  color: string;
  db: number;
  mute: boolean;
  solo: boolean;
}

const DEFAULT_MOBILE_STRIPS: MobileStripDef[] = [
  ...Array.from({ length: 18 }, (_, i) => ({
    id: `ch${i + 1}`,
    label: `CH${i + 1}`,
    name: `CH ${i + 1}`,
    color: [
      '#e11d48', '#ea580c', '#0d9488', '#16a34a', '#65a30d', '#ca8a04',
      '#b45309', '#9333ea', '#c026d3', '#dc2626', '#0284c7', '#d97706',
      '#b45309', '#2563eb', '#1d4ed8', '#0f766e', '#be123c', '#7c3aed',
    ][i],
    db: -6,
    mute: false,
    solo: false,
  })),
  { id: 'usbl', label: 'USB L', name: 'USB L', color: '#0369a1', db: -16, mute: false, solo: false },
  { id: 'usbr', label: 'USB R', name: 'USB R', color: '#1d4ed8', db: -16, mute: false, solo: false },
  { id: 'fx1', label: 'FX1', name: 'FX1 REV', color: '#7e22ce', db: -20, mute: false, solo: false },
  { id: 'fx2', label: 'FX2', name: 'FX2 DLY', color: '#9333ea', db: -24, mute: false, solo: false },
];

const EQ32_FREQS = [
  20, 25, 31, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
  800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 18000, 20000,
];

function bandColor(i: number): string {
  const h = Math.round(230 - (i / 31) * 230);
  return `hsl(${h}, 86%, 52%)`;
}

function fmtDb(db: number): string {
  if (db <= -59.5) return '-∞';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
}

function fmtFreq(f: number): string {
  return f >= 1000 ? `${f >= 10000 ? Math.round(f / 1000) : (f / 1000).toFixed(1)}k` : `${f}`;
}

function dbToPct(db: number): number {
  if (db <= -60) return 0;
  if (db <= -30) return ((db + 60) / 30) * 25;
  if (db <= 0) return 25 + ((db + 30) / 30) * 50;
  return Math.min(100, 75 + (db / 10) * 25);
}

function pctToDb(pct: number): number {
  const p = Math.max(0, Math.min(100, pct));
  if (p <= 0) return -60;
  if (p <= 25) return Number((-60 + (p / 25) * 30).toFixed(1));
  if (p <= 75) return Number((-30 + ((p - 25) / 50) * 30).toFixed(1));
  return Number((((p - 75) / 25) * 10).toFixed(1));
}

export function MobileCompanion() {
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const urlRole = initialParams.get('role') === 'monitor' ? 'monitor' : 'mobile';
  const urlAux = Math.max(1, Math.min(6, Number(initialParams.get('aux')) || 1));

  const [role, setRole] = useState<'mobile' | 'monitor'>(urlRole);
  const [auxIdx, setAuxIdx] = useState<number>(urlAux);
  const [roomInput, setRoomInput] = useState(initialParams.get('room') || 'HTNPROX');
  const [pinInput, setPinInput] = useState(initialParams.get('pin') || '');
  const [deviceName, setDeviceName] = useState(
    urlRole === 'monitor' ? `Monitor Aux ${urlAux}` : 'Điện thoại FOH'
  );
  const [joined, setJoined] = useState(false);
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [errorMsg, setErrorMsg] = useState('');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [clients, setClients] = useState<SyncClientInfo[]>([]);
  const [wakeOn, setWakeOn] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const [tab, setTab] = useState<MobileTab>('CH 1-6');
  const [strips, setStrips] = useState<Record<string, StripSyncState>>(() => {
    const map: Record<string, StripSyncState> = {};
    for (const s of DEFAULT_MOBILE_STRIPS) {
      map[s.id] = { db: s.db, mute: s.mute, solo: s.solo, name: s.name, color: s.color, label: s.label };
    }
    return map;
  });
  const [auxSend, setAuxSend] = useState<AuxSendState>({ level: -8, mute: false });
  const [eq32, setEq32] = useState<number[]>(() => new Array(32).fill(0));
  const [selBand, setSelBand] = useState<number>(17);
  const [meters, setMeters] = useState<Record<string, number>>({});
  const [master, setMaster] = useState({ fader: 52, mute: false, solo: false });
  const [selectedCh, setSelectedCh] = useState(1);
  const [scenePad, setScenePad] = useState(1);

  const clientRef = useRef<HtnSyncClient | null>(null);

  // Screen Wake Lock toggle so phone stays awake during live shows
  const toggleWakeLock = async () => {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (wakeOn) {
      try {
        await wakeLockRef.current?.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
      setWakeOn(false);
      return;
    }
    if (!nav.wakeLock) return;
    try {
      wakeLockRef.current = await nav.wakeLock.request('screen');
      setWakeOn(true);
    } catch {
      setWakeOn(false);
    }
  };

  useEffect(() => {
    return () => {
      wakeLockRef.current?.release().catch(() => undefined);
    };
  }, []);

  const applySnapshot = (sMap: Record<string, StripSyncState>) => {
    setStrips((prev) => {
      const next = { ...prev };
      for (const [id, v] of Object.entries(sMap)) {
        next[id] = { ...(next[id] || {}), ...v };
      }
      return next;
    });
  };

  const connectWithCredentials = (
    targetRole: 'mobile' | 'monitor',
    targetAux: number,
    room: string,
    pin: string,
    name: string
  ) => {
    if (!room.trim() || !/^\d{4}$/.test(pin.trim())) {
      setErrorMsg('Nhập mã phòng và mã PIN 4 chữ số hiển thị trên mục SETUP máy tính.');
      return;
    }
    setErrorMsg('');
    clientRef.current?.disconnect();
    const client = new HtnSyncClient(
      {
        role: targetRole,
        auxIdx: targetRole === 'monitor' ? targetAux : undefined,
        room: room.trim().toUpperCase(),
        pin: pin.trim(),
        name: name.trim() || (targetRole === 'monitor' ? `Monitor Aux ${targetAux}` : 'Điện thoại FOH'),
        autoReconnect: true,
      },
      {
        onStatusChange: (st, msg) => {
          setStatus(st);
          if (msg) setErrorMsg(msg);
        },
        onAuthError: (msg) => {
          setJoined(false);
          setErrorMsg(msg);
        },
        onLatency: (rtt) => setLatencyMs(rtt),
        onInit: ({ state, clients: list, role: serverRole, auxIdx: serverAux }) => {
          setJoined(true);
          setRole(serverRole === 'monitor' ? 'monitor' : 'mobile');
          if (serverAux) setAuxIdx(serverAux);
          setClients(list);
          if (state?.strips) applySnapshot(state.strips);
          if (state?.auxSends) {
            const auxData = state.auxSends[`aux${serverAux || targetAux}`];
            if (auxData) setAuxSend(auxData);
          }
          if (Array.isArray(state?.eq32) && state.eq32.length === 32) setEq32(state.eq32);
          if (state?.master) setMaster(state.master);
          if (typeof state?.selectedCh === 'number') setSelectedCh(state.selectedCh);
          if (typeof state?.scenePad === 'number') setScenePad(state.scenePad);
        },
        onPresence: ({ clients: list }) => setClients(list),
        onStateSnapshot: (state) => {
          if (state?.strips) applySnapshot(state.strips);
          if (Array.isArray(state?.eq32) && state.eq32.length === 32) setEq32(state.eq32);
          if (state?.master) setMaster(state.master);
          if (typeof state?.selectedCh === 'number') setSelectedCh(state.selectedCh);
          if (typeof state?.scenePad === 'number') setScenePad(state.scenePad);
        },
        onStripUpdate: (id, patch) => {
          setStrips((prev) => ({
            ...prev,
            [id]: { ...(prev[id] || { db: -6, mute: false, solo: false }), ...patch },
          }));
        },
        onAuxUpdate: (key, patch) => {
          if (key === `aux${targetAux}`) {
            setAuxSend((prev) => ({ ...prev, ...patch }));
          }
        },
        onEq32Update: (band, gain) => {
          setEq32((prev) => prev.map((v, i) => (i === band ? gain : v)));
        },
        onMetersUpdate: (lv) => setMeters(lv),
        onMasterUpdate: (patch) => setMaster((prev) => ({ ...prev, ...patch })),
        onChannelSelect: (ch) => setSelectedCh(ch),
        onSceneRecall: (pad) => setScenePad(pad),
      }
    );
    clientRef.current = client;
    client.connect();
  };

  useEffect(() => {
    const r = initialParams.get('room');
    const p = initialParams.get('pin');
    if (r && p && /^\d{4}$/.test(p)) {
      connectWithCredentials(urlRole, urlAux, r, p, deviceName);
    }
    return () => {
      clientRef.current?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleDefs = useMemo(() => {
    if (tab === 'CH 1-6') return DEFAULT_MOBILE_STRIPS.slice(0, 6);
    if (tab === 'CH 7-12') return DEFAULT_MOBILE_STRIPS.slice(6, 12);
    if (tab === 'CH 13-18') return DEFAULT_MOBILE_STRIPS.slice(12, 18);
    if (tab === 'USB / FX') return DEFAULT_MOBILE_STRIPS.slice(18, 22);
    return [];
  }, [tab]);

  const updateStrip = (id: string, patch: Partial<StripSyncState>) => {
    setStrips((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || { db: -6, mute: false, solo: false }), ...patch },
    }));
    clientRef.current?.sendStripUpdate(id, patch);
  };

  const updateMaster = (patch: Partial<typeof master>) => {
    setMaster((prev) => ({ ...prev, ...patch }));
    clientRef.current?.sendMasterUpdate(patch);
  };

  const updateEqBand = (band: number, gain: number) => {
    const clamped = Math.max(-20, Math.min(20, Number(gain.toFixed(1))));
    setEq32((prev) => prev.map((v, i) => (i === band ? clamped : v)));
    clientRef.current?.sendEq32Update(band, clamped);
  };

  if (!joined) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#07111a] text-slate-100 flex items-center justify-center p-4 safe-pt safe-pb safe-pl safe-pr overflow-y-auto">
        <OfflineIndicator />
        <div className="w-full max-w-sm rounded-2xl border border-cyan-500/40 bg-[#0b1824] p-5 shadow-2xl flex flex-col gap-4">
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="w-16 h-16 rounded-2xl overflow-hidden ring-2 ring-cyan-400/50 bg-[#061838]">
              <img src="/pwa-192x192.png" alt="HTNproX Mobile" className="w-full h-full object-cover" />
            </div>
            <h1 className="font-display text-lg font-bold text-white">HTNproX Mobile Control</h1>
            <p className="text-xs text-slate-400">
              {role === 'monitor'
                ? `Chế độ Ca sĩ / Nhạc công (Monitor Aux ${auxIdx})`
                : 'Điều khiển 2 chiều bàn mixer toàn quyền (FOH)'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-[#060f18] p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setRole('mobile')}
              className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                role === 'mobile' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              FOH (Toàn quyền)
            </button>
            <button
              type="button"
              onClick={() => setRole('monitor')}
              className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                role === 'monitor' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
              }`}
            >
              Monitor (Aux)
            </button>
          </div>

          {role === 'monitor' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-300 font-semibold">Kênh Monitor:</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setAuxIdx(n)}
                    className={`w-8 h-7 rounded text-xs font-bold cursor-pointer ${
                      auxIdx === n ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <div>
              <label className="text-[11px] font-semibold text-slate-300">Mã phòng</label>
              <input
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                placeholder="HTN-XXXX"
                className="mt-1 w-full rounded-lg bg-[#050d15] border border-slate-700 focus:border-cyan-400 focus:outline-none px-3 py-2 font-mono-tech text-sm text-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-300">
                Mã PIN {role === 'monitor' ? 'Monitor' : 'FOH'} (4 số)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="mt-1 w-full rounded-lg bg-[#050d15] border border-slate-700 focus:border-cyan-400 focus:outline-none px-3 py-2 font-mono-tech text-lg font-bold tracking-[0.35em] text-amber-300 text-center"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-300">Tên thiết bị</label>
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="mt-1 w-full rounded-lg bg-[#050d15] border border-slate-700 focus:border-cyan-400 focus:outline-none px-3 py-2 text-sm text-white"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            onClick={() => connectWithCredentials(role, auxIdx, roomInput, pinInput, deviceName)}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
          >
            <Link2 className="w-4 h-4" />
            <span>{status === 'connecting' ? 'Đang kết nối...' : 'Kết nối 2 chiều'}</span>
          </button>

          <div className="flex justify-center">
            <PWAInstallButton />
          </div>
        </div>
      </div>
    );
  }

  // Dedicated restricted Musician / Monitor-Only stage view
  if (role === 'monitor') {
    const auxKey = `aux${auxIdx}`;
    const lvlMeter = Math.round((meters[auxKey] ?? meters['main'] ?? 0) * 100);
    return (
      <div className="h-[100dvh] w-full bg-[#07111a] text-slate-100 flex flex-col overflow-hidden select-none safe-pb safe-pl safe-pr">
        <OfflineIndicator />
        <div className="flex items-center justify-between px-3 py-2 border-b border-amber-500/30 bg-[#141109] shrink-0 safe-pt">
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-amber-400" />
            <div>
              <div className="text-xs font-bold text-amber-200">MONITOR AUX {auxIdx}</div>
              <div className="text-[10px] font-mono-tech text-slate-400">
                {status === 'connected' ? `● Live ${latencyMs ?? '--'}ms` : 'Đang nối lại...'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleWakeLock}
              title="Giữ sáng màn hình"
              className={`p-1.5 rounded-lg border cursor-pointer ${
                wakeOn
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => {
                clientRef.current?.disconnect();
                setJoined(false);
              }}
              className="px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 text-[10.5px] font-semibold text-slate-300 cursor-pointer"
            >
              Thoát
            </button>
          </div>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center p-6 gap-5">
          <div className="text-center">
            <div className="text-xs uppercase tracking-widest text-amber-400/90 font-bold">
              Âm lượng Monitor của bạn
            </div>
            <div className="font-mono-tech text-4xl font-black text-white mt-1">
              {fmtDb(auxSend.level)} dB
            </div>
          </div>

          <div className="flex items-stretch gap-5 h-[50vh] min-h-[220px]">
            <div className="w-4 rounded-full bg-slate-900 border border-slate-700 overflow-hidden flex flex-col justify-end">
              <div
                className="w-full transition-all duration-75"
                style={{
                  height: `${auxSend.mute ? 0 : lvlMeter}%`,
                  background: 'linear-gradient(to top, #10b981, #f59e0b, #ef4444)',
                }}
              />
            </div>
            <div className="touch-none flex items-center">
              <input
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={dbToPct(auxSend.level)}
                onChange={(e) => {
                  const db = pctToDb(Number(e.target.value));
                  setAuxSend((p) => ({ ...p, level: db }));
                  clientRef.current?.sendAuxUpdate(auxKey, { level: db });
                }}
                style={{
                  writingMode: 'vertical-lr',
                  direction: 'rtl',
                  accentColor: auxSend.mute ? '#e11d48' : '#f59e0b',
                }}
                className="h-full w-12 cursor-pointer"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const nextMute = !auxSend.mute;
              setAuxSend((p) => ({ ...p, mute: nextMute }));
              clientRef.current?.sendAuxUpdate(auxKey, { mute: nextMute });
            }}
            className={`w-48 py-3 rounded-xl font-black text-sm tracking-wider cursor-pointer border ${
              auxSend.mute
                ? 'bg-rose-600 border-rose-400 text-white'
                : 'bg-slate-800 border-slate-600 text-slate-200'
            }`}
          >
            {auxSend.mute ? 'ĐANG TẮT TIẾNG (MUTE)' : 'BẤM ĐỂ TẮT TIẾNG'}
          </button>
          <p className="text-[11px] text-slate-500 text-center max-w-xs">
            Chế độ Monitor chỉ tác động lên đường loa Aux {auxIdx} của bạn, an toàn không ảnh hưởng âm thanh chính FOH.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-[#07111a] text-slate-100 flex flex-col overflow-hidden select-none safe-pb safe-pl safe-pr">
      <OfflineIndicator />
      {/* Mobile Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 bg-[#0b1824] shrink-0 safe-pt">
        <div className="flex items-center gap-2 min-w-0">
          <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white leading-tight flex items-center gap-1.5">
              <span>HTNproX FOH</span>
              <span className="font-mono-tech text-[10px] text-cyan-300">{roomInput.toUpperCase()}</span>
            </div>
            <div className="text-[10px] font-mono-tech text-slate-400 flex items-center gap-1.5">
              {status === 'connected' ? (
                <span className="text-emerald-400 flex items-center gap-1">
                  <Wifi className="w-3 h-3" /> Live {latencyMs !== null ? `${latencyMs}ms` : ''}
                </span>
              ) : (
                <span className="text-rose-400 flex items-center gap-1">
                  <WifiOff className="w-3 h-3" /> Đang nối lại...
                </span>
              )}
              <span>· {clients.length} máy</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleWakeLock}
            title="Giữ sáng màn hình khi đi show"
            className={`p-1.5 rounded-lg border cursor-pointer ${
              wakeOn
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
          </button>
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => {
              clientRef.current?.disconnect();
              setJoined(false);
            }}
            className="px-2 py-1 rounded-lg border border-slate-700 bg-slate-900 text-[10px] font-semibold text-slate-300 cursor-pointer"
          >
            Ngắt
          </button>
        </div>
      </div>

      {/* Layer Tabs */}
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-slate-800 bg-[#09141f] overflow-x-auto shrink-0">
        {MOBILE_TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap cursor-pointer ${
              tab === t
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-800/90 text-slate-300 border border-slate-700'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 flex p-2 gap-2 overflow-hidden">
        {tab === 'SCENE' ? (
          <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2.5 content-start overflow-y-auto p-1">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((pad) => {
              const active = scenePad === pad;
              return (
                <button
                  key={pad}
                  type="button"
                  onClick={() => {
                    setScenePad(pad);
                    clientRef.current?.sendSceneRecall(pad);
                  }}
                  className={`h-24 rounded-xl border font-display text-base font-bold cursor-pointer transition-all ${
                    active
                      ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.3)]'
                      : 'bg-[#0b1824] border-slate-700 text-slate-300'
                  }`}
                >
                  SCENE #{pad}
                </button>
              );
            })}
          </div>
        ) : tab === 'EQ 32' ? (
          <div className="flex-1 min-w-0 flex flex-col gap-2 bg-[#041520] border border-cyan-500/30 rounded-xl p-2 overflow-hidden">
            <div className="flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-2">
                <span
                  className="w-6 h-6 rounded-full flex items-center justify-center font-black text-white text-[11px] border border-white/80"
                  style={{ background: bandColor(selBand) }}
                >
                  {selBand + 1}
                </span>
                <span className="font-mono-tech font-bold text-cyan-200">
                  {fmtFreq(EQ32_FREQS[selBand])} Hz · {(eq32[selBand] > 0 ? '+' : '') + eq32[selBand].toFixed(1)} dB
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  EQ32_FREQS.forEach((_, i) => updateEqBand(i, 0));
                }}
                className="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-[10px] font-bold text-slate-200 cursor-pointer"
              >
                FLAT
              </button>
            </div>
            <div className="flex-1 min-h-0 flex gap-1.5 overflow-x-auto pb-1 items-stretch">
              {EQ32_FREQS.map((f, i) => {
                const isSel = selBand === i;
                const col = bandColor(i);
                const val = eq32[i] ?? 0;
                return (
                  <div
                    key={f}
                    onClick={() => setSelBand(i)}
                    className={`w-[30px] shrink-0 flex flex-col items-center gap-1 rounded-lg py-1 border ${
                      isSel ? 'border-white/70 bg-white/5' : 'border-transparent'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black text-white border ${
                        isSel ? 'border-white shadow-[0_0_8px_#fff]' : 'border-white/30'
                      }`}
                      style={{ background: col }}
                    >
                      {i + 1}
                    </span>
                    <div className="flex-1 min-h-[100px] flex items-center touch-none">
                      <input
                        type="range"
                        min={-20}
                        max={20}
                        step={0.5}
                        value={val}
                        onChange={(e) => {
                          setSelBand(i);
                          updateEqBand(i, Number(e.target.value));
                        }}
                        style={{ writingMode: 'vertical-lr', direction: 'rtl', accentColor: col }}
                        className="h-full w-5 cursor-pointer"
                      />
                    </div>
                    <span className="font-mono-tech text-[8.5px] text-slate-300">{fmtFreq(f)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex-1 min-w-0 flex gap-1.5 overflow-x-auto">
            {visibleDefs.map((def) => {
              const st = strips[def.id] || def;
              const pct = dbToPct(st.db);
              const meterPct = st.mute ? 0 : Math.min(100, Math.round((meters[def.id] ?? 0) * 100));
              const chMatch = /^ch(\d+)$/.exec(def.id);
              const chNum = chMatch ? Number(chMatch[1]) : null;
              const isSelected = chNum !== null && selectedCh === chNum;
              return (
                <div
                  key={def.id}
                  className={`flex-1 min-w-[56px] max-w-[116px] rounded-xl border p-1.5 flex flex-col gap-1.5 bg-[#0b1824] ${
                    isSelected ? 'border-cyan-400' : 'border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (chNum !== null) {
                        setSelectedCh(chNum);
                        clientRef.current?.sendChannelSelect(chNum);
                      }
                    }}
                    className="rounded-md py-1 px-1 text-center cursor-pointer"
                    style={{ background: st.color || def.color }}
                  >
                    <div className="text-[10px] font-black text-white leading-tight truncate">
                      {st.label || def.label}
                    </div>
                    <div className="text-[8.5px] font-semibold text-white/90 leading-tight truncate">
                      {st.name || def.name}
                    </div>
                  </button>

                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => updateStrip(def.id, { mute: !st.mute })}
                      className={`flex-1 py-1 rounded text-[9px] font-black cursor-pointer ${
                        st.mute ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStrip(def.id, { solo: !st.solo })}
                      className={`flex-1 py-1 rounded text-[9px] font-black cursor-pointer ${
                        st.solo ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      S
                    </button>
                  </div>

                  <div className="text-center font-mono-tech text-[10px] font-bold text-cyan-200">
                    {fmtDb(st.db)}
                  </div>

                  <div className="flex-1 min-h-[120px] flex items-stretch justify-center gap-1.5 relative touch-none">
                    {/* Live VU Meter */}
                    <div className="w-1.5 rounded-full bg-slate-950 overflow-hidden flex flex-col justify-end">
                      <div
                        className="w-full transition-all duration-75"
                        style={{
                          height: `${meterPct}%`,
                          background: 'linear-gradient(to top, #10b981, #eab308 75%, #ef4444)',
                        }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={0.5}
                      value={pct}
                      onChange={(e) => updateStrip(def.id, { db: pctToDb(Number(e.target.value)) })}
                      style={{
                        writingMode: 'vertical-lr',
                        direction: 'rtl',
                        accentColor: st.mute ? '#e11d48' : '#22d3ee',
                      }}
                      className="h-full w-7 cursor-pointer"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Always-visible Master LR Strip */}
        <div className="w-[68px] shrink-0 rounded-xl border border-rose-500/50 bg-[#140e13] p-1.5 flex flex-col gap-1.5">
          <div className="rounded-md py-1 px-1 text-center bg-rose-600">
            <div className="text-[10px] font-black text-white leading-tight">MAIN</div>
            <div className="text-[8.5px] font-semibold text-white/90 leading-tight">MASTER</div>
          </div>
          <button
            type="button"
            onClick={() => updateMaster({ mute: !master.mute })}
            className={`py-1 rounded text-[9px] font-black cursor-pointer ${
              master.mute ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-400'
            }`}
          >
            MUTE
          </button>
          <div className="text-center font-mono-tech text-[10px] font-bold text-rose-200">
            {fmtDb(pctToDb(master.fader))}
          </div>
          <div className="flex-1 min-h-[120px] flex items-stretch justify-center gap-1.5 touch-none">
            <div className="w-1.5 rounded-full bg-slate-950 overflow-hidden flex flex-col justify-end">
              <div
                className="w-full transition-all duration-75"
                style={{
                  height: `${master.mute ? 0 : Math.min(100, Math.round((meters['main'] ?? 0) * 100))}%`,
                  background: 'linear-gradient(to top, #10b981, #eab308 75%, #ef4444)',
                }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={0.5}
              value={master.fader}
              onChange={(e) => updateMaster({ fader: Number(e.target.value) })}
              style={{
                writingMode: 'vertical-lr',
                direction: 'rtl',
                accentColor: master.mute ? '#e11d48' : '#f43f5e',
              }}
              className="h-full w-7 cursor-pointer"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
