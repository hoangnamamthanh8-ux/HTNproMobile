export type OscBridgeStatus = 'off' | 'connecting' | 'on';

export interface OscLogEntry {
  id: string;
  time: string;
  dir: 'TX' | 'RX' | 'SYS';
  msg: string;
}

export interface OscBridgeSnapshot {
  status: OscBridgeStatus;
  xrReplied: boolean;
  ip: string;
  port: number;
  lastError: string | null;
  logs: OscLogEntry[];
}

const STORAGE_OSC_KEY = 'htnprox_osc_bridge_v1';
const MAX_LOGS = 80;
const HEARTBEAT_MS = 8000;
const FADER_THROTTLE_MS = 120;

export function isValidIpv4OrHost(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (/^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(s)) return true;
  if (s === 'localhost') return true;
  return /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(s);
}

export function dbToOscNorm(db: number): number {
  const clamped = Math.max(-60, Math.min(10, db));
  return Number(((clamped + 60) / 70).toFixed(4));
}

function nowLabel(): string {
  return new Date().toLocaleTimeString('vi-VN', { hour12: false });
}

class OscBridgeClient {
  private ws: WebSocket | null = null;
  private heartbeatTimer: number | null = null;
  private listeners = new Set<(snap: OscBridgeSnapshot) => void>();
  private lastSendAt = new Map<string, number>();
  private pendingTimer = new Map<string, number>();

  private state: OscBridgeSnapshot = {
    status: 'off',
    xrReplied: false,
    ip: '192.168.1.1',
    port: 10024,
    lastError: null,
    logs: [],
  };

