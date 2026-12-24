/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  Cpu,
  Gauge,
  Grid2x2,
  Headphones,
  Lock,
  Redo2,
  Settings,
  ShieldCheck,
  SlidersVertical,
  Sparkles,
  Undo2,
  Unlock,
} from 'lucide-react';
import {
  BankKey,
  ChannelStrip,
  DetectorConfig,
  DynamicBand,
  EffectPlugin,
  FeedbackLogEntry,
  HardwareNavKey,
  NotchFilter,
  SoftwareTab,
} from './types/console';
import {
  INITIAL_BANKS,
  INITIAL_DETECTOR_CONFIG,
  INITIAL_DYNAMIC_BANDS,
  INITIAL_LOGS,
  INITIAL_NOTCHES,
  INITIAL_PLUGINS,
  formatFreq,
} from './data/presets';
import { SoftwareScreen } from './components/SoftwareScreen';
import { ConsoleHardware } from './components/ConsoleHardware';
import { RotaryKnob } from './components/RotaryKnob';
import { audioEngine } from './utils/audioEngine';
import {
  createDefaultEq12Channels,
  createEmptyNotches,
  findNearestEq12Index,
  loadEq12Channels,
  saveEq12Channels,
  ChEq12State,
} from './utils/eqLink';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import {
  AuxSendState,
  HtnSyncClient,
  RecallSafeState,
  StripSyncState,
  SyncClientInfo,
  SyncLogEntry,
  SyncSettings,
  loadOrCreateConsoleRoom,
  loadSyncSettings,
  saveConsoleRoom,
  saveSyncSettings,
} from './utils/syncClient';

const STORAGE_KEY = 'htnprox_console_state_v1';

const HW_NAV_KEYS: HardwareNavKey[] = [
  'HOME',
  'FADER',
  'DYNAMICS',
  'EFFECTS',
  'EQ',
  'ROUTING',
  'SETUP',
  'DRIVE RACK',
];

const MOBILE_NAV_META: Record<
  HardwareNavKey,
  { short: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  HOME: { short: 'HOME', Icon: AudioLines },
  FADER: { short: 'FADER', Icon: SlidersVertical },
  DYNAMICS: { short: 'DYN', Icon: Gauge },
  EFFECTS: { short: 'FX', Icon: Sparkles },
  EQ: { short: 'EQ', Icon: Activity },
  ROUTING: { short: 'ROUTE', Icon: Grid2x2 },
  SETUP: { short: 'SETUP', Icon: Settings },
  'DRIVE RACK': { short: 'DRIVE', Icon: Cpu },
};

function nowTimeStr(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
}

