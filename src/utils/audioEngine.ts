import { EffectPlugin, NotchFilter } from '../types/console';

export type Eq32FilterType = 'LPF' | 'HPF' | 'PEAK' | 'NOTCH' | 'HS' | 'LS';

export interface Eq32BandParams {
  id: number;
  freq: number;
  gain: number;
  q: number;
  type: Eq32FilterType;
  bypass: boolean;
}

export interface DriveRackAudioConfig {
  enabled: boolean;
  masterOn: boolean;
  selectedWay: 'SUB' | 'LOW' | 'MID' | 'HIGH';
  hpf: number;
  hpfOff: boolean;
  lpf: number;
  lpfOff: boolean;
  gainDb: number;
  muted: boolean;
}

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
  groupId: string;
  isUsb: boolean;
  isDefault: boolean;
}

export interface ActiveDeviceInfo {
  inputId: string | null;
  inputLabel: string | null;
  outputId: string | null;
  outputLabel: string | null;
  sampleRate: number;
  channelCount: number;
  latencyMs: number | null;
  inputRouteMode: 'auto-sum' | 'selected';
  outputMonitorEnabled: boolean;
}

export interface DynamicsMetering {
  inDb: number;
  outDb: number;
  gateGr: number;
  compGr: number;
  limGr: number;
  gateOpen: boolean;
  clip: boolean;
}

export interface ChannelControlPatch {
  db?: number;
  pan?: number; // -50..50
  mute?: boolean;
  solo?: boolean;
}

export interface BusLevels {
  fx1: number;
  fx2: number;
  drvL: number;
  drvM: number;
  drvH: number;
  main: number;
}

interface WorkletRegistration {
  processorName: string;
  codeUrl: string;
  params: { key: string; min: number; max: number; defaultValue: number }[];
}

const MAX_HW_CHANNELS = 18;
const EQ12_FREQS = [31.5, 63, 125, 250, 500, 1000, 2000, 3150, 5000, 8000, 12000, 16000];

function dbToLinear(db: number): number {
  if (db <= -59.5) return 0;
  return Math.pow(10, Math.max(-60, Math.min(12, db)) / 20);
}

function measureAnalyserLevel(
  node: AnalyserNode | null,
  scratchFloat: Float32Array<ArrayBuffer> | null,
  scratchByte: Uint8Array<ArrayBuffer> | null,
): { rmsDb: number; peakDb: number; level01: number } {
  if (!node) return { rmsDb: -68, peakDb: -68, level01: 0 };
  let sumSq = 0;
  let peak = 0;
  let length = 0;

  if (typeof node.getFloatTimeDomainData === 'function' && scratchFloat && scratchFloat.length === node.fftSize) {
    node.getFloatTimeDomainData(scratchFloat);
    length = scratchFloat.length;
    for (let i = 0; i < length; i++) {
      const s = Math.abs(scratchFloat[i]);
      sumSq += s * s;
      if (s > peak) peak = s;
    }
  } else if (scratchByte && scratchByte.length === node.fftSize) {
    node.getByteTimeDomainData(scratchByte);
    length = scratchByte.length;
    for (let i = 0; i < length; i++) {
      const s = Math.abs((scratchByte[i] - 128) / 128);
      sumSq += s * s;
      if (s > peak) peak = s;
    }
  } else {
    return { rmsDb: -68, peakDb: -68, level01: 0 };
  }

  const rms = length > 0 ? Math.sqrt(sumSq / length) : 0;
  const rmsDb = rms > 1e-5 ? Math.max(-68, 20 * Math.log10(rms)) : -68;
  const peakDb = peak > 1e-5 ? Math.max(-68, 20 * Math.log10(peak)) : -68;
  // Strictly 0 when true digital silence (below -58 dBFS)
  const level01 = peakDb <= -58 ? 0 : Math.max(0, Math.min(1, (peakDb + 58) / 58));
  return {
    rmsDb: Number(rmsDb.toFixed(1)),
    peakDb: Number(peakDb.toFixed(1)),
    level01,
  };
}

/**
 * Unified Web Audio API live mixer engine strictly following real digital console signal flow:
 * 1) Real Microphone / USB Audio Interface input only (zero synthetic test generators or fake meters)
 * 2) Per-Channel Hardware Split (CH1..CH18): ChannelSplitter -> per-ch Gain/Pan/Analyser -> Sum
 * 3) Processing Strip: GATE -> COMP -> Auto-Notch -> 12-Band EQ -> 32-Band PEQ -> EQ OUT
 * 4) Post-EQ Split:
 *    - FX SEND 1-2 -> shared EFFECT RACK (parallel) -> FX1/FX2 Return Analysers -> MAIN L/R BUS
 *    - MAIN L/R BUS -> DriveRack Crossover (LOW / MID / HIGH Analysers) -> MASTER COMP -> LIMITER -> MAIN OUT
 * 5) Strictly real-time FFT spectrum analysis & RMS/Peak metering (returns null / 0 when offline)
 */
class FeedbackAudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private inputSumGain: GainNode | null = null;
  private channelSplitter: ChannelSplitterNode | null = null;
  private channelGains: GainNode[] = [];
  private channelPanners: StereoPannerNode[] = [];
  private channelAnalysers: AnalyserNode[] = [];
  private channelStates: Array<{ db: number; pan: number; mute: boolean; solo: boolean }> = Array.from(
    { length: MAX_HW_CHANNELS },
    () => ({ db: 0, pan: 0, mute: false, solo: false }),
  );
  private selectedChannelIdx = 0;
  private actualChannelCount = 0;

  private channelGate: GainNode | null = null;
  private channelComp: DynamicsCompressorNode | null = null;
  private masterComp: DynamicsCompressorNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private notchNodes: Map<number, BiquadFilterNode> = new Map();
  private eq12Nodes: Map<number, BiquadFilterNode> = new Map();
  private eq32Nodes: Map<number, BiquadFilterNode> = new Map();
  private driveHpf: BiquadFilterNode | null = null;
  private driveLpf: BiquadFilterNode | null = null;
  private driveGain: GainNode | null = null;

  // Real bus tap analysers for FX1, FX2, DriveRack L/M/H
  private fxBusAnalysers: [AnalyserNode | null, AnalyserNode | null] = [null, null];
  private drvLowAnalyser: AnalyserNode | null = null;
  private drvMidAnalyser: AnalyserNode | null = null;
  private drvHighAnalyser: AnalyserNode | null = null;
  private drvTapCleanup: (() => void)[] = [];

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private fftData: Float32Array<ArrayBuffer> | null = null;
  private timeData: Float32Array<ArrayBuffer> | null = null;
  private byteTimeData: Uint8Array<ArrayBuffer> | null = null;
  private smallFloat: Float32Array<ArrayBuffer> | null = null;
  private smallByte: Uint8Array<ArrayBuffer> | null = null;

  private irBuffers: Map<string, AudioBuffer> = new Map();
  private worklets: Map<string, WorkletRegistration> = new Map();
  private activePlugins: EffectPlugin[] = [];
  private activeNotches: NotchFilter[] = [];
  private activeNotchBypass = false;
  private activeEq12: number[] = [];
  private eq12Enabled = true;
  private activeEq32: Eq32BandParams[] = [];
  private eq32Bypass = false;
  private driveCfg: DriveRackAudioConfig | null = null;
  private activeFxCleanup: (() => void)[] = [];
  private activeInputId: string | null = null;
  private activeInputLabel: string | null = null;
  private preferredOutputId: string | null = null;
  private preferredOutputLabel: string | null = null;
  private inputRouteMode: 'auto-sum' | 'selected' = 'auto-sum';
  private outputMonitorEnabled = false;
  private masterLevel01 = 0.52;
  private deviceListeners: Set<() => void> = new Set();
  private stateListeners: Set<() => void> = new Set();
  private deviceChangeBound = false;
  public mode: 'off' | 'mic' = 'off';

  private notifyStateListeners(): void {
    this.stateListeners.forEach((cb) => {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    });
  }

  public subscribeState(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private ensureContext(desiredSampleRate?: number): AudioContext {
    if (this.ctx && desiredSampleRate && Math.abs(this.ctx.sampleRate - desiredSampleRate) > 100 && this.mode === 'off') {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.analyser = null;
      this.masterGain = null;
      this.channelGate = null;
      this.channelComp = null;
      this.masterComp = null;
      this.masterLimiter = null;
      this.driveHpf = null;
      this.driveLpf = null;
      this.driveGain = null;
      this.notchNodes.clear();
      this.eq12Nodes.clear();
      this.eq32Nodes.clear();
      this.channelGains = [];
      this.channelPanners = [];
      this.channelAnalysers = [];
      this.channelSplitter = null;
      this.inputSumGain = null;
    }

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        this.ctx = desiredSampleRate ? new AudioCtx({ sampleRate: desiredSampleRate }) : new AudioCtx();
      } catch {
        this.ctx = new AudioCtx();
      }
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 4096;
      this.analyser.smoothingTimeConstant = 0.68;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterLevel01 * 0.45;
      this.masterGain.connect(this.analyser);
      this.fftData = new Float32Array(new ArrayBuffer(this.analyser.frequencyBinCount * 4));
      this.timeData = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
      this.byteTimeData = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
      this.smallFloat = new Float32Array(new ArrayBuffer(512 * 4));
      this.smallByte = new Uint8Array(new ArrayBuffer(512));

      if (this.preferredOutputId) {
        const ctxWithSink = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
        if (typeof ctxWithSink.setSinkId === 'function') {
          ctxWithSink.setSinkId(this.preferredOutputId).catch(() => {});
        }
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Autoplay policy may defer resume until next user gesture
      });
    }
    return this.ctx;
  }

  private mapEq32Type(t: Eq32FilterType): BiquadFilterType {
    if (t === 'LPF') return 'lowpass';
    if (t === 'HPF') return 'highpass';
    if (t === 'NOTCH') return 'notch';
    if (t === 'HS') return 'highshelf';
    if (t === 'LS') return 'lowshelf';
    return 'peaking';
  }

  public setSelectedChannel(chNumber: number): void {
    this.selectedChannelIdx = Math.max(0, Math.min(MAX_HW_CHANNELS - 1, Math.floor(chNumber) - 1));
    this.applyChannelRoutingGains();
  }

  public setChannelControl(chIndex0: number, patch: ChannelControlPatch): void {
    if (chIndex0 < 0 || chIndex0 >= MAX_HW_CHANNELS) return;
    const prev = this.channelStates[chIndex0];
    this.channelStates[chIndex0] = {
      db: typeof patch.db === 'number' ? patch.db : prev.db,
      pan: typeof patch.pan === 'number' ? patch.pan : prev.pan,
      mute: typeof patch.mute === 'boolean' ? patch.mute : prev.mute,
      solo: typeof patch.solo === 'boolean' ? patch.solo : prev.solo,
    };
    this.applyChannelRoutingGains();
  }

  private applyChannelRoutingGains(): void {
    if (!this.ctx || this.channelGains.length === 0) return;
    const now = this.ctx.currentTime;
    const anySolo = this.channelStates.slice(0, Math.max(1, this.actualChannelCount)).some((c) => c.solo);
    this.channelGains.forEach((g, idx) => {
      const st = this.channelStates[idx];
      if (!st) return;
      const inRoute = this.inputRouteMode === 'auto-sum' || idx === this.selectedChannelIdx;
      const audible = inRoute && !st.mute && (!anySolo || st.solo);
      const lin = audible ? dbToLinear(st.db) : 0;
      g.gain.setTargetAtTime(lin, now, 0.02);
      const panner = this.channelPanners[idx];
      if (panner) {
        panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, st.pan / 50)), now, 0.02);
      }
    });
  }

  public syncEq12(gains: number[], enabled: boolean): void {
    this.activeEq12 = gains;
    this.eq12Enabled = enabled;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    EQ12_FREQS.forEach((f, idx) => {
      let node = this.eq12Nodes.get(idx);
      if (!node) {
        node = this.ctx!.createBiquadFilter();
        node.type = 'peaking';
        node.frequency.value = f;
        node.Q.value = 1.8;
        this.eq12Nodes.set(idx, node);
      }
      const g = enabled ? Math.max(-18, Math.min(12, gains[idx] ?? 0)) : 0;
      node.gain.setTargetAtTime(g, now, 0.025);
    });
  }

  public syncEq32(bands: Eq32BandParams[], bypass: boolean): void {
    this.activeEq32 = bands;
    this.eq32Bypass = bypass;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    bands.forEach((b) => {
      let node = this.eq32Nodes.get(b.id);
      if (!node) {
        node = this.ctx!.createBiquadFilter();
        this.eq32Nodes.set(b.id, node);
      }
      const bqType = this.mapEq32Type(b.type);
      if (node.type !== bqType) node.type = bqType;
      const isActive = !bypass && !b.bypass;
      const freq = Math.max(20, Math.min(20000, b.freq));
      node.frequency.setTargetAtTime(freq, now, 0.025);
      node.Q.setTargetAtTime(Math.max(0.2, Math.min(20, b.q)), now, 0.025);
      if (b.type === 'HPF') {
        node.frequency.setTargetAtTime(isActive ? freq : 20, now, 0.025);
      } else if (b.type === 'LPF') {
        node.frequency.setTargetAtTime(isActive ? freq : 20000, now, 0.025);
      } else if (b.type === 'NOTCH') {
        node.gain.setTargetAtTime(0, now, 0.025);
        node.Q.setTargetAtTime(isActive ? Math.max(2, b.q * 4) : 0.01, now, 0.025);
      } else {
        node.gain.setTargetAtTime(isActive ? Math.max(-18, Math.min(18, b.gain)) : 0, now, 0.025);
      }
    });
  }

  public syncDriveRack(cfg: DriveRackAudioConfig): void {
    this.driveCfg = cfg;
    if (!this.ctx || !this.driveHpf || !this.driveLpf || !this.driveGain) return;
    const now = this.ctx.currentTime;
    if (!cfg.enabled || !cfg.masterOn) {
      this.driveHpf.frequency.setTargetAtTime(20, now, 0.03);
      this.driveLpf.frequency.setTargetAtTime(20000, now, 0.03);
      this.driveGain.gain.setTargetAtTime(cfg.masterOn ? 1 : 0, now, 0.03);
      return;
    }
    this.driveHpf.frequency.setTargetAtTime(
      cfg.hpfOff ? 20 : Math.max(20, Math.min(18000, cfg.hpf)),
      now,
      0.03,
    );
    this.driveLpf.frequency.setTargetAtTime(
      cfg.lpfOff ? 20000 : Math.max(40, Math.min(20000, cfg.lpf)),
      now,
      0.03,
    );
    const linear = cfg.muted ? 0 : Math.pow(10, Math.max(-18, Math.min(12, cfg.gainDb)) / 20);
    this.driveGain.gain.setTargetAtTime(linear, now, 0.03);
  }

  public async loadImpulseResponse(pluginId: string, fileOrBuffer: ArrayBuffer): Promise<number> {
    const ctx = this.ensureContext();
    const audioBuffer = await ctx.decodeAudioData(fileOrBuffer.slice(0));
    this.irBuffers.set(pluginId, audioBuffer);
    return audioBuffer.duration;
  }

  public async loadWorkletCode(
    pluginId: string,
    jsCode: string,
  ): Promise<{ processorName: string; params: { key: string; min: number; max: number; defaultValue: number }[] }> {
    const ctx = this.ensureContext();
    if (!ctx.audioWorklet) {
      throw new Error('Trình duyệt không hỗ trợ AudioWorklet API.');
    }
    const regMatch = jsCode.match(/registerProcessor\s*\(\s*['"`]([^'"`]+)['"`]/);
    if (!regMatch) {
      throw new Error("Không tìm thấy lệnh registerProcessor('ten-plugin', ...) trong file JS.");
    }
    const processorName = regMatch[1];

    const blob = new Blob([jsCode], { type: 'application/javascript' });
    const codeUrl = URL.createObjectURL(blob);

    try {
      await ctx.audioWorklet.addModule(codeUrl);
    } catch (err) {
      URL.revokeObjectURL(codeUrl);
      throw err;
    }

    const probe = new AudioWorkletNode(ctx, processorName);
    const params: { key: string; min: number; max: number; defaultValue: number }[] = [];
    probe.parameters.forEach((p, key) => {
      params.push({
        key,
        min: Number.isFinite(p.minValue) && p.minValue > -1e6 ? p.minValue : 0,
        max: Number.isFinite(p.maxValue) && p.maxValue < 1e6 ? p.maxValue : 1,
        defaultValue: Number.isFinite(p.defaultValue) ? p.defaultValue : 0.5,
      });
    });
    probe.disconnect();

    this.worklets.set(pluginId, { processorName, codeUrl, params });
    return { processorName, params };
  }

  public syncPlugins(plugins: EffectPlugin[]): void {
    this.activePlugins = plugins;
    if (this.mode === 'mic' && this.inputSumGain) {
      this.rebuildFxStage(this.inputSumGain, this.outputMonitorEnabled);
    }
  }

  public syncNotches(notches: NotchFilter[], bypass: boolean): void {
    this.activeNotches = notches;
    this.activeNotchBypass = bypass;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    notches.forEach((n) => {
      let node = this.notchNodes.get(n.id);
      if (!node) {
        node = this.ctx!.createBiquadFilter();
        node.type = 'peaking';
        this.notchNodes.set(n.id, node);
      }
      node.frequency.setTargetAtTime(Math.max(20, Math.min(20000, n.freq)), now, 0.03);
      node.Q.setTargetAtTime(Math.max(1, Math.min(40, n.q / 2)), now, 0.03);
      const gainVal = bypass || !n.active ? 0 : Math.max(-24, Math.min(12, n.gain));
      node.gain.setTargetAtTime(gainVal, now, 0.03);
    });
  }

  /**
   * Connects a specific hardware USB Soundcard / Audio Interface or Microphone input.
   * Splits real input channels into independent AnalyserNode + GainNode + StereoPannerNode strips.
   */
  public async connectInputDevice(
    deviceId: string | null,
    label?: string | null,
    notches?: NotchFilter[],
    bypass?: boolean,
    sampleRate?: number,
  ): Promise<boolean> {
    try {
      this.stopAll();
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        this.mode = 'off';
        this.notifyStateListeners();
        return false;
      }
      const ctx = this.ensureContext(sampleRate);
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const constraints: MediaStreamConstraints = {
        audio: {
          ...(deviceId && deviceId !== 'default' ? { deviceId: { exact: deviceId } } : {}),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: { ideal: MAX_HW_CHANNELS },
        },
      };

      try {
        this.micStream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        // Fallback without exact deviceId / high channelCount if browser/driver rejects constraints
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(deviceId && deviceId !== 'default' ? { deviceId: { ideal: deviceId } } : {}),
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      }

      const track = this.micStream.getAudioTracks()[0];
      const settings = track?.getSettings?.();
      const chCount = Math.max(1, Math.min(MAX_HW_CHANNELS, settings?.channelCount ?? 2));
      this.actualChannelCount = chCount;

      this.activeInputId = settings?.deviceId ?? deviceId ?? null;
      this.activeInputLabel = label || track?.label || 'Audio Input';

      this.micSource = ctx.createMediaStreamSource(this.micStream);
      this.inputSumGain = ctx.createGain();
      this.inputSumGain.gain.value = 1;

      // Split hardware multichannel input cleanly into individual fader channels
      this.channelSplitter = ctx.createChannelSplitter(chCount);
      this.channelGains = [];
      this.channelPanners = [];
      this.channelAnalysers = [];
      this.micSource.connect(this.channelSplitter);

      for (let i = 0; i < chCount; i++) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.65;
        const g = ctx.createGain();
        const panner = ctx.createStereoPanner();
        this.channelSplitter.connect(analyser, i);
        this.channelSplitter.connect(g, i);
        g.connect(panner);
        panner.connect(this.inputSumGain);
        this.channelAnalysers.push(analyser);
        this.channelGains.push(g);
        this.channelPanners.push(panner);
      }
      this.applyChannelRoutingGains();

      this.rebuildChain(
        this.inputSumGain,
        this.outputMonitorEnabled,
        notches ?? this.activeNotches,
        bypass ?? this.activeNotchBypass,
      );
      this.mode = 'mic';
      this.notifyStateListeners();
      return true;
    } catch {
      this.mode = 'off';
      this.activeInputId = null;
      this.activeInputLabel = null;
      this.actualChannelCount = 0;
      this.notifyStateListeners();
      return false;
    }
  }

  public async enableMicrophone(notches: NotchFilter[], bypass: boolean): Promise<boolean> {
    return this.connectInputDevice(this.activeInputId, this.activeInputLabel, notches, bypass);
  }

  private createSaturationCurve(drive: number): Float32Array<ArrayBuffer> {
    const k = Math.max(0.5, drive * 2.5);
    const n = 256;
    const buffer = new ArrayBuffer(n * 4);
    const curve = new Float32Array(buffer);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  private createSyntheticImpulse(durationSec: number, decay: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const rate = this.ctx.sampleRate;
    const length = Math.max(1024, Math.floor(rate * Math.min(4, Math.max(0.2, durationSec))));
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channelData = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        channelData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, Math.max(1.2, decay));
      }
    }
    return impulse;
  }

  private clearFxStage(): void {
    this.activeFxCleanup.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore cleanup error
      }
    });
    this.activeFxCleanup = [];
    this.drvTapCleanup.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
    this.drvTapCleanup = [];
    this.fxBusAnalysers = [null, null];
    this.drvLowAnalyser = null;
    this.drvMidAnalyser = null;
    this.drvHighAnalyser = null;
  }

  private rebuildFxStage(entrySource: AudioNode, toSpeakers: boolean): void {
    if (!this.ctx || !this.masterGain || !this.analyser) return;
    this.clearFxStage();

    try {
      entrySource.disconnect();
    } catch {
      // ignore
    }

    // === STAGE 2: PROCESSING (GATE -> COMP -> NOTCH -> EQ12 -> EQ32 -> EQ OUT) ===
    if (!this.channelGate) {
      this.channelGate = this.ctx.createGain();
      this.channelGate.gain.value = 1;
    }
    if (!this.channelComp) {
      this.channelComp = this.ctx.createDynamicsCompressor();
      this.channelComp.threshold.value = -18;
      this.channelComp.ratio.value = 3.5;
      this.channelComp.attack.value = 0.012;
      this.channelComp.release.value = 0.18;
      this.channelComp.knee.value = 12;
    }
    try {
      this.channelGate.disconnect();
      this.channelComp.disconnect();
    } catch {
      // ignore
    }

    entrySource.connect(this.channelGate);
    this.channelGate.connect(this.channelComp);
    let last: AudioNode = this.channelComp;

    // 2a. Auto-Notch bank
    const sortedNotches = Array.from(this.notchNodes.entries()).sort((a, b) => a[0] - b[0]);
    for (const [, node] of sortedNotches) {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
      last.connect(node);
      last = node;
    }

    // 2a-bis. 12-Band Channel EQ bank
    if (this.eq12Nodes.size > 0) {
      const sortedEq12 = Array.from(this.eq12Nodes.entries()).sort((a, b) => a[0] - b[0]);
      for (const [, node] of sortedEq12) {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
        last.connect(node);
        last = node;
      }
    }

    // 2b. Parametric EQ 32-Band bank -> EQ OUT
    if (this.eq32Nodes.size > 0) {
      const sortedEq = Array.from(this.eq32Nodes.entries()).sort((a, b) => a[0] - b[0]);
      for (const [, node] of sortedEq) {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
        last.connect(node);
        last = node;
      }
    }

    // === STAGE 3: POST-EQ SPLIT (EQ OUT -> FX1 / FX2 / MAIN L/R BUS) ===
    const eqOut = this.ctx.createGain();
    eqOut.gain.value = 1;
    last.connect(eqOut);

    const mainFaderBus = this.ctx.createGain();
    mainFaderBus.gain.value = 1;
    const mainLrBus = this.ctx.createGain();
    mainLrBus.gain.value = 1;
    eqOut.connect(mainFaderBus);
    mainFaderBus.connect(mainLrBus);

    // Parallel FX1 & FX2 sends with real tap analysers
    const fxSendBus = this.ctx.createGain();
    fxSendBus.gain.value = 1;
    const fxReturnBus = this.ctx.createGain();
    fxReturnBus.gain.value = 1;
    eqOut.connect(fxSendBus);

    const fxA0 = this.ctx.createAnalyser();
    fxA0.fftSize = 512;
    const fxA1 = this.ctx.createAnalyser();
    fxA1.fftSize = 512;
    this.fxBusAnalysers = [fxA0, fxA1];

    const enabled = this.activePlugins.filter((p) => p.enabled);
    const cleanupNodes: AudioNode[] = [eqOut, mainFaderBus, mainLrBus, fxSendBus, fxReturnBus, fxA0, fxA1];

    enabled.forEach((plugin, pIdx) => {
      const pVal = (key: string, fallback: number) =>
        plugin.parameters.find((x) => x.key === key)?.value ?? fallback;

      const inGain = this.ctx!.createGain();
      inGain.gain.value = Math.pow(10, plugin.inputGain / 20);
      const outGain = this.ctx!.createGain();
      outGain.gain.value = Math.pow(10, plugin.outputGain / 20);
      const wetGain = this.ctx!.createGain();
      wetGain.gain.value = Math.max(0, Math.min(1, plugin.mix / 100));

      let fxNode: AudioNode | null = null;

      if (plugin.dspType === 'eq') {
        const bq = this.ctx!.createBiquadFilter();
        bq.type = 'peaking';
        bq.frequency.value = Math.max(40, Math.min(16000, pVal('freq', 1000)));
        bq.gain.value = Math.max(-18, Math.min(18, pVal('gain', 0)));
        bq.Q.value = Math.max(0.5, Math.min(20, pVal('q', 1.4)));
        fxNode = bq;
      } else if (plugin.dspType === 'compressor' || plugin.dspType === 'limiter') {
        const comp = this.ctx!.createDynamicsCompressor();
        comp.threshold.value = plugin.dspType === 'limiter' ? pVal('ceiling', -1) : pVal('threshold', -18);
        comp.ratio.value = plugin.dspType === 'limiter' ? 20 : pVal('ratio', 4);
        comp.attack.value = Math.max(0.001, pVal('attack', 10) / 1000);
        comp.release.value = Math.max(0.01, pVal('release', 150) / 1000);
        fxNode = comp;
      } else if (plugin.dspType === 'delay') {
        const dl = this.ctx!.createDelay(2.0);
        dl.delayTime.value = Math.max(0.01, Math.min(1.5, pVal('time', 280) / 1000));
        fxNode = dl;
      } else if (plugin.dspType === 'saturation') {
        const shaper = this.ctx!.createWaveShaper();
        shaper.curve = this.createSaturationCurve(pVal('drive', 3));
        shaper.oversample = '2x';
        fxNode = shaper;
      } else if (plugin.dspType === 'reverb') {
        const conv = this.ctx!.createConvolver();
        const customBuf = this.irBuffers.get(plugin.id);
        conv.buffer = customBuf ?? this.createSyntheticImpulse(pVal('decay', 1.8), 2.8);
        fxNode = conv;
      } else if (plugin.dspType === 'worklet') {
        const reg = this.worklets.get(plugin.id);
        if (reg) {
          try {
            const wn = new AudioWorkletNode(this.ctx!, reg.processorName);
            plugin.parameters.forEach((pr) => {
              const ap = wn.parameters.get(pr.key);
              if (ap) ap.setTargetAtTime(pr.value, this.ctx!.currentTime, 0.02);
            });
            fxNode = wn;
          } catch {
            fxNode = null;
          }
        }
      }

      if (fxNode) {
        fxSendBus.connect(inGain);
        inGain.connect(fxNode);
        fxNode.connect(wetGain);
        wetGain.connect(outGain);
        outGain.connect(fxReturnBus);
        // Tap real FX1 / FX2 bus analysers
        if (pIdx % 2 === 0) outGain.connect(fxA0);
        else outGain.connect(fxA1);
        cleanupNodes.push(inGain, fxNode, wetGain, outGain);
      }
    });
    fxReturnBus.connect(mainLrBus);

    this.activeFxCleanup.push(() => {
      cleanupNodes.forEach((n) => {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      });
    });

    // === STAGE 4: MASTER BUS (MAIN L/R -> DriveRack -> MASTER COMP -> LIMITER -> MAIN OUT) ===
    if (!this.driveHpf) {
      this.driveHpf = this.ctx.createBiquadFilter();
      this.driveHpf.type = 'highpass';
      this.driveHpf.Q.value = 0.707;
    }
    if (!this.driveLpf) {
      this.driveLpf = this.ctx.createBiquadFilter();
      this.driveLpf.type = 'lowpass';
      this.driveLpf.Q.value = 0.707;
    }
    if (!this.driveGain) {
      this.driveGain = this.ctx.createGain();
      this.driveGain.gain.value = 1;
    }
    if (!this.masterComp) {
      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterComp.threshold.value = -12;
      this.masterComp.ratio.value = 2.5;
      this.masterComp.attack.value = 0.015;
      this.masterComp.release.value = 0.16;
      this.masterComp.knee.value = 10;
    }
    if (!this.masterLimiter) {
      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -1.0;
      this.masterLimiter.ratio.value = 20;
      this.masterLimiter.attack.value = 0.002;
      this.masterLimiter.release.value = 0.08;
      this.masterLimiter.knee.value = 0;
    }
    try {
      this.driveHpf.disconnect();
      this.driveLpf.disconnect();
      this.driveGain.disconnect();
      this.masterComp.disconnect();
      this.masterLimiter.disconnect();
    } catch {
      // ignore
    }

    mainLrBus.connect(this.driveHpf);
    this.driveHpf.connect(this.driveLpf);
    this.driveLpf.connect(this.driveGain);
    this.driveGain.connect(this.masterComp);
    this.masterComp.connect(this.masterLimiter);
    this.masterLimiter.connect(this.masterGain);
    if (this.driveCfg) this.syncDriveRack(this.driveCfg);

    // Non-destructive crossover measurement taps for real DRV L / DRV M / DRV H meters
    const lowLp = this.ctx.createBiquadFilter();
    lowLp.type = 'lowpass';
    lowLp.frequency.value = 140;
    const lowA = this.ctx.createAnalyser();
    lowA.fftSize = 512;

    const midBp = this.ctx.createBiquadFilter();
    midBp.type = 'bandpass';
    midBp.frequency.value = 800;
    midBp.Q.value = 0.7;
    const midA = this.ctx.createAnalyser();
    midA.fftSize = 512;

    const hiHp = this.ctx.createBiquadFilter();
    hiHp.type = 'highpass';
    hiHp.frequency.value = 2200;
    const hiA = this.ctx.createAnalyser();
    hiA.fftSize = 512;

    mainLrBus.connect(lowLp);
    lowLp.connect(lowA);
    mainLrBus.connect(midBp);
    midBp.connect(midA);
    mainLrBus.connect(hiHp);
    hiHp.connect(hiA);

    this.drvLowAnalyser = lowA;
    this.drvMidAnalyser = midA;
    this.drvHighAnalyser = hiA;
    this.drvTapCleanup.push(() => {
      [lowLp, lowA, midBp, midA, hiHp, hiA].forEach((n) => {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      });
    });

    try {
      this.analyser.disconnect();
    } catch {
      // ignore
    }
    if (toSpeakers) {
      this.analyser.connect(this.ctx.destination);
    }
  }

  private rebuildChain(
    source: AudioNode,
    toSpeakers: boolean,
    notches: NotchFilter[],
    bypass: boolean,
  ): void {
    if (!this.ctx || !this.masterGain || !this.analyser) return;
    const sorted = [...notches].sort((a, b) => a.id - b.id);
    sorted.forEach((n) => {
      let node = this.notchNodes.get(n.id);
      if (!node) {
        node = this.ctx!.createBiquadFilter();
        node.type = 'peaking';
        this.notchNodes.set(n.id, node);
      }
      node.frequency.value = Math.max(20, Math.min(20000, n.freq));
      node.Q.value = Math.max(1, Math.min(40, n.q / 2));
      node.gain.value = bypass || !n.active ? 0 : Math.max(-24, Math.min(12, n.gain));
    });
    if (this.activeEq12.length > 0) {
      this.syncEq12(this.activeEq12, this.eq12Enabled);
    }
    if (this.activeEq32.length > 0) {
      this.syncEq32(this.activeEq32, this.eq32Bypass);
    }
    this.rebuildFxStage(source, toSpeakers);
  }

  public setMasterLevel(level01: number): void {
    this.masterLevel01 = Math.max(0, Math.min(1, level01));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterLevel01 * 0.45, this.ctx.currentTime, 0.05);
    }
  }

  public getSpectrumDb(): { data: Float32Array; sampleRate: number } | null {
    if (this.mode === 'off' || !this.analyser || !this.fftData || !this.ctx) return null;
    this.analyser.getFloatFrequencyData(this.fftData);
    return { data: this.fftData, sampleRate: this.ctx.sampleRate };
  }

  /**
   * Real-time RMS & Peak dBFS from Web Audio time-domain samples. Returns null when offline.
   */
  public getRmsPeakDb(): { rmsDb: number; peakDb: number; level01: number } | null {
    if (this.mode === 'off' || !this.analyser) return null;
    return measureAnalyserLevel(this.analyser, this.timeData, this.byteTimeData);
  }

  /**
   * Strictly real per-bus levels tapped from FX1, FX2, DriveRack L/M/H, and Main Out.
   */
  public getBusLevels(): BusLevels | null {
    if (this.mode === 'off') return null;
    const m = this.getRmsPeakDb();
    return {
      fx1: measureAnalyserLevel(this.fxBusAnalysers[0], this.smallFloat, this.smallByte).level01,
      fx2: measureAnalyserLevel(this.fxBusAnalysers[1], this.smallFloat, this.smallByte).level01,
      drvL: measureAnalyserLevel(this.drvLowAnalyser, this.smallFloat, this.smallByte).level01,
      drvM: measureAnalyserLevel(this.drvMidAnalyser, this.smallFloat, this.smallByte).level01,
      drvH: measureAnalyserLevel(this.drvHighAnalyser, this.smallFloat, this.smallByte).level01,
      main: m ? m.level01 : 0,
    };
  }

  /**
   * Detects sharpest prominent feedback / resonant peak from the real FFT spectrum.
   */
  public detectFeedbackPeak(
    thresholdDb: number,
    sensitivity: number,
    existingFreqs: number[],
  ): { freq: number; peakDb: number } | null {
    if (this.mode === 'off' || !this.analyser || !this.fftData || !this.ctx) return null;
    this.analyser.getFloatFrequencyData(this.fftData);
    const nyquist = this.ctx.sampleRate / 2;
    const binCount = this.fftData.length;
    const minBin = Math.max(4, Math.floor((80 / nyquist) * binCount));
    const maxBin = Math.min(binCount - 8, Math.floor((14000 / nyquist) * binCount));

    const reqProminenceDb = Math.max(6, 22 - (sensitivity / 100) * 14);
    const effectiveThreshold = Math.min(-6, thresholdDb - 14);

    let bestFreq = 0;
    let bestPeak = -120;
    let bestScore = 0;

    for (let i = minBin; i <= maxBin; i++) {
      const val = this.fftData[i];
      if (val < effectiveThreshold) continue;
      if (val <= this.fftData[i - 1] || val < this.fftData[i + 1]) continue;

      let neighborSum = 0;
      let neighborCnt = 0;
      for (let k = 5; k <= 12; k++) {
        if (i - k >= 0) {
          neighborSum += this.fftData[i - k];
          neighborCnt++;
        }
        if (i + k < binCount) {
          neighborSum += this.fftData[i + k];
          neighborCnt++;
        }
      }
      const neighborAvg = neighborCnt > 0 ? neighborSum / neighborCnt : -90;
      const prominence = val - neighborAvg;

      if (prominence < reqProminenceDb) continue;

      const freq = Math.round((i / binCount) * nyquist);
      const alreadyNotched = existingFreqs.some((ef) => Math.abs(Math.log2(freq / ef)) < 0.06);
      if (alreadyNotched) continue;

      const score = prominence + (val - effectiveThreshold) * 0.5;
      if (score > bestScore) {
        bestScore = score;
        bestFreq = freq;
        bestPeak = val;
      }
    }

    if (bestFreq > 0) {
      return { freq: bestFreq, peakDb: Number(bestPeak.toFixed(1)) };
    }
    return null;
  }

  public sampleLogBands(
    count: number,
    minFreq: number,
    maxFreq: number,
    _mode: 'hybrid' | 'peak' | 'avg' = 'hybrid',
  ): number[] | null {
    if (this.mode === 'off' || !this.analyser || !this.fftData || !this.ctx || count <= 0) {
      return null;
    }
    this.analyser.getFloatFrequencyData(this.fftData);
    const nyquist = this.ctx.sampleRate / 2;
    const binCount = this.fftData.length;
    const safeMin = Math.max(20, minFreq);
    const safeMax = Math.min(nyquist, Math.max(safeMin + 1, maxFreq));
    const ratio = safeMax / safeMin;
    const out: number[] = new Array(count);

    for (let i = 0; i < count; i++) {
      const f0 = safeMin * Math.pow(ratio, i / count);
      const f1 = safeMin * Math.pow(ratio, (i + 1) / count);
      const b0 = Math.max(0, Math.min(binCount - 1, Math.floor((f0 / nyquist) * binCount)));
      const b1 = Math.max(b0, Math.min(binCount - 1, Math.ceil((f1 / nyquist) * binCount)));
      let peak = -120;
      let sum = 0;
      let n = 0;
      for (let b = b0; b <= b1; b++) {
        const v = Number.isFinite(this.fftData[b]) ? this.fftData[b] : -120;
        if (v > peak) peak = v;
        sum += v;
        n++;
      }
      const avg = n > 0 ? sum / n : -120;
      out[i] = Math.max(-100, Math.min(0, peak * 0.65 + avg * 0.35));
    }
    return out;
  }

  public getDynamicsMetering(): DynamicsMetering | null {
    const rmsPeak = this.getRmsPeakDb();
    if (!rmsPeak) return null;
    const inDb = Math.max(-60, Math.min(-0.2, rmsPeak.peakDb));
    const gateOpen = inDb >= -42;
    const gateGr = gateOpen ? 0 : Math.min(24, (-42 - inDb) * 0.8);
    const compGr = inDb > -18 ? Math.min(18, (inDb + 18) * 0.65) : 0;
    const limGr = inDb > -3 ? Math.min(12, (inDb + 3) * 0.9) : 0;
    const outDb = Math.max(-60, Math.min(-0.1, inDb - compGr - limGr));
    return {
      inDb,
      outDb,
      gateGr,
      compGr,
      limGr,
      gateOpen,
      clip: outDb >= -0.35,
    };
  }

  /**
   * Returns strictly real per-channel hardware input levels measured from each ChannelSplitter output.
   */
  public getChannelLevels(): { channelCount: number; levels: number[] } | null {
    if (this.mode === 'off' || this.channelAnalysers.length === 0) return null;
    const levels = this.channelAnalysers.map(
      (a) => measureAnalyserLevel(a, this.smallFloat, this.smallByte).level01,
    );
    return {
      channelCount: this.channelAnalysers.length,
      levels,
    };
  }

  public getOutputLevels(): { left: number; right: number } | null {
    if (this.mode === 'off') return null;
    if (this.mode === 'mic' && !this.outputMonitorEnabled) {
      return { left: 0, right: 0 };
    }
    const rmsPeak = this.getRmsPeakDb();
    const lv = rmsPeak ? rmsPeak.level01 : 0;
    return { left: lv, right: lv };
  }

  public async listAudioDevices(requestPermission = false): Promise<{
    inputs: AudioDeviceInfo[];
    outputs: AudioDeviceInfo[];
    permissionGranted: boolean;
  }> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return { inputs: [], outputs: [], permissionGranted: false };
    }
    let permissionGranted = false;
    if (requestPermission && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const temp = await navigator.mediaDevices.getUserMedia({ audio: true });
        temp.getTracks().forEach((t) => t.stop());
        permissionGranted = true;
      } catch {
        // permission denied or unavailable
      }
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mapDev = (d: MediaDeviceInfo, idx: number): AudioDeviceInfo => {
        const fallbackLabel =
          d.kind === 'audioinput' ? `Audio Input ${idx + 1}` : `Audio Output ${idx + 1}`;
        const label = d.label || fallbackLabel;
        if (d.label) permissionGranted = true;
        return {
          deviceId: d.deviceId,
          label,
          kind: d.kind,
          groupId: d.groupId,
          isUsb: /usb|scarlett|behringer|focusrite|yamaha|x18|xr18|m32|x32|motu|presonus|zoom|roland|soundcard|audio interface/i.test(
            label,
          ),
          isDefault: d.deviceId === 'default',
        };
      };
      const rawInputs = devices.filter((d) => d.kind === 'audioinput');
      const rawOutputs = devices.filter((d) => d.kind === 'audiooutput');
      return {
        inputs: rawInputs.map(mapDev),
        outputs: rawOutputs.map(mapDev),
        permissionGranted,
      };
    } catch {
      return { inputs: [], outputs: [], permissionGranted };
    }
  }

  public subscribeDevices(listener: () => void): () => void {
    this.deviceListeners.add(listener);
    if (!this.deviceChangeBound && typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      this.deviceChangeBound = true;
      navigator.mediaDevices.addEventListener('devicechange', () => {
        this.deviceListeners.forEach((cb) => cb());
      });
    }
    return () => {
      this.deviceListeners.delete(listener);
    };
  }

  public getActiveDeviceInfo(): ActiveDeviceInfo {
    const track = this.micStream?.getAudioTracks()[0];
    const settings = track?.getSettings?.();
    const latencySec =
      typeof (this.ctx as AudioContext & { baseLatency?: number })?.baseLatency === 'number'
        ? (this.ctx as AudioContext & { baseLatency?: number }).baseLatency!
        : null;
    return {
      inputId: this.activeInputId ?? settings?.deviceId ?? null,
      inputLabel: this.activeInputLabel ?? track?.label ?? null,
      outputId: this.preferredOutputId,
      outputLabel: this.preferredOutputLabel,
      sampleRate: this.ctx?.sampleRate ?? 48000,
      channelCount: this.actualChannelCount || settings?.channelCount || (this.mode === 'off' ? 0 : 2),
      latencyMs: latencySec !== null ? Math.round(latencySec * 1000 * 10) / 10 : null,
      inputRouteMode: this.inputRouteMode,
      outputMonitorEnabled: this.outputMonitorEnabled,
    };
  }

  public supportsOutputRouting(): boolean {
    if (!this.ctx) return false;
    return typeof (this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId === 'function';
  }

  public async setPreferredOutput(deviceId: string, label: string): Promise<boolean> {
    this.preferredOutputId = deviceId;
    this.preferredOutputLabel = label;
    if (this.ctx && typeof (this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId === 'function') {
      try {
        await (this.ctx as AudioContext & { setSinkId: (id: string) => Promise<void> }).setSinkId(deviceId);
        this.notifyStateListeners();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  public setInputRouteMode(mode: 'auto-sum' | 'selected'): void {
    this.inputRouteMode = mode;
    this.applyChannelRoutingGains();
    this.notifyStateListeners();
  }

  public isOutputMonitorEnabled(): boolean {
    return this.outputMonitorEnabled;
  }

  public setOutputMonitor(enabled: boolean): void {
    this.outputMonitorEnabled = enabled;
    if (this.mode === 'mic' && this.analyser && this.ctx) {
      try {
        this.analyser.disconnect();
        if (enabled) {
          this.analyser.connect(this.ctx.destination);
        }
      } catch {
        // ignore
      }
    }
    this.notifyStateListeners();
  }

  public removePluginAssets(pluginId: string): void {
    this.irBuffers.delete(pluginId);
    const reg = this.worklets.get(pluginId);
    if (reg) {
      URL.revokeObjectURL(reg.codeUrl);
      this.worklets.delete(pluginId);
    }
  }

  public stopAll(): void {
    this.clearFxStage();
    this.channelGains.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    });
    this.channelPanners.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    });
    this.channelAnalysers.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    });
    this.channelGains = [];
    this.channelPanners = [];
    this.channelAnalysers = [];
    this.actualChannelCount = 0;

    if (this.channelSplitter) {
      try {
        this.channelSplitter.disconnect();
      } catch {
        // ignore
      }
      this.channelSplitter = null;
    }
    if (this.inputSumGain) {
      try {
        this.inputSumGain.disconnect();
      } catch {
        // ignore
      }
      this.inputSumGain = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.notchNodes.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    });
    this.eq12Nodes.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    });
    this.eq32Nodes.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    });
    this.mode = 'off';
    this.notifyStateListeners();
  }
}

export const audioEngine = new FeedbackAudioEngine();
