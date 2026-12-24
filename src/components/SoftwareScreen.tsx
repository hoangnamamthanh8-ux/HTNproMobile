import React, { useEffect, useRef, useState } from 'react';
import { Phone, X } from 'lucide-react';
import {
  ChannelStrip,
  DetectorConfig,
  DynamicBand,
  EffectPlugin,
  FeedbackLogEntry,
  NotchFilter,
  SoftwareTab,
} from '../types/console';
import { formatFreq } from '../data/presets';
import { SetupLinkPanel } from './SetupLinkPanel';
import { RecallSafeState, SyncClientInfo, SyncLogEntry, SyncSettings } from '../utils/syncClient';

interface HtnproXApi {
  selectChannel: (ch: number) => number;
  getSelectedChannel: () => number;
  getRingingChannel: () => number | null;
  version?: string;
}

declare global {
  interface Window {
    HTNproX?: HtnproXApi;
  }
}

type ExactIframeKey =
  | 'eq'
  | 'dynamics'
  | 'effects'
  | 'eq32'
  | 'matrix'
  | 'setup'
  | 'driverack';

const EXACT_MODULES: Record<ExactIframeKey, { src: string; title: string }> = {
  eq: {
    src: '/modules/auto-feedback-eq.html',
    title: 'HTNproX Auto Feedback EQ',
  },
  dynamics: {
    src: '/modules/dynamics-pro.html',
    title: 'HTNproX COM · GATE · LIMITER PRO',
  },
  effects: {
    src: '/modules/reverb-fx.html',
    title: 'HTNproX REVERB FX1 / FX2',
  },
  eq32: {
    src: '/modules/parametric-eq32.html',
    title: 'HTNproX Parametric EQ 32',
  },
  matrix: {
    src: '/modules/matrix-routing.html',
    title: 'HTNproX Mixer, Matrix Send & Sơ đồ liên kết',
  },
  setup: {
    src: '/modules/setup-v3.html',
    title: 'HTNproX v3.0 — Kết nối · Drive Rack · Studio Pro · OSC',
  },
  driverack: {
    src: '/modules/driverack-dsp.html',
    title: 'HTNproX Chia Way DSP',
  },
};

interface SoftwareScreenProps {
  activeTab: SoftwareTab;
  onChangeTab: (tab: SoftwareTab) => void;
  notches: NotchFilter[];
  selectedNotchId: number;
  onSelectNotch: (id: number) => void;
  onUpdateNotch: (id: number, patch: Partial<NotchFilter>) => void;
  onSpotAdd: (freq: number) => void;
  onClearNotches: () => void;
  onLockAll: () => void;
  onAutoTune: () => void;
  onLearnFeedback: () => void;
  onRunDetection: () => void;
  onHoldSuppressChange: (holding: boolean) => void;
  onEndSession: () => void;
  onResetAll: () => void;
  onFlattenAll: () => void;
  config: DetectorConfig;
  onUpdateConfig: (patch: Partial<DetectorConfig>) => void;
  dynamicBands: DynamicBand[];
  onUpdateDynamicBand: (id: number, patch: Partial<DynamicBand>) => void;
  logs: FeedbackLogEntry[];
  channels: ChannelStrip[];
  allChannels: ChannelStrip[];
  onToggleChannelMute: (channelNumber: number) => void;
  onToggleRouting: (channelId: string, busIdx: number) => void;
  isHunting: boolean;
  isHoldingSuppress: boolean;
  isLearning: boolean;
  masterEnergy: number;
  audioMode: 'off' | 'mic';
  onToggleMic: () => void;
  onExportPreset: () => void;
  onImportPreset: (jsonText: string) => void;
  plugins: EffectPlugin[];
  onAddPlugin: (plugin: EffectPlugin) => void;
  onUpdatePlugin: (id: string, patch: Partial<EffectPlugin>) => void;
  onUpdatePluginParam: (pluginId: string, paramKey: string, value: number) => void;
  onRemovePlugin: (id: string) => void;
  onMovePlugin: (id: string, direction: -1 | 1) => void;
  onNotify: (msg: string) => void;
  selectedCh?: number;
  onChangeSelectedCh?: (ch: number) => void;
  eq12Gains?: number[];
  onChangeEq12Band?: (ch: number, bandIdx: number, gain: number) => void;
  onSetEq12All?: (ch: number, gains: number[]) => void;
  onSyncEq12FromEq32?: (freq: number, gain: number) => void;
  faderPanel?: React.ReactNode;
  setupLink?: {
    status: 'disconnected' | 'connecting' | 'connected' | 'error';
    errorMsg?: string;
    latencyMs: number | null;
    room: string;
    pin: string;
    monPin: string;
    clients: SyncClientInfo[];
    logs: SyncLogEntry[];
    settings: SyncSettings;
    recallSafe: RecallSafeState;
    lastSavedAt: string | null;
    onUpdateRecallSafe: (patch: Partial<RecallSafeState>) => void;
    onExportShow: () => void;
    onImportShowFile: (jsonText: string) => void;
    onUpdateSettings: (patch: Partial<SyncSettings>) => void;
    onReconnect: () => void;
    onDisconnect: () => void;
    onRegeneratePin: (scope: 'foh' | 'monitor') => void;
    onPushSnapshot: () => void;
    onClearLogs: () => void;
  };
}

