import dgram from 'dgram';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomBytes, randomInt } from 'crypto';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';
const SHOWS_DIR = path.resolve(process.cwd(), '.htnprox_shows');

type ClientRole = 'console' | 'mobile' | 'monitor';

interface StripSyncState {
  db: number;
  mute: boolean;
  solo: boolean;
  name?: string;
  color?: string;
  label?: string;
}

interface AuxSendState {
  level: number;
  mute: boolean;
}

interface MasterSyncState {
  fader: number;
  mute: boolean;
  solo: boolean;
}

interface RecallSafeState {
  safeGain: boolean;
  safeMaster: boolean;
  safeMute: boolean;
}

interface ConsoleRoomState {
  strips: Record<string, StripSyncState>;
  auxSends: Record<string, AuxSendState>; // key: "aux1".."aux6"
  eq32: number[];
  master: MasterSyncState;
  selectedCh: number;
  scenePad: number;
  recallSafe: RecallSafeState;
  updatedAt: number;
}

interface RoomClient {
  id: string;
  ws: WebSocket;
  role: ClientRole;
  auxIdx: number; // 1..6 when role === 'monitor'
  name: string;
  connectedAt: number;
  lastSeen: number;
}

interface OscBridge {
  socket: dgram.Socket;
  ip: string;
  port: number;
  model: string;
  roomId: string;
  connectedAt: number;
  lastPacketAt: number;
  txCount: number;
  rxCount: number;
}

interface SyncRoom {
  id: string;
  pin: string; // FOH pairing PIN
  monPin: string; // Musician / Monitor-only PIN
  state: ConsoleRoomState;
  clients: Map<string, RoomClient>;
}

const rooms = new Map<string, SyncRoom>();
const oscBridges = new Map<string, OscBridge>();

function generatePin(): string {
  return String(randomInt(1000, 10000));
}

function defaultRoomState(): ConsoleRoomState {
  return {
    strips: {},
    auxSends: {
      aux1: { level: -6, mute: false },
      aux2: { level: -8, mute: false },
      aux3: { level: -10, mute: false },
      aux4: { level: -12, mute: false },
      aux5: { level: -14, mute: false },
      aux6: { level: -16, mute: false },
    },
    eq32: new Array(32).fill(0),
    master: { fader: 52, mute: false, solo: false },
    selectedCh: 1,
    scenePad: 1,
    recallSafe: { safeGain: true, safeMaster: true, safeMute: false },
    updatedAt: Date.now(),
  };
}

function sanitizeRoomId(raw: unknown): string {
  const cleaned = String(raw || 'HTNPROX')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || 'HTNPROX';
}

function isPrivateLanIpv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function getOrCreateRoom(roomId: string): SyncRoom {
  const id = sanitizeRoomId(roomId);
  let room = rooms.get(id);
  if (!room) {
    let monPin = generatePin();
    const pin = generatePin();
    while (monPin === pin) monPin = generatePin();
    room = {
      id,
      pin,
      monPin,
      state: defaultRoomState(),
      clients: new Map(),
    };
    rooms.set(id, room);
  }
  return room;
}

function getLocalIpv4List(): string[] {
  const out: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    const entries = ifaces[name];
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        out.push(info.address);
      }
    }
  }
  return out;
}

function padOscString(str: string): Buffer {
  const buf = Buffer.from(`${str}\0`, 'utf8');
  const pad = (4 - (buf.length % 4)) % 4;
  return pad === 0 ? buf : Buffer.concat([buf, Buffer.alloc(pad)]);
}

function buildOscMessage(address: string, typeTag: string, args: (number | string)[]): Buffer {
  const parts: Buffer[] = [padOscString(address)];
  if (typeTag) {
    parts.push(padOscString(`,${typeTag}`));
    for (let i = 0; i < typeTag.length; i++) {
      const t = typeTag[i];
      const v = args[i];
      if (t === 'f') {
        const b = Buffer.alloc(4);
        b.writeFloatBE(Number(v) || 0, 0);
        parts.push(b);
      } else if (t === 'i') {
        const b = Buffer.alloc(4);
        b.writeInt32BE(Math.round(Number(v) || 0), 0);
        parts.push(b);
      } else if (t === 's') {
        parts.push(padOscString(String(v || '')));
      }
    }
  }
  return Buffer.concat(parts);
}

