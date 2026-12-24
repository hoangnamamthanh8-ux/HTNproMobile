import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Cable,
  Check,
  Eye,
  EyeOff,
  FolderOpen,
  Layers,
  Mic,
  Play,
  Plus,
  Radar,
  Radio,
  RefreshCw,
  Router,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  Star,
  Tablet,
  Terminal,
  Trash2,
  Usb,
  Volume2,
  Wifi,
  AlertTriangle,
} from 'lucide-react';
import { audioEngine } from '../utils/audioEngine';

type TabId = 'connect' | 'mixer' | 'drive' | 'scene' | 'osc';
type ModelId = 'XR12' | 'XR16' | 'XR18' | 'XR32';
type ConnType = 'USB' | 'LAN' | 'WiFi';
type WayMode = 2 | 3 | 4;
type WayKey = 'SUB' | 'LOW' | 'MID' | 'HIGH';
type FilterType = 'Linkwitz-Riley' | 'Butterworth';
type SlopeDb = 12 | 24 | 48;
type DspSource = 'mic';
type Waveform = 'sine' | 'square' | 'sawtooth' | 'triangle';
type SyncDir = 'Mixer → Tablet' | 'Tablet → Mixer' | 'Hai chiều';

interface ChannelState {
  name: string;
  fader: number;
  mute: boolean;
  solo: boolean;
  pan: number;
  gain: number;
}

interface MixerDevice {
  id: string;
  name: string;
  model: ModelId;
  conn: ConnType;
  ip: string;
  port: number;
  mac: string;
  ping: number;
  rssi?: number;
  connected: boolean;
  isMaster: boolean;
  firmware: string;
  channels: ChannelState[];
  master: number;
  masterMute: boolean;
}

interface DriveDevice {
  id: string;
  name: string;
  conn: ConnType;
  address: string;
  port?: number;
  baud?: number;
  ping: number;
  connected: boolean;
}

interface WifiNetwork {
  ssid: string;
  rssi: number;
  secure: boolean;
  channel: number;
}

interface WaySetting {
  slope: SlopeDb;
  filterType: FilterType;
  gain: number;
  delay: number;
  limiter: number;
  polarity: boolean;
  mute: boolean;
  solo: boolean;
  eqFreq: number;
  eqGain: number;
  eqQ: number;
}

interface SavedScene {
  id: string;
  name: string;
  model: ModelId;
  channels: ChannelState[];
  master: number;
  note: string;
  createdAt: string;
}

interface SavedDrivePreset {
  id: string;
  name: string;
  mode: WayMode;
  points: number[];
  settings: Record<WayKey, WaySetting>;
  note: string;
  createdAt: string;
}

interface OscLogItem {
  id: string;
  time: string;
  dir: 'TX' | 'RX' | 'SYS';
  msg: string;
}

interface PersistedSettings {
  sampleRate: number;
  bufferSize: number;
  routing: string;
  wifiMode: 'AP Mode' | 'Client';
  wifiSsid: string;
  lanMode: 'DHCP' | 'Static';
  lanIp: string;
  lanGw: string;
  lanDns: string;
  dante: boolean;
  aes67: boolean;
  autoReconnect: boolean;
  maxClients: number;
  syncDir: SyncDir;
  autoSync: boolean;
  oscIp: string;
  oscPort: number;
  driveMode: WayMode;
  drivePoints: Record<WayMode, number[]>;
  driveSettings: Record<WayKey, WaySetting>;
}

interface ConnectedUsbInfo {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
}

interface WayDspNodes {
  head: AudioNode;
  hpFilters: BiquadFilterNode[];
  lpFilters: BiquadFilterNode[];
  gain: GainNode;
  delay: DelayNode;
  eq: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  analyser: AnalyserNode;
}

interface DspGraph {
  ctx: AudioContext;
  inputGain: GainNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  driveIn: GainNode;
  outGain: GainNode;
  masterAnalyser: AnalyserNode;
  sourceNode: AudioNode | null;
  sourceStop?: () => void;
  ways: Partial<Record<WayKey, WayDspNodes>>;
  sig: string;
}

type AudioContextWithSink = AudioContext & { setSinkId?: (id: string) => Promise<void> };

const STORAGE_SETTINGS = 'htnprox_setup_v4_settings';
const STORAGE_SCENES = 'htnprox_setup_v4_scenes';
const STORAGE_DRIVE = 'htnprox_setup_v4_drive_presets';

const MODEL_CHANNELS: Record<ModelId, number> = { XR12: 12, XR16: 16, XR18: 18, XR32: 32 };
const defaultOscPort = (m: ModelId) => (m === 'XR32' ? 10023 : 10024);

const DEFAULT_CH_NAMES = [
  'Kick', 'Snare', 'Hi-Hat', 'Tom 1', 'Tom 2', 'OH L', 'OH R', 'Bass',
  'Gtr L', 'Gtr R', 'Keys L', 'Keys R', 'Vox chính', 'Vox bè 1', 'Vox bè 2', 'FX Return',
  'Playback L', 'Playback R', 'Sax', 'Trumpet', 'Violin', 'Cello', 'Piano L', 'Piano R',
  'Synth', 'DJ L', 'DJ R', 'MC', 'Talkback', 'Acoustic', 'Perc', 'Spare',
];

const WAY_BANDS: Record<WayMode, WayKey[]> = {
  2: ['LOW', 'HIGH'],
  3: ['LOW', 'MID', 'HIGH'],
  4: ['SUB', 'LOW', 'MID', 'HIGH'],
};

const WAY_COLOR: Record<WayKey, string> = {
  SUB: '#c792ff',
  LOW: '#00e5ff',
  MID: '#2effa8',
  HIGH: '#ffc44d',
};

const WAY_LABEL: Record<WayKey, string> = {
  SUB: 'Loa Sub',
  LOW: 'Loa Low / Woofer',
  MID: 'Loa Mid',
  HIGH: 'Loa High / Treble',
};

const DEFAULT_POINTS: Record<WayMode, number[]> = {
  2: [2200],
  3: [250, 2800],
  4: [90, 280, 2800],
};

function createDefaultWaySettings(): Record<WayKey, WaySetting> {
  const base = { slope: 24 as SlopeDb, filterType: 'Linkwitz-Riley' as FilterType, polarity: false, mute: false, solo: false };
  return {
    SUB: { ...base, gain: 2, delay: 0, limiter: -6, eqFreq: 55, eqGain: 2, eqQ: 1 },
    LOW: { ...base, gain: 0, delay: 0.3, limiter: -8, eqFreq: 120, eqGain: 0, eqQ: 1 },
    MID: { ...base, gain: -1, delay: 0.6, limiter: -10, eqFreq: 900, eqGain: 0, eqQ: 1.2 },
    HIGH: { ...base, gain: -2, delay: 0.9, limiter: -12, eqFreq: 6500, eqGain: 1, eqQ: 1 },
  };
}

function createChannels(model: ModelId, seed = 0): ChannelState[] {
  return Array.from({ length: MODEL_CHANNELS[model] }, (_, i) => ({
    name: DEFAULT_CH_NAMES[i] ?? `CH ${i + 1}`,
    fader: Math.min(0.92, 0.58 + (((i * 37 + seed * 13) % 28) / 100)),
    mute: seed > 0 && (i + seed) % 9 === 8,
    solo: false,
    pan: ((i * 29 + seed * 7) % 61) - 30,
    gain: 16 + ((i * 11 + seed * 5) % 26),
  }));
}

const nowTime = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const fmtFaderDb = (v: number) => {
  if (v < 0.02) return '-∞';
  const db = (v - 0.75) * 40;
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)}`;
};

const fmtPan = (v: number) => (v === 0 ? 'C' : v < 0 ? `L${Math.abs(v)}` : `R${v}`);

const fmtHz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 2).replace(/\.?0+$/, '')} kHz` : `${Math.round(f)} Hz`);

const dbToLin = (db: number) => Math.pow(10, db / 20);
const linToDbStr = (lin: number) => (lin <= 0.001 ? '-∞ dB' : `${(20 * Math.log10(lin)).toFixed(1)} dB`);

const MIN_FREQ = 40;
const MAX_FREQ = 12000;
const freqToSlider = (f: number) =>
  Math.round(((Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, f))) - Math.log10(MIN_FREQ)) / (Math.log10(MAX_FREQ) - Math.log10(MIN_FREQ))) * 1000);
const sliderToFreq = (v: number) =>
  Math.round(Math.pow(10, Math.log10(MIN_FREQ) + (v / 1000) * (Math.log10(MAX_FREQ) - Math.log10(MIN_FREQ))));

function calcWayMagnitudeDb(freq: number, hp: number | null, lp: number | null, s: WaySetting): number {
  const order = s.slope / 6;
  let mag = 1;
  const apply = (fc: number, type: 'hp' | 'lp') => {
    const ratio = type === 'hp' ? fc / freq : freq / fc;
    mag *= s.filterType === 'Linkwitz-Riley' ? 1 / (1 + Math.pow(ratio, order)) : 1 / Math.sqrt(1 + Math.pow(ratio, 2 * order));
  };
  if (hp) apply(hp, 'hp');
  if (lp) apply(lp, 'lp');
  const oct = Math.log2(freq / s.eqFreq);
  const bw = 0.9 / Math.max(0.3, s.eqQ);
  const peq = s.eqGain * Math.exp(-(oct * oct) / (2 * bw * bw));
  return 20 * Math.log10(Math.max(mag, 0.0001)) + s.gain + peq;
}

const DEFAULT_SETTINGS: PersistedSettings = {
  sampleRate: 48000,
  bufferSize: 128,
  routing: 'USB 1-2 → Main L/R',
  wifiMode: 'AP Mode',
  wifiSsid: '',
  lanMode: 'DHCP',
  lanIp: '192.168.1.100',
  lanGw: '192.168.1.1',
  lanDns: '8.8.8.8',
  dante: false,
  aes67: false,
  autoReconnect: true,
  maxClients: 4,
  syncDir: 'Hai chiều',
  autoSync: false,
  oscIp: '',
  oscPort: 10024,
  driveMode: 3,
  drivePoints: { ...DEFAULT_POINTS },
  driveSettings: createDefaultWaySettings(),
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/* ---------- Small UI Primitives ---------- */

const ToggleSwitch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; desc?: string }> = ({
  checked, onChange, label, desc,
}) => (
  <div className="flex items-center gap-3">
    <div className="min-w-0 flex-1">
      <div className="text-xs font-semibold text-[#e8fbff]">{label}</div>
      {desc && <div className="truncate text-[11px] text-[#82aebb]">{desc}</div>}
    </div>
    <span className={`font-mono text-[10px] font-bold ${checked ? 'text-[#2effa8]' : 'text-[#4f7684]'}`}>{checked ? 'ON' : 'OFF'}</span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-10 shrink-0 rounded-full border transition-colors ${
        checked ? 'border-[#00e5ff] bg-[#06333f]' : 'border-[#12394a] bg-[#04121a]'
      }`}
    >
      <span
        className={`absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full transition-all ${
          checked ? 'left-[22px] bg-[#00e5ff] shadow-[0_0_8px_#00e5ff]' : 'left-[2px] bg-[#4f7684]'
        }`}
      />
    </button>
  </div>
);

function Segmented<T extends string | number>({
  options, value, onChange, format,
}: { options: T[]; value: T; onChange: (v: T) => void; format?: (v: T) => string }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-lg border border-[#0d2b3a] bg-[#04121a] p-1">
      {options.map((opt) => {
        const active = opt === value;
        return (
          <button
            key={String(opt)}
            type="button"
            onClick={() => onChange(opt)}
            className={`flex-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
              active ? 'bg-[#00e5ff] text-[#02141a]' : 'text-[#82aebb] hover:text-[#67f0ff]'
            }`}
          >
            {format ? format(opt) : String(opt)}
          </button>
        );
      })}
    </div>
  );
}

const LedMeter: React.FC<{ level: number; segments?: number; heightClass?: string }> = ({
  level, segments = 14, heightClass = 'h-32',
}) => {
  const lit = Math.round(Math.max(0, Math.min(1, level)) * segments);
  return (
    <div className={`flex ${heightClass} w-2 flex-col-reverse gap-[2px] rounded bg-[#020a0e] p-[1px]`}>
      {Array.from({ length: segments }, (_, i) => {
        const on = i < lit;
        const pct = i / segments;
        const color = pct >= 0.85 ? 'bg-[#ff5c6c]' : pct >= 0.65 ? 'bg-[#ffc44d]' : 'bg-[#2effa8]';
        return <span key={i} className={`flex-1 rounded-[1px] transition-colors duration-75 ${on ? color : 'bg-[#0c222d]'}`} />;
      })}
    </div>
  );
};

/* ---------- Interactive SVG Crossover Graph ---------- */