export default function App() {
  const [hwNav, setHwNav] = useState<HardwareNavKey>('HOME');
  const [activeTab, setActiveTab] = useState<SoftwareTab>('AUTO NOTCH / EQ');
  const [mobileMonOpen, setMobileMonOpen] = useState<boolean>(false);

  // Real-time 2-way sync & mobile pairing state
  const initRoom = useRef(loadOrCreateConsoleRoom()).current;
  const [syncRoom] = useState<string>(initRoom.room);
  const [syncPin, setSyncPin] = useState<string>(initRoom.pin);
  const [syncMonPin, setSyncMonPin] = useState<string>('');
  const [syncSettings, setSyncSettings] = useState<SyncSettings>(() => loadSyncSettings());
  const [syncStatus, setSyncStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [syncError, setSyncError] = useState<string>('');
  const [syncLatency, setSyncLatency] = useState<number | null>(null);
  const [syncClients, setSyncClients] = useState<SyncClientInfo[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [recallSafe, setRecallSafe] = useState<RecallSafeState>({
    safeGain: true,
    safeMaster: true,
    safeMute: false,
  });
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [eq32Gains, setEq32Gains] = useState<number[]>(() => new Array(32).fill(0));
  const [auxSends, setAuxSends] = useState<Record<string, AuxSendState>>(() => ({
    aux1: { level: 0, mute: false },
    aux2: { level: 0, mute: false },
    aux3: { level: 0, mute: false },
    aux4: { level: 0, mute: false },
    aux5: { level: 0, mute: false },
    aux6: { level: 0, mute: false },
  }));

  // Quick Booth Console PIN Lock (keeps audio & sync running while locking UI)
  const [boothPinModalOpen, setBoothPinModalOpen] = useState(false);
  const [boothPin, setBoothPin] = useState<string>(() => {
    try {
      return window.localStorage.getItem('htnprox_booth_pin') || '';
    } catch {
      return '';
    }
  });
  const [boothLocked, setBoothLocked] = useState<boolean>(false);
  const [boothPinInput, setBoothPinInput] = useState<string>('');
  const [boothPinError, setBoothPinError] = useState<string>('');

  // Global Undo / Redo snapshot history
  type ConsoleUndoSnap = {
    banks: Record<BankKey, ChannelStrip[]>;
    masterFader: number;
    masterMuted: boolean;
    eq32Gains: number[];
    activePad: number;
  };
  const undoPastRef = useRef<ConsoleUndoSnap[]>([]);
  const undoFutureRef = useRef<ConsoleUndoSnap[]>([]);
  const [undoCounts, setUndoCounts] = useState({ past: 0, future: 0 });
  const undoSnapRef = useRef<ConsoleUndoSnap | null>(null);

  const [remoteStripUpdate, setRemoteStripUpdate] = useState<{
    seq: number;
    id: string;
    patch: Partial<StripSyncState>;
  } | null>(null);
  const syncClientRef = useRef<HtnSyncClient | null>(null);
  const syncSettingsRef = useRef<SyncSettings>(syncSettings);
  syncSettingsRef.current = syncSettings;
  const remoteSeqRef = useRef<number>(0);
  const snapshotGetterRef = useRef<(() => Record<string, StripSyncState>) | null>(null);
  const [activeBank, setActiveBank] = useState<BankKey>('1-12');
  const [selectedCh, setSelectedCh] = useState<number>(1);
  const [eq12Channels, setEq12Channels] = useState<ChEq12State[]>(() => loadEq12Channels());
  const [notchesByCh, setNotchesByCh] = useState<Record<number, NotchFilter[]>>(() => ({
    1: INITIAL_NOTCHES,
  }));
  const notches = notchesByCh[selectedCh] ?? createEmptyNotches(INITIAL_NOTCHES);
  const setNotches = useCallback(
    (updater: NotchFilter[] | ((prev: NotchFilter[]) => NotchFilter[])) => {
      setNotchesByCh((prevMap) => {
        const current = prevMap[selectedCh] ?? createEmptyNotches(INITIAL_NOTCHES);
        const next = typeof updater === 'function' ? updater(current) : updater;
        return { ...prevMap, [selectedCh]: next };
      });
    },
    [selectedCh]
  );
  const [selectedNotchId, setSelectedNotchId] = useState<number>(2);
  const [config, setConfig] = useState<DetectorConfig>(INITIAL_DETECTOR_CONFIG);
  const [dynamicBands, setDynamicBands] = useState<DynamicBand[]>(INITIAL_DYNAMIC_BANDS);
  const [logs, setLogs] = useState<FeedbackLogEntry[]>(INITIAL_LOGS);
  const [plugins, setPlugins] = useState<EffectPlugin[]>(INITIAL_PLUGINS);
  const [banks, setBanks] = useState<Record<BankKey, ChannelStrip[]>>(INITIAL_BANKS);
  const [recentColors, setRecentColors] = useState<string[]>([
    '#1E90FF',
    '#14F1DF',
    '#39E600',
    '#FF8C00',
    '#A020F0',
    '#FF66CC',
  ]);

  // Master & monitor state
  const [masterFader, setMasterFader] = useState<number>(52);
  const [masterSelected, setMasterSelected] = useState<boolean>(false);
  const [masterSolo, setMasterSolo] = useState<boolean>(false);
  const [masterMuted, setMasterMuted] = useState<boolean>(false);
  const [allMuted, setAllMuted] = useState<boolean>(false);
  const [activePad, setActivePad] = useState<number>(13); // Pad 13 lit amber like screenshot
  const [monitorLevel, setMonitorLevel] = useState<number>(68);
  const [monoActive, setMonoActive] = useState<boolean>(false);

  // Engine live states
  const [isHunting, setIsHunting] = useState<boolean>(true);
  const [isHoldingSuppress, setIsHoldingSuppress] = useState<boolean>(false);
  const [isLearning, setIsLearning] = useState<boolean>(false);
  const [audioMode, setAudioMode] = useState<'off' | 'mic'>('off');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Restore persisted state once on mount (if user saved changes)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.notches) && parsed.notches.length === 16) {
          setNotchesByCh((prev) => ({ ...prev, 1: parsed.notches }));
        }
        if (parsed.notchesByCh && typeof parsed.notchesByCh === 'object') {
          setNotchesByCh(parsed.notchesByCh);
        }
        if (parsed.config) setConfig((prev) => ({ ...prev, ...parsed.config }));
        if (typeof parsed.masterFader === 'number') setMasterFader(parsed.masterFader);
        if (Array.isArray(parsed.plugins) && parsed.plugins.length > 0) setPlugins(parsed.plugins);
        if (parsed.banks && typeof parsed.banks === 'object') {
          setBanks((prev) => ({ ...prev, ...parsed.banks }));
        }
        if (Array.isArray(parsed.recentColors) && parsed.recentColors.length > 0) {
          setRecentColors(parsed.recentColors);
        }
      }
    } catch {
      // ignore corrupted local storage
    }
  }, []);

  // Persist notches, config, banks, recentColors, and persistable plugins on change
  useEffect(() => {
    try {
      const persistablePlugins = plugins.filter(
        (p) => p.format !== 'WORKLET_JS' && p.format !== 'IR_CONVOLVER'
      );
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          notches,
          notchesByCh,
          config,
          masterFader,
          plugins: persistablePlugins,
          banks,
          recentColors,
        })
      );
    } catch {
      // ignore quota errors
    }
  }, [notches, notchesByCh, config, masterFader, plugins, banks, recentColors]);

  useEffect(() => {
    saveEq12Channels(eq12Channels);
  }, [eq12Channels]);

  const activeEq12Gains =
    eq12Channels.find((c) => c.ch === Math.max(1, Math.min(12, selectedCh)))?.eqGains ??
    eq12Channels[0]?.eqGains ??
    Array(12).fill(0);

  useEffect(() => {
    audioEngine.syncEq12(activeEq12Gains, config.engineEnabled && !config.bypass);
  }, [activeEq12Gains, config.engineEnabled, config.bypass]);

  const handleChangeEq12Band = useCallback((ch: number, bandIdx: number, gain: number) => {
    const chClamped = Math.max(1, Math.min(12, ch));
    setEq12Channels((prev) =>
      prev.map((c) => {
        if (c.ch !== chClamped) return c;
        const nextG = [...c.eqGains];
        nextG[bandIdx] = Number(Math.max(-15, Math.min(12, gain)).toFixed(1));
        return { ...c, eqGains: nextG };
      })
    );
  }, []);

  const handleSetEq12All = useCallback((ch: number, gains: number[]) => {
    const chClamped = Math.max(1, Math.min(12, ch));
    setEq12Channels((prev) =>
      prev.map((c) => (c.ch === chClamped ? { ...c, eqGains: gains.slice(0, 12) } : c))
    );
  }, []);

  const handleSyncEq12FromEq32 = useCallback(
    (freq: number, gain: number) => {
      const bandIdx = findNearestEq12Index(freq);
      handleChangeEq12Band(selectedCh, bandIdx, gain);
    },
    [handleChangeEq12Band, selectedCh]
  );

  // Keep real Web Audio filter bank & external plugin chain in sync
  useEffect(() => {
    audioEngine.syncNotches(notches, config.bypass || !config.engineEnabled);
  }, [notches, config.bypass, config.engineEnabled]);

  useEffect(() => {
    audioEngine.syncPlugins(plugins);
  }, [plugins]);

  useEffect(() => {
    audioEngine.setMasterLevel((masterFader / 100) * (monitorLevel / 100) * (masterMuted || allMuted ? 0 : 1));
  }, [masterFader, monitorLevel, masterMuted, allMuted]);

  // Keep React audioMode strictly synchronized with unified audioEngine (HOME MIC & SETUP USB)
  useEffect(() => {
    setAudioMode(audioEngine.mode);
    const unsub = audioEngine.subscribeState(() => {
      setAudioMode(audioEngine.mode);
    });
    return () => {
      unsub();
      audioEngine.stopAll();
    };
  }, []);

  const currentChannels = banks[activeBank];
  const allChannels = React.useMemo(
    () => [...banks['1-12'], ...banks['13-24'], ...banks['25-36']].slice(0, 32),
    [banks],
  );
  const unmutedEnergy =
    currentChannels.reduce((acc, c) => acc + (c.muted || allMuted ? 0 : c.fader), 0) /
    (currentChannels.length * 100);
  const masterEnergy = Math.max(0.18, Math.min(0.95, (unmutedEnergy * 0.65 + (masterFader / 100) * 0.65)));

  const handleUpdateConfig = useCallback((patch: Partial<DetectorConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateNotch = useCallback((id: number, patch: Partial<NotchFilter>) => {
    setNotches((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  }, []);

  const handleSpotAdd = useCallback(
    (freq: number) => {
      const clampedFreq = Math.max(20, Math.min(20000, freq));
      const cutGain = Number(Math.max(-18, config.depth * 0.68).toFixed(1));
      setNotches((prev) => {
        const free = prev.find((n) => !n.active);
        const targetId = free ? free.id : selectedNotchId;
        setSelectedNotchId(targetId);
        return prev.map((n) =>
          n.id === targetId
            ? {
                ...n,
                freq: clampedFreq,
                gain: cutGain,
                q: config.bandwidthQ,
                active: true,
                detected: true,
                severity: 'critical',
                label: 'FEEDBACK DETECTED',
                ageSeconds: 0,
              }
            : n
        );
      });
      // Push caught feedback cut straight into the selected channel's 12-band EQ (and therefore EQ menu)
      const nearestBand = findNearestEq12Index(clampedFreq);
      const chClamped = Math.max(1, Math.min(12, selectedCh));
      setEq12Channels((prev) =>
        prev.map((c) => {
          if (c.ch !== chClamped) return c;
          const nextG = [...c.eqGains];
          nextG[nearestBand] = Number(Math.max(-15, Math.min(nextG[nearestBand] ?? 0, cutGain)).toFixed(1));
          return { ...c, eqGains: nextG };
        })
      );
      setLogs((prev) => [
        {
          id: `log-${Date.now()}`,
          time: nowTimeStr(),
          freq: clampedFreq,
          peakDb: audioEngine.getRmsPeakDb()?.peakDb ?? -18,
          notchDepth: cutGain,
          status: 'Notched',
        },
        ...prev.slice(0, 19),
      ]);
      showToast(`CH${selectedCh}: Đã cắt hú ${formatFreq(clampedFreq)} (${cutGain} dB) thẳng vào EQ`);
    },
    [config.bandwidthQ, config.depth, selectedNotchId, selectedCh, setNotches, showToast]
  );

  const handleClearNotches = useCallback(() => {
    setNotches((prev) =>
      prev.map((n) => (n.locked ? n : { ...n, active: false, gain: 0, detected: false }))
    );
    showToast('Cleared all unlocked notches');
  }, [showToast]);

  const handleLockAll = useCallback(() => {
    setNotches((prev) => {
      const active = prev.filter((n) => n.active);
      const allLocked = active.length > 0 && active.every((n) => n.locked);
      showToast(allLocked ? 'Unlocked all active notches' : 'Locked all active notches');
      return prev.map((n) => (n.active ? { ...n, locked: !allLocked } : n));
    });
  }, [showToast]);

  const handleAutoTune = useCallback(() => {
    setNotches((prev) =>
      prev.map((n) =>
        n.active && !n.locked
          ? {
              ...n,
              gain: Math.max(-19, Math.min(-4, n.gain * 1.12)),
              q: Math.min(60, n.q + 4),
            }
          : n
      )
    );
    showToast('Auto-tuned notch depths and Q bandwidths');
  }, [showToast]);

  const handleRunDetection = useCallback(() => {
    setIsHunting((prev) => {
      const next = !prev;
      showToast(next ? 'Active feedback hunting resumed' : 'Feedback hunting paused');
      return next;
    });
  }, [showToast]);

  // Real-time FFT auto-feedback detection loop when hunting & audio input is active
  useEffect(() => {
    if (!isHunting || !config.engineEnabled || config.bypass || !config.autoNotch || audioMode === 'off') {
      return;
    }
    const intervalMs =
      config.detectionSpeed === 'Fast' ? 400 : config.detectionSpeed === 'Med' ? 850 : 1500;
    const id = window.setInterval(() => {
      const existingFreqs = notches.filter((n) => n.active).map((n) => n.freq);
      const peak = audioEngine.detectFeedbackPeak(config.threshold, config.sensitivity, existingFreqs);
      if (peak) {
        handleSpotAdd(peak.freq);
        setLogs((prev) =>
          prev.length > 0 ? [{ ...prev[0], peakDb: peak.peakDb }, ...prev.slice(1)] : prev,
        );
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [
    isHunting,
    config.engineEnabled,
    config.bypass,
    config.autoNotch,
    config.detectionSpeed,
    config.threshold,
    config.sensitivity,
    audioMode,
    notches,
    handleSpotAdd,
  ]);

  const handleLearnFeedback = useCallback(() => {
    if (isLearning) return;
    if (audioMode === 'off') {
      showToast('Bật MIC INPUT để quét hú thật!');
      return;
    }
    setIsLearning(true);
    showToast('Đang phân tích đỉnh cộng hưởng FFT thực tế...');
    window.setTimeout(() => {
      const existingFreqs = notches.filter((n) => n.active).map((n) => n.freq);
      const peak = audioEngine.detectFeedbackPeak(config.threshold, Math.max(80, config.sensitivity), existingFreqs);
      if (peak) {
        handleSpotAdd(peak.freq);
        showToast(`Đã bắt đỉnh hú thật tại ${formatFreq(peak.freq)} (${peak.peakDb} dB)`);
      } else {
        showToast('Chưa phát hiện đỉnh hú vượt ngưỡng trong phổ hiện tại');
      }
      setIsLearning(false);
    }, 650);
  }, [audioMode, config.sensitivity, config.threshold, handleSpotAdd, isLearning, notches, showToast]);

  const handleFlattenAll = useCallback(() => {
    setNotches((prev) => prev.map((n) => ({ ...n, gain: 0, detected: false })));
    showToast('Flattened all notch filters to 0.0 dB');
  }, [showToast]);

  const handleResetAll = useCallback(() => {
    setNotchesByCh({ 1: INITIAL_NOTCHES });
    setEq12Channels(createDefaultEq12Channels());
    setConfig(INITIAL_DETECTOR_CONFIG);
    setDynamicBands(INITIAL_DYNAMIC_BANDS);
    setBanks(INITIAL_BANKS);
    setMasterFader(52);
    setMasterMuted(true);
    setAllMuted(false);
    setActivePad(13);
    setSelectedNotchId(2);
    setPlugins(INITIAL_PLUGINS);
    showToast('Console reset to default Live scene');
  }, [showToast]);

  const handleEndSession = useCallback(() => {
    setIsHunting(false);
    audioEngine.stopAll();
    setAudioMode('off');
    showToast('Detection session stopped');
  }, [showToast]);

  // KEY menu & license gate removed — all console modules are unlocked by default

  const masterRef = useRef({
    masterFader,
    masterMuted,
    masterSolo,
    selectedCh,
    activePad,
    eq32Gains,
    auxSends,
    recallSafe,
  });
  masterRef.current = {
    masterFader,
    masterMuted,
    masterSolo,
    selectedCh,
    activePad,
    eq32Gains,
    auxSends,
    recallSafe,
  };

  // Track latest snapshot for Undo/Redo
  undoSnapRef.current = {
    banks,
    masterFader,
    masterMuted,
    eq32Gains,
    activePad,
  };

  const pushUndoSnapshot = useCallback(() => {
    const cur = undoSnapRef.current;
    if (!cur) return;
    undoPastRef.current = [...undoPastRef.current.slice(-24), cur];
    undoFutureRef.current = [];
    setUndoCounts({ past: undoPastRef.current.length, future: 0 });
  }, []);

  const handleUndo = useCallback(() => {
    const past = undoPastRef.current;
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    undoPastRef.current = past.slice(0, -1);
    if (undoSnapRef.current) {
      undoFutureRef.current = [...undoFutureRef.current.slice(-24), undoSnapRef.current];
    }
    setBanks(prev.banks);
    setMasterFader(prev.masterFader);
    setMasterMuted(prev.masterMuted);
    setEq32Gains(prev.eq32Gains);
    setActivePad(prev.activePad);
    setUndoCounts({ past: undoPastRef.current.length, future: undoFutureRef.current.length });
    showToast('Đã hoàn tác (Undo)');
  }, [showToast]);

  const handleRedo = useCallback(() => {
    const future = undoFutureRef.current;
    if (future.length === 0) return;
    const next = future[future.length - 1];
    undoFutureRef.current = future.slice(0, -1);
    if (undoSnapRef.current) {
      undoPastRef.current = [...undoPastRef.current.slice(-24), undoSnapRef.current];
    }
    setBanks(next.banks);
    setMasterFader(next.masterFader);
    setMasterMuted(next.masterMuted);
    setEq32Gains(next.eq32Gains);
    setActivePad(next.activePad);
    setUndoCounts({ past: undoPastRef.current.length, future: undoFutureRef.current.length });
    showToast('Đã làm lại (Redo)');
  }, [showToast]);

  // Global keyboard shortcuts: Ctrl+Z / Ctrl+Shift+Z (or Cmd on macOS)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (boothLocked) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [boothLocked, handleUndo, handleRedo]);

  // Build unified .htnshow payload
  const buildShowPayload = useCallback(() => {
    const persistablePlugins = plugins.filter(
      (p) => p.format !== 'WORKLET_JS' && p.format !== 'IR_CONVOLVER'
    );
    return {
      format: 'htnshow',
      version: 2,
      room: syncRoom,
      savedAt: new Date().toISOString(),
      banks,
      notchesByCh,
      eq12Channels,
      eq32Gains,
      auxSends,
      config,
      dynamicBands,
      plugins: persistablePlugins,
      masterFader,
      masterMuted,
      activePad,
      recallSafe,
      recentColors,
    };
  }, [
    plugins,
    syncRoom,
    banks,
    notchesByCh,
    eq12Channels,
    eq32Gains,
    auxSends,
    config,
    dynamicBands,
    masterFader,
    masterMuted,
    activePad,
    recallSafe,
    recentColors,
  ]);

  const showPayloadRef = useRef(buildShowPayload);
  showPayloadRef.current = buildShowPayload;

  // Periodic server-side Show auto-save (every 15s)
  useEffect(() => {
    const saveNow = async () => {
      try {
        const res = await fetch(`/api/show/${encodeURIComponent(syncRoom)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(showPayloadRef.current()),
        });
        if (res.ok) setLastSavedAt(nowTimeStr());
      } catch {
        // offline - localStorage still preserves core state
      }
    };
    const t = window.setTimeout(saveNow, 2500);
    const interval = window.setInterval(saveNow, 15000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
    };
  }, [syncRoom]);

  const handleExportShow = useCallback(() => {
    const payload = JSON.stringify(showPayloadRef.current(), null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `htnprox-${syncRoom}.htnshow`;
    a.click();
    URL.revokeObjectURL(url);
    setLastSavedAt(nowTimeStr());
    showToast(`Đã xuất Show (.htnshow) cho phòng ${syncRoom}`);
  }, [syncRoom, showToast]);

  const handleImportShowFile = useCallback(
    (jsonText: string) => {
      try {
        const data = JSON.parse(jsonText);
        if (!data || typeof data !== 'object') throw new Error('invalid');
        pushUndoSnapshot();
        if (data.banks && typeof data.banks === 'object') setBanks(data.banks);
        if (data.notchesByCh && typeof data.notchesByCh === 'object') setNotchesByCh(data.notchesByCh);
        if (Array.isArray(data.eq12Channels) && data.eq12Channels.length > 0) setEq12Channels(data.eq12Channels);
        if (Array.isArray(data.eq32Gains) && data.eq32Gains.length === 32) setEq32Gains(data.eq32Gains);
        if (data.auxSends && typeof data.auxSends === 'object') setAuxSends((prev) => ({ ...prev, ...data.auxSends }));
        if (data.config && typeof data.config === 'object') setConfig((prev) => ({ ...prev, ...data.config }));
        if (Array.isArray(data.dynamicBands)) setDynamicBands(data.dynamicBands);
        if (Array.isArray(data.plugins) && data.plugins.length > 0) setPlugins(data.plugins);
        if (!recallSafe.safeMaster && typeof data.masterFader === 'number') setMasterFader(data.masterFader);
        if (!recallSafe.safeMute && typeof data.masterMuted === 'boolean') setMasterMuted(data.masterMuted);
        if (typeof data.activePad === 'number') setActivePad(data.activePad);
        if (data.recallSafe && typeof data.recallSafe === 'object') {
          setRecallSafe((prev) => ({ ...prev, ...data.recallSafe }));
        }
        if (Array.isArray(data.recentColors) && data.recentColors.length > 0) setRecentColors(data.recentColors);
        setLastSavedAt(nowTimeStr());
        showToast('Đã nạp Show (.htnshow) thành công');
        window.setTimeout(() => pushFullSnapshot(), 120);
      } catch {
        showToast('File Show (.htnshow) không hợp lệ');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pushUndoSnapshot, recallSafe.safeMaster, recallSafe.safeMute, showToast]
  );

  const pushFullSnapshot = useCallback(() => {
    const client = syncClientRef.current;
    if (!client || client.status !== 'connected') return;
    const strips = snapshotGetterRef.current ? snapshotGetterRef.current() : {};
    const m = masterRef.current;
    client.sendSnapshot({
      strips,
      auxSends: m.auxSends,
      eq32: m.eq32Gains,
      master: { fader: m.masterFader, mute: m.masterMuted, solo: m.masterSolo },
      selectedCh: m.selectedCh,
      scenePad: m.activePad,
      recallSafe: m.recallSafe,
      updatedAt: Date.now(),
    });
  }, []);

  const appendSyncLog = useCallback((entry: SyncLogEntry) => {
    setSyncLogs((prev) => [entry, ...prev].slice(0, 60));
  }, []);

  // Connect real-time 2-way WebSocket sync client
  useEffect(() => {
    const client = new HtnSyncClient(
      {
        role: 'console',
        room: syncRoom,
        pin: syncPin,
        name: 'HTNproX Console',
        wsUrl: syncSettingsRef.current.customWsUrl,
        autoReconnect: syncSettingsRef.current.autoReconnect,
      },
      {
        onStatusChange: (st, msg) => {
          setSyncStatus(st);
          setSyncError(msg || '');
        },
        onLatency: (rtt) => setSyncLatency(rtt),
        onLog: appendSyncLog,
        onInit: ({ pin, monPin, clients }) => {
          if (pin) {
            setSyncPin(pin);
            saveConsoleRoom(syncRoom, pin);
          }
          if (monPin) setSyncMonPin(monPin);
          setSyncClients(clients);
          window.setTimeout(() => pushFullSnapshot(), 80);
        },
        onPresence: ({ clients, pin, monPin }) => {
          setSyncClients(clients);
          if (pin) {
            setSyncPin(pin);
            saveConsoleRoom(syncRoom, pin);
          }
          if (monPin) setSyncMonPin(monPin);
        },
        onStripUpdate: (id, patch) => {
          const s = syncSettingsRef.current;
          const filtered: Partial<StripSyncState> = {};
          if (s.syncFaders && patch.db !== undefined) filtered.db = patch.db;
          if (s.syncMuteSolo && typeof patch.mute === 'boolean') filtered.mute = patch.mute;
          if (s.syncMuteSolo && typeof patch.solo === 'boolean') filtered.solo = patch.solo;
          if (Object.keys(filtered).length === 0) return;
          remoteSeqRef.current += 1;
          setRemoteStripUpdate({ seq: remoteSeqRef.current, id, patch: filtered });
        },
        onAuxUpdate: (key, patch) => {
          setAuxSends((prev) => ({
            ...prev,
            [key]: {
              level: typeof patch.level === 'number' ? patch.level : (prev[key]?.level ?? 0),
              mute: typeof patch.mute === 'boolean' ? patch.mute : (prev[key]?.mute ?? false),
            },
          }));
        },
        onEq32Update: (band, gain) => {
          if (band < 0 || band >= 32) return;
          setEq32Gains((prev) => {
            const next = [...prev];
            next[band] = Math.max(-15, Math.min(15, gain));
            return next;
          });
        },
        onMasterUpdate: (patch) => {
          if (!syncSettingsRef.current.syncMaster) return;
          if (typeof patch.fader === 'number') setMasterFader(patch.fader);
          if (typeof patch.mute === 'boolean') setMasterMuted(patch.mute);
          if (typeof patch.solo === 'boolean') setMasterSolo(patch.solo);
          const db =
            typeof patch.fader === 'number'
              ? patch.fader <= 0
                ? -60
                : patch.fader <= 25
                  ? Number((-60 + (patch.fader / 25) * 30).toFixed(1))
                  : patch.fader <= 75
                    ? Number((-30 + ((patch.fader - 25) / 50) * 30).toFixed(1))
                    : Number((((patch.fader - 75) / 25) * 10).toFixed(1))
              : undefined;
          remoteSeqRef.current += 1;
          setRemoteStripUpdate({
            seq: remoteSeqRef.current,
            id: 'main',
            patch: {
              ...(db !== undefined ? { db } : {}),
              ...(typeof patch.mute === 'boolean' ? { mute: patch.mute } : {}),
              ...(typeof patch.solo === 'boolean' ? { solo: patch.solo } : {}),
            },
          });
        },
        onChannelSelect: (ch) => {
          if (!syncSettingsRef.current.syncChannelSelect) return;
          setSelectedCh(ch);
          window.HTNproX?.selectChannel(ch);
        },
        onSceneRecall: (pad) => {
          if (!syncSettingsRef.current.syncScenes) return;
          setActivePad(pad);
          showToast(`Mobile gọi Scene #${pad}`);
        },
      }
    );
    syncClientRef.current = client;
    client.connect();
    return () => {
      client.disconnect();
      if (syncClientRef.current === client) syncClientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncRoom]);

  // Throttled live VU meters broadcast (~150ms) when mobile/monitor devices are connected
  useEffect(() => {
    if (syncStatus !== 'connected' || syncClients.length <= 1) return;
    const timer = window.setInterval(() => {
      const chLv = audioEngine.getChannelLevels();
      const mainLv = audioEngine.getRmsPeakDb();
      if (!chLv && !mainLv) return;
      const levels: Record<string, number> = {};
      if (chLv) {
        chLv.levels.forEach((lv, idx) => {
          levels[`ch${idx + 1}`] = Number(lv.toFixed(2));
        });
      }
      if (mainLv) {
        levels['main'] = Number(mainLv.level01.toFixed(2));
      }
      syncClientRef.current?.sendMeters(levels);
    }, 150);
    return () => window.clearInterval(timer);
  }, [syncStatus, syncClients.length]);

  const handleUpdateSyncSettings = useCallback((patch: Partial<SyncSettings>) => {
    setSyncSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSyncSettings(next);
      syncClientRef.current?.updateOptions({
        wsUrl: next.customWsUrl,
        autoReconnect: next.autoReconnect,
      });
      return next;
    });
  }, []);

  const handleReconnectSync = useCallback(() => {
    const client = syncClientRef.current;
    if (!client) return;
    client.updateOptions({
      wsUrl: syncSettingsRef.current.customWsUrl,
      autoReconnect: syncSettingsRef.current.autoReconnect,
      pin: syncPin,
    });
    client.connect();
  }, [syncPin]);

  const handleLocalStripChange = useCallback((id: string, patch: Partial<StripSyncState>) => {
    const s = syncSettingsRef.current;
    if (id === 'main' && s.syncMaster) {
      const pct =
        patch.db !== undefined
          ? patch.db <= -60
            ? 0
            : patch.db <= -30
              ? ((patch.db + 60) / 30) * 25
              : patch.db <= 0
                ? 25 + ((patch.db + 30) / 30) * 50
                : Math.min(100, 75 + (patch.db / 10) * 25)
          : undefined;
      syncClientRef.current?.sendMasterUpdate({
        ...(pct !== undefined ? { fader: Math.round(pct) } : {}),
        ...(typeof patch.mute === 'boolean' ? { mute: patch.mute } : {}),
        ...(typeof patch.solo === 'boolean' ? { solo: patch.solo } : {}),
      });
    }
    const filtered: Partial<StripSyncState> = {};
    if (s.syncFaders && patch.db !== undefined) filtered.db = patch.db;
    if (s.syncMuteSolo && typeof patch.mute === 'boolean') filtered.mute = patch.mute;
    if (s.syncMuteSolo && typeof patch.solo === 'boolean') filtered.solo = patch.solo;
    if (patch.name !== undefined) filtered.name = patch.name;
    if (patch.color !== undefined) filtered.color = patch.color;
    if (Object.keys(filtered).length === 0) return;
    syncClientRef.current?.sendStripUpdate(id, filtered);
  }, []);

  // Hardware nav buttons map naturally to software views
  const handleHwNav = (key: HardwareNavKey) => {
    setHwNav(key);
    setMobileMonOpen(false);
    if (key === 'HOME') setActiveTab('AUTO NOTCH / EQ');
    else if (key === 'FADER') setActiveTab('FADER');
    else if (key === 'DYNAMICS') setActiveTab('DYNAMIC SUPPRESSOR');
    else if (key === 'EFFECTS') setActiveTab('EFFECTS RACK');
    else if (key === 'EQ') setActiveTab('PARAMETRIC EQ');
    else if (key === 'ROUTING') setActiveTab('MATRIX ROUTING');
    else if (key === 'SETUP') setActiveTab('SETUP');
    else if (key === 'DRIVE RACK') setActiveTab('DRIVE RACK');
  };

  // Effects Rack & External Plugin handlers
  const handleAddPlugin = useCallback((plugin: EffectPlugin) => {
    setPlugins((prev) => [...prev, plugin]);
  }, []);

  const handleUpdatePlugin = useCallback((id: string, patch: Partial<EffectPlugin>) => {
    setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);

  const handleUpdatePluginParam = useCallback((pluginId: string, paramKey: string, value: number) => {
    setPlugins((prev) =>
      prev.map((p) =>
        p.id === pluginId
          ? {
              ...p,
              parameters: p.parameters.map((pr) =>
                pr.key === paramKey ? { ...pr, value } : pr
              ),
            }
          : p
      )
    );
  }, []);

  const handleRemovePlugin = useCallback(
    (id: string) => {
      audioEngine.removePluginAssets(id);
      setPlugins((prev) => prev.filter((p) => p.id !== id));
      showToast('Đã gỡ plugin khỏi rack');
    },
    [showToast]
  );

  const handleMovePlugin = useCallback((id: string, direction: -1 | 1) => {
    setPlugins((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy.map((p, i) => ({ ...p, slot: i + 1 }));
    });
  }, []);

  // Channel strip handlers
  const updateChannelInActiveBank = (id: string, updater: (c: ChannelStrip) => ChannelStrip) => {
    setBanks((prev) => ({
      ...prev,
      [activeBank]: prev[activeBank].map((ch) => (ch.id === id ? updater(ch) : ch)),
    }));
  };

  const handleToggleSelect = (id: string) => {
    setBanks((prev) => ({
      ...prev,
      [activeBank]: prev[activeBank].map((ch) => ({ ...ch, selected: ch.id === id })),
    }));
    setMasterSelected(false);
  };

  const handleToggleSolo = (id: string) => {
    updateChannelInActiveBank(id, (ch) => ({ ...ch, solo: !ch.solo }));
  };

  const handleToggleMute = (id: string) => {
    updateChannelInActiveBank(id, (ch) => ({ ...ch, muted: !ch.muted }));
  };

  const handleToggleLink = (id: string) => {
    setBanks((prev) => {
      const list = prev[activeBank];
      const idx = list.findIndex((c) => c.id === id);
      if (idx < 0) return prev;
      const target = list[idx];
      const nextLinked = !target.linked;
      // Pair adjacent odd/even strips inside the bay when possible
      const partnerIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
      const nextList = list.map((c, i) => {
        if (i === idx) return { ...c, linked: nextLinked };
        if (i === partnerIdx && nextLinked) return { ...c, linked: true };
        if (i === partnerIdx && !nextLinked) return { ...c, linked: false };
        return c;
      });
      const partner = list[partnerIdx];
      showToast(
        nextLinked && partner
          ? `Đã LINK CH${target.number} ↔ CH${partner.number}`
          : `Đã bỏ LINK CH${target.number}`
      );
      return { ...prev, [activeBank]: nextList };
    });
  };

  const handleUpdateChannel = (id: string, patch: Partial<ChannelStrip>, usedColor?: string) => {
    updateChannelInActiveBank(id, (ch) => ({ ...ch, ...patch }));
    if (usedColor) {
      setRecentColors((prev) => {
        const up = usedColor.toUpperCase();
        return [up, ...prev.filter((c) => c.toUpperCase() !== up)].slice(0, 6);
      });
    }
    showToast(`Đã lưu kênh ${patch.name ?? ''}`.trim());
  };

  const handleChangeFader = (id: string, value: number) => {
    setBanks((prev) => {
      const list = prev[activeBank];
      const idx = list.findIndex((c) => c.id === id);
      if (idx < 0) return prev;
      const target = list[idx];
      const partnerIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
      const nextList = list.map((c, i) => {
        if (i === idx) return { ...c, fader: value };
        if (target.linked && i === partnerIdx && c.linked) return { ...c, fader: value };
        return c;
      });
      return { ...prev, [activeBank]: nextList };
    });
  };

  const handleToggleRouting = (id: string, busIdx: number) => {
    updateChannelInActiveBank(id, (ch) => ({
      ...ch,
      routing: ch.routing.map((r, i) => (i === busIdx ? !r : r)),
    }));
  };

  const handleToggleChannelMuteByNumber = useCallback((channelNumber: number) => {
    setBanks((prev) => {
      const targetBank: BankKey | null =
        channelNumber >= 1 && channelNumber <= 12
          ? '1-12'
          : channelNumber >= 13 && channelNumber <= 24
            ? '13-24'
            : channelNumber >= 25 && channelNumber <= 36
              ? '25-36'
              : null;
      if (!targetBank) return prev;
      return {
        ...prev,
        [targetBank]: prev[targetBank].map((ch) =>
          ch.number === channelNumber ? { ...ch, muted: !ch.muted } : ch,
        ),
      };
    });
  }, []);

  // Web Audio real Microphone input
  const handleToggleMic = async () => {
    if (audioMode === 'mic') {
      audioEngine.stopAll();
      setAudioMode('off');
      showToast('Live microphone disabled');
      return;
    }
    const ok = await audioEngine.enableMicrophone(notches, config.bypass);
    if (ok) {
      setAudioMode('mic');
      showToast('Live microphone RTA active');
    } else {
      showToast('Microphone permission denied or unavailable');
    }
  };

  const handleExportPreset = () => {
    const payload = JSON.stringify({ name: 'HTNproX Preset', config, notches, dynamicBands }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'htnprox-feedback-eq-preset.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Preset exported to JSON');
  };

  const handleImportPreset = (text: string) => {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed.notches)) setNotches(parsed.notches);
      if (parsed.config) setConfig((prev) => ({ ...prev, ...parsed.config }));
      if (Array.isArray(parsed.dynamicBands)) setDynamicBands(parsed.dynamicBands);
      showToast('Preset imported successfully');
    } catch {
      showToast('Invalid preset JSON file');
    }
  };

  const handleSelectPad = (pad: number) => {
    pushUndoSnapshot();
    setActivePad(pad);
    if (syncSettingsRef.current.syncScenes) {
      syncClientRef.current?.sendSceneRecall(pad);
    }
    const safeLabels: string[] = [];
    if (recallSafe.safeMaster) safeLabels.push('Master');
    if (recallSafe.safeGain) safeLabels.push('Gain');
    if (recallSafe.safeMute) safeLabels.push('Mute');
    showToast(
      safeLabels.length
        ? `Scene #${pad} (Safe: ${safeLabels.join(', ')})`
        : `Scene pad #${pad} recalled`
    );
  };

  const handleBoothLockToggle = () => {
    if (!boothPin) {
      setBoothPinInput('');
      setBoothPinError('');
      setBoothPinModalOpen(true);
      return;
    }
    setBoothPinInput('');
    setBoothPinError('');
    setBoothLocked(true);
  };

  const handleBoothUnlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (boothPinInput === boothPin) {
      setBoothLocked(false);
      setBoothPinInput('');
      setBoothPinError('');
      showToast('Đã mở khóa bàn mixer');
    } else {
      setBoothPinError('Sai mã PIN khóa nhanh');
      setBoothPinInput('');
    }
  };

  const handleSaveBoothPin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(boothPinInput)) {
      setBoothPinError('Nhập đúng 4 chữ số');
      return;
    }
    setBoothPin(boothPinInput);
    try {
      window.localStorage.setItem('htnprox_booth_pin', boothPinInput);
    } catch {
      // ignore
    }
    setBoothPinModalOpen(false);
    setBoothPinInput('');
    setBoothPinError('');
    setBoothLocked(true);
    showToast('Đã cài mã PIN & khóa nhanh bàn mixer');
  };

  const faderPanelNode = (
    <ConsoleHardware
      activeBank={activeBank}
      onSelectBank={setActiveBank}
      channels={currentChannels}
      onToggleSelect={handleToggleSelect}
      onToggleSolo={handleToggleSolo}
      onToggleMute={handleToggleMute}
      onToggleLink={handleToggleLink}
      onUpdateChannel={handleUpdateChannel}
      onChangeFader={handleChangeFader}
      recentColors={recentColors}
      masterFader={masterFader}
      onChangeMasterFader={setMasterFader}
      masterSelected={masterSelected}
      onToggleMasterSelect={() => setMasterSelected((v) => !v)}
      masterSolo={masterSolo}
      onToggleMasterSolo={() => setMasterSolo((v) => !v)}
      masterMuted={masterMuted}
      onToggleMasterMute={() => setMasterMuted((v) => !v)}
      activePad={activePad}
      onSelectPad={handleSelectPad}
      allMuted={allMuted}
      onToggleAllMute={() => setAllMuted((v) => !v)}
      onTriggerScene={() => showToast(`Snapshot Scene #${activePad} triggered`)}
      engineEnabled={config.engineEnabled}
      onSelectChannelNumber={(chNum) => {
        setSelectedCh(chNum);
        window.HTNproX?.selectChannel(chNum);
        if (syncSettingsRef.current.syncChannelSelect) {
          syncClientRef.current?.sendChannelSelect(chNum);
        }
        showToast(`Đã chọn CH${chNum} (liên kết Chống hú & EQ)`);
      }}
      onLocalStripChange={handleLocalStripChange}
      remoteStripUpdate={remoteStripUpdate}
      onExposeSnapshot={(fn) => {
        snapshotGetterRef.current = fn;
      }}
    />
  );

  return (
    <div className="h-[100dvh] w-full bg-[#101214] flex flex-col overflow-hidden p-0 lg:p-1 safe-pl safe-pr">
      {/* FULL CONSOLE CHASSIS — expands cleanly to fill full viewport on Desktop, iPhone & Android */}
      <div className="w-full flex-1 min-h-0 console-chassis lg:rounded-lg border-0 lg:border lg:border-white/10 lg:shadow-[0_28px_80px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col">
        {/* MOBILE TOP COMPACT HEADER (iPhone & Android) */}
        <header className="lg:hidden shrink-0 safe-pt bg-[#14181e] border-b border-white/10 px-2.5 pb-1.5 flex items-center justify-between gap-2 z-20">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg overflow-hidden ring-1 ring-cyan-400/50 bg-[#061838] shrink-0">
              <img
                src="/assets/aistudio/htnpro_logo_text_cutout_45f3f0f1.png"
                alt="HTNpro"
                className="w-full h-full object-cover block"
              />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-[11px] font-display font-bold tracking-wider text-white truncate">
                HTNproX
              </div>
              <div className="text-[9.5px] font-mono-tech font-semibold text-cyan-300 truncate">
                {hwNav}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoCounts.past === 0}
              aria-label="Hoàn tác"
              className="w-9 h-8 rounded-md bg-[#1e252e] active:bg-[#2a333f] disabled:opacity-35 border border-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={undoCounts.future === 0}
              aria-label="Làm lại"
              className="w-9 h-8 rounded-md bg-[#1e252e] active:bg-[#2a333f] disabled:opacity-35 border border-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileMonOpen((v) => !v)}
              aria-label="Monitor / Phones"
              className={`h-8 px-2 rounded-md border text-[10px] font-mono-tech font-bold flex items-center gap-1 cursor-pointer ${
                mobileMonOpen
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-[#1e252e] border-white/10 text-slate-200'
              }`}
            >
              <Headphones className="w-3.5 h-3.5 shrink-0" />
              <span>{monitorLevel}%</span>
            </button>
            <button
              type="button"
              onClick={handleBoothLockToggle}
              aria-label="Khóa nhanh PIN"
              className="w-9 h-8 rounded-md bg-amber-500/15 active:bg-amber-500/30 border border-amber-400/45 text-amber-200 flex items-center justify-center cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Mobile Quick Monitor / Phones Drawer */}
        {mobileMonOpen && (
          <div className="lg:hidden shrink-0 bg-[#181e26] border-b border-amber-400/30 px-3 py-2 flex items-center gap-3 z-20">
            <Headphones className="w-4 h-4 text-amber-300 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex justify-between text-[10px] font-mono-tech font-bold text-slate-200 mb-0.5">
                <span>MONITOR / PHONES</span>
                <span className="text-amber-300">{monitorLevel}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={monitorLevel}
                onChange={(e) => setMonitorLevel(Number(e.target.value))}
                className="sw-slider w-full block"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setMonoActive((m) => !m);
                showToast(!monoActive ? 'Monitor summed to MONO' : 'Monitor Stereo mode');
              }}
              className={`h-8 px-2.5 rounded-md text-[10px] font-bold tracking-wider cursor-pointer shrink-0 ${
                monoActive ? 'hw-key-amber-on' : 'hw-key-white'
              }`}
            >
              MONO
            </button>
          </div>
        )}

        {/* MAIN CONSOLE SECTION: Desktop Left Nav + Full-Height Screen (incl. FADER menu) + Desktop Right Monitor */}
        <div className="console-bezel flex-1 min-h-0 px-0 lg:px-2.5 py-0 lg:py-1.5 grid grid-cols-1 lg:grid-cols-[84px_1fr_72px] gap-0 lg:gap-2 items-stretch overflow-hidden">
          {/* DESKTOP LEFT HARDWARE NAVIGATION COLUMN */}
          <div className="hidden lg:flex lg:flex-col items-center justify-start gap-2 overflow-visible pt-2">
            {/* Console Chassis Brand Badge */}
            <div className="shrink-0 flex flex-col items-center gap-1 mb-1.5">
              <div className="w-14 h-14 rounded-xl overflow-hidden ring-1 ring-cyan-400/45 shadow-[0_0_16px_rgba(14,165,233,0.4)] bg-[#061838]">
                <img
                  src="/assets/aistudio/htnpro_logo_text_cutout_45f3f0f1.png"
                  alt="HTNpro Console"
                  className="w-full h-full object-cover block"
                />
              </div>
              <span className="text-[7.5px] font-display font-bold tracking-widest text-slate-300/90">
                HTNpro
              </span>
            </div>

            {HW_NAV_KEYS.map((key) => {
              const active = hwNav === key;
              return (
                <button
                  key={key}
                  type="button"
                  title={key}
                  onClick={() => handleHwNav(key)}
                  className={`w-[76px] h-[30px] px-1 rounded-[3px] text-[7.5px] font-bold tracking-wider whitespace-nowrap transition-all shrink-0 flex items-center justify-center gap-0.5 cursor-pointer ${
                    active ? 'hw-key-select-on' : 'hw-key-white'
                  }`}
                >
                  <span>{key}</span>
                </button>
              );
            })}

            {/* Pro Booth Quick Controls: Undo / Redo / Quick Lock */}
            <div className="flex flex-col items-center gap-1.5 mt-auto pt-2 border-t border-white/10 w-full">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={undoCounts.past === 0}
                  title="Hoàn tác (Ctrl+Z)"
                  className="w-8 h-7 rounded-[3px] bg-[#1e2228] hover:bg-[#2a313a] disabled:opacity-35 border border-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={undoCounts.future === 0}
                  title="Làm lại (Ctrl+Shift+Z)"
                  className="w-8 h-7 rounded-[3px] bg-[#1e2228] hover:bg-[#2a313a] disabled:opacity-35 border border-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={handleBoothLockToggle}
                title="Khóa nhanh màn hình bàn mixer (giữ âm thanh đang chạy)"
                className="w-[76px] h-[26px] px-1 rounded-[3px] bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/45 text-[7px] font-bold tracking-wider text-amber-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                <span>LOCK PIN</span>
              </button>
            </div>
          </div>

          {/* CENTER: FULL-HEIGHT EMBEDDED SOFTWARE SCREEN (HOME, FADER, DYNAMICS, EFFECTS, EQ, ROUTING, SETUP, DRIVE RACK) */}
          <div className="relative min-w-0 min-h-0 flex flex-col h-full">
            <SoftwareScreen
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              notches={notches}
              selectedNotchId={selectedNotchId}
              onSelectNotch={setSelectedNotchId}
              onUpdateNotch={handleUpdateNotch}
              onSpotAdd={handleSpotAdd}
              onClearNotches={handleClearNotches}
              onLockAll={handleLockAll}
              onAutoTune={handleAutoTune}
              onLearnFeedback={handleLearnFeedback}
              onRunDetection={handleRunDetection}
              onHoldSuppressChange={setIsHoldingSuppress}
              onEndSession={handleEndSession}
              onResetAll={handleResetAll}
              onFlattenAll={handleFlattenAll}
              config={config}
              onUpdateConfig={handleUpdateConfig}
              dynamicBands={dynamicBands}
              onUpdateDynamicBand={(id, patch) =>
                setDynamicBands((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)))
              }
              logs={logs}
              channels={currentChannels}
              allChannels={allChannels}
              onToggleChannelMute={handleToggleChannelMuteByNumber}
              onToggleRouting={handleToggleRouting}
              isHunting={isHunting}
              isHoldingSuppress={isHoldingSuppress}
              isLearning={isLearning}
              masterEnergy={masterEnergy}
              audioMode={audioMode}
              onToggleMic={handleToggleMic}
              onExportPreset={handleExportPreset}
              onImportPreset={handleImportPreset}
              plugins={plugins}
              onAddPlugin={handleAddPlugin}
              onUpdatePlugin={handleUpdatePlugin}
              onUpdatePluginParam={handleUpdatePluginParam}
              onRemovePlugin={handleRemovePlugin}
              onMovePlugin={handleMovePlugin}
              onNotify={showToast}
              selectedCh={selectedCh}
              onChangeSelectedCh={(ch) => {
                setSelectedCh(ch);
                showToast(`Đã chọn CH${ch} (đồng bộ Chống hú & EQ)`);
              }}
              eq12Gains={activeEq12Gains}
              onChangeEq12Band={handleChangeEq12Band}
              onSetEq12All={handleSetEq12All}
              onSyncEq12FromEq32={handleSyncEq12FromEq32}
              faderPanel={faderPanelNode}
              setupLink={{
                status: syncStatus,
                errorMsg: syncError,
                latencyMs: syncLatency,
                room: syncRoom,
                pin: syncPin,
                monPin: syncMonPin,
                clients: syncClients,
                logs: syncLogs,
                settings: syncSettings,
                recallSafe,
                lastSavedAt,
                onUpdateRecallSafe: (patch) => setRecallSafe((prev) => ({ ...prev, ...patch })),
                onExportShow: handleExportShow,
                onImportShowFile: handleImportShowFile,
                onUpdateSettings: handleUpdateSyncSettings,
                onReconnect: handleReconnectSync,
                onDisconnect: () => syncClientRef.current?.disconnect(),
                onRegeneratePin: (scope) => syncClientRef.current?.regeneratePin(scope),
                onPushSnapshot: pushFullSnapshot,
                onClearLogs: () => setSyncLogs([]),
              }}
            />

            {/* Subtle inline screen toast notification */}
            {toast && (
              <div className="pointer-events-none absolute bottom-3 lg:bottom-auto lg:top-11 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-full bg-[#0c1a24]/95 border border-cyan-400/60 text-[10.5px] lg:text-[10px] font-medium text-cyan-100 shadow-lg whitespace-nowrap max-w-[92vw] truncate">
                {toast}
              </div>
            )}
          </div>

          {/* DESKTOP RIGHT HARDWARE MONITOR / PHONES STRIP */}
          <div className="hidden lg:flex flex-col items-center justify-between py-2 px-1 bg-[#181a1d] rounded border border-white/5 shadow-inner">
            {/* Phones jack indicator */}
            <div className="flex flex-col items-center gap-1">
              <div className="w-7 h-7 rounded-full bg-[#0c0d0f] border-2 border-slate-500/60 flex items-center justify-center shadow-inner">
                <Headphones className="w-3.5 h-3.5 text-slate-300" />
              </div>
              <span className="text-[7.5px] font-bold tracking-wider text-slate-300">PHONES</span>
            </div>

            {/* Hardware Monitor Level Knob */}
            <div className="flex flex-col items-center gap-1 my-auto">
              <RotaryKnob
                label=""
                value={monitorLevel}
                min={0}
                max={100}
                step={1}
                defaultValue={68}
                displayValue=""
                size={46}
                accentColor="#f59e0b"
                onChange={setMonitorLevel}
              />
              <span className="text-[7px] font-bold tracking-wider text-slate-300 text-center leading-tight">
                MONITOR LEVEL
              </span>
              <span className="text-[8px] font-mono-tech text-amber-300">{monitorLevel}%</span>
            </div>

            {/* MONO Button */}
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setMonoActive((m) => !m);
                  showToast(!monoActive ? 'Monitor summed to MONO' : 'Monitor Stereo mode');
                }}
                className={`w-10 h-7 rounded-[3px] text-[7.5px] font-bold tracking-wider cursor-pointer ${
                  monoActive ? 'hw-key-amber-on' : 'hw-key-white'
                }`}
              >
                MONO
              </button>
              <span className="text-[7px] font-mono-tech text-slate-500">SUM</span>
            </div>
          </div>
        </div>

        {/* MOBILE BOTTOM NAVIGATION BAR (iPhone & Android thumb-friendly tab bar) */}
        <nav
          aria-label="Menu điều khiển"
          className="lg:hidden shrink-0 safe-pb bg-[#0f1318] border-t border-white/12 touch-scroll-x no-scrollbar z-20"
        >
          <div className="flex items-stretch justify-between min-w-full px-1 py-1 gap-1">
            {HW_NAV_KEYS.map((key) => {
              const active = hwNav === key;
              const { short, Icon } = MOBILE_NAV_META[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleHwNav(key)}
                  className={`flex-1 min-w-[54px] h-[50px] px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer active:scale-[0.95] ${
                    active
                      ? 'bg-emerald-500/20 border border-emerald-400/75 text-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.28)]'
                      : 'bg-transparent border border-transparent text-slate-400 active:bg-white/5'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="text-[9px] font-mono-tech font-bold tracking-wide leading-none whitespace-nowrap">
                    {short}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Offline PWA Status Banner */}
      <OfflineIndicator />

      {/* Setup Booth PIN Modal */}
      {boothPinModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveBoothPin}
            className="w-full max-w-xs rounded-xl border border-amber-400/50 bg-[#0a1622] p-5 flex flex-col gap-3 shadow-2xl text-slate-100"
          >
            <div className="flex items-center gap-2 text-amber-300 font-display font-bold text-sm">
              <Lock className="w-4 h-4" />
              <span>Cài mã PIN khóa nhanh bàn</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Màn hình điều khiển sẽ bị khóa khi bạn rời bàn, nhưng âm thanh &amp; đồng bộ 2 chiều vẫn hoạt động bình thường.
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={boothPinInput}
              onChange={(e) => setBoothPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              autoFocus
              className="w-full text-center font-mono-tech text-2xl tracking-[0.45em] rounded-lg bg-[#050c14] border border-slate-700 py-2 text-white focus:border-amber-400 outline-none"
            />
            {boothPinError && <div className="text-[11px] text-rose-300 text-center">{boothPinError}</div>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setBoothPinModalOpen(false)}
                className="flex-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="flex-1 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                Cài &amp; Khóa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Active Booth Lock Screen Overlay */}
      {boothLocked && (
        <div className="fixed inset-0 z-50 bg-[#050a10]/92 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleBoothUnlockSubmit}
            className="w-full max-w-xs rounded-2xl border border-cyan-400/45 bg-[#0a1622] p-6 flex flex-col items-center gap-3 shadow-2xl text-slate-100"
          >
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-center text-amber-300">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="font-display text-base font-bold text-white">Bàn Mixer đang khóa nhanh</h2>
            <p className="text-[11px] text-slate-400 text-center">
              Âm thanh Live &amp; Mobile Sync vẫn chạy ngầm. Nhập PIN 4 số để tiếp tục điều khiển.
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={boothPinInput}
              onChange={(e) => setBoothPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              autoFocus
              className="w-full text-center font-mono-tech text-2xl tracking-[0.45em] rounded-lg bg-[#050c14] border border-slate-700 py-2 text-white focus:border-cyan-400 outline-none"
            />
            {boothPinError && <div className="text-[11px] text-rose-300">{boothPinError}</div>}
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Mở khóa bàn</span>
            </button>
            <div className="pt-1 flex items-center gap-2">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => {
                  setBoothLocked(false);
                  setBoothPin('');
                  try {
                    window.localStorage.removeItem('htnprox_booth_pin');
                  } catch {
                    // ignore
                  }
                  showToast('Đã đặt lại PIN khóa bàn');
                }}
                className="text-[10px] text-slate-500 hover:text-slate-300 underline cursor-pointer"
              >
                Quên PIN?
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