function readOscString(buf: Buffer, offset: number): { value: string; next: number } {
  let end = offset;
  while (end < buf.length && buf[end] !== 0) end++;
  const value = buf.toString('utf8', offset, end);
  const next = Math.min(buf.length, Math.ceil((end + 1) / 4) * 4);
  return { value, next };
}

function parseOscMessage(buf: Buffer): { address: string; args: (number | string)[] } | null {
  if (buf.length < 4) return null;
  const addr = readOscString(buf, 0);
  if (!addr.value.startsWith('/')) return null;
  const args: (number | string)[] = [];
  if (addr.next < buf.length) {
    const tags = readOscString(buf, addr.next);
    if (tags.value.startsWith(',')) {
      let cur = tags.next;
      for (let i = 1; i < tags.value.length; i++) {
        const t = tags.value[i];
        if (t === 'f' && cur + 4 <= buf.length) {
          args.push(buf.readFloatBE(cur));
          cur += 4;
        } else if (t === 'i' && cur + 4 <= buf.length) {
          args.push(buf.readInt32BE(cur));
          cur += 4;
        } else if (t === 's') {
          const s = readOscString(buf, cur);
          args.push(s.value);
          cur = s.next;
        }
      }
    }
  }
  return { address: addr.value, args };
}

function sendOscStripUpdate(roomId: string, stripId: string, patch: Partial<StripSyncState>) {
  const bridge = oscBridges.get(roomId);
  if (!bridge) return;
  const chMatch = /^ch(\d+)$/.exec(stripId);
  const chNum = chMatch ? Number(chMatch[1]) : 0;
  try {
    if (chNum >= 1 && chNum <= 18) {
      const chStr = String(chNum).padStart(2, '0');
      if (patch.db !== undefined) {
        const norm = Math.max(0, Math.min(1, (patch.db + 60) / 70));
        const pkt = buildOscMessage(`/ch/${chStr}/mix/fader`, 'f', [norm]);
        bridge.socket.send(pkt, bridge.port, bridge.ip);
        bridge.txCount += 1;
      }
      if (typeof patch.mute === 'boolean') {
        const pkt = buildOscMessage(`/ch/${chStr}/mix/on`, 'i', [patch.mute ? 0 : 1]);
        bridge.socket.send(pkt, bridge.port, bridge.ip);
        bridge.txCount += 1;
      }
      bridge.lastPacketAt = Date.now();
    } else if (stripId === 'main' && patch.db !== undefined) {
      const norm = Math.max(0, Math.min(1, (patch.db + 60) / 70));
      const pkt = buildOscMessage('/lr/mix/fader', 'f', [norm]);
      bridge.socket.send(pkt, bridge.port, bridge.ip);
      bridge.txCount += 1;
      bridge.lastPacketAt = Date.now();
    }
  } catch {
    // ignore transient UDP send errors
  }
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastPresence(room: SyncRoom) {
  const list = Array.from(room.clients.values()).map((c) => ({
    id: c.id,
    role: c.role,
    auxIdx: c.role === 'monitor' ? c.auxIdx : undefined,
    name: c.name,
    connectedAt: c.connectedAt,
    lastSeen: c.lastSeen,
  }));
  for (const client of room.clients.values()) {
    sendJson(client.ws, {
      type: 'presence',
      room: room.id,
      clients: list,
      pin: client.role === 'console' ? room.pin : undefined,
      monPin: client.role === 'console' ? room.monPin : undefined,
    });
  }
}

function broadcastExcept(room: SyncRoom, senderId: string, payload: Record<string, unknown>, roles?: ClientRole[]) {
  for (const client of room.clients.values()) {
    if (client.id !== senderId && (!roles || roles.includes(client.role))) {
      sendJson(client.ws, payload);
    }
  }
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safeShowFilePath(roomId: string): string | null {
  const clean = sanitizeRoomId(roomId);
  const resolved = path.resolve(SHOWS_DIR, `${clean}.htnshow.json`);
  if (!resolved.startsWith(SHOWS_DIR + path.sep)) return null;
  return resolved;
}

function ensureShowsDir() {
  try {
    if (!fs.existsSync(SHOWS_DIR)) {
      fs.mkdirSync(SHOWS_DIR, { recursive: true });
    }
  } catch {
    // ignore if read-only
  }
}

async function startServer() {
  ensureShowsDir();
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/sync/info', (req, res) => {
    const roomId = sanitizeRoomId(req.query.room);
    const room = rooms.get(roomId);
    const bridge = oscBridges.get(roomId);
    res.json({
      wsPath: '/ws/sync',
      port: PORT,
      localIps: getLocalIpv4List(),
      roomsCount: rooms.size,
      osc: bridge
        ? {
            connected: true,
            ip: bridge.ip,
            port: bridge.port,
            model: bridge.model,
            txCount: bridge.txCount,
            rxCount: bridge.rxCount,
            lastPacketAt: bridge.lastPacketAt,
          }
        : { connected: false },
      room: room
        ? {
            id: room.id,
            clientsCount: room.clients.size,
          }
        : null,
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, wsPath: '/ws/sync', rooms: rooms.size });
  });

  // Server-side Show auto-save & restore (confined strictly to SHOWS_DIR)
  app.get('/api/show/:room', (req, res) => {
    const file = safeShowFilePath(req.params.room);
    if (!file || !fs.existsSync(file)) {
      res.status(404).json({ ok: false, message: 'Chưa có bản lưu Show trên máy chủ' });
      return;
    }
    try {
      const content = fs.readFileSync(file, 'utf8');
      res.json({ ok: true, show: JSON.parse(content) });
    } catch {
      res.status(500).json({ ok: false, message: 'Không đọc được bản lưu Show' });
    }
  });

  app.post('/api/show/:room', (req, res) => {
    const file = safeShowFilePath(req.params.room);
    if (!file) {
      res.status(400).json({ ok: false, message: 'Mã phòng không hợp lệ' });
      return;
    }
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ ok: false, message: 'Dữ liệu Show không hợp lệ' });
      return;
    }
    try {
      ensureShowsDir();
      const payload = { ...req.body, savedAt: new Date().toISOString() };
      fs.writeFileSync(file, JSON.stringify(payload), 'utf8');
      res.json({ ok: true, savedAt: payload.savedAt });
    } catch {
      res.status(500).json({ ok: false, message: 'Không lưu được Show trên máy chủ' });
    }
  });

  // Real LAN UDP Mixer Discovery (X18/XR18/X32/MR18/M32)
  app.post('/api/osc/scan', (_req, res) => {
    const found: { ip: string; port: number; info: string }[] = [];
    const seen = new Set<string>();
    const sock = dgram.createSocket('udp4');
    const done = () => {
      try {
        sock.close();
      } catch {
        // ignore
      }
      res.json({ ok: true, mixers: found });
    };

    sock.on('error', () => done());
    sock.on('message', (msg, rinfo) => {
      const parsed = parseOscMessage(msg);
      if (!parsed) return;
      const key = `${rinfo.address}:${rinfo.port}`;
      if (seen.has(key)) return;
      seen.add(key);
      found.push({
        ip: rinfo.address,
        port: rinfo.port,
        info: parsed.args.map((a) => String(a)).join(' · ') || parsed.address,
      });
    });

    sock.bind(() => {
      try {
        sock.setBroadcast(true);
        const xinfo = buildOscMessage('/xinfo', '', []);
        for (const p of [10024, 10023]) {
          sock.send(xinfo, p, '255.255.255.255');
        }
      } catch {
        // ignore broadcast restrictions in cloud sandbox
      }
    });

    setTimeout(done, 850);
  });

  app.get('/api/osc/status', (req, res) => {
    const roomId = sanitizeRoomId(req.query.room);
    const bridge = oscBridges.get(roomId);
    res.json(
      bridge
        ? {
            connected: true,
            ip: bridge.ip,
            port: bridge.port,
            model: bridge.model,
            txCount: bridge.txCount,
            rxCount: bridge.rxCount,
            lastPacketAt: bridge.lastPacketAt,
          }
        : { connected: false }
    );
  });

  app.post('/api/osc/connect', (req, res) => {
    const roomId = sanitizeRoomId(req.body?.room);
    const ip = String(req.body?.ip || '').trim();
    const port = Math.round(clampNumber(req.body?.port, 1024, 65535, 10024));
    const model = String(req.body?.model || 'X18/XR18').trim().slice(0, 32);

    if (!isPrivateLanIpv4(ip)) {
      res.status(400).json({
        ok: false,
        message: 'Chỉ cho phép kết nối địa chỉ IP nội bộ LAN (192.168.x.x / 10.x.x.x / 172.16-31.x.x).',
      });
      return;
    }

    const old = oscBridges.get(roomId);
    if (old) {
      try {
        old.socket.close();
      } catch {
        // ignore
      }
      oscBridges.delete(roomId);
    }

    const socket = dgram.createSocket('udp4');
    const bridge: OscBridge = {
      socket,
      ip,
      port,
      model,
      roomId,
      connectedAt: Date.now(),
      lastPacketAt: Date.now(),
      txCount: 0,
      rxCount: 0,
    };

    socket.on('message', (buf) => {
      bridge.rxCount += 1;
      bridge.lastPacketAt = Date.now();
      const parsed = parseOscMessage(buf);
      if (!parsed) return;
      const room = rooms.get(roomId);
      if (!room) return;
      const faderMatch = /^\/ch\/(\d{2})\/mix\/fader$/.exec(parsed.address);
      if (faderMatch && typeof parsed.args[0] === 'number') {
        const chId = `ch${Number(faderMatch[1])}`;
        const db = Number((parsed.args[0] * 70 - 60).toFixed(1));
        const prev = room.state.strips[chId] || { db: -6, mute: false, solo: false };
        room.state.strips[chId] = { ...prev, db };
        broadcastExcept(room, '', { type: 'strip:update', id: chId, patch: { db }, fromRole: 'console' }, ['console', 'mobile']);
      }
      const muteMatch = /^\/ch\/(\d{2})\/mix\/on$/.exec(parsed.address);
      if (muteMatch && typeof parsed.args[0] === 'number') {
        const chId = `ch${Number(muteMatch[1])}`;
        const mute = parsed.args[0] === 0;
        const prev = room.state.strips[chId] || { db: -6, mute: false, solo: false };
        room.state.strips[chId] = { ...prev, mute };
        broadcastExcept(room, '', { type: 'strip:update', id: chId, patch: { mute }, fromRole: 'console' }, ['console', 'mobile']);
      }
    });

    socket.on('error', () => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      oscBridges.delete(roomId);
    });

    socket.bind(() => {
      try {
        const xremote = buildOscMessage('/xremote', '', []);
        socket.send(xremote, port, ip);
        bridge.txCount += 1;
      } catch {
        // ignore
      }
    });

    oscBridges.set(roomId, bridge);
    res.json({ ok: true, ip, port, model });
  });

  app.post('/api/osc/disconnect', (req, res) => {
    const roomId = sanitizeRoomId(req.body?.room);
    const bridge = oscBridges.get(roomId);
    if (bridge) {
      try {
        bridge.socket.close();
      } catch {
        // ignore
      }
      oscBridges.delete(roomId);
    }
    res.json({ ok: true });
  });

  // Periodic /xremote keep-alive for active OSC mixer bridges
  setInterval(() => {
    const pkt = buildOscMessage('/xremote', '', []);
    for (const bridge of oscBridges.values()) {
      try {
        bridge.socket.send(pkt, bridge.port, bridge.ip);
        bridge.txCount += 1;
      } catch {
        // ignore
      }
    }
  }, 8000);

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/sync' });

  wss.on('connection', (ws) => {
    const clientId = `c_${randomBytes(6).toString('hex')}`;
    let joinedRoom: SyncRoom | null = null;
    let joinedClient: RoomClient | null = null;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'ping') {
        if (joinedClient) joinedClient.lastSeen = Date.now();
        sendJson(ws, { type: 'pong', ts: msg.ts, serverTs: Date.now() });
        return;
      }

      if (type === 'join') {
        const room = getOrCreateRoom(String(msg.room || 'HTNPROX'));
        const roleRaw = String(msg.role || 'console');
        const role: ClientRole =
          roleRaw === 'monitor' ? 'monitor' : roleRaw === 'mobile' ? 'mobile' : 'console';
        const auxIdx = Math.round(clampNumber(msg.auxIdx, 1, 6, 1));
        const reqPin = String(msg.pin || '').trim();
        const name = String(
          msg.name || (role === 'monitor' ? `Monitor Aux ${auxIdx}` : role === 'mobile' ? 'Điện thoại FOH' : 'HTNproX Console')
        )
          .trim()
          .slice(0, 48);

        if (role === 'mobile' && (!reqPin || reqPin !== room.pin)) {
          sendJson(ws, {
            type: 'auth:error',
            message: 'Mã PIN FOH không đúng hoặc đã đổi. Quét lại mã QR FOH trên mục SETUP.',
          });
          return;
        }
        if (role === 'monitor' && (!reqPin || reqPin !== room.monPin)) {
          sendJson(ws, {
            type: 'auth:error',
            message: 'Mã PIN Monitor không đúng hoặc đã đổi. Quét lại mã QR Monitor trên mục SETUP.',
          });
          return;
        }
        if (role === 'console' && /^\d{4}$/.test(reqPin)) {
          room.pin = reqPin;
          if (room.monPin === room.pin) room.monPin = generatePin();
        }

        if (joinedRoom && joinedRoom.id !== room.id) {
          joinedRoom.clients.delete(clientId);
          broadcastPresence(joinedRoom);
        }

        joinedRoom = room;
        joinedClient = {
          id: clientId,
          ws,
          role,
          auxIdx,
          name,
          connectedAt: Date.now(),
          lastSeen: Date.now(),
        };
        room.clients.set(clientId, joinedClient);

        sendJson(ws, {
          type: 'init',
          clientId,
          room: room.id,
          role,
          auxIdx: role === 'monitor' ? auxIdx : undefined,
          pin: role === 'console' ? room.pin : undefined,
          monPin: role === 'console' ? room.monPin : undefined,
          state:
            role === 'monitor'
              ? {
                  strips: {},
                  auxSends: { [`aux${auxIdx}`]: room.state.auxSends[`aux${auxIdx}`] || { level: -8, mute: false } },
                  eq32: room.state.eq32,
                  master: room.state.master,
                  selectedCh: room.state.selectedCh,
                  scenePad: room.state.scenePad,
                  recallSafe: room.state.recallSafe,
                  updatedAt: room.state.updatedAt,
                }
              : room.state,
          clients: Array.from(room.clients.values()).map((c) => ({
            id: c.id,
            role: c.role,
            auxIdx: c.role === 'monitor' ? c.auxIdx : undefined,
            name: c.name,
            connectedAt: c.connectedAt,
            lastSeen: c.lastSeen,
          })),
        });

        broadcastPresence(room);
        return;
      }

      if (!joinedRoom || !joinedClient) return;
      joinedClient.lastSeen = Date.now();

      // Musician Monitor-only clients can ONLY adjust their assigned Aux send
      if (type === 'aux:update') {
        const key = String(msg.key || '');
        const match = /^aux([1-6])$/.exec(key);
        if (!match) return;
        const idx = Number(match[1]);
        if (joinedClient.role === 'monitor' && idx !== joinedClient.auxIdx) return;
        const patch = msg.patch as Partial<AuxSendState> | undefined;
        if (!patch || typeof patch !== 'object') return;
        const prev = joinedRoom.state.auxSends[key] || { level: -8, mute: false };
        const cleanPatch: Partial<AuxSendState> = {};
        if (patch.level !== undefined) cleanPatch.level = clampNumber(patch.level, -60, 10, prev.level);
        if (typeof patch.mute === 'boolean') cleanPatch.mute = patch.mute;
        joinedRoom.state.auxSends[key] = { ...prev, ...cleanPatch };
        joinedRoom.state.updatedAt = Date.now();
        broadcastExcept(joinedRoom, clientId, {
          type: 'aux:update',
          key,
          patch: cleanPatch,
          fromRole: joinedClient.role,
          ts: joinedRoom.state.updatedAt,
        });
        return;
      }

      // Live meter telemetry from desktop console -> phones
      if (type === 'meters:update' && joinedClient.role === 'console') {
        const levels = msg.levels;
        if (levels && typeof levels === 'object') {
          broadcastExcept(joinedRoom, clientId, { type: 'meters:update', levels }, ['mobile', 'monitor']);
        }
        return;
      }

      // Strict permission gate: monitor role cannot mutate FOH/Master/EQ/Scene/Pins
      if (joinedClient.role === 'monitor') return;

      if (type === 'state:snapshot' && joinedClient.role === 'console') {
        const snap = msg.state as Partial<ConsoleRoomState> | undefined;
        if (snap && typeof snap === 'object') {
          if (snap.strips && typeof snap.strips === 'object') {
            const nextStrips: Record<string, StripSyncState> = { ...joinedRoom.state.strips };
            for (const [id, v] of Object.entries(snap.strips)) {
              if (!v || typeof v !== 'object') continue;
              const safeId = String(id).slice(0, 24);
              const prev = nextStrips[safeId] || { db: -6, mute: false, solo: false };
              nextStrips[safeId] = {
                db: clampNumber(v.db, -60, 10, prev.db),
                mute: typeof v.mute === 'boolean' ? v.mute : prev.mute,
                solo: typeof v.solo === 'boolean' ? v.solo : prev.solo,
                name: typeof v.name === 'string' ? v.name.slice(0, 24) : prev.name,
                color: typeof v.color === 'string' ? v.color.slice(0, 24) : prev.color,
                label: typeof v.label === 'string' ? v.label.slice(0, 16) : prev.label,
              };
            }
            joinedRoom.state.strips = nextStrips;
          }
          if (snap.auxSends && typeof snap.auxSends === 'object') {
            for (const [k, v] of Object.entries(snap.auxSends)) {
              if (!/^aux[1-6]$/.test(k) || !v || typeof v !== 'object') continue;
              const prev = joinedRoom.state.auxSends[k] || { level: -8, mute: false };
              joinedRoom.state.auxSends[k] = {
                level: clampNumber(v.level, -60, 10, prev.level),
                mute: typeof v.mute === 'boolean' ? v.mute : prev.mute,
              };
            }
          }
          if (Array.isArray(snap.eq32) && snap.eq32.length === 32) {
            joinedRoom.state.eq32 = snap.eq32.map((v) => clampNumber(v, -20, 20, 0));
          }
          if (snap.master && typeof snap.master === 'object') {
            joinedRoom.state.master = {
              fader: clampNumber(snap.master.fader, 0, 100, joinedRoom.state.master.fader),
              mute: typeof snap.master.mute === 'boolean' ? snap.master.mute : joinedRoom.state.master.mute,
              solo: typeof snap.master.solo === 'boolean' ? snap.master.solo : joinedRoom.state.master.solo,
            };
          }
          if (typeof snap.selectedCh === 'number') {
            joinedRoom.state.selectedCh = Math.round(clampNumber(snap.selectedCh, 1, 18, 1));
          }
          if (typeof snap.scenePad === 'number') {
            joinedRoom.state.scenePad = Math.round(clampNumber(snap.scenePad, 1, 8, 1));
          }
          joinedRoom.state.updatedAt = Date.now();
          broadcastExcept(joinedRoom, clientId, { type: 'state:snapshot', state: joinedRoom.state }, ['mobile']);
        }
        return;
      }

      if (type === 'eq32:update') {
        const band = Math.round(clampNumber(msg.band, 0, 31, -1));
        if (band < 0) return;
        const gain = clampNumber(msg.gain, -20, 20, 0);
        joinedRoom.state.eq32[band] = gain;
        joinedRoom.state.updatedAt = Date.now();
        broadcastExcept(joinedRoom, clientId, {
          type: 'eq32:update',
          band,
          gain,
          fromRole: joinedClient.role,
          ts: joinedRoom.state.updatedAt,
        });
        return;
      }

      if (type === 'strip:update') {
        const stripId = String(msg.id || '').slice(0, 24);
        const patch = msg.patch as Partial<StripSyncState> | undefined;
        if (!stripId || !patch || typeof patch !== 'object') return;
        const prev = joinedRoom.state.strips[stripId] || { db: -6, mute: false, solo: false };
        const cleanPatch: Partial<StripSyncState> = {};
        if (patch.db !== undefined) cleanPatch.db = clampNumber(patch.db, -60, 10, prev.db);
        if (typeof patch.mute === 'boolean') cleanPatch.mute = patch.mute;
        if (typeof patch.solo === 'boolean') cleanPatch.solo = patch.solo;
        if (typeof patch.name === 'string') cleanPatch.name = patch.name.slice(0, 24);
        if (typeof patch.color === 'string') cleanPatch.color = patch.color.slice(0, 24);
        if (typeof patch.label === 'string') cleanPatch.label = patch.label.slice(0, 16);

        joinedRoom.state.strips[stripId] = { ...prev, ...cleanPatch };
        joinedRoom.state.updatedAt = Date.now();
        sendOscStripUpdate(joinedRoom.id, stripId, cleanPatch);
        broadcastExcept(
          joinedRoom,
          clientId,
          { type: 'strip:update', id: stripId, patch: cleanPatch, fromRole: joinedClient.role, ts: joinedRoom.state.updatedAt },
          ['console', 'mobile']
        );
        return;
      }

      if (type === 'master:update') {
        const patch = msg.patch as Partial<MasterSyncState> | undefined;
        if (!patch || typeof patch !== 'object') return;
        const cleanPatch: Partial<MasterSyncState> = {};
        if (patch.fader !== undefined) {
          cleanPatch.fader = clampNumber(patch.fader, 0, 100, joinedRoom.state.master.fader);
        }
        if (typeof patch.mute === 'boolean') cleanPatch.mute = patch.mute;
        if (typeof patch.solo === 'boolean') cleanPatch.solo = patch.solo;
        joinedRoom.state.master = { ...joinedRoom.state.master, ...cleanPatch };
        joinedRoom.state.updatedAt = Date.now();
        if (cleanPatch.fader !== undefined) {
          sendOscStripUpdate(joinedRoom.id, 'main', { db: cleanPatch.fader * 0.7 - 60 });
        }
        broadcastExcept(
          joinedRoom,
          clientId,
          { type: 'master:update', patch: cleanPatch, fromRole: joinedClient.role, ts: joinedRoom.state.updatedAt },
          ['console', 'mobile']
        );
        return;
      }

      if (type === 'channel:select') {
        const ch = Math.round(clampNumber(msg.ch, 1, 18, joinedRoom.state.selectedCh));
        joinedRoom.state.selectedCh = ch;
        joinedRoom.state.updatedAt = Date.now();
        broadcastExcept(joinedRoom, clientId, { type: 'channel:select', ch, fromRole: joinedClient.role }, ['console', 'mobile']);
        return;
      }

      if (type === 'scene:recall') {
        const pad = Math.round(clampNumber(msg.pad, 1, 8, joinedRoom.state.scenePad));
        joinedRoom.state.scenePad = pad;
        joinedRoom.state.updatedAt = Date.now();
        broadcastExcept(joinedRoom, clientId, { type: 'scene:recall', pad, fromRole: joinedClient.role }, ['console', 'mobile']);
        return;
      }

      if (type === 'pin:regenerate' && joinedClient.role === 'console') {
        const scope = String(msg.scope || 'foh');
        if (scope === 'monitor') {
          let nextMon = generatePin();
          while (nextMon === joinedRoom.pin) nextMon = generatePin();
          joinedRoom.monPin = nextMon;
          for (const [id, c] of Array.from(joinedRoom.clients.entries())) {
            if (c.role === 'monitor') {
              sendJson(c.ws, { type: 'auth:error', message: 'Mã PIN Monitor đã đổi. Quét lại QR mới.' });
              try { c.ws.close(4001, 'Monitor PIN regenerated'); } catch { /* ignore */ }
              joinedRoom.clients.delete(id);
            }
          }
        } else {
          let nextPin = generatePin();
          while (nextPin === joinedRoom.monPin) nextPin = generatePin();
          joinedRoom.pin = nextPin;
          for (const [id, c] of Array.from(joinedRoom.clients.entries())) {
            if (c.role === 'mobile') {
              sendJson(c.ws, { type: 'auth:error', message: 'Mã PIN FOH đã đổi. Quét lại QR mới.' });
              try { c.ws.close(4001, 'FOH PIN regenerated'); } catch { /* ignore */ }
              joinedRoom.clients.delete(id);
            }
          }
        }
        broadcastPresence(joinedRoom);
        return;
      }
    });

    ws.on('close', () => {
      if (joinedRoom) {
        joinedRoom.clients.delete(clientId);
        broadcastPresence(joinedRoom);
      }
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, host: '0.0.0.0', port: PORT },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`HTNproX Pro server listening on http://0.0.0.0:${PORT} (WS: /ws/sync, OSC UDP bridge ready)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HTNproX server:', err);
  process.exit(1);
});