  constructor() {
    try {
      const raw = window.localStorage.getItem(STORAGE_OSC_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.ip === 'string' && p.ip.trim()) this.state.ip = p.ip.trim();
        if (typeof p.port === 'number' && p.port > 0 && p.port < 65536) this.state.port = p.port;
      }
    } catch {
      // ignore storage errors
    }
  }

  public getSnapshot(): OscBridgeSnapshot {
    return this.state;
  }

  public subscribe(fn: (snap: OscBridgeSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(): void {
    const snap: OscBridgeSnapshot = { ...this.state, logs: [...this.state.logs] };
    this.state = snap;
    this.listeners.forEach((fn) => fn(snap));
  }

  private pushLog(dir: 'TX' | 'RX' | 'SYS', msg: string): void {
    const entry: OscLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: nowLabel(),
      dir,
      msg,
    };
    this.state = {
      ...this.state,
      logs: [entry, ...this.state.logs].slice(0, MAX_LOGS),
    };
    this.emit();
  }

  private persistEndpoint(ip: string, port: number): void {
    try {
      window.localStorage.setItem(STORAGE_OSC_KEY, JSON.stringify({ ip, port }));
    } catch {
      // ignore quota errors
    }
  }

  public setEndpoint(ip: string, port: number): void {
    const nextIp = ip.trim();
    const nextPort = Math.max(1, Math.min(65535, Math.round(port || 10024)));
    this.state = { ...this.state, ip: nextIp, port: nextPort };
    this.persistEndpoint(nextIp, nextPort);
    this.emit();
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearPending(): void {
    this.pendingTimer.forEach((id) => window.clearTimeout(id));
    this.pendingTimer.clear();
  }

  public connect(ip?: string, port?: number): { ok: boolean; error?: string } {
    const targetIp = (ip ?? this.state.ip).trim();
    const targetPort = Math.max(1, Math.min(65535, Math.round(port ?? this.state.port)));

    if (!isValidIpv4OrHost(targetIp)) {
      const err = 'Địa chỉ IP / Host không hợp lệ';
      this.state = { ...this.state, lastError: err };
      this.pushLog('SYS', err);
      return { ok: false, error: err };
    }

    this.disconnect(true);
    this.persistEndpoint(targetIp, targetPort);

    const url = `ws://${targetIp}:${targetPort}`;
    this.state = {
      ...this.state,
      ip: targetIp,
      port: targetPort,
      status: 'connecting',
      xrReplied: false,
      lastError: null,
    };
    this.pushLog('SYS', `Đang mở cầu nối WebSocket → ${url}`);

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch (e) {
      const err = e instanceof Error ? e.message : 'Trình duyệt chặn mở WebSocket tới địa chỉ này';
      this.state = { ...this.state, status: 'off', xrReplied: false, lastError: err };
      this.pushLog('SYS', `Không thể mở ${url}: ${err}`);
      return { ok: false, error: err };
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.state = { ...this.state, status: 'on', lastError: null };
      this.pushLog('SYS', `Đã mở WebSocket ${url} — chờ phản hồi /xremote từ Mixer`);
      this.send('/xremote', []);
      this.send('/xinfo', []);
      this.clearHeartbeat();
      this.heartbeatTimer = window.setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.send('/xremote', [], true);
        }
      }, HEARTBEAT_MS);
    };

    socket.onmessage = (evt) => {
      if (this.ws !== socket) return;
      const text = typeof evt.data === 'string' ? evt.data : '[binary osc packet]';
      this.state = { ...this.state, xrReplied: true };
      this.pushLog('RX', text.slice(0, 140));
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      const err = `Không kết nối được cầu nối ${url} (cần chạy WS→UDP bridge cục bộ tới cổng 10024)`;
      this.state = { ...this.state, lastError: err };
      this.pushLog('SYS', err);
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.clearHeartbeat();
      this.clearPending();
      this.ws = null;
      this.state = { ...this.state, status: 'off', xrReplied: false };
      this.pushLog('SYS', `Đã đóng kết nối ${url}`);
    };

    return { ok: true };
  }

  public disconnect(silent = false): void {
    this.clearHeartbeat();
    this.clearPending();
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    this.state = { ...this.state, status: 'off', xrReplied: false };
    if (!silent) {
      this.pushLog('SYS', 'Đã ngắt kết nối OSC WebSocket Bridge');
    } else {
      this.emit();
    }
  }

  public clearLogs(): void {
    this.state = { ...this.state, logs: [] };
    this.emit();
  }

  public isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public send(address: string, args: Array<number | string> = [], quiet = false): boolean {
    if (!this.isOpen() || !this.ws) return false;
    try {
      this.ws.send(JSON.stringify({ address, args }));
      if (!quiet) {
        const argStr = args.length ? ` ${args.join(' ')}` : '';
        this.pushLog('TX', `${address}${argStr}`);
      }
      return true;
    } catch {
      return false;
    }
  }

  public sendThrottled(key: string, address: string, args: Array<number | string>): void {
    if (!this.isOpen()) return;
    const now = Date.now();
    const last = this.lastSendAt.get(key) ?? 0;
    const elapsed = now - last;
    if (elapsed >= FADER_THROTTLE_MS) {
      this.lastSendAt.set(key, now);
      this.send(address, args);
      return;
    }
    const existing = this.pendingTimer.get(key);
    if (existing !== undefined) window.clearTimeout(existing);
    const tid = window.setTimeout(() => {
      this.pendingTimer.delete(key);
      this.lastSendAt.set(key, Date.now());
      this.send(address, args);
    }, FADER_THROTTLE_MS - elapsed);
    this.pendingTimer.set(key, tid);
  }

  public sendMainFader(db: number): void {
    this.sendThrottled('main-st-fader', '/main/st/mix/fader', [dbToOscNorm(db)]);
  }

  public sendMainMute(muted: boolean): void {
    this.send('/main/st/mix/on', [muted ? 0 : 1]);
  }

  public sendMonoFader(db: number): void {
    this.sendThrottled('main-m-fader', '/main/m/mix/fader', [dbToOscNorm(db)]);
  }

  public sendBusFader(bus1to6: number, db: number): void {
    const pad = String(Math.max(1, Math.min(6, bus1to6))).padStart(2, '0');
    this.sendThrottled(`bus-${pad}-fader`, `/bus/${pad}/mix/fader`, [dbToOscNorm(db)]);
  }

  public sendBusMute(bus1to6: number, muted: boolean): void {
    const pad = String(Math.max(1, Math.min(6, bus1to6))).padStart(2, '0');
    this.send(`/bus/${pad}/mix/on`, [muted ? 0 : 1]);
  }

  public sendChFader(ch1to18: number, db: number): void {
    const pad = String(Math.max(1, Math.min(18, ch1to18))).padStart(2, '0');
    this.sendThrottled(`ch-${pad}-fader`, `/ch/${pad}/mix/fader`, [dbToOscNorm(db)]);
  }

  public sendChMute(ch1to18: number, muted: boolean): void {
    const pad = String(Math.max(1, Math.min(18, ch1to18))).padStart(2, '0');
    this.send(`/ch/${pad}/mix/on`, [muted ? 0 : 1]);
  }

  public sendChBusSend(ch1to18: number, bus1to6: number, db: number): void {
    const chPad = String(Math.max(1, Math.min(18, ch1to18))).padStart(2, '0');
    const busPad = String(Math.max(1, Math.min(6, bus1to6))).padStart(2, '0');
    this.sendThrottled(`ch-${chPad}-bus-${busPad}`, `/ch/${chPad}/mix/${busPad}/level`, [dbToOscNorm(db)]);
  }
}

export const oscBridge = new OscBridgeClient();
