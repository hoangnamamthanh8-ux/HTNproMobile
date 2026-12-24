export type SyncRole = 'console' | 'mobile' | 'monitor';

export interface StripSyncState {
  db: number;
  mute: boolean;
  solo: boolean;
  name?: string;
  color?: string;
  label?: string;
}

export interface AuxSendState {
  level: number;
  mute: boolean;
}

export interface MasterSyncState {
  fader: number;
  mute: boolean;
  solo: boolean;
}

export interface RecallSafeState {
  safeGain: boolean;
  safeMaster: boolean;
  safeMute: boolean;
}

export interface ConsoleRoomState {
  strips: Record<string, StripSyncState>;
  auxSends?: Record<string, AuxSendState>;
  eq32?: number[];
  master: MasterSyncState;
  selectedCh: number;
  scenePad: number;
  recallSafe?: RecallSafeState;
  updatedAt: number;
}

export interface SyncClientInfo {
  id: string;
  role: SyncRole;
  auxIdx?: number;
  name: string;
  connectedAt: number;
  lastSeen: number;
}

export interface SyncLogEntry {
  id: string;
  dir: 'TX' | 'RX' | 'SYS';
  event: string;
  detail: string;
  time: string;
}

export interface SyncSettings {
  syncFaders: boolean;
  syncMuteSolo: boolean;
  syncMaster: boolean;
  syncChannelSelect: boolean;
  syncScenes: boolean;
  autoReconnect: boolean;
  customWsUrl: string;
}

export const DEFAULT_SYNC_SETTINGS: SyncSettings = {
  syncFaders: true,
  syncMuteSolo: true,
  syncMaster: true,
  syncChannelSelect: true,
  syncScenes: true,
  autoReconnect: true,
  customWsUrl: '',
};

const STORAGE_SETTINGS_KEY = 'htnprox_sync_settings_v1';
const STORAGE_ROOM_KEY = 'htnprox_sync_room_v1';

export function loadSyncSettings(): SyncSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SYNC_SETTINGS;
    return { ...DEFAULT_SYNC_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SYNC_SETTINGS;
  }
}

