export const MEMBERS_KEY = 'htnprox_key_members_v1';
export const SESSION_KEY = 'htnprox_key_session_v1';
export const SESSION_TEMP_KEY = 'htnprox_key_session_temp_v1';
export const REMEMBER_KEY = 'htnprox_key_remember_v1';
export const DEVICE_KEY = 'htnprox_key_device_v1';
export const OFFLINE_KEY = 'htnprox_key_offline_v1';
export const HISTORY_KEY = 'htnprox_key_history_v1';
export const ADMIN_CFG_KEY = 'htnprox_admin_cfg_v1';
export const ADMIN_SESSION_KEY = 'htnprox_admin_session_v1';
export const ADMIN_SESSION_TEMP_KEY = 'htnprox_admin_session_temp_v1';

export const AUTH_CHANGE_EVENT = 'htnprox:auth-changed';

export const DAY_MS = 24 * 60 * 60 * 1000;

export const ADMIN_EMAIL = 'hoangnamamthanh8@gmail.com';

export const BANK_INFO = {
  name: 'SACOMBANK - VietQR / Napas 247',
  holder: 'CAO HOÀNG NAM',
  account: '070948820248',
  amount: '1.000.000đ',
  amountRaw: '1000000',
  email: ADMIN_EMAIL,
  hotline: '0948820248',
  brand: 'HoangNamÂmThanh8',
  qrImage: '/assets/aistudio/vietqr_sacombank.jpg',
} as const;

export interface PlanOption {
  code: string;
  label: string;
  planName: string;
  months: number | null; // null = vĩnh viễn
  days: number;
  plan: 'trial' | 'pro';
  forever?: boolean;
}

export const PLAN_OPTIONS: PlanOption[] = [
  { code: 'TRIAL7', label: '7 ngày (Trial)', planName: 'Dùng thử 7 ngày', months: 0, days: 7, plan: 'trial' },
  { code: 'PRO7D', label: '7 ngày', planName: 'PRO 7 ngày', months: 0, days: 7, plan: 'pro' },
  { code: 'PRO1M', label: '1 tháng', planName: 'PRO 1 tháng', months: 1, days: 0, plan: 'pro' },
  { code: 'PRO6M', label: '6 tháng', planName: 'PRO 6 tháng', months: 6, days: 0, plan: 'pro' },
  { code: 'PRO12', label: '12 tháng', planName: 'PRO 12 tháng', months: 12, days: 0, plan: 'pro' },
  { code: 'PROFOREVER', label: 'Vĩnh viễn', planName: 'PRO Vĩnh viễn', months: null, days: 0, plan: 'pro', forever: true },
];

export const ADMIN_PLAN_OPTIONS: PlanOption[] = PLAN_OPTIONS.filter((p) => p.plan === 'pro');

export interface DemoKeyDef {
  key: string;
  label: string;
  planCode: string;
  months: number | null;
  days: number;
  plan: 'trial' | 'pro';
}

export const DEMO_KEYS: DemoKeyDef[] = [
  { key: 'HTN-PROX-2026-VIP1', label: 'PRO 12 tháng', planCode: 'PRO12', months: 12, days: 0, plan: 'pro' },
  { key: 'HTN-TRIAL-7DAY-2026', label: 'Dùng thử 7 ngày', planCode: 'TRIAL7', months: 0, days: 7, plan: 'trial' },
];

export interface MemberRecord {
  id: string;
  name: string;
  phone: string;
  email: string;
  passHash: string;
  machineCode: string;
  plan: 'trial' | 'pro' | 'expired';
  planCode?: string;
  planLabel: string;
  createdAt: number;
  registeredAt?: number;
  trialExpiresAt?: number | null;
  activatedAt?: number | null;
  expiresAt: number | null; // null = vĩnh viễn
  activeKey?: string;
}

export interface OfflineKeyRecord {
  key: string;
  machineCode: string;
  memberId?: string;
  memberName?: string;
  planCode: string;
  planLabel: string;
  months: number | null;
  days?: number;
  used: boolean;
  usedAt?: number;
  usedBy?: string;
  usedMachineCode?: string;
  createdAt: number;
}

export interface KeyHistoryEntry {
  id: string;
  time: string;
  memberName: string;
  phone?: string;
  kind?: string;
  machineCode: string;
  planLabel: string;
  key: string;
}

