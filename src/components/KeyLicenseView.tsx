import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Cpu,
  Crown,
  Download,
  History,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  QrCode,
  Shield,
  Trash2,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  ADMIN_PLAN_OPTIONS,
  AUTH_CHANGE_EVENT,
  BANK_INFO,
  DEMO_KEYS,
  KeyHistoryEntry,
  MemberRecord,
  OfflineKeyRecord,
  clearAdminSession,
  clearSession,
  computeExpiry,
  computeExtendExpiry,
  copyToClipboard,
  formatDateVi,
  formatKeySmart,
  genOfflineKey,
  getAdminPassHash,
  getEffectivePlan,
  getOrCreateMachineCode,
  getRemainingDays,
  getRevertPatchAfterRevoke,
  getSavedSessionId,
  isAdminSession,
  isValidMachineCode,
  loadHistory,
  loadMembers,
  loadOfflineKeys,
  nowTimeStr,
  persistSession,
  saveHistory,
  saveMembers,
  saveOfflineKeys,
  setAdminPassHash,
  setAdminSession,
  simpleHash,
  validateAndActivateKey,
} from '../utils/memberAuth';

interface KeyLicenseViewProps {
  lowSpec: boolean;
  onToggleLowSpec: () => void;
  onNotify: (msg: string) => void;
  onStatusChange?: (label: string) => void;
}

type MainTab = 'register' | 'login' | 'activate' | 'admin';
type AdminTab = 'stats' | 'members' | 'generate' | 'history';