export function saveSyncSettings(s: SyncSettings) {
  try {
    window.localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function loadOrCreateConsoleRoom(): { room: string; pin: string } {
  try {
    const raw = window.localStorage.getItem(STORAGE_ROOM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed.room === 'string' && parsed.room.length >= 3) {
        return {
          room: parsed.room,
          pin: /^\d{4}$/.test(String(parsed.pin || '')) ? String(parsed.pin) : '',
        };
      }
    }
  } catch {
    // ignore
  }
  const code = `HTN-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const out = { room: code, pin: '' };
  try {
    window.localStorage.setItem(STORAGE_ROOM_KEY, JSON.stringify(out));
  } catch {
    // ignore
  }
  return out;
}

export function saveConsoleRoom(room: string, pin: string) {
  try {
    window.localStorage.setItem(STORAGE_ROOM_KEY, JSON.stringify({ room, pin }));
  } catch {
    // ignore
  }
}

export function defaultWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/sync`;
}

function fmtNow(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
}

export interface SyncCallbacks {
  onStatusChange?: (status: 'disconnected' | 'connecting' | 'connected' | 'error', errorMsg?: string) => void;
  onInit?: (payload: {
    clientId: string;
    room: string;
    role: SyncRole;
    auxIdx?: number;
    pin?: string;
    monPin?: string;
    state: ConsoleRoomState;
    clients: SyncClientInfo[];
  }) => void;
  onPresence?: (payload: { clients: SyncClientInfo[]; pin?: string; monPin?: string }) => void;
  onStateSnapshot?: (state: ConsoleRoomState) => void;
  onStripUpdate?: (id: string, patch: Partial<StripSyncState>) => void;
  onAuxUpdate?: (key: string, patch: Partial<AuxSendState>) => void;
  onEq32Update?: (band: number, gain: number) => void;
  onMetersUpdate?: (levels: Record<string, number>) => void;
  onMasterUpdate?: (patch: Partial<MasterSyncState>) => void;
  onChannelSelect?: (ch: number) => void;
  onSceneRecall?: (pad: number) => void;
  onLatency?: (rttMs: number) => void;
  onLog?: (entry: SyncLogEntry) => void;
  onAuthError?: (message: string) => void;
}

export class HtnSyncClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private closedManually = false;
  private pendingQueue: Record<string, unknown>[] = [];
  private opts: {
    role: SyncRole;
    auxIdx?: number;
    room: string;
    pin: string;
    name: string;
    wsUrl: string;
    autoReconnect: boolean;
  };
  private cbs: SyncCallbacks;
  public status: 'disconnected' | 'connecting' | 'connected' | 'error' = 'disconnected';
  public isRemoteUpdate = false;

  constructor(
    opts: {
      role: SyncRole;
      auxIdx?: number;
      room: string;
      pin: string;
      name: string;
      wsUrl?: string;
      autoReconnect?: boolean;
    },
    cbs: SyncCallbacks
  ) {
    this.opts = {
      ...opts,
      wsUrl: opts.wsUrl?.trim() || defaultWsUrl(),
      autoReconnect: opts.autoReconnect ?? true,
    };
    this.cbs = cbs;
  }

  public updateOptions(patch: Partial<typeof this.opts>) {
    this.opts = {
      ...this.opts,
      ...patch,
      wsUrl: (patch.wsUrl ?? this.opts.wsUrl)?.trim() || defaultWsUrl(),
    };
  }

  private log(dir: 'TX' | 'RX' | 'SYS', event: string, detail: string) {
    this.cbs.onLog?.({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dir,
      event,
      detail,
      time: fmtNow(),
    });
  }

  public connect() {
    this.closedManually = false;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.status = 'connecting';
    this.cbs.onStatusChange?.('connecting');
    this.log('SYS', 'CONNECT', this.opts.wsUrl);

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.opts.wsUrl);
    } catch (e) {
      this.status = 'error';
      const msg = e instanceof Error ? e.message : 'Invalid WebSocket URL';
      this.cbs.onStatusChange?.('error', msg);
      this.log('SYS', 'ERROR', msg);
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      socket.send(
        JSON.stringify({
          type: 'join',
          room: this.opts.room,
          pin: this.opts.pin,
          role: this.opts.role,
          auxIdx: this.opts.auxIdx,
          name: this.opts.name,
        })
      );
      this.startHeartbeat();
    };

    socket.onmessage = (ev) => {
      if (this.ws !== socket) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }

      const type = String(msg.type || '');
      if (type === 'pong') {
        const sent = Number(msg.ts);
        if (Number.isFinite(sent)) {
          this.cbs.onLatency?.(Math.max(1, Math.round(performance.now() - sent)));
        }
        return;
      }

      if (type === 'auth:error') {
        const message = String(msg.message || 'Xác thực phòng thất bại');
        this.closedManually = true;
        this.status = 'error';
        this.cbs.onAuthError?.(message);
        this.cbs.onStatusChange?.('error', message);
        this.log('RX', 'AUTH_ERR', message);
        return;
      }

      if (type === 'init') {
        this.status = 'connected';
        const pin = typeof msg.pin === 'string' ? msg.pin : undefined;
        const monPin = typeof msg.monPin === 'string' ? msg.monPin : undefined;
        if (pin && this.opts.role === 'console') this.opts.pin = pin;
        this.cbs.onStatusChange?.('connected');
        this.cbs.onInit?.({
          clientId: String(msg.clientId || ''),
          room: String(msg.room || this.opts.room),
          role: (msg.role as SyncRole) || this.opts.role,
          auxIdx: typeof msg.auxIdx === 'number' ? msg.auxIdx : undefined,
          pin,
          monPin,
          state: msg.state as ConsoleRoomState,
          clients: Array.isArray(msg.clients) ? (msg.clients as SyncClientInfo[]) : [],
        });
        this.log('RX', 'INIT', `Phòng ${msg.room} (${Array.isArray(msg.clients) ? msg.clients.length : 1} thiết bị)`);
        this.flushQueue();
        return;
      }

      if (type === 'presence') {
        const pin = typeof msg.pin === 'string' ? msg.pin : undefined;
        const monPin = typeof msg.monPin === 'string' ? msg.monPin : undefined;
        if (pin && this.opts.role === 'console') this.opts.pin = pin;
        const clients = Array.isArray(msg.clients) ? (msg.clients as SyncClientInfo[]) : [];
        this.cbs.onPresence?.({ clients, pin, monPin });
        this.log('RX', 'PRESENCE', `${clients.length} thiết bị`);
        return;
      }

      if (type === 'meters:update' && msg.levels) {
        this.cbs.onMetersUpdate?.(msg.levels as Record<string, number>);
        return;
      }

      this.isRemoteUpdate = true;
      try {
        if (type === 'state:snapshot' && msg.state) {
          this.cbs.onStateSnapshot?.(msg.state as ConsoleRoomState);
          this.log('RX', 'SNAPSHOT', 'Đã đồng bộ toàn bộ Show');
        } else if (type === 'strip:update' && typeof msg.id === 'string' && msg.patch) {
          const patch = msg.patch as Partial<StripSyncState>;
          this.cbs.onStripUpdate?.(msg.id, patch);
          this.log(
            'RX',
            `STRIP:${msg.id}`,
            Object.entries(patch)
              .map(([k, v]) => `${k}=${v}`)
              .join(' ')
          );
        } else if (type === 'aux:update' && typeof msg.key === 'string' && msg.patch) {
          this.cbs.onAuxUpdate?.(msg.key, msg.patch as Partial<AuxSendState>);
          this.log('RX', `AUX:${msg.key}`, JSON.stringify(msg.patch));
        } else if (type === 'eq32:update' && typeof msg.band === 'number' && typeof msg.gain === 'number') {
          this.cbs.onEq32Update?.(msg.band, msg.gain);
          this.log('RX', 'EQ32', `B${msg.band + 1}=${msg.gain}dB`);
        } else if (type === 'master:update' && msg.patch) {
          this.cbs.onMasterUpdate?.(msg.patch as Partial<MasterSyncState>);
          this.log('RX', 'MASTER', JSON.stringify(msg.patch));
        } else if (type === 'channel:select' && typeof msg.ch === 'number') {
          this.cbs.onChannelSelect?.(msg.ch);
          this.log('RX', 'SEL_CH', `CH${msg.ch}`);
        } else if (type === 'scene:recall' && typeof msg.pad === 'number') {
          this.cbs.onSceneRecall?.(msg.pad);
          this.log('RX', 'SCENE', `Scene #${msg.pad}`);
        }
      } finally {
        this.isRemoteUpdate = false;
      }
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      this.status = 'error';
      this.cbs.onStatusChange?.('error', 'Không kết nối được WebSocket sync');
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.clearHeartbeat();
      if (this.closedManually) {
        this.status = 'disconnected';
        this.cbs.onStatusChange?.('disconnected');
        return;
      }
      this.status = 'disconnected';
      this.cbs.onStatusChange?.('disconnected');
      if (this.opts.autoReconnect) {
        this.log('SYS', 'RECONNECT', 'Tự kết nối lại sau 2 giây...');
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
      }
    };
  }

  public disconnect() {
    this.closedManually = true;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.status = 'disconnected';
    this.cbs.onStatusChange?.('disconnected');
    this.log('SYS', 'CLOSE', 'Đã ngắt kết nối');
  }

  private clearHeartbeat() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers() {
    this.clearHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private startHeartbeat() {
    this.clearHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
      }
    }, 3000);
  }

  private flushQueue() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    while (this.pendingQueue.length > 0) {
      const next = this.pendingQueue.shift();
      if (next) this.ws.send(JSON.stringify(next));
    }
  }

  public send(payload: Record<string, unknown>, logEvent?: string, logDetail?: string) {
    if (this.isRemoteUpdate) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.status === 'connected') {
      this.ws.send(JSON.stringify(payload));
      if (logEvent) this.log('TX', logEvent, logDetail || '');
    } else if (payload.type !== 'state:snapshot' && payload.type !== 'meters:update') {
      if (this.pendingQueue.length < 30) this.pendingQueue.push(payload);
    }
  }

  public sendStripUpdate(id: string, patch: Partial<StripSyncState>) {
    this.send(
      { type: 'strip:update', id, patch },
      `STRIP:${id}`,
      Object.entries(patch)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ')
    );
  }

  public sendAuxUpdate(key: string, patch: Partial<AuxSendState>) {
    this.send({ type: 'aux:update', key, patch }, `AUX:${key}`, JSON.stringify(patch));
  }

  public sendEq32Update(band: number, gain: number) {
    this.send({ type: 'eq32:update', band, gain }, 'EQ32', `B${band + 1}=${gain.toFixed(1)}dB`);
  }

  public sendMeters(levels: Record<string, number>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.status === 'connected') {
      this.ws.send(JSON.stringify({ type: 'meters:update', levels }));
    }
  }

  public sendMasterUpdate(patch: Partial<MasterSyncState>) {
    this.send({ type: 'master:update', patch }, 'MASTER', JSON.stringify(patch));
  }

  public sendChannelSelect(ch: number) {
    this.send({ type: 'channel:select', ch }, 'SEL_CH', `CH${ch}`);
  }

  public sendSceneRecall(pad: number) {
    this.send({ type: 'scene:recall', pad }, 'SCENE', `Scene #${pad}`);
  }

  public sendSnapshot(state: ConsoleRoomState) {
    this.send({ type: 'state:snapshot', state }, 'SNAPSHOT', `${Object.keys(state.strips).length} kênh`);
  }

  public regeneratePin(scope: 'foh' | 'monitor' = 'foh') {
    this.send({ type: 'pin:regenerate', scope }, 'PIN_ROTATE', `Đổi PIN ${scope.toUpperCase()}`);
  }
}