export function getRemainingDays(expiresAt: number | null): number | null {
  if (expiresAt === null) return null;
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / DAY_MS));
}

export function getEffectivePlan(
  member: Pick<MemberRecord, 'plan' | 'expiresAt' | 'planCode'> | null
): 'trial' | 'pro' | 'expired' | 'none' {
  if (!member) return 'none';
  if (member.plan === 'expired') return 'expired';
  if (member.planCode === 'PROFOREVER' || member.expiresAt === null) {
    return member.plan === 'trial' ? 'trial' : 'pro';
  }
  if (member.expiresAt <= Date.now()) return 'expired';
  return member.plan;
}

export function getRevertPatchAfterRevoke(member: MemberRecord): Partial<MemberRecord> {
  const now = Date.now();
  const trialExp = member.trialExpiresAt ?? null;
  if (trialExp && trialExp > now) {
    return {
      plan: 'trial',
      planCode: 'TRIAL7',
      planLabel: 'Dùng thử 7 ngày',
      expiresAt: trialExp,
      activatedAt: member.registeredAt ?? member.createdAt,
      activeKey: undefined,
    };
  }
  return {
    plan: 'expired',
    planCode: 'EXPIRED',
    planLabel: 'Đã thu hồi',
    expiresAt: now - 1000,
    activeKey: undefined,
  };
}

export function formatKeySmart(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
  let groups = [4, 4, 4, 4];
  if (clean.startsWith('HTNTRIAL')) groups = [3, 5, 4, 4];
  else if (clean.startsWith('HTNPROX')) groups = [3, 4, 4, 4];
  else if (clean.startsWith('HTN')) groups = [3, 4, 4, 4];
  const out: string[] = [];
  let cursor = 0;
  for (const size of groups) {
    if (cursor >= clean.length) break;
    out.push(clean.slice(cursor, cursor + size));
    cursor += size;
  }
  return out.join('-');
}

export function isValidKeyLength(raw: string): boolean {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length >= 12 && clean.length <= 16;
}

export function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function genCode(len = 4): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function genOfflineKey(): string {
  return `HTN-${genCode(4)}-${genCode(4)}-${genCode(4)}`;
}

export function isValidMachineCode(code: string): boolean {
  const trimmed = code.trim().toUpperCase();
  return trimmed === '*' || /^HTN-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(trimmed);
}

export function getOrCreateMachineCode(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing && /^HTN-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(existing)) return existing;
    const code = `HTN-${genCode(4)}-${genCode(4)}`;
    localStorage.setItem(DEVICE_KEY, code);
    return code;
  } catch {
    return 'HTN-DEMO-2026';
  }
}

export function computeExpiry(months: number | null, days = 0): number | null {
  if (months === null) return null;
  if (days > 0) return Date.now() + days * DAY_MS;
  if (months === 0) return Date.now() + 7 * DAY_MS;
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.getTime();
}

export function computeExtendExpiry(
  currentExpiresAt: number | null,
  months: number | null,
  days = 0
): number | null {
  if (months === null) return null;
  const now = Date.now();
  const baseMs = currentExpiresAt !== null && currentExpiresAt > now ? currentExpiresAt : now;
  if (days > 0) return baseMs + days * DAY_MS;
  if (months === 0) return baseMs + 7 * DAY_MS;
  const d = new Date(baseMs);
  d.setMonth(d.getMonth() + months);
  return d.getTime();
}

export function formatDateVi(ts: number | null | undefined): string {
  if (ts === null || ts === undefined) return 'Vĩnh viễn';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN');
}