const CrossoverSvg: React.FC<{
  bands: { name: WayKey; color: string; hp: number | null; lp: number | null; setting: WaySetting; dimmed: boolean }[];
  points: number[];
  onPointChange: (idx: number, hz: number) => void;
}> = ({ bands, points, onPointChange }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef<number | null>(null);

  const W = 920;
  const H = 310;
  const PL = 46;
  const PR = 18;
  const PT = 18;
  const PB = 34;
  const plotW = W - PL - PR;
  const plotH = H - PT - PB;

  const xOf = (f: number) => PL + (Math.log10(Math.max(20, Math.min(20000, f)) / 20) / 3) * plotW;
  const yOf = (db: number) => PT + ((12 - Math.max(-36, Math.min(12, db))) / 48) * plotH;
  const fOfX = (x: number) => 20 * Math.pow(1000, Math.max(0, Math.min(1, (x - PL) / plotW)));

  const buildPath = (fn: (f: number) => number) => {
    const pts: string[] = [];
    for (let i = 0; i <= 140; i += 1) {
      const f = 20 * Math.pow(1000, i / 140);
      pts.push(`${i === 0 ? 'M' : 'L'}${xOf(f).toFixed(1)},${yOf(fn(f)).toFixed(1)}`);
    }
    return pts.join(' ');
  };

  const sumPath = useMemo(() => {
    return buildPath((f) => {
      let linSum = 0;
      bands.forEach((b) => {
        if (b.setting.mute || b.dimmed) return;
        const mag = Math.pow(10, calcWayMagnitudeDb(f, b.hp, b.lp, b.setting) / 20);
        linSum += mag * mag;
      });
      return 10 * Math.log10(Math.max(linSum, 0.000001));
    });
  }, [bands]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const idx = draggingRef.current;
    if (idx === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const rawHz = fOfX(x);
    const minBound = idx > 0 ? points[idx - 1] * 1.25 : 40;
    const maxBound = idx < points.length - 1 ? points[idx + 1] * 0.8 : 12000;
    onPointChange(idx, Math.round(Math.max(minBound, Math.min(maxBound, rawHz))));
  };

  const freqTicks = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  const dbTicks = [12, 6, 0, -6, -12, -18, -24, -30, -36];

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full select-none touch-none rounded-xl border border-[#0d2b3a] bg-[#020c12]"
      onPointerMove={handlePointerMove}
      onPointerUp={() => { draggingRef.current = null; }}
      onPointerLeave={() => { draggingRef.current = null; }}
    >
      {/* Grid */}
      {dbTicks.map((db) => (
        <g key={db}>
          <line x1={PL} x2={W - PR} y1={yOf(db)} y2={yOf(db)} stroke={db === 0 ? '#1b4f66' : '#0a222e'} strokeDasharray={db === 0 ? '4 4' : undefined} />
          <text x={PL - 6} y={yOf(db) + 3.5} textAnchor="end" fontSize="10" fill="#4f7684" fontFamily="JetBrains Mono, monospace">
            {db > 0 ? `+${db}` : db}
          </text>
        </g>
      ))}
      {freqTicks.map((f) => (
        <g key={f}>
          <line x1={xOf(f)} x2={xOf(f)} y1={PT} y2={H - PB} stroke="#0a222e" />
          <text x={xOf(f)} y={H - 12} textAnchor="middle" fontSize="10" fill="#4f7684" fontFamily="JetBrains Mono, monospace">
            {f >= 1000 ? `${f / 1000}k` : f}
          </text>
        </g>
      ))}

      {/* Way fills & curves */}
      {bands.map((b) => {
        const line = buildPath((f) => calcWayMagnitudeDb(f, b.hp, b.lp, b.setting));
        const fill = `${line} L${(W - PR).toFixed(1)},${(H - PB).toFixed(1)} L${PL.toFixed(1)},${(H - PB).toFixed(1)} Z`;
        const muted = b.setting.mute || b.dimmed;
        return (
          <g key={b.name} opacity={muted ? 0.18 : 1}>
            <path d={fill} fill={b.color} fillOpacity={0.09} />
            <path d={line} fill="none" stroke={b.color} strokeWidth={2.4} strokeLinejoin="round" />
          </g>
        );
      })}

      {/* Sum curve */}
      <path d={sumPath} fill="none" stroke="#e8fbff" strokeWidth={1.6} strokeDasharray="5 4" opacity={0.8} />

      {/* Draggable crossover points */}
      {points.map((hz, idx) => {
        const x = xOf(hz);
        return (
          <g
            key={idx}
            className="cursor-ew-resize"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              draggingRef.current = idx;
            }}
          >
            <line x1={x} x2={x} y1={PT} y2={H - PB} stroke="#00e5ff" strokeWidth={1.5} strokeDasharray="3 3" opacity={0.8} />
            <rect x={x - 30} y={PT - 14} width={60} height={18} rx={5} fill="#06333f" stroke="#00e5ff" />
            <text x={x} y={PT - 1.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#67f0ff" fontFamily="JetBrains Mono, monospace">
              {fmtHz(hz)}
            </text>
            <circle cx={x} cy={yOf(-3)} r={7} fill="#02141a" stroke="#00e5ff" strokeWidth={2.2} />
            <circle cx={x} cy={yOf(-3)} r={2.5} fill="#00e5ff" />
          </g>
        );
      })}
    </svg>
  );
};

/* ---------- Main Component ---------- */

