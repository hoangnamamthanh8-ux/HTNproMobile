import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  QrCode,
  Shield,
  ShieldCheck,
  UserPlus,
  Zap,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  BANK_INFO,
  DEMO_KEYS,
  MemberRecord,
  buildAdminMemberRecord,
  computeExpiry,
  copyToClipboard,
  formatDateVi,
  formatKeySmart,
  getActiveMember,
  getAdminPassHash,
  getEffectivePlan,
  getOrCreateMachineCode,
  getRemainingDays,
  isAdminSession,
  loadMembers,
  persistSession,
  saveMembers,
  setAdminPassHash,
  setAdminSession,
  simpleHash,
  validateAndActivateKey,
} from '../utils/memberAuth';

interface MemberAuthGateProps {
  onAuthenticated: (member: MemberRecord, remembered: boolean, openKeyTab?: boolean) => void;
  initialTab?: AuthTab;
}

type AuthTab = 'register' | 'login' | 'activate';

interface SuccessState {
  title: string;
  subtitle: string;
  member: MemberRecord;
  remembered: boolean;
  isAdmin?: boolean;
  isTrial?: boolean;
}

export function MemberAuthGate({ onAuthenticated, initialTab }: MemberAuthGateProps) {
  const [machineCode] = useState<string>(() => getOrCreateMachineCode());
  const [members, setMembers] = useState<MemberRecord[]>(() => loadMembers());
  const [activeMember, setActiveMember] = useState<MemberRecord | null>(() => getActiveMember());
  const [tab, setTab] = useState<AuthTab>(() => initialTab ?? (loadMembers().length > 0 ? 'login' : 'register'));
  const [successCard, setSuccessCard] = useState<SuccessState | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [transferConfirmed, setTransferConfirmed] = useState(false);

  // Login state
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [adminConfirmPass, setAdminConfirmPass] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotPass, setForgotPass] = useState('');
  const [adminLoginMode, setAdminLoginMode] = useState(false);
  const [adminHashExists, setAdminHashExists] = useState<boolean>(() => Boolean(getAdminPassHash()));

  // Register state
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPass, setRegPass] = useState('');
  const [regPass2, setRegPass2] = useState('');
  const [regAgree, setRegAgree] = useState(true);
  const [regRemember, setRegRemember] = useState(true);
  const [showRegPass, setShowRegPass] = useState(false);
  const [regErrors, setRegErrors] = useState<Record<string, string>>({});

  // Activate key state
  const [keyInput, setKeyInput] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const effectivePlan = useMemo(() => {
    if (isAdminSession()) return 'pro' as const;
    return getEffectivePlan(activeMember);
  }, [activeMember]);

  const remainingDays = useMemo(
    () => (activeMember ? getRemainingDays(activeMember.expiresAt) : null),
    [activeMember]
  );

  const isExpiredLoggedIn = Boolean(activeMember) && !isAdminSession() && effectivePlan === 'expired';

  const statusBadge = useMemo(() => {
    if (isAdminSession()) {
      return {
        label: 'ADMIN - PRO VĨNH VIỄN',
        cls: 'bg-fuchsia-500/20 border-fuchsia-400/70 text-fuchsia-200',
      };
    }
    if (!activeMember) {
      return {
        label: 'CHƯA ĐĂNG KÝ / CHƯA ĐĂNG NHẬP',
        cls: 'bg-slate-800/80 border-slate-600/70 text-slate-300',
      };
    }
    if (effectivePlan === 'pro') {
      const expText =
        activeMember.planCode === 'PROFOREVER' || activeMember.expiresAt === null
          ? 'vĩnh viễn'
          : formatDateVi(activeMember.expiresAt);
      return {
        label: `PRO đến ${expText}`,
        cls: 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200',
      };
    }
    if (effectivePlan === 'trial') {
      return {
        label: `TRIAL còn ${remainingDays ?? 0} ngày`,
        cls: 'bg-amber-500/20 border-amber-400/70 text-amber-200',
      };
    }
    return {
      label: 'HẾT HẠN DÙNG THỬ',
      cls: 'bg-red-500/20 border-red-400/70 text-red-200',
    };
  }, [activeMember, effectivePlan, remainingDays]);

  const workflowDone = [
    members.length > 0,
    Boolean(activeMember) || isAdminSession(),
    transferConfirmed || effectivePlan === 'pro',
    effectivePlan === 'pro' || Boolean(activeMember?.activeKey),
  ];
  const completedSteps = workflowDone.filter(Boolean).length;

  const transferNote = `HTNPROX ${machineCode} ${activeMember?.phone ?? 'SDT'}`;
  const mailBody = `Yêu cầu kích hoạt HTNproX\nHọ tên: ${activeMember?.name ?? ''}\nSĐT: ${activeMember?.phone ?? ''}\nEmail: ${activeMember?.email ?? ''}\nMã máy: ${machineCode}\nNội dung CK: ${transferNote}`;
  const mailtoHref = `mailto:${BANK_INFO.email}?subject=${encodeURIComponent(
    `Kich hoat HTNproX - ${machineCode}`
  )}&body=${encodeURIComponent(mailBody)}`;

  const handleCopy = async (id: string, text: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setFeedback({ kind: 'ok', text: `Đã sao chép ${label}.` });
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

  const switchToAdminLogin = () => {
    setSuccessCard(null);
    setTab('login');
    setForgotMode(false);
    setAdminLoginMode(true);
    setLoginId(ADMIN_EMAIL);
    setLoginPass('');
    setAdminConfirmPass('');
    setFeedback(null);
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const q = loginId.trim().toLowerCase();
    if (!q) {
      setFeedback({ kind: 'err', text: 'Vui lòng nhập Email hoặc Số điện thoại.' });
      return;
    }

    const isAdminEmailInput = adminLoginMode || q === ADMIN_EMAIL.toLowerCase();
    if (isAdminEmailInput && !forgotMode) {
      const existingHash = getAdminPassHash();
      if (!existingHash) {
        if (loginPass.length < 6) {
          setFeedback({ kind: 'err', text: 'Mật khẩu Admin lần đầu tối thiểu 6 ký tự.' });
          return;
        }
        if (loginPass !== adminConfirmPass) {
          setFeedback({ kind: 'err', text: 'Mật khẩu xác nhận Admin chưa khớp.' });
          return;
        }
        setAdminPassHash(simpleHash(loginPass));
        setAdminHashExists(true);
        setAdminSession(true, rememberMe);
        const adminMember = buildAdminMemberRecord(machineCode);
        setActiveMember(adminMember);
        setSuccessCard({
          title: 'Đã tạo mật khẩu ADMIN & Đăng nhập thành công',
          subtitle: 'Quyền ADMIN - PRO VĨNH VIỄN đã mở khóa toàn bộ phần mềm.',
          member: adminMember,
          remembered: rememberMe,
          isAdmin: true,
        });
        return;
      }
      if (simpleHash(loginPass) !== existingHash) {
        setFeedback({ kind: 'err', text: 'Mật khẩu Admin không đúng.' });
        return;
      }
      setAdminSession(true, rememberMe);
      const adminMember = buildAdminMemberRecord(machineCode);
      setActiveMember(adminMember);
      setSuccessCard({
        title: 'Đăng nhập ADMIN thành công',
        subtitle: 'Quyền ADMIN - PRO VĨNH VIỄN đã mở khóa toàn bộ phần mềm.',
        member: adminMember,
        remembered: rememberMe,
        isAdmin: true,
      });
      return;
    }

    const currentMembers = loadMembers();
    const member = currentMembers.find((m) => m.email.toLowerCase() === q || m.phone === q);
    if (!member) {
      setFeedback({
        kind: 'err',
        text: 'Không tìm thấy tài khoản với Email/SĐT này. Vui lòng chuyển sang tab Đăng ký.',
      });
      return;
    }

    if (forgotMode) {
      if (forgotPass.length < 6) {
        setFeedback({ kind: 'err', text: 'Mật khẩu mới tối thiểu 6 ký tự.' });
        return;
      }
      const next = currentMembers.map((m) =>
        m.id === member.id ? { ...m, passHash: simpleHash(forgotPass) } : m
      );
      saveMembers(next);
      setMembers(next);
      setForgotMode(false);
      setForgotPass('');
      setLoginPass('');
      setFeedback({ kind: 'ok', text: 'Đã đặt lại mật khẩu cục bộ thành công. Hãy đăng nhập lại.' });
      return;
    }

    if (!loginPass) {
      setFeedback({ kind: 'err', text: 'Vui lòng nhập mật khẩu.' });
      return;
    }
    if (member.passHash !== simpleHash(loginPass)) {
      setFeedback({ kind: 'err', text: 'Mật khẩu không đúng.' });
      return;
    }

    persistSession(member.id, rememberMe);
    setActiveMember(member);
    const planState = getEffectivePlan(member);
    if (planState === 'expired') {
      setTab('activate');
      setFeedback({
        kind: 'err',
        text: 'Tài khoản đã hết hạn dùng thử. Vui lòng kích hoạt key PRO để tiếp tục.',
      });
      return;
    }
    setSuccessCard({
      title: 'Đăng nhập thành công',
      subtitle:
        planState === 'pro'
          ? `Tài khoản ${member.planLabel} đang hoạt động.`
          : 'Bạn đang trong thời gian dùng thử miễn phí 7 ngày.',
      member,
      remembered: rememberMe,
      isTrial: planState === 'trial',
    });
  };

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const name = regName.trim();
    const phone = regPhone.trim();
    const email = regEmail.trim().toLowerCase();
    const errs: Record<string, string> = {};

    if (name.length < 2) errs.name = 'Họ tên tối thiểu 2 ký tự.';
    if (!/^0\d{9}$/.test(phone)) errs.phone = 'SĐT gồm 10 số, bắt đầu bằng 0.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = 'Email không hợp lệ.';
    if (regPass.length < 6) errs.pass = 'Mật khẩu tối thiểu 6 ký tự.';
    if (regPass !== regPass2) errs.pass2 = 'Mật khẩu nhập lại chưa khớp.';
    if (!regAgree) errs.agree = 'Vui lòng đồng ý điều khoản dùng thử.';

    const currentMembers = loadMembers();
    if (!errs.email && currentMembers.some((m) => m.email.toLowerCase() === email)) {
      errs.email = 'Email này đã được đăng ký.';
    }
    if (!errs.phone && currentMembers.some((m) => m.phone === phone)) {
      errs.phone = 'Số điện thoại này đã được đăng ký.';
    }

    setRegErrors(errs);
    if (Object.keys(errs).length > 0) {
      setFeedback({ kind: 'err', text: 'Vui lòng kiểm tra lại các trường báo đỏ bên dưới.' });
      return;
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
    const next = [created, ...currentMembers];
    saveMembers(next);
    setMembers(next);
    persistSession(created.id, regRemember);
    setActiveMember(created);
    setRegPass('');
    setRegPass2('');
    setSuccessCard({
      title: 'Đăng ký thành công — Dùng thử 7 ngày',
      subtitle: 'Tài khoản đã được kích hoạt dùng thử miễn phí ngay trên máy này.',
      member: created,
      remembered: regRemember,
      isTrial: true,
    });
  };

  const handleActivateKey = () => {
    setFeedback(null);
    const res = validateAndActivateKey(keyInput, machineCode, activeMember);
    if (!res.ok || !res.member) {
      setFeedback({ kind: 'err', text: res.message });
      return;
    }
    setMembers(loadMembers());
    setActiveMember(res.member);
    setKeyInput(res.canonicalKey ?? keyInput);
    setSuccessCard({
      title: `Kích hoạt thành công — ${res.planLabel}`,
      subtitle: 'Bản quyền đã được gắn với mã máy này và lưu cục bộ an toàn.',
      member: res.member,
      remembered: true,
      isTrial: res.planType === 'trial',
    });
  };

  if (successCard) {
    const m = successCard.member;
    const daysLeft = getRemainingDays(m.expiresAt);
    return (
      <div className="min-h-screen w-full bg-gradient-to-br from-[#111c2b] via-[#17283d] to-[#0f1b2a] text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-[460px] rounded-2xl border border-emerald-400/40 bg-[#192b40]/95 shadow-[0_28px_80px_rgba(0,0,0,0.55)] overflow-hidden">
          <div className="px-6 pt-6 pb-4 bg-gradient-to-b from-[#213a54] to-[#192b40] border-b border-emerald-400/20 flex flex-col items-center text-center gap-2.5">
            <div className="relative">
              <div className="w-16 h-16 rounded-2xl overflow-hidden ring-2 ring-emerald-300/70 shadow-[0_0_24px_rgba(16,185,129,0.4)] bg-[#0b234a]">
                <img
                  src="/assets/aistudio/Icon_6950751e.png"
                  alt="HTNproX"
                  className="w-full h-full object-cover scale-110"
                />
              </div>
              <div className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-emerald-500 text-[#052014] flex items-center justify-center ring-2 ring-[#192b40]">
                {successCard.isAdmin ? <Crown className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
              </div>
            </div>
            <h2 className="font-display text-lg font-bold text-white">{successCard.title}</h2>
            <p className="text-xs text-emerald-200/90">{successCard.subtitle}</p>
          </div>

          <div className="px-6 py-4 space-y-2 text-xs">
            <div className="rounded-xl bg-[#0e1a27] border border-sky-300/20 divide-y divide-slate-800/80">
              <div className="flex justify-between gap-2 px-3.5 py-2">
                <span className="text-slate-400">Tài khoản</span>
                <span className="font-semibold text-white text-right truncate">{m.name}</span>
              </div>
              <div className="flex justify-between gap-2 px-3.5 py-2">
                <span className="text-slate-400">Email / SĐT</span>
                <span className="font-mono-tech text-slate-200 text-right truncate">{m.email}</span>
              </div>
              <div className="flex justify-between gap-2 px-3.5 py-2">
                <span className="text-slate-400">Gói sử dụng</span>
                <span className="font-bold text-amber-300">{m.planLabel}</span>
              </div>
              <div className="flex justify-between gap-2 px-3.5 py-2">
                <span className="text-slate-400">Ngày bắt đầu</span>
                <span className="font-mono-tech text-slate-200">
                  {formatDateVi(m.activatedAt ?? m.registeredAt ?? m.createdAt)}
                </span>
              </div>
              <div className="flex justify-between gap-2 px-3.5 py-2">
                <span className="text-slate-400">Ngày hết hạn</span>
                <span className="font-mono-tech text-emerald-300 font-semibold">
                  {formatDateVi(m.expiresAt)}
                  {daysLeft !== null ? ` (còn ${daysLeft} ngày)` : ''}
                </span>
              </div>
              <div className="flex justify-between gap-2 px-3.5 py-2">
                <span className="text-slate-400">Mã máy</span>
                <span className="font-mono-tech text-cyan-300 font-semibold">{machineCode}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={() => onAuthenticated(m, successCard.remembered, false)}
                className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#052014] font-bold text-sm cursor-pointer flex items-center justify-center gap-2 shadow-[0_6px_20px_rgba(16,185,129,0.3)]"
              >
                <ShieldCheck className="w-4 h-4" />
                Vào phần mềm
              </button>

              {successCard.isAdmin ? (
                <button
                  type="button"
                  onClick={() => onAuthenticated(m, successCard.remembered, true)}
                  className="w-full py-2 rounded-lg bg-fuchsia-500/20 hover:bg-fuchsia-500/30 border border-fuchsia-400/60 text-fuchsia-100 font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Vào bảng Quản trị Key &amp; Thành viên
                </button>
              ) : successCard.isTrial ? (
                <button
                  type="button"
                  onClick={() => {
                    setSuccessCard(null);
                    setTab('activate');
                    setFeedback(null);
                  }}
                  className="w-full py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-100 font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Kích hoạt key PRO ngay
                </button>
              ) : null}
            </div>
          </div>

          <div className="px-6 py-2.5 bg-[#0e1a27] border-t border-sky-300/15 text-center text-[10.5px] text-slate-400">
            {BANK_INFO.brand} · {BANK_INFO.hotline} · {BANK_INFO.email}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-[#121e2e] via-[#1a2b40] to-[#0f1c2b] text-slate-100 flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-[680px] rounded-2xl border border-sky-300/30 bg-[#1c2e43]/95 shadow-[0_28px_80px_rgba(0,0,0,0.55)] overflow-hidden">
        {/* Top brand + status + machine code */}
        <div className="px-4 sm:px-6 pt-4 pb-3.5 bg-gradient-to-b from-[#233954] to-[#1c2e43] border-b border-sky-300/20 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl overflow-hidden ring-2 ring-cyan-300/70 shadow-[0_0_20px_rgba(14,165,233,0.4)] bg-[#0b234a] shrink-0">
                <img
                  src="/assets/aistudio/Icon_6950751e.png"
                  alt="HTNproX"
                  className="w-full h-full object-cover scale-110 block"
                />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold tracking-wide text-white leading-tight">
                  HTNproX Auto Feedback EQ
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge.cls}`}
                  >
                    {statusBadge.label}
                  </span>
                  <span className="text-[10.5px] font-mono-tech text-slate-200 px-2 py-0.5 rounded-full bg-[#122031] border border-sky-300/25 inline-flex items-center gap-1.5">
                    Mã máy: <span className="text-cyan-300 font-semibold">{machineCode}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy('machine', machineCode, 'mã máy')}
                      className="text-cyan-300 hover:text-white cursor-pointer inline-flex items-center gap-0.5"
                      title="Sao chép mã máy"
                    >
                      {copiedId === 'machine' ? (
                        <Check className="w-3 h-3 text-emerald-300" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={switchToAdminLogin}
              className="px-2.5 py-1.5 rounded-lg bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-400/50 text-[11px] font-semibold text-fuchsia-200 flex items-center gap-1 cursor-pointer"
              title="Đăng nhập quyền chủ sở hữu Admin"
            >
              <Shield className="w-3.5 h-3.5" />
              Admin
            </button>
          </div>

          {/* 4-Step Activation Progress Bar */}
          <div className="rounded-lg bg-[#111f2f] border border-sky-300/20 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: '1. Đăng ký', target: 'register' as AuthTab },
                { label: '2. Đăng nhập', target: 'login' as AuthTab },
                { label: '3. Chuyển khoản QR', target: 'activate' as AuthTab },
                { label: '4. Gửi mail / Nhập key', target: 'activate' as AuthTab },
              ].map((s, idx) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    setTab(s.target);
                    setAdminLoginMode(false);
                    setFeedback(null);
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium border cursor-pointer transition-colors ${
                    workflowDone[idx]
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                      : 'bg-[#0b1520] border-slate-700/80 text-slate-300 hover:border-cyan-400/50'
                  }`}
                >
                  {workflowDone[idx] ? '✓ ' : ''}
                  {s.label}
                </button>
              ))}
            </div>
            <span className="font-mono-tech text-[10.5px] font-bold text-cyan-300">
              {completedSteps}/4 bước
            </span>
          </div>
        </div>

        {/* Expired lock banner */}
        {isExpiredLoggedIn && (
          <div className="mx-4 sm:mx-6 mt-3 px-3 py-2 rounded-lg bg-red-500/15 border border-red-400/60 text-red-100 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-300 shrink-0" />
            <span>
              Tài khoản <b>{activeMember?.name}</b> đã hết hạn dùng thử. Vui lòng chuyển khoản QR hoặc
              nhập key PRO bên dưới để tiếp tục sử dụng.
            </span>
          </div>
        )}

        {/* 3-Tab Switch */}
        <div className="px-4 sm:px-6 pt-3.5">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#111f2f] border border-sky-300/20">
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setForgotMode(false);
                setAdminLoginMode(false);
                setFeedback(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'register'
                  ? 'bg-emerald-500/25 border border-emerald-300/70 text-white'
                  : 'border border-transparent text-slate-300 hover:text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              Đăng ký
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setForgotMode(false);
                setAdminLoginMode(false);
                setFeedback(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'login'
                  ? 'bg-cyan-500/25 border border-cyan-300/70 text-white'
                  : 'border border-transparent text-slate-300 hover:text-white'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('activate');
                setForgotMode(false);
                setAdminLoginMode(false);
                setFeedback(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'activate'
                  ? 'bg-amber-500/25 border border-amber-300/70 text-white'
                  : 'border border-transparent text-slate-300 hover:text-white'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Kích hoạt Key
            </button>
          </div>
        </div>

        {/* Inline feedback banner */}
        {feedback && (
          <div
            className={`mx-4 sm:mx-6 mt-3 px-3 py-2 rounded-lg text-xs border flex items-start gap-2 ${
              feedback.kind === 'ok'
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100'
                : 'bg-red-500/20 border-red-400/60 text-red-100'
            }`}
          >
            {feedback.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
            ) : (
              <KeyRound className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
            )}
            <span className="flex-1">{feedback.text}</span>
          </div>
        )}

        {/* Tab Body */}
        <div className="px-4 sm:px-6 py-4">
          {tab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3 max-w-lg mx-auto">
              <div className="text-xs text-emerald-200 bg-emerald-500/10 border border-emerald-400/30 rounded-lg px-3 py-2">
                Tạo tài khoản mới để nhận ngay <b>7 ngày dùng thử miễn phí</b> gắn với mã máy{' '}
                <span className="font-mono-tech font-bold text-cyan-300">{machineCode}</span>.
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                  Họ và tên
                </label>
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="vd: Nguyễn Văn Nam"
                  className={`w-full rounded-lg border bg-[#111f2f] px-3 py-2 text-sm text-white placeholder:text-slate-400 outline-none ${
                    regErrors.name ? 'border-red-400' : 'border-sky-300/30 focus:border-emerald-400'
                  }`}
                />
                {regErrors.name && <p className="text-[11px] text-red-300 mt-0.5">{regErrors.name}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                    Số điện thoại (10 số)
                  </label>
                  <input
                    type="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="0948xxxxxx"
                    className={`w-full rounded-lg border bg-[#111f2f] px-3 py-2 text-sm text-white placeholder:text-slate-400 outline-none ${
                      regErrors.phone ? 'border-red-400' : 'border-sky-300/30 focus:border-emerald-400'
                    }`}
                  />
                  {regErrors.phone && (
                    <p className="text-[11px] text-red-300 mt-0.5">{regErrors.phone}</p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="ten@email.com"
                    className={`w-full rounded-lg border bg-[#111f2f] px-3 py-2 text-sm text-white placeholder:text-slate-400 outline-none ${
                      regErrors.email ? 'border-red-400' : 'border-sky-300/30 focus:border-emerald-400'
                    }`}
                  />
                  {regErrors.email && (
                    <p className="text-[11px] text-red-300 mt-0.5">{regErrors.email}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                    Mật khẩu (tối thiểu 6 ký tự)
                  </label>
                  <div className="relative">
                    <input
                      type={showRegPass ? 'text' : 'password'}
                      value={regPass}
                      onChange={(e) => setRegPass(e.target.value)}
                      placeholder="Nhập mật khẩu"
                      className={`w-full rounded-lg border bg-[#111f2f] pl-3 pr-9 py-2 text-sm text-white placeholder:text-slate-400 outline-none ${
                        regErrors.pass ? 'border-red-400' : 'border-sky-300/30 focus:border-emerald-400'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white cursor-pointer"
                      aria-label="Hiện/ẩn mật khẩu"
                    >
                      {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {regErrors.pass && <p className="text-[11px] text-red-300 mt-0.5">{regErrors.pass}</p>}
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                    Nhập lại mật khẩu
                  </label>
                  <input
                    type={showRegPass ? 'text' : 'password'}
                    value={regPass2}
                    onChange={(e) => setRegPass2(e.target.value)}
                    placeholder="Xác nhận mật khẩu"
                    className={`w-full rounded-lg border bg-[#111f2f] px-3 py-2 text-sm text-white placeholder:text-slate-400 outline-none ${
                      regErrors.pass2 ? 'border-red-400' : 'border-sky-300/30 focus:border-emerald-400'
                    }`}
                  />
                  {regErrors.pass2 && (
                    <p className="text-[11px] text-red-300 mt-0.5">{regErrors.pass2}</p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 pt-0.5">
                <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={regAgree}
                    onChange={(e) => setRegAgree(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-emerald-400 rounded cursor-pointer"
                  />
                  <span>Đồng ý điều khoản dùng thử 7 ngày &amp; lưu thông tin cục bộ trên thiết bị này.</span>
                </label>
                {regErrors.agree && <p className="text-[11px] text-red-300">{regErrors.agree}</p>}

                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={regRemember}
                    onChange={(e) => setRegRemember(e.target.checked)}
                    className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
                  />
                  Ghi nhớ đăng nhập lần sau
                </label>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#052014] font-bold text-sm tracking-wide shadow-[0_6px_20px_rgba(16,185,129,0.3)] cursor-pointer flex items-center justify-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                Đăng ký &amp; Nhận 7 ngày dùng thử
              </button>
            </form>
          )}

          {tab === 'login' && (
            <form onSubmit={handleLogin} className="space-y-3 max-w-md mx-auto">
              {adminLoginMode && (
                <div className="rounded-lg bg-fuchsia-500/15 border border-fuchsia-400/50 px-3 py-2 text-xs text-fuchsia-100 flex items-start gap-2">
                  <Crown className="w-4 h-4 text-fuchsia-300 shrink-0 mt-0.5" />
                  <span>
                    {adminHashExists
                      ? 'Chế độ đăng nhập Chủ sở hữu ADMIN (PRO VĨNH VIỄN).'
                      : 'Lần đầu thiết lập tài khoản ADMIN: tạo mật khẩu riêng để bảo vệ bảng quản trị trên máy này.'}
                  </span>
                </div>
              )}

              {!adminLoginMode && members.length === 0 && (
                <div className="rounded-lg bg-amber-500/15 border border-amber-400/40 px-3 py-2 text-[11px] text-amber-100">
                  Chưa có tài khoản trên thiết bị này. Hãy chuyển sang tab <b>Đăng ký</b> để nhận 7 ngày dùng thử.
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                  Email hoặc Số điện thoại
                </label>
                <input
                  type="text"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="vd: ten@email.com hoặc 0948xxxxxx"
                  autoComplete="username"
                  className="w-full rounded-lg border border-sky-300/30 bg-[#111f2f] px-3 py-2.5 text-sm text-white placeholder:text-slate-400 outline-none focus:border-cyan-400"
                />
              </div>

              {!forgotMode ? (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                      {adminLoginMode && !adminHashExists
                        ? 'Tạo mật khẩu Admin (tối thiểu 6 ký tự)'
                        : 'Mật khẩu'}
                    </label>
                    <div className="relative">
                      <input
                        type={showLoginPass ? 'text' : 'password'}
                        value={loginPass}
                        onChange={(e) => setLoginPass(e.target.value)}
                        placeholder="Nhập mật khẩu"
                        autoComplete={adminLoginMode && !adminHashExists ? 'new-password' : 'current-password'}
                        className="w-full rounded-lg border border-sky-300/30 bg-[#111f2f] pl-3 pr-10 py-2.5 text-sm text-white placeholder:text-slate-400 outline-none focus:border-cyan-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPass((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-white cursor-pointer"
                        aria-label="Hiện/ẩn mật khẩu"
                      >
                        {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {adminLoginMode && !adminHashExists && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                        Xác nhận lại mật khẩu Admin
                      </label>
                      <input
                        type={showLoginPass ? 'text' : 'password'}
                        value={adminConfirmPass}
                        onChange={(e) => setAdminConfirmPass(e.target.value)}
                        placeholder="Nhập lại mật khẩu Admin"
                        className="w-full rounded-lg border border-sky-300/30 bg-[#111f2f] px-3 py-2.5 text-sm text-white placeholder:text-slate-400 outline-none focus:border-fuchsia-400"
                      />
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                    Mật khẩu mới (tối thiểu 6 ký tự)
                  </label>
                  <input
                    type="password"
                    value={forgotPass}
                    onChange={(e) => setForgotPass(e.target.value)}
                    placeholder="Nhập mật khẩu mới"
                    className="w-full rounded-lg border border-sky-300/30 bg-[#111f2f] px-3 py-2.5 text-sm text-white placeholder:text-slate-400 outline-none focus:border-cyan-400"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                {!forgotMode ? (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
                    />
                    Ghi nhớ đăng nhập
                  </label>
                ) : (
                  <span className="text-[11px] text-slate-300">Đặt lại mật khẩu cục bộ</span>
                )}
                {!adminLoginMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setForgotMode((v) => !v);
                      setFeedback(null);
                    }}
                    className="text-[11.5px] font-semibold text-cyan-300 hover:text-cyan-200 cursor-pointer"
                  >
                    {forgotMode ? 'Quay lại' : 'Quên mật khẩu?'}
                  </button>
                )}
              </div>

              <button
                type="submit"
                className={`w-full py-2.5 rounded-lg font-bold text-sm tracking-wide cursor-pointer flex items-center justify-center gap-2 ${
                  adminLoginMode
                    ? 'bg-fuchsia-500 hover:bg-fuchsia-400 text-[#1c0626] shadow-[0_6px_20px_rgba(217,70,239,0.3)]'
                    : 'bg-cyan-500 hover:bg-cyan-400 text-[#071826] shadow-[0_6px_20px_rgba(6,182,212,0.35)]'
                }`}
              >
                {adminLoginMode ? <Lock className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                {forgotMode
                  ? 'Cập nhật mật khẩu'
                  : adminLoginMode
                    ? adminHashExists
                      ? 'Đăng nhập ADMIN'
                      : 'Tạo mật khẩu & Đăng nhập ADMIN'
                    : 'Đăng nhập & Mở phần mềm'}
              </button>
            </form>
          )}

          {tab === 'activate' && (
            <div className="grid grid-cols-1 md:grid-cols-[1.05fr_0.95fr] gap-3">
              {/* Left: VietQR Sacombank */}
              <div className="rounded-xl bg-[#111f2f] border border-sky-300/20 p-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-display font-bold text-amber-300 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4" />
                    {BANK_INFO.name}
                  </div>
                  <span className="font-mono-tech text-xs font-bold text-emerald-300">
                    {BANK_INFO.amount}
                  </span>
                </div>

                <div className="bg-white rounded-xl p-2 mx-auto w-[178px] shadow-md">
                  <img
                    src={BANK_INFO.qrImage}
                    alt={`Mã QR chuyển khoản Sacombank - ${BANK_INFO.holder} - ${BANK_INFO.amount}`}
                    className="w-full h-auto rounded-lg block"
                  />
                </div>

                <div className="text-[11px] space-y-1.5 bg-[#0b1520] border border-slate-800 rounded-lg p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Chủ TK:</span>
                    <span className="font-bold text-white">{BANK_INFO.holder}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Số TK:</span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="font-mono-tech font-bold text-cyan-300">{BANK_INFO.account}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy('stk', BANK_INFO.account, 'số tài khoản')}
                        className="px-1.5 py-0.5 rounded border border-cyan-500/40 text-[9.5px] text-cyan-200 cursor-pointer"
                      >
                        {copiedId === 'stk' ? 'Đã chép' : 'Copy'}
                      </button>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Số tiền:</span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="font-mono-tech font-bold text-emerald-300">{BANK_INFO.amount}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy('amt', BANK_INFO.amountRaw, 'số tiền')}
                        className="px-1.5 py-0.5 rounded border border-emerald-500/40 text-[9.5px] text-emerald-200 cursor-pointer"
                      >
                        {copiedId === 'amt' ? 'Đã chép' : 'Copy'}
                      </button>
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 pt-0.5 border-t border-slate-800">
                    <span className="text-slate-400">Nội dung chuyển khoản:</span>
                    <div className="flex items-center gap-1.5">
                      <span className="flex-1 font-mono-tech text-[10.5px] text-amber-200 break-all">
                        {transferNote}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy('note', transferNote, 'nội dung CK')}
                        className="px-1.5 py-0.5 rounded border border-amber-500/40 text-[9.5px] text-amber-200 shrink-0 cursor-pointer"
                      >
                        {copiedId === 'note' ? 'Đã chép' : 'Copy'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Mail Preview + Offline Key Activation */}
              <div className="flex flex-col gap-3">
                <div className="rounded-xl bg-[#111f2f] border border-sky-300/20 p-3 space-y-2">
                  <div className="text-xs font-display font-bold text-cyan-200 flex items-center gap-1.5">
                    <Mail className="w-4 h-4" />
                    Bước gửi mail nhận Key PRO
                  </div>
                  <pre className="whitespace-pre-wrap text-[10px] font-mono-tech text-slate-300 bg-[#0b1520] border border-slate-800 rounded-lg p-2 max-h-[104px] overflow-auto">
                    {mailBody}
                  </pre>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTransferConfirmed(true);
                        handleCopy('mail', mailBody, 'nội dung email');
                      }}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-[#0b1520] border border-cyan-500/40 text-[10.5px] font-semibold text-cyan-200 cursor-pointer flex items-center justify-center gap-1"
                    >
                      {copiedId === 'mail' ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                      {copiedId === 'mail' ? 'Đã sao chép mail' : 'Đã CK & Copy mail'}
                    </button>
                    <a
                      href={mailtoHref}
                      className="py-1.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-[10.5px] font-bold text-white flex items-center justify-center gap-1"
                    >
                      <Mail className="w-3 h-3" /> Gửi mail
                    </a>
                  </div>
                </div>

                <div className="rounded-xl bg-[#111f2f] border border-sky-300/20 p-3 space-y-2.5 flex-1">
                  <div className="text-xs font-display font-bold text-white flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-amber-300" />
                    Nhập Key kích hoạt Offline
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      value={keyInput}
                      onChange={(e) => setKeyInput(formatKeySmart(e.target.value))}
                      placeholder="HTN-XXXX-XXXX-XXXX"
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-[#0b1520] border border-slate-700 font-mono-tech text-xs text-cyan-200 tracking-wider outline-none focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      onClick={handlePasteKey}
                      className="px-2 py-2 rounded-lg bg-[#0b1520] border border-slate-700 text-[10.5px] text-slate-200 hover:border-cyan-400/60 cursor-pointer flex items-center gap-1"
                      title="Dán từ clipboard"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleActivateKey}
                    className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#052014] font-bold text-xs cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    Kích hoạt Key
                  </button>

                  <div className="space-y-1.5 pt-1">
                    <div className="text-[10px] text-slate-400">Key chạy thử nhanh (bấm để điền):</div>
                    {DEMO_KEYS.map((dk) => (
                      <button
                        key={dk.key}
                        type="button"
                        onClick={() => setKeyInput(dk.key)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#0b1520] border border-slate-700/80 hover:border-cyan-400/70 cursor-pointer flex items-center justify-between gap-2"
                      >
                        <span className="font-mono-tech text-[10.5px] font-bold text-cyan-300">
                          {dk.key}
                        </span>
                        <span className="text-[9.5px] text-amber-200">{dk.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 sm:px-6 py-2.5 bg-[#111f2f] border-t border-sky-300/20 text-center text-[10.5px] text-slate-300">
          {BANK_INFO.brand} · {BANK_INFO.hotline} · {BANK_INFO.email} · Lưu cục bộ trên thiết bị
        </div>
      </div>
    </div>
  );
}