export function nowTimeStr(): string {
  const d = new Date();
  return `${d.toLocaleDateString('vi-VN')} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function loadMembers(): MemberRecord[] {
  return loadJson<MemberRecord[]>(MEMBERS_KEY, []);
}

export function saveMembers(members: MemberRecord[]): void {
  saveJson(MEMBERS_KEY, members);
}

export function loadOfflineKeys(): OfflineKeyRecord[] {
  return loadJson<OfflineKeyRecord[]>(OFFLINE_KEY, []);
}

export function saveOfflineKeys(keys: OfflineKeyRecord[]): void {
  saveJson(OFFLINE_KEY, keys);
}

export function loadHistory(): KeyHistoryEntry[] {
  return loadJson<KeyHistoryEntry[]>(HISTORY_KEY, []);
}

export function saveHistory(entries: KeyHistoryEntry[]): void {
  saveJson(HISTORY_KEY, entries);
}

export function notifyAuthChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT));
  }
}

export function getSavedSessionId(): string | null {
  try {
    const remembered = localStorage.getItem(SESSION_KEY);
    if (remembered) return remembered;
  } catch {
    // ignore
  }
  try {
    return sessionStorage.getItem(SESSION_TEMP_KEY);
  } catch {
    return null;
  }
}

export function isSessionRemembered(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) === '1' && Boolean(localStorage.getItem(SESSION_KEY));
  } catch {
    return false;
  }
}

export function persistSession(memberId: string, remember: boolean): void {
  try {
    if (remember) {
      localStorage.setItem(SESSION_KEY, memberId);
      localStorage.setItem(REMEMBER_KEY, '1');
      sessionStorage.removeItem(SESSION_TEMP_KEY);
    } else {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(REMEMBER_KEY);
      sessionStorage.setItem(SESSION_TEMP_KEY, memberId);
    }
  } catch {
    // ignore storage errors
  }
  notifyAuthChange();
}

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(REMEMBER_KEY);
    sessionStorage.removeItem(SESSION_TEMP_KEY);
  } catch {
    // ignore
  }
  clearAdminSession();
}

export function getAdminPassHash(): string | null {
  const cfg = loadJson<{ passHash?: string } | null>(ADMIN_CFG_KEY, null);
  return cfg?.passHash ?? null;
}

export function setAdminPassHash(hash: string): void {
  saveJson(ADMIN_CFG_KEY, { passHash: hash, email: ADMIN_EMAIL, updatedAt: Date.now() });
}

export function isAdminSession(): boolean {
  try {
    if (localStorage.getItem(ADMIN_SESSION_KEY) === '1') return true;
  } catch {
    // ignore
  }
  try {
    return sessionStorage.getItem(ADMIN_SESSION_TEMP_KEY) === '1';
  } catch {
    return false;
  }
}

export function setAdminSession(active: boolean, remember = true): void {
  try {
    if (active) {
      if (remember) {
        localStorage.setItem(ADMIN_SESSION_KEY, '1');
        sessionStorage.removeItem(ADMIN_SESSION_TEMP_KEY);
      } else {
        localStorage.removeItem(ADMIN_SESSION_KEY);
        sessionStorage.setItem(ADMIN_SESSION_TEMP_KEY, '1');
      }
    } else {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      sessionStorage.removeItem(ADMIN_SESSION_TEMP_KEY);
    }
  } catch {
    // ignore
  }
  notifyAuthChange();
}

export function clearAdminSession(): void {
  try {
    localStorage.removeItem(ADMIN_SESSION_KEY);
    sessionStorage.removeItem(ADMIN_SESSION_TEMP_KEY);
  } catch {
    // ignore
  }
  notifyAuthChange();
}

export function buildAdminMemberRecord(machineCode: string): MemberRecord {
  return {
    id: 'admin-owner',
    name: 'ADMIN (Chủ sở hữu)',
    phone: BANK_INFO.hotline,
    email: ADMIN_EMAIL,
    passHash: '',
    machineCode,
    plan: 'pro',
    planCode: 'PROFOREVER',
    planLabel: 'ADMIN - PRO VĨNH VIỄN',
    createdAt: Date.now(),
    activatedAt: Date.now(),
    expiresAt: null,
  };
}

export function getActiveMember(): MemberRecord | null {
  const sessionId = getSavedSessionId();
  if (sessionId) {
    const members = loadMembers();
    const found = members.find((m) => m.id === sessionId) ?? null;
    if (found) return found;
  }
  if (isAdminSession()) {
    return buildAdminMemberRecord(getOrCreateMachineCode());
  }
  return null;
}

export interface ActivateKeyResult {
  ok: boolean;
  message: string;
  canonicalKey?: string;
  member?: MemberRecord;
  planLabel?: string;
  planType?: 'trial' | 'pro';
  expiresAt?: number | null;
}

export function validateAndActivateKey(
  rawKey: string,
  machineCode: string,
  currentMember: MemberRecord | null
): ActivateKeyResult {
  const formatted = formatKeySmart(rawKey);
  const clean = formatted.replace(/[^A-Z0-9]/g, '');
  if (!isValidKeyLength(clean)) {
    return {
      ok: false,
      message: 'Key không đúng định dạng (vd: HTN-PROX-2026-VIP1, HTN-XXXX-XXXX-XXXX hoặc XXXX-XXXX-XXXX-XXXX).',
    };
  }

  const demo = DEMO_KEYS.find((k) => k.key === formatted || k.key.replace(/[^A-Z0-9]/g, '') === clean);
  const offlineKeys = loadOfflineKeys();
  const offline = offlineKeys.find((k) => k.key === formatted || k.key.replace(/[^A-Z0-9]/g, '') === clean);

  if (!demo && !offline) {
    return {
      ok: false,
      message: 'Key không tồn tại hoặc không hợp lệ. Vui lòng kiểm tra lại hoặc liên hệ HoangNamÂmThanh8.',
    };
  }

  if (offline) {
    if (offline.used) {
      const usedWhere = offline.usedMachineCode ? ` trên máy ${offline.usedMachineCode}` : '';
      const usedWho = offline.usedBy ? ` (${offline.usedBy})` : '';
      const usedWhen = offline.usedAt ? ` lúc ${formatDateVi(offline.usedAt)}` : '';
      return {
        ok: false,
        message: `Key offline này đã được sử dụng${usedWhere}${usedWho}${usedWhen}. Mỗi key chỉ dùng 1 lần.`,
      };
    }
    if (offline.machineCode && offline.machineCode !== '*' && offline.machineCode !== machineCode) {
      return {
        ok: false,
        message: `Key này chỉ dành cho mã máy ${offline.machineCode} (máy hiện tại: ${machineCode}).`,
      };
    }
  }

  const now = Date.now();
  const canonicalKey = demo ? demo.key : offline!.key;
  const planCode = demo ? demo.planCode : offline!.planCode;
  const planLabel = demo ? demo.label : offline!.planLabel;
  const planType: 'trial' | 'pro' = demo
    ? demo.plan
    : offline!.planCode === 'TRIAL7' || (offline!.months === 0 && !offline!.planCode.startsWith('PRO'))
      ? 'trial'
      : 'pro';
  const expiresAt = computeExpiry(
    demo ? demo.months : offline!.months,
    demo ? demo.days : offline!.days ?? (offline!.months === 0 ? 7 : 0)
  );

  if (offline) {
    const nextOffline = offlineKeys.map((k) =>
      k.key === canonicalKey
        ? {
            ...k,
            used: true,
            usedAt: now,
            usedBy: currentMember?.name ?? machineCode,
            usedMachineCode: machineCode,
          }
        : k
    );
    saveOfflineKeys(nextOffline);
  }

  const members = loadMembers();
  let updatedMember: MemberRecord;
  const activeName = currentMember?.name ?? 'Người dùng HTNproX';

  if (currentMember && currentMember.id !== 'admin-owner') {
    updatedMember = {
      ...currentMember,
      plan: planType,
      planCode,
      planLabel,
      expiresAt,
      activatedAt: now,
      activeKey: canonicalKey,
      ...(planType === 'trial' ? { trialExpiresAt: expiresAt } : {}),
    };
    const nextMembers = members.map((m) => (m.id === currentMember.id ? updatedMember : m));
    saveMembers(nextMembers);
  } else {
    updatedMember = {
      id: `mem-${now}`,
      name: activeName,
      phone: BANK_INFO.hotline,
      email: `device-${machineCode.toLowerCase()}@local`,
      passHash: simpleHash(machineCode),
      machineCode,
      plan: planType,
      planCode,
      planLabel,
      createdAt: now,
      registeredAt: now,
      trialExpiresAt: planType === 'trial' ? expiresAt : null,
      activatedAt: now,
      expiresAt,
      activeKey: canonicalKey,
    };
    saveMembers([updatedMember, ...members]);
    persistSession(updatedMember.id, true);
  }

  const history = loadHistory();
  saveHistory([
    {
      id: `act-${now}`,
      time: nowTimeStr(),
      memberName: updatedMember.name,
      phone: updatedMember.phone,
      kind: 'Nhập key offline',
      machineCode,
      planLabel,
      key: canonicalKey,
    },
    ...history.slice(0, 99),
  ]);

  notifyAuthChange();

  return {
    ok: true,
    message: `Kích hoạt thành công gói ${planLabel}!`,
    canonicalKey,
    member: updatedMember,
    planLabel,
    planType,
    expiresAt,
  };
}