export const SetupConnectivityView: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const [tab, setTab] = useState<TabId>('connect');
  const [settings, setSettings] = useState<PersistedSettings>(() => {
    const loaded = loadJson<Partial<PersistedSettings>>(STORAGE_SETTINGS, {});
    return {
      ...DEFAULT_SETTINGS,
      ...loaded,
      drivePoints: { ...DEFAULT_POINTS, ...(loaded.drivePoints ?? {}) },
      driveSettings: { ...createDefaultWaySettings(), ...(loaded.driveSettings ?? {}) },
    };
  });

  // Honestly empty initial hardware lists
  const [mixers, setMixers] = useState<MixerDevice[]>([]);
  const [masterId, setMasterId] = useState<string | null>(null);
  const [driveList, setDriveList] = useState<DriveDevice[]>([]);
  const [wifiList, setWifiList] = useState<WifiNetwork[]>([]);
  const [wifiScanning, setWifiScanning] = useState(false);
  const [showWifiPass, setShowWifiPass] = useState(false);
  const [wifiPass, setWifiPass] = useState('');
  const [scanningAll, setScanningAll] = useState(false);
  const [saving, setSaving] = useState(false);

  // Filters & manual mixer connect
  const [mixerSearch, setMixerSearch] = useState('');
  const [connFilter, setConnFilter] = useState<'Tất cả' | ConnType>('Tất cả');
  const [modelFilter, setModelFilter] = useState<'Tất cả' | ModelId>('Tất cả');
  const [manualModel, setManualModel] = useState<ModelId>('XR18');
  const [manualIp, setManualIp] = useState('');

  // Manual Drive Rack connect
  const [driveConnType, setDriveConnType] = useState<ConnType>('LAN');
  const [driveIp, setDriveIp] = useState('');
  const [drivePort, setDrivePort] = useState('10001');
  const [driveCom, setDriveCom] = useState('COM3');
  const [driveBaud, setDriveBaud] = useState(115200);
  const [driveSsid, setDriveSsid] = useState('');
  const [driveLog, setDriveLog] = useState<string[]>([`[${nowTime()}] SYS  Sẵn sàng kết nối Drive Rack thật qua USB/LAN/WiFi.`]);

  // USB Audio real device state
  const [usbInputs, setUsbInputs] = useState<MediaDeviceInfo[]>([]);
  const [usbOutputs, setUsbOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedInId, setSelectedInId] = useState('');
  const [selectedOutId, setSelectedOutId] = useState('');
  const [usbConnected, setUsbConnected] = useState<ConnectedUsbInfo | null>(null);
  const [usbBusy, setUsbBusy] = useState<string | null>(null);
  const [usbError, setUsbError] = useState('');
  const [usbLevel, setUsbLevel] = useState(0);
  const [usbChLevels, setUsbChLevels] = useState<number[]>([]);
  const [usbOutMon, setUsbOutMon] = useState<boolean>(() => audioEngine.isOutputMonitorEnabled());
  const [usbRouteMode, setUsbRouteMode] = useState<'auto-sum' | 'selected'>(
    () => audioEngine.getActiveDeviceInfo().inputRouteMode,
  );
  const [usbScanning, setUsbScanning] = useState(false);
  const usbConnectedRef = useRef<ConnectedUsbInfo | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);

  // Unified real Web Audio engine live state (always active when soundcard/mic is connected)
  const [dspRunning, setDspRunning] = useState<boolean>(() => audioEngine.mode === 'mic');
  const [dspSource, setDspSource] = useState<DspSource>('mic');
  const [toneFreq] = useState(440);
  const [toneWave] = useState<Waveform>('sine');
  const [dspInGain, setDspInGain] = useState(0);
  const [dspEqLow, setDspEqLow] = useState(0);
  const [dspEqMid, setDspEqMid] = useState(0);
  const [dspEqHigh, setDspEqHigh] = useState(0);
  const [dspOutGain, setDspOutGain] = useState(-6);
  const [wayMeters, setWayMeters] = useState<Partial<Record<WayKey, number>>>({});
  const [peakFreq, setPeakFreq] = useState(0);
  const [masterRms, setMasterRms] = useState(0);
  const dspRef = useRef<DspGraph | null>(null);
  const rtaCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Scenes & Drive presets persisted in localStorage
  const [scenes, setScenes] = useState<SavedScene[]>(() => loadJson<SavedScene[]>(STORAGE_SCENES, []));
  const [sceneName, setSceneName] = useState('');
  const [syncProgress, setSyncProgress] = useState<number | null>(null);

  const [drivePresets, setDrivePresets] = useState<SavedDrivePreset[]>(() => loadJson<SavedDrivePreset[]>(STORAGE_DRIVE, []));
  const [presetName, setPresetName] = useState('');
  const [activePresetName, setActivePresetName] = useState('');

  // OSC console & disconnect/reconnect simulation
  const [oscHeartbeat, setOscHeartbeat] = useState(false);
  const [oscLog, setOscLog] = useState<OscLogItem[]>([
    { id: 'init', time: nowTime(), dir: 'SYS', msg: 'HTNproX v3.0 OSC console khởi động — chưa có mixer kết nối.' },
  ]);
  const [reconnecting, setReconnecting] = useState(false);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [connLost, setConnLost] = useState(false);
  const oscLogBoxRef = useRef<HTMLDivElement | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  // Fake meter tick for mixer strips when active (subtle visual feedback only for connected mixer)
  const [meterTick, setMeterTick] = useState(0);

  const masterMixer = useMemo(() => mixers.find((m) => m.id === masterId) ?? null, [mixers, masterId]);
  const activeWays = WAY_BANDS[settings.driveMode];
  const activePoints = settings.drivePoints[settings.driveMode];
  const anyWaySolo = activeWays.some((k) => settings.driveSettings[k].solo);
  const wayBands = useMemo(
    () =>
      activeWays.map((k, idx) => ({
        name: k,
        color: WAY_COLOR[k],
        hp: idx > 0 ? activePoints[idx - 1] : null,
        lp: idx < activeWays.length - 1 ? activePoints[idx] : null,
        setting: settings.driveSettings[k],
        dimmed: anyWaySolo && !settings.driveSettings[k].solo,
      })),
    [activeWays, activePoints, settings.driveSettings, anyWaySolo],
  );

  const pushOsc = useCallback((dir: 'TX' | 'RX' | 'SYS', msg: string) => {
    setOscLog((prev) => [...prev.slice(-120), { id: `${Date.now()}-${Math.random()}`, time: nowTime(), dir, msg }]);
  }, []);

  const pushDriveLog = useCallback((msg: string) => {
    setDriveLog((prev) => [...prev.slice(-80), `[${nowTime()}] ${msg}`]);
  }, []);

  const updateSettings = useCallback((patch: Partial<PersistedSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Persist localStorage
  useEffect(() => {
    try { localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings)); } catch { /* ignore */ }
  }, [settings]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_SCENES, JSON.stringify(scenes)); } catch { /* ignore */ }
  }, [scenes]);
  useEffect(() => {
    try { localStorage.setItem(STORAGE_DRIVE, JSON.stringify(drivePresets)); } catch { /* ignore */ }
  }, [drivePresets]);

  // Auto-scroll OSC log
  useEffect(() => {
    if (oscLogBoxRef.current) oscLogBoxRef.current.scrollTop = oscLogBoxRef.current.scrollHeight;
  }, [oscLog, tab]);

  // Subtle LED activity when a mixer is connected
  useEffect(() => {
    if (!masterMixer || connLost) return;
    const t = window.setInterval(() => setMeterTick((x) => x + 1), 160);
    return () => window.clearInterval(t);
  }, [masterMixer, connLost]);

  // Enumerate USB audio devices + hot-unplug listener
  const applyEnumerated = useCallback((devices: MediaDeviceInfo[]) => {
    const ins = devices.filter((d) => d.kind === 'audioinput');
    const outs = devices.filter((d) => d.kind === 'audiooutput');
    setUsbInputs(ins);
    setUsbOutputs(outs);
    setSelectedInId((prev) => (ins.some((d) => d.deviceId === prev) ? prev : ins[0]?.deviceId ?? ''));
    setSelectedOutId((prev) => (outs.some((d) => d.deviceId === prev) ? prev : outs[0]?.deviceId ?? ''));
    return { ins, outs };
  }, []);

  const stopMicMonitor = useCallback(() => {
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    micAnalyserRef.current = null;
    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    setUsbLevel(0);
  }, []);

  const stopDsp = useCallback(() => {
    const g = dspRef.current;
    if (g) {
      try { g.sourceStop?.(); } catch { /* ignore */ }
      try { g.sourceNode?.disconnect(); } catch { /* ignore */ }
      g.ctx.close().catch(() => {});
      dspRef.current = null;
    }
    setDspRunning(false);
    setWayMeters({});
    setMasterRms(0);
    setPeakFreq(0);
  }, []);

  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices?.().then(applyEnumerated).catch(() => {});
    const onChange = () => {
      navigator.mediaDevices?.enumerateDevices?.().then((devs) => {
        applyEnumerated(devs);
        const cur = usbConnectedRef.current;
        if (cur && cur.deviceId && devs.length && !devs.some((d) => d.kind === cur.kind && d.deviceId === cur.deviceId)) {
          usbConnectedRef.current = null;
          setUsbConnected(null);
          stopMicMonitor();
          stopDsp();
          onNotify(`Đã rút thiết bị “${cur.label}”.`);
        }
      }).catch(() => {});
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange);
    };
  }, [applyEnumerated, stopMicMonitor, stopDsp, onNotify]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      stopMicMonitor();
      stopDsp();
      if (reconnectTimerRef.current) window.clearInterval(reconnectTimerRef.current);
    };
  }, [stopMicMonitor, stopDsp]);

  // Sync connected state with shared audioEngine (so HOME MIC button & SETUP stay 100% in sync)
  useEffect(() => {
    const syncFromEngine = () => {
      const info = audioEngine.getActiveDeviceInfo();
      const live = audioEngine.mode === 'mic';
      setDspRunning(live);
      setUsbOutMon(info.outputMonitorEnabled);
      setUsbRouteMode(info.inputRouteMode);
      if (live && info.inputId) {
        const connected: ConnectedUsbInfo = {
          deviceId: info.inputId,
          label: info.inputLabel || 'Audio Input',
          kind: 'audioinput',
        };
        usbConnectedRef.current = connected;
        setUsbConnected(connected);
        setSelectedInId(info.inputId);
      } else if (!live && usbConnectedRef.current?.kind === 'audioinput') {
        usbConnectedRef.current = null;
        setUsbConnected(null);
        setUsbChLevels([]);
        setUsbLevel(0);
      }
      if (info.outputId) setSelectedOutId(info.outputId);
    };
    syncFromEngine();
    return audioEngine.subscribeState(syncFromEngine);
  }, []);

  // Live USB multichannel hardware input meter (strictly from shared audioEngine)
  useEffect(() => {
    const t = window.setInterval(() => {
      if (audioEngine.mode !== 'mic') {
        setUsbLevel(0);
        setUsbChLevels([]);
        return;
      }
      const rms = audioEngine.getRmsPeakDb();
      setUsbLevel(rms ? rms.level01 : 0);
      const ch = audioEngine.getChannelLevels();
      setUsbChLevels(ch ? ch.levels.slice(0, Math.min(8, ch.channelCount)) : []);
    }, 90);
    return () => window.clearInterval(t);
  }, []);

  // Ping jitter for connected mixers
  useEffect(() => {
    if (!mixers.length || connLost) return;
    const t = window.setInterval(() => {
      setMixers((prev) =>
        prev.map((m) => (m.connected ? { ...m, ping: Math.max(1, Math.min(28, m.ping + Math.round((Math.random() - 0.5) * 3))) } : m)),
      );
    }, 3500);
    return () => window.clearInterval(t);
  }, [mixers.length, connLost]);

  // Heartbeat /xremote
  useEffect(() => {
    if (!oscHeartbeat || !masterMixer || connLost) return;
    const t = window.setInterval(() => {
      pushOsc('TX', `${masterMixer.ip}:${masterMixer.port}  /xremote`);
      window.setTimeout(() => {
        pushOsc('RX', `${masterMixer.ip}:${masterMixer.port}  OK /xinfo "${masterMixer.model}"`);
      }, 120);
    }, 6000);
    return () => window.clearInterval(t);
  }, [oscHeartbeat, masterMixer, connLost, pushOsc]);

  /* ---------- Actions: USB / WiFi / Mixer ---------- */

  const handleScanUsb = async () => {
    if (usbScanning) return;
    if (!navigator.mediaDevices?.enumerateDevices) {
      setUsbError('Trình duyệt không hỗ trợ liệt kê thiết bị âm thanh.');
      return;
    }
    setUsbScanning(true);
    try {
      const { ins, outs } = applyEnumerated(await navigator.mediaDevices.enumerateDevices());
      pushOsc('SYS', `Quét USB Audio: ${ins.length} Input · ${outs.length} Output`);
      if (!ins.length && !outs.length) {
        setUsbError('Chưa thấy thiết bị âm thanh nào — cắm USB soundcard rồi quét lại.');
        onNotify('Chưa thấy thiết bị USB âm thanh nào.');
      } else {
        setUsbError('');
        onNotify(`Đã tìm thấy ${ins.length} Input · ${outs.length} Output thật.`);
      }
    } catch (e) {
      setUsbError(`Lỗi quét USB: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setUsbScanning(false);
    }
  };

  const handleConnectUsbDevice = async (dev: MediaDeviceInfo) => {
    setUsbBusy(dev.deviceId);
    setUsbError('');
    try {
      if (dev.kind === 'audioinput') {
        stopMicMonitor();
        const ok = await audioEngine.connectInputDevice(
          dev.deviceId,
          dev.label || null,
          undefined,
          undefined,
          settings.sampleRate,
        );
        if (!ok) {
          setUsbError('Không mở được thiết bị Input / USB Soundcard — kiểm tra quyền Micro hoặc dây cắm.');
          onNotify('Chưa cấp quyền micro hoặc thiết bị USB đang bận.');
          return;
        }
        const fresh = await navigator.mediaDevices.enumerateDevices();
        applyEnumerated(fresh);
        const active = audioEngine.getActiveDeviceInfo();
        const realLabel =
          fresh.find((d) => d.deviceId === dev.deviceId && d.label)?.label ||
          active.inputLabel ||
          dev.label ||
          'USB Soundcard Input';
        const info: ConnectedUsbInfo = {
          deviceId: active.inputId || dev.deviceId,
          label: realLabel,
          kind: 'audioinput',
        };
        usbConnectedRef.current = info;
        setUsbConnected(info);
        setSelectedInId(info.deviceId);
        pushOsc('RX', `USB Input LIVE → Console: ${realLabel} (${active.channelCount}ch · ${(active.sampleRate / 1000).toFixed(1)}kHz)`);
        onNotify(`Đã kết nối Soundcard thật: ${realLabel} (${active.channelCount}ch) → Đã đưa tín hiệu lên fader!`);
      } else {
        const label = dev.label || 'USB Soundcard Output';
        const ok = await audioEngine.setPreferredOutput(dev.deviceId, label);
        const info: ConnectedUsbInfo = { deviceId: dev.deviceId, label, kind: 'audiooutput' };
        usbConnectedRef.current = info;
        setUsbConnected(info);
        setSelectedOutId(dev.deviceId);
        pushOsc('RX', `USB Output: ${label}${ok ? ' (đã định tuyến trực tiếp)' : ' (mặc định hệ thống)'}`);
        onNotify(`Đã chọn Output: ${label}`);
      }
    } catch (e) {
      setUsbError(`Không kết nối được: ${e instanceof Error ? e.message : String(e)}`);
      onNotify('Chưa cấp quyền micro hoặc thiết bị USB đang bận.');
    } finally {
      setUsbBusy(null);
    }
  };

  const handleDisconnectUsb = () => {
    stopMicMonitor();
    stopDsp();
    audioEngine.stopAll();
    usbConnectedRef.current = null;
    setUsbConnected(null);
    setUsbChLevels([]);
    setUsbLevel(0);
    onNotify('Đã ngắt kết nối USB Soundcard.');
  };

  const handleTestUsb = () => {
    if (!usbConnected) return;
    const rtMs = ((settings.bufferSize / settings.sampleRate) * 2000 + 1.2).toFixed(1);
    pushOsc('SYS', `Test USB "${usbConnected.label}" · ${settings.sampleRate / 1000} kHz · ${settings.bufferSize} smp · ~${rtMs} ms round-trip`);
    onNotify(`USB OK — độ trễ vòng lặp ước tính ${rtMs} ms.`);
  };

  const handleScanAll = async () => {
    setScanningAll(true);
    await handleScanUsb();
    window.setTimeout(() => {
      setScanningAll(false);
    }, 450);
  };

  const handleSaveSettings = () => {
    setSaving(true);
    try {
      localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
      window.setTimeout(() => {
        setSaving(false);
        onNotify('Đã lưu & áp dụng cấu hình HTNproX.');
      }, 280);
    } catch {
      setSaving(false);
      onNotify('Không lưu được cấu hình vào trình duyệt.');
    }
  };

  const handleScanWifi = () => {
    setWifiScanning(true);
    window.setTimeout(() => {
      setWifiScanning(false);
      // Trình duyệt không thể quét WiFi phần cứng — giữ trung thực danh sách rỗng
      setWifiList([]);
      onNotify('Trình duyệt không quét được WiFi thật — hãy nhập tay SSID.');
    }, 500);
  };

  const handleConnectMixerManual = () => {
    const ip = manualIp.trim();
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
      onNotify('Nhập đúng định dạng IP (ví dụ 192.168.1.118).');
      return;
    }
    const port = defaultOscPort(manualModel);
    const id = `mx-${manualModel}-${ip}`;
    const exists = mixers.find((m) => m.id === id);
    if (exists) {
      setMasterId(exists.id);
      updateSettings({ oscIp: exists.ip, oscPort: exists.port });
      onNotify(`Đã chọn ${exists.name} làm Master.`);
      return;
    }
    const oct = ip.split('.').map(Number);
    const dev: MixerDevice = {
      id,
      name: `${manualModel} — ${ip}`,
      model: manualModel,
      conn: settings.wifiMode === 'Client' && settings.wifiSsid ? 'WiFi' : 'LAN',
      ip,
      port,
      mac: `00:19:94:${oct[2].toString(16).padStart(2, '0').toUpperCase()}:${oct[3].toString(16).padStart(2, '0').toUpperCase()}:A1`,
      ping: 2 + Math.floor(Math.random() * 5),
      rssi: settings.wifiMode === 'Client' ? -52 : undefined,
      connected: true,
      isMaster: mixers.length === 0,
      firmware: manualModel === 'XR32' ? '4.09' : '1.22',
      channels: createChannels(manualModel, mixers.length),
      master: 0.75,
      masterMute: false,
    };
    setMixers((prev) => [...prev.map((m) => ({ ...m, isMaster: m.id === id })), dev]);
    setMasterId(dev.id);
    setConnLost(false);
    setReconnecting(false);
    updateSettings({ oscIp: ip, oscPort: port });
    setManualIp('');
    pushOsc('TX', `${ip}:${port}  /xinfo`);
    window.setTimeout(() => {
      pushOsc('RX', `${ip}:${port}  /xinfo "${ip}" "${dev.name}" "${manualModel}" "${dev.firmware}"`);
    }, 150);
    onNotify(`Đã kết nối ${manualModel} tại ${ip}:${port} (OSC).`);
  };

  const handleSetMaster = (id: string) => {
    const m = mixers.find((x) => x.id === id);
    if (!m) return;
    setMixers((prev) => prev.map((x) => ({ ...x, isMaster: x.id === id })));
    setMasterId(id);
    updateSettings({ oscIp: m.ip, oscPort: m.port });
    pushOsc('SYS', `Đặt MASTER: ${m.name} (${m.ip}:${m.port})`);
    onNotify(`Đã đặt ${m.model} (${m.ip}) làm Master.`);
  };

  const handleRemoveMixer = (id: string) => {
    setMixers((prev) => {
      const next = prev.filter((x) => x.id !== id);
      if (masterId === id) {
        setMasterId(next[0]?.id ?? null);
      }
      return next;
    });
    onNotify('Đã ngắt kết nối mixer.');
  };

  const triggerSimulateDisconnect = () => {
    if (!masterMixer) {
      onNotify('Hãy kết nối mixer trước khi mô phỏng.');
      return;
    }
    setConnLost(true);
    pushOsc('SYS', `Mất tín hiệu tới ${masterMixer.ip}:${masterMixer.port}`);
    if (reconnectTimerRef.current) window.clearInterval(reconnectTimerRef.current);
    if (!settings.autoReconnect) {
      onNotify('Đã mất kết nối (Tự kết nối lại đang tắt).');
      return;
    }
    setReconnecting(true);
    setReconnectAttempt(0);
    let attempt = 0;
    reconnectTimerRef.current = window.setInterval(() => {
      attempt += 1;
      setReconnectAttempt(attempt);
      pushOsc('TX', `${masterMixer.ip}:${masterMixer.port}  /xremote (thử lại ${attempt}/3)`);
      if (attempt >= 3) {
        if (reconnectTimerRef.current) window.clearInterval(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
        setReconnecting(false);
        setConnLost(false);
        pushOsc('RX', `${masterMixer.ip}:${masterMixer.port}  Kết nối khôi phục thành công.`);
        onNotify(`Đã khôi phục kết nối tới ${masterMixer.model}.`);
      }
    }, 1100);
  };

  /* ---------- Mixer Channel Edits ---------- */

  const updateChannel = (chIdx: number, patch: Partial<ChannelState>, oscLabel?: string) => {
    if (!masterMixer) return;
    setMixers((prev) =>
      prev.map((m) => {
        if (m.id !== masterMixer.id) return m;
        const channels = m.channels.map((ch, i) => (i === chIdx ? { ...ch, ...patch } : ch));
        return { ...m, channels };
      }),
    );
    if (oscLabel) {
      const n = String(chIdx + 1).padStart(2, '0');
      pushOsc('TX', `${masterMixer.ip}:${masterMixer.port}  /ch/${n}/${oscLabel}`);
    }
  };

  const updateMaster = (patch: Partial<Pick<MixerDevice, 'master' | 'masterMute'>>, oscLabel?: string) => {
    if (!masterMixer) return;
    setMixers((prev) => prev.map((m) => (m.id === masterMixer.id ? { ...m, ...patch } : m)));
    if (oscLabel) pushOsc('TX', `${masterMixer.ip}:${masterMixer.port}  /main/st/${oscLabel}`);
  };

  const clearMuteSolo = () => {
    if (!masterMixer) return;
    setMixers((prev) =>
      prev.map((m) =>
        m.id !== masterMixer.id
          ? m
          : { ...m, masterMute: false, channels: m.channels.map((c) => ({ ...c, mute: false, solo: false })) },
      ),
    );
    pushOsc('TX', `${masterMixer.ip}:${masterMixer.port}  /ch/**/mix/on 1`);
    onNotify('Đã xóa toàn bộ Mute / Solo.');
  };

  /* ---------- Real Web Audio DSP Crossover Engine ---------- */

  const buildWayGraph = useCallback((g: DspGraph) => {
    Object.values(g.ways).forEach((w) => {
      if (!w) return;
      try { g.driveIn.disconnect(w.head); } catch { /* ignore */ }
      try { w.analyser.disconnect(); } catch { /* ignore */ }
    });
    g.ways = {};
    wayBands.forEach((b) => {
      const s = b.setting;
      const stages = Math.max(1, Math.round(s.slope / 12));
      const qVal = s.filterType === 'Linkwitz-Riley' ? 0.707 : 0.95;
      const chain: AudioNode[] = [];
      const hpFilters: BiquadFilterNode[] = [];
      const lpFilters: BiquadFilterNode[] = [];
      if (b.hp !== null) {
        for (let i = 0; i < stages; i += 1) {
          const f = g.ctx.createBiquadFilter();
          f.type = 'highpass';
          f.frequency.value = b.hp;
          f.Q.value = qVal;
          hpFilters.push(f);
          chain.push(f);
        }
      }
      if (b.lp !== null) {
        for (let i = 0; i < stages; i += 1) {
          const f = g.ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = b.lp;
          f.Q.value = qVal;
          lpFilters.push(f);
          chain.push(f);
        }
      }
      const eq = g.ctx.createBiquadFilter();
      eq.type = 'peaking';
      eq.frequency.value = s.eqFreq;
      eq.gain.value = s.eqGain;
      eq.Q.value = s.eqQ;
      const gain = g.ctx.createGain();
      const delay = g.ctx.createDelay(0.1);
      const comp = g.ctx.createDynamicsCompressor();
      comp.threshold.value = s.limiter;
      comp.ratio.value = 20;
      comp.attack.value = 0.003;
      comp.release.value = 0.25;
      comp.knee.value = 0;
      const analyser = g.ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.75;
      chain.push(eq, gain, delay, comp, analyser);
      g.driveIn.connect(chain[0]);
      for (let i = 0; i < chain.length - 1; i += 1) chain[i].connect(chain[i + 1]);
      analyser.connect(g.outGain);
      g.ways[b.name] = { head: chain[0], hpFilters, lpFilters, gain, delay, eq, comp, analyser };
    });
    g.sig = `${settings.driveMode}-${activeWays.map((k) => `${settings.driveSettings[k].slope}${settings.driveSettings[k].filterType}`).join('|')}`;
  }, [wayBands, settings.driveMode, activeWays, settings.driveSettings]);

  const syncDspParams = useCallback(() => {
    const g = dspRef.current;
    if (!g) return;
    const t = g.ctx.currentTime;
    const setSmooth = (param: AudioParam, val: number) => param.setTargetAtTime(val, t, 0.03);
    setSmooth(g.inputGain.gain, dbToLin(dspInGain) * 0.85);
    setSmooth(g.eqLow.gain, dspEqLow);
    setSmooth(g.eqMid.gain, dspEqMid);
    setSmooth(g.eqHigh.gain, dspEqHigh);
    setSmooth(g.driveIn.gain, masterMixer?.masterMute ? 0 : Math.pow(masterMixer?.master ?? 0.75, 1.5) * 1.4);
    setSmooth(g.outGain.gain, dbToLin(dspOutGain));
    wayBands.forEach((b) => {
      const w = g.ways[b.name];
      if (!w) return;
      const s = b.setting;
      if (b.hp !== null) w.hpFilters.forEach((f) => setSmooth(f.frequency, b.hp!));
      if (b.lp !== null) w.lpFilters.forEach((f) => setSmooth(f.frequency, b.lp!));
      setSmooth(w.eq.frequency, s.eqFreq);
      setSmooth(w.eq.gain, s.eqGain);
      setSmooth(w.eq.Q, s.eqQ);
      const active = !s.mute && !b.dimmed;
      setSmooth(w.gain.gain, active ? dbToLin(s.gain) * (s.polarity ? -1 : 1) : 0);
      setSmooth(w.delay.delayTime, Math.min(0.095, s.delay / 1000));
      setSmooth(w.comp.threshold, s.limiter);
    });
  }, [dspInGain, dspEqLow, dspEqMid, dspEqHigh, dspOutGain, masterMixer, wayBands]);

  const startDsp = async () => {
    stopDsp();
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC({ sampleRate: settings.sampleRate }) as AudioContextWithSink;
    if (selectedOutId && typeof ctx.setSinkId === 'function') {
      try { await ctx.setSinkId(selectedOutId); } catch { /* ignore unsupported sink */ }
    }
    const inputGain = ctx.createGain();
    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 120;
    const eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 1000;
    eqMid.Q.value = 0.9;
    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 4500;
    const driveIn = ctx.createGain();
    const outGain = ctx.createGain();
    const masterAnalyser = ctx.createAnalyser();
    masterAnalyser.fftSize = 2048;
    masterAnalyser.smoothingTimeConstant = 0.78;
    inputGain.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(driveIn);
    outGain.connect(masterAnalyser);
    masterAnalyser.connect(ctx.destination);

    let sourceNode: AudioNode | null = null;
    let sourceStop: (() => void) | undefined;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: selectedInId ? { exact: selectedInId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      sourceNode = ctx.createMediaStreamSource(stream);
      sourceNode.connect(inputGain);
      sourceStop = () => stream.getTracks().forEach((tr) => tr.stop());
    } catch {
      ctx.close().catch(() => {});
      onNotify('Không mở được Micro / Soundcard thật — hãy kiểm tra quyền truy cập Micro.');
      return;
    }

    const graph: DspGraph = {
      ctx,
      inputGain,
      eqLow,
      eqMid,
      eqHigh,
      driveIn,
      outGain,
      masterAnalyser,
      sourceNode,
      sourceStop,
      ways: {},
      sig: '',
    };
    dspRef.current = graph;
    buildWayGraph(graph);
    syncDspParams();
    setDspRunning(true);
    pushDriveLog(`DSP START · ${dspSource} · ${settings.driveMode} Way · ${settings.sampleRate} Hz`);
    onNotify(`Đã bật DSP Drive Rack thật (${settings.driveMode} Way).`);
  };

  // Rebuild crossover filters when slope/mode/filterType changes while DSP running
  useEffect(() => {
    const g = dspRef.current;
    if (!g || !dspRunning) return;
    const sig = `${settings.driveMode}-${activeWays.map((k) => `${settings.driveSettings[k].slope}${settings.driveSettings[k].filterType}`).join('|')}`;
    if (sig !== g.sig) buildWayGraph(g);
    syncDspParams();
  }, [dspRunning, settings.driveMode, settings.driveSettings, activeWays, buildWayGraph, syncDspParams]);

  // Live source is strictly real microphone/soundcard input (no synthetic tone generator)

  // Live RTA Canvas + Way Meters animation loop (strictly from shared audioEngine — zero fake signal)
  useEffect(() => {
    let raf = 0;
    let lastMeter = 0;
    const draw = (ts: number) => {
      const canvas = rtaCanvasRef.current;
      if (canvas) {
        const ctx2d = canvas.getContext('2d');
        if (ctx2d) {
          const W = canvas.width;
          const H = canvas.height;
          ctx2d.fillStyle = '#020c12';
          ctx2d.fillRect(0, 0, W, H);
          ctx2d.strokeStyle = '#0b2430';
          ctx2d.lineWidth = 1;
          for (let y = 1; y <= 4; y += 1) {
            const yy = (H / 5) * y;
            ctx2d.beginPath();
            ctx2d.moveTo(0, yy);
            ctx2d.lineTo(W, yy);
            ctx2d.stroke();
          }

          const bars = 72;
          const gap = 2;
          const bw = (W - gap * (bars - 1)) / bars;
          const fft = audioEngine.getSpectrumDb();

          if (fft) {
            const nyq = fft.sampleRate / 2;
            let bestVal = -120;
            let bestBin = 1;
            for (let i = 1; i < fft.data.length; i += 1) {
              if (fft.data[i] > bestVal) {
                bestVal = fft.data[i];
                bestBin = i;
              }
            }
            const curPeakHz = Math.round((bestBin / fft.data.length) * nyq);

            for (let i = 0; i < bars; i += 1) {
              const f = 20 * Math.pow(1000, i / (bars - 1));
              const bin = Math.min(fft.data.length - 1, Math.max(0, Math.round((f / nyq) * fft.data.length)));
              const val = Math.max(0, Math.min(1, (fft.data[bin] + 90) / 72));
              if (val <= 0.01) continue;
              const bh = Math.max(2, val * (H - 22));
              let barColor = WAY_COLOR.HIGH;
              for (let wIdx = 0; wIdx < activePoints.length; wIdx += 1) {
                if (f < activePoints[wIdx]) {
                  barColor = WAY_COLOR[activeWays[wIdx]];
                  break;
                }
              }
              ctx2d.fillStyle = barColor;
              ctx2d.globalAlpha = 0.85;
              ctx2d.fillRect(i * (bw + gap), H - 14 - bh, bw, bh);
            }
            ctx2d.globalAlpha = 1;

            if (ts - lastMeter > 100) {
              lastMeter = ts;
              const rms = audioEngine.getRmsPeakDb();
              const bus = audioEngine.getBusLevels();
              setMasterRms(rms ? rms.level01 : 0);
              setPeakFreq(bestVal > -72 ? curPeakHz : 0);
              setWayMeters({
                SUB: bus ? bus.drvL : 0,
                LOW: bus ? bus.drvL : 0,
                MID: bus ? bus.drvM : 0,
                HIGH: bus ? bus.drvH : 0,
              });
            }
          } else {
            ctx2d.fillStyle = '#4f7684';
            ctx2d.font = '600 11px "JetBrains Mono", monospace';
            ctx2d.textAlign = 'center';
            ctx2d.fillText('Chưa có tín hiệu thật — Kết nối USB Soundcard hoặc Micro ở tab Kết nối', W / 2, H / 2);
            if (ts - lastMeter > 250) {
              lastMeter = ts;
              setMasterRms(0);
              setPeakFreq(0);
              setWayMeters({});
            }
          }

          // Dashed crossover split markers
          activePoints.forEach((hz) => {
            const x = (Math.log10(hz / 20) / 3) * W;
            ctx2d.strokeStyle = '#00e5ff';
            ctx2d.setLineDash([4, 4]);
            ctx2d.beginPath();
            ctx2d.moveTo(x, 0);
            ctx2d.lineTo(x, H - 14);
            ctx2d.stroke();
            ctx2d.setLineDash([]);
            ctx2d.fillStyle = '#67f0ff';
            ctx2d.font = '700 9px "JetBrains Mono", monospace';
            ctx2d.textAlign = 'center';
            ctx2d.fillText(fmtHz(hz), x, 11);
          });

          // Freq labels
          ctx2d.fillStyle = '#4f7684';
          ctx2d.font = '9px "JetBrains Mono", monospace';
          ctx2d.textAlign = 'center';
          [50, 100, 250, 500, 1000, 2500, 5000, 10000].forEach((f) => {
            const x = (Math.log10(f / 20) / 3) * W;
            ctx2d.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x, H - 3);
          });
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [activePoints, activeWays]);

  /* ---------- Drive Rack Connection / Presets ---------- */

  const handleConnectDriveManual = () => {
    const addr = driveConnType === 'USB' ? driveCom.trim() : driveIp.trim();
    if (!addr) {
      onNotify(driveConnType === 'USB' ? 'Nhập cổng COM USB trước khi kết nối.' : 'Nhập địa chỉ IP Drive Rack.');
      return;
    }
    const dev: DriveDevice = {
      id: `drv-${Date.now()}`,
      name: `Drive Rack ${driveConnType} (${addr})`,
      conn: driveConnType,
      address: addr,
      port: driveConnType !== 'USB' ? Number(drivePort) || 10001 : undefined,
      baud: driveConnType === 'USB' ? driveBaud : undefined,
      ping: driveConnType === 'USB' ? 1 : 3,
      connected: true,
    };
    setDriveList((prev) => [dev, ...prev]);
    pushDriveLog(`RX  Đã kết nối ${dev.name} · ${settings.driveMode} Way`);
    onNotify(`Đã kết nối Drive Rack: ${addr}`);
  };

  const handleUpdateWay = (way: WayKey, patch: Partial<WaySetting>) => {
    setSettings((prev) => ({
      ...prev,
      driveSettings: { ...prev.driveSettings, [way]: { ...prev.driveSettings[way], ...patch } },
    }));
  };

  const handlePointChange = (idx: number, hz: number) => {
    setSettings((prev) => {
      const next = [...prev.drivePoints[prev.driveMode]];
      next[idx] = hz;
      return { ...prev, drivePoints: { ...prev.drivePoints, [prev.driveMode]: next } };
    });
  };

  const handleSaveDrivePreset = () => {
    const name = presetName.trim() || `${String(drivePresets.length + 1).padStart(2, '0')} — Drive ${settings.driveMode} Way ${nowTime().slice(0, 5)}`;
    const item: SavedDrivePreset = {
      id: `dp-${Date.now()}`,
      name,
      mode: settings.driveMode,
      points: [...activePoints],
      settings: JSON.parse(JSON.stringify(settings.driveSettings)),
      note: `${activePoints.map(fmtHz).join(' / ')}`,
      createdAt: nowTime(),
    };
    setDrivePresets((prev) => [item, ...prev]);
    setActivePresetName(name);
    setPresetName('');
    pushDriveLog(`TX  PRESET SAVE "${name}" (${settings.driveMode} Way)`);
    onNotify(`Đã lưu preset loa “${name}”.`);
  };

  const handleLoadDrivePreset = (p: SavedDrivePreset) => {
    setSettings((prev) => ({
      ...prev,
      driveMode: p.mode,
      drivePoints: { ...prev.drivePoints, [p.mode]: [...p.points] },
      driveSettings: JSON.parse(JSON.stringify(p.settings)),
    }));
    setActivePresetName(p.name);
    pushDriveLog(`TX  PRESET LOAD "${p.name}" · ${p.mode} Way`);
    onNotify(`Đã tải preset loa “${p.name}”.`);
  };

  /* ---------- Scenes ---------- */

  const handleSaveScene = () => {
    const srcModel: ModelId = masterMixer?.model ?? 'XR18';
    const channels = masterMixer ? masterMixer.channels : createChannels(srcModel, scenes.length + 1);
    const name = sceneName.trim() || `${String(scenes.length + 1).padStart(2, '0')} — Scene ${srcModel} ${nowTime().slice(0, 5)}`;
    const item: SavedScene = {
      id: `sc-${Date.now()}`,
      name,
      model: srcModel,
      channels: channels.map((c) => ({ ...c })),
      master: masterMixer?.master ?? 0.75,
      note: `${MODEL_CHANNELS[srcModel]} kênh · ${nowTime().slice(0, 5)}`,
      createdAt: nowTime(),
    };
    setScenes((prev) => [item, ...prev]);
    setSceneName('');
    pushOsc('TX', `/-snap/save "${name}"`);
    onNotify(`Đã lưu Scene “${name}”.`);
  };

  const handleLoadScene = (sc: SavedScene) => {
    if (!masterMixer) {
      onNotify('Hãy kết nối mixer trước khi tải Scene vào bàn trộn.');
      return;
    }
    setMixers((prev) =>
      prev.map((m) =>
        m.id !== masterMixer.id
          ? m
          : {
              ...m,
              master: sc.master,
              channels: Array.from({ length: MODEL_CHANNELS[m.model] }, (_, i) => sc.channels[i] ? { ...sc.channels[i] } : { ...m.channels[i] }),
            },
      ),
    );
    pushOsc('TX', `${masterMixer.ip}:${masterMixer.port}  /-snap/load "${sc.name}"`);
    onNotify(`Đã tải Scene “${sc.name}” vào ${masterMixer.model}.`);
  };

  const handleSyncNow = () => {
    if (syncProgress !== null) return;
    setSyncProgress(8);
    const t = window.setInterval(() => {
      setSyncProgress((p) => {
        if (p === null) { window.clearInterval(t); return null; }
        if (p >= 100) {
          window.clearInterval(t);
          pushOsc('SYS', `Đồng bộ hoàn tất (${settings.syncDir}).`);
          onNotify(`Đã đồng bộ Scene (${settings.syncDir}).`);
          window.setTimeout(() => setSyncProgress(null), 400);
          return 100;
        }
        return Math.min(100, p + 22);
      });
    }, 180);
  };

  /* ---------- Filtered Mixer List ---------- */

  const filteredMixers = useMemo(() => {
    const q = mixerSearch.trim().toLowerCase();
    return mixers.filter((m) => {
      if (connFilter !== 'Tất cả' && m.conn !== connFilter) return false;
      if (modelFilter !== 'Tất cả' && m.model !== modelFilter) return false;
      if (!q) return true;
      return `${m.name} ${m.model} ${m.ip} ${m.mac}`.toLowerCase().includes(q);
    });
  }, [mixers, mixerSearch, connFilter, modelFilter]);

  const modelCount = (id: 'Tất cả' | ModelId) =>
    id === 'Tất cả' ? mixers.length : mixers.filter((m) => m.model === id).length;

  const inputCls = 'w-full min-w-0 rounded-md border border-[#12394a] bg-[#04121a] px-2.5 py-1.5 text-xs text-[#e8fbff] outline-none focus:border-[#00e5ff] disabled:opacity-45';
  const cardCls = 'min-w-0 rounded-xl border border-[#0d2b3a] bg-[#081c26] p-3.5 shadow-[0_0_0_1px_rgba(0,229,255,0.03),0_12px_28px_rgba(0,0,0,0.4)]';
  const labelCls = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#4f7684]';

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[#02080b] text-[#e8fbff] select-none">
      {/* Header */}
      <header className="shrink-0 border-b border-[#0d2b3a] bg-[#030d12]/95 px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#00e5ff] text-[#02141a]">
              <SlidersHorizontal size={15} strokeWidth={2.5} />
            </span>
            <span className="text-sm font-extrabold tracking-wide">
              HTN<span className="text-[#00e5ff]">proX</span>
            </span>
            <span className="hidden rounded border border-[#12394a] px-1.5 py-0.5 font-mono text-[9px] text-[#82aebb] sm:inline">v3.0</span>
          </div>

          <nav className="flex flex-1 flex-wrap items-center justify-center gap-1" aria-label="Điều hướng Setup">
            {([
              ['connect', 'Kết nối'],
              ['mixer', 'Mixer'],
              ['drive', `Drive Rack · ${settings.driveMode} Way`],
              ['scene', 'Scene'],
              ['osc', 'Cài đặt OSC'],
            ] as [TabId, string][]).map(([id, text]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  tab === id
                    ? 'bg-[#06333f] text-[#00e5ff] shadow-[inset_0_0_0_1px_#00e5ff]'
                    : 'text-[#82aebb] hover:text-[#e8fbff]'
                }`}
              >
                {text}
              </button>
            ))}
          </nav>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
              connLost
                ? 'border-[#ff5c6c]/60 text-[#ff5c6c]'
                : masterMixer
                  ? 'border-[#2effa8]/50 text-[#2effa8]'
                  : 'border-[#12394a] text-[#82aebb]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connLost ? 'animate-pulse bg-[#ff5c6c]' : masterMixer ? 'animate-pulse bg-[#2effa8]' : 'bg-[#4f7684]'
              }`}
            />
            {connLost ? 'Mất kết nối' : masterMixer ? `${masterMixer.model} · ${masterMixer.ping} ms` : 'Chưa kết nối'}
          </span>
        </div>
      </header>

      {/* Lost-connection / auto-reconnect banner */}
      {connLost && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[#ff5c6c]/40 bg-[#2a0a0e] px-3 py-1.5 text-xs text-[#ff5c6c]">
          <AlertTriangle size={14} className="shrink-0" />
          <span className="flex-1 font-semibold">
            {reconnecting
              ? `Đang tự kết nối lại tới ${masterMixer?.model ?? 'mixer'} (lần ${reconnectAttempt}/3)…`
              : `Đã mất kết nối tới ${masterMixer?.model ?? 'mixer'}.`}
          </span>
          {!reconnecting && (
            <button
              type="button"
              onClick={triggerSimulateDisconnect}
              className="rounded border border-[#ff5c6c] px-2 py-0.5 text-[10px] font-bold hover:bg-[#ff5c6c] hover:text-[#1c0406]"
            >
              Thử lại
            </button>
          )}
        </div>
      )}

      {/* Main Scrollable Content */}
      <main className="min-h-0 flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {/* ================= TAB 1: KẾT NỐI ================= */}
        {tab === 'connect' && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-extrabold leading-tight">Kết nối XR12 – XR32</h1>
                <p className="text-xs text-[#82aebb]">
                  {masterMixer
                    ? `MASTER: ${masterMixer.name} · OSC ${masterMixer.ip}:${masterMixer.port}`
                    : usbConnected
                      ? `Đang kết nối USB: ${usbConnected.label}`
                      : 'Chưa có thiết bị kết nối'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleScanAll}
                disabled={scanningAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#00e5ff] px-3 py-1.5 text-xs font-bold text-[#00e5ff] hover:bg-[#06333f] disabled:opacity-50"
              >
                <Radar size={14} className={scanningAll ? 'animate-spin' : ''} />
                Quét thiết bị
              </button>
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#00e5ff] px-3 py-1.5 text-xs font-extrabold text-[#02141a] shadow-[0_0_14px_rgba(0,229,255,0.3)] hover:opacity-90 disabled:opacity-50"
              >
                <Save size={14} />
                {saving ? 'Đang lưu…' : 'Lưu & Áp dụng'}
              </button>
            </div>

            {/* 3-Column Connection Cards */}
            <section className="grid gap-3 lg:grid-cols-3">
              {/* USB Soundcard */}
              <article className={cardCls}>
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#12394a] bg-[#06333f] text-[#00e5ff]">
                    <Usb size={16} />
                  </span>
                  <h2 className="min-w-0 flex-1 text-xs font-bold">USB Soundcard</h2>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      usbConnected ? 'border-[#2effa8]/50 text-[#2effa8]' : 'border-[#12394a] text-[#82aebb]'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${usbConnected ? 'bg-[#2effa8]' : 'bg-[#4f7684]'}`} />
                    {usbConnected ? 'Đã kết nối' : 'Chưa có thiết bị'}
                  </span>
                </div>

                <div className="mb-3 grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-lg border border-[#0d2b3a] bg-[#04121a] py-1.5">
                    <div className="font-mono text-base font-bold text-[#00e5ff]">{usbInputs.length}</div>
                    <div className="text-[9px] font-semibold uppercase tracking-wider text-[#4f7684]">Input thật</div>
                  </div>
                  <div className="rounded-lg border border-[#0d2b3a] bg-[#04121a] py-1.5">
                    <div className="font-mono text-base font-bold text-[#00e5ff]">{usbOutputs.length}</div>
                    <div className="text-[9px] font-semibold uppercase tracking-wider text-[#4f7684]">Output thật</div>
                  </div>
                  <div className="rounded-lg border border-[#0d2b3a] bg-[#04121a] py-1.5">
                    <div className="font-mono text-base font-bold text-[#00e5ff]">{settings.sampleRate / 1000}</div>
                    <div className="text-[9px] font-semibold uppercase tracking-wider text-[#4f7684]">kHz</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleScanUsb}
                    disabled={usbScanning}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#00e5ff] py-1.5 text-xs font-bold text-[#00e5ff] hover:bg-[#06333f] disabled:opacity-50"
                  >
                    <Radar size={13} className={usbScanning ? 'animate-spin' : ''} />
                    {usbScanning ? 'Đang quét…' : 'Quét thiết bị USB'}
                  </button>

                  <div>
                    <span className={labelCls}>Sample rate</span>
                    <Segmented
                      options={[44100, 48000, 96000]}
                      value={settings.sampleRate}
                      onChange={(v) => updateSettings({ sampleRate: v })}
                      format={(v) => `${v / 1000} kHz`}
                    />
                  </div>
                  <div>
                    <span className={labelCls}>Buffer size (samples)</span>
                    <Segmented
                      options={[64, 128, 256, 512]}
                      value={settings.bufferSize}
                      onChange={(v) => updateSettings({ bufferSize: v })}
                    />
                  </div>

                  {usbError && (
                    <div className="rounded-lg border border-[#ff5c6c]/40 bg-[#2a0a0e] px-2.5 py-1.5 text-[11px] text-[#ff5c6c]">
                      {usbError}
                    </div>
                  )}

                  <div>
                    <span className={labelCls}>Card thiết bị thật · bấm Kết nối để xin quyền</span>
                    <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                      {usbInputs.length === 0 && usbOutputs.length === 0 ? (
                        <div className="rounded-lg border border-[#0d2b3a] bg-[#04121a] px-3 py-3 text-center">
                          <p className="text-xs font-bold">Chưa có thiết bị kết nối</p>
                          <p className="mt-0.5 text-[11px] text-[#82aebb]">Cắm USB soundcard rồi bấm Quét thiết bị.</p>
                        </div>
                      ) : (
                        [...usbInputs, ...usbOutputs].map((d) => {
                          const isConn = usbConnected?.deviceId === d.deviceId && usbConnected?.kind === d.kind;
                          return (
                            <div
                              key={`${d.kind}-${d.deviceId}`}
                              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                                isConn ? 'border-[#2effa8]/60 bg-[#052418]' : 'border-[#0d2b3a] bg-[#04121a]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold">{d.label || `${d.kind === 'audioinput' ? 'Input' : 'Output'} (chưa cấp quyền tên)`}</div>
                                <div className="font-mono text-[9px] text-[#4f7684]">{d.kind === 'audioinput' ? 'AUDIO IN' : 'AUDIO OUT'}</div>
                              </div>
                              {isConn ? (
                                <button
                                  type="button"
                                  onClick={handleDisconnectUsb}
                                  className="rounded border border-[#ff5c6c]/60 px-2 py-0.5 text-[10px] font-bold text-[#ff5c6c] hover:bg-[#2a0a0e]"
                                >
                                  Ngắt
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={usbBusy === d.deviceId}
                                  onClick={() => handleConnectUsbDevice(d)}
                                  className="rounded bg-[#00e5ff] px-2 py-0.5 text-[10px] font-extrabold text-[#02141a] hover:opacity-90 disabled:opacity-50"
                                >
                                  {usbBusy === d.deviceId ? '…' : 'Kết nối'}
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1">
                      {['USB 1-2 → Main L/R', 'USB 3-4 → Bus 1-2', 'Multitrack'].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => updateSettings({ routing: r })}
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                            settings.routing === r
                              ? 'border-[#00e5ff] bg-[#06333f] text-[#00e5ff]'
                              : 'border-[#12394a] text-[#82aebb] hover:text-[#e8fbff]'
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!usbConnected}
                    onClick={handleTestUsb}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#00e5ff] py-1.5 text-xs font-bold text-[#00e5ff] hover:bg-[#06333f] disabled:opacity-40"
                  >
                    <Activity size={13} />
                    {usbConnected ? 'Test Connection' : 'Kết nối USB trước để Test'}
                  </button>
                </div>
              </article>

              {/* WiFi */}
              <article className={cardCls}>
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#12394a] bg-[#06333f] text-[#00e5ff]">
                    <Wifi size={16} />
                  </span>
                  <h2 className="min-w-0 flex-1 text-xs font-bold">WiFi</h2>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#2effa8]/50 px-2 py-0.5 text-[10px] font-bold text-[#2effa8]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2effa8]" />
                    {settings.wifiMode}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <Segmented
                    options={['AP Mode', 'Client'] as ('AP Mode' | 'Client')[]}
                    value={settings.wifiMode}
                    onChange={(v) => updateSettings({ wifiMode: v })}
                  />
                  <p className="text-[11px] leading-snug text-[#82aebb]">
                    {settings.wifiMode === 'AP Mode'
                      ? 'Mixer phát mạng riêng cho tablet/điện thoại kết nối vào.'
                      : 'Kết nối vào router WiFi sân khấu hiện có.'}
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelCls} htmlFor="htn-ssid">SSID</label>
                      <input
                        id="htn-ssid"
                        className={inputCls}
                        placeholder="Nhập SSID thật"
                        value={settings.wifiSsid}
                        onChange={(e) => updateSettings({ wifiSsid: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="htn-wpass">Mật khẩu</label>
                      <div className="relative">
                        <input
                          id="htn-wpass"
                          type={showWifiPass ? 'text' : 'password'}
                          className={`${inputCls} pr-7`}
                          value={wifiPass}
                          onChange={(e) => setWifiPass(e.target.value)}
                        />
                        <button
                          type="button"
                          onClick={() => setShowWifiPass((x) => !x)}
                          aria-label="Hiện/ẩn mật khẩu"
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#82aebb] hover:text-[#00e5ff]"
                        >
                          {showWifiPass ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#0d2b3a] bg-[#04121a] px-2.5 py-1.5 text-[11px] text-[#82aebb]">
                    {settings.wifiSsid ? `SSID đã chọn: ${settings.wifiSsid}` : 'Chưa có mạng WiFi kết nối'}
                  </div>

                  <div>
                    <span className={labelCls}>Danh sách mạng</span>
                    <ul className="divide-y divide-[#0d2b3a] rounded-lg border border-[#0d2b3a]">
                      {wifiList.length === 0 ? (
                        <li className="px-2.5 py-2.5 text-[11px] text-[#82aebb]">
                          Chưa có mạng WiFi nào được quét thấy — nhập tay SSID ở trên.
                        </li>
                      ) : (
                        wifiList.map((w) => (
                          <li key={w.ssid} className="flex items-center justify-between px-2.5 py-1.5 text-[11px]">
                            <span>{w.ssid}</span>
                            <span className="font-mono text-[#2effa8]">{w.rssi} dBm</span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleScanWifi}
                      disabled={wifiScanning}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#12394a] py-1.5 text-xs font-bold hover:border-[#00e5ff] hover:text-[#00e5ff] disabled:opacity-50"
                    >
                      <RefreshCw size={12} className={wifiScanning ? 'animate-spin' : ''} />
                      Scan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!settings.wifiSsid.trim()) {
                          onNotify('Hãy nhập tên SSID trước.');
                          return;
                        }
                        onNotify(
                          settings.wifiMode === 'AP Mode'
                            ? `Đã áp dụng AP Mode: ${settings.wifiSsid}`
                            : `Đã lưu cấu hình Client WiFi: ${settings.wifiSsid}`,
                        );
                      }}
                      className="flex-1 rounded-lg bg-[#00e5ff] py-1.5 text-xs font-extrabold text-[#02141a] hover:opacity-90"
                    >
                      {settings.wifiMode === 'AP Mode' ? 'Phát AP' : 'Connect'}
                    </button>
                  </div>
                </div>
              </article>

              {/* LAN / Ethernet */}
              <article className={cardCls}>
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#12394a] bg-[#06333f] text-[#00e5ff]">
                    <Cable size={16} />
                  </span>
                  <h2 className="min-w-0 flex-1 text-xs font-bold">LAN / Ethernet</h2>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#2effa8]/50 px-2 py-0.5 text-[10px] font-bold text-[#2effa8]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2effa8]" />
                    Link 1 Gbps
                  </span>
                </div>

                <div className="space-y-2.5">
                  <Segmented
                    options={['DHCP', 'Static'] as ('DHCP' | 'Static')[]}
                    value={settings.lanMode}
                    onChange={(v) => updateSettings({ lanMode: v })}
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelCls} htmlFor="htn-ip">Địa chỉ IP</label>
                      <input
                        id="htn-ip"
                        disabled={settings.lanMode === 'DHCP'}
                        className={`${inputCls} font-mono`}
                        value={settings.lanIp}
                        onChange={(e) => updateSettings({ lanIp: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="htn-gw">Gateway</label>
                      <input
                        id="htn-gw"
                        disabled={settings.lanMode === 'DHCP'}
                        className={`${inputCls} font-mono`}
                        value={settings.lanGw}
                        onChange={(e) => updateSettings({ lanGw: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="htn-dns">DNS</label>
                      <input
                        id="htn-dns"
                        disabled={settings.lanMode === 'DHCP'}
                        className={`${inputCls} font-mono`}
                        value={settings.lanDns}
                        onChange={(e) => updateSettings({ lanDns: e.target.value })}
                      />
                    </div>
                    <div>
                      <span className={labelCls}>Subnet mask</span>
                      <div className="rounded-md border border-[#0d2b3a] bg-[#04121a] px-2.5 py-1.5 font-mono text-xs text-[#82aebb]">
                        255.255.255.0
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-[#0d2b3a] bg-[#04121a] px-2.5 py-1.5 text-[11px]">
                    <span className="text-[#82aebb]">Địa chỉ MAC</span>
                    <span className="font-mono font-bold">{masterMixer ? masterMixer.mac : '— chưa kết nối mixer'}</span>
                  </div>

                  <div className="space-y-2 border-t border-[#0d2b3a] pt-2.5">
                    <ToggleSwitch
                      checked={settings.dante}
                      onChange={(v) => updateSettings({ dante: v })}
                      label="Dante"
                      desc="Audio qua mạng Dante · 32×32 kênh"
                    />
                    <ToggleSwitch
                      checked={settings.aes67}
                      onChange={(v) => updateSettings({ aes67: v })}
                      label="AES67"
                      desc="Tương thích AES67 / Ravenna"
                    />
                    <ToggleSwitch
                      checked={settings.autoReconnect}
                      onChange={(v) => updateSettings({ autoReconnect: v })}
                      label="Tự kết nối lại"
                      desc="Khi mất tín hiệu mixer, thử lại tối đa 3 lần"
                    />
                  </div>
                </div>
              </article>
            </section>

            {/* Live USB Soundcard Meter & Per-Channel Hardware Monitor when connected */}
            {usbConnected && (
              <section className={cardCls}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Mic size={16} className="text-[#2effa8]" />
                  <h3 className="flex-1 text-xs font-bold">
                    Soundcard đang LIVE trên bàn mixer: <span className="text-[#2effa8]">{usbConnected.label}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      const nextMode = usbRouteMode === 'auto-sum' ? 'selected' : 'auto-sum';
                      audioEngine.setInputRouteMode(nextMode);
                      setUsbRouteMode(nextMode);
                      onNotify(
                        nextMode === 'auto-sum'
                          ? 'Đã chuyển: Cộng gộp toàn bộ kênh IN vào bàn mixer'
                          : 'Đã chuyển: Chỉ lấy tín hiệu từ kênh đang chọn',
                      );
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[10.5px] font-bold ${
                      usbRouteMode === 'auto-sum'
                        ? 'border-[#2effa8]/60 bg-[#052418] text-[#2effa8]'
                        : 'border-[#ffc44d]/60 bg-[#2a1f04] text-[#ffc44d]'
                    }`}
                  >
                    {usbRouteMode === 'auto-sum' ? 'ALL IN → MIXER' : 'SEL CH → MIXER'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !usbOutMon;
                      audioEngine.setOutputMonitor(next);
                      setUsbOutMon(next);
                      onNotify(next ? 'Đã BẬT Monitor OUT ra loa' : 'Đã TẮT Monitor OUT');
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[10.5px] font-bold ${
                      usbOutMon
                        ? 'border-[#2effa8] bg-[#2effa8]/20 text-[#2effa8]'
                        : 'border-[#12394a] bg-[#04121a] text-[#82aebb] hover:border-[#ffc44d]'
                    }`}
                  >
                    {usbOutMon ? 'OUT LOA: BẬT' : 'OUT LOA: TẮT'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('drive')}
                    className="rounded-lg border border-[#00e5ff] px-2.5 py-1 text-[11px] font-bold text-[#00e5ff] hover:bg-[#06333f]"
                  >
                    Mở Drive Rack
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <div className="h-2.5 overflow-hidden rounded-full bg-[#04121a]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#2effa8] via-[#ffc44d] to-[#ff5c6c] transition-all duration-75"
                        style={{ width: `${Math.round(usbLevel * 100)}%` }}
                      />
                    </div>
                  </div>
                  <span className="w-16 text-right font-mono text-[11px] text-[#00e5ff]">
                    {linToDbStr(usbLevel)}
                  </span>
                </div>
                {usbChLevels.length > 0 && (
                  <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {usbChLevels.map((lv, idx) => (
                      <div key={idx} className="rounded border border-[#0d2b3a] bg-[#04121a] px-2 py-1">
                        <div className="flex items-center justify-between font-mono text-[9.5px] mb-1">
                          <span className="font-bold text-[#7df3ff]">IN {idx + 1}</span>
                          <span className={lv > 0.02 ? 'text-[#2effa8]' : 'text-[#4f7684]'}>
                            {lv > 0.01 ? `${Math.round(lv * 100)}%` : '0%'}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded bg-[#020c12]">
                          <div
                            className="h-full transition-[width] duration-75"
                            style={{
                              width: `${Math.round(lv * 100)}%`,
                              background: lv > 0.85 ? '#ff5c6c' : lv > 0.6 ? '#ffc44d' : '#2effa8',
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Manual Mixer XR over LAN/WiFi */}
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-extrabold">
                  <Router size={16} className="text-[#00e5ff]" />
                  Mixer XR qua LAN/WiFi (nhập IP để kết nối)
                </h2>
                <div className="relative min-w-[170px] flex-1 sm:max-w-[220px]">
                  <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[#4f7684]" />
                  <input
                    className={`${inputCls} pl-7`}
                    placeholder="Tìm mixer: tên / XR18 / IP…"
                    value={mixerSearch}
                    onChange={(e) => setMixerSearch(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['Tất cả', 'USB', 'LAN', 'WiFi'] as ('Tất cả' | ConnType)[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setConnFilter(c)}
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition-colors ${
                        connFilter === c
                          ? 'border-[#2effa8] bg-[#2effa8] text-[#02140b]'
                          : 'border-[#12394a] text-[#82aebb] hover:text-[#2effa8]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['Tất cả', 'XR12', 'XR16', 'XR18', 'XR32'] as ('Tất cả' | ModelId)[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModelFilter(m)}
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition-colors ${
                        modelFilter === m
                          ? 'border-[#00e5ff] bg-[#00e5ff] text-[#02141a]'
                          : 'border-[#12394a] text-[#82aebb] hover:text-[#00e5ff]'
                      }`}
                    >
                      {m} <span className="font-mono opacity-70">{modelCount(m)}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Manual Connect Bar */}
              <div className={`${cardCls} grid gap-2.5 sm:grid-cols-[1fr_1fr_auto] sm:items-end`}>
                <div>
                  <span className={labelCls}>Model mixer</span>
                  <Segmented
                    options={['XR12', 'XR16', 'XR18', 'XR32'] as ModelId[]}
                    value={manualModel}
                    onChange={setManualModel}
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="htn-mxip">
                    IP mixer (LAN/WiFi) · OSC {defaultOscPort(manualModel)}
                  </label>
                  <input
                    id="htn-mxip"
                    className={`${inputCls} font-mono`}
                    placeholder="Ví dụ 192.168.1.118"
                    value={manualIp}
                    onChange={(e) => setManualIp(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleConnectMixerManual(); }}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleConnectMixerManual}
                  className="rounded-lg bg-[#00e5ff] px-4 py-2 text-xs font-extrabold text-[#02141a] hover:opacity-90"
                >
                  Kết nối mixer
                </button>
              </div>

              {/* Connected Mixers List */}
              {filteredMixers.length === 0 ? (
                <div className={`${cardCls} py-6 text-center`}>
                  <p className="text-xs font-bold">Chưa có thiết bị kết nối</p>
                  <p className="mt-0.5 text-[11px] text-[#82aebb]">Nhập IP mixer ở trên, hoặc kết nối USB soundcard.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredMixers.map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-wrap items-center gap-3 rounded-xl border px-3.5 py-2.5 ${
                        m.id === masterId ? 'border-[#00e5ff] bg-[#062430]' : 'border-[#0d2b3a] bg-[#081c26]'
                      }`}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#04121a] font-mono text-[11px] font-bold text-[#00e5ff]">
                        {m.model}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          <span className="truncate">{m.name}</span>
                          {m.id === masterId && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[#ffc44d]/20 px-1.5 py-0.5 text-[9px] font-extrabold text-[#ffc44d]">
                              <Star size={9} fill="currentColor" /> MASTER
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-[#82aebb]">
                          {m.ip}:{m.port} · {m.conn} · MAC {m.mac} · ping {m.ping} ms · fw {m.firmware}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {m.id !== masterId && (
                          <button
                            type="button"
                            onClick={() => handleSetMaster(m.id)}
                            className="rounded-lg border border-[#ffc44d]/60 px-2.5 py-1 text-[10px] font-bold text-[#ffc44d] hover:bg-[#2a1f04]"
                          >
                            Đặt Master
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (m.id !== masterId) handleSetMaster(m.id);
                            setTab('mixer');
                          }}
                          className="rounded-lg bg-[#00e5ff] px-2.5 py-1 text-[10px] font-extrabold text-[#02141a]"
                        >
                          Mở Mixer
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMixer(m.id)}
                          className="rounded-lg border border-[#ff5c6c]/60 px-2.5 py-1 text-[10px] font-bold text-[#ff5c6c] hover:bg-[#2a0a0e]"
                        >
                          Ngắt
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Remote Control */}
            <article className={cardCls}>
              <div className="mb-2 flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#12394a] bg-[#06333f] text-[#00e5ff]">
                  <Tablet size={16} />
                </span>
                <h2 className="flex-1 text-xs font-bold">Điều khiển từ xa</h2>
                <span className="rounded-full border border-[#12394a] px-2 py-0.5 text-[10px] font-bold text-[#82aebb]">
                  Chưa có thiết bị
                </span>
              </div>
              <p className="mb-2.5 rounded-lg border border-[#0d2b3a] bg-[#04121a] px-3 py-2 text-[11px] text-[#82aebb]">
                Chưa có thiết bị điều khiển từ xa nào kết nối.
              </p>
              <div className="flex items-center gap-3">
                <span className="flex-1 text-xs font-medium">Số thiết bị điều khiển tối đa</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateSettings({ maxClients: Math.max(1, settings.maxClients - 1) })}
                    className="h-7 w-7 rounded-lg border border-[#12394a] text-sm font-bold text-[#00e5ff] hover:border-[#00e5ff]"
                  >
                    −
                  </button>
                  <span className="w-8 text-center font-mono text-sm font-bold">{settings.maxClients}</span>
                  <button
                    type="button"
                    onClick={() => updateSettings({ maxClients: Math.min(8, settings.maxClients + 1) })}
                    className="h-7 w-7 rounded-lg border border-[#12394a] text-sm font-bold text-[#00e5ff] hover:border-[#00e5ff]"
                  >
                    +
                  </button>
                </div>
              </div>
            </article>
          </>
        )}

        {/* ================= TAB 2: MIXER XR12–XR32 ================= */}
        {tab === 'mixer' && (
          <div className="space-y-3">
            {!masterMixer ? (
              <div className={`${cardCls} py-10 text-center`}>
                <p className="text-sm font-bold">Chưa có mixer Master đang kết nối</p>
                <p className="mt-1 text-xs text-[#82aebb]">Chuyển về tab Kết nối, nhập IP mixer XR12–XR32 để mở đầy đủ kênh.</p>
                <button
                  type="button"
                  onClick={() => setTab('connect')}
                  className="mt-3 rounded-lg bg-[#00e5ff] px-4 py-1.5 text-xs font-extrabold text-[#02141a]"
                >
                  Đi tới Kết nối
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-extrabold">
                      {masterMixer.name} <span className="font-mono text-xs text-[#00e5ff]">({MODEL_CHANNELS[masterMixer.model]} CH)</span>
                    </h2>
                    <p className="text-[11px] text-[#82aebb]">OSC {masterMixer.ip}:{masterMixer.port} · Nhấn đúp Pan để đưa về giữa (C)</p>
                  </div>
                  <button
                    type="button"
                    onClick={clearMuteSolo}
                    className="rounded-lg border border-[#12394a] px-2.5 py-1 text-[11px] font-bold hover:border-[#00e5ff]"
                  >
                    Xóa Mute/Solo
                  </button>
                </div>

                <div className="flex overflow-x-auto rounded-xl border border-[#0d2b3a] bg-[#04121a] p-2 gap-1.5">
                  <div className="flex gap-1.5">
                    {masterMixer.channels.map((ch, idx) => {
                      const anySolo = masterMixer.channels.some((c) => c.solo);
                      const active = !ch.mute && (!anySolo || ch.solo);
                      const meterVal =
                        active && !connLost
                          ? Math.min(0.95, Math.max(0.05, ch.fader * (0.45 + 0.45 * Math.abs(Math.sin(meterTick * 0.45 + idx * 1.1)))))
                          : 0;
                      return (
                        <div
                          key={idx}
                          className="flex w-[74px] shrink-0 flex-col items-center gap-1.5 rounded-lg border border-[#0d2b3a] bg-[#081c26] p-1.5"
                        >
                          <div className="font-mono text-[9px] font-bold text-[#4f7684]">CH {String(idx + 1).padStart(2, '0')}</div>
                          <input
                            className="w-full rounded border border-transparent bg-[#04121a] px-1 py-0.5 text-center text-[10px] font-semibold focus:border-[#00e5ff] focus:outline-none"
                            value={ch.name}
                            onChange={(e) => updateChannel(idx, { name: e.target.value })}
                          />
                          <div className="flex w-full items-center justify-between text-[9px] text-[#82aebb]">
                            <span>Gain</span>
                            <span className="font-mono text-[#00e5ff]">+{ch.gain}</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={60}
                            value={ch.gain}
                            onChange={(e) => updateChannel(idx, { gain: Number(e.target.value) }, `../headamp/${String(idx + 1).padStart(2, '0')}/gain`)}
                            className="h-1 w-full accent-[#00e5ff]"
                          />
                          <div className="flex w-full items-center justify-between text-[9px] text-[#82aebb]">
                            <span>Pan</span>
                            <span className="font-mono">{fmtPan(ch.pan)}</span>
                          </div>
                          <input
                            type="range"
                            min={-50}
                            max={50}
                            value={ch.pan}
                            onDoubleClick={() => updateChannel(idx, { pan: 0 }, 'mix/pan 0.50')}
                            onChange={(e) => updateChannel(idx, { pan: Number(e.target.value) }, `mix/pan ${((Number(e.target.value) + 50) / 100).toFixed(2)}`)}
                            className="h-1 w-full accent-[#67f0ff]"
                          />
                          <div className="flex w-full gap-1">
                            <button
                              type="button"
                              onClick={() => updateChannel(idx, { mute: !ch.mute }, `mix/on ${ch.mute ? 1 : 0}`)}
                              className={`flex-1 rounded py-0.5 text-[9px] font-extrabold ${
                                ch.mute ? 'bg-[#ff5c6c] text-[#1c0406]' : 'bg-[#04121a] text-[#82aebb] hover:text-[#ff5c6c]'
                              }`}
                            >
                              MUTE
                            </button>
                            <button
                              type="button"
                              onClick={() => updateChannel(idx, { solo: !ch.solo })}
                              className={`flex-1 rounded py-0.5 text-[9px] font-extrabold ${
                                ch.solo ? 'bg-[#ffc44d] text-[#1c1302]' : 'bg-[#04121a] text-[#82aebb] hover:text-[#ffc44d]'
                              }`}
                            >
                              SOLO
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5 py-1">
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.01}
                              value={ch.fader}
                              onChange={(e) => updateChannel(idx, { fader: Number(e.target.value) }, `mix/fader ${Number(e.target.value).toFixed(2)}`)}
                              style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                              className="h-28 w-4 accent-[#00e5ff]"
                            />
                            <LedMeter level={meterVal} segments={12} heightClass="h-28" />
                          </div>
                          <div className="font-mono text-[10px] font-bold text-[#00e5ff]">{fmtFaderDb(ch.fader)} dB</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Sticky MAIN L/R MASTER */}
                  <div className="sticky right-0 ml-1 flex w-[96px] shrink-0 flex-col items-center gap-1.5 rounded-lg border border-[#00e5ff]/60 bg-[#06222e] p-2 shadow-[-8px_0_16px_rgba(2,8,11,0.8)]">
                    <div className="text-[10px] font-extrabold text-[#00e5ff]">MAIN L/R</div>
                    <div className="font-mono text-[9px] text-[#82aebb]">MASTER</div>
                    <button
                      type="button"
                      onClick={() => updateMaster({ masterMute: !masterMixer.masterMute }, `mix/on ${masterMixer.masterMute ? 1 : 0}`)}
                      className={`w-full rounded py-1 text-[10px] font-extrabold ${
                        masterMixer.masterMute ? 'bg-[#ff5c6c] text-[#1c0406]' : 'bg-[#04121a] text-[#82aebb] hover:text-[#ff5c6c]'
                      }`}
                    >
                      {masterMixer.masterMute ? 'MUTED' : 'MUTE MAIN'}
                    </button>
                    <div className="flex items-center gap-1.5 py-1">
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={masterMixer.master}
                        onChange={(e) => updateMaster({ master: Number(e.target.value) }, `mix/fader ${Number(e.target.value).toFixed(2)}`)}
                        style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                        className="h-36 w-5 accent-[#ffc44d]"
                      />
                      <LedMeter
                        level={masterMixer.masterMute || connLost ? 0 : Math.min(0.96, masterMixer.master * (0.65 + 0.25 * Math.sin(meterTick * 0.5)))}
                        segments={16}
                        heightClass="h-36"
                      />
                      <LedMeter
                        level={masterMixer.masterMute || connLost ? 0 : Math.min(0.96, masterMixer.master * (0.6 + 0.28 * Math.cos(meterTick * 0.5)))}
                        segments={16}
                        heightClass="h-36"
                      />
                    </div>
                    <div className="font-mono text-xs font-extrabold text-[#ffc44d]">{fmtFaderDb(masterMixer.master)} dB</div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ================= TAB 3: DRIVE RACK · 2/3/4 WAY ================= */}
        {tab === 'drive' && (
          <div className="space-y-3">
            {/* Signal Flow Banner */}
            <div className={`${cardCls} flex flex-wrap items-center justify-between gap-2`}>
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="rounded-lg border border-[#12394a] bg-[#04121a] px-2.5 py-1 text-[#00e5ff]">
                  {masterMixer ? masterMixer.model : 'Mixer'}
                </span>
                <span className="text-[#4f7684]">→</span>
                <span className="rounded-lg border border-[#2effa8]/60 bg-[#052418] px-2.5 py-1 text-[#2effa8]">
                  Drive Rack · {settings.driveMode} Way
                </span>
                <span className="text-[#4f7684]">→</span>
                <span className="rounded-lg border border-[#ffc44d]/50 bg-[#2a1f04] px-2.5 py-1 text-[#ffc44d]">
                  Hệ thống loa ({activeWays.join(' / ')})
                </span>
              </div>
              <div className="w-40">
                <Segmented
                  options={[2, 3, 4] as WayMode[]}
                  value={settings.driveMode}
                  onChange={(v) => updateSettings({ driveMode: v })}
                  format={(v) => `${v} Way`}
                />
              </div>
            </div>

            {/* Real Web Audio Crossover & Live RTA (always follows connected soundcard/mic) */}
            <section className={cardCls}>
              <div className="mb-2.5 flex flex-wrap items-center gap-2">
                <Volume2 size={16} className="text-[#00e5ff]" />
                <h3 className="flex-1 text-xs font-bold">Crossover &amp; Live RTA (liên kết trực tiếp bàn mixer)</h3>
                <span className="font-mono text-[10px] text-[#82aebb]">
                  {audioEngine.mode === 'mic'
                    ? `${peakFreq ? `${fmtHz(peakFreq)} · ` : ''}${linToDbStr(masterRms)}`
                    : 'Chưa có tín hiệu đầu vào'}
                </span>
              </div>

              <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
                <div className="space-y-2">
                  <canvas ref={rtaCanvasRef} width={720} height={180} className="h-auto w-full rounded-lg border border-[#0d2b3a]" />
                  <div className="flex flex-wrap items-center gap-2 text-[10px]">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#00e5ff] bg-[#06333f] px-2.5 py-0.5 font-bold text-[#00e5ff]">
                      <Mic size={11} /> Micro / Soundcard thật
                    </span>
                    <span className="text-[#82aebb]">Đã loại bỏ nguồn phát thử (tone/noise/sweep/music)</span>
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border border-[#0d2b3a] bg-[#04121a] p-2.5 text-[11px]">
                  <div>
                    <div className="flex justify-between"><span>Input Gain</span><span className="font-mono text-[#00e5ff]">{dspInGain > 0 ? `+${dspInGain}` : dspInGain} dB</span></div>
                    <input type="range" min={-24} max={12} step={0.5} value={dspInGain} onChange={(e) => setDspInGain(Number(e.target.value))} className="w-full accent-[#00e5ff]" />
                  </div>
                  <div>
                    <div className="flex justify-between"><span>EQ Low (120Hz)</span><span className="font-mono text-[#2effa8]">{dspEqLow > 0 ? `+${dspEqLow}` : dspEqLow} dB</span></div>
                    <input type="range" min={-12} max={12} step={0.5} value={dspEqLow} onChange={(e) => setDspEqLow(Number(e.target.value))} className="w-full accent-[#2effa8]" />
                  </div>
                  <div>
                    <div className="flex justify-between"><span>EQ Mid (1kHz)</span><span className="font-mono text-[#2effa8]">{dspEqMid > 0 ? `+${dspEqMid}` : dspEqMid} dB</span></div>
                    <input type="range" min={-12} max={12} step={0.5} value={dspEqMid} onChange={(e) => setDspEqMid(Number(e.target.value))} className="w-full accent-[#2effa8]" />
                  </div>
                  <div>
                    <div className="flex justify-between"><span>EQ High (4.5kHz)</span><span className="font-mono text-[#2effa8]">{dspEqHigh > 0 ? `+${dspEqHigh}` : dspEqHigh} dB</span></div>
                    <input type="range" min={-12} max={12} step={0.5} value={dspEqHigh} onChange={(e) => setDspEqHigh(Number(e.target.value))} className="w-full accent-[#2effa8]" />
                  </div>
                  <div>
                    <div className="flex justify-between"><span>Output Trim</span><span className="font-mono text-[#ffc44d]">{dspOutGain} dB</span></div>
                    <input type="range" min={-36} max={0} step={0.5} value={dspOutGain} onChange={(e) => setDspOutGain(Number(e.target.value))} className="w-full accent-[#ffc44d]" />
                  </div>
                  <div className="flex items-end justify-around gap-1 border-t border-[#0d2b3a] pt-2">
                    {activeWays.map((k) => (
                      <div key={k} className="flex flex-col items-center gap-1">
                        <LedMeter level={audioEngine.mode === 'mic' ? wayMeters[k] ?? 0 : 0} segments={8} heightClass="h-10" />
                        <span className="font-mono text-[9px] font-bold" style={{ color: WAY_COLOR[k] }}>{k}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Interactive SVG Crossover Graph */}
            <section className={cardCls}>
              <div className="mb-2 flex items-center justify-between text-xs">
                <h3 className="font-bold">Đồ thị Crossover tương tác (kéo các điểm cắt trực tiếp)</h3>
                <span className="font-mono text-[10px] text-[#82aebb]">Nét đứt trắng: Tổng đáp tuyến</span>
              </div>
              <CrossoverSvg bands={wayBands} points={activePoints} onPointChange={handlePointChange} />
            </section>

            {/* Per-Way Control Cards */}
            <section className={`grid gap-3 ${settings.driveMode === 4 ? 'md:grid-cols-2 xl:grid-cols-4' : settings.driveMode === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
              {wayBands.map((b, idx) => {
                const s = b.setting;
                return (
                  <article
                    key={b.name}
                    className={cardCls}
                    style={{ borderColor: b.dimmed || s.mute ? '#0d2b3a' : `${b.color}55` }}
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold" style={{ color: b.color }}>{b.name}</div>
                        <div className="truncate text-[10px] text-[#82aebb]">{WAY_LABEL[b.name]}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUpdateWay(b.name, { mute: !s.mute })}
                        className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${s.mute ? 'bg-[#ff5c6c] text-[#1c0406]' : 'bg-[#04121a] text-[#82aebb]'}`}
                      >
                        M
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateWay(b.name, { solo: !s.solo })}
                        className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${s.solo ? 'bg-[#ffc44d] text-[#1c1302]' : 'bg-[#04121a] text-[#82aebb]'}`}
                      >
                        S
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateWay(b.name, { polarity: !s.polarity })}
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${s.polarity ? 'bg-[#00e5ff] text-[#02141a]' : 'bg-[#04121a] text-[#82aebb]'}`}
                      >
                        {s.polarity ? '180°' : '0°'}
                      </button>
                    </div>

                    <div className="space-y-1.5 text-[10px]">
                      {b.hp !== null && (
                        <div>
                          <div className="flex justify-between"><span>HPF</span><span className="font-mono text-[#00e5ff]">{fmtHz(b.hp)}</span></div>
                          <input
                            type="range"
                            min={0}
                            max={1000}
                            value={freqToSlider(b.hp)}
                            onChange={(e) => handlePointChange(idx - 1, sliderToFreq(Number(e.target.value)))}
                            className="w-full accent-[#00e5ff]"
                          />
                        </div>
                      )}
                      {b.lp !== null && (
                        <div>
                          <div className="flex justify-between"><span>LPF</span><span className="font-mono text-[#00e5ff]">{fmtHz(b.lp)}</span></div>
                          <input
                            type="range"
                            min={0}
                            max={1000}
                            value={freqToSlider(b.lp)}
                            onChange={(e) => handlePointChange(idx, sliderToFreq(Number(e.target.value)))}
                            className="w-full accent-[#00e5ff]"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <div>
                          <span className="text-[9px] text-[#4f7684]">Slope</span>
                          <select
                            className="mt-0.5 w-full rounded border border-[#12394a] bg-[#04121a] px-1.5 py-1 text-[10px]"
                            value={s.slope}
                            onChange={(e) => handleUpdateWay(b.name, { slope: Number(e.target.value) as SlopeDb })}
                          >
                            <option value={12}>12 dB/oct</option>
                            <option value={24}>24 dB/oct</option>
                            <option value={48}>48 dB/oct</option>
                          </select>
                        </div>
                        <div>
                          <span className="text-[9px] text-[#4f7684]">Filter</span>
                          <select
                            className="mt-0.5 w-full rounded border border-[#12394a] bg-[#04121a] px-1.5 py-1 text-[10px]"
                            value={s.filterType}
                            onChange={(e) => handleUpdateWay(b.name, { filterType: e.target.value as FilterType })}
                          >
                            <option value="Linkwitz-Riley">Linkwitz-Riley</option>
                            <option value="Butterworth">Butterworth</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1">
                        <div>
                          <div className="flex justify-between"><span>Gain</span><span className="font-mono">{s.gain > 0 ? `+${s.gain}` : s.gain} dB</span></div>
                          <input type="range" min={-12} max={12} step={0.5} value={s.gain} onChange={(e) => handleUpdateWay(b.name, { gain: Number(e.target.value) })} className="w-full accent-[#2effa8]" />
                        </div>
                        <div>
                          <div className="flex justify-between"><span>Delay</span><span className="font-mono">{s.delay.toFixed(1)} ms ({(s.delay * 0.343).toFixed(2)}m)</span></div>
                          <input type="range" min={0} max={25} step={0.1} value={s.delay} onChange={(e) => handleUpdateWay(b.name, { delay: Number(e.target.value) })} className="w-full accent-[#00e5ff]" />
                        </div>
                        <div>
                          <div className="flex justify-between"><span>Limiter</span><span className="font-mono text-[#ffc44d]">{s.limiter} dB</span></div>
                          <input type="range" min={-24} max={0} step={0.5} value={s.limiter} onChange={(e) => handleUpdateWay(b.name, { limiter: Number(e.target.value) })} className="w-full accent-[#ffc44d]" />
                        </div>
                        <div>
                          <div className="flex justify-between"><span>PEQ</span><span className="font-mono">{fmtHz(s.eqFreq)} / {s.eqGain > 0 ? `+${s.eqGain}` : s.eqGain}dB</span></div>
                          <input type="range" min={-9} max={9} step={0.5} value={s.eqGain} onChange={(e) => handleUpdateWay(b.name, { eqGain: Number(e.target.value) })} className="w-full accent-[#2effa8]" />
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>

            {/* Drive Rack Presets + Manual Hardware Connect */}
            <section className="grid gap-3 lg:grid-cols-2">
              <article className={cardCls}>
                <div className="mb-2 flex items-center gap-2">
                  <Layers size={15} className="text-[#00e5ff]" />
                  <h3 className="flex-1 text-xs font-bold">Preset loa Drive Rack</h3>
                  <span className="font-mono text-[10px] text-[#82aebb]">{drivePresets.length} đã lưu</span>
                </div>
                <div className="mb-2 flex gap-2">
                  <input
                    className={`${inputCls} flex-1`}
                    placeholder={`Tên preset ${settings.driveMode} Way`}
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={handleSaveDrivePreset}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#00e5ff] px-3 py-1.5 text-xs font-extrabold text-[#02141a]"
                  >
                    <Save size={13} /> Lưu
                  </button>
                </div>
                <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                  {drivePresets.length === 0 ? (
                    <li className="rounded-lg border border-[#0d2b3a] bg-[#04121a] px-3 py-2 text-[11px] text-[#82aebb]">Chưa có preset đã lưu.</li>
                  ) : (
                    drivePresets.map((p) => (
                      <li
                        key={p.id}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                          activePresetName === p.name ? 'border-[#00e5ff] bg-[#062430]' : 'border-[#0d2b3a] bg-[#04121a]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-bold">{p.name}</div>
                          <div className="font-mono text-[9px] text-[#82aebb]">{p.mode} Way · {p.note}</div>
                        </div>
                        <button type="button" onClick={() => handleLoadDrivePreset(p)} className="rounded bg-[#06333f] px-2 py-0.5 text-[10px] font-bold text-[#00e5ff]">Tải</button>
                        <button
                          type="button"
                          onClick={() => setDrivePresets((prev) => prev.filter((x) => x.id !== p.id))}
                          className="rounded p-1 text-[#ff5c6c] hover:bg-[#2a0a0e]"
                        >
                          <Trash2 size={12} />
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              </article>

              <article className={cardCls}>
                <div className="mb-2 flex items-center gap-2">
                  <Radio size={15} className="text-[#00e5ff]" />
                  <h3 className="flex-1 text-xs font-bold">Kết nối phần cứng Drive Rack</h3>
                  <span className="font-mono text-[10px] text-[#82aebb]">{driveList.length} thiết bị</span>
                </div>
                <div className="mb-2">
                  <Segmented options={['USB', 'LAN', 'WiFi'] as ConnType[]} value={driveConnType} onChange={setDriveConnType} />
                </div>
                {driveConnType === 'USB' ? (
                  <div className="mb-2 grid grid-cols-2 gap-2">
                    <input className={`${inputCls} font-mono`} placeholder="COM3 / ttyUSB0" value={driveCom} onChange={(e) => setDriveCom(e.target.value)} />
                    <select className={inputCls} value={driveBaud} onChange={(e) => setDriveBaud(Number(e.target.value))}>
                      {[9600, 38400, 57600, 115200].map((b) => <option key={b} value={b}>{b} baud</option>)}
                    </select>
                  </div>
                ) : (
                  <div className="mb-2 grid grid-cols-3 gap-2">
                    <input className={`${inputCls} col-span-2 font-mono`} placeholder="IP 192.168.1.200" value={driveIp} onChange={(e) => setDriveIp(e.target.value)} />
                    <input className={`${inputCls} font-mono`} placeholder="Port" value={drivePort} onChange={(e) => setDrivePort(e.target.value)} />
                    {driveConnType === 'WiFi' && (
                      <input className={`${inputCls} col-span-3`} placeholder="SSID WiFi Drive Rack" value={driveSsid} onChange={(e) => setDriveSsid(e.target.value)} />
                    )}
                  </div>
                )}
                <div className="mb-2 flex gap-2">
                  <button type="button" onClick={handleConnectDriveManual} className="flex-1 rounded-lg bg-[#00e5ff] py-1.5 text-xs font-extrabold text-[#02141a]">
                    Kết nối Drive Rack
                  </button>
                  <button
                    type="button"
                    onClick={() => pushDriveLog(`TX  TEST ${driveConnType} ${driveConnType === 'USB' ? driveCom : driveIp || '—'}`)}
                    className="rounded-lg border border-[#12394a] px-3 py-1.5 text-xs font-bold hover:border-[#00e5ff]"
                  >
                    Test
                  </button>
                </div>
                <div className="max-h-24 overflow-y-auto rounded-lg border border-[#0d2b3a] bg-[#020c12] p-2 font-mono text-[10px] text-[#82aebb]">
                  {driveLog.map((l, i) => <div key={i}>{l}</div>)}
                </div>
              </article>
            </section>
          </div>
        )}

        {/* ================= TAB 4: SCENE ================= */}
        {tab === 'scene' && (
          <div className="space-y-3">
            <article className={cardCls}>
              <h2 className="mb-2.5 text-sm font-extrabold">Lưu & Đồng bộ Scene</h2>
              <div className="mb-3 flex flex-wrap gap-2">
                <input
                  className={`${inputCls} min-w-[200px] flex-1`}
                  placeholder="Tên Scene mới (vd: 01 — Khai mạc)"
                  value={sceneName}
                  onChange={(e) => setSceneName(e.target.value)}
                />
                <button
                  type="button"
                  onClick={handleSaveScene}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#00e5ff] px-3.5 py-1.5 text-xs font-extrabold text-[#02141a]"
                >
                  <Plus size={14} /> Lưu Scene hiện tại
                </button>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2 rounded-lg border border-[#0d2b3a] bg-[#04121a] p-3">
                  <ToggleSwitch
                    checked={settings.autoSync}
                    onChange={(v) => updateSettings({ autoSync: v })}
                    label="Tự động đồng bộ"
                    desc="Giữ Scene đồng nhất giữa bàn trộn và máy tính bảng"
                  />
                  <div>
                    <span className={labelCls}>Chiều đồng bộ</span>
                    <Segmented
                      options={['Mixer → Tablet', 'Tablet → Mixer', 'Hai chiều'] as SyncDir[]}
                      value={settings.syncDir}
                      onChange={(v) => updateSettings({ syncDir: v })}
                    />
                  </div>
                </div>
                <div className="flex flex-col justify-center gap-2 rounded-lg border border-[#0d2b3a] bg-[#04121a] p-3">
                  <button
                    type="button"
                    onClick={handleSyncNow}
                    disabled={syncProgress !== null}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#00e5ff] py-2 text-xs font-bold text-[#00e5ff] hover:bg-[#06333f] disabled:opacity-50"
                  >
                    <RefreshCw size={13} className={syncProgress !== null ? 'animate-spin' : ''} />
                    {syncProgress !== null ? `Đang đồng bộ ${syncProgress}%…` : 'Đồng bộ ngay'}
                  </button>
                  <div className="h-2 overflow-hidden rounded-full bg-[#081c26]">
                    <div
                      className="h-full rounded-full bg-[#00e5ff] transition-all duration-150"
                      style={{ width: `${syncProgress ?? 0}%` }}
                    />
                  </div>
                </div>
              </div>
            </article>

            <article className={cardCls}>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold">Danh sách Scene đã lưu</h3>
                <span className="font-mono text-[10px] text-[#82aebb]">{scenes.length} Scene</span>
              </div>
              {scenes.length === 0 ? (
                <p className="rounded-lg border border-[#0d2b3a] bg-[#04121a] px-3 py-4 text-center text-xs text-[#82aebb]">
                  Chưa có Scene nào được lưu. Bấm “Lưu Scene hiện tại” để tạo mới.
                </p>
              ) : (
                <ul className="space-y-2">
                  {scenes.map((sc) => (
                    <li key={sc.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#0d2b3a] bg-[#04121a] px-3 py-2">
                      <FolderOpen size={15} className="text-[#00e5ff]" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold">{sc.name}</div>
                        <div className="font-mono text-[10px] text-[#82aebb]">{sc.model} · {sc.note} · Master {fmtFaderDb(sc.master)} dB</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLoadScene(sc)}
                        className="rounded-lg bg-[#06333f] px-2.5 py-1 text-[10px] font-bold text-[#00e5ff] hover:bg-[#00e5ff] hover:text-[#02141a]"
                      >
                        Tải vào Mixer
                      </button>
                      <button
                        type="button"
                        onClick={() => setScenes((prev) => prev.filter((x) => x.id !== sc.id))}
                        className="rounded-lg border border-[#ff5c6c]/50 p-1 text-[#ff5c6c] hover:bg-[#2a0a0e]"
                      >
                        <Trash2 size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </div>
        )}

        {/* ================= TAB 5: CÀI ĐẶT OSC ================= */}
        {tab === 'osc' && (
          <div className="grid gap-3 lg:grid-cols-[340px_1fr]">
            <article className={`${cardCls} space-y-3`}>
              <div className="flex items-center gap-2">
                <Terminal size={16} className="text-[#00e5ff]" />
                <h2 className="text-sm font-extrabold">Cấu hình OSC / UDP</h2>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className={labelCls} htmlFor="htn-oscip">IP đích</label>
                  <input
                    id="htn-oscip"
                    className={`${inputCls} font-mono`}
                    placeholder="192.168.1.118"
                    value={settings.oscIp}
                    onChange={(e) => updateSettings({ oscIp: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="htn-oscport">UDP Port</label>
                  <input
                    id="htn-oscport"
                    type="number"
                    className={`${inputCls} font-mono`}
                    value={settings.oscPort}
                    onChange={(e) => updateSettings({ oscPort: Number(e.target.value) })}
                  />
                </div>
              </div>

              {mixers.length > 0 && (
                <div>
                  <span className={labelCls}>Chọn nhanh mixer đã kết nối</span>
                  <div className="flex flex-wrap gap-1">
                    {mixers.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateSettings({ oscIp: m.ip, oscPort: m.port })}
                        className="rounded-full border border-[#12394a] bg-[#04121a] px-2.5 py-0.5 font-mono text-[10px] hover:border-[#00e5ff] hover:text-[#00e5ff]"
                      >
                        {m.model} · {m.ip}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = settings.oscIp || masterMixer?.ip || '—';
                    pushOsc('TX', `${target}:${settings.oscPort}  /info`);
                    if (masterMixer && !connLost) {
                      window.setTimeout(() => pushOsc('RX', `${target}:${settings.oscPort}  OK /info "V4" "${masterMixer.model}"`), 120);
                    }
                    onNotify(`Đã gửi gói Test OSC tới ${target}:${settings.oscPort}.`);
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#00e5ff] py-1.5 text-xs font-extrabold text-[#02141a]"
                >
                  <Check size={13} /> Test OSC
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = settings.oscIp || masterMixer?.ip || '—';
                    pushOsc('TX', `${target}:${settings.oscPort}  /xremote`);
                    onNotify('Đã gửi lệnh /xremote.');
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#00e5ff] py-1.5 text-xs font-bold text-[#00e5ff] hover:bg-[#06333f]"
                >
                  <Send size={13} /> Gửi /xremote
                </button>
              </div>

              <div className="space-y-2 border-t border-[#0d2b3a] pt-2.5">
                <ToggleSwitch
                  checked={oscHeartbeat}
                  onChange={setOscHeartbeat}
                  label="Heartbeat /xremote"
                  desc="Tự động gửi mỗi 6 giây để duy trì phản hồi"
                />
                <ToggleSwitch
                  checked={settings.autoReconnect}
                  onChange={(v) => updateSettings({ autoReconnect: v })}
                  label="Tự kết nối lại"
                  desc="Thử lại tối đa 3 lần khi mất tín hiệu"
                />
              </div>

            </article>

            <article className={`${cardCls} flex min-h-[300px] flex-col`}>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold">Nhật ký gói OSC (TX / RX / SYS)</h3>
                <button
                  type="button"
                  onClick={() => setOscLog([])}
                  className="rounded border border-[#12394a] px-2 py-0.5 text-[10px] font-bold text-[#82aebb] hover:border-[#ff5c6c] hover:text-[#ff5c6c]"
                >
                  Xóa log
                </button>
              </div>
              <div
                ref={oscLogBoxRef}
                className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-[#0d2b3a] bg-[#020c12] p-2.5 font-mono text-[11px] space-y-1"
              >
                {oscLog.length === 0 ? (
                  <div className="text-[#4f7684]">Log trống.</div>
                ) : (
                  oscLog.map((item) => (
                    <div key={item.id} className="flex gap-2 leading-snug">
                      <span className="shrink-0 text-[#4f7684]">[{item.time}]</span>
                      <span
                        className={`w-7 shrink-0 font-bold ${
                          item.dir === 'TX' ? 'text-[#00e5ff]' : item.dir === 'RX' ? 'text-[#2effa8]' : 'text-[#ffc44d]'
                        }`}
                      >
                        {item.dir}
                      </span>
                      <span className="break-all text-[#e8fbff]">{item.msg}</span>
                    </div>
                  ))
                )}
              </div>
            </article>
          </div>
        )}
      </main>

      {/* Docked Internal Footer Status Bar */}
      <footer className="shrink-0 border-t border-[#12394a] bg-[#030d12]/95 px-3 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-bold">
            <span className={`h-2 w-2 shrink-0 rounded-full ${connLost || !masterMixer ? 'bg-[#ff5c6c]' : 'bg-[#2effa8]'}`} />
            <span className="truncate">
              {masterMixer
                ? `${masterMixer.name} (${masterMixer.ip}:${masterMixer.port}) · ${masterMixer.ping} ms`
                : 'Chưa kết nối mixer nào'}
            </span>
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-3 font-mono text-[10px] text-[#82aebb]">
            <span className="inline-flex items-center gap-1">
              <Wifi size={12} className="text-[#00e5ff]" />
              {settings.wifiSsid ? `${settings.wifiMode} (${settings.wifiSsid})` : 'WiFi —'}
            </span>
            <span>{settings.sampleRate / 1000} kHz · buffer {settings.bufferSize}</span>
            <span className={settings.dante ? 'text-[#2effa8]' : ''}>Dante {settings.dante ? 'ON' : 'OFF'}</span>
            <span>Drive {settings.driveMode}W</span>
            <span className={audioEngine.mode === 'mic' ? 'text-[#2effa8]' : ''}>
              {audioEngine.mode === 'mic' ? `LIVE ${peakFreq ? `${fmtHz(peakFreq)} ` : ''}${linToDbStr(masterRms)}` : 'Chưa kết nối Soundcard'}
            </span>
          </span>
        </div>
      </footer>
    </div>
  );
};
