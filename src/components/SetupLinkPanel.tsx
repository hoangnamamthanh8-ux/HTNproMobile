import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  Headphones,
  Laptop,
  Link2,
  Mic,
  Radio,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  Unlink,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  RecallSafeState,
  SyncClientInfo,
  SyncLogEntry,
  SyncSettings,
  defaultWsUrl,
} from '../utils/syncClient';
import { PWAInstallButton } from './PWAInstallButton';

interface SetupLinkPanelProps {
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
}

export function SetupLinkPanel({
  status,
  errorMsg,
  latencyMs,
  room,
  pin,
  monPin,
  clients,
  logs,
  settings,
  recallSafe,
  lastSavedAt,
  onUpdateRecallSafe,
  onExportShow,
  onImportShowFile,
  onUpdateSettings,
  onReconnect,
  onDisconnect,
  onRegeneratePin,
  onPushSnapshot,
  onClearLogs,
}: SetupLinkPanelProps) {
  const [qrMode, setQrMode] = useState<'foh' | 'monitor'>('foh');
  const [qrAuxIdx, setQrAuxIdx] = useState<number>(1);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [lanIps, setLanIps] = useState<string[]>([]);
  const [hostChoice, setHostChoice] = useState<string>('origin');
  const [copied, setCopied] = useState(false);

  // Audio device selector state
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>(() => {
    try {
      return window.localStorage.getItem('htnprox_audio_in_id') || '';
    } catch {
      return '';
    }
  });

  // Real UDP OSC mixer bridge state
  const [oscIp, setOscIp] = useState('192.168.1.100');
  const [oscPort, setOscPort] = useState('10024');
  const [oscModel, setOscModel] = useState('X18 / XR18');
  const [oscStatus, setOscStatus] = useState<{
    connected: boolean;
    ip?: string;
    port?: number;
    model?: string;
    txCount?: number;
    rxCount?: number;
  }>({ connected: false });
  const [oscMsg, setOscMsg] = useState('');
  const [scanning, setScanning] = useState(false);
  const [foundMixers, setFoundMixers] = useState<{ ip: string; port: number; info: string }[]>([]);

  useEffect(() => {
    let active = true;
    fetch(`/api/sync/info?room=${encodeURIComponent(room)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (Array.isArray(data.localIps)) {
          setLanIps(data.localIps.filter((ip: unknown): ip is string => typeof ip === 'string'));
        }
        if (data.osc) setOscStatus(data.osc);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [room]);

  const loadAudioDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(devs.filter((d) => d.kind === 'audioinput'));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAudioDevices();
  }, []);

  const baseUrl = useMemo(() => {
    if (hostChoice !== 'origin' && lanIps.includes(hostChoice)) {
      return `http://${hostChoice}:${window.location.port || '3000'}`;
    }
    return window.location.origin;
  }, [hostChoice, lanIps]);

  const activePin = qrMode === 'monitor' ? monPin : pin;

  const pairUrl = useMemo(() => {
    const params = new URLSearchParams({
      mode: 'mobile',
      room,
      ...(qrMode === 'monitor' ? { role: 'monitor', aux: String(qrAuxIdx) } : {}),
      ...(activePin ? { pin: activePin } : {}),
    });
    return `${baseUrl}/?${params.toString()}`;
  }, [baseUrl, room, qrMode, qrAuxIdx, activePin]);

  useEffect(() => {
    let cancelled = false;
    if (!room || !activePin) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(pairUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#04121b', light: '#f8fafc' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [pairUrl, room, activePin]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pairUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleOscScan = async () => {
    setScanning(true);
    setOscMsg('Đang quét mạng LAN tìm mixer OSC (X18/XR18/X32/MR18)...');
    try {
      const res = await fetch('/api/osc/scan', { method: 'POST' });
      const data = await res.json();
      const list = Array.isArray(data.mixers) ? data.mixers : [];
      setFoundMixers(list);
      setOscMsg(list.length ? `Tìm thấy ${list.length} mixer trên mạng LAN.` : 'Chưa thấy mixer phản hồi trên LAN (có thể nhập IP nội bộ thủ công).');
    } catch {
      setOscMsg('Không quét được LAN trong môi trường hiện tại.');
    } finally {
      setScanning(false);
    }
  };

  const handleOscConnect = async (targetIp = oscIp, targetPort = Number(oscPort)) => {
    setOscMsg('');
    try {
      const res = await fetch('/api/osc/connect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ room, ip: targetIp, port: targetPort, model: oscModel }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setOscMsg(data.message || 'Kết nối OSC thất bại.');
        return;
      }
      setOscStatus({ connected: true, ip: data.ip, port: data.port, model: data.model, txCount: 1, rxCount: 0 });
      setOscMsg(`Đã mở cầu nối UDP OSC tới ${data.ip}:${data.port}`);
    } catch {
      setOscMsg('Lỗi gọi API kết nối OSC.');
    }
  };

  const handleOscDisconnect = async () => {
    try {
      await fetch('/api/osc/disconnect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ room }),
      });
    } catch {
      // ignore
    }
    setOscStatus({ connected: false });
    setOscMsg('Đã ngắt cầu nối UDP OSC.');
  };

  const mobileCount = clients.filter((c) => c.role === 'mobile' || c.role === 'monitor').length;
  const connected = status === 'connected';

  const toggleItems: { key: keyof SyncSettings; label: string; desc: string }[] = [
    { key: 'syncFaders', label: 'Đồng bộ Fader 2 chiều', desc: 'Kéo fader PC / điện thoại cập nhật tức thì cho nhau' },
    { key: 'syncMuteSolo', label: 'Đồng bộ Mute / Solo', desc: 'Bấm MUTE / SOLO phản hồi tức thì cả 2 chiều' },
    { key: 'syncMaster', label: 'Đồng bộ Master LR', desc: 'Đồng bộ âm lượng và Mute Master tổng' },
    { key: 'syncChannelSelect', label: 'Đồng bộ chọn kênh', desc: 'Chọn kênh tự liên kết giữa PC và điện thoại' },
    { key: 'syncScenes', label: 'Đồng bộ Scene Pad', desc: 'Gọi Scene #1–#8 đồng thời trên mọi thiết bị' },
    { key: 'autoReconnect', label: 'Tự kết nối lại', desc: 'Tự khôi phục WebSocket khi rớt mạng WiFi' },
  ];

  return (
    <div className="w-full h-full overflow-y-auto bg-[#07111a] text-slate-100 p-3 flex flex-col gap-3">
      {/* Header status bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/35 bg-[#0b1824] px-3 py-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center border ${
              connected
                ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                : 'bg-amber-500/15 border-amber-400/60 text-amber-300'
            }`}
          >
            {connected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display text-sm font-bold tracking-wide text-white">
                LIÊN KẾT 2 CHIỀU · OSC · SHOW PRO
              </span>
              <span
                className={`text-[10px] font-mono-tech font-bold px-2 py-0.5 rounded border ${
                  connected
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : status === 'connecting'
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                      : 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                }`}
              >
                {connected ? 'LIVE SYNC' : status === 'connecting' ? 'ĐANG NỐI...' : 'OFFLINE'}
              </span>
              {connected && latencyMs !== null && (
                <span className="text-[10px] font-mono-tech text-cyan-300">{latencyMs} ms</span>
              )}
              {lastSavedAt && (
                <span className="text-[10px] font-mono-tech text-emerald-300/90">
                  Auto-save: {lastSavedAt}
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-slate-400 font-mono-tech truncate">
              {clients.length} thiết bị ({mobileCount} mobile) · WS: {settings.customWsUrl.trim() || defaultWsUrl()}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onPushSnapshot}
            disabled={!connected}
            className="px-2.5 py-1 rounded border border-cyan-500/50 bg-cyan-500/15 hover:bg-cyan-500/25 disabled:opacity-40 text-[10.5px] font-semibold text-cyan-100 cursor-pointer flex items-center gap-1"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Đồng bộ tất cả</span>
          </button>
          {connected ? (
            <button
              type="button"
              onClick={onDisconnect}
              className="px-2.5 py-1 rounded border border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25 text-[10.5px] font-semibold text-rose-200 cursor-pointer flex items-center gap-1"
            >
              <Unlink className="w-3.5 h-3.5" />
              <span>Ngắt</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onReconnect}
              className="px-2.5 py-1 rounded border border-emerald-500/50 bg-emerald-500/20 hover:bg-emerald-500/30 text-[10.5px] font-semibold text-emerald-100 cursor-pointer flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Kết nối</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && status === 'error' && (
        <div className="rounded-md border border-rose-500/50 bg-rose-950/50 px-3 py-1.5 text-[11px] text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Main 2-column dashboard */}
      <div className="grid grid-cols-1 xl:grid-cols-[370px_1fr] gap-3 flex-1 min-h-0">
        {/* LEFT: Role-based Mobile QR Pairing & Presence */}
        <div className="flex flex-col gap-3 min-w-0">
          <div className="rounded-lg border border-slate-700/80 bg-[#0b1622] p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-cyan-400" />
                <h3 className="text-xs font-bold tracking-wider uppercase text-cyan-200">
                  QR App Điện thoại
                </h3>
              </div>
              <div className="flex bg-[#060e16] p-0.5 rounded border border-slate-700">
                <button
                  type="button"
                  onClick={() => setQrMode('foh')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                    qrMode === 'foh' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  FOH
                </button>
                <button
                  type="button"
                  onClick={() => setQrMode('monitor')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                    qrMode === 'monitor' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  Monitor
                </button>
              </div>
            </div>

            {qrMode === 'monitor' && (
              <div className="flex items-center justify-between gap-2 bg-amber-950/25 border border-amber-500/35 rounded px-2 py-1">
                <span className="text-[10px] text-amber-200 font-semibold">Chỉ định Aux cho ca sĩ:</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setQrAuxIdx(n)}
                      className={`w-6 h-5 rounded text-[10px] font-bold cursor-pointer ${
                        qrAuxIdx === n ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {lanIps.length > 0 && (
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => setHostChoice('origin')}
                  className={`px-2 py-0.5 rounded text-[9.5px] font-mono-tech border cursor-pointer ${
                    hostChoice === 'origin'
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  URL hiện tại
                </button>
                {lanIps.map((ip) => (
                  <button
                    key={ip}
                    type="button"
                    onClick={() => setHostChoice(ip)}
                    className={`px-2 py-0.5 rounded text-[9.5px] font-mono-tech border cursor-pointer ${
                      hostChoice === ip
                        ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-700 bg-slate-900 text-slate-400'
                    }`}
                  >
                    LAN {ip}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-3 bg-[#060e16] rounded-lg p-2.5 border border-slate-800">
              <div className="w-[122px] h-[122px] shrink-0 rounded-md bg-white p-1.5 flex items-center justify-center">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="QR kết nối điện thoại" className="w-full h-full object-contain" />
                ) : (
                  <span className="text-[10px] text-slate-500 text-center">Đang tạo QR...</span>
                )}
              </div>
              <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">
                    Mã phòng ({qrMode === 'monitor' ? `Aux ${qrAuxIdx}` : 'FOH Toàn quyền'})
                  </div>
                  <div className="font-mono-tech text-sm font-bold text-cyan-300 truncate">{room}</div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">
                    PIN {qrMode === 'monitor' ? 'Monitor' : 'FOH'}
                  </div>
                  <div
                    className={`font-mono-tech text-2xl font-black tracking-[0.2em] leading-tight ${
                      qrMode === 'monitor' ? 'text-amber-300' : 'text-emerald-300'
                    }`}
                  >
                    {activePin || '----'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="flex-1 px-2 py-1 rounded bg-cyan-600/80 hover:bg-cyan-500 text-[10px] font-bold text-white cursor-pointer flex items-center justify-center gap-1"
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? 'Đã copy' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRegeneratePin(qrMode)}
                    disabled={!connected}
                    className="px-2 py-1 rounded border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 text-[10px] font-bold text-amber-200 cursor-pointer"
                  >
                    Đổi PIN
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Connected Devices */}
          <div className="rounded-lg border border-slate-700/80 bg-[#0b1622] p-3 flex flex-col gap-2">
            <h3 className="text-xs font-bold tracking-wider uppercase text-cyan-200">
              Thiết bị đang liên kết ({clients.length})
            </h3>
            <div className="flex flex-col gap-1.5 max-h-[120px] overflow-y-auto">
              {clients.length === 0 ? (
                <div className="text-[11px] text-slate-500 py-1 text-center">Chưa có thiết bị.</div>
              ) : (
                clients.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between px-2.5 py-1 rounded bg-[#060e16] border border-slate-800"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {c.role === 'monitor' ? (
                        <Headphones className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : c.role === 'mobile' ? (
                        <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Laptop className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      )}
                      <span className="text-[11px] font-semibold text-slate-100 truncate">{c.name}</span>
                    </div>
                    <span
                      className={`text-[9px] font-mono-tech font-bold px-1.5 py-0.5 rounded ${
                        c.role === 'monitor'
                          ? 'bg-amber-500/20 text-amber-300'
                          : c.role === 'mobile'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-cyan-500/20 text-cyan-300'
                      }`}
                    >
                      {c.role === 'monitor' ? `AUX ${c.auxIdx || 1}` : c.role === 'mobile' ? 'FOH' : 'PC'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Show Manager & Recall Safe */}
          <div className="rounded-lg border border-slate-700/80 bg-[#0b1622] p-3 flex flex-col gap-2">
            <h3 className="text-xs font-bold tracking-wider uppercase text-cyan-200">
              Lưu Show (.htnshow) &amp; Recall Safe
            </h3>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={onExportShow}
                className="flex-1 py-1.5 rounded bg-cyan-600/80 hover:bg-cyan-500 text-[10.5px] font-bold text-white cursor-pointer flex items-center justify-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Xuất Show</span>
              </button>
              <label className="flex-1 py-1.5 rounded border border-slate-600 bg-slate-800 hover:bg-slate-700 text-[10.5px] font-bold text-slate-100 cursor-pointer flex items-center justify-center gap-1">
                <Upload className="w-3.5 h-3.5" />
                <span>Nạp Show</span>
                <input
                  type="file"
                  accept=".json,.htnshow,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string') onImportShowFile(reader.result);
                    };
                    reader.readAsText(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['safeMaster', 'Safe Master'],
                  ['safeGain', 'Safe Gain'],
                  ['safeMute', 'Safe Mute'],
                ] as [keyof RecallSafeState, string][]
              ).map(([k, lbl]) => {
                const on = recallSafe[k];
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onUpdateRecallSafe({ [k]: !on })}
                    className={`py-1 rounded border text-[9.5px] font-bold cursor-pointer ${
                      on
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                        : 'bg-[#060e16] border-slate-700 text-slate-400'
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT: OSC Mixer Bridge + Audio Input + Sync Options + Log */}
        <div className="flex flex-col gap-3 min-w-0">
          {/* UDP OSC Mixer Bridge & LAN Scan */}
          <div className="rounded-lg border border-slate-700/80 bg-[#0b1622] p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-amber-400" />
                <h3 className="text-xs font-bold tracking-wider uppercase text-amber-200">
                  Cầu nối Mixer thực (UDP OSC / LAN)
                </h3>
              </div>
              <span
                className={`text-[9.5px] font-mono-tech font-bold px-2 py-0.5 rounded ${
                  oscStatus.connected
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {oscStatus.connected
                  ? `OSC ${oscStatus.ip}:${oscStatus.port} (TX ${oscStatus.txCount ?? 0} / RX ${oscStatus.rxCount ?? 0})`
                  : 'Chưa nối mixer vật lý'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={oscModel}
                onChange={(e) => {
                  setOscModel(e.target.value);
                  setOscPort(e.target.value.includes('X32') ? '10023' : '10024');
                }}
                className="rounded bg-[#060e16] border border-slate-700 px-2 py-1 text-[11px] text-white"
              >
                <option>X18 / XR18</option>
                <option>MR18 / M AIR</option>
                <option>X32 / M32</option>
              </select>
              <input
                type="text"
                value={oscIp}
                onChange={(e) => setOscIp(e.target.value)}
                placeholder="192.168.1.100"
                className="flex-1 min-w-[130px] rounded bg-[#060e16] border border-slate-700 px-2 py-1 font-mono-tech text-[11px] text-white"
              />
              <input
                type="text"
                value={oscPort}
                onChange={(e) => setOscPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
                className="w-[64px] rounded bg-[#060e16] border border-slate-700 px-2 py-1 font-mono-tech text-[11px] text-white"
              />
              <button
                type="button"
                onClick={handleOscScan}
                disabled={scanning}
                className="px-2.5 py-1 rounded border border-slate-600 bg-slate-800 hover:bg-slate-700 text-[10.5px] font-bold text-slate-100 cursor-pointer flex items-center gap-1"
              >
                <Search className="w-3 h-3" />
                <span>{scanning ? 'Đang quét...' : 'Quét LAN'}</span>
              </button>
              {oscStatus.connected ? (
                <button
                  type="button"
                  onClick={handleOscDisconnect}
                  className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-[10.5px] font-bold text-white cursor-pointer"
                >
                  Ngắt OSC
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOscConnect()}
                  className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-[10.5px] font-bold text-slate-950 cursor-pointer"
                >
                  Kết nối OSC
                </button>
              )}
            </div>

            {foundMixers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {foundMixers.map((m) => (
                  <button
                    key={`${m.ip}:${m.port}`}
                    type="button"
                    onClick={() => {
                      setOscIp(m.ip);
                      setOscPort(String(m.port));
                      handleOscConnect(m.ip, m.port);
                    }}
                    className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-[10px] font-mono-tech text-emerald-200 cursor-pointer"
                  >
                    {m.ip}:{m.port} ({m.info})
                  </button>
                ))}
              </div>
            )}

            {oscMsg && <div className="text-[10.5px] text-amber-200/90">{oscMsg}</div>}

            {/* Audio Interface Selector */}
            <div className="pt-1.5 border-t border-slate-800 flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 text-[10.5px] text-cyan-200 font-semibold shrink-0">
                <Mic className="w-3.5 h-3.5" />
                <span>Thiết bị USB / Audio In:</span>
              </div>
              <select
                value={selectedAudioId}
                onChange={(e) => {
                  setSelectedAudioId(e.target.value);
                  try {
                    window.localStorage.setItem('htnprox_audio_in_id', e.target.value);
                  } catch {
                    // ignore
                  }
                }}
                className="flex-1 min-w-[160px] rounded bg-[#060e16] border border-slate-700 px-2 py-1 text-[11px] text-white"
              >
                <option value="">Mặc định hệ thống (Default)</option>
                {audioInputs.map((d, idx) => (
                  <option key={d.deviceId || idx} value={d.deviceId}>
                    {d.label || `Audio Input ${idx + 1}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={loadAudioDevices}
                className="px-2 py-1 rounded border border-slate-700 bg-slate-800 text-[10px] text-slate-200 cursor-pointer"
              >
                Làm mới
              </button>
            </div>
          </div>

          {/* 2-Way Sync Toggles */}
          <div className="rounded-lg border border-slate-700/80 bg-[#0b1622] p-3 flex flex-col gap-2">
            <h3 className="text-xs font-bold tracking-wider uppercase text-cyan-200">
              Cấu hình kênh đồng bộ 2 chiều
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1.5">
              {toggleItems.map((item) => {
                const on = Boolean(settings[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onUpdateSettings({ [item.key]: !on })}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-left cursor-pointer ${
                      on
                        ? 'border-cyan-500/50 bg-cyan-950/30 text-white'
                        : 'border-slate-700/70 bg-[#060e16] text-slate-400'
                    }`}
                  >
                    <span className="text-[10.5px] font-bold truncate">{item.label}</span>
                    <span
                      className={`shrink-0 w-7 h-3.5 rounded-full p-0.5 flex items-center ${
                        on ? 'bg-cyan-500 justify-end' : 'bg-slate-700 justify-start'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-white" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Packet Log */}
          <div className="rounded-lg border border-slate-700/80 bg-[#0b1622] p-3 flex flex-col gap-1.5 flex-1 min-h-[120px]">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold tracking-wider uppercase text-cyan-200">
                Nhật ký giao thức 2 chiều (TX / RX)
              </h3>
              <button
                type="button"
                onClick={onClearLogs}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300 cursor-pointer flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                <span>Xóa log</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto bg-[#050b12] rounded border border-slate-800 p-2 font-mono-tech text-[10px] space-y-0.5 max-h-[160px]">
              {logs.length === 0 ? (
                <div className="text-slate-500 text-center py-3">
                  Kéo fader hoặc quét QR điện thoại để xem gói tin đồng bộ thực.
                </div>
              ) : (
                logs.map((entry) => (
                  <div key={entry.id} className="flex items-center gap-2 leading-tight">
                    <span className="text-slate-500 shrink-0">{entry.time}</span>
                    <span
                      className={`font-bold w-8 shrink-0 ${
                        entry.dir === 'TX'
                          ? 'text-cyan-400'
                          : entry.dir === 'RX'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {entry.dir === 'TX' ? '→TX' : entry.dir === 'RX' ? '←RX' : 'SYS'}
                    </span>
                    <span className="text-slate-200 font-semibold shrink-0">{entry.event}</span>
                    <span className="text-slate-400 truncate">{entry.detail}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
