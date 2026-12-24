import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Mic,
  RefreshCw,
  ShieldAlert,
  Usb,
  Volume2,
  X,
} from 'lucide-react';
import { AudioDeviceInfo, audioEngine } from '../utils/audioEngine';

interface UsbSoundcardPickerProps {
  variant: 'inline' | 'modal';
  audioMode: 'off' | 'mic';
  outputMonitor?: boolean;
  onToggleOutputMonitor?: () => void;
  onConnectInput: (device: AudioDeviceInfo) => Promise<boolean> | void;
  onDisconnectInput: () => void;
  onSelectOutput?: (device: AudioDeviceInfo) => Promise<boolean> | void;
  onClose?: () => void;
  onNotify?: (msg: string) => void;
}

export function UsbSoundcardPicker({
  variant,
  audioMode,
  outputMonitor = false,
  onToggleOutputMonitor,
  onConnectInput,
  onDisconnectInput,
  onSelectOutput,
  onClose,
  onNotify,
}: UsbSoundcardPickerProps) {
  const [inputs, setInputs] = useState<AudioDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<AudioDeviceInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [liveInLevels, setLiveInLevels] = useState<number[]>([]);
  const [liveOutLevels, setLiveOutLevels] = useState<[number, number]>([0, 0]);
  const [selectedInId, setSelectedInId] = useState<string | null>(
    () => audioEngine.getActiveDeviceInfo().inputId
  );
  const [selectedOutId, setSelectedOutId] = useState<string | null>(
    () => audioEngine.getActiveDeviceInfo().outputId
  );
  const [activeInfo, setActiveInfo] = useState(() => audioEngine.getActiveDeviceInfo());

  const refreshDevices = useCallback(
    async (requestPermission = false, notify = false) => {
      setScanning(true);
      try {
        const res = await audioEngine.listAudioDevices(requestPermission);
        setInputs(res.inputs);
        setOutputs(res.outputs);
        setPermissionGranted(res.permissionGranted);
        const info = audioEngine.getActiveDeviceInfo();
        setSelectedInId(info.inputId);
        setSelectedOutId(info.outputId);
        setActiveInfo(info);
        if (notify) {
          const usbCount = res.inputs.filter((d) => d.isUsb).length + res.outputs.filter((d) => d.isUsb).length;
          onNotify?.(
            res.inputs.length > 0
              ? `Đã tìm thấy ${res.inputs.length} ngõ vào · ${res.outputs.length} ngõ ra (${usbCount} thiết bị USB)`
              : 'Chưa phát hiện thiết bị âm thanh / USB Soundcard'
          );
        }
      } finally {
        setScanning(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    refreshDevices(false, false);
    const unsub = audioEngine.subscribeDevices(() => {
      refreshDevices(false, true);
    });
    return unsub;
  }, [refreshDevices]);

  // Keep active device info fresh when audioMode changes
  useEffect(() => {
    const info = audioEngine.getActiveDeviceInfo();
    setActiveInfo(info);
    if (info.inputId) setSelectedInId(info.inputId);
    if (info.outputId) setSelectedOutId(info.outputId);
  }, [audioMode, outputMonitor]);

  // Live hardware In/Out level bars (strictly real Web Audio levels, 0 when offline)
  useEffect(() => {
    const iv = window.setInterval(() => {
      const ch = audioEngine.getChannelLevels();
      const out = audioEngine.getOutputLevels();
      if (ch) {
        setLiveInLevels(ch.levels.slice(0, Math.max(1, ch.channelCount)));
      } else {
        setLiveInLevels([]);
      }
      if (out) {
        setLiveOutLevels([out.left, out.right]);
      } else {
        setLiveOutLevels([0, 0]);
      }
    }, 100);
    return () => window.clearInterval(iv);
  }, []);

  const handleConnectCard = async (device: AudioDeviceInfo) => {
    setConnectingId(device.deviceId);
    try {
      const ok = await onConnectInput(device);
      if (ok !== false) {
        setSelectedInId(device.deviceId);
        await refreshDevices(false, false);
      }
    } finally {
      setConnectingId(null);
    }
  };

  const handleOutputCard = async (device: AudioDeviceInfo) => {
    if (onSelectOutput) {
      await onSelectOutput(device);
    } else {
      const ok = await audioEngine.setPreferredOutput(device.deviceId, device.label);
      onNotify?.(
        ok
          ? `Đã chọn ngõ ra: ${device.label}`
          : 'Trình duyệt không hỗ trợ chuyển ngõ ra trực tiếp (sử dụng mặc định hệ thống)'
      );
    }
    setSelectedOutId(device.deviceId);
    setActiveInfo(audioEngine.getActiveDeviceInfo());
  };

  const supportsOut = audioEngine.supportsOutputRouting();
  const usbInCount = inputs.filter((d) => d.isUsb).length;
  const monitorOn = outputMonitor || activeInfo.outputMonitorEnabled;

  const content = (
    <div className="space-y-2.5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-md bg-[#00e5ff]/15 border border-[#00e5ff]/50 flex items-center justify-center shrink-0">
            <Usb size={15} className="text-[#00e5ff]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold text-white truncate">
                USB Soundcard / Audio Interface
              </h3>
              {usbInCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#00e5ff]/20 border border-[#00e5ff]/60 text-[8.5px] font-mono font-bold text-[#7df3ff] shrink-0">
                  {usbInCount} USB
                </span>
              )}
              {audioMode === 'mic' && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#2effa8]/20 border border-[#2effa8]/60 text-[8.5px] font-mono font-bold text-[#2effa8] shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#2effa8] animate-pulse" />
                  ĐANG THU LIVE
                </span>
              )}
            </div>
            <p className="text-[9.5px] text-[#8ec9db] truncate">
              {inputs.length} ngõ vào · {outputs.length} ngõ ra · Tự động nhận khi cắm/rút USB
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const nextMode = activeInfo.inputRouteMode === 'auto-sum' ? 'selected' : 'auto-sum';
              audioEngine.setInputRouteMode(nextMode);
              setActiveInfo(audioEngine.getActiveDeviceInfo());
              onNotify?.(
                nextMode === 'auto-sum'
                  ? 'DSP nhận TẤT CẢ các kênh IN (Auto-Sum)'
                  : 'DSP chỉ nhận kênh đang chọn (SEL CH)'
              );
            }}
            title="Chuyển giữa cộng gộp toàn bộ kênh IN vào DSP hoặc chỉ lấy kênh đang chọn"
            className={`px-2 py-1 rounded-md border text-[9.5px] font-mono font-bold cursor-pointer ${
              activeInfo.inputRouteMode === 'auto-sum'
                ? 'border-[#2effa8]/60 bg-[#2effa8]/15 text-[#2effa8]'
                : 'border-amber-400/60 bg-amber-500/15 text-amber-200'
            }`}
          >
            {activeInfo.inputRouteMode === 'auto-sum' ? 'ALL IN → DSP' : 'SEL CH → DSP'}
          </button>
          <button
            type="button"
            onClick={() => refreshDevices(true, true)}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#00e5ff]/60 bg-[#0d2838] hover:bg-[#13384d] text-[10px] font-bold text-[#d2f3ff] cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={11} className={scanning ? 'animate-spin' : ''} />
            {permissionGranted ? 'Quét lại USB' : 'Quét & Hiện tên thật'}
          </button>
          {audioMode === 'mic' && (
            <button
              type="button"
              onClick={() => {
                onDisconnectInput();
                setActiveInfo(audioEngine.getActiveDeviceInfo());
              }}
              className="px-2.5 py-1 rounded-md border border-rose-500/60 bg-rose-500/15 hover:bg-rose-500/25 text-[10px] font-bold text-rose-200 cursor-pointer"
            >
              Ngắt kết nối
            </button>
          )}
          {variant === 'modal' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="p-1 rounded border border-[#2a5c78] bg-[#1f334a] text-slate-300 hover:text-white cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Permission Hint */}
      {!permissionGranted && inputs.length > 0 && (
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-amber-400/40 bg-amber-500/10 text-[9.5px] text-amber-100">
          <ShieldAlert size={13} className="text-amber-300 shrink-0" />
          <span>
            Trình duyệt đang ẩn tên thiết bị cho tới khi bạn bấm{' '}
            <button
              type="button"
              onClick={() => refreshDevices(true, true)}
              className="underline font-bold text-amber-200 hover:text-white cursor-pointer"
            >
              Quét &amp; Hiện tên thật
            </button>{' '}
            hoặc chọn một card để kết nối.
          </span>
        </div>
      )}

      {/* INPUT CARDS (NGÕ VÀO / USB SOUNDCARD) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[9.5px] font-mono font-bold text-[#7df3ff] uppercase tracking-wider">
          <span className="inline-flex items-center gap-1">
            <Mic size={11} /> Card Ngõ Vào (Audio Input / MIC / Line)
          </span>
          <span className="text-[#8ec9db] font-normal">
            {inputs.length} thiết bị
          </span>
        </div>

        {inputs.length === 0 ? (
          <div className="rounded-md border border-dashed border-[#2a5c78] bg-[#1a2b3f]/70 px-3 py-5 text-center text-[10.5px] text-slate-300">
            Chưa phát hiện USB Soundcard hoặc Micro nào. Hãy cắm dây USB rồi bấm <strong>Quét &amp; Hiện tên thật</strong>.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {inputs.map((dev) => {
              const isConnected =
                audioMode === 'mic' &&
                (activeInfo.inputId === dev.deviceId ||
                  (dev.isDefault && !activeInfo.inputId));
              const isSelected = selectedInId === dev.deviceId;
              const isBusy = connectingId === dev.deviceId;
              return (
                <div
                  key={`in-${dev.deviceId}`}
                  className={`rounded-lg border p-2.5 flex flex-col justify-between gap-2 transition-all ${
                    isConnected
                      ? 'border-[#2effa8] bg-[#102d2b] shadow-[0_0_16px_rgba(46,255,168,0.18)]'
                      : dev.isUsb
                        ? 'border-[#00e5ff]/60 bg-[#142c3e] hover:border-[#00e5ff]'
                        : isSelected
                          ? 'border-sky-400/70 bg-[#1a3147]'
                          : 'border-[#2a5c78] bg-[#1b2d42] hover:border-sky-400/50'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 border ${
                        isConnected
                          ? 'bg-[#2effa8]/20 border-[#2effa8] text-[#2effa8]'
                          : dev.isUsb
                            ? 'bg-[#00e5ff]/15 border-[#00e5ff]/60 text-[#00e5ff]'
                            : 'bg-slate-700/40 border-slate-500/40 text-slate-200'
                      }`}
                    >
                      {dev.isUsb ? <Usb size={16} /> : <Mic size={15} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold text-white leading-snug line-clamp-2" title={dev.label}>
                        {dev.label}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        {dev.isUsb && (
                          <span className="px-1.5 py-[1px] rounded bg-[#00e5ff]/20 border border-[#00e5ff]/50 text-[8px] font-mono font-bold text-[#7df3ff]">
                            USB
                          </span>
                        )}
                        {dev.isDefault && (
                          <span className="px-1.5 py-[1px] rounded bg-slate-700/60 border border-slate-500/50 text-[8px] font-mono text-slate-200">
                            MẶC ĐỊNH
                          </span>
                        )}
                        {isConnected && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded bg-[#2effa8]/20 border border-[#2effa8]/60 text-[8px] font-mono font-bold text-[#2effa8]">
                            <CheckCircle2 size={9} /> LIVE
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isConnected && (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-3 gap-1 text-center font-mono text-[8.5px]">
                        <div className="rounded bg-[#0d2224] border border-[#2effa8]/35 py-1">
                          <div className="font-bold text-[#2effa8]">
                            {(activeInfo.sampleRate / 1000).toFixed(1)}k
                          </div>
                          <div className="text-[7.5px] text-slate-300">Hz</div>
                        </div>
                        <div className="rounded bg-[#0d2224] border border-[#2effa8]/35 py-1">
                          <div className="font-bold text-[#7df3ff]">
                            {activeInfo.channelCount || 1} Ch
                          </div>
                          <div className="text-[7.5px] text-slate-300">Ngõ vào</div>
                        </div>
                        <div className="rounded bg-[#0d2224] border border-[#2effa8]/35 py-1">
                          <div className="font-bold text-[#ffc44d]">
                            {activeInfo.latencyMs !== null ? `${activeInfo.latencyMs}ms` : '—'}
                          </div>
                          <div className="text-[7.5px] text-slate-300">Độ trễ</div>
                        </div>
                      </div>
                      {liveInLevels.length > 0 && (
                        <div className="space-y-1 rounded bg-[#0c1d20] border border-[#2effa8]/25 p-1.5">
                          {liveInLevels.slice(0, 6).map((lv, chIdx) => (
                            <div key={chIdx} className="flex items-center gap-1.5 text-[7.5px] font-mono">
                              <span className="w-7 text-[#7df3ff] font-bold">CH{chIdx + 1}</span>
                              <div className="flex-1 h-1.5 rounded bg-slate-900 overflow-hidden">
                                <div
                                  className="h-full transition-[width] duration-75"
                                  style={{
                                    width: `${Math.round(lv * 100)}%`,
                                    background: lv > 0.85 ? '#ff5c6c' : lv > 0.6 ? '#ffc44d' : '#2effa8',
                                  }}
                                />
                              </div>
                              <span className="w-7 text-right text-slate-300">
                                {lv > 0.01 ? `${Math.round(lv * 100)}%` : '0%'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      isConnected ? onDisconnectInput() : handleConnectCard(dev)
                    }
                    className={`w-full py-1.5 rounded-md text-[10px] font-bold tracking-wide border transition-colors cursor-pointer disabled:opacity-60 ${
                      isConnected
                        ? 'bg-[#2effa8]/20 border-[#2effa8] text-[#2effa8] hover:bg-rose-500/20 hover:border-rose-400 hover:text-rose-200'
                        : dev.isUsb
                          ? 'bg-[#00e5ff]/20 border-[#00e5ff] text-white hover:bg-[#00e5ff]/35'
                          : 'bg-[#213850] border-sky-400/50 text-slate-100 hover:bg-sky-500/25'
                    }`}
                  >
                    {isBusy
                      ? 'ĐANG KẾT NỐI...'
                      : isConnected
                        ? 'ĐANG KẾT NỐI (Bấm để ngắt)'
                        : 'KẾT NỐI SOUNDCARD'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* OUTPUT CARDS (NGÕ RA / LOA / MONITOR) */}
      {outputs.length > 0 && (
        <div className="space-y-1.5 pt-1 border-t border-[#2a5c78]/60">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] font-mono font-bold text-[#ffc44d] uppercase tracking-wider">
            <span className="inline-flex items-center gap-1">
              <Volume2 size={11} /> Card Ngõ Ra (Audio Output / Loa / Monitor)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (onToggleOutputMonitor) {
                    onToggleOutputMonitor();
                  } else {
                    const next = !audioEngine.isOutputMonitorEnabled();
                    audioEngine.setOutputMonitor(next);
                    setActiveInfo(audioEngine.getActiveDeviceInfo());
                    onNotify?.(
                      next
                        ? 'Đã BẬT Monitor OUT (Mic IN → DSP → Card OUT)'
                        : 'Đã TẮT Monitor OUT'
                    );
                  }
                }}
                className={`px-2 py-0.5 rounded text-[8.5px] font-bold border cursor-pointer ${
                  monitorOn
                    ? 'bg-[#2effa8]/20 border-[#2effa8] text-[#2effa8]'
                    : 'bg-[#1b2d42] border-[#2a5c78] text-slate-200 hover:border-[#ffc44d]'
                }`}
              >
                {monitorOn ? 'OUT MONITOR: BẬT' : 'OUT MONITOR: TẮT'}
              </button>
              <span className="text-[#8ec9db] font-normal">
                {supportsOut ? `${outputs.length} thiết bị` : 'Mặc định hệ thống'}
              </span>
            </div>
          </div>

          {audioMode !== 'off' && (
            <div className="grid grid-cols-2 gap-2 rounded bg-[#0c1d20] border border-[#ffc44d]/30 px-2 py-1.5 text-[8px] font-mono">
              {(['OUT L', 'OUT R'] as const).map((label, idx) => (
                <div key={label} className="flex items-center gap-1.5">
                  <span className="w-10 font-bold text-[#ffc44d]">{label}</span>
                  <div className="flex-1 h-1.5 rounded bg-slate-900 overflow-hidden">
                    <div
                      className="h-full transition-[width] duration-75"
                      style={{
                        width: `${Math.round(liveOutLevels[idx] * 100)}%`,
                        background:
                          liveOutLevels[idx] > 0.85
                            ? '#ff5c6c'
                            : liveOutLevels[idx] > 0.6
                              ? '#ffc44d'
                              : '#2effa8',
                      }}
                    />
                  </div>
                  <span className="w-8 text-right text-slate-300">
                    {monitorOn
                      ? `${Math.round(liveOutLevels[idx] * 100)}%`
                      : 'TẮT'}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {outputs.map((dev) => {
              const isSelectedOut =
                selectedOutId === dev.deviceId || (!selectedOutId && dev.isDefault);
              return (
                <div
                  key={`out-${dev.deviceId}`}
                  className={`rounded-lg border p-2 flex items-center justify-between gap-2 transition-colors ${
                    isSelectedOut
                      ? 'border-[#ffc44d] bg-[#2a271c]'
                      : dev.isUsb
                        ? 'border-[#00e5ff]/50 bg-[#142c3e]'
                        : 'border-[#2a5c78] bg-[#1b2d42]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 border ${
                        isSelectedOut
                          ? 'bg-[#ffc44d]/20 border-[#ffc44d] text-[#ffc44d]'
                          : 'bg-slate-700/40 border-slate-500/40 text-slate-200'
                      }`}
                    >
                      {dev.isUsb ? <Usb size={14} /> : <Volume2 size={14} />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10.5px] font-semibold text-white truncate" title={dev.label}>
                        {dev.label}
                      </div>
                      <div className="flex items-center gap-1 text-[8px] font-mono text-slate-300">
                        {dev.isUsb && <span className="text-[#7df3ff] font-bold">USB</span>}
                        {dev.isDefault && <span>Mặc định</span>}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOutputCard(dev)}
                    className={`px-2 py-1 rounded text-[9px] font-bold border shrink-0 cursor-pointer ${
                      isSelectedOut
                        ? 'bg-[#ffc44d]/25 border-[#ffc44d] text-[#ffc44d]'
                        : 'bg-[#213850] border-[#2a5c78] text-slate-100 hover:border-[#ffc44d]'
                    }`}
                  >
                    {isSelectedOut ? 'ĐANG CHỌN' : 'CHỌN RA'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  if (variant === 'modal') {
    return (
      <div
        className="fixed inset-0 z-[80] bg-[#0a1420]/78 backdrop-blur-[2px] flex items-center justify-center p-3"
        onClick={onClose}
      >
        <div
          className="w-full max-w-3xl max-h-[86vh] overflow-y-auto rounded-xl border border-[#00e5ff]/60 bg-[#152334] p-3.5 shadow-[0_24px_70px_rgba(0,0,0,0.75)]"
          onClick={(e) => e.stopPropagation()}
        >
          {content}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[#00e5ff]/45 bg-[#122234] p-3">
      {content}
    </div>
  );
}