export function SoftwareScreen({
  activeTab,
  notches,
  selectedNotchId,
  onUpdateNotch,
  onRunDetection,
  config,
  logs,
  onImportPreset,
  selectedCh,
  onChangeSelectedCh,
  faderPanel,
  setupLink,
}: SoftwareScreenProps) {
  const [aboutOpen, setAboutOpen] = useState(false);
  const [setupSubTab, setSetupSubTab] = useState<'link' | 'v3'>('link');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const eqIframeRef = useRef<HTMLIFrameElement | null>(null);
  const activeNotches = notches.filter((n) => n.active);
  const isFaderTab = activeTab === 'FADER';

  const activeIframeKey: ExactIframeKey | null =
    activeTab === 'AUTO NOTCH / EQ'
      ? 'eq'
      : activeTab === 'DYNAMIC SUPPRESSOR'
        ? 'dynamics'
        : activeTab === 'EFFECTS RACK'
          ? 'effects'
          : activeTab === 'PARAMETRIC EQ'
            ? 'eq32'
            : activeTab === 'MATRIX ROUTING'
              ? 'matrix'
              : activeTab === 'SETUP'
                ? 'setup'
                : activeTab === 'DRIVE RACK'
                  ? 'driverack'
                  : null;

  const [mountedIframes, setMountedIframes] = useState<Record<ExactIframeKey, boolean>>({
    eq: true,
    dynamics: false,
    effects: false,
    eq32: false,
    matrix: false,
    setup: false,
    driverack: false,
  });

  useEffect(() => {
    if (!activeIframeKey) return;
    setMountedIframes((prev) =>
      prev[activeIframeKey] ? prev : { ...prev, [activeIframeKey]: true }
    );
  }, [activeIframeKey]);

  // Expose window.HTNproX on the host window delegating to the exact Auto Feedback EQ iframe
  useEffect(() => {
    const getApi = (): HtnproXApi | undefined => {
      try {
        return (eqIframeRef.current?.contentWindow as Window | null)?.HTNproX;
      } catch {
        return undefined;
      }
    };

    window.HTNproX = {
      selectChannel: (ch: number) => {
        const clamped = Math.max(1, Math.min(12, Math.round(ch)));
        const api = getApi();
        if (api && typeof api.selectChannel === 'function') {
          return api.selectChannel(clamped);
        }
        try {
          eqIframeRef.current?.contentWindow?.dispatchEvent(
            new CustomEvent('htnprox:select-channel', { detail: { channel: clamped } })
          );
        } catch {
          // ignore if iframe not ready yet
        }
        return clamped;
      },
      getSelectedChannel: () => getApi()?.getSelectedChannel?.() ?? (selectedCh ?? 1),
      getRingingChannel: () => getApi()?.getRingingChannel?.() ?? null,
      version: 'pro-5pack',
    };
  }, [selectedCh]);

  // Sync fader channel selection into the exact Auto Feedback EQ iframe
  useEffect(() => {
    if (typeof selectedCh !== 'number') return;
    const clamped = Math.max(1, Math.min(12, Math.round(selectedCh)));
    try {
      const win = eqIframeRef.current?.contentWindow as Window | null;
      if (!win) return;
      const api = win.HTNproX;
      if (api && typeof api.getSelectedChannel === 'function' && api.getSelectedChannel() !== clamped) {
        api.selectChannel(clamped);
      }
    } catch {
      // ignore cross-frame timing errors
    }
  }, [selectedCh]);

  const attachEqListeners = () => {
    const win = eqIframeRef.current?.contentWindow as Window | null;
    if (!win) return;
    const handleChannel = (ev: Event) => {
      const detail = (ev as CustomEvent<{ selected?: number; ringing?: number | null }>).detail;
      if (!detail) return;
      if (typeof detail.selected === 'number' && detail.selected >= 1 && detail.selected <= 12) {
        if (detail.selected !== selectedCh && onChangeSelectedCh) {
          onChangeSelectedCh(detail.selected);
        }
      }
      window.dispatchEvent(new CustomEvent('htnprox:channel', { detail }));
    };
    win.removeEventListener('htnprox:channel', handleChannel);
    win.addEventListener('htnprox:channel', handleChannel);
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onImportPreset(reader.result);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="screen-frame relative rounded-md overflow-hidden border border-[#2d404f]/60 flex flex-col w-full h-full min-h-0 text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json"
        className="hidden"
        onChange={handleFileImport}
      />

      {/* Sub-tab header inside SETUP: 2-Way Sync & Mobile QR | Setup v3.0 (OSC / Drive Rack) */}
      {activeTab === 'SETUP' && setupLink && (
        <div className="shrink-0 flex items-center gap-1.5 px-2 py-1.5 bg-[#08131d] border-b border-cyan-500/30 touch-scroll-x no-scrollbar">
          <button
            type="button"
            onClick={() => setSetupSubTab('link')}
            className={`px-3 py-1.5 sm:py-1 rounded text-[11px] sm:text-[10.5px] font-bold tracking-wide cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              setupSubTab === 'link'
                ? 'bg-cyan-500/25 border border-cyan-400/70 text-cyan-100'
                : 'bg-slate-900/70 border border-slate-700/70 text-slate-400 hover:text-slate-200'
            }`}
          >
            Liên kết 2 chiều &amp; App Điện thoại
          </button>
          <button
            type="button"
            onClick={() => setSetupSubTab('v3')}
            className={`px-3 py-1.5 sm:py-1 rounded text-[11px] sm:text-[10.5px] font-bold tracking-wide cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              setupSubTab === 'v3'
                ? 'bg-cyan-500/25 border border-cyan-400/70 text-cyan-100'
                : 'bg-slate-900/70 border border-slate-700/70 text-slate-400 hover:text-slate-200'
            }`}
          >
            Setup v3.0 (Mixer / OSC / Drive Rack)
          </button>
          <span className="ml-auto text-[10px] font-mono-tech text-slate-400 hidden sm:inline whitespace-nowrap">
            {setupLink.status === 'connected'
              ? `● ${setupLink.clients.length} thiết bị đang đồng bộ`
              : '○ Chưa kết nối'}
          </span>
        </div>
      )}

      {/* Native 2-way Sync & Mobile App Pairing Panel */}
      {activeTab === 'SETUP' && setupLink && setupSubTab === 'link' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <SetupLinkPanel {...setupLink} />
        </div>
      )}

      {/* Dedicated full-screen FADER menu (kept mounted so 2-way sync & audio meters stay live) */}
      {faderPanel && (
        <div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${isFaderTab ? '' : 'hidden'}`}>
          {faderPanel}
        </div>
      )}

      {/* Exact user-provided HTML modules (keep-alive iframes, zero modification) */}
      {(Object.keys(EXACT_MODULES) as ExactIframeKey[]).map((key) => {
        if (!mountedIframes[key]) return null;
        const mod = EXACT_MODULES[key];
        const visible =
          activeIframeKey === key &&
          !(key === 'setup' && setupLink && setupSubTab === 'link');
        return (
          <iframe
            key={key}
            ref={key === 'eq' ? eqIframeRef : undefined}
            src={mod.src}
            title={mod.title}
            allow="microphone; autoplay; clipboard-read; clipboard-write; fullscreen; display-capture"
            onLoad={key === 'eq' ? attachEqListeners : undefined}
            className={`w-full h-full flex-1 min-h-0 border-0 block ${visible ? '' : 'hidden'}`}
          />
        );
      })}

      <div
        className={`flex-1 min-h-0 overflow-y-auto p-1.5 bg-[#0b131b] flex flex-col gap-1.5 ${
          activeIframeKey || isFaderTab ? 'hidden' : ''
        }`}
      >

        {activeTab === 'FEEDBACK DETECTOR' && (
          <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-2 min-h-[395px]">
            <div className="sw-panel rounded-md p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wider text-cyan-200 uppercase">
                  Active Notch Filter Bank ({activeNotches.length} active)
                </h2>
                <button
                  type="button"
                  onClick={onRunDetection}
                  className="px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/60 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
                >
                  Scan Now
                </button>
              </div>
              <div className="overflow-auto flex-1">
                <table className="w-full text-[10px] font-mono-tech">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-700/60 text-left">
                      <th className="py-1.5 px-1.5">Slot</th>
                      <th className="py-1.5 px-1.5">Freq</th>
                      <th className="py-1.5 px-1.5">Cut</th>
                      <th className="py-1.5 px-1.5">Q</th>
                      <th className="py-1.5 px-1.5">State</th>
                      <th className="py-1.5 px-1.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {notches.map((n) => (
                      <tr
                        key={n.id}
                        className={`border-b border-slate-800/70 hover:bg-slate-800/30 ${
                          n.id === selectedNotchId ? 'bg-cyan-500/10' : ''
                        }`}
                      >
                        <td className="py-1 px-1.5 text-slate-300">#{n.id}</td>
                        <td className="py-1 px-1.5 text-cyan-200 font-semibold">{formatFreq(n.freq)}</td>
                        <td className="py-1 px-1.5 text-amber-300">{n.active ? `${n.gain.toFixed(1)} dB` : '0.0 dB'}</td>
                        <td className="py-1 px-1.5 text-slate-300">{n.q.toFixed(0)}</td>
                        <td className="py-1 px-1.5">
                          <span className={n.active ? (n.locked ? 'text-amber-300' : 'text-emerald-400') : 'text-slate-500'}>
                            {n.active ? (n.locked ? 'Locked' : n.detected ? 'Caught' : 'Spot') : 'Idle'}
                          </span>
                        </td>
                        <td className="py-1 px-1.5 text-right space-x-1">
                          <button
                            type="button"
                            onClick={() => onUpdateNotch(n.id, { locked: !n.locked, active: true })}
                            className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600/60 text-slate-200 hover:border-amber-400 cursor-pointer"
                          >
                            {n.locked ? 'Unlock' : 'Lock'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateNotch(n.id, { active: !n.active, gain: n.active ? 0 : config.depth * 0.65 })
                            }
                            className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600/60 text-slate-200 hover:border-cyan-400 cursor-pointer"
                          >
                            {n.active ? 'Off' : 'On'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="sw-panel rounded-md p-3 flex flex-col gap-2">
              <h2 className="text-xs font-semibold tracking-wider text-cyan-200 uppercase">
                Detection Event Log
              </h2>
              <div className="space-y-1.5 overflow-auto flex-1">
                {logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#0d161f] border border-slate-800/80 text-[10px]"
                  >
                    <div className="flex items-center gap-2 font-mono-tech">
                      <span className="text-slate-500">{entry.time}</span>
                      <span className="text-cyan-200 font-semibold">{formatFreq(entry.freq)}</span>
                    </div>
                    <div className="flex items-center gap-2.5 font-mono-tech">
                      <span className="text-slate-300">Peak {entry.peakDb.toFixed(1)} dB</span>
                      <span className="text-amber-300">Cut {entry.notchDepth.toFixed(1)} dB</span>
                      <span
                        className={`font-semibold ${
                          entry.status === 'Notched'
                            ? 'text-emerald-400'
                            : entry.status === 'Locked'
                              ? 'text-amber-300'
                              : 'text-cyan-300'
                        }`}
                      >
                        {entry.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {aboutOpen && (
        <div
          className="absolute inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setAboutOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-lg border border-cyan-500/45 bg-gradient-to-b from-[#0e1b29] to-[#081018] shadow-[0_24px_60px_rgba(0,0,0,0.85)] p-5 text-center flex flex-col items-center gap-3 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setAboutOpen(false)}
              aria-label="Close"
              className="absolute top-3 right-3 p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="w-24 h-24 rounded-2xl overflow-hidden ring-2 ring-cyan-400/50 bg-[#061838]">
              <img
                src="/assets/aistudio/htnpro_logo_text_cutout_45f3f0f1.png"
                alt="HTNpro HoangNamÂmThanh8"
                className="w-full h-full object-cover block"
              />
            </div>
            <h2 className="font-display text-lg font-bold text-white">HTNproX Auto Feedback EQ</h2>
            <div className="w-full rounded-md bg-[#0b1520] border border-slate-700/60 px-3 py-2 text-[11px]">
              <div className="font-semibold text-amber-300">HoangNamÂmThanh8</div>
              <div className="flex items-center justify-center gap-1.5 font-mono-tech text-slate-200 mt-0.5">
                <Phone className="w-3.5 h-3.5 text-cyan-400" />
                <span>0948820248</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAboutOpen(false)}
              className="w-full py-1.5 rounded bg-cyan-600/85 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
