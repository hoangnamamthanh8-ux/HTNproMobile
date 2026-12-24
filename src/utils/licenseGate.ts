export interface LicenseStatus {
  unlocked: boolean;
  isAdmin: boolean;
  memberName: string | null;
  planLabel: string | null;
  reason: 'ok' | 'unregistered' | 'expired' | 'locked' | 'no_plan';
}

interface StoredRecord<T> {
  id?: string;
  value?: T;
}

interface SessionValue {
  currentMemberId?: string | null;
  adminLoggedIn?: boolean;
}

interface MemberValue {
  name?: string;
  plan?: string | null;
  planCode?: string | null;
  expiresAt?: string | null;
  locked?: boolean;
}

const SESSION_KEY = 'htnprox_rec_key:htn_session';
const MEMBERS_KEY = 'htnprox_rec_key:htn_members';

function readCollection<T>(key: string): StoredRecord<T>[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getLicenseStatus(): LicenseStatus {
  const sessions = readCollection<SessionValue>(SESSION_KEY);
  const members = readCollection<MemberValue>(MEMBERS_KEY);
  const session = sessions[0]?.value;

  if (!session) {
    return { unlocked: false, isAdmin: false, memberName: null, planLabel: null, reason: 'unregistered' };
  }

  if (session.adminLoggedIn) {
    return { unlocked: true, isAdmin: true, memberName: 'Admin', planLabel: 'Admin', reason: 'ok' };
  }

  const memberId = session.currentMemberId || null;
  if (!memberId) {
    return { unlocked: false, isAdmin: false, memberName: null, planLabel: null, reason: 'unregistered' };
  }

  const memberRec = members.find((m) => m.id === memberId);
  const member = memberRec?.value;
  if (!member) {
    return { unlocked: false, isAdmin: false, memberName: null, planLabel: null, reason: 'unregistered' };
  }

  if (member.locked) {
    return {
      unlocked: false,
      isAdmin: false,
      memberName: member.name || null,
      planLabel: member.plan || null,
      reason: 'locked',
    };
  }

  if (!member.plan || !member.expiresAt) {
    return {
      unlocked: false,
      isAdmin: false,
      memberName: member.name || null,
      planLabel: null,
      reason: 'no_plan',
    };
  }

  const expTime = new Date(member.expiresAt).getTime();
  if (!Number.isFinite(expTime) || expTime <= Date.now()) {
    return {
      unlocked: false,
      isAdmin: false,
      memberName: member.name || null,
      planLabel: member.plan || null,
      reason: 'expired',
    };
  }

  return {
    unlocked: true,
    isAdmin: false,
    memberName: member.name || null,
    planLabel: member.plan || null,
    reason: 'ok',
  };
}
