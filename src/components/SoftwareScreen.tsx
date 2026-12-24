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