export const KeyLicenseView = React.memo(function KeyLicenseView({
  lowSpec,
  onToggleLowSpec,
  onNotify,
  onStatusChange,
}: KeyLicenseViewProps) {
  const [machineCode] = useState<string>(() => getOrCreateMachineCode());
  const [members, setMembers] = useState<MemberRecord[]>(() => loadMembers());
  const [sessionId, setSessionIdState] = useState<string | null>(() => getSavedSessionId());
  const [adminActive, setAdminActive] = useState<boolean>(() => isAdminSession());
  const [offlineKeys, setOfflineKeys] = useState<OfflineKeyRecord[]>(() => loadOfflineKeys());
  const [history, setHistory] = useState<KeyHistoryEntry[]>(() => loadHistory());

  const [tab, setTab] = useState<MainTab>(() => (isAdminSession() ? 'admin' : 'activate'));
  const [adminTab, setAdminTab] = useState<AdminTab>('stats');

  // Register form
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPass, setRegPass] = useState('');
  const [regPass2, setRegPass2] = useState('');
  const [regAgree, setRegAgree] = useState(true);

  // Login / reset form
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotPass, setForgotPass] = useState('');

  // Activation form
  const [keyInput, setKeyInput] = useState('');
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [transferConfirmed, setTransferConfirmed] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Admin states
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState<'all' | 'trial' | 'pro' | 'expired'>('all');
  const [genMode, setGenMode] = useState<'member' | 'manual'>('member');
  const [genMemberId, setGenMemberId] = useState('');
  const [genManualName, setGenManualName] = useState('');
  const [genManualCode, setGenManualCode] = useState(machineCode);
  const [genPlanCode, setGenPlanCode] = useState('PRO12');
  const [genBatchCount, setGenBatchCount] = useState(1);
  const [extendPlanCode, setExtendPlanCode] = useState('PRO12');
  const [lastGeneratedKey, setLastGeneratedKey] = useState<OfflineKeyRecord | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ type: 'revoke' | 'delete'; id: string } | null>(null);

  // Admin password protection (shared with MemberAuthGate — owner sets on first use)
  const [adminPassHash, setAdminPassHashState] = useState<string | null>(() => getAdminPassHash());
  const [adminUnlocked, setAdminUnlocked] = useState<boolean>(() => isAdminSession());
  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminPinConfirm, setAdminPinConfirm] = useState('');

  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const setSessionId = (nextId: string | null) => {
    setSessionIdState(nextId);
    if (nextId) persistSession(nextId, true);
    else clearSession();
  };

  useEffect(() => {
    const syncExternal = () => {
      setMembers(loadMembers());
      setSessionIdState(getSavedSessionId());
      setOfflineKeys(loadOfflineKeys());
      setHistory(loadHistory());
      const adm = isAdminSession();
      setAdminActive(adm);
      if (adm) setAdminUnlocked(true);
      setAdminPassHashState(getAdminPassHash());
    };
    window.addEventListener(AUTH_CHANGE_EVENT, syncExternal);
    window.addEventListener('storage', syncExternal);
    return () => {
      window.removeEventListener(AUTH_CHANGE_EVENT, syncExternal);
      window.removeEventListener('storage', syncExternal);
    };
  }, []);

  const currentMember = useMemo(
    () => members.find((m) => m.id === sessionId) ?? null,
    [members, sessionId]
  );

  const effectivePlan = useMemo(() => {
    if (adminActive) return 'pro' as const;
    return getEffectivePlan(currentMember);
  }, [adminActive, currentMember]);

  const remainingDays = useMemo(
    () => (currentMember && !adminActive ? getRemainingDays(currentMember.expiresAt) : null),
    [adminActive, currentMember]
  );

  useEffect(() => {
    if (!onStatusChange) return;
    if (adminActive) onStatusChange('ADMIN');
    else if (effectivePlan === 'pro') onStatusChange('PRO');
    else if (effectivePlan === 'trial') onStatusChange('TRIAL');
    else if (effectivePlan === 'expired') onStatusChange('HẾT HẠN');
    else onStatusChange('KEY');
  }, [adminActive, effectivePlan, onStatusChange]);

  const pushHistory = (entry: Omit<KeyHistoryEntry, 'id' | 'time'>) => {
    const next: KeyHistoryEntry[] = [
      { id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, time: nowTimeStr(), ...entry },
      ...loadHistory().slice(0, 99),
    ];
    saveHistory(next);
    setHistory(next);
  };

  const commitMembers = (updater: (prev: MemberRecord[]) => MemberRecord[]) => {
    const next = updater(loadMembers());
    saveMembers(next);
    setMembers(next);
  };

  const commitOfflineKeys = (updater: (prev: OfflineKeyRecord[]) => OfflineKeyRecord[]) => {
    const next = updater(loadOfflineKeys());
    saveOfflineKeys(next);
    setOfflineKeys(next);
  };

  const copyText = async (id: string, text: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setFeedback({ kind: 'ok', text: `Đã sao chép ${label}` });
      onNotify(`Đã sao chép ${label}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    } else {
      setFeedback({ kind: 'err', text: `Không thể sao chép ${label}, hãy copy thủ công.` });
    }
  };

  const handlePasteKey = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      const formatted = formatKeySmart(txt);
      if (formatted) {
        setKeyInput(formatted);
        setFeedback({ kind: 'ok', text: 'Đã dán mã key từ bộ nhớ tạm.' });
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Trình duyệt chặn đọc clipboard. Hãy nhấn Ctrl+V.' });
    }
  };

  const transferNote = `HTNPROX ${machineCode} ${currentMember?.phone ?? 'SDT'}`;
  const mailBody = `Yêu cầu kích hoạt HTNproX\nHọ tên: ${currentMember?.name ?? ''}\nSĐT: ${currentMember?.phone ?? ''}\nEmail: ${currentMember?.email ?? ''}\nMã máy: ${machineCode}\nNội dung CK: ${transferNote}`;
  const mailtoHref = `mailto:${BANK_INFO.email}?subject=${encodeURIComponent(
    `Kich hoat HTNproX - ${machineCode}`
  )}&body=${encodeURIComponent(mailBody)}`;

  const workflowDone = [
    members.length > 0,
    Boolean(currentMember) || adminActive,
    transferConfirmed || effectivePlan === 'pro',
    effectivePlan === 'pro' || Boolean(currentMember?.activeKey),
  ];
  const completedSteps = workflowDone.filter(Boolean).length;

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    const name = regName.trim();
    const phone = regPhone.trim();
    const email = regEmail.trim().toLowerCase();
    if (name.length < 2) return setFeedback({ kind: 'err', text: 'Họ tên tối thiểu 2 ký tự.' });
    if (!/^0\d{9}$/.test(phone)) return setFeedback({ kind: 'err', text: 'SĐT phải gồm 10 số và bắt đầu bằng số 0.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setFeedback({ kind: 'err', text: 'Email không hợp lệ.' });
    if (regPass.length < 6) return setFeedback({ kind: 'err', text: 'Mật khẩu tối thiểu 6 ký tự.' });
    if (regPass !== regPass2) return setFeedback({ kind: 'err', text: 'Mật khẩu nhập lại chưa khớp.' });
    if (!regAgree) return setFeedback({ kind: 'err', text: 'Vui lòng đồng ý điều khoản sử dụng thử.' });
    if (members.some((m) => m.email.toLowerCase() === email || m.phone === phone)) {
      return setFeedback({ kind: 'err', text: 'Email hoặc SĐT đã được đăng ký.' });
    }
    const now = Date.now();
    const trialExp = computeExpiry(0, 7);
    const created: MemberRecord = {
      id: `mem-${now}`,
      name,
      phone,
      email,
      passHash: simpleHash(regPass),
      machineCode,
      plan: 'trial',
      planCode: 'TRIAL7',
      planLabel: 'Dùng thử 7 ngày',
      createdAt: now,
      registeredAt: now,
      trialExpiresAt: trialExp,
      activatedAt: now,
      expiresAt: trialExp,
    };
    commitMembers((prev) => [created, ...prev]);
    setSessionId(created.id);
    setTab('activate');
    setRegPass('');
    setRegPass2('');
    setFeedback({ kind: 'ok', text: 'Đăng ký thành công! Bạn đã được cấp gói Dùng thử 7 ngày.' });
    onNotify('Đăng ký thành công - Dùng thử 7 ngày');
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const q = loginId.trim().toLowerCase();
    if (q === ADMIN_EMAIL.toLowerCase() && !forgotMode) {
      if (adminPassHash && simpleHash(loginPass) === adminPassHash) {
        setAdminSession(true, true);
        setAdminActive(true);
        setAdminUnlocked(true);
        setTab('admin');
        setLoginPass('');
        setFeedback({ kind: 'ok', text: 'Đăng nhập ADMIN thành công - PRO VĨNH VIỄN.' });
        onNotify('Đã mở quyền ADMIN');
        return;
      }
      setTab('admin');
      return setFeedback({ kind: 'err', text: 'Vui lòng mở khóa mật khẩu Admin ở tab Admin.' });
    }

    const member = members.find((m) => m.email.toLowerCase() === q || m.phone === q);
    if (!member) return setFeedback({ kind: 'err', text: 'Không tìm thấy tài khoản với Email/SĐT này.' });
    if (forgotMode) {
      if (forgotPass.length < 6) return setFeedback({ kind: 'err', text: 'Mật khẩu mới tối thiểu 6 ký tự.' });
      commitMembers((prev) => prev.map((m) => (m.id === member.id ? { ...m, passHash: simpleHash(forgotPass) } : m)));
      setForgotMode(false);
      setForgotPass('');
      setFeedback({ kind: 'ok', text: 'Đã đặt lại mật khẩu cục bộ thành công.' });
      return;
    }
    if (member.passHash !== simpleHash(loginPass)) {
      return setFeedback({ kind: 'err', text: 'Mật khẩu không đúng.' });
    }
    setSessionId(member.id);
    setTab('activate');
    setLoginPass('');
    setFeedback({ kind: 'ok', text: `Đăng nhập thành công. Xin chào ${member.name}!` });
    onNotify(`Chào mừng ${member.name}`);
  };

  const handleActivateKey = (rawKey: string) => {
    const res = validateAndActivateKey(rawKey, machineCode, currentMember);
    if (!res.ok) {
      return setFeedback({ kind: 'err', text: res.message });
    }
    setMembers(loadMembers());
    setOfflineKeys(loadOfflineKeys());
    setHistory(loadHistory());
    setSessionIdState(getSavedSessionId());
    setKeyInput(res.canonicalKey ?? rawKey);
    setFeedback({ kind: 'ok', text: res.message });
    onNotify(`Đã kích hoạt ${res.planLabel}`);
  };

  const handleDeactivate = () => {
    if (!currentMember) return;
    const patch = getRevertPatchAfterRevoke(currentMember);
    commitMembers((prev) => prev.map((m) => (m.id === currentMember.id ? { ...m, ...patch } : m)));
    pushHistory({
      memberName: currentMember.name,
      phone: currentMember.phone,
      kind: 'Thu hồi kích hoạt',
      machineCode: currentMember.machineCode,
      planLabel: patch.planLabel ?? 'Đã hủy',
      key: currentMember.activeKey ?? '—',
    });
    setConfirmDeactivate(false);
    setFeedback({
      kind: 'ok',
      text:
        patch.plan === 'trial'
          ? 'Đã hủy gói PRO. Tài khoản quay về Dùng thử 7 ngày còn hạn.'
          : 'Đã hủy kích hoạt trên thiết bị này.',
    });
  };

  const handleGenerateKey = (activateNow: boolean) => {
    const plan = ADMIN_PLAN_OPTIONS.find((p) => p.code === genPlanCode) ?? ADMIN_PLAN_OPTIONS[3];
    const targetMember = genMode === 'member' ? members.find((m) => m.id === genMemberId) : undefined;
    if (genMode === 'member' && !targetMember && !activateNow) {
      return setFeedback({ kind: 'err', text: 'Vui lòng chọn thành viên hoặc chuyển sang chế độ Nhập tay.' });
    }
    const rawCode = targetMember?.machineCode ?? genManualCode.trim().toUpperCase();
    const resolvedCode = activateNow && !rawCode ? machineCode : rawCode;
    if (genMode === 'manual' && resolvedCode && !isValidMachineCode(resolvedCode)) {
      return setFeedback({
        kind: 'err',
        text: 'Mã máy không hợp lệ (định dạng chuẩn: HTN-XXXX-XXXX hoặc *).',
      });
    }
    const code = resolvedCode || machineCode;
    const count = activateNow ? 1 : Math.max(1, Math.min(10, Math.round(genBatchCount)));
    const createdBatch: OfflineKeyRecord[] = [];
    const historyBatch: KeyHistoryEntry[] = [];
    const now = Date.now();
    const displayName = targetMember?.name ?? (genManualName.trim() || 'Khách lẻ');

    for (let i = 0; i < count; i++) {
      const newKey = genOfflineKey();
      const willActivate = activateNow && (code === machineCode || code === '*');
      createdBatch.push({
        key: newKey,
        machineCode: count > 1 && genMode === 'manual' && !genManualCode.trim() ? '*' : code,
        memberId: targetMember?.id,
        memberName: displayName,
        planCode: plan.code,
        planLabel: plan.planName,
        months: plan.months,
        days: plan.days,
        used: willActivate,
        usedAt: willActivate ? now : undefined,
        usedBy: willActivate ? displayName : undefined,
        usedMachineCode: willActivate ? machineCode : undefined,
        createdAt: now + i,
      });
      historyBatch.push({
        id: `hist-${now}-${i}`,
        time: nowTimeStr(),
        memberName: displayName,
        phone: targetMember?.phone,
        kind: willActivate ? 'Kích hoạt trực tiếp' : 'Tạo key offline',
        machineCode: code,
        planLabel: plan.planName,
        key: newKey,
      });
    }

    const firstRec = createdBatch[0];
    commitOfflineKeys((prev) => [...createdBatch, ...prev]);
    const nextHistory = [...historyBatch, ...loadHistory()].slice(0, 100);
    saveHistory(nextHistory);
    setHistory(nextHistory);
    setLastGeneratedKey(firstRec);

    if (activateNow && (code === machineCode || code === '*')) {
      const expiresAt = computeExpiry(plan.months, plan.days);
      if (targetMember) {
        commitMembers((prev) =>
          prev.map((m) =>
            m.id === targetMember.id
              ? {
                  ...m,
                  plan: plan.plan,
                  planCode: plan.code,
                  planLabel: plan.planName,
                  expiresAt,
                  activatedAt: now,
                  activeKey: firstRec.key,
                }
              : m
          )
        );
        setSessionId(targetMember.id);
      } else {
        const direct: MemberRecord = {
          id: `mem-${now}`,
          name: genManualName.trim() || 'Khách kích hoạt trực tiếp',
          phone: BANK_INFO.hotline,
          email: `key-${now}@local`,
          passHash: simpleHash(firstRec.key),
          machineCode,
          plan: plan.plan,
          planCode: plan.code,
          planLabel: plan.planName,
          createdAt: now,
          registeredAt: now,
          trialExpiresAt: null,
          activatedAt: now,
          expiresAt,
          activeKey: firstRec.key,
        };
        commitMembers((prev) => [direct, ...prev]);
        setSessionId(direct.id);
      }
      setFeedback({ kind: 'ok', text: `Đã tạo và kích hoạt trực tiếp gói ${plan.planName} trên máy này!` });
      onNotify(`Đã kích hoạt ${plan.planName}`);
    } else {
      setFeedback({
        kind: 'ok',
        text:
          count > 1
            ? `Đã tạo lô ${count} key offline (${plan.planName})!`
            : `Đã tạo key offline ${firstRec.key} cho mã máy ${code}.`,
      });
      onNotify(count > 1 ? `Đã tạo ${count} key offline` : 'Đã tạo key offline mới');
    }
  };

  const handleExportHistoryJson = () => {
    const payload = JSON.stringify({ exportedAt: nowTimeStr(), members, offlineKeys, history }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'htnprox-keys-history.json';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Đã xuất file htnprox-keys-history.json');
  };

  const handleAdminUnlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPassHash) {
      if (adminPinInput.length < 6) {
        setFeedback({ kind: 'err', text: 'Mật khẩu quản trị tối thiểu 6 ký tự.' });
        return;
      }
      if (adminPinInput !== adminPinConfirm) {
        setFeedback({ kind: 'err', text: 'Mật khẩu xác nhận chưa khớp.' });
        return;
      }
      const hash = simpleHash(adminPinInput);
      setAdminPassHash(hash);
      setAdminPassHashState(hash);
      setAdminSession(true, true);
      setAdminActive(true);
      setAdminUnlocked(true);
      setAdminPinInput('');
      setAdminPinConfirm('');
      setFeedback({ kind: 'ok', text: 'Đã thiết lập mật khẩu Admin và mở quyền PRO VĨNH VIỄN.' });
      return;
    }
    if (simpleHash(adminPinInput) !== adminPassHash) {
      setFeedback({ kind: 'err', text: 'Mật khẩu quản trị không đúng.' });
      return;
    }
    setAdminSession(true, true);
    setAdminActive(true);
    setAdminUnlocked(true);
    setAdminPinInput('');
    setFeedback({ kind: 'ok', text: 'Đã mở khóa bảng Quản trị Admin (PRO VĨNH VIỄN).' });
  };

  const stats = useMemo(() => {
    let trial = 0;
    let pro = 0;
    let expired = 0;
    members.forEach((m) => {
      const st = getEffectivePlan(m);
      if (st === 'expired') expired++;
      else if (st === 'pro') pro++;
      else trial++;
    });
    return { total: members.length, trial, pro, expired, unusedKeys: offlineKeys.filter((k) => !k.used).length };
  }, [members, offlineKeys]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return [...members]
      .sort((a, b) => (b.registeredAt ?? b.createdAt) - (a.registeredAt ?? a.createdAt))
      .filter((m) => {
        const st = getEffectivePlan(m);
        if (memberFilter !== 'all' && st !== memberFilter) return false;
        if (!q) return true;
        return (
          m.name.toLowerCase().includes(q) ||
          m.phone.includes(q) ||
          m.email.toLowerCase().includes(q) ||
          m.machineCode.toLowerCase().includes(q)
        );
      });
  }, [members, memberFilter, memberSearch]);

  const formatMsgForCustomer = (rec: OfflineKeyRecord) =>
    `Key kích hoạt HTNproX (${rec.planLabel})\nMã máy: ${rec.machineCode}\nKey: ${rec.key}\nHướng dẫn: Mở phần mềm → tab Kích hoạt Key → dán mã key trên và nhấn Kích hoạt.\nHỗ trợ: ${BANK_INFO.brand} - ${BANK_INFO.hotline}`;

  return (
    <div className="flex flex-col gap-1.5 min-h-[290px] xl:min-h-[340px] text-slate-100">
      {/* Header + Performance Mode + Tab bar */}
      <div className="sw-panel rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg overflow-hidden ring-1 ring-cyan-300/60 bg-[#0b234a] shrink-0">
            <img
              src="/assets/aistudio/Icon_6950751e.png"
              alt="HTNproX"
              className="w-full h-full object-cover scale-110"
            />
          </div>
          <div>
            <div className="font-display text-xs font-bold tracking-wider text-white flex items-center gap-1.5">
              HTNproX KEY &amp; BẢN QUYỀN
              <span
                className={`px-1.5 py-0.5 rounded text-[8px] font-mono-tech font-bold border ${
                  adminActive
                    ? 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200'
                    : effectivePlan === 'pro'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                      : effectivePlan === 'trial'
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-slate-800 border-slate-600 text-slate-300'
                }`}
              >
                {adminActive
                  ? 'ADMIN - PRO VĨNH VIỄN'
                  : effectivePlan === 'pro'
                    ? 'PRO'
                    : effectivePlan === 'trial'
                      ? 'TRIAL 7D'
                      : effectivePlan === 'expired'
                        ? 'HẾT HẠN'
                        : 'CHƯA KÍCH HOẠT'}
              </span>
            </div>
            <div className="text-[9px] font-mono-tech text-slate-400">
              Mã máy: <span className="text-cyan-300 font-semibold">{machineCode}</span> • Lưu cục bộ trên thiết bị
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleLowSpec}
          className={`px-2.5 py-1 rounded border text-[9.5px] font-semibold flex items-center gap-1.5 cursor-pointer ${
            lowSpec
              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
              : 'bg-[#1e3046] border-slate-700 text-slate-300 hover:border-cyan-400/60'
          }`}
          title="Giảm hiệu ứng blur/shadow và nhịp vẽ đồ thị cho máy cấu hình thấp"
        >
          <Cpu className="w-3.5 h-3.5" />
          Cấu hình thấp: {lowSpec ? 'BẬT (LITE)' : 'TẮT (FULL)'}
        </button>

        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'register' as MainTab, label: 'Đăng ký', icon: UserPlus },
            { id: 'login' as MainTab, label: 'Đăng nhập', icon: KeyRound },
            { id: 'activate' as MainTab, label: 'Kích hoạt Key', icon: Zap },
            { id: 'admin' as MainTab, label: 'Admin', icon: Shield },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setFeedback(null);
                }}
                className={`px-2.5 py-1 rounded text-[9.5px] font-semibold border flex items-center gap-1 cursor-pointer ${
                  tab === t.id
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                    : 'bg-[#0d1620] border-slate-700/80 text-slate-300 hover:border-cyan-500/50'
                }`}
              >
                <Icon className="w-3 h-3" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4-Step Workflow Progress Bar */}
      <div className="sw-panel rounded-md px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[9px]">
        <div className="flex flex-wrap items-center gap-2">
          {[
            '1. Đăng ký (Miễn phí 7 ngày)',
            '2. Đăng nhập',
            '3. Chuyển khoản QR (1.000.000đ)',
            '4. Gửi mail / Nhập key',
          ].map((lbl, i) => (
            <span
              key={lbl}
              className={`px-2 py-0.5 rounded border font-medium ${
                workflowDone[i]
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                  : 'bg-[#0b131c] border-slate-800 text-slate-400'
              }`}
            >
              {workflowDone[i] ? '✓ ' : ''}
              {lbl}
            </span>
          ))}
        </div>
        <span className="font-mono-tech font-bold text-cyan-300">{completedSteps}/4 bước</span>
      </div>

      {feedback && (
        <div
          className={`px-3 py-1.5 rounded border text-[10px] font-medium flex items-center justify-between ${
            feedback.kind === 'ok'
              ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
              : 'bg-red-500/15 border-red-400/50 text-red-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-[9px] underline cursor-pointer ml-2">
            Đóng
          </button>
        </div>
      )}

      {/* TAB: REGISTER */}
      {tab === 'register' && (
        <form onSubmit={handleRegister} className="sw-panel rounded-md p-3.5 max-w-xl w-full mx-auto flex flex-col gap-2.5">
          <div className="text-xs font-display font-bold text-cyan-200">Đăng ký tài khoản • Miễn phí dùng thử 7 ngày</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-[9.5px] text-slate-300 flex flex-col gap-1">
              Họ tên
              <input value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Nguyễn Văn A" className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none" />
            </label>
            <label className="text-[9.5px] text-slate-300 flex flex-col gap-1">
              Số điện thoại (10 số)
              <input value={regPhone} onChange={(e) => setRegPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="09xxxxxxxx" className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none" />
            </label>
          </div>
          <label className="text-[9.5px] text-slate-300 flex flex-col gap-1">
            Email
            <input type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} placeholder="tenban@gmail.com" className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none" />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-[9.5px] text-slate-300 flex flex-col gap-1">
              Mật khẩu (tối thiểu 6 ký tự)
              <input type="password" value={regPass} onChange={(e) => setRegPass(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none" />
            </label>
            <label className="text-[9.5px] text-slate-300 flex flex-col gap-1">
              Nhập lại mật khẩu
              <input type="password" value={regPass2} onChange={(e) => setRegPass2(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-[9.5px] text-slate-300 cursor-pointer">
            <input type="checkbox" checked={regAgree} onChange={(e) => setRegAgree(e.target.checked)} />
            Đồng ý điều khoản lưu dữ liệu dùng thử cục bộ trên thiết bị này.
          </label>
          <button type="submit" className="py-2 rounded bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white cursor-pointer">
            Tạo tài khoản &amp; Nhận 7 ngày dùng thử
          </button>
        </form>
      )}

      {/* TAB: LOGIN */}
      {tab === 'login' && (
        <form onSubmit={handleLogin} className="sw-panel rounded-md p-3.5 max-w-md w-full mx-auto flex flex-col gap-2.5">
          <div className="text-xs font-display font-bold text-cyan-200">
            {forgotMode ? 'Đặt lại mật khẩu cục bộ' : 'Đăng nhập thành viên HTNproX'}
          </div>
          <label className="text-[9.5px] text-slate-300 flex flex-col gap-1">
            Email hoặc Số điện thoại
            <input value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="tenban@gmail.com / 09xxxxxxxx" className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none" />
          </label>
          {!forgotMode ? (
            <label className="text-[9.5px] text-slate-300 flex flex-col gap-1">
              Mật khẩu
              <input type="password" value={loginPass} onChange={(e) => setLoginPass(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none" />
            </label>
          ) : (
            <label className="text-[9.5px] text-slate-300 flex flex-col gap-1">
              Mật khẩu mới (tối thiểu 6 ký tự)
              <input type="password" value={forgotPass} onChange={(e) => setForgotPass(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none" />
            </label>
          )}
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => setForgotMode((v) => !v)} className="text-[9.5px] text-cyan-300 hover:underline cursor-pointer">
              {forgotMode ? 'Quay lại đăng nhập' : 'Quên mật khẩu?'}
            </button>
            <button type="submit" className="px-4 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white cursor-pointer">
              {forgotMode ? 'Cập nhật mật khẩu' : 'Đăng nhập'}
            </button>
          </div>
        </form>
      )}

      {/* TAB: ACTIVATE KEY & VIETQR */}
      {tab === 'activate' && (
        <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-2">
          <div className="flex flex-col gap-2">
            <div className="sw-panel rounded-md p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[9px] uppercase text-slate-400 font-semibold">Mã máy thiết bị</div>
                  <div className="font-mono-tech text-base font-bold text-cyan-300">{machineCode}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('mc', machineCode, 'mã máy')}
                  className="px-2.5 py-1.5 rounded bg-[#0f1d2a] border border-cyan-500/50 text-[9.5px] font-semibold text-cyan-200 flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'mc' ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                  {copiedId === 'mc' ? 'Đã sao chép' : 'Copy mã máy'}
                </button>
              </div>

              {adminActive && !currentMember && (
                <div className="rounded bg-fuchsia-500/15 border border-fuchsia-400/50 p-2 text-[9.5px] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-fuchsia-100">
                    <Crown className="w-3.5 h-3.5 text-fuchsia-300" />
                    <span>Đang đăng nhập quyền <b>ADMIN - PRO VĨNH VIỄN</b></span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('admin')}
                    className="px-2 py-0.5 rounded bg-fuchsia-600/80 text-white text-[8.5px] font-bold cursor-pointer"
                  >
                    Mở Quản trị
                  </button>
                </div>
              )}

              {currentMember && (
                <div className="rounded bg-[#0a131c] border border-slate-800 p-2 text-[9.5px] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{currentMember.name} • {currentMember.phone}</div>
                    <div className="font-mono-tech text-slate-400">
                      Gói: <span className="text-amber-300 font-semibold">{currentMember.planLabel}</span> • Hạn: {formatDateVi(currentMember.expiresAt)}
                      {remainingDays !== null && (
                        <span className={remainingDays <= 3 ? ' text-red-300 font-bold' : ' text-emerald-300'}>
                          {' '}({remainingDays > 0 ? `còn ${remainingDays} ngày` : 'đã hết hạn'})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!confirmDeactivate ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeactivate(true)}
                        className="px-2 py-0.5 rounded border border-red-500/50 text-[8.5px] text-red-300 cursor-pointer"
                      >
                        Hủy kích hoạt
                      </button>
                    ) : (
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={handleDeactivate} className="px-2 py-0.5 rounded bg-red-600 text-[8.5px] text-white font-bold cursor-pointer">
                          Xác nhận
                        </button>
                        <button type="button" onClick={() => setConfirmDeactivate(false)} className="px-1.5 py-0.5 rounded border border-slate-600 text-[8.5px] text-slate-300 cursor-pointer">
                          Hủy
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setSessionId(null)}
                      className="px-2 py-0.5 rounded border border-slate-700 text-[8.5px] text-slate-300 flex items-center gap-1 cursor-pointer"
                    >
                      <LogOut className="w-2.5 h-2.5" /> Thoát
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="sw-panel rounded-md p-3 flex flex-col gap-2">
              <div className="text-[10.5px] font-display font-bold text-white flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-amber-300" /> Nhập Key Offline (Tự định dạng)
              </div>
              <div className="flex gap-1.5">
                <input
                  value={keyInput}
                  onChange={(e) => setKeyInput(formatKeySmart(e.target.value))}
                  placeholder="HTN-XXXX-XXXX-XXXX"
                  className="flex-1 px-2.5 py-1.5 rounded bg-[#070f17] border border-slate-700 font-mono-tech text-xs text-cyan-200 tracking-widest focus:border-cyan-400 outline-none"
                />
                <button
                  type="button"
                  onClick={handlePasteKey}
                  className="px-2 py-1.5 rounded bg-[#0e1b27] border border-slate-700 text-[9.5px] text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <ClipboardPaste className="w-3 h-3" /> Dán
                </button>
                <button
                  type="button"
                  onClick={() => handleActivateKey(keyInput)}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold text-white cursor-pointer"
                >
                  Kích hoạt
                </button>
              </div>

              <div className="text-[9px] text-slate-400">Key dùng thử nhanh (bấm để điền):</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {DEMO_KEYS.map((dk) => (
                  <button
                    key={dk.key}
                    type="button"
                    onClick={() => setKeyInput(dk.key)}
                    className="text-left px-2.5 py-1.5 rounded bg-[#0a141e] border border-slate-700/80 hover:border-cyan-400/70 cursor-pointer"
                  >
                    <div className="font-mono-tech text-[9.5px] font-bold text-cyan-300">{dk.key}</div>
                    <div className="text-[8.5px] text-slate-400">{dk.label} • Demo local</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Real Sacombank VietQR Transfer Card */}
          <div className="sw-panel rounded-md p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div className="text-[10.5px] font-display font-bold text-amber-300 flex items-center gap-1.5">
                <QrCode className="w-3.5 h-3.5" /> {BANK_INFO.name}
              </div>
              <span className="font-mono-tech text-xs font-bold text-emerald-300">{BANK_INFO.amount}</span>
            </div>

            <div className="flex gap-3 items-center rounded bg-[#0a131c] border border-slate-800 p-2.5">
              <div className="w-24 rounded-md bg-white p-1 shrink-0 overflow-hidden">
                <img
                  src={BANK_INFO.qrImage}
                  alt={`QR Sacombank ${BANK_INFO.holder}`}
                  className="w-full h-auto rounded block"
                />
              </div>
              <div className="flex-1 text-[9.5px] space-y-1 min-w-0">
                <div><span className="text-slate-400">Chủ TK:</span> <span className="font-bold text-white">{BANK_INFO.holder}</span></div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Số TK:</span>
                  <span className="font-mono-tech font-bold text-cyan-300">{BANK_INFO.account}</span>
                  <button type="button" onClick={() => copyText('stk', BANK_INFO.account, 'số tài khoản')} className="text-slate-400 hover:text-cyan-300 cursor-pointer">
                    {copiedId === 'stk' ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Số tiền:</span>
                  <span className="font-mono-tech font-bold text-emerald-300">{BANK_INFO.amount}</span>
                  <button type="button" onClick={() => copyText('amt', BANK_INFO.amountRaw, 'số tiền')} className="text-slate-400 hover:text-cyan-300 cursor-pointer">
                    {copiedId === 'amt' ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 shrink-0">Nội dung:</span>
                  <span className="font-mono-tech text-amber-200 truncate">{transferNote}</span>
                  <button type="button" onClick={() => copyText('note', transferNote, 'nội dung CK')} className="text-slate-400 hover:text-cyan-300 cursor-pointer shrink-0">
                    {copiedId === 'note' ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTransferConfirmed(true);
                  copyText('mail', mailBody, 'nội dung email');
                }}
                className="flex-1 py-1.5 px-2 rounded bg-[#0e1b27] border border-cyan-500/40 text-[9.5px] font-semibold text-cyan-200 flex items-center justify-center gap-1 cursor-pointer"
              >
                {copiedId === 'mail' ? <Check className="w-3 h-3 text-emerald-300" /> : <CheckCircle2 className="w-3 h-3" />}
                {copiedId === 'mail' ? 'Đã sao chép mail' : 'Đã chuyển khoản & Copy nội dung'}
              </button>
              <a
                href={mailtoHref}
                className="py-1.5 px-3 rounded bg-amber-600/85 hover:bg-amber-500 text-[9.5px] font-bold text-white flex items-center justify-center gap-1"
              >
                <Mail className="w-3 h-3" /> Gửi mail
              </a>
            </div>
          </div>
        </div>
      )}

      {/* TAB: ADMIN LOCK */}
      {tab === 'admin' && !adminUnlocked && (
        <form onSubmit={handleAdminUnlockSubmit} className="sw-panel rounded-md p-4 max-w-md w-full mx-auto flex flex-col gap-2.5">
          <div className="text-xs font-display font-bold text-amber-300 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            {adminPassHash ? 'Mở khóa bảng Quản trị Admin' : 'Thiết lập mật khẩu Admin lần đầu'}
          </div>
          <p className="text-[9.5px] text-slate-300">
            {adminPassHash
              ? 'Nhập mật khẩu quản trị cục bộ để quản lý thành viên, tạo key offline và xem lịch sử.'
              : 'Tạo mật khẩu riêng (tối thiểu 6 ký tự) để bảo vệ bảng quản trị key trên thiết bị này.'}
          </p>
          <input
            type="password"
            value={adminPinInput}
            onChange={(e) => setAdminPinInput(e.target.value)}
            placeholder={adminPassHash ? 'Nhập mật khẩu Admin' : 'Mật khẩu mới (>= 6 ký tự)'}
            className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-amber-400 outline-none"
          />
          {!adminPassHash && (
            <input
              type="password"
              value={adminPinConfirm}
              onChange={(e) => setAdminPinConfirm(e.target.value)}
              placeholder="Xác nhận lại mật khẩu"
              className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white focus:border-amber-400 outline-none"
            />
          )}
          <button type="submit" className="py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-xs font-bold text-white cursor-pointer">
            {adminPassHash ? 'Mở khóa Admin' : 'Lưu mật khẩu & Mở Admin'}
          </button>
        </form>
      )}

      {/* TAB: ADMIN PANEL */}
      {tab === 'admin' && adminUnlocked && (
        <div className="sw-panel rounded-md p-3 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {[
                { id: 'stats' as AdminTab, label: 'Thống kê' },
                { id: 'members' as AdminTab, label: `Thành viên (${members.length})`, icon: Users },
                { id: 'generate' as AdminTab, label: 'Tạo key offline', icon: KeyRound },
                { id: 'history' as AdminTab, label: `Lịch sử (${history.length})`, icon: History },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAdminTab(t.id)}
                  className={`px-2.5 py-1 rounded text-[9.5px] font-semibold border cursor-pointer ${
                    adminTab === t.id
                      ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                      : 'bg-[#0b131c] border-slate-700 text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportHistoryJson}
                className="px-2 py-0.5 rounded border border-cyan-500/40 text-[9px] text-cyan-200 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-2.5 h-2.5" /> Xuất JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdminUnlocked(false);
                  clearAdminSession();
                  setAdminActive(false);
                  setAdminPinInput('');
                }}
                className="px-2 py-0.5 rounded border border-slate-600 text-[9px] text-slate-300 flex items-center gap-1 cursor-pointer"
              >
                <Lock className="w-2.5 h-2.5" /> Khóa
              </button>
            </div>
          </div>

          {adminTab === 'stats' && (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
              {[
                { label: 'Tổng thành viên', val: stats.total, color: 'text-cyan-300' },
                { label: 'Đang dùng thử 7 ngày', val: stats.trial, color: 'text-amber-300' },
                { label: 'Đã kích hoạt PRO', val: stats.pro, color: 'text-emerald-300' },
                { label: 'Hết hạn', val: stats.expired, color: 'text-red-300' },
                { label: 'Key offline chưa dùng', val: stats.unusedKeys, color: 'text-sky-300' },
              ].map((c) => (
                <div key={c.label} className="rounded-md bg-[#0a131c] border border-slate-800 p-3">
                  <div className="text-[9px] text-slate-400">{c.label}</div>
                  <div className={`font-display text-2xl font-bold mt-1 ${c.color}`}>{c.val}</div>
                </div>
              ))}
            </div>
          )}

          {adminTab === 'members' && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-1.5 items-center">
                <input
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Tìm tên, SĐT, email, mã máy..."
                  className="flex-1 min-w-[180px] px-2.5 py-1 rounded bg-[#1c2d42] border border-slate-700 text-[10px] text-white outline-none"
                />
                {(['all', 'trial', 'pro', 'expired'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setMemberFilter(f)}
                    className={`px-2 py-1 rounded text-[9px] font-semibold border cursor-pointer uppercase ${
                      memberFilter === f ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100' : 'border-slate-700 text-slate-400'
                    }`}
                  >
                    {f === 'all' ? 'Tất cả' : f}
                  </button>
                ))}
                <select
                  value={extendPlanCode}
                  onChange={(e) => setExtendPlanCode(e.target.value)}
                  className="px-2 py-1 rounded bg-[#1c2d42] border border-slate-700 text-[9.5px] text-emerald-200 outline-none"
                  title="Gói áp dụng khi bấm Gia hạn"
                >
                  {ADMIN_PLAN_OPTIONS.map((p) => (
                    <option key={p.code} value={p.code}>Gia hạn: {p.label}</option>
                  ))}
                </select>
              </div>
              <div className="overflow-auto max-h-[195px]">
                <table className="w-full text-[9.5px] font-mono-tech">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-700/60 text-left">
                      <th className="py-1 px-1.5">Tên / SĐT</th>
                      <th className="py-1 px-1.5">Mã máy</th>
                      <th className="py-1 px-1.5">Gói</th>
                      <th className="py-1 px-1.5">Hạn</th>
                      <th className="py-1 px-1.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMembers.length === 0 && (
                      <tr><td colSpan={5} className="py-4 text-center text-slate-300">Chưa có thành viên nào</td></tr>
                    )}
                    {filteredMembers.map((m) => {
                      const isCurrent = m.id === sessionId;
                      return (
                        <tr key={m.id} className="border-b border-slate-800/70">
                          <td className="py-1 px-1.5">
                            <div className="text-white font-sans font-medium flex items-center gap-1">
                              {m.name}
                              {isCurrent && (
                                <span className="px-1 rounded bg-cyan-500/20 border border-cyan-400/50 text-[7.5px] text-cyan-200">
                                  Đang đăng nhập
                                </span>
                              )}
                            </div>
                            <div className="text-slate-400">{m.phone}</div>
                          </td>
                          <td className="py-1 px-1.5 text-cyan-300">{m.machineCode}</td>
                          <td className="py-1 px-1.5 text-amber-200">{m.planLabel}</td>
                          <td className="py-1 px-1.5 text-slate-300">{formatDateVi(m.expiresAt)}</td>
                          <td className="py-1 px-1.5 text-right space-x-1 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setGenMode('member');
                                setGenMemberId(m.id);
                                setAdminTab('generate');
                              }}
                              className="px-1.5 py-0.5 rounded border border-cyan-500/50 text-cyan-200 cursor-pointer"
                            >
                              Chọn
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const pl = ADMIN_PLAN_OPTIONS.find((p) => p.code === extendPlanCode) ?? ADMIN_PLAN_OPTIONS[3];
                                const nextExp = computeExtendExpiry(m.expiresAt, pl.months, pl.days);
                                commitMembers((prev) =>
                                  prev.map((x) =>
                                    x.id === m.id
                                      ? {
                                          ...x,
                                          plan: pl.plan,
                                          planCode: pl.code,
                                          planLabel: pl.planName,
                                          activatedAt: Date.now(),
                                          expiresAt: nextExp,
                                        }
                                      : x
                                  )
                                );
                                pushHistory({
                                  memberName: m.name,
                                  phone: m.phone,
                                  kind: 'Gia hạn',
                                  machineCode: m.machineCode,
                                  planLabel: pl.planName,
                                  key: m.activeKey ?? '—',
                                });
                                onNotify(`Đã gia hạn ${m.name} (${pl.planName})`);
                              }}
                              className="px-1.5 py-0.5 rounded border border-emerald-500/50 text-emerald-300 cursor-pointer"
                            >
                              Gia hạn
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                commitMembers((prev) =>
                                  prev.map((x) => (x.id === m.id ? { ...x, machineCode: '*' } : x))
                                );
                                onNotify(`Đã mở khóa mã máy cho ${m.name}`);
                              }}
                              className="px-1.5 py-0.5 rounded border border-sky-500/50 text-sky-200 cursor-pointer"
                              title="Cho phép đổi máy"
                            >
                              Đổi máy
                            </button>
                            {confirmAction?.id === m.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (confirmAction.type === 'revoke') {
                                      const patch = getRevertPatchAfterRevoke(m);
                                      commitMembers((prev) =>
                                        prev.map((x) => (x.id === m.id ? { ...x, ...patch } : x))
                                      );
                                      pushHistory({
                                        memberName: m.name,
                                        phone: m.phone,
                                        kind: 'Thu hồi kích hoạt',
                                        machineCode: m.machineCode,
                                        planLabel: patch.planLabel ?? 'Thu hồi',
                                        key: m.activeKey ?? '—',
                                      });
                                      onNotify(
                                        patch.plan === 'trial'
                                          ? `Đã thu hồi PRO của ${m.name} (quay về Dùng thử)`
                                          : `Đã thu hồi kích hoạt của ${m.name}`
                                      );
                                    } else {
                                      commitMembers((prev) => prev.filter((x) => x.id !== m.id));
                                      if (sessionId === m.id) setSessionId(null);
                                      onNotify(`Đã xóa thành viên ${m.name}`);
                                    }
                                    setConfirmAction(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-red-600 text-white cursor-pointer"
                                >
                                  OK
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmAction(null)}
                                  className="px-1 py-0.5 rounded border border-slate-600 text-slate-300 cursor-pointer"
                                >
                                  Hủy
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setConfirmAction({ type: 'revoke', id: m.id })}
                                  className="px-1.5 py-0.5 rounded border border-amber-500/50 text-amber-300 cursor-pointer"
                                >
                                  Thu hồi
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmAction({ type: 'delete', id: m.id })}
                                  className="px-1 py-0.5 rounded border border-red-500/50 text-red-300 cursor-pointer"
                                  title="Xóa"
                                >
                                  <Trash2 className="w-2.5 h-2.5 inline" />
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {adminTab === 'generate' && (
            <div className="flex flex-col gap-2">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setGenMode('member')}
                  className={`px-2.5 py-1 rounded text-[9.5px] font-semibold border cursor-pointer ${
                    genMode === 'member' ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200' : 'border-slate-700 text-slate-400'
                  }`}
                >
                  Chọn thành viên
                </button>
                <button
                  type="button"
                  onClick={() => setGenMode('manual')}
                  className={`px-2.5 py-1 rounded text-[9.5px] font-semibold border cursor-pointer ${
                    genMode === 'manual' ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200' : 'border-slate-700 text-slate-400'
                  }`}
                >
                  Nhập tay (mail/Zalo)
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {genMode === 'member' ? (
                  <select
                    value={genMemberId}
                    onChange={(e) => setGenMemberId(e.target.value)}
                    className="sm:col-span-2 px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white outline-none"
                  >
                    <option value="">-- Chọn thành viên ({members.length}) --</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.machineCode})
                      </option>
                    ))}
                  </select>
                ) : (
                  <>
                    <input
                      value={genManualName}
                      onChange={(e) => setGenManualName(e.target.value)}
                      placeholder="Tên khách hàng"
                      className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white outline-none"
                    />
                    <input
                      value={genManualCode}
                      onChange={(e) => setGenManualCode(e.target.value.toUpperCase())}
                      placeholder="HTN-XXXX-XXXX"
                      className="px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 font-mono-tech text-xs text-cyan-300 outline-none"
                    />
                  </>
                )}
                <div className="flex gap-1.5">
                  <select
                    value={genPlanCode}
                    onChange={(e) => setGenPlanCode(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-white outline-none"
                  >
                    {ADMIN_PLAN_OPTIONS.map((p) => (
                      <option key={p.code} value={p.code}>{p.label}</option>
                    ))}
                  </select>
                  <select
                    value={genBatchCount}
                    onChange={(e) => setGenBatchCount(Number(e.target.value))}
                    className="w-20 px-2 py-1.5 rounded bg-[#1c2d42] border border-slate-700 text-xs text-cyan-200 outline-none"
                    title="Số lượng key tạo cùng lúc"
                  >
                    {[1, 2, 3, 5, 10].map((c) => (
                      <option key={c} value={c}>x{c}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleGenerateKey(false)}
                  className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white cursor-pointer"
                >
                  {genBatchCount > 1 ? `Tạo ${genBatchCount} Key Offline` : 'Tạo Key Offline'}
                </button>
                <button
                  type="button"
                  onClick={() => handleGenerateKey(true)}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
                >
                  Kích hoạt trực tiếp trên máy này
                </button>
              </div>

              {lastGeneratedKey && (
                <div className="rounded bg-[#0a141e] border border-emerald-500/40 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                  <div>
                    <div className="text-slate-400">
                      Key vừa tạo ({lastGeneratedKey.planLabel} • {lastGeneratedKey.machineCode}):
                    </div>
                    <div className="font-mono-tech text-sm font-bold text-emerald-300">{lastGeneratedKey.key}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText('genkey', lastGeneratedKey.key, 'key')}
                      className="px-2 py-1 rounded border border-cyan-500/50 text-cyan-200 cursor-pointer flex items-center gap-1"
                    >
                      {copiedId === 'genkey' ? <Check className="w-3 h-3 text-emerald-300" /> : null}
                      {copiedId === 'genkey' ? 'Đã chép' : 'Copy key'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText('genmsg', formatMsgForCustomer(lastGeneratedKey), 'tin nhắn gửi khách')}
                      className="px-2 py-1 rounded border border-amber-500/50 text-amber-200 cursor-pointer flex items-center gap-1"
                    >
                      {copiedId === 'genmsg' ? <Check className="w-3 h-3 text-emerald-300" /> : null}
                      {copiedId === 'genmsg' ? 'Đã chép tin' : 'Copy tin nhắn'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {adminTab === 'history' && (
            <div className="overflow-auto max-h-[195px]">
              <table className="w-full text-[9.5px] font-mono-tech">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-700/60 text-left">
                    <th className="py-1 px-1.5">Thời gian</th>
                    <th className="py-1 px-1.5">Thành viên</th>
                    <th className="py-1 px-1.5">Loại</th>
                    <th className="py-1 px-1.5">Mã máy</th>
                    <th className="py-1 px-1.5">Gói</th>
                    <th className="py-1 px-1.5">Key</th>
                  </tr>
                </thead>
                <tbody>
                  {history.length === 0 && (
                    <tr><td colSpan={6} className="py-4 text-center text-slate-300">Chưa có lịch sử tạo/kích hoạt key</td></tr>
                  )}
                  {history.map((h) => (
                    <tr key={h.id} className="border-b border-slate-800/70">
                      <td className="py-1 px-1.5 text-slate-400 whitespace-nowrap">{h.time}</td>
                      <td className="py-1 px-1.5 text-white font-sans">
                        {h.memberName}
                        {h.phone ? <div className="text-[8.5px] font-mono-tech text-slate-400">{h.phone}</div> : null}
                      </td>
                      <td className="py-1 px-1.5 text-sky-300 whitespace-nowrap">{h.kind ?? 'Tạo key'}</td>
                      <td className="py-1 px-1.5 text-cyan-300">{h.machineCode}</td>
                      <td className="py-1 px-1.5 text-amber-200">{h.planLabel}</td>
                      <td className="py-1 px-1.5 text-emerald-300">{h.key}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Brand footer */}
      <div className="mt-auto text-center text-[9.5px] font-mono-tech text-slate-400 pt-1">
        {BANK_INFO.brand} - {BANK_INFO.hotline} - {BANK_INFO.email}
      </div>
    </div>
  );
});
